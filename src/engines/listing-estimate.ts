// The early listing estimate (fix-listing-estimate). Before every PDF tool's reading asks qpdf for every dictionary as
// JSON (`listBounded` in qpdf-dicts.ts), this reads the file's own cross-reference sections and object streams and
// works out a lower bound on the size of qpdf's listing: the strings of objects the cross-reference places in an
// object stream, each counted by what qpdf is measured to write for it at least. When the bound passes the listing's
// limit, the listing would too, so the file is turned away without qpdf writing it (about 150 ns a byte).
//
// Anything it cannot read with certainty gives no answer, and the listing runs as before: the rules are strict, so a
// shape qpdf might read differently never adds to the bound. Packed data is unpacked a few kilobytes at a time by the
// browser's own decompressor (given through `tools`), never held whole, in one linear pass with no recursion, held to
// a work budget. It catches nothing: a failure of the decompressor is thrown to `listBounded`, which runs the listing.
// Nothing of the file goes into an error, a log or a message; it gives only `'over'` or nothing. It imports nothing at
// run time, so it is built into the shared reading's file (inspect-*.js) alone.

import type { InflateStart } from './types';

/** Unpacked bytes the whole estimate may read (xref streams and object streams) before it gives no answer. */
export const estimateWork = 256 * 1024 * 1024;
/** Charged against the work budget for each stream unpacked, so very many tiny streams cannot make it slow. */
export const streamCharge = 16 * 1024;
/** Deflate's largest ratio of unpacked to packed bytes. */
export const deflateRatio = 1032;
/** The most cross-reference sections followed, and the most entries read across them. */
export const maxSections = 64;
export const maxEntries = 4_194_304;
/** The largest object number read: past it, no answer (the index of entries is addressed by number). */
export const maxNumber = 2 * maxEntries;
/** The deepest nesting of arrays and dictionaries read in a counted object. */
export const maxDepth = 64;
/** The most header pairs in one object stream, and the most dictionary keys open at once. */
export const maxPairs = 1_000_000;
export const maxOpenKeys = 1_000_000;
/** The most keys in one dictionary of a trailer or a stream's dictionary, and the most subsections and `/Index` pairs across all sections. */
export const maxDictKeys = 4096;
export const maxSubsections = 65_536;
/** Packed bytes written to the decompressor at a time. */
const piece = 4096;

const limitSentence = 'The listing estimate was given a limit it cannot use.';

// Byte classes, as PDF's tokenizer has them: 0 regular, 1 whitespace, 2 delimiter.
const byteClass = new Uint8Array(256);
for (const byte of [0, 9, 10, 12, 13, 32]) byteClass[byte] = 1;
for (const byte of [40, 41, 60, 62, 91, 93, 123, 125, 47, 37]) byteClass[byte] = 2;
const hexValue = new Int8Array(256).fill(-1);
for (let digit = 0; digit < 16; digit++) hexValue[digit.toString(16).charCodeAt(0)] = digit;
for (let digit = 10; digit < 16; digit++) hexValue[digit.toString(16).toUpperCase().charCodeAt(0)] = digit;

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
const kwXref = ascii('xref');
const kwTrailer = ascii('trailer');
const kwObj = ascii('obj');
const kwStream = ascii('stream');
const kwEndstream = ascii('endstream');
const kwStartxref = ascii('startxref');
const kwEof = ascii('%%EOF');

/** Whether `file` holds `word` at `at`. */
function holds(file: Uint8Array, at: number, word: readonly number[]): boolean {
  if (at < 0 || at + word.length > file.length) return false;
  for (let i = 0; i < word.length; i++) if (file[at + i] !== word[i]) return false;
  return true;
}

const skipSpace = (file: Uint8Array, at: number) => {
  while (at < file.length && byteClass[file[at]!] === 1) at++;
  return at;
};

/** A whole number of digits only at `at`, ending at a byte that is not regular: [value, end], or undefined. */
function wholeAt(file: Uint8Array, at: number): [number, number] | undefined {
  let end = at;
  let value = 0;
  while (end < file.length && file[end]! >= 48 && file[end]! <= 57) {
    value = value * 10 + file[end]! - 48;
    end++;
    if (end - at > 15) return undefined;
  }
  if (end === at || (end < file.length && byteClass[file[end]!] === 0)) return undefined;
  return [value, end];
}

// The values of a dictionary read from the file itself (trailers and stream dictionaries): only what the estimate
// needs is kept; anything nested deeper is passed over, balanced.
type Value = number | { name: string } | { ref: true } | { real: true } | { other: true } | Value[] | Map<string, Value>;
const otherValue: Value = { other: true };
const realValue: Value = { real: true };

/** Reads a name at `at` (just past its slash): its decoded text, or undefined for a stray or NUL `#`. */
function nameAt(file: Uint8Array, at: number): [string, number] | undefined {
  let text = '';
  let end = at;
  while (end < file.length && byteClass[file[end]!] === 0) {
    let byte = file[end]!;
    if (byte === 35) {
      const high = hexValue[file[end + 1] ?? 0]!;
      const low = hexValue[file[end + 2] ?? 0]!;
      if (high < 0 || low < 0) return undefined;
      byte = high * 16 + low;
      if (byte === 0) return undefined;
      end += 2;
    }
    text += String.fromCharCode(byte);
    end++;
    if (text.length > 127) return undefined;
  }
  return [text, end];
}

/** Passes over a literal or hex string starting at `at`; the end, or undefined. */
function skipString(file: Uint8Array, at: number): number | undefined {
  if (file[at] === 40) {
    let depth = 0;
    for (let end = at + 1; end < file.length; end++) {
      const byte = file[end]!;
      if (byte === 92) end++;
      else if (byte === 40) depth++;
      else if (byte === 41) {
        if (depth === 0) return end + 1;
        depth--;
      }
    }
    return undefined;
  }
  for (let end = at + 1; end < file.length; end++) {
    const byte = file[end]!;
    if (byte === 62) return end + 1;
    if (hexValue[byte]! < 0 && byteClass[byte] !== 1) return undefined;
  }
  return undefined;
}

/**
 * Reads a direct dictionary at `at` (on its `<<`), without recursion: its keys with numbers, names, references and
 * one level of arrays and dictionaries of those; deeper values, strings, booleans and nulls are kept as `other`. A
 * repeated key, a comment, or anything that does not read gives undefined.
 */
