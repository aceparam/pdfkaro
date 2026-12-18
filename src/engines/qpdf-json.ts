// Reading and writing a PDF through qpdf's JSON (version 2), shared by the
// engines. The general helpers (`json`, `objects`, `objectArg`,
// `objectsPerCall`, `updateJson`, `callWithArgumentFile`) came here unchanged
// from outline.ts and plain.ts; `opening` and `entryText`, which write an
// update's header and its objects, came from stamp.ts. The steps after them
// are for an engine that replaces streams (Compress PDF): reading every
// object's dictionary without stream data, reading chosen streams' raw data in
// batches, and writing replaced streams back with `--update-from-json`.
//
// Only qpdf's own output is parsed, from a file whose size is checked first.
// Object keys are taken only in the form `obj:N G R`. A password goes only
// inside `--password=`, never into an error, and never into a file when it
// holds a line break. Document text never goes into an error message.

import type { PackGrant } from './pack';
import { cappedWrite, checkWritten, finished, type CallOptions, type Qpdf } from './qpdf';
import { callWithPassword, idOfKey, isDict, isRef, type Dict } from './qpdf-dicts';

// The dictionary reader and its small helpers live in qpdf-dicts.ts, so a step that only reads dictionaries (the
// page-tree check at reading) does not bring the update-writing steps below; they are re-exported here unchanged.
export {
  callWithPassword,
  idOfKey,
  isDict,
  isRef,
  listBounded,
  listDictionaries,
  longestNumber,
  maxDictionaryJson,
  maxListingGrowth,
  readDictionaries,
  readRawHere,
  type Dict,
  type Dictionaries,
  type ObjectEntry,
} from './qpdf-dicts';


// ---------------------------------------------------------------------------
// The general helpers, moved here unchanged.

export const objectArg = (id: string) => {
  const [number, generation] = id.split(' ');
  return `--json-object=${number},${generation}`;
};

export function json(qpdf: Qpdf, args: string[]): Dict {
  const { code, out } = qpdf.call(['--json=2', ...args]);
  if (!finished(code)) throw new Error('qpdf could not describe the file.');
  const parsed: unknown = JSON.parse(out);
  if (!isDict(parsed)) throw new Error('qpdf gave an unexpected answer.');
  return parsed;
}

/** The dictionaries of these objects, and the file's highest object number. */
export function objects(qpdf: Qpdf, passwordArgs: string[], ids: string[]): { max: number; values: Map<string, Dict>; trailer: Dict | null } {
  const result = json(qpdf, [...passwordArgs, '--json-key=qpdf', '--json-object=trailer', ...ids.map(objectArg), '/in.pdf']);
  const [header, body] = Array.isArray(result.qpdf) ? result.qpdf : [];
  const max = isDict(header) && Number.isInteger(header.maxobjectid) ? (header.maxobjectid as number) : 0;
  const values = new Map<string, Dict>();
  let trailer: Dict | null = null;
  if (isDict(body)) {
    for (const [key, entry] of Object.entries(body)) {
      if (!isDict(entry) || !isDict(entry.value)) continue;
      if (key === 'trailer') trailer = entry.value;
      else if (key.startsWith('obj:')) values.set(key.slice(4), entry.value);
    }
  }
  return { max, values, trailer };
}

/** How many objects one qpdf call is asked for: each is an argument, and qpdf's arguments sit on its small stack. */
export const objectsPerCall = 200;

/** One object in an --update-from-json file: a value, or a stream with its data as base64. */
export type QpdfEntry = { value: unknown } | { stream: { dict: Dict; data: string } };

/**
 * The start of an --update-from-json file, up to and including the brace that opens its objects: the one place its
 * header is written. Entries (`entryText`, joined by commas) and `}]}` complete it.
 */
export const opening = (max: number) =>
  `{"qpdf":[${JSON.stringify({ jsonversion: 2, pushedinheritedpageresources: false, calledgetallpages: false, maxobjectid: max })},{`;

