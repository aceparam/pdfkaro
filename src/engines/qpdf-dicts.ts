// The dictionary reader shared by the engines (moved from qpdf-json.ts, which re-exports it): every object's
// dictionary with no stream data, read into a capped file, and the small helpers it needs. It imports nothing from
// qpdf-json.ts, so a step that only reads dictionaries (the page-tree check every PDF tool runs at reading,
// page-tree.ts) does not bring qpdf's update-writing steps onto pages that never write an update.
//
// Only qpdf's own output is parsed, from a file whose size is checked first. Object keys are taken only in the form
// `obj:N G R`. A password goes only inside `--password=`, never into an error, and never into a file when it holds a
// line break. Document text never goes into an error message.

import { finished, type Qpdf } from './qpdf';

export type Dict = Record<string, unknown>;
export const isRef = (value: unknown): value is string => typeof value === 'string' && /^\d+ \d+ R$/.test(value);
export const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Runs qpdf with `args` in an argument file and the password before them. A
 * password goes in the argument file only when it holds no line break, as the
 * file holds one argument per line; otherwise it stays in the in-memory list.
 */
export function callWithPassword(qpdf: Qpdf, passwordArgs: readonly string[], args: readonly string[]): ReturnType<Qpdf['call']> {
  if (args.some((arg) => /[\r\n]/.test(arg))) throw new Error('An argument held a line break.');
  const inFile = passwordArgs.every((arg) => !/[\r\n]/.test(arg));
  const listed = inFile ? [...passwordArgs, ...args] : [...args];
  qpdf.write('/args', new TextEncoder().encode(`${listed.join('\n')}\n`));
  return qpdf.call(inFile ? ['@/args'] : [...passwordArgs, '@/args']);
}

/** An object key in qpdf's JSON, `obj:N G R`. Anything else is not an object this code reads or writes. */
const objectKey = /^obj:(\d+) (\d+) R$/;

/** The object id (`N G R`) of an `obj:N G R` key, or undefined for any other key. */
export function idOfKey(key: string): string | undefined {
  const match = objectKey.exec(key);
  return match ? `${match[1]} ${match[2]} R` : undefined;
}

/** The largest JSON of dictionaries that is parsed. A larger one skips the step that needs it. */
export const maxDictionaryJson = 64 * 1024 * 1024;

/** One object as qpdf's JSON gives it, with no stream data: a value, or a stream's dictionary. */
export type ObjectEntry = { value: unknown } | { stream: { dict: Dict } };

export type Dictionaries = {
  /** The file's highest object number. */
  max: number;
  /** Every object, by id (`N G R`). */
  objects: Map<string, ObjectEntry>;
  trailer: Dict | null;
  /** Asked for with `numbers`: the most characters of any number in the JSON (JSON.parse keeps none of a long one's digits). */
  longestNumber?: number;
};

/**
 * The most characters of any number token in a JSON text, outside its strings: one linear pass, so a tool that must
 * know what a number costs qpdf to copy (Flatten PDF) can charge it, as JSON.parse gives back no digits past a double's.
 */
export function longestNumber(text: string): number {
  let longest = 0;
  let run = 0;
  let inString = false;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (inString) {
      if (code === 92) at++;
      else if (code === 34) inString = false;
      continue;
    }
    if (code === 34) {
      inString = true;
      run = 0;
    } else if ((code >= 48 && code <= 57) || code === 43 || code === 45 || code === 46 || code === 69 || code === 101) {
      run++;
      if (run > longest) longest = run;
    } else run = 0;
  }
  return longest;
}

/** Why a listing gave no dictionaries: past the cap (judged from the capped file), or any other failure. */
export type ListingFailure = 'over' | 'failed';

/**
 * Every object's dictionary, with no stream data, from a qpdf that holds the file as /in.pdf. qpdf writes the JSON to
 * a file in its own memory that refuses writes past `limit`, so qpdf fails there and memory never holds more; its
 * length is also read before it is read, and a JSON over `limit` is not parsed. Gives `'over'` when the listing passed
 * the limit, judged from the capped file before qpdf's exit code or any parsing (qpdf can finish with exit 0 after a
 * refused write, as `cappedWrite` knows): the file refused a write, it is past the limit, or the file was capped and
 * qpdf said no space was left. Gives `'failed'` for anything else that did not give a listing (qpdf did not finish, or
 * wrote something else). Nothing of the file goes into an error.
 */
export function listDictionaries(qpdf: Qpdf, passwordArgs: readonly string[], limit = maxDictionaryJson, numbers = false): Dictionaries | ListingFailure {
  let capped: boolean;
  let written: ReturnType<Qpdf['call']>;
  try {
    // qpdf writes into a file that refuses to grow past the limit, so it fails there; its size is still checked after.
    capped = qpdf.capFile('/dicts.json', limit);
    written = callWithPassword(qpdf, passwordArgs, ['--json=2', '--json-key=qpdf', '--json-stream-data=none', '/in.pdf', '/dicts.json']);
  } catch {
    return qpdf.refused('/dicts.json') ? 'over' : 'failed';
  }
  try {
    if (qpdf.refused('/dicts.json') || (capped && /no space left/i.test(written.printed)) || qpdf.size('/dicts.json') > limit) return 'over';
  } catch {
    return 'failed';
  }
  if (!finished(written.code)) return 'failed';
  try {
    const text = new TextDecoder().decode(qpdf.read('/dicts.json'));
    qpdf.remove('/dicts.json');
    const longest = numbers ? longestNumber(text) : undefined;
    const parsed: unknown = JSON.parse(text);
    if (!isDict(parsed) || !Array.isArray(parsed.qpdf)) return 'failed';
    const [header, body] = parsed.qpdf as unknown[];
    if (!isDict(header) || !isDict(body)) return 'failed';
    const max = Number.isInteger(header.maxobjectid) && (header.maxobjectid as number) > 0 ? (header.maxobjectid as number) : 0;
    const found = new Map<string, ObjectEntry>();
    let trailer: Dict | null = null;
    for (const [key, entry] of Object.entries(body)) {
      if (!isDict(entry)) continue;
      if (key === 'trailer') {
        trailer = isDict(entry.value) ? entry.value : null;
        continue;
      }
      const id = idOfKey(key);
      if (id === undefined) continue;
      if (isDict(entry.stream) && isDict(entry.stream.dict)) found.set(id, { stream: { dict: entry.stream.dict } });
      else if ('value' in entry) found.set(id, { value: entry.value });
    }
    return { max, objects: found, trailer, ...(longest !== undefined ? { longestNumber: longest } : {}) };
  } catch {
    return 'failed';
  }
}

/**
 * `listDictionaries` with both failures as null, for callers that skip the step that needs the listing whatever the
 * cause. Unchanged for its callers.
 */
export function readDictionaries(qpdf: Qpdf, passwordArgs: readonly string[], limit = maxDictionaryJson, numbers = false): Dictionaries | null {
  const listed = listDictionaries(qpdf, passwordArgs, limit, numbers);
  return typeof listed === 'string' ? null : listed;
}
