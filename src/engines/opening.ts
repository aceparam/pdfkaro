// The opening count (bound-object-streams). qpdf reads a file's whole cross-reference chain each time a call opens it,
// unpacking every cross-reference stream it meets, and a call that resolves objects unpacks every object stream that
// holds one of them, once per call. None of that has a bound of its own, and all of it happens before the listing that
// every later check judges. So before the first qpdf call that opens a visitor's bytes, this counts, in our own code,
// the work qpdf would do there, in units of about a nanosecond of qpdf's work in Node on the densest shapes measured:
//
// - each cross-reference stream: 16 units an unpacked byte times its predictor weight, and 200 an entry;
// - each object stream qpdf can unpack: the same per byte, 400 a token, 600 more a dictionary key, 10,500 more a key its
//   dictionary already holds, and 1,000 an object;
// - 20,000 a stream.
//
// Past `openingBudget(size)` the file is over: it is turned away as too many parts and qpdf never opens it.
//
// It is a pure count: no qpdf, no password. An encrypted file whose bounds cannot settle it answers `needs-key`, and
// the caller (`countOpening` in inspect.ts, the one place that asks qpdf for the key) resumes it with the method and
// file key. Each object stream is then decrypted one at a time, each copy let go before the next: RC4 and MD5 here,
// AES-CBC through `tools.decryptAesCbc` (the browser's Web Crypto, given by the tool worker).
//
// Packed data is unpacked a few KiB at a time by the browser's own decompressor (`unpack`), never held whole, with no
// recursion; the count stops as soon as its answer is known. Anything it cannot read with certainty is charged its
// bound, so a doubt can only cost more here than in qpdf, never less. Nothing of the file, its password or its key
// goes into an answer, an error, a log or a message: answers are fixed words and numbers.

import { unpack } from './listing-estimate';
import { maxPredictorRow } from './stream-filters';
import type { EngineTools, InflateStart } from './types';
import { byteClass as sharedByteClass, hexValue as sharedHexValue, holds, kwEndstream, kwObj, kwStartxref, kwStream, kwTrailer, kwXref, maxSections, objHeaderAt, RowUndo, skipSpace, wholeAt } from './xref';

// Local names for the two tables every byte is looked up in: Vitest's module runner reads an imported name through a
// getter on each use, which made the count's byte loops about seven times slower in Node tests than in the built
// worker, where the bundler binds them directly.
const byteClass: Uint8Array = sharedByteClass;
const hexValue: Int8Array = sharedHexValue;

/** Units charged for each unpacked byte, before its predictor weight. */
export const byteUnits = 16;
/** Units for each cross-reference entry, free ones included (WT0: about 92 ns a free entry). */
export const entryUnits = 200;
/** Units for every stream qpdf reads (B1: about 19 µs a stream). */
export const streamUnits = 20_000;
/** Units for each token, dictionary key, repeated key and object in an object stream. */
export const tokenUnits = 400;
export const keyUnits = 600;
export const repeatedKeyUnits = 10_500;
export const objectUnits = 1_000;
/** The most an unpacked byte can cost: a repeated key in its shortest form, `/a/a` (bounds first). */
export const densestUnits = 3_000;
/** Keys a dictionary remembers; every further key is charged as repeated. */
export const maxKeyHashes = 4_096;
/** Nesting counted as qpdf parses it; deeper, every byte is charged as a token. */
export const maxNesting = 64;
/** Deflate's largest ratio, and the other unpacking steps' (product of the steps in a filter array). */
export const ratios: Record<string, number> = { Flate: 1032, LZW: 4096, RunLength: 128, ASCII85: 4, ASCIIHex: 0.5 };

/** One opening's budget: 128 Mi units and 2,560 units for each byte of the file. */
export const openingBudget = (size: number) => 134_217_728 + 2_560 * size;
/** The most cross-reference entries read across all sections: 1,048,576 and one for every two bytes of the file. */
export const entryCap = (size: number) => 1_048_576 + Math.floor(size / 2);
/** The fixed sentence for an empty RC4 key (never shown: the key call gives none). */
const keyLimitSentence = 'The opening count was given a key it cannot use.';

/** The predictor weights, measured against plain Flate. */
const weightFor = (predictor: number, bits: number) => (predictor >= 10 ? 6 : predictor === 2 ? (bits >= 8 ? 12 : 32) : 1);
const worstWeight = 32;

/** What the count needs to decrypt an object stream: qpdf's stream method and file key, from the one key call. */
export type OpeningKey = { method: string; V: number; R: number; bits: number; key: Uint8Array };

/** The count's answer. */
export type OpeningAnswer =
  | { kind: 'within'; units: number }
  | { kind: 'over'; reason: OverReason }
  | { kind: 'unreadable'; units: number }
  | { kind: 'needs-key'; units: number; resume: (key: OpeningKey | 'plain' | undefined, tools: OpeningTools) => Promise<OpeningAnswer> };

/** Why a file is over (for tests and records only; never shown). */
export type OverReason = 'units' | 'entries' | 'filters' | 'predictor-row' | 'encrypt-in-object-stream' | 'doubt';

/** What the count is given: the browser's decompressor, and AES-CBC when the browser has Web Crypto. */
export type OpeningTools = { start: InflateStart; decryptAesCbc?: DecryptAesCbc };
export type DecryptAesCbc = (key: Uint8Array, iv: Uint8Array, data: Uint8Array) => Promise<Uint8Array>;

/** The decryption step from the tools the worker or a test passes in, or none (the count then fails closed). */
export async function decryptFrom(tools: EngineTools): Promise<DecryptAesCbc | undefined> {
  const make = tools.decryptAesCbc;
  if (!make) return undefined;
  const given = (await make()) as { decrypt?: unknown } | undefined;
  return typeof given?.decrypt === 'function' ? (given.decrypt as DecryptAesCbc) : undefined;
}

/**
 * One reading's or job's opening allowance (bound-object-streams, design decision 6), modelled on `PackAllowance`:
 * passed as a parameter, never put in the engine's tools. Each qpdf call that opens the visitor's bytes spends the
 * file's count; a reading may spend 4 budgets, a job 8. A file that counts nothing (no cross-reference or object
 * streams) spends nothing and is never limited.
 */
export class OpeningAllowance {
  readonly cost: number;
  #left: number;
  constructor(cost: number, size: number, budgets: number) {
    this.cost = Number.isFinite(cost) && cost > 0 ? cost : 0;
    this.#left = budgets * openingBudget(Number.isFinite(size) && size >= 0 ? size : 0);
  }
  /** What is left, in units. */
  get left(): number {
    return this.#left;
  }
  /** Whether `openings` more openings fit what is left, without spending them. */
  fits(openings = 1): boolean {
    return this.cost === 0 || this.cost * openings <= this.#left;
  }
  /** Spends one opening: true when it fits (and it is taken), false otherwise (nothing taken). */
  spend(units = this.cost): boolean {
    if (units === 0) return true;
    if (!Number.isFinite(units) || units < 0 || units > this.#left) return false;
    this.#left -= units;
    return true;
  }
}

/** Openings a reading may spend, and a job. */
export const readingOpenings = 4;
export const jobOpenings = 8;

// ---------------------------------------------------------------------------------------------------------------------
// Direct objects read from the file itself: trailers, cross-reference and object-stream dictionaries, `/Encrypt`.

/** A direct value as read here: numbers, names, references with their numbers, strings (bytes), arrays, dictionaries. */
export type Direct = number | { name: string } | { ref: [number, number] } | { string: Uint8Array } | { word: string } | Direct[] | Map<string, Direct>;

const isNumber = (value: Direct | undefined): value is number => typeof value === 'number';
const nameIn = (value: Direct | undefined) => (typeof value === 'object' && value !== null && 'name' in value ? value.name : undefined);
const refIn = (value: Direct | undefined) => (typeof value === 'object' && value !== null && 'ref' in value ? value.ref : undefined);

/** Reads a name's text just past its slash, `#xx` escapes decoded: [text, end], or undefined. */
function nameText(file: Uint8Array, at: number): [string, number] | undefined {
  let text = '';
  let end = at;
  while (end < file.length && byteClass[file[end]!] === 0) {
    let byte = file[end]!;
    if (byte === 35) {
      const high = hexValue[file[end + 1] ?? 0]!;
      const low = hexValue[file[end + 2] ?? 0]!;
      if (high < 0 || low < 0) return undefined;
      byte = high * 16 + low;
      end += 2;
    }
    text += String.fromCharCode(byte);
    end++;
    if (text.length > 127) return undefined;
  }
  return [text, end];
}

/** A literal string's bytes, escapes decoded, from its `(`: [bytes, end], or undefined. Held to 64 KiB. */
function literalAt(file: Uint8Array, at: number): [Uint8Array, number] | undefined {
  const out: number[] = [];
  let depth = 0;
  for (let end = at + 1; end < file.length; end++) {
    let byte = file[end]!;
    if (out.length > 65_536) return undefined;
    if (byte === 92) {
      end++;
      byte = file[end] ?? 0;
      const escaped: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12, 40: 40, 41: 41, 92: 92 };
      if (byte in escaped) out.push(escaped[byte]!);
      else if (byte >= 48 && byte <= 55) {
        let value = byte - 48;
        for (let k = 0; k < 2 && file[end + 1]! >= 48 && file[end + 1]! <= 55; k++) value = value * 8 + file[++end]! - 48;
        out.push(value & 255);
      } else if (byte === 13) {
        if (file[end + 1] === 10) end++;
      } else if (byte !== 10) out.push(byte);
      continue;
    }
    if (byte === 40) depth++;
    else if (byte === 41) {
      if (depth === 0) return [Uint8Array.from(out), end + 1];
      depth--;
    }
    out.push(byte);
  }
  return undefined;
}

/** A hex string's bytes from its `<`: [bytes, end], or undefined. */
function hexAt(file: Uint8Array, at: number): [Uint8Array, number] | undefined {
  const out: number[] = [];
  let high = -1;
  for (let end = at + 1; end < file.length; end++) {
    const byte = file[end]!;
    if (byte === 62) {
      if (high >= 0) out.push(high * 16);
      return [Uint8Array.from(out), end + 1];
    }
    if (byteClass[byte] === 1) continue;
    const digit = hexValue[byte]!;
    if (digit < 0 || out.length > 65_536) return undefined;
    if (high < 0) high = digit;
    else {
      out.push(high * 16 + digit);
      high = -1;
    }
  }
  return undefined;
}