/** One object of an --update-from-json file, as its key and its entry. Moved here from stamp.ts. */
export const entryText = (id: string, entry: unknown) => `${JSON.stringify(`obj:${id}`)}:${JSON.stringify(entry)}`;

/** The text of qpdf's --update-from-json file, always built from objects. */
export function updateJson(maxObjectId: number, update: Map<string, Dict>): string {
  const entries: string[] = [];
  for (const [id, value] of update) entries.push(entryText(id, { value }));
  return `${opening(maxObjectId)}${entries.join(',')}}]}`;
}

/**
 * Runs qpdf with its arguments in an argument file, one per line, because qpdf
 * copies command-line arguments onto its small stack and a long page list
 * would overflow it. Every argument is a made-up path, an option or a page
 * list built from checked page numbers, in any order, so none holds a line break.
 */
export function callWithArgumentFile(qpdf: Qpdf, args: readonly string[], options?: CallOptions): ReturnType<Qpdf['call']> {
  if (args.some((arg) => /[\r\n]/.test(arg))) throw new Error('An argument held a line break.');
  qpdf.write('/args', new TextEncoder().encode(`${args.join('\n')}\n`));
  return options === undefined ? qpdf.call(['@/args']) : qpdf.call(['@/args'], options);
}

// ---------------------------------------------------------------------------
// Replacing streams (Compress PDF).

/** qpdf's arguments for a password: none, or `--password=` with the password as it is. */
export const passwordArgsFor = (password: string | undefined): string[] => (password === undefined ? [] : [`--password=${password}`]);



/** The most raw stream data read in one batch. A stream larger than this is read alone. */
export const maxBatchBytes = 32 * 1024 * 1024;

/**
 * Batches of stream ids whose stated sizes add up to at most `limit`, in the
 * order given, each holding at most `ids` ids (`objectsPerCall` unless asked:
 * the ids go to qpdf in an argument file, so Grayscale PDF asks for 2,000); a
 * stream larger than the limit, or of no known size, goes in a batch of its own.
 */
export function rawBatches(streams: readonly { id: string; length: number | undefined }[], limit = maxBatchBytes, ids = objectsPerCall): string[][] {
  if (!Number.isInteger(ids) || ids < 1) throw new Error('A batch must hold at least one stream.');
  const batches: string[][] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const { id, length } of streams) {
    const size = length !== undefined && Number.isFinite(length) && length >= 0 ? length : Number.POSITIVE_INFINITY;
    if (current.length > 0 && (bytes + size > limit || current.length >= ids)) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(id);
    bytes += size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/** Where a batch's data files go in qpdf's memory, and the names qpdf gives them. */
const dataPrefix = '/raw/s';
const dataFile = /^\/raw\/s-\d+(-\d+)?$/;

/**
 * The raw data of chosen streams, in batches from `rawBatches`. Each batch is
 * read by a fresh qpdf (`fresh` gives one holding the file as /in.pdf), as one
 * instance writes JSON only once. Each data file is read, removed from qpdf's
 * memory, and handed over; the batch's qpdf is let go before the next. A batch
 * qpdf cannot read gives no data for its streams.
 */
export async function* readRawStreams(
  fresh: () => Promise<Qpdf>,
  passwordArgs: readonly string[],
  batches: readonly string[][],
): AsyncGenerator<Map<string, Uint8Array>> {
  for (const batch of batches) yield await readBatch(fresh, passwordArgs, batch.filter(isRef));
}

/**
 * One batch of raw data, read by its own qpdf. The qpdf lives only inside this
 * call, so it, with the file in its memory, is let go before the batch is
 * handed over; what is handed over are copies taken out of its memory.
 */
async function readBatch(fresh: () => Promise<Qpdf>, passwordArgs: readonly string[], ids: string[]): Promise<Map<string, Uint8Array>> {
  const found = new Map<string, Uint8Array>();
  if (ids.length === 0) return found;
  const qpdf = await fresh();
  qpdf.mkdir('/raw');
  const args = ['--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=file', `--json-stream-prefix=${dataPrefix}`, ...ids.map(objectArg), '/in.pdf', '/raw.json'];
  let body: unknown;
  try {
    if (finished(callWithPassword(qpdf, passwordArgs, args).code)) {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(qpdf.read('/raw.json')));
      qpdf.remove('/raw.json');
      body = isDict(parsed) && Array.isArray(parsed.qpdf) ? (parsed.qpdf as unknown[])[1] : undefined;
    }
  } catch {
    body = undefined;
  }
  if (!isDict(body)) return found;
  const wanted = new Set(ids);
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
  return found;
}