function dictAt(file: Uint8Array, at: number): [Map<string, Value>, number] | undefined {
  if (file[at] !== 60 || file[at + 1] !== 60) return undefined;
  // Each open dictionary keeps the key and value it was last given, so a reference after them is found at once.
  type OpenDict = { kind: 'dict'; map: Map<string, Value>; key: string | undefined; lastKey: string | undefined; last: Value | undefined };
  type Open = OpenDict | { kind: 'array'; items: Value[] };
  const newDict = (): OpenDict => ({ kind: 'dict', map: new Map(), key: undefined, lastKey: undefined, last: undefined });
  const stack: Open[] = [newDict()];
  let pos = at + 2;
  const put = (value: Value): boolean => {
    const top = stack[stack.length - 1]!;
    if (top.kind === 'array') {
      top.items.push(stack.length > 2 ? otherValue : value);
      return top.items.length <= 2 * maxSections * 1024;
    }
    if (top.key === undefined) return false;
    if (top.map.has(top.key) || top.map.size >= maxDictKeys) return false;
    const kept = stack.length > 2 ? otherValue : value;
    top.map.set(top.key, kept);
    top.lastKey = top.key;
    top.last = kept;
    top.key = undefined;
    return true;
  };
  while (pos < file.length) {
    pos = skipSpace(file, pos);
    const byte = file[pos];
    if (byte === undefined || byte === 37) return undefined;
    const top = stack[stack.length - 1]!;
    if (byte === 47) {
      const name = nameAt(file, pos + 1);
      if (!name) return undefined;
      pos = name[1];
      if (top.kind === 'dict' && top.key === undefined) top.key = name[0];
      else if (!put({ name: name[0] })) return undefined;
    } else if (byte === 60 && file[pos + 1] === 60) {
      if (stack.length >= 32) return undefined;
      stack.push(newDict());
      pos += 2;
    } else if (byte === 62 && file[pos + 1] === 62) {
      if (top.kind !== 'dict' || top.key !== undefined) return undefined;
      stack.pop();
      pos += 2;
      if (stack.length === 0) return [top.map, pos];
      if (!put(top.map)) return undefined;
    } else if (byte === 91) {
      if (stack.length >= 32) return undefined;
      stack.push({ kind: 'array', items: [] });
      pos++;
    } else if (byte === 93) {
      if (top.kind !== 'array') return undefined;
      stack.pop();
      pos++;
      if (!put(top.items)) return undefined;
    } else if (byte === 40 || byte === 60) {
      const end = skipString(file, pos);
      if (end === undefined || !put(otherValue)) return undefined;
      pos = end;
    } else if (byteClass[byte] === 0) {
      let end = pos;
      while (end < file.length && byteClass[file[end]!] === 0) end++;
      const word = String.fromCharCode(...file.subarray(pos, Math.min(end, pos + 40)));
      if (end - pos > 32) return undefined;
      pos = end;
      if (/^\d+$/.test(word)) {
        if (!put(Number(word))) return undefined;
      } else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
        if (!put(realValue)) return undefined;
      } else if (word === 'R') {
        // The two whole numbers just before make one reference.
        const items = top.kind === 'array' ? top.items : undefined;
        if (items) {
          if (items.length < 2 || typeof items[items.length - 1] !== 'number' || typeof items[items.length - 2] !== 'number') return undefined;
          items.splice(items.length - 2, 2, { ref: true });
        } else return undefined;
      } else if (word === 'true' || word === 'false' || word === 'null') {
        if (!put(otherValue)) return undefined;
      } else return undefined;
    } else return undefined;
    // In a dictionary, a value of two whole numbers and R is one reference.
    if (top.kind === 'dict' && top.key === undefined && stack[stack.length - 1] === top) {
      const save = pos;
      const gen = wholeAt(file, skipSpace(file, pos));
      if (gen && typeof top.last === 'number' && top.lastKey !== undefined) {
        const r = skipSpace(file, gen[1]);
        if (file[r] === 82 && byteClass[file[r + 1] ?? 32] !== 0) {
          top.last = { ref: true };
          top.map.set(top.lastKey, top.last);
          pos = r + 1;
          continue;
        }
      }
      pos = save;
    }
  }
  return undefined;
}

const isWhole = (value: Value | undefined): value is number => typeof value === 'number';
const nameOf = (value: Value | undefined) => (typeof value === 'object' && value !== null && 'name' in value ? value.name : undefined);

/** Reads `N G obj` at `at`: [number, generation, end], or undefined. */
function objHeaderAt(file: Uint8Array, at: number): [number, number, number] | undefined {
  const num = wholeAt(file, at);
  if (!num || file[num[1]] !== 32) return undefined;
  const gen = wholeAt(file, num[1] + 1);
  if (!gen || file[gen[1]] !== 32 || !holds(file, gen[1] + 1, kwObj)) return undefined;
  const end = gen[1] + 4;
  if (end < file.length && byteClass[file[end]!] === 0) return undefined;
  return [num[0], gen[0], end];
}

/** The stream object at `at`, numbered `num` with generation 0: its dictionary and data, or undefined. */
function streamAt(file: Uint8Array, at: number, num: number): { dict: Map<string, Value>; data: Uint8Array } | undefined {
  const head = objHeaderAt(file, at);
  if (!head || head[0] !== num || head[1] !== 0) return undefined;
  const read = dictAt(file, skipSpace(file, head[2]));
  if (!read) return undefined;
  const [dict, after] = read;
  let pos = skipSpace(file, after);
  if (!holds(file, pos, kwStream)) return undefined;
  pos += kwStream.length;
  if (file[pos] === 13 && file[pos + 1] === 10) pos += 2;
  else if (file[pos] === 10) pos += 1;
  else return undefined;
  const length = dict.get('Length');
  if (!isWhole(length) || pos + length > file.length) return undefined;
  let end = pos + length;
  if (file[end] === 13) end++;
  if (file[end] === 10) end++;
  if (!holds(file, end, kwEndstream)) return undefined;
  return { dict, data: file.subarray(pos, pos + length) };
}

/** Cross-reference entries read so far, in growing typed arrays: object number, type, and the two fields. */
class Entries {
  count = 0;
  top = 0;
  nums = new Uint32Array(1024);
  types = new Uint8Array(1024);
  a = new Uint32Array(1024);
  b = new Uint32Array(1024);
  add(num: number, type: number, a: number, b: number): boolean {
    if (this.count >= maxEntries || num > maxNumber) return false;
    if (num > this.top) this.top = num;
    if (this.count === this.nums.length) {
      const grow = <T extends Uint32Array | Uint8Array>(old: T, make: (n: number) => T) => {
        const next = make(old.length * 2);
        next.set(old);
        return next;
      };
      this.nums = grow(this.nums, (n) => new Uint32Array(n));
      this.types = grow(this.types, (n) => new Uint8Array(n));
      this.a = grow(this.a, (n) => new Uint32Array(n));
      this.b = grow(this.b, (n) => new Uint32Array(n));
    }
    this.nums[this.count] = num;
    this.types[this.count] = type;
    this.a[this.count] = a;
    this.b[this.count] = b;
    this.count++;
    return true;
  }
}

