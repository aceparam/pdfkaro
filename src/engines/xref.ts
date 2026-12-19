// The cross-reference chain's reader, shared by the early listing estimate (listing-estimate.ts) and the opening
// count (opening.ts, bound-object-streams, task 0.1): the byte classes and small readers for numbers, names, strings and
// direct dictionaries, an object's header and a stream at an offset, one section of the chain (a classic table or a
// cross-reference stream), the last `startxref`, the entries read so far in typed arrays with the newest-first index
// qpdf keeps, and PNG predictor rows undone as bytes arrive. Moved from listing-estimate.ts with no change in
// behaviour; each caller applies its own rules to what is read. Imports nothing at run time. Nothing of the file goes
// into an error, a log or a message.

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
// Byte classes, as PDF's tokenizer has them: 0 regular, 1 whitespace, 2 delimiter.
export const byteClass = new Uint8Array(256);
for (const byte of [0, 9, 10, 12, 13, 32]) byteClass[byte] = 1;
for (const byte of [40, 41, 60, 62, 91, 93, 123, 125, 47, 37]) byteClass[byte] = 2;
export const hexValue = new Int8Array(256).fill(-1);
for (let digit = 0; digit < 16; digit++) hexValue[digit.toString(16).charCodeAt(0)] = digit;
for (let digit = 10; digit < 16; digit++) hexValue[digit.toString(16).toUpperCase().charCodeAt(0)] = digit;

export const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
export const kwXref = ascii('xref');
export const kwTrailer = ascii('trailer');
export const kwObj = ascii('obj');
export const kwStream = ascii('stream');
export const kwEndstream = ascii('endstream');
export const kwStartxref = ascii('startxref');
export const kwEof = ascii('%%EOF');

/** Whether `file` holds `word` at `at`. */
export function holds(file: Uint8Array, at: number, word: readonly number[]): boolean {
  if (at < 0 || at + word.length > file.length) return false;
  for (let i = 0; i < word.length; i++) if (file[at + i] !== word[i]) return false;
  return true;
}

export const skipSpace = (file: Uint8Array, at: number) => {
  while (at < file.length && byteClass[file[at]!] === 1) at++;
  return at;
};

/** A whole number of digits only at `at`, ending at a byte that is not regular: [value, end], or undefined. */
export function wholeAt(file: Uint8Array, at: number): [number, number] | undefined {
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
export type Value = number | { name: string } | { ref: true } | { real: true } | { other: true } | Value[] | Map<string, Value>;
export const otherValue: Value = { other: true };
export const realValue: Value = { real: true };

/** Reads a name at `at` (just past its slash): its decoded text, or undefined for a stray or NUL `#`. */
export function nameAt(file: Uint8Array, at: number): [string, number] | undefined {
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
export function skipString(file: Uint8Array, at: number): number | undefined {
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
export function dictAt(file: Uint8Array, at: number): [Map<string, Value>, number] | undefined {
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

export const isWhole = (value: Value | undefined): value is number => typeof value === 'number';
export const nameOf = (value: Value | undefined) => (typeof value === 'object' && value !== null && 'name' in value ? value.name : undefined);

/** Reads `N G obj` at `at`: [number, generation, end], or undefined. */
export function objHeaderAt(file: Uint8Array, at: number): [number, number, number] | undefined {
  const num = wholeAt(file, at);
  if (!num || file[num[1]] !== 32) return undefined;
  const gen = wholeAt(file, num[1] + 1);
  if (!gen || file[gen[1]] !== 32 || !holds(file, gen[1] + 1, kwObj)) return undefined;
  const end = gen[1] + 4;
  if (end < file.length && byteClass[file[end]!] === 0) return undefined;
  return [num[0], gen[0], end];
}

/** The stream object at `at`, numbered `num` with generation 0: its dictionary and data, or undefined. */
export function streamAt(file: Uint8Array, at: number, num: number): { dict: Map<string, Value>; data: Uint8Array } | undefined {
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
export class Entries {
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
export function indexEntries(entries: Entries, sectionStarts: number[]): { find: (num: number) => number } | undefined {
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

/** One cross-reference section found on the `/Prev` chain, before its entries are read. */
export type Section =
  | { kind: 'table'; subsections: [number, number, number][]; size: number }
  | { kind: 'stream'; data: Uint8Array; flate: boolean; columns: number; w: [number, number, number]; index: number[]; size: number };

/**
 * Reads the section at `at`: its kind and where its entries are, with its trailer or stream dictionary. At most
 * `subsectionsLeft` subsections (or `/Index` pairs) are kept; past that, undefined.
 */
export function sectionAt(file: Uint8Array, at: number, subsectionsLeft: number, num?: number): { section: Section; dict: Map<string, Value> } | undefined {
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
export function lastStartxref(file: Uint8Array): number | undefined {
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

/**
 * PNG predictor rows undone as bytes arrive, one row held. Bytes are copied one by one and the row handed on is one
 * view made once, so a stream of a million short rows makes no object per row.
 */
export class RowUndo {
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