/**
 * Reads the direct value at `at`, without recursion, at most 32 levels deep and 65,536 items: [value, end], or
 * undefined when it does not read. In a dictionary or array, two whole numbers and `R` are one reference; a key given
 * twice keeps its last value, as qpdf 12.2 does ("last occurrence overrides earlier ones"; pinned against qpdf for
 * `/Length`, `/Filter` and `/Prev` in opening-bypass.test.ts and xref.test.ts).
 */
export function directAt(file: Uint8Array, at: number): [Direct, number] | undefined {
  type Open = { kind: 'dict'; map: Map<string, Direct>; key: string | undefined } | { kind: 'array'; items: Direct[] };
  const stack: Open[] = [];
  let items = 0;
  let pos = at;
  let result: Direct | undefined;
  const put = (value: Direct): boolean => {
    if (++items > 65_536) return false;
    const top = stack[stack.length - 1];
    if (!top) {
      result = value;
      return true;
    }
    if (top.kind === 'array') {
      // Two whole numbers and R make one reference.
      top.items.push(value);
      return true;
    }
    if (top.key === undefined) return false;
    // The last value given for a key is the one qpdf keeps (stage 2, security M1).
    top.map.set(top.key, value);
    top.key = undefined;
    return true;
  };
  while (pos < file.length) {
    pos = skipSpace(file, pos);
    const byte = file[pos];
    if (byte === undefined) return undefined;
    if (byte === 37) {
      while (pos < file.length && file[pos] !== 10 && file[pos] !== 13) pos++;
      continue;
    }
    const top = stack[stack.length - 1];
    if (byte === 47) {
      const name = nameText(file, pos + 1);
      if (!name) return undefined;
      pos = name[1];
      if (top?.kind === 'dict' && top.key === undefined) top.key = name[0];
      else if (!put({ name: name[0] })) return undefined;
    } else if (byte === 60 && file[pos + 1] === 60) {
      if (stack.length >= 32) return undefined;
      stack.push({ kind: 'dict', map: new Map(), key: undefined });
      pos += 2;
    } else if (byte === 62 && file[pos + 1] === 62) {
      if (top?.kind !== 'dict' || top.key !== undefined) return undefined;
      stack.pop();
      pos += 2;
      if (!put(top.map)) return undefined;
    } else if (byte === 91) {
      if (stack.length >= 32) return undefined;
      stack.push({ kind: 'array', items: [] });
      pos++;
    } else if (byte === 93) {
      if (top?.kind !== 'array') return undefined;
      stack.pop();
      pos++;
      if (!put(top.items)) return undefined;
    } else if (byte === 40) {
      const read = literalAt(file, pos);
      if (!read || !put({ string: read[0] })) return undefined;
      pos = read[1];
    } else if (byte === 60) {
      const read = hexAt(file, pos);
      if (!read || !put({ string: read[0] })) return undefined;
      pos = read[1];
    } else if (byteClass[byte] === 0) {
      let end = pos;
      while (end < file.length && byteClass[file[end]!] === 0) end++;
      if (end - pos > 32) return undefined;
      const word = String.fromCharCode(...file.subarray(pos, end));
      pos = end;
      if (/^\d+$/.test(word)) {
        // A reference: whole number, whole number, R.
        const gen = wholeAt(file, skipSpace(file, pos));
        const r = gen ? skipSpace(file, gen[1]) : -1;
        if (gen && file[r] === 82 && byteClass[file[r + 1] ?? 32] !== 0) {
          if (!put({ ref: [Number(word), gen[0]] })) return undefined;
          pos = r + 1;
        } else if (!put(Number(word))) return undefined;
      } else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
        if (!put(Number(word))) return undefined;
      } else if (!put({ word })) return undefined;
    } else return undefined;
    if (stack.length === 0 && result !== undefined) return [result, pos];
  }
  return undefined;
}

/** A dictionary read with `directAt`, and where it ends, or undefined. */
function dictionaryAt(file: Uint8Array, at: number): [Map<string, Direct>, number] | undefined {
  if (file[at] !== 60 || file[at + 1] !== 60) return undefined;
  const read = directAt(file, at);
  return read && read[0] instanceof Map ? (read as [Map<string, Direct>, number]) : undefined;
}

/** Every reference anywhere inside a value (iterative). */
function referencesIn(value: Direct): [number, number][] {
  const found: [number, number][] = [];
  const stack: Direct[] = [value];
  while (stack.length > 0) {
    const each = stack.pop()!;
    const ref = refIn(each);
    if (ref) found.push(ref);
    else if (Array.isArray(each)) stack.push(...each);
    else if (each instanceof Map) stack.push(...each.values());
  }
  return found;
}

/** A stream object at `at`: its number, dictionary and where its data starts, with its data as the count reads it. */
type StreamHere = { num: number; gen: number; dict: Map<string, Direct>; dataAt: number; data: Uint8Array; doubt: boolean };

/**
 * The stream at `at`, read as qpdf reads it: its header, dictionary and data. Its `/Length` is a direct whole number, or
 * a reference `lengthOf` resolves as qpdf does; either must be followed by `endstream`. Otherwise qpdf finds the data's
 * end by its own recovery, which a crafted file can steer past any `endstream` inside the data (an indirect length
 * pointing beyond one, stage 2 security M2): the data then runs to the file's end, a stream in doubt, charged so.
 * Undefined when there is no object or no `stream` keyword there.
 */
function streamHere(file: Uint8Array, at: number, lengthOf?: (ref: [number, number]) => number | undefined): StreamHere | undefined {
  const head = objHeaderAt(file, at);
  if (!head) return undefined;
  const read = dictionaryAt(file, skipSpace(file, head[2]));
  if (!read) return undefined;
  const [dict, after] = read;
  let pos = skipSpace(file, after);
  if (!holds(file, pos, kwStream)) return undefined;
  pos += kwStream.length;
  if (file[pos] === 13 && file[pos + 1] === 10) pos += 2;
  else if (file[pos] === 10 || file[pos] === 13) pos += 1;
  const length = verifiedLength(file, pos, dict.get('Length'), lengthOf);
  if (length !== undefined) return { num: head[0], gen: head[1], dict, dataAt: pos, data: file.subarray(pos, pos + length), doubt: false };
  return { num: head[0], gen: head[1], dict, dataAt: pos, data: file.subarray(pos), doubt: true };
}

/**
 * A stream's length when it is a direct whole number, or a reference `lengthOf` resolves, and `endstream` follows the
 * data it gives (after at most 4 bytes of white space); undefined otherwise.
 */
function verifiedLength(file: Uint8Array, dataAt: number, stated: Direct | undefined, lengthOf?: (ref: [number, number]) => number | undefined): number | undefined {
  const ref = refIn(stated);
  const length = ref ? lengthOf?.(ref) : isNumber(stated) && Number.isInteger(stated) && stated >= 0 ? stated : undefined;
  if (length === undefined || dataAt + length > file.length) return undefined;
  let end = dataAt + length;
  while (end < file.length && byteClass[file[end]!] === 1 && end < dataAt + length + 4) end++;
  return holds(file, end, kwEndstream) ? length : undefined;
}

/** The offset of the next `endstream` keyword at or after `at`, or the file's end: one linear search. */
function endstreamFrom(file: Uint8Array, at: number): number {
  const first = kwEndstream[0]!;
  for (let i = at; i + kwEndstream.length <= file.length; i++) {
    if (file[i] === first && holds(file, i, kwEndstream)) return i;
  }
  return file.length;
}

// ---------------------------------------------------------------------------------------------------------------------
// Filters: what qpdf would unpack, its ratio and predictor weight.

const unpackingNames: Record<string, string> = {
  FlateDecode: 'Flate',
  Fl: 'Flate',
  LZWDecode: 'LZW',
  LZW: 'LZW',
  RunLengthDecode: 'RunLength',
  RL: 'RunLength',
  ASCII85Decode: 'ASCII85',
  A85: 'ASCII85',
  ASCIIHexDecode: 'ASCIIHex',
  AHx: 'ASCIIHex',
};
const multiplying = new Set(['Flate', 'LZW', 'RunLength']);

/** How a stream's filters read: the steps, a crypt step's filter name, ratio, weight, and whether it is over at once. */
type Steps = {
  steps: string[];
  /** A `/Crypt` step: the filter it names (`Identity` when it names none), or undefined when there is none. */
  crypt: string | undefined;
  ratio: number;
  weight: number;
  /** PNG predictor columns to undo (one byte a pixel, eight bits), or 0. */
  columns: number;
  /** qpdf reads no objects from a stream behind a picture filter or a filter it does not know. */
  notUnpacked: boolean;
  /** Over at once: two unpacking steps that multiply, or a predictor row past `maxPredictorRow`. */
  over: OverReason | undefined;
  /** Something did not read: the stream is charged its bound at the worst weight. */
  doubt: boolean;
};