/**
 * The entries that apply, by object number: the first seen, newest section first, as qpdf inserts them. An index of
 * entry indexes addressed by the number itself (at most `maxNumber`, so at most 32 MiB), so no choice of numbers can
 * make a lookup walk. Gives undefined when a section names a number twice.
 */
function indexEntries(entries: Entries, sectionStarts: number[]): { find: (num: number) => number } | undefined {
  const top = entries.top;
  const slots = new Int32Array(top + 1).fill(-1);
  let section = 0;
  for (let index = 0; index < entries.count; index++) {
    while (section + 1 < sectionStarts.length && index >= sectionStarts[section + 1]!) section++;
    const num = entries.nums[index]!;
    const found = slots[num]!;
    if (found === -1) slots[num] = index;
    else if (found >= sectionStarts[section]!) return undefined;
  }
  return {
    find: (num) => (num <= top ? slots[num]! : -1),
  };
}

/**
 * Undoes PNG predictors on rows of `columns` bytes, one byte a pixel, each row led by its filter type: the data, or
 * undefined for a filter type past 4 or a cut row. Exported for its test against decode.ts's rows, fed whole or in
 * `pieces` of the sizes given; the estimate itself undoes rows one at a time as they are unpacked (`RowUndo`). A
 * deliberate copy of decode.ts's rule, which is not in the shared reading's file.
 */
export function undoPredictor(data: Uint8Array, columns: number, pieces: readonly number[] = [data.length]): Uint8Array | undefined {
  if (data.length % (columns + 1) !== 0) return undefined;
  const undo = new RowUndo(columns);
  const out = new Uint8Array((data.length / (columns + 1)) * columns);
  let at = 0;
  const take = (row: Uint8Array) => {
    out.set(row, at);
    at += columns;
    return true;
  };
  // Fed in pieces of the sizes given, in turn, as the decompressor hands them on.
  for (let from = 0, k = 0; from < data.length; k++) {
    const to = Math.min(data.length, from + Math.max(1, pieces[k % pieces.length]!));
    if (!undo.feed(data.subarray(from, to), take)) return undefined;
    from = to;
  }
  return undo.pending === 0 ? out : undefined;
}

/**
 * PNG predictor rows undone as bytes arrive, one row held. Bytes are copied one by one and the row handed on is one
 * view made once, so a stream of a million short rows makes no object per row.
 */
class RowUndo {
  prior: Uint8Array;
  row: Uint8Array;
  out: Uint8Array;
  pending = 0;
  constructor(readonly columns: number) {
    this.prior = new Uint8Array(columns);
    this.row = new Uint8Array(columns + 1);
    this.out = this.row.subarray(1);
  }
  feed(chunk: Uint8Array, take: (row: Uint8Array) => boolean): boolean {
    const width = this.columns + 1;
    const row = this.row;
    for (let i = 0; i < chunk.length; ) {
      const take1 = Math.min(width - this.pending, chunk.length - i);
      for (let j = 0; j < take1; j++) row[this.pending + j] = chunk[i + j]!;
      this.pending += take1;
      i += take1;
      if (this.pending < width) break;
      this.pending = 0;
      const type = row[0]!;
      const out = this.out;
      const prior = this.prior;
      for (let x = 0; x < this.columns; x++) {
        const left = x > 0 ? out[x - 1]! : 0;
        const up = prior[x]!;
        if (type === 0) continue;
        if (type === 1) out[x] = (out[x]! + left) & 255;
        else if (type === 2) out[x] = (out[x]! + up) & 255;
        else if (type === 3) out[x] = (out[x]! + ((left + up) >> 1)) & 255;
        else if (type === 4) {
          const upLeft = x > 0 ? prior[x - 1]! : 0;
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          out[x] = (out[x]! + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 255;
        } else return false;
      }
      this.prior.set(out);
      if (!take(out)) return false;
    }
    return true;
  }
}

/** Why the estimate stopped early: the bound passed the limit, or anything that gives no answer. */
const enum Stop {
  Over = 1,
  None = 2,
}

/** The work budget, shared by every stream unpacked. */
type Budget = { work: number };

/**
 * Unpacks `data` with the decompressor `start` gives, a piece at a time, each piece written only once the decompressor
 * is ready for it, while its output is read and handed to `take` alongside (never "write, then read", which can stall).
 * Gives true when the data ended cleanly, false when `take` said to stop; on a stop the reader is cancelled and the
 * writer aborted, with every promise handled. A failure of the decompressor is thrown, after both ends are let go.
 * Also used by page-resources.ts (bound-final-check) and repack.ts (bound-stream-unpacking), so every engine counts the
 * browser's unpacking the same way. `data` may be pieces given one at a time (each written 4 KiB at a time), so a step
 * before it need not hold its whole output; `accepted`, when given, is told the length of each write once the
 * decompressor has taken it, so a caller knows how much input was taken before a failure.
 */
export async function unpack(start: InflateStart, data: Uint8Array | Iterable<Uint8Array>, take: (chunk: Uint8Array) => boolean, accepted?: (bytes: number) => void): Promise<boolean> {
  const { readable, writable } = start();
  const writer = writable.getWriter();
  const reader = readable.getReader();
  const ignore = () => {};
  writer.closed.catch(ignore);
  reader.closed.catch(ignore);
  let stopped = false;
  let failure: { error: unknown } | undefined;
  const ends: Promise<unknown>[] = [];
  const stop = () => {
    if (stopped) return;
    stopped = true;
    ends.push(reader.cancel().catch(ignore), writer.abort().catch(ignore));
  };
  const pieces: Iterable<Uint8Array> = data instanceof Uint8Array ? [data] : data;
  const writing = (async () => {
    for (const given of pieces) {
      for (let at = 0; at < given.length; at += piece) {
        await writer.ready;
        if (stopped) return;
        const part = given.subarray(at, Math.min(at + piece, given.length));
        const written = writer.write(part);
        if (accepted) written.then(() => accepted(part.length), ignore);
        else written.catch(ignore);
      }
    }
    await writer.ready;
    if (!stopped) await writer.close();
  })().catch((error: unknown) => {
    if (stopped) return;
    failure ??= { error };
    stop();
  });
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        ended = true;
        break;
      }
      if (!take(value)) break;
    }
  } catch (error) {
    failure ??= { error };
  }
  if (!ended || failure) stop();
  await writing;
  await Promise.all(ends);
  if (failure) throw failure.error;
  return ended;
}

/** One cross-reference section found on the `/Prev` chain, before its entries are read. */
type Section =
  | { kind: 'table'; subsections: [number, number, number][]; size: number }
  | { kind: 'stream'; data: Uint8Array; flate: boolean; columns: number; w: [number, number, number]; index: number[]; size: number };

