// The dictionary reader shared by the engines (moved from qpdf-json.ts, which re-exports it): every object's
// dictionary with no stream data, read into a capped file, and the small helpers it needs. It imports nothing from
// qpdf-json.ts, so a step that only reads dictionaries (the page-tree check every PDF tool runs at reading,
// page-tree.ts) does not bring qpdf's update-writing steps onto pages that never write an update.
//
// Only qpdf's own output is parsed, from a file whose size is checked first. Object keys are taken only in the form
// `obj:N G R`. A password goes only inside `--password=`, never into an error, and never into a file when it holds a
// line break. Document text never goes into an error message.

import { estimateListing } from './listing-estimate';
import { finished, type Qpdf } from './qpdf';
import type { InflateStart } from './types';

export type Dict = Record<string, unknown>;
export const isRef = (value: unknown): value is string => typeof value === 'string' && /^\d+ \d+ R$/.test(value);
export const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Runs qpdf with `args` in an argument file and the password before them. A
 * password goes in the argument file only when it holds no line break, as the
 * file holds one argument per line; otherwise it stays in the in-memory list.
 */
export function callWithPassword(qpdf: Qpdf, passwordArgs: readonly string[], args: readonly string[], options?: Parameters<Qpdf['call']>[1]): ReturnType<Qpdf['call']> {
  if (args.some((arg) => /[\r\n]/.test(arg))) throw new Error('An argument held a line break.');
  const inFile = passwordArgs.every((arg) => !/[\r\n]/.test(arg));
  const listed = inFile ? [...passwordArgs, ...args] : [...args];
  qpdf.write('/args', new TextEncoder().encode(`${listed.join('\n')}\n`));
  const called = inFile ? ['@/args'] : [...passwordArgs, '@/args'];
  return options === undefined ? qpdf.call(called) : qpdf.call(called, options);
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
  /**
   * Whether the listing call finished with exit 0 and printed nothing (bound-stream-unpacking, design decision 4): only
   * then are stated stream lengths trusted for the re-pack count's dictionary bound. A wrong /Length or a rebuilt
   * cross-reference table makes qpdf print a warning.
   */
  clean?: boolean;
  /** The listing's length in bytes as qpdf wrote it: the bound a compress tool's packing charge puts on object text (bound-qpdf-packing). */
  bytes?: number;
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

/**
 * Whether an error is the browser running out of memory: the same words as `outOfMemory` in src/widget/memory.ts, of
 * which this is a copy, because that file is built into the tool worker and the reading step (inspect.ts, which imports
 * this file) must not import from the worker's file (`check:worker`). `tests/unit/qpdf-dicts.test.ts` holds the two to
 * the same answers.
 */
export function outOfMemoryHere(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /out of memory|\boom\b|cannot enlarge memory|could not allocate memory|allocation failed|invalid array buffer length|invalid typed array length/i.test(text);
}

/** Why a listing gave no dictionaries: past the cap (judged from the capped file), or any other failure. */
export type ListingFailure = 'over' | 'failed';

/**
 * Every object's dictionary, with no stream data, from a qpdf that holds the file as /in.pdf. qpdf writes the JSON to
 * a file in its own memory that refuses writes past `limit`, so qpdf fails there and memory never holds more; its
 * length is also read before it is read, and a JSON over `limit` is not parsed. Gives `'over'` when the listing passed
 * the limit, judged from the capped file before qpdf's exit code or any parsing (qpdf can finish with exit 0 after a
 * refused write, as `cappedWrite` knows): the file refused a write, it is past the limit, or the file was capped and
 * qpdf said no space was left; or, with `growth`, qpdf's memory would have grown past it (`listBounded`). Gives
 * `'failed'` for anything else that did not give a listing (qpdf did not finish, or wrote something else). Running out
 * of memory is thrown, so the worker says so, never given as `'failed'`. Nothing of the file goes into an error.
 */
export function listDictionaries(qpdf: Qpdf, passwordArgs: readonly string[], limit = maxDictionaryJson, numbers = false, growth?: number): Dictionaries | ListingFailure {
  let capped: boolean;
  let written: ReturnType<Qpdf['call']>;
  try {
    // qpdf writes into a file that refuses to grow past the limit, so it fails there; its size is still checked after.
    capped = qpdf.capFile('/dicts.json', limit);
    const args = ['--json=2', '--json-key=qpdf', '--json-stream-data=none', '/in.pdf', '/dicts.json'];
    written = growth === undefined ? callWithPassword(qpdf, passwordArgs, args) : callWithPassword(qpdf, passwordArgs, args, { growth });
  } catch (error) {
    // Running out of memory is said as such by the worker, never as a listing that failed (a damaged file).
    if (outOfMemoryHere(error)) throw error;
    return qpdf.refused('/dicts.json') ? 'over' : 'failed';
  }
  try {
    if (written.refusedGrowth || qpdf.refused('/dicts.json') || (capped && /no space left/i.test(written.printed)) || qpdf.size('/dicts.json') > limit) return 'over';
  } catch {
    return 'failed';
  }
  if (!finished(written.code)) return 'failed';
  try {
    const listing = qpdf.read('/dicts.json');
    const bytes = listing.length;
    const text = new TextDecoder().decode(listing);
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
    const clean = written.code === 0 && written.printed.trim() === '';
    return { max, objects: found, trailer, clean, bytes, ...(longest !== undefined ? { longestNumber: longest } : {}) };
  } catch (error) {
    if (outOfMemoryHere(error)) throw error;
    return 'failed';
  }
}

/**
 * How much qpdf's own memory may grow while it reads a file's own bytes (`listBounded`, and the page count before it):
 * qpdf unpacks a whole object stream into its memory to read any object in it, with no limit of its own
 * (`--json-stream-data=none` does not stop it, and counting the pages unpacks a stream holding the catalog or the page
 * tree), so without a bound a 1 MB file grows it by a gigabyte. One budget per qpdf instance (`Qpdf.call`). Set from
 * what the listing grows qpdf's memory by on the largest files measured: 214 MiB for the worst listing under the cap
 * (585,000 dictionaries in object streams), 124 MiB for 120,000 pages, nothing for the 110 MB file (design "As
 * built"); this is about 1.8 times the largest.
 */
export const maxListingGrowth = 384 * 1024 * 1024;

/**
 * The file a listing reads and the browser's own decompressor, for the early estimate (`listBounded`). Passed only when
 * the qpdf call just before the listing, on the same qpdf, read the file with no warning and no password.
 */
export type EarlyListing = { file: Uint8Array; start: InflateStart };

/**
 * `listDictionaries` for a file's own bytes (the reading every PDF tool makes, the PDF to JPG and PNG and PDF to text
 * jobs through it, and Repair PDF's checks): qpdf's memory may grow by at most `maxListingGrowth`, and a listing that
 * would grow it further is `'over'`, as one past the cap is. The bound is the qpdf instance's one budget (`Qpdf.call`),
 * shared with every other call on that qpdf that reads the file's own bytes with `growth: maxListingGrowth` (the page
 * count before it, Repair's checks), so together they never grow it by more.
 *
 * With `early` and no password (fix-listing-estimate), the early estimate (listing-estimate.ts) first works out, from
 * the file's own bytes, a lower bound on the listing's size: past `limit`, this gives `'over'` at once, without asking
 * qpdf for the listing, which qpdf writes at about 150 ns a byte. Every other answer, and every failure of the estimate
 * but running out of memory (thrown on, as `listDictionaries` throws it), runs the listing exactly as before.
 */
export async function listBounded(qpdf: Qpdf, passwordArgs: readonly string[], limit = maxDictionaryJson, early?: EarlyListing): Promise<Dictionaries | ListingFailure> {
  if (early && passwordArgs.length === 0) {
    let answer: 'over' | undefined;
    try {
      answer = await estimateListing(early.file, limit, early.start);
    } catch (error) {
      // A browser with no decompressor, one that failed on the data, or a bug: no answer, so the listing runs.
      if (outOfMemoryHere(error)) throw error;
      answer = undefined;
    }
    if (answer === 'over') return 'over';
  }
  return listDictionaries(qpdf, passwordArgs, limit, false, maxListingGrowth);
}

/**
 * `listDictionaries` with both failures as null, for callers that skip the step that needs the listing whatever the
 * cause. Unchanged for its callers.
 */
export function readDictionaries(qpdf: Qpdf, passwordArgs: readonly string[], limit = maxDictionaryJson, numbers = false): Dictionaries | null {
  const listed = listDictionaries(qpdf, passwordArgs, limit, numbers);
  return typeof listed === 'string' ? null : listed;
}

/** What a raw read on a reading's own qpdf gives: each stream's raw data by id, or why it gave none. */
export type RawRead = Map<string, Uint8Array> | ListingFailure;

/**
 * The raw data of chosen streams, read on the same qpdf that listed the file (bound-stream-unpacking, design decision
 * 4): qpdf's JSON with `--json-stream-data=file` and `--decode-level=none`, so each stream comes as stored (decrypted
 * with the password, never unpacked), the ids in an argument file, the JSON in a file capped at `maxDictionaryJson`.
 * Every call passes `growth: maxListingGrowth`, so the listing and every raw read share the instance's one budget. A
 * second and later JSON on one instance gives the same bytes as a fresh one (`tests/unit/repack-pin.test.ts`, task
 * 0.1). `call` numbers the call, so each writes under its own paths. Gives `'over'` when qpdf's memory would have grown
 * past its bound or the JSON passed its cap, `'failed'` when qpdf did not finish or wrote something else; an id qpdf
 * did not give is absent from the map. Each data file is removed from qpdf's memory once read. Running out of memory
 * is thrown. Nothing of the file goes into an error.
 */
export function readRawHere(qpdf: Qpdf, passwordArgs: readonly string[], ids: readonly string[], call: number): RawRead {
  if (!Number.isInteger(call) || call < 0) throw new Error('A raw read was not numbered.');
  const wanted = new Set(ids.filter(isRef));
  const found = new Map<string, Uint8Array>();
  if (wanted.size === 0) return found;
  const folder = `/rr${call}`;
  const json = `${folder}.json`;
  let written: ReturnType<Qpdf['call']>;
  try {
    qpdf.mkdir(folder);
    qpdf.capFile(json, maxDictionaryJson);
    const objects = [...wanted].map((id) => {
      const [number, generation] = id.split(' ');
      return `--json-object=${number},${generation}`;
    });
    const args = ['--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=file', `--json-stream-prefix=${folder}/s`, ...objects, '/in.pdf', json];
    written = callWithPassword(qpdf, passwordArgs, args, { growth: maxListingGrowth });
  } catch (error) {
    if (outOfMemoryHere(error)) throw error;
    return qpdf.refused(json) ? 'over' : 'failed';
  }
  try {
    if (written.refusedGrowth || qpdf.refused(json) || qpdf.size(json) > maxDictionaryJson) return 'over';
  } catch {
    return 'failed';
  }
  if (!finished(written.code)) return 'failed';
  const dataFile = new RegExp(`^${folder}/s-\\d+(-\\d+)?$`);
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(qpdf.read(json)));
    qpdf.remove(json);
    const body = isDict(parsed) && Array.isArray(parsed.qpdf) ? (parsed.qpdf as unknown[])[1] : undefined;
    if (!isDict(body)) return 'failed';
    for (const [key, entry] of Object.entries(body)) {
      const id = idOfKey(key);
      if (id === undefined || !wanted.has(id) || !isDict(entry) || !isDict(entry.stream)) continue;
      const path = entry.stream.datafile;
      if (typeof path !== 'string' || !dataFile.test(path)) continue;
      try {
        found.set(id, qpdf.read(path));
        qpdf.remove(path);
      } catch {
        // A data file qpdf did not write gives no data for its stream.
      }
    }
  } catch (error) {
    if (outOfMemoryHere(error)) throw error;
    return 'failed';
  }
  return found;
}