/** A replaced stream: its new dictionary and its new raw data, which `/Filter` in the dictionary describes. */
export type StreamReplacement = {
  dict: Dict;
  data: Uint8Array;
  /**
   * For a lossless picture step's /FlateDecode replacement: the bytes it was packed from, which a compress tool's final
   * write unpacks and packs again with `--recompress-flate`, charged to its packing grant (bound-qpdf-packing).
   */
  unpacked?: number;
};

/** The text of an --update-from-json file that replaces streams, each with its data in a file under `/upd/`. */
export function streamUpdateJson(maxObjectId: number, streams: ReadonlyMap<string, { dict: Dict; datafile: string }>): string {
  const entries: string[] = [];
  for (const [id, { dict, datafile }] of streams) {
    if (!isRef(id)) throw new Error('An object id was not valid.');
    entries.push(entryText(id, { stream: { dict, datafile } }));
  }
  return `${opening(maxObjectId)}${entries.join(',')}}]}`;
}

/**
 * A cap on what `writeUpdate` writes: the most bytes the new file may have, and qpdf's write progress as it goes
 * (0 to 100, never backwards). A write past the cap throws `OutputLimit` (`cappedWrite` in qpdf.ts).
 */
export type WriteLimit = { bytes: number; onWriting?: (percent: number) => void };

/**
 * Writes the file held by a fresh qpdf as /in.pdf with `options` (and the
 * password, so a protected file keeps its password and restrictions), after
 * replacing the streams in `replacements` (each taken out of the map once it
 * is in qpdf's memory), then checks the result with
 * qpdf's structural check (`checkWritten`), with the password. The data files go under paths made here.
 * With `limit`, the write goes through `cappedWrite` with qpdf's `--progress`,
 * and a file past `limit.bytes` throws `OutputLimit`; what qpdf printed is
 * never passed on. Without it (Compress PDF), the write is as it always was. With `pack`, a grant from the job's
 * packing allowance, the write packs at level 6; without one, at level 1 (bound-qpdf-packing).
 */
export function writeUpdate(
  qpdf: Qpdf,
  passwordArgs: readonly string[],
  maxObjectId: number,
  replacements: Map<string, StreamReplacement>,
  options: readonly string[],
  limit?: WriteLimit,
  pack?: PackGrant,
): Uint8Array {
  const args = ['/in.pdf'];
  if (replacements.size > 0) {
    qpdf.mkdir('/upd');
    const streams = new Map<string, { dict: Dict; datafile: string }>();
    let index = 0;
    for (const [id, { dict, data }] of replacements) {
      const datafile = `/upd/${index++}`;
      qpdf.write(datafile, data);
      streams.set(id, { dict, datafile });
      // Once in qpdf's memory, the data is let go here, so it is not held twice while qpdf writes.
      replacements.delete(id);
    }
    qpdf.write('/update.json', new TextEncoder().encode(streamUpdateJson(maxObjectId, streams)));
    args.push('--update-from-json=/update.json');
  }
  args.push(...options, '/out.pdf');
  const written = limit
    ? cappedWrite(qpdf, limit.bytes, (capped) => callWithPassword(capped, passwordArgs, ['--progress', ...args], { pack }), limit.onWriting)
    : callWithPassword(qpdf, passwordArgs, args, { pack });
  if (!finished(written.code)) throw new Error(`qpdf could not write the new file (exit ${written.code}).`);
  if (!finished(checkWritten(qpdf, '/out.pdf', passwordArgs).code)) throw new Error("The new file did not pass qpdf's check.");
  return qpdf.read('/out.pdf');
}