/**
 * Reads the section at `at`: its kind and where its entries are, with its trailer or stream dictionary. At most
 * `subsectionsLeft` subsections (or `/Index` pairs) are kept; past that, undefined.
 */
function sectionAt(file: Uint8Array, at: number, subsectionsLeft: number, num?: number): { section: Section; dict: Map<string, Value> } | undefined {
  if (holds(file, at, kwXref)) {
    let pos = at + kwXref.length;
    if (byteClass[file[pos] ?? 0] !== 1) return undefined;
    const subsections: [number, number, number][] = [];
    for (;;) {
      pos = skipSpace(file, pos);
      if (holds(file, pos, kwTrailer)) break;
      const start = wholeAt(file, pos);
      if (!start || file[start[1]] !== 32) return undefined;
      const count = wholeAt(file, start[1] + 1);
      if (!count) return undefined;
      pos = count[1];
      while (file[pos] === 32) pos++;
      if (file[pos] === 13 && file[pos + 1] === 10) pos += 2;
      else if (file[pos] === 10 || file[pos] === 13) pos++;
      else return undefined;
      if (pos + count[0] * 20 > file.length || subsections.length >= subsectionsLeft) return undefined;
      subsections.push([start[0], count[0], pos]);
      pos += count[0] * 20;
    }
    const read = dictAt(file, skipSpace(file, pos + kwTrailer.length));
    if (!read) return undefined;
    const size = read[0].get('Size');
    if (!isWhole(size)) return undefined;
    return { section: { kind: 'table', subsections, size }, dict: read[0] };
  }
  const head = objHeaderAt(file, at);
  if (!head || (num !== undefined && head[0] !== num)) return undefined;
  const stream = streamAt(file, at, head[0]);
  if (!stream) return undefined;
  const { dict, data } = stream;
  if (nameOf(dict.get('Type')) !== 'XRef') return undefined;
  const size = dict.get('Size');
  const w = dict.get('W');
  if (!isWhole(size) || !Array.isArray(w) || w.length !== 3 || !w.every((n) => isWhole(n) && n <= 8) || (w[0] as number) < 1) return undefined;
  const widths = w as [number, number, number];
  const indexValue = dict.get('Index') ?? [0, size];
  if (!Array.isArray(indexValue) || indexValue.length % 2 !== 0 || indexValue.length / 2 > subsectionsLeft || !indexValue.every(isWhole)) return undefined;
  const filter = dict.get('Filter');
  if (filter !== undefined && nameOf(filter) !== 'FlateDecode') return undefined;
  const parms = dict.get('DecodeParms');
  let columns = 0;
  if (parms !== undefined) {
    if (!(parms instanceof Map) || filter === undefined) return undefined;
    for (const key of parms.keys()) if (!['Predictor', 'Columns', 'Colors', 'BitsPerComponent'].includes(key)) return undefined;
    const predictor = parms.get('Predictor');
    if (!isWhole(predictor) || predictor < 10 || predictor > 15) return undefined;
    const colors = parms.get('Colors');
    const bits = parms.get('BitsPerComponent');
    if ((colors !== undefined && colors !== 1) || (bits !== undefined && bits !== 8)) return undefined;
    columns = widths[0] + widths[1] + widths[2];
    if (parms.get('Columns') !== columns) return undefined;
  }
  return { section: { kind: 'stream', data, flate: filter !== undefined, columns, w: widths, index: indexValue as number[], size }, dict };
}

/** The offset the last `startxref` in the file's last 1,024 bytes gives, as qpdf takes it, or undefined. */
function lastStartxref(file: Uint8Array): number | undefined {
  const from = Math.max(0, file.length - 1024);
  let at = -1;
  for (let i = file.length - kwStartxref.length; i >= from; i--) {
    if (holds(file, i, kwStartxref)) {
      at = i;
      break;
    }
  }
  if (at < 0) return undefined;
  let pos = skipSpace(file, at + kwStartxref.length);
  const offset = wholeAt(file, pos);
  if (!offset) return undefined;
  pos = skipSpace(file, offset[1]);
  if (!holds(file, pos, kwEof)) return undefined;
  if (skipSpace(file, pos + kwEof.length) !== file.length) return undefined;
  return offset[0] < file.length ? offset[0] : undefined;
}

/** The estimate's running state, shared across streams. */
type Run = { bound: number; limit: number; budget: Budget; ratioStop: boolean };

/**
 * Reads one object stream's unpacked data as it arrives, one forward pass with no recursion: the header's pairs, then
 * each object the cross-reference places at that index, counting its strings into `run.bound`. Every rule it is not
 * certain of stops it with no answer.
 */
class ObjectStreamScan {
  pos = 0;
  // Header.
  nums = new Uint32Array(64);
  offs = new Uint32Array(64);
  pairs = 0;
  numbers = 0;
  inNumber = false;
  number = 0;
  digits = 0;
  // Body.
  phase: 'header' | 'gap' | 'top' | 'value' = 'header';
  k = -1;
  target = 0;
  valueLimit = Number.POSITIVE_INFINITY;
  // Value state: the open containers, and the token being read.
  depth = 0;
  kinds = new Uint8Array(maxDepth + 1);
  expectKey = new Uint8Array(maxDepth + 1);
  refStage = new Uint8Array(maxDepth + 1);
  keyStart = new Int32Array(maxDepth + 1);
  keySets: (Set<number> | undefined)[] = [];
  keys = new Uint32Array(64);
  keyCount = 0;
  token: 'none' | 'lt' | 'gt' | 'lit' | 'esc' | 'oct' | 'cr' | 'esccr' | 'hex' | 'name' | 'word' = 'none';
  litDepth = 0;
  oct = 0;
  octDigits = 0;
  hexHigh = -1;
  nameHash = 0;
  nameEscape = 0;
  nameEscapeValue = 0;
  word = new Uint8Array(33);
  wordLength = 0;
  // What the object being read counts so far: added to the sum only once the object has been read in full, as a later
  // byte of it (a repeated key, an unknown word, a string left open) can mean qpdf lists less of it.
  counted = 0;
  // The string being counted: decoded bytes so far, its mark, and UTF-16 pairing.
  strLength = 0;
  strMode = 0;
  strFirst = 0;
  strSecond = 0;
  half = -1;
  high = false;

  constructor(
    readonly stream: number,
    readonly n: number,
    readonly first: number,
    readonly entries: Entries,
    readonly find: (num: number) => number,
    readonly run: Run,
  ) {}

  /** Starts object `k` of the header once the data reaches its offset. */
  begin(): Stop | 0 {
    const k = this.k;
    const at = this.find(this.nums[k]!);
    const entries = this.entries;
    this.valueLimit = k + 1 < this.pairs ? this.first + this.offs[k + 1]! : Number.POSITIVE_INFINITY;
    if (at >= 0 && entries.types[at] === 2 && entries.a[at] === this.stream) {
      if (entries.b[at] !== k) return Stop.None;
      this.phase = 'top';
      this.counted = 0;
    } else this.phase = 'gap';
    this.target = this.valueLimit;
    return 0;
  }