/** Reads a stream dictionary's `/Filter` and `/DecodeParms` (direct only; a reference is a doubt). */
function stepsOf(dict: Map<string, Direct>): Steps {
  const result: Steps = { steps: [], crypt: undefined, ratio: 1, weight: 1, columns: 0, notUnpacked: false, over: undefined, doubt: false };
  const filter = dict.get('Filter');
  const names = filter === undefined ? [] : Array.isArray(filter) ? filter : [filter];
  const parmsValue = dict.get('DecodeParms') ?? dict.get('DP');
  const parmsList = parmsValue === undefined ? [] : Array.isArray(parmsValue) ? parmsValue : [parmsValue];
  if (dict.has('F') || dict.has('FFilter') || dict.has('FDecodeParms')) result.doubt = true;
  let multiplyingSteps = 0;
  names.forEach((each, index) => {
    const name = nameIn(each);
    if (name === undefined) {
      result.doubt = true;
      return;
    }
    const parms = parmsList[index];
    if (parms !== undefined && !(parms instanceof Map) && !(typeof parms === 'object' && 'word' in parms && parms.word === 'null')) result.doubt = true;
    if (name === 'Crypt') {
      // A crypt step must come first and only once; its filter is named by its parameters' /Name (Identity when none).
      if (index !== 0 || result.crypt !== undefined) result.doubt = true;
      const named = parms instanceof Map ? parms.get('Name') : undefined;
      result.crypt = named === undefined ? 'Identity' : (nameIn(named) ?? '?');
      return;
    }
    const step = unpackingNames[name];
    if (!step) {
      // A picture filter, or one qpdf does not know: qpdf reads no objects from such a stream.
      result.notUnpacked = true;
      return;
    }
    result.steps.push(step);
    result.ratio *= ratios[step]!;
    if (multiplying.has(step)) multiplyingSteps++;
    if ((step === 'Flate' || step === 'LZW') && parms instanceof Map) {
      const predictor = parms.get('Predictor');
      if (predictor === undefined) return;
      if (!isNumber(predictor) || !Number.isInteger(predictor) || predictor < 1) {
        result.over = 'predictor-row';
        return;
      }
      if (predictor < 2) return;
      const number = (key: string, fallback: number) => {
        const value = parms.get(key);
        if (value === undefined) return fallback;
        return isNumber(value) && Number.isInteger(value) && value >= 1 ? value : Number.NaN;
      };
      const columns = number('Columns', 1);
      const colors = number('Colors', 1);
      const bits = number('BitsPerComponent', 8);
      if (![columns, colors, bits].every(Number.isFinite)) {
        result.doubt = true;
        return;
      }
      const row = Math.ceil((columns * colors * bits) / 8);
      if (row > maxPredictorRow) result.over = 'predictor-row';
      result.weight = Math.max(result.weight, weightFor(predictor, bits));
      if (predictor >= 10 && colors === 1 && bits === 8 && names.length - (result.crypt ? 1 : 0) === 1) result.columns = columns;
      else result.doubt = true;
    }
  });
  if (multiplyingSteps >= 2) result.over = 'filters';
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// The counting tokenizer: tokens, keys and repeated keys in an object stream's unpacked data, a piece at a time.

/**
 * Counts what qpdf parses in an object stream as its bytes arrive, keeping no tokens and no keys: each open
 * dictionary keeps a set of the key hashes it has seen (`#xx` decoded), up to `maxKeyHashes`. Nesting past
 * `maxNesting` charges every byte as a token. One forward pass, no recursion.
 */
export class TokenCounter {
  units = 0;
  tokens = 0;
  keys = 0;
  repeated = 0;
  // 0 between tokens, 1 a regular token, 2 a name, 3 a literal string, 4 a hex string, 5 a comment.
  #state = 0;
  #stringDepth = 0;
  #escape = false;
  #hash = 0;
  #hashLeft = 0;
  #hashValue = 0;
  #pendingAngle = 0;
  #stack: { dict: boolean; expectKey: boolean; seen: Set<number> | null }[] = [];
  #deep = 0;

  feed(chunk: Uint8Array): void {
    const length = chunk.length;
    let i = 0;
    while (i < length) {
      // Runs that change nothing are skipped in tight loops (whitespace between tokens, the rest of a regular token,
      // a string's, a hex string's or a comment's plain bytes): what `#byte` does with each such byte is return.
      if (this.#deep === 0 && this.#pendingAngle === 0) {
        const state = this.#state;
        if (state === 0) while (i < length && byteClass[chunk[i]!] === 1) i++;
        else if (state === 1) while (i < length && byteClass[chunk[i]!] === 0) i++;
        else if (state === 3 && !this.#escape)
          while (i < length) {
            const byte = chunk[i]!;
            if (byte === 92 || byte === 40 || byte === 41) break;
            i++;
          }
        else if (state === 4) while (i < length && chunk[i] !== 62) i++;
        else if (state === 5)
          while (i < length) {
            const byte = chunk[i]!;
            if (byte === 10 || byte === 13) break;
            i++;
          }
        if (i >= length) break;
      }
      this.#byte(chunk[i]!);
      i++;
    }
  }

  /** Ends the data: a token in progress is counted. */
  end(): void {
    this.#endToken();
    this.#state = 0;
  }

  /**
   * Whether what was fed since the last `reset` ends as one or more whole objects before a byte `next` (stage 2, code
   * review M4): no string, hex string or comment open, no lone `<` or `>` waiting, nothing left open, and a token in
   * progress ended by `next`. qpdf parses each object of an object stream from its own offset, so an object that runs
   * on past the next one's offset would be parsed again from there.
   */
  endsCleanBefore(next: number | undefined, tokensBefore: number): boolean {
    if (this.#pendingAngle !== 0 || this.#state >= 3) return false;
    if (this.#state !== 0) {
      if (next !== undefined && byteClass[next] === 0) return false;
      this.#endToken();
    }
    return this.#stack.length === 0 && this.#deep === 0 && this.tokens > tokensBefore;
  }

  /** Starts a new object: nothing open, nothing waiting; the units, tokens and keys counted so far are kept. */
  reset(): void {
    this.#state = 0;
    this.#stringDepth = 0;
    this.#escape = false;
    this.#hashLeft = 0;
    this.#pendingAngle = 0;
    this.#stack = [];
    this.#deep = 0;
  }

  #charge(units: number) {
    this.units += units;
  }

  #token() {
    this.tokens++;
    this.#charge(tokenUnits);
  }

  /** A value (not a key) finished in the open container. */
  #valueDone() {
    const top = this.#stack[this.#stack.length - 1];
    if (top?.dict) top.expectKey = true;
  }

  #endToken() {
    if (this.#state === 1) {
      this.#token();
      const top = this.#stack[this.#stack.length - 1];
      if (top?.dict && !top.expectKey) top.expectKey = true;
      this.#state = 0;
    } else if (this.#state === 2) {
      this.#token();
      this.#name();
      this.#state = 0;
    }
  }

  #name() {
    const top = this.#stack[this.#stack.length - 1];
    if (top?.dict && top.expectKey) {
      top.expectKey = false;
      this.keys++;
      this.#charge(keyUnits);
      const hash = this.#hash >>> 0;
      if (top.seen !== null && top.seen.size >= maxKeyHashes) top.seen = null;
      if (top.seen === null || top.seen.has(hash)) {
        this.repeated++;
        this.#charge(repeatedKeyUnits);
      } else top.seen.add(hash);
    } else this.#valueDone();
  }

  #open(dict: boolean) {
    this.#token();
    if (this.#stack.length >= maxNesting) {
      this.#deep++;
      return;
    }
    this.#stack.push({ dict, expectKey: dict, seen: dict ? new Set() : null });
  }

  #close() {
    this.#token();
    if (this.#deep > 0) {
      this.#deep--;
      return;
    }
    if (this.#stack.length > 0) this.#stack.pop();
    this.#valueDone();
  }

  #byte(byte: number) {
    if (this.#deep > 0) this.#charge(tokenUnits);
    const state = this.#state;
    if (state === 3) {
      if (this.#escape) this.#escape = false;
      else if (byte === 92) this.#escape = true;
      else if (byte === 40) this.#stringDepth++;
      else if (byte === 41) {
        if (this.#stringDepth === 0) {
          this.#state = 0;
          this.#token();
          this.#valueDone();
        } else this.#stringDepth--;
      }
      return;
    }
    if (state === 4) {
      if (byte === 62) {
        this.#state = 0;
        this.#token();
        this.#valueDone();
      }
      return;
    }
    if (state === 5) {
      if (byte === 10 || byte === 13) this.#state = 0;
      return;
    }
    if (this.#pendingAngle !== 0) {
      const angle = this.#pendingAngle;
      this.#pendingAngle = 0;
      if (angle === 60) {
        if (byte === 60) {
          this.#open(true);
          return;
        }
        // A hex string.
        this.#state = 4;
        if (byte === 62) {
          this.#state = 0;
          this.#token();
          this.#valueDone();
        }
        return;
      }
      if (byte === 62) {
        this.#close();
        return;
      }
      // A lone `>`: one token.
      this.#token();
    }
    const kind = byteClass[byte]!;
    if (state === 2) {
      if (kind === 0) {
        this.#nameByte(byte);
        return;
      }
      this.#endToken();
    } else if (state === 1) {
      if (kind === 0) return;
      this.#endToken();
    }
    if (kind === 1) return;
    if (kind === 0) {
      this.#state = 1;
      return;
    }
    switch (byte) {
      case 47:
        this.#state = 2;
        this.#hash = 0x811c9dc5;
        this.#hashLeft = 0;
        return;
      case 40:
        this.#state = 3;
        this.#stringDepth = 0;
        this.#escape = false;
        return;
      case 37:
        this.#state = 5;
        return;
      case 60:
      case 62:
        this.#pendingAngle = byte;
        return;
      case 91:
        this.#open(false);
        return;
      case 93:
        this.#close();
        return;
      default:
        // `{`, `}` and a stray `)`: one token each.
        this.#token();
    }
  }

  #nameByte(byte: number) {
    // `#xx` escapes are decoded into the hash, so two spellings of one key are one key.
    if (this.#hashLeft > 0) {
      const digit = hexValue[byte]!;
      this.#hashValue = this.#hashValue * 16 + (digit < 0 ? 0 : digit);
      this.#hashLeft--;
      if (this.#hashLeft === 0) this.#mix(this.#hashValue);
      return;
    }
    if (byte === 35) {
      this.#hashLeft = 2;
      this.#hashValue = 0;
      return;
    }
    this.#mix(byte);
  }

  #mix(byte: number) {
    this.#hash = Math.imul(this.#hash ^ byte, 0x01000193);
  }
}

/** The most objects one object stream's header is read for: no file can number more (`maxObjectNumber`). */
const maxStreamObjects = 8_388_608;

/**
 * Counts an object stream's unpacked data as qpdf parses it (stage 2, code review M4): its header of `n` pairs of whole
 * numbers before `first`, read strictly (white space and digits only, offsets strictly increasing), then each object
 * from `first` plus its own offset, the tokenizer started afresh there, and each object but the last ending cleanly
 * before the next one's offset (`TokenCounter.endsCleanBefore`). Anything else is doubt: the caller charges the
 * stream's bound. Bytes before the first object's offset are charged as bytes only. One forward pass; the offsets are
 * held in a typed array that grows with the header actually read.
 */
export class ObjectStreamCounter {
  readonly counter = new TokenCounter();
  doubt = false;
  #n: number;
  #first: number;
  #pos = 0;
  // Header: the number being read (-1 when none), and how many numbers were read.
  #number = -1;
  #digits = 0;
  #read = 0;
  #offsets = new Uint32Array(16);
  #next = 0;
  #tokensBefore = 0;
  #headerDone = false;