  /**
   * Moves to the next object once a counted one has ended, adding what it counted to the sum (the bytes after it, up to
   * the next object, are passed over).
   */
  next(): void {
    this.run.bound += this.counted;
    this.counted = 0;
    this.phase = 'gap';
    this.target = this.valueLimit;
  }

  // Decoded string bytes, counted by qpdf's rule for the string's mark.
  emit(byte: number): Stop | 0 {
    const mode = this.strMode;
    if (mode === 1) {
      this.counted++;
      return 0;
    }
    if (mode === 0) {
      const n = this.strLength++;
      if (n === 0) this.strFirst = byte;
      else if (n === 1) {
        this.strSecond = byte;
        if (this.strFirst === 0xfe && byte === 0xff) this.strMode = 2;
        else if (this.strFirst === 0xff && byte === 0xfe) this.strMode = 3;
        else if (!(this.strFirst === 0xef && byte === 0xbb)) {
          this.strMode = 1;
          this.counted += 2;
        }
      } else if (byte === 0xbf) this.strMode = 4;
      else {
        this.strMode = 1;
        this.counted += 3;
      }
      return 0;
    }
    if (mode === 4) return 0;
    if (this.half < 0) {
      this.half = byte;
      return 0;
    }
    const unit = mode === 2 ? (this.half << 8) | byte : (byte << 8) | this.half;
    this.half = -1;
    if (unit >= 0xd800 && unit <= 0xdbff) this.high = true;
    else if (unit >= 0xdc00 && unit <= 0xdfff) {
      if (this.high) this.counted++;
      this.high = false;
    } else {
      this.high = false;
      this.counted++;
    }
    return 0;
  }

  startString(): void {
    this.strLength = 0;
    this.strMode = 0;
    this.half = -1;
    this.high = false;
  }

  endString(): Stop | 0 {
    if (this.strMode === 0) this.counted += this.strLength;
    return this.value(0);
  }

  // A whole value or token has been read in the open container (kind: 0 string, 1 name, 2 whole number, 3 other
  // number or keyword value, 4 R, 5 open array, 6 open dict, 7 close array, 8 close dict).
  value(kind: number): Stop | 0 {
    const d = this.depth;
    if (d === 0) {
      // A counted object's own value: a string, or a container being opened.
      if (kind === 5 || kind === 6) return this.open(kind);
      if (kind === 0) {
        this.next();
        return 0;
      }
      return Stop.None;
    }
    const container = this.kinds[d];
    if (container === 2) {
      // A dictionary: a name key, then a value; a value of two whole numbers and R is one reference.
      if (this.expectKey[d]) {
        if (kind === 1) {
          if (this.refStage[d] === 2) return Stop.None;
          this.expectKey[d] = 0;
          this.refStage[d] = 0;
          return this.addKey(this.nameHash);
        }
        if (kind === 2 && this.refStage[d] === 1) {
          this.refStage[d] = 2;
          return 0;
        }
        if (kind === 4 && this.refStage[d] === 2) {
          this.refStage[d] = 0;
          return 0;
        }
        if (kind === 8 && this.refStage[d] !== 2) return this.close();
        return Stop.None;
      }
      if (kind === 4 || kind === 7 || kind === 8) return Stop.None;
      this.expectKey[d] = 1;
      this.refStage[d] = kind === 2 ? 1 : 0;
      if (kind === 5 || kind === 6) return this.open(kind);
      return 0;
    }
    // An array: R needs two whole numbers just before it.
    if (kind === 2) {
      if (this.refStage[d]! < 2) this.refStage[d]!++;
      return 0;
    }
    if (kind === 4) {
      if (this.refStage[d]! < 2) return Stop.None;
      this.refStage[d] = 0;
      return 0;
    }
    this.refStage[d] = 0;
    if (kind === 7) return this.close();
    if (kind === 8) return Stop.None;
    if (kind === 5 || kind === 6) return this.open(kind);
    return 0;
  }

  open(kind: number): Stop | 0 {
    if (this.depth >= maxDepth) return Stop.None;
    const d = ++this.depth;
    this.kinds[d] = kind === 5 ? 1 : 2;
    this.expectKey[d] = 1;
    this.refStage[d] = 0;
    this.keyStart[d] = this.keyCount;
    this.keySets[d] = undefined;
    return 0;
  }

  close(): Stop | 0 {
    const d = this.depth;
    if (this.kinds[d] === 2) {
      this.keyCount = this.keyStart[d]!;
      this.keySets[d] = undefined;
    }
    this.depth--;
    if (this.depth === 0) this.next();
    return 0;
  }

  /** Remembers a key of the open dictionary by its hash: a repeat (or a hash met twice) gives no answer. */
  addKey(signed: number): Stop | 0 {
    // Held unsigned, as the key store holds it.
    const hash = signed >>> 0;
    const d = this.depth;
    const from = this.keyStart[d]!;
    const set = this.keySets[d];
    if (set) {
      if (set.has(hash)) return Stop.None;
      set.add(hash);
    } else {
      for (let i = from; i < this.keyCount; i++) if (this.keys[i] === hash) return Stop.None;
      if (this.keyCount - from >= 16) {
        const made = new Set<number>();
        for (let i = from; i < this.keyCount; i++) made.add(this.keys[i]!);
        made.add(hash);
        this.keySets[d] = made;
      }
    }
    if (this.keyCount >= maxOpenKeys) return Stop.None;
    if (this.keyCount === this.keys.length) {
      const grown = new Uint32Array(this.keys.length * 2);
      grown.set(this.keys);
      this.keys = grown;
    }
    this.keys[this.keyCount++] = hash;
    return 0;
  }

  /** A number or keyword token has ended. */
  endWord(): Stop | 0 {
    const w = this.word;
    const n = this.wordLength;
    if (n > 32) return Stop.None;
    let digits = 0;
    let dots = 0;
    let signs = 0;
    for (let i = 0; i < n; i++) {
      const c = w[i]!;
      if (c >= 48 && c <= 57) digits++;
      else if (c === 46) dots++;
      else if ((c === 43 || c === 45) && i === 0) signs++;
      else {
        digits = -1;
        break;
      }
    }
    if (digits > 0 && dots <= 1) return this.value(dots === 0 && signs === 0 ? 2 : 3);
    const is = (text: string) => {
      if (n !== text.length) return false;
      for (let i = 0; i < n; i++) if (w[i] !== text.charCodeAt(i)) return false;
      return true;
    };
    if (n === 1 && w[0] === 82) return this.value(4);
    if (is('true') || is('false') || is('null')) return this.value(3);
    return Stop.None;
  }

  /** The header's pairs, read as numbers arrive. */
  headerNumber(value: number): Stop | 0 {
    // qpdf refuses a header number past 2^31 - 1 (its listing fails), and the pairs are kept in 32-bit arrays, where a
    // larger number would read as another (2^32 + 5 as 5): no answer.
    if (value > 0x7fffffff) return Stop.None;
    if (this.numbers % 2 === 0) {
      if (this.pairs >= this.n || this.pairs >= maxPairs) return Stop.None;
      if (this.pairs === this.nums.length) {
        const nums = new Uint32Array(this.nums.length * 2);
        nums.set(this.nums);
        this.nums = nums;
        const offs = new Uint32Array(this.offs.length * 2);
        offs.set(this.offs);
        this.offs = offs;
      }
      this.nums[this.pairs] = value;
    } else {
      if (this.pairs > 0 && value <= this.offs[this.pairs - 1]!) return Stop.None;
      this.offs[this.pairs++] = value;
    }
    this.numbers++;
    return 0;
  }

  endHeader(): Stop | 0 {
    if (this.inNumber) {
      this.inNumber = false;
      if (this.headerNumber(this.number)) return Stop.None;
    }
    if (this.pairs !== this.n || this.numbers !== 2 * this.n) return Stop.None;
    // qpdf finds an object by its number in the header, not by the index its entry names, and takes the last pair of
    // a repeated number: every pair whose entry names this stream must be at the index named, checked before anything
    // in the stream is counted.
    const entries = this.entries;
    for (let k = 0; k < this.pairs; k++) {
      const at = this.find(this.nums[k]!);
      if (at >= 0 && entries.types[at] === 2 && entries.a[at] === this.stream && entries.b[at] !== k) return Stop.None;
    }
    // The gap below moves to object 0 when the data reaches its offset.
    this.k = -1;
    this.phase = 'gap';
    this.target = this.first + this.offs[0]!;
    return 0;
  }

  /** Reads one piece of unpacked data. */
  feed(chunk: Uint8Array): Stop | 0 {
    const start = this.pos;
    const length = chunk.length;
    let i = 0;
    while (i < length) {
      const at = start + i;
      if (this.phase === 'header') {
        if (at === this.first) {
          // A number touching /First goes on into the data in qpdf's reading unless a delimiter follows.
          if (this.inNumber && byteClass[chunk[i]!] === 0) return Stop.None;
          if (this.endHeader()) return Stop.None;
          continue;
        }
        // The header's digits and whitespace, in a tight loop up to /First or the piece's end.
        const end = Math.min(length, this.first - start);
        let inNumber = this.inNumber;
        let number = this.number;
        let digits = this.digits;
        for (; i < end; i++) {
          const byte = chunk[i]!;
          if (byte >= 48 && byte <= 57) {
            if (!inNumber) {
              inNumber = true;
              number = 0;
              digits = 0;
            }
            number = number * 10 + byte - 48;
            if (++digits > 10) return Stop.None;
          } else if (byteClass[byte] === 1) {
            if (inNumber) {
              inNumber = false;
              if (this.headerNumber(number)) return Stop.None;
            }
          } else return Stop.None;
        }
        this.inNumber = inNumber;
        this.number = number;
        this.digits = digits;
        continue;
      }
      if (this.phase === 'gap') {
        // Past the last object: the rest is passed over.
        if (this.target === Number.POSITIVE_INFINITY) break;
        const skip = Math.min(length - i, this.target - at);
        i += skip;
        if (start + i === this.target) {
          this.k++;
          if (this.k >= this.pairs) {
            this.target = Number.POSITIVE_INFINITY;
            continue;
          }
          if (this.begin()) return Stop.None;
        }
        continue;
      }
      // Inside a counted object: never past the next object's offset.
      if (at >= this.valueLimit) {
        if (this.phase === 'top' && this.token === 'none') {
          // Only whitespace reached the next object: nothing to count.
          this.next();
          continue;
        }
        return Stop.None;
      }
      const stop = Math.min(length, this.valueLimit - start);
      const byte = chunk[i]!;
      switch (this.token) {
        case 'none': {
          const cls = byteClass[byte];
          if (cls === 1) {
            i++;
            break;
          }
          if (this.phase === 'top' && byte !== 40 && byte !== 60 && byte !== 91) {
            // Not a string, array or dictionary: nothing qpdf lists for it is counted.
            this.next();
            i++;
            break;
          }
          this.phase = 'value';
          i++;
          if (byte === 40) {
            this.token = 'lit';
            this.litDepth = 0;
            this.startString();
          } else if (byte === 60) this.token = 'lt';
          else if (byte === 62) this.token = 'gt';
          else if (byte === 91) {
            if (this.value(5)) return Stop.None;
          } else if (byte === 93) {
            if (this.value(7)) return Stop.None;
          } else if (byte === 47) {
            this.token = 'name';
            this.nameHash = 0x811c9dc5;
            this.nameEscape = 0;
          } else if (cls === 0) {
            this.token = 'word';
            this.word[0] = byte;
            this.wordLength = 1;
          } else return Stop.None;
          break;
        }
        case 'lit': {
          if (this.strMode === 1) {
            // Plain bytes, counted in a run.
            let j = i;
            while (j < stop) {
              const c = chunk[j]!;
              if (c === 92 || c === 40 || c === 41 || c === 13) break;
              j++;
            }
            this.counted += j - i;
            i = j;
            if (i >= stop) break;
          }
          const c = chunk[i++]!;
          if (c === 92) this.token = 'esc';
          else if (c === 40) {
            this.litDepth++;
            this.emit(40);
          } else if (c === 41) {
            if (this.litDepth === 0) {
              this.token = 'none';
              if (this.endString()) return Stop.None;
            } else {
              this.litDepth--;
              this.emit(41);
            }
          } else if (c === 13) {
            this.emit(10);
            this.token = 'cr';
          } else this.emit(c);
          break;
        }
        case 'cr':
          if (byte === 10) i++;
          this.token = 'lit';
          break;
        case 'esccr':
          if (byte === 10) i++;
          this.token = 'lit';
          break;
        case 'esc': {
          i++;
          this.token = 'lit';
          if (byte === 110) this.emit(10);
          else if (byte === 114) this.emit(13);
          else if (byte === 116) this.emit(9);
          else if (byte === 98) this.emit(8);
          else if (byte === 102) this.emit(12);
          else if (byte >= 48 && byte <= 55) {
            this.token = 'oct';
            this.oct = byte - 48;
            this.octDigits = 1;
          } else if (byte === 13) this.token = 'esccr';
          else if (byte === 10) {
            // A backslash before a line end decodes to nothing.
          } else this.emit(byte);
          break;
        }
        case 'oct': {
          if (byte >= 48 && byte <= 55 && this.octDigits < 3) {
            this.oct = this.oct * 8 + byte - 48;
            this.octDigits++;
            i++;
            if (this.octDigits < 3) break;
          }
          // A value past 255 might be read as another byte than ours, which matters only for a mark or a UTF-16 unit.
          if (this.oct > 255 && this.strMode !== 1) return Stop.None;
          this.emit(this.oct & 255);
          this.token = 'lit';
          break;
        }
        case 'hex': {
          i++;
          const digit = hexValue[byte]!;
          if (digit >= 0) {
            if (this.hexHigh < 0) this.hexHigh = digit;
            else {
              this.emit(this.hexHigh * 16 + digit);
              this.hexHigh = -1;
            }
          } else if (byte === 62) {
            if (this.hexHigh >= 0) this.emit(this.hexHigh * 16);
            this.token = 'none';
            if (this.endString()) return Stop.None;
          } else if (byteClass[byte] !== 1) return Stop.None;
          break;
        }
        case 'lt':
          if (byte === 60) {
            i++;
            this.token = 'none';
            if (this.value(6)) return Stop.None;
          } else {
            this.token = 'hex';
            this.hexHigh = -1;
            this.startString();
          }
          break;
        case 'gt':
          if (byte !== 62) return Stop.None;
          i++;
          this.token = 'none';
          if (this.value(8)) return Stop.None;
          break;
        case 'name': {
          if (this.nameEscape > 0) {
            const digit = hexValue[byte]!;
            if (digit < 0) return Stop.None;
            this.nameEscapeValue = this.nameEscapeValue * 16 + digit;
            i++;
            if (++this.nameEscape === 3) {
              if (this.nameEscapeValue === 0) return Stop.None;
              this.nameHash = Math.imul(this.nameHash ^ this.nameEscapeValue, 0x01000193);
              this.nameEscape = 0;
            }
            break;
          }
          if (byteClass[byte] !== 0) {
            this.token = 'none';
            if (this.value(1)) return Stop.None;
            break;
          }
          i++;
          if (byte === 35) {
            this.nameEscape = 1;
            this.nameEscapeValue = 0;
          } else this.nameHash = Math.imul(this.nameHash ^ byte, 0x01000193);
          break;
        }
        case 'word': {
          if (byteClass[byte] !== 0) {
            this.token = 'none';
            if (this.endWord()) return Stop.None;
            break;
          }
          if (this.wordLength > 32) return Stop.None;
          this.word[this.wordLength++] = byte;
          i++;
          break;
        }
      }
      if (this.run.bound > this.run.limit) return Stop.Over;
    }
    this.pos = start + length;
    return this.run.bound > this.run.limit ? Stop.Over : 0;
  }