  constructor(n: number, first: Direct | undefined) {
    this.#n = n;
    this.#first = isNumber(first) && Number.isInteger(first) && first >= 0 ? first : -1;
    if (this.#first < 0 || n > maxStreamObjects) this.doubt = true;
  }

  /** Feeds the next piece of unpacked data: false once in doubt. */
  feed(chunk: Uint8Array): boolean {
    let i = 0;
    while (i < chunk.length && !this.doubt) {
      if (this.#pos < this.#first) {
        const take = Math.min(chunk.length - i, this.#first - this.#pos);
        this.#header(chunk, i, i + take);
        i += take;
        this.#pos += take;
        continue;
      }
      // The header's end is judged with the byte after it in hand, which may be in the next piece.
      if (!this.#headerDone) {
        if (i >= chunk.length) break;
        this.#headerDone = true;
        this.#headerEnd(chunk[i]);
        continue;
      }
      if (this.#next >= this.#n) {
        this.counter.feed(chunk.subarray(i));
        this.#pos += chunk.length - i;
        break;
      }
      const boundary = this.#first + this.#offsets[this.#next]!;
      if (this.#pos < boundary) {
        const take = Math.min(chunk.length - i, boundary - this.#pos);
        // Bytes before the first object are not parsed by qpdf.
        if (this.#next > 0) this.counter.feed(chunk.subarray(i, i + take));
        i += take;
        this.#pos += take;
        continue;
      }
      // At an object's offset: the one before must have ended cleanly; the tokenizer starts afresh.
      if (this.#next > 0 && !this.counter.endsCleanBefore(chunk[i], this.#tokensBefore)) {
        this.doubt = true;
        break;
      }
      this.counter.reset();
      this.#tokensBefore = this.counter.tokens;
      this.#next++;
    }
    return !this.doubt;
  }

  /** Ends the data: false when in doubt, or when an object's offset (or the header) lies past the data's end. */
  end(): boolean {
    if (!this.#headerDone && this.#pos === this.#first) {
      this.#headerDone = true;
      this.#headerEnd(undefined);
    }
    if (this.doubt) return false;
    // The header, or an object's offset, at or past the data's end: an object qpdf cannot read whole.
    if (this.#pos < this.#first || this.#next < this.#n) {
      this.doubt = true;
      return false;
    }
    this.counter.end();
    return true;
  }

  #header(chunk: Uint8Array, from: number, to: number) {
    for (let k = from; k < to; k++) {
      const byte = chunk[k]!;
      if (byte >= 48 && byte <= 57) {
        if (this.#read >= 2 * this.#n) continue;
        if (this.#number < 0) {
          this.#number = 0;
          this.#digits = 0;
        }
        if (++this.#digits > 10) return void (this.doubt = true);
        this.#number = this.#number * 10 + byte - 48;
      } else if (byteClass[byte] === 1) {
        this.#endNumber();
        if (this.doubt) return;
      } else if (this.#read < 2 * this.#n) {
        // Only white space and digits before the last pair (qpdf's tokenizer would read comments too).
        return void (this.doubt = true);
      }
    }
  }

  #endNumber() {
    if (this.#number < 0) return;
    const value = this.#number;
    this.#number = -1;
    const index = this.#read++;
    if (index >= 2 * this.#n) return;
    if (index % 2 === 0) return;
    const k = (index - 1) / 2;
    if (value > 0xffff_ffff || (k > 0 && value <= this.#offsets[k - 1]!)) return void (this.doubt = true);
    if (k >= this.#offsets.length) {
      const grown = new Uint32Array(Math.min(this.#offsets.length * 2, maxStreamObjects));
      grown.set(this.#offsets);
      this.#offsets = grown;
    }
    this.#offsets[k] = value;
  }

  /** At `first`: a number still being read must end there (the byte after it is not part of a token). */
  #headerEnd(next: number | undefined) {
    if (this.#number >= 0) {
      if (next !== undefined && byteClass[next] === 0) return void (this.doubt = true);
      this.#endNumber();
    }
    if (this.#read < 2 * this.#n) this.doubt = true;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// MD5 and RC4, for RC4 and AES-128 object keys (ISO 32000, algorithm 1).

const md5Shifts = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const md5Table = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

/** MD5 of `data` (RFC 1321). */
export function md5(data: Uint8Array): Uint8Array {
  const length = data.length;
  const padded = new Uint8Array(((length + 8) >> 6) * 64 + 64);
  padded.set(data);
  padded[length] = 0x80;
  const bits = length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, bits >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(bits / 2 ** 32), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const m = new Uint32Array(16);
  for (let block = 0; block < padded.length; block += 64) {
    for (let k = 0; k < 16; k++) m[k] = view.getUint32(block + k * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (a + f + md5Table[i]! + m[g]!) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << md5Shifts[i]!) | (sum >>> (32 - md5Shifts[i]!)))) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((word, index) => outView.setUint32(index * 4, word, true));
  return out;
}

/** RC4 of `data` with `key`, into a new array. */
export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  if (key.length === 0) throw new Error(keyLimitSentence);
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    const t = s[i]!;
    s[i] = s[j]!;
    s[j] = t;
  }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]!) & 255;
    const t = s[i]!;
    s[i] = s[j]!;
    s[j] = t;
    out[k] = data[k]! ^ s[(s[i]! + s[j]!) & 255]!;
  }
  return out;
}

/** The key for one object (algorithm 1): MD5 of the file key, the object's number and generation, and `sAlT` for AES. */
export function objectKey(fileKey: Uint8Array, num: number, gen: number, aes: boolean): Uint8Array {
  const input = new Uint8Array(fileKey.length + 5 + (aes ? 4 : 0));
  input.set(fileKey);
  input.set([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255], fileKey.length);
  if (aes) input.set([0x73, 0x41, 0x6c, 0x54], fileKey.length + 5);
  return md5(input).subarray(0, Math.min(fileKey.length + 5, 16));
}

/** Adler-32 of everything handed to `add`, for proving where a zlib stream ended. */
class Adler {
  a = 1;
  b = 0;
  add(chunk: Uint8Array) {
    let a = this.a;
    let b = this.b;
    for (let i = 0; i < chunk.length; ) {
      const end = Math.min(chunk.length, i + 3800);
      for (; i < end; i++) {
        a += chunk[i]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
    this.a = a;
    this.b = b;
  }
  get bytes(): [number, number, number, number] {
    return [this.b >> 8, this.b & 255, this.a >> 8, this.a & 255];
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The cross-reference chain, read as qpdf reads it.

/** Object numbers the walk reads: 0 to 8,388,607, the most ISO 32000 allows; an entry past them is over (stage 2, M5). */
export const maxObjectNumber = 8_388_608;

/** The most places older sections may give besides each number's applying entry, in all (Build decision 46). */
export const maxExtraPlaces = 1_048_576;

/**
 * Places older sections give besides an applying entry's own, as (number, place) pairs in a typed array grown by
 * doubling to at most `maxExtraPlaces` pairs (8 MiB). Read back by number once the walk is done, through a sorted copy
 * made on the first read; repeats are dropped by the reader.
 */
class ExtraPlaces {
  private pairs = new Uint32Array(0);
  private length = 0;
  private sorted: Float64Array | undefined;

  /** Adds a pair; false past `maxExtraPlaces`. */
  push(num: number, place: number): boolean {
    if (this.length >= maxExtraPlaces) return false;
    if (this.length * 2 >= this.pairs.length) {
      const grown = new Uint32Array(Math.max(64, this.pairs.length * 2));
      grown.set(this.pairs);
      this.pairs = grown;
    }
    this.pairs[this.length * 2] = num;
    this.pairs[this.length * 2 + 1] = place;
    this.length++;
    this.sorted = undefined;
    return true;
  }

  /** Every place recorded for `num`, in order. */
  of(num: number): number[] {
    if (this.length === 0) return [];
    if (!this.sorted) {
      const keys = new Float64Array(this.length);
      for (let i = 0; i < this.length; i++) keys[i] = this.pairs[i * 2]! * 2 ** 32 + this.pairs[i * 2 + 1]!;
      this.sorted = keys.sort();
    }
    const keys = this.sorted;
    const low = num * 2 ** 32;
    let lo = 0;
    let hi = keys.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (keys[mid]! < low) lo = mid + 1;
      else hi = mid;
    }
    const places: number[] = [];
    for (let i = lo; i < keys.length && keys[i]! < low + 2 ** 32; i++) places.push(keys[i]! - low);
    return places;
  }
}

/**
 * The applying entry for each object number, held in typed arrays by number (8 MiB and 32 MiB at `maxObjectNumber`),
 * grown by doubling: a `Map` refuses its 16,777,217th entry, which a crafted chain of free entries reached (stage 2,
 * architect M5). A field is an offset or an object stream's number; the file is under 4 GiB (`readChain`).
 */
class EntryTable {
  /** Each number's applying kind plus one (0: no entry yet). */
  #kinds = new Uint8Array(1024);
  #fields = new Uint32Array(1024);
  /** One past the highest number given an entry. */
  size = 0;
  kindOf(num: number): number {
    return num < this.size ? this.#kinds[num]! - 1 : -1;
  }
  fieldOf(num: number): number {
    return num < this.size ? this.#fields[num]! : 0;
  }
  /** Sets `num`'s entry; the caller has checked `num < maxObjectNumber`. */
  set(num: number, kind: number, field: number): void {
    if (num >= this.#kinds.length) {
      let length = this.#kinds.length;
      while (length <= num) length *= 2;
      length = Math.min(length, maxObjectNumber);
      const kinds = new Uint8Array(length);
      kinds.set(this.#kinds);
      const fields = new Uint32Array(length);
      fields.set(this.#fields);
      this.#kinds = kinds;
      this.#fields = fields;
    }
    this.#kinds[num] = kind + 1;
    this.#fields[num] = Math.min(field, 0xffff_ffff);
    if (num >= this.size) this.size = num + 1;
  }
}

/** The chain as read: the applying entry for each object number, newest first, and the newest trailer. */
type Chain = {
  /** Newest-first entries: for each object number, the first entry seen is the one that applies. */
  table: EntryTable;
  /** Every in-use place any section gives for each number in use (object streams are charged at each). */
  placesOf: (num: number) => number[];
  /** The newest trailer (or cross-reference stream) dictionary. */
  trailer: Map<string, Direct>;
  /** How many cross-reference entries were read, across every section. */
  entries: number;
  /** An entry of type 3 or more: qpdf refuses the file at once, so nothing after it is counted. */
  refused: boolean;
};

/** The object number of the `N G obj` header at `at` (white space around its parts allowed), or -1. */
function headerNumber(file: Uint8Array, at: number): number {
  const pos = skipSpace(file, at);
  const num = wholeAt(file, pos);
  if (!num || byteClass[file[num[1]] ?? 0] !== 1) return -1;
  const gen = wholeAt(file, skipSpace(file, num[1]));
  if (!gen) return -1;
  const word = skipSpace(file, gen[1]);
  return holds(file, word, kwObj) && byteClass[file[word + 3] ?? 32] !== 0 ? num[0] : -1;
}

/** The offset the last `startxref` in the file's last 1,024 bytes gives, as qpdf finds it (anything may follow). */
function startxrefOf(file: Uint8Array): number | undefined {
  const from = Math.max(0, file.length - 1024);
  for (let i = file.length - kwStartxref.length; i >= from; i--) {
    if (holds(file, i, kwStartxref)) {
      const offset = wholeAt(file, skipSpace(file, i + kwStartxref.length));
      return offset && offset[0] < file.length ? offset[0] : undefined;
    }
  }
  return undefined;
}

/** The count's running state. */
class Run {
  units = 0;
  entries = 0;
  over: OverReason | undefined;
  constructor(
    readonly budget: number,
    readonly cap: number,
  ) {}
  charge(units: number): boolean {
    this.units += units;
    if (this.units > this.budget) this.over ??= 'units';
    return this.over === undefined;
  }
}

/** Streams at most this many packed bytes are unpacked by `smallInflate` first (stage 2 round 4, Build decision 48). */
export const smallPacked = 4096;
/** The most output `smallInflate` gives; a stream that would give more is left to the browser's decompressor. */
const smallOutput = 65_536;

const lengthBase = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const lengthExtra = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const distBase = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const distExtra = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const lengthOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A canonical Huffman code: counts per length and symbols in code order; undefined when over-full or not complete. */
function huffman(lengths: ArrayLike<number>): { counts: Uint16Array; symbols: Uint16Array } | undefined {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]!]!++;
  counts[0] = 0;
  let left = 1;
  for (let len = 1; len < 16; len++) {
    left = (left << 1) - counts[len]!;
    if (left < 0) return undefined;
  }
  // Incomplete codes are left to the browser's decompressor, which alone knows the few it accepts.
  if (left !== 0) return undefined;
  const offs = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len]! + counts[len]!;
  const symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) if (lengths[i] !== 0) symbols[offs[lengths[i]!]!++] = i;
  return { counts, symbols };
}

/**
 * A strict inflater for tiny zlib streams, written for the opening count only (stage 2 round 4, Build decision 48):
 * one decompressor per tiny stream cost most of a count over 100,000 small object streams. It gives the output only
 * for a complete zlib stream (method 8, no preset dictionary, a valid header check) whose blocks all read with complete
 * codes, every distance within the output and the window the header names, at most `smallOutput` bytes, and whose
 * Adler-32 matches with nothing after it. Anything else gives undefined, and the caller unpacks as before, so a stream
 * it gives output for is one every zlib reads the same way, and every other is judged exactly as before.
 */
export function smallInflate(data: Uint8Array): Uint8Array | undefined {
  if (data.length < 6 || data.length > smallPacked) return undefined;
  const cmf = data[0]!;
  const flg = data[1]!;
  if ((cmf & 15) !== 8 || cmf >> 4 > 7 || (cmf * 256 + flg) % 31 !== 0 || (flg & 32) !== 0) return undefined;
  const window = 1 << ((cmf >> 4) + 8);
  const out = new Uint8Array(smallOutput);
  let size = 0;
  let pos = 2;
  let bitBuf = 0;
  let bitCount = 0;
  const end = data.length;
  const bits = (need: number): number => {
    while (bitCount < need) {
      if (pos >= end) throw 0;
      bitBuf |= data[pos++]! << bitCount;
      bitCount += 8;
    }
    const value = bitBuf & ((1 << need) - 1);
    bitBuf >>>= need;
    bitCount -= need;
    return value;
  };
  const decode = (code: { counts: Uint16Array; symbols: Uint16Array }): number => {
    let first = 0;
    let index = 0;
    let codeValue = 0;
    for (let len = 1; len < 16; len++) {
      codeValue |= bits(1);
      const count = code.counts[len]!;
      if (codeValue - count < first) return code.symbols[index + (codeValue - first)]!;
      index += count;
      first += count;
      first <<= 1;
      codeValue <<= 1;
    }
    throw 0;
  };
  try {
    let last = 0;
    while (last === 0) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitBuf = 0;
        bitCount = 0;
        if (pos + 4 > end) return undefined;
        const len = data[pos]! | (data[pos + 1]! << 8);
        const nlen = data[pos + 2]! | (data[pos + 3]! << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen || pos + len > end || size + len > smallOutput) return undefined;
        out.set(data.subarray(pos, pos + len), size);
        size += len;
        pos += len;
        continue;
      }
      let lit: { counts: Uint16Array; symbols: Uint16Array } | undefined;
      let dist: { counts: Uint16Array; symbols: Uint16Array } | undefined;
      if (type === 1) {
        const fixed = new Uint8Array(288);
        fixed.fill(8, 0, 144);
        fixed.fill(9, 144, 256);
        fixed.fill(7, 256, 280);
        fixed.fill(8, 280, 288);
        lit = huffman(fixed);
        dist = huffman(new Uint8Array(30).fill(5));
        // Thirty five-bit codes are not complete; the two unused ones are refused below as zlib refuses them.
        dist ??= { counts: Uint16Array.of(0, 0, 0, 0, 0, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), symbols: Uint16Array.from({ length: 30 }, (_, i) => i) };
      } else if (type === 2) {
        const nlit = bits(5) + 257;
        const ndist = bits(5) + 1;
        const ncode = bits(4) + 4;
        if (nlit > 286 || ndist > 30) return undefined;
        const codeLengths = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) codeLengths[lengthOrder[i]!] = bits(3);
        const lencode = huffman(codeLengths);
        if (!lencode) return undefined;
        const lengths = new Uint8Array(nlit + ndist);
        for (let i = 0; i < nlit + ndist; ) {
          const symbol = decode(lencode);
          if (symbol < 16) lengths[i++] = symbol;
          else {
            let repeat: number;
            let value = 0;
            if (symbol === 16) {
              if (i === 0) return undefined;
              value = lengths[i - 1]!;
              repeat = 3 + bits(2);
            } else if (symbol === 17) repeat = 3 + bits(3);
            else repeat = 11 + bits(7);
            if (i + repeat > nlit + ndist) return undefined;
            lengths.fill(value, i, i + repeat);
            i += repeat;
          }
        }
        if (lengths[256] === 0) return undefined;
        lit = huffman(lengths.subarray(0, nlit));
        dist = huffman(lengths.subarray(nlit));
      } else return undefined;
      if (!lit || !dist) return undefined;
      for (;;) {
        const symbol = decode(lit);
        if (symbol < 256) {
          if (size >= smallOutput) return undefined;
          out[size++] = symbol;
        } else if (symbol === 256) break;
        else {
          const l = symbol - 257;
          if (l >= 29) return undefined;
          const length = lengthBase[l]! + bits(lengthExtra[l]!);
          const d = decode(dist);
          if (d >= 30) return undefined;
          const distance = distBase[d]! + bits(distExtra[d]!);
          if (distance > size || distance > window || size + length > smallOutput) return undefined;
          for (let k = 0; k < length; k++, size++) out[size] = out[size - distance]!;
        }
      }
    }
  } catch {
    return undefined;
  }
  // The Adler-32 starts on the next byte boundary, and must be the last four bytes.
  if (pos + 4 !== end) return undefined;
  const result = out.slice(0, size);
  const adler = new Adler();
  adler.add(result);
  const [b0, b1, b2, b3] = adler.bytes;
  if (data[pos] !== b0 || data[pos + 1] !== b1 || data[pos + 2] !== b2 || data[pos + 3] !== b3) return undefined;
  return result;
}

/**
 * Unpacks one stream's data through its steps as the count reads it (Flate by the browser's decompressor, or none),
 * handing each piece to `take`. Gives `'done'`, `'stopped'` (take said stop), or the packed bytes not accepted when it
 * failed with no proven clean end. A failure past a clean zlib end is proven by a second pass computing the output's
 * Adler-32 and a fresh decompressor fed exactly the bytes before a place matching it, closing cleanly (security S-1).
 */
export async function unpackCounted(start: InflateStart, data: Uint8Array, take: (chunk: Uint8Array) => boolean): Promise<'done' | 'stopped' | { notAccepted: number }> {
  // A stream that fails before giving any output is charged in full (Build decision 26): browsers differ on whether the
  // write the decompressor fails on resolves first (Node's does, Chromium's does not), and data that is not a zlib
  // stream at all (ciphertext, junk) must be charged its bound in every one of them.
  let accepted = 0;
  let gave = false;
  // A throw from `take` (the count's own code: out of memory, a table refusing an entry) is never a decompressor
  // failure: it is thrown on, so the junk proof below judges only the decompressor (stage 2, architect M5).
  let thrown: { error: unknown } | undefined;
  const counted = (chunk: Uint8Array) => {
    gave = true;
    try {
      return take(chunk);
    } catch (error) {
      thrown = { error };
      throw error;
    }
  };
  // A tiny stream every zlib reads the same way is unpacked here, with no decompressor (Build decision 48).
  const small = smallInflate(data);
  if (small) return take(small) ? 'done' : 'stopped';
  try {
    return (await unpack(start, data, counted, (bytes) => (accepted += bytes))) ? 'done' : 'stopped';
  } catch {
    if (thrown) throw thrown.error;
    // Junk after a clean end: the second pass gives the output's Adler-32, then at most two places are tried.
    const adler = new Adler();
    try {
      await unpack(start, data, (chunk) => (adler.add(chunk), true));
    } catch {
      // The same failure, as expected.
    }
    const [b0, b1, b2, b3] = adler.bytes;
    let tried = 0;
    for (let p = 6; p <= data.length && tried < 2; p++) {
      if (data[p - 4] !== b0 || data[p - 3] !== b1 || data[p - 2] !== b2 || data[p - 1] !== b3) continue;
      tried++;
      try {
        if (await unpack(start, data.subarray(0, p), () => true)) return 'done';
      } catch {
        // Not the end.
      }
    }
    return { notAccepted: gave ? Math.max(0, data.length - accepted) : data.length };
  }
}

/** Reads one classic table's subsections at `at` (on `xref`): [subsections, trailer dictionary start], or undefined. */
function tableAt(file: Uint8Array, at: number): { rows: [number, number, number][]; trailerAt: number } | undefined {
  let pos = at + kwXref.length;
  const rows: [number, number, number][] = [];
  for (let guard = 0; guard < 65_536; guard++) {
    pos = skipSpace(file, pos);
    if (holds(file, pos, kwTrailer)) return { rows, trailerAt: skipSpace(file, pos + kwTrailer.length) };
    const first = wholeAt(file, pos);
    if (!first) return undefined;
    const count = wholeAt(file, skipSpace(file, first[1]));
    if (!count) return undefined;
    pos = count[1];
    while (file[pos] === 32) pos++;
    if (file[pos] === 13 && file[pos + 1] === 10) pos += 2;
    else if (file[pos] === 10 || file[pos] === 13) pos++;
    else return undefined;
    if (pos + count[0] * 20 > file.length) return undefined;
    rows.push([first[0], count[0], pos]);
    pos += count[0] * 20;
  }
  return undefined;
}

/**
 * Reads the chain from the last `startxref`, newest section first along `/Prev`, a classic table before its own
 * `/XRefStm`, at most 64 sections each once. Within a section the first entry for a number in its order wins; across
 * sections the newest; a free entry deletes the object for older ones. Each cross-reference stream is charged as it is
 * unpacked. Gives the chain, `'unreadable'`, or `'over'` (with the reason on `run`).
 */
async function readChain(file: Uint8Array, start: InflateStart, run: Run): Promise<Chain | 'unreadable' | 'over'> {
  const first = startxrefOf(file);
  // Offsets are held in 32 bits: a file of 4 GiB or more is left to tiered doubt.
  if (first === undefined || file.length >= 0xffff_ffff) return 'unreadable';
  const table = new EntryTable();
  // Every place an older section gives besides the applying entry's own: the applying entry's place is its field, so
  // most numbers store nothing more (a set for every number made the walk of a file of 585,000 objects about 0.1 s
  // slower). They are held as (number, place) pairs in one typed array, at most `maxExtraPlaces` in all; past it the
  // chain goes to tiered doubt (stage 2 round 2, Build decision 46: a Map of them held about 870 MB from 34 MB).
  const extra = new ExtraPlaces();
  let crowded = false;
  const placesOf = (num: number): number[] => {
    if (table.kindOf(num) !== 1) return [];
    const own = table.fieldOf(num);
    const places = own < file.length ? [own] : [];
    // `of` gives the places sorted, so a repeat is its neighbour; only the own place needs its own comparison (an
    // `includes` here was quadratic in one number's places, stage 2 round 3, Build decision 47).
    let last = -1;
    for (const place of extra.of(num)) {
      if (place !== last && place !== own) places.push(place);
      last = place;
    }
    return places;
  };
  let trailer: Map<string, Direct> | undefined;
  const seen = new Set<number>();
  // A table's own `/XRefStm`: read for its entries only, as qpdf does (its `/Prev` and dictionary are not followed).
  const hybrid = new Set<number>();
  const queue: number[] = [first];
  let refused = false;
  let sections = 0;

  // A cross-reference stream's entries are charged (qpdf decodes each from its rows); a classic table's only count
  // towards the cap (design decision 2: a file of classic tables alone is charged nothing).
  const add = (num: number, kind: number, a: number, charged: boolean): boolean => {
    run.entries++;
    if (run.entries > run.cap) {
      run.over = 'entries';
      return false;
    }
    if (charged && !run.charge(entryUnits)) return false;
    if (kind > 2) {
      refused = true;
      return false;
    }
    if (num >= maxObjectNumber) {
      run.over = 'entries';
      return false;
    }
    // The first entry for a number wins, within a section and across sections (newest first), so one table does both.
    const applying = table.kindOf(num);
    if (applying !== -1) {
      // Only an in-use number's places are read back (`placesOf`).
      if (kind === 1 && applying === 1 && a < file.length && a !== table.fieldOf(num) && !extra.push(num, a)) {
        crowded = true;
        return false;
      }
      return true;
    }
    // Only entries in use are read back (an offset, or an object stream's number).
    table.set(num, kind, kind !== 0 ? a : 0);
    return true;
  };

  while (queue.length > 0) {
    const at = queue.shift()!;
    if (seen.has(at) || sections >= maxSections) return 'unreadable';
    seen.add(at);
    sections++;
    let dict: Map<string, Direct>;
    if (holds(file, at, kwXref)) {
      const table = tableAt(file, at);
      if (!table) return 'unreadable';
      const read = dictionaryAt(file, table.trailerAt);
      if (!read) return 'unreadable';
      dict = read[0];
      trailer ??= dict;
      for (const [from, count, rowsAt] of table.rows) {
        for (let k = 0; k < count; k++) {
          const e = rowsAt + k * 20;
          let offset = 0;
          for (let d = 0; d < 10; d++) {
            const c = file[e + d]!;
            if (c < 48 || c > 57) return 'unreadable';
            offset = offset * 10 + c - 48;
          }
          const kind = file[e + 17];
          if (kind !== 110 && kind !== 102) return 'unreadable';
          if (!add(from + k, kind === 110 ? 1 : 0, offset, false)) return refused ? done() : crowded ? 'unreadable' : 'over';
        }
      }
      const stm = dict.get('XRefStm');
      if (stm !== undefined) {
        if (!isNumber(stm) || !Number.isInteger(stm) || stm < 0 || stm >= file.length) return 'unreadable';
        // The table's own stream is read next, before older sections: the table's entries win over it.
        hybrid.add(stm);
        queue.unshift(stm);
      }
    } else {
      const stream = streamHere(file, at);
      if (!stream || nameIn(stream.dict.get('Type')) !== 'XRef' || stream.doubt) return 'unreadable';
      dict = stream.dict;
      if (!hybrid.has(at)) trailer ??= dict;
      const w = dict.get('W');
      const size = dict.get('Size');
      if (!Array.isArray(w) || w.length !== 3 || !w.every((n) => isNumber(n) && Number.isInteger(n) && n >= 0 && n <= 8) || !isNumber(size)) return 'unreadable';
      const [w0, w1, w2] = w as [number, number, number];
      const rowWidth = w0 + w1 + w2;
      if (rowWidth === 0) return 'unreadable';
      const indexValue = dict.get('Index') ?? [0, size];
      if (!Array.isArray(indexValue) || indexValue.length % 2 !== 0 || !indexValue.every((n) => isNumber(n) && Number.isInteger(n) && n >= 0)) return 'unreadable';
      const index = indexValue as number[];
      const steps = stepsOf(dict);
      if (steps.over) {
        run.over = steps.over;
        return 'over';
      }
      if (steps.doubt || steps.notUnpacked || steps.crypt !== undefined || steps.steps.some((step) => step !== 'Flate') || steps.steps.length > 1) return 'unreadable';
      if (!run.charge(streamUnits)) return 'over';
      // Rows, numbered by /Index.
      let pair = 0;
      let left = index[1] ?? 0;
      let num = index[0] ?? 0;
      let stop = false;
      let listed = false;
      const readRow = (row: Uint8Array): boolean => {
        while (left === 0) {
          pair += 2;
          if (pair >= index.length) {
            // More rows than /Index lists: qpdf ignores them (and so does `rows` from here on; they are still charged).
            listed = true;
            return true;
          }
          num = index[pair]!;
          left = index[pair + 1]!;
        }
        let kind = w0 === 0 ? 1 : 0;
        let a = 0;
        for (let i = 0; i < w0; i++) kind = kind * 256 + row[i]!;
        for (let i = w0; i < w0 + w1; i++) a = a * 256 + row[i]!;
        if (!add(num, kind, a, true)) return (stop = true), false;
        num++;
        left--;
        return true;
      };
      const held = new Uint8Array(rowWidth);
      let pending = 0;
      const undo = steps.columns > 0 ? new RowUndo(steps.columns) : undefined;
      if (steps.columns > 0 && steps.columns !== rowWidth) return 'unreadable';
      const rows = (chunk: Uint8Array): boolean => {
        if (listed) return true;
        if (undo) return undo.feed(chunk, readRow);
        for (let i = 0; i < chunk.length; ) {
          const takeBytes = Math.min(rowWidth - pending, chunk.length - i);
          held.set(chunk.subarray(i, i + takeBytes), pending);
          pending += takeBytes;
          i += takeBytes;
          if (pending === rowWidth) {
            pending = 0;
            if (!readRow(held)) return false;
          }
        }
        return true;
      };
      const data = stream.data;
      if (steps.steps.length === 0) {
        if (!run.charge(data.length * byteUnits)) return 'over';
        rows(data);
      } else {
        const unpacked = await unpackCounted(start, data, (chunk) => run.charge(chunk.length * byteUnits * steps.weight) && rows(chunk));
        if (typeof unpacked === 'object') {
          // A cross-reference stream that does not unpack fails qpdf at once; what it read is charged with its bound.
          run.charge(unpacked.notAccepted * ratios.Flate! * byteUnits * steps.weight);
          if (run.over) return 'over';
          return 'unreadable';
        }
      }
      if (run.over) return 'over';
      if (stop) return refused ? done() : crowded ? 'unreadable' : 'over';
    }
    if (hybrid.has(at)) continue;
    const prev = dict.get('Prev');
    if (prev !== undefined) {
      if (!isNumber(prev) || !Number.isInteger(prev) || prev < 0 || prev >= file.length) return 'unreadable';
      queue.push(prev);
    }
  }
  return done();

  function done(): Chain | 'unreadable' {
    if (!trailer) return 'unreadable';
    // Every in-use entry must point at its own object's header, or qpdf may rebuild the table by scanning the file and
    // find objects (object streams among them) no section names: the chain then counts as unread (tiered doubt).
    for (let num = 0; num < table.size; num++) if (table.kindOf(num) === 1 && headerNumber(file, table.fieldOf(num)) !== num) return 'unreadable';
    return { table, placesOf, trailer, entries: run.entries, refused };
  }
}

/**
 * The newest-entry table the walk reads, for tests that pin it against qpdf's `--show-xref`: for each object number
 * in use, `[1, offset]` or `[2, stream]`; undefined when the chain does not read.
 */
export async function chainTable(file: Uint8Array, start: InflateStart): Promise<Map<number, [number, number]> | undefined> {
  const chain = await readChain(file, start, new Run(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY));
  if (typeof chain === 'string') return undefined;
  const table = new Map<number, [number, number]>();
  for (let num = 0; num < chain.table.size; num++) {
    const kind = chain.table.kindOf(num);
    if (kind === 1 || kind === 2) table.set(num, [kind, chain.table.fieldOf(num)]);
  }
  return table;
}

// ---------------------------------------------------------------------------------------------------------------------
// The count.

/** A stream of at most this many packed bytes is small: counted in groups of up to `smallGroup` at a time. */
const smallStream = 64 * 1024;
const smallGroup = 32;

/** One object stream to count: where it is, its dictionary, data and steps, and its bound. */
type Candidate = { num: number; gen: number; dict: Map<string, Direct>; data: Uint8Array; steps: Steps; bound: number; doubt: boolean; encrypted: boolean };

/** A stream's bound: its packed length × its ratio × the densest charge × its weight, and its fixed charges. */
function boundOf(data: Uint8Array, steps: Steps, doubt: boolean, objects: number): number {
  if (steps.notUnpacked && !doubt) return data.length * byteUnits + streamUnits;
  const weight = doubt || steps.doubt ? worstWeight : steps.weight;
  const ratio = doubt || steps.doubt ? Math.max(steps.ratio, ratios.Flate!) : steps.ratio;
  return data.length * ratio * densestUnits * weight + streamUnits + objectUnits * objects;
}

const objectCount = (dict: Map<string, Direct>) => {
  const n = dict.get('N');
  return isNumber(n) && Number.isInteger(n) && n >= 0 ? n : 0;
};

/**
 * Counts the work qpdf would do opening `file` (bound-object-streams, design decisions 1 to 5): the pure count, with no
 * qpdf and no password. An encrypted file whose bounds cannot settle it answers `needs-key`, and `countOpening` in
 * inspect.ts resumes it after its one key call.
 */
export async function countFile(file: Uint8Array, tools: OpeningTools): Promise<OpeningAnswer> {
  const run = new Run(openingBudget(file.length), entryCap(file.length));
  const chain = await readChain(file, tools.start, run);
  if (chain === 'over') return { kind: 'over', reason: run.over ?? 'units' };
  if (chain === 'unreadable') return doubtCount(file, tools, run);
  if (chain.refused) return { kind: 'within', units: run.units };
  const { table } = chain;

  // /Encrypt or /ID, or anything inside /Encrypt, in an object stream: over, with no qpdf call (security S1).
  const encryptValue = chain.trailer.get('Encrypt');
  const inObjectStream = (ref: [number, number] | undefined) => ref !== undefined && table.kindOf(ref[0]) === 2;
  const idValue = chain.trailer.get('ID');
  const encryptRef = refIn(encryptValue);
  if (inObjectStream(encryptRef) || inObjectStream(refIn(idValue))) return { kind: 'over', reason: 'encrypt-in-object-stream' };
  if (idValue !== undefined && referencesIn(idValue).some(inObjectStream)) return { kind: 'over', reason: 'encrypt-in-object-stream' };
  let encryptDict: Map<string, Direct> | undefined;
  if (encryptValue instanceof Map) encryptDict = encryptValue;
  else if (encryptRef) {
    const place = table.kindOf(encryptRef[0]) === 1 ? table.fieldOf(encryptRef[0]) : undefined;
    const head = place === undefined ? undefined : objHeaderAt(file, place);
    const read = head ? dictionaryAt(file, skipSpace(file, head[2])) : undefined;
    encryptDict = read?.[0];
  }
  if (encryptDict && referencesIn(encryptDict).some(inObjectStream)) return { kind: 'over', reason: 'encrypt-in-object-stream' };
  // qpdf treats a file as encrypted only when its trailer's /Encrypt is a dictionary: `null`, a reference to a free,
  // missing or null object, or any other value is no encryption (stage 2, code review M3). A dictionary the walk cannot
  // read here counts as none too: its ciphertext is then counted as plain data, and fails closed.
  const encrypted = encryptDict !== undefined;

  // A stream's indirect /Length, read as qpdf reads it: the whole number its own in-use entry's object holds.
  const lengthOf = (ref: [number, number]): number | undefined => {
    if (table.kindOf(ref[0]) !== 1) return undefined;
    const head = objHeaderAt(file, table.fieldOf(ref[0]));
    if (!head || head[0] !== ref[0] || head[1] !== ref[1]) return undefined;
    const value = wholeAt(file, skipSpace(file, head[2]));
    return value && byteClass[file[value[1]] ?? 32] !== 0 ? value[0] : undefined;
  };

  // Every object stream qpdf can unpack: each number an applying type-2 entry names, at every place any section gives.
  const named = new Set<number>();
  for (let num = 0; num < table.size; num++) if (table.kindOf(num) === 2) named.add(table.fieldOf(num));
  const candidates: Candidate[] = [];
  for (const num of named) {
    // A stream whose own entry is missing or free is never unpacked.
    if (table.kindOf(num) !== 1) continue;
    for (const place of chain.placesOf(num)) {
      const stream = streamHere(file, place, lengthOf);
      // A place that does not read as a stream here may still read in qpdf: every stream is then counted as in doubt.
      if (!stream) return doubtCount(file, tools, new Run(run.budget, run.cap));
      const steps = stepsOf(stream.dict);
      if (steps.over) return { kind: 'over', reason: steps.over };
      const objects = objectCount(stream.dict);
      candidates.push({ num: stream.num, gen: stream.gen, dict: stream.dict, data: stream.data, steps, bound: boundOf(stream.data, steps, stream.doubt, objects), doubt: stream.doubt, encrypted });
    }
  }
  return countCandidates(candidates, run, tools, encryptDict);
}

/** The crypt filter an object stream is decrypted with: `none`, or qpdf's method name, or undefined when in doubt. */
function cryptFor(candidate: Candidate, encryptDict: Map<string, Direct> | undefined, key: OpeningKey): 'none' | 'RC4' | 'AESv2' | 'AESv3' | undefined {
  const method = (name: string | undefined) => (name === 'V2' ? 'RC4' : name === 'AESV2' ? 'AESv2' : name === 'AESV3' ? 'AESv3' : name === 'None' ? 'none' : undefined);
  if (candidate.steps.crypt !== undefined) {
    if (candidate.steps.crypt === 'Identity') return 'none';
    const filters = encryptDict?.get('CF');
    const named = filters instanceof Map ? filters.get(candidate.steps.crypt) : undefined;
    return named instanceof Map ? method(nameIn(named.get('CFM'))) : undefined;
  }
  const given = key.method === 'none' || key.method === 'identity' ? 'none' : key.method === 'RC4' || key.method === 'AESv2' || key.method === 'AESv3' ? key.method : undefined;
  return given;
}

/** Decrypts one object stream's data as qpdf would, or gives undefined (fail closed: charged its bound). */
async function decrypted(candidate: Candidate, method: 'none' | 'RC4' | 'AESv2' | 'AESv3', key: OpeningKey, tools: OpeningTools): Promise<Uint8Array | undefined> {
  if (method === 'none') return candidate.data;
  if (method === 'RC4') return rc4(objectKey(key.key, candidate.num, candidate.gen, false), candidate.data);
  const aesKey = method === 'AESv3' ? key.key : objectKey(key.key, candidate.num, candidate.gen, true);
  if (!tools.decryptAesCbc || candidate.data.length < 32 || candidate.data.length % 16 !== 0) return undefined;
  try {
    return await tools.decryptAesCbc(aesKey, candidate.data.subarray(0, 16), candidate.data.subarray(16));
  } catch {
    // Padding or length that does not decrypt: qpdf keeps the data; we charge the bound.
    return undefined;
  }
}

/**
 * Whether a candidate must be decrypted with the file's key before it is counted: an encrypted file's object stream
 * that is read (not in doubt, not behind a filter qpdf reads no objects from) and does not name `/Crypt /Identity`.
 */
const needsKey = (candidate: Candidate) => candidate.encrypted && !candidate.steps.notUnpacked && !candidate.doubt && !candidate.steps.doubt && candidate.steps.crypt !== 'Identity';

/**
 * Bounds first: when every object stream's bound fits with what is charged, nothing is unpacked. Otherwise streams are
 * counted largest bound first, until what is charged passes the budget (`over`) or it plus the bounds left fit
 * (`within`). With no key yet, every stream that needs none is counted first; then, if the rest still need counting,
 * the answer is `needs-key` with those streams, and its `resume` counts them with the key, as plain data when qpdf
 * says the file is not encrypted (`'plain'`), or ends the count when qpdf could not open the file (no key).
 */
async function countCandidates(candidates: Candidate[], run: Run, tools: OpeningTools, encryptDict: Map<string, Direct> | undefined, key?: OpeningKey): Promise<OpeningAnswer> {
  if (key !== undefined || !candidates.some(needsKey)) return answerOf(await countList(candidates, run, tools, encryptDict, key, 0));
  const keyed = candidates.filter(needsKey);
  const keyless = candidates.filter((each) => !needsKey(each));
  const keyedBounds = keyed.reduce((sum, each) => sum + each.bound, 0);
  // The streams that need no key, counted first with the keyed ones' bounds still owed (stage 2, code review M3).
  const first = await countList(keyless, run, tools, encryptDict, undefined, keyedBounds);
  if (first.kind === 'over' || first.settled) return answerOf(first);
  if (run.units + keyedBounds <= run.budget / 4) return { kind: 'within', units: run.units + keyedBounds };
  const units = run.units;
  return {
    kind: 'needs-key',
    units,
    resume: (given, resumed) => {
      // qpdf could not open the file (no password, or a wrong one): it opens none of its object streams either.
      if (given === undefined) return Promise.resolve({ kind: 'within', units });
      const again = new Run(run.budget, run.cap);
      again.units = units;
      // qpdf opened it and says it is not encrypted: every stream is counted as plain data, never left uncounted.
      const list = given === 'plain' ? keyed.map((each) => ({ ...each, encrypted: false })) : keyed;
      return countList(list, again, resumed, encryptDict, given === 'plain' ? undefined : given, 0).then(answerOf);
    },
  };
}

/** A list's count as the count's answer (the `settled` mark is the list's own). */
const answerOf = (counted: Awaited<ReturnType<typeof countList>>): OpeningAnswer => (counted.kind === 'within' ? { kind: 'within', units: counted.units } : counted);

/**
 * Counts `candidates` largest bound first, `owed` units of other streams' bounds still to come: `within` with
 * `settled` when the bounds settle it, `within` when every stream is counted, or `over`.
 */
async function countList(candidates: Candidate[], run: Run, tools: OpeningTools, encryptDict: Map<string, Direct> | undefined, key: OpeningKey | undefined, owed: number): Promise<{ kind: 'within'; units: number; settled?: boolean } | { kind: 'over'; reason: OverReason }> {
  candidates.sort((a, b) => b.bound - a.bound);
  let boundsLeft = candidates.reduce((sum, each) => sum + each.bound, 0);
  const over = () => ({ kind: 'over' as const, reason: run.over ?? 'units' });
  /** One candidate counted, decrypted first when it must be: false once the budget is passed. */
  const counted = async (candidate: Candidate): Promise<boolean> => {
    let data: Uint8Array | undefined = candidate.data;
    if (needsKey(candidate)) {
      // Never reached with no key (`countCandidates` asks for it first); fail closed if it were.
      const method = key === undefined ? undefined : cryptFor(candidate, encryptDict, key);
      data = method === undefined ? undefined : await decrypted(candidate, method, key!, tools);
    }
    if (data === undefined || candidate.doubt || candidate.steps.doubt || candidate.steps.notUnpacked) return run.charge(candidate.bound);
    return countOne(candidate, data, run, tools);
  };
  let index = 0;
  while (index < candidates.length) {
    // Settled by bounds (Build decision 3): what is charged and every bound left, an upper bound of qpdf's work, is the
    // file's count, which each opening spends; only when it is within a quarter of the budget, so four openings fit.
    if (run.units + boundsLeft + owed <= run.budget / 4) return { kind: 'within', units: run.units + boundsLeft + owed, settled: true };
    // Small streams are counted several at a time (Build decision 12): each unpacking is asynchronous, and one at a
    // time a file of 100,000 small object streams spent most of its count waiting. A large stream is counted alone, so
    // at most one large decrypted copy is held at a time.
    const group: Candidate[] = [candidates[index]!];
    if (group[0]!.data.length <= smallStream)
      while (group.length < smallGroup && index + group.length < candidates.length) {
        const next = candidates[index + group.length]!;
        if (next.data.length > smallStream) break;
        group.push(next);
      }
    index += group.length;
    for (const each of group) boundsLeft -= each.bound;
    const results = await Promise.all(group.map(counted));
    if (results.includes(false) || run.over !== undefined) return over();
  }
  return run.units <= run.budget ? { kind: 'within', units: run.units } : over();
}

/** Counts one object stream's unpacked data with the tokenizer: true while within the budget. */
async function countOne(candidate: Candidate, data: Uint8Array, run: Run, tools: OpeningTools): Promise<boolean> {
  const { steps } = candidate;
  if (!run.charge(streamUnits + objectUnits * objectCount(candidate.dict))) return false;
  // A stream qpdf reads objects from (`/Type /ObjStm` with direct whole numbers for `/N` and `/First`) is counted object
  // by object. A stream with neither `/First` nor a `/Type` other than a direct name (a cross-reference stream) is
  // counted as one run of tokens, which charges at least what qpdf does with it. Any other stream may be one qpdf reads
  // objects from by values the count does not resolve (an indirect `/Type`, `/N` or `/First`, which qpdf resolves and
  // then parses each object from its own offset), so it is charged its bound in doubt (stage 2 round 2, Build decision
  // 45).
  const { dict } = candidate;
  // A header or object that does not read as qpdf parses it: the stream's bound in doubt (stage 2, code review M4).
  const inDoubt = () => run.charge(boundOf(candidate.data, steps, true, objectCount(candidate.dict)));
  const objectStream = nameIn(dict.get('Type')) === 'ObjStm' && isNumber(dict.get('N')) && Number.isInteger(dict.get('N')) && (dict.get('N') as number) >= 0 && isNumber(dict.get('First')) && Number.isInteger(dict.get('First'));
  const oneRun = !dict.has('First') && (!dict.has('Type') || nameIn(dict.get('Type')) !== undefined);
  if (!objectStream && !oneRun) return inDoubt();
  const reader = objectStream ? new ObjectStreamCounter(objectCount(dict), dict.get('First')) : new ObjectStreamCounter(0, 0);
  const { counter } = reader;
  let charged = 0;
  const settle = () => {
    const units = counter.units - charged;
    charged = counter.units;
    return run.charge(units);
  };
  const undo = steps.columns > 0 ? new RowUndo(steps.columns) : undefined;
  const take = (chunk: Uint8Array): boolean => {
    if (!run.charge(chunk.length * byteUnits * steps.weight)) return false;
    if (undo) {
      if (!undo.feed(chunk, (row) => reader.feed(row))) return false;
    } else if (!reader.feed(chunk)) return false;
    return settle();
  };
  if (reader.doubt) return inDoubt();
  if (steps.steps.length === 0) {
    if (!take(data)) return reader.doubt ? inDoubt() : false;
  } else if (steps.steps.length === 1 && steps.steps[0] === 'Flate') {
    const unpacked = await unpackCounted(tools.start, data, take);
    if (reader.doubt) return inDoubt();
    if (typeof unpacked === 'object') return run.charge(unpacked.notAccepted * steps.ratio * densestUnits * steps.weight);
    if (unpacked === 'stopped') return run.over === undefined;
  } else {
    // Other unpacking steps are not unpacked here: charged their bound (fail closed).
    return run.charge(candidate.bound);
  }
  if (!reader.end()) return inDoubt();
  return settle();
}

// ---------------------------------------------------------------------------------------------------------------------
// Tiered doubt: a chain the count cannot read (bound-object-streams, design decision 4).

const wordN = 1;
const wordFirst = 2;
const wordType = 4;

/**
 * When the chain cannot be read, one linear scan of the raw bytes everywhere (other streams' data, strings and comments
 * included; never skipping ahead by a `/Length`) finds every stream that could be a cross-reference or object stream:
 * once a name spelled `N` and a name spelled `First` (any `#xx` spelling), or a name spelled `XRef` or `ObjStm`, have
 * been seen since the last stream found this way, the next `stream` keyword is one, whatever its dictionary says. Each
 * is counted as the walk counts a stream, largest bound first; one that does not unpack is charged its bound. A
 * stream's data ends at its direct `/Length` only when `endstream` follows it; any other length (indirect, wrong or
 * missing) runs the data to the file's end, in doubt (stage 2, M2). When an `Encrypt` name is seen anywhere in the
 * file, every such stream but a cross-reference stream may be ciphertext: the streams that need no key are counted
 * first, and the rest wait for the reading's one key call (`needs-key`). If qpdf gives a key, one whose `N G obj`
 * header and dictionary read is decrypted with it, as the walk decrypts its object streams; if qpdf opened the file
 * and says it is not encrypted (an `Encrypt` name with no encryption behind it), each is counted as plain data (stage
 * 2, M3); with no key (no password, or a wrong one) qpdf opens none of the file's objects, so the count ends. One whose
 * header or dictionary does not read is charged its bound (Build decision 26). If they fit, qpdf decides as before
 * (`unreadable`).
 */
async function doubtCount(file: Uint8Array, tools: OpeningTools, run: Run): Promise<OpeningAnswer> {
  let seen = 0;
  let encrypted = false;
  let lastHeaderEnd = -1;
  const candidates: Candidate[] = [];
  const found: { dict: Map<string, Direct>; data: Uint8Array; steps: Steps; fits: boolean; isXref: boolean; head: [number, number] | undefined }[] = [];
  for (let at = 0; at < file.length; at++) {
    const byte = file[at]!;
    if (byte === 47) {
      const name = nameText(file, at + 1);
      if (!name) continue;
      const text = name[0];
      if (text === 'N') seen |= wordN;
      else if (text === 'First') seen |= wordFirst;
      else if (text === 'XRef' || text === 'ObjStm') seen |= wordType;
      else if (text === 'Encrypt') encrypted = true;
      at = name[1] - 1;
      continue;
    }
    if (byte === 111 && holds(file, at, kwObj)) {
      lastHeaderEnd = at + kwObj.length;
      continue;
    }
    if (byte !== 115 || !holds(file, at, kwStream) || holds(file, at - 3, kwEndstream)) continue;
    const isCandidate = (seen & wordType) !== 0 || ((seen & wordN) !== 0 && (seen & wordFirst) !== 0);
    if (!isCandidate) continue;
    seen = 0;
    let dataAt = at + kwStream.length;
    if (file[dataAt] === 13 && file[dataAt + 1] === 10) dataAt += 2;
    else if (file[dataAt] === 10 || file[dataAt] === 13) dataAt++;
    // Its dictionary, when the bytes since the last `obj` read as one ending at this keyword.
    const read = lastHeaderEnd >= 0 ? dictionaryAt(file, skipSpace(file, lastHeaderEnd)) : undefined;
    const fits = read !== undefined && skipSpace(file, read[1]) === at;
    const dict = fits ? read[0] : new Map<string, Direct>();
    // A direct length followed by `endstream`; anything else (an indirect length qpdf resolves through the table it
    // rebuilds, a wrong one) runs to the file's end, in doubt (stage 2, security M2). The scan itself goes on from the
    // next `endstream` either way.
    const length = verifiedLength(file, dataAt, dict.get('Length'));
    const data = file.subarray(dataAt, length === undefined ? file.length : dataAt + length);
    const steps = stepsOf(dict);
    if (steps.over) return { kind: 'over', reason: 'doubt' };
    const head = fits ? headerBefore(file, lastHeaderEnd - kwObj.length) : undefined;
    found.push({ dict, data, steps, fits: fits && length !== undefined, isXref: nameIn(dict.get('Type')) === 'XRef', head });
    at = (length === undefined ? endstreamFrom(file, dataAt) : dataAt + length) - 1;
  }
  // Whether the file is encrypted is known only once the whole file is scanned: an `Encrypt` name after a stream makes
  // that stream ciphertext as much as one before it.
  for (const { dict, data, steps, fits, isXref, head } of found) {
    const ciphertext = encrypted && !isXref;
    const doubt = !fits || (ciphertext && head === undefined);
    const [num, gen] = head ?? [0, 0];
    candidates.push({ num, gen, dict, data, steps, bound: boundOf(data, steps, doubt, objectCount(dict)), doubt, encrypted: ciphertext && !doubt });
  }
  return asDoubt(await countCandidates(candidates, run, tools, undefined));
}

/** A count of streams found by the scan, as tiered doubt gives it: over by doubt, or `unreadable` when within. */
function asDoubt(counted: OpeningAnswer): OpeningAnswer {
  if (counted.kind === 'over') return { kind: 'over', reason: 'doubt' };
  if (counted.kind === 'within') return { kind: 'unreadable', units: counted.units };
  if (counted.kind === 'needs-key') {
    const { resume } = counted;
    return { ...counted, resume: async (key, tools) => asDoubt(await resume(key, tools)) };
  }
  return counted;
}

/** The `N G obj` header ending with the `obj` keyword at `objAt`: [number, generation], or undefined. */
function headerBefore(file: Uint8Array, objAt: number): [number, number] | undefined {
  let at = objAt - 1;
  if (file[at] !== 32) return undefined;
  let digits = 0;
  while (at - 1 >= 0 && file[at - 1]! >= 48 && file[at - 1]! <= 57 && digits < 11) {
    at--;
    digits++;
  }
  if (digits === 0 || file[at - 1] !== 32) return undefined;
  at--;
  digits = 0;
  while (at - 1 >= 0 && file[at - 1]! >= 48 && file[at - 1]! <= 57 && digits < 11) {
    at--;
    digits++;
  }
  if (digits === 0 || (at > 0 && byteClass[file[at - 1]!] === 0)) return undefined;
  const head = objHeaderAt(file, at);
  return head && head[2] === objAt + kwObj.length ? [head[0], head[1]] : undefined;
}