  /** The data has ended: a header or counted value still open gives no answer. */
  end(): Stop | 0 {
    if (this.phase === 'header') return this.pos === this.first ? this.endHeader() : Stop.None;
    if (this.phase === 'gap') return 0;
    if (this.phase === 'top' && this.token === 'none') return 0;
    return Stop.None;
  }
}

/**
 * The estimate: `'over'` when the listing qpdf would write of `file` must pass `limit`, or undefined. With
 * `ratioStop` off and an infinite limit (tests only, `listingBound`), it runs to the end and gives the full sum.
 */
async function estimate(file: Uint8Array, limit: number, start: InflateStart, ratioStop: boolean): Promise<{ over: boolean; bound: number } | undefined> {
  if (!holds(file, 0, ascii('%PDF-'))) return undefined;
  // Nothing in the file can unpack past the limit.
  if (ratioStop && file.length * deflateRatio <= limit) return undefined;
  const first = lastStartxref(file);
  if (first === undefined) return undefined;

  // The sections, newest first, along the /Prev chain.
  const sections: Section[] = [];
  const seen = new Set<number>();
  let claimed = 0;
  // Subsections and /Index pairs across every section, held to maxSubsections (an empty "4 0" subsection claims no entry).
  let subsectionsLeft = maxSubsections;
  for (let at: number | undefined = first; at !== undefined; ) {
    if (seen.has(at) || sections.length >= maxSections) return undefined;
    seen.add(at);
    const read = sectionAt(file, at, subsectionsLeft);
    if (!read) return undefined;
    const { section, dict } = read;
    if (dict.has('XRefStm') || dict.has('Encrypt')) return undefined;
    subsectionsLeft -= section.kind === 'table' ? section.subsections.length : section.index.length / 2;
    sections.push(section);
    claimed += section.kind === 'table' ? section.subsections.reduce((sum, s) => sum + s[1], 0) : section.index.reduce((sum, n, i) => (i % 2 ? sum + n : sum), 0);
    if (claimed > maxEntries) return undefined;
    const prev = dict.get('Prev');
    if (prev === undefined) at = undefined;
    else if (isWhole(prev) && prev < file.length) at = prev;
    else return undefined;
  }
  // A chain of classic tables cannot place anything in an object stream.
  if (!sections.some((section) => section.kind === 'stream')) return undefined;

  const run: Run = { bound: 0, limit, budget: { work: 0 }, ratioStop };
  const newestSize = sections[0]!.size;
  const entries = new Entries();
  const sectionStarts: number[] = [];
  for (const section of sections) {
    sectionStarts.push(entries.count);
    const add = (num: number, type: number, a: number, b: number): boolean => {
      if (num >= section.size || type > 2) return false;
      if (type === 2 && (num === 0 || num >= newestSize || a >= newestSize)) return false;
      return entries.add(num, type, a, b);
    };
    if (section.kind === 'table') {
      for (const [from, count, at] of section.subsections) {
        for (let k = 0; k < count; k++) {
          const e = at + k * 20;
          let offset = 0;
          let gen = 0;
          for (let d = 0; d < 10; d++) {
            const c = file[e + d]!;
            if (c < 48 || c > 57) return undefined;
            offset = offset * 10 + c - 48;
          }
          if (file[e + 10] !== 32) return undefined;
          for (let d = 11; d < 16; d++) {
            const c = file[e + d]!;
            if (c < 48 || c > 57) return undefined;
            gen = gen * 10 + c - 48;
          }
          const kind = file[e + 17];
          const end = (file[e + 18]! << 8) | file[e + 19]!;
          if (file[e + 16] !== 32 || (kind !== 110 && kind !== 102) || (end !== 0x200d && end !== 0x200a && end !== 0x0d0a)) return undefined;
          // Kept in 32-bit arrays, an offset of ten digits would wrap (2^32 plus an offset read as that offset, where
          // qpdf finds nothing): an offset past 2^32 - 1, an object's offset past the file's end, or a generation past
          // 65,535 gives no answer.
          if (offset > 0xffffffff || (kind === 110 && offset >= file.length) || gen > 65_535) return undefined;
          if (!add(from + k, kind === 110 ? 1 : 0, offset, gen)) return undefined;
        }
      }
      continue;
    }
    // An xref stream: rows of the three widths, after any predictor, numbered by /Index; exactly the rows listed.
    const [w0, w1, w2] = section.w;
    const rowWidth = w0 + w1 + w2;
    const index = section.index;
    let claimedRows = 0;
    for (let k = 1; k < index.length; k += 2) claimedRows += index[k]!;
    const rows = { read: 0, pair: 0, left: index[1] ?? 0, num: index[0] ?? 0, bad: false, pending: 0 };
    const readRow = (row: Uint8Array): boolean => {
      if (rows.read >= claimedRows) return (rows.bad = true), false;
      while (rows.left === 0) {
        rows.pair += 2;
        rows.num = index[rows.pair]!;
        rows.left = index[rows.pair + 1]!;
      }
      let type = 0;
      let a = 0;
      let b = 0;
      for (let i = 0; i < w0; i++) type = type * 256 + row[i]!;
      for (let i = w0; i < w0 + w1; i++) a = a * 256 + row[i]!;
      for (let i = w0 + w1; i < rowWidth; i++) b = b * 256 + row[i]!;
      if (a > 0xffffffff || b > 0xffffffff || !add(rows.num, type, a, b)) return (rows.bad = true), false;
      rows.read++;
      rows.num++;
      rows.left--;
      return true;
    };
    let feedRows: (chunk: Uint8Array) => boolean;
    if (section.columns > 0) {
      const undo = new RowUndo(section.columns);
      feedRows = (chunk) => {
        if (!undo.feed(chunk, readRow)) rows.bad = true;
        rows.pending = undo.pending;
        return !rows.bad;
      };
    } else {
      const held = new Uint8Array(rowWidth);
      feedRows = (chunk) => {
        for (let i = 0; i < chunk.length; ) {
          const take = Math.min(rowWidth - rows.pending, chunk.length - i);
          for (let j = 0; j < take; j++) held[rows.pending + j] = chunk[i + j]!;
          rows.pending += take;
          i += take;
          if (rows.pending === rowWidth) {
            rows.pending = 0;
            if (!readRow(held)) return false;
          }
        }
        return true;
      };
    }
    if (section.flate) {
      run.budget.work += streamCharge;
      const completed = await unpack(start, section.data, (chunk) => {
        run.budget.work += chunk.length;
        if (run.budget.work > estimateWork) return (rows.bad = true), false;
        return feedRows(chunk);
      });
      if (!completed) return undefined;
    } else if (!feedRows(section.data)) return undefined;
    if (rows.bad || rows.pending !== 0 || rows.read !== claimedRows) return undefined;
  }

  const table = indexEntries(entries, sectionStarts);
  if (!table) return undefined;
  const find = table.find;

  // Every in-use entry that applies must point at its own object, and the streams named are read.
  const streams = new Map<number, { data: Uint8Array; n: number; first: number }>();
  for (let at = 0; at < entries.count; at++) {
    if (table.find(entries.nums[at]!) !== at) continue;
    const type = entries.types[at]!;
    if (type === 1) {
      const head = objHeaderAt(file, entries.a[at]!);
      if (!head || head[0] !== entries.nums[at] || head[1] !== entries.b[at]) return undefined;
    } else if (type === 2) {
      const stream = entries.a[at]!;
      if (streams.has(stream)) continue;
      const own = find(stream);
      if (own < 0 || entries.types[own] !== 1 || entries.b[own] !== 0) return undefined;
      const read = streamAt(file, entries.a[own]!, stream);
      if (!read) return undefined;
      const { dict, data } = read;
      const n = dict.get('N');
      const firstAt = dict.get('First');
      if (nameOf(dict.get('Type')) !== 'ObjStm' || nameOf(dict.get('Filter')) !== 'FlateDecode') return undefined;
      if (!isWhole(n) || n < 1 || n > maxPairs || !isWhole(firstAt) || firstAt > 16 * 1024 * 1024) return undefined;
      for (const key of ['DecodeParms', 'DP', 'F', 'FFilter', 'FDecodeParms']) if (dict.has(key)) return undefined;
      streams.set(stream, { data, n, first: firstAt });
    }
  }
  if (streams.size === 0) return undefined;

  // The packed data left to read, for the ratio rule: what is unread could not unpack past the limit.
  let packedLeft = 0;
  for (const { data } of streams.values()) packedLeft += data.length;
  const couldPass = (extra: number) => !ratioStop || run.bound + extra + deflateRatio * packedLeft > limit;
  if (!couldPass(0)) return undefined;

  for (const [num, { data, n, first: firstAt }] of streams) {
    packedLeft -= data.length;
    if (!couldPass(deflateRatio * data.length)) return undefined;
    run.budget.work += streamCharge;
    if (run.budget.work > estimateWork) return undefined;
    const scan = new ObjectStreamScan(num, n, firstAt, entries, find, run);
    const state: { stopped: Stop | 0 } = { stopped: 0 };
    const completed = await unpack(start, data, (chunk) => {
      run.budget.work += chunk.length;
      state.stopped = scan.feed(chunk);
      if (state.stopped) return false;
      // Past the budget, or when the rest of this stream (at most the ratio times its packed size, less what was read)
      // and of the streams after it could no longer pass the limit: no answer.
      if (run.budget.work > estimateWork || !couldPass(scan.counted + Math.max(0, deflateRatio * data.length - scan.pos))) {
        state.stopped = Stop.None;
        return false;
      }
      return true;
    });
    if (state.stopped === Stop.Over) return { over: true, bound: run.bound };
    if (state.stopped || !completed || scan.end()) return undefined;
  }
  return { over: run.bound > limit, bound: run.bound };
}

/**
 * Whether qpdf's listing of `file` (no password) must pass `limit`: `'over'`, or undefined when it may not or when
 * anything was uncertain. `start` starts the browser's decompressor. It catches nothing: a failure of the
 * decompressor, or running out of memory, is thrown, and `listBounded` judges it.
 */
export async function estimateListing(file: Uint8Array, limit: number, start: InflateStart): Promise<'over' | undefined> {
  if (!(limit > 0) || !Number.isFinite(limit)) throw new Error(limitSentence);
  const result = await estimate(file, limit, start, true);
  return result?.over ? 'over' : undefined;
}

/** Tests only: the full bound, with the early stops off, or undefined when the estimate gives no answer. */
export async function listingBound(file: Uint8Array, start: InflateStart): Promise<number | undefined> {
  return (await estimate(file, Number.POSITIVE_INFINITY, start, false))?.bound;
}
