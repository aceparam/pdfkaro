// The re-pack count (bound-stream-unpacking): qpdf's default write, which every job's first write from a visitor's
// bytes is (`plainCopy`, the rewrites in Protect, Remove a password and Repair, Merge's `--pages`), unpacks some streams
// and packs them again with no bound of its own, and Compress's `--recompress-flate` unpacks every Flate stream. Ratios
// up to 1,032, and predictors that cost up to 26 times plain unpacking, let a small file make one write run for
// minutes. Every PDF reading counts that work, in weighted units of unpacked bytes, and turns the file away past a
// budget linear in its size (`repackProblem`, in `readPdf` and Repair PDF); the compress tools count every Flate stream
// against their own budget and leave out `--recompress-flate` past it (`recompressProblem` in shrink.ts).
//
// Which streams count is exactly what `tests/unit/repack-pin.test.ts` finds qpdf's default write unpacks (design
// decision 2): a filter of Flate, LZW, ASCII85 and ASCIIHex steps only (`/Crypt` steps skipped), except the single names
// `/FlateDecode` and `/Fl`; and the catalog's `/Metadata` whenever its filter holds such a step, the single name included, which
// qpdf writes unpacked and holds in memory (its own budget).
//
// Each stream is first bounded from its dictionary: its stated length times its steps' largest ratios, weighted. Only
// when the bounds pass a budget, and always when the listing was not clean (a stated length may lie), is raw data read,
// on the reading's own qpdf after the listing is let go, largest bound first, at most 64 calls of 2,000 ids and 32 MiB,
// and counted by our own code: ASCII85 and ASCIIHex decoded in small loops, LZW through a counter that keeps only
// string lengths, Flate through the browser's decompressor (`unpack`), predictors weighted, never run. The count stops
// once it passes the budget or the rest is known to fit. Every doubt (no decompressor, a failed read, a stream qpdf did
// not give with no finite bound or after a listing that was not clean, past 64 calls) counts as past the budget. Nothing of the file goes into an answer, an
// error or the console.
//
// Before any of this, the stated lengths of every stream, counted or not, must add up to no more than the file's size
// plus a small slack (`overlapProblem`, stage 2): otherwise the cross-reference table places objects inside one
// another's data, and qpdf would copy, pack or unpack the same bytes once per object.
//
// Imports only qpdf-dicts, stream-filters and listing-estimate at run time (`check:worker`), and is built into
// `inspect-*.js`, fetched after every pick on every PDF page, so no request depends on the file.

import { unpack } from './listing-estimate';
import { isDict, isRef, type Dict, type Dictionaries, type RawRead } from './qpdf-dicts';
import { resolverFor, TooDeep } from './stream-filters';
import type { InflateStart } from './types';

const mib = 1024 * 1024;

/** The work budget's multiplier of the file's size (design decision 3, measured in task 4.2). */
export const repackMultiplier = 64;
/** The re-pack work budget, in weighted units: 32 MiB plus `repackMultiplier` times the file's size. */
export const repackBudget = (size: number) => 32 * mib + repackMultiplier * size;
/** The catalog metadata's budget, in unpacked bytes: 16 MiB plus the file's size (qpdf holds it unpacked). */
export const metadataBudget = (size: number) => 16 * mib + size;
/** Compress's `--recompress-flate` budget, in weighted units (design decision 7). */
export const recompressBudget = (size: number) => 256 * mib + 32 * size;

/** The weight of a Flate or LZW step's output when it carries predictor parameters (worst measured 26.4). */
export const predictorWeight = 32;
/** The weight of an ASCII85 step's output (measured 2.7). */
export const ascii85Weight = 3;
/** What each counted stream costs besides its bytes (qpdf's measured 32 µs a stream). */
export const repackStreamCharge = 4 * 1024;

/** The largest ratio of each step's output to its input, for the dictionary bound. */
export const stepRatios = { flate: 1032, lzw: 4096, a85: 4, ahx: 0.5 } as const;

/** The most calls, ids a call and stated raw bytes a call of the raw reads one count makes. */
export const maxRawCalls = 64;
export const rawCallIds = 2_000;
export const rawCallBytes = 32 * mib;

/** One step of a counted stream, in the order it is decoded. */
export type Step = { kind: keyof typeof stepRatios; predicted: boolean };
/** A counted stream: only what the count needs, so the listing can be let go. */
export type Counted = { id: string; steps: readonly Step[]; length: number | undefined; metadata: boolean };

/** Where the counted streams are found: every stream with its id and dictionary, values by reference, and the catalog's metadata id. */
export type RepackSource = { streams: Iterable<{ id: string; dict: Dict; length?: number }>; value: (ref: string) => unknown; metadata?: string };

/** Which set is counted: what qpdf's default write unpacks, or what `--recompress-flate` unpacks as well (every Flate stream). */
export type CountedSet = 'repack' | 'recompress';

const kinds = new Map<string, Step['kind']>([
  ['/FlateDecode', 'flate'],
  ['/Fl', 'flate'],
  ['/LZWDecode', 'lzw'],
  ['/LZW', 'lzw'],
  ['/ASCII85Decode', 'a85'],
  ['/A85', 'a85'],
  ['/ASCIIHexDecode', 'ahx'],
  ['/AHx', 'ahx'],
]);

/** A source from the reading's listing: each stream's direct or referenced `/Length`, and the trailer's `/Root /Metadata`. */
export function listingSource(listing: Dictionaries): RepackSource {
  const { objects } = listing;
  const value = (ref: string) => {
    const entry = objects.get(ref);
    return entry && 'value' in entry ? entry.value : undefined;
  };
  const length = (given: unknown): number | undefined => {
    const found = isRef(given) ? value(given) : given;
    return typeof found === 'number' && Number.isInteger(found) && found >= 0 ? found : undefined;
  };
  function* streams() {
    for (const [id, entry] of objects) if ('stream' in entry) yield { id, dict: entry.stream.dict, length: length(entry.stream.dict['/Length']) };
  }
  let metadata: string | undefined;
  const root = listing.trailer?.['/Root'];
  const catalog = isRef(root) ? value(root) : root;
  if (isDict(catalog) && isRef(catalog['/Metadata'])) metadata = catalog['/Metadata'];
  return { streams: streams(), value, ...(metadata ? { metadata } : {}) };
}

/**
 * What the stated lengths of every stream may add up to past the file's size (stage 2, task 7.1). Stream data cannot
 * overlap other bytes in a file qpdf reads cleanly, so in a genuine file the lengths add up to less than its size by at
 * least every object header, every `stream` and `endstream`, the cross-reference table and the trailer; an encrypted
 * stream's IV and padding are inside its stated length and inside the file. No genuine file needs any slack: this one
 * stream charge keeps the rule off an exact edge, and lets a crafted file overlap by at most 4 KiB.
 */
export const overlapSlack = repackStreamCharge;

/**
 * Whether the stated `/Length` of every stream in the listing, counted or not, adds up past the file's size plus
 * `overlapSlack` (stage 2 security, task 7.1): a cross-reference table that places objects inside one another's data,
 * every length right, gives a clean listing while qpdf copies, packs or unpacks the same bytes once per object. A
 * length given by reference is resolved as the count resolves it; one that is not a whole number from 0 up counts as
 * past (qpdf's listing fails on a wrong length, so a listed stream has none, crafted files only). Linear in the
 * listing; reads no stream data.
 */
export function overlapProblem(listing: Dictionaries, size: number): 'packed' | undefined {
  const limit = size + overlapSlack;
  let total = 0;
  for (const { length } of listingSource(listing).streams) {
    if (length === undefined) return 'packed';
    total += length;
    if (total > limit) return 'packed';
  }
  return undefined;
}

/**
 * The counted streams of a source, or `'packed'` when a filter or parameters value is reached through more than
 * `referenceDepth` references. One pass: each stream once, each reference followed once and each resolved filter or
 * parameters value judged once (remembered by the value itself), no recursion.
 */
export function countedStreams(source: RepackSource, set: CountedSet = 'repack'): Counted[] | 'packed' {
  const resolve = resolverFor(source.value);
  const filters = new WeakMap<object, Step['kind'][] | null>();
  const parms = new WeakMap<object, boolean>();
  const found: Counted[] = [];
  try {
    for (const { id, dict, length } of source.streams) {
      const metadata = id === source.metadata;
      const filter = resolve(dict['/Filter']);
      let names: Step['kind'][] | null;
      if (typeof filter === 'string') {
        // The single names /FlateDecode and /Fl are left packed by qpdf's default write (pinned), but count for the
        // metadata (written unpacked) and for `--recompress-flate`.
        if ((filter === '/FlateDecode' || filter === '/Fl') && set === 'repack' && !metadata) continue;
        const kind = kinds.get(filter);
        names = kind ? [kind] : null;
      } else if (Array.isArray(filter)) {
        names = filters.get(filter) ?? null;
        if (!filters.has(filter)) {
          names = arraySteps(filter, resolve);
          filters.set(filter, names);
        }
      } else continue;
      if (names === null || names.length === 0) continue;
      const given = resolve(dict['/DecodeParms']);
      let predicted = false;
      if (names.some((kind) => kind === 'flate' || kind === 'lzw') && typeof given === 'object' && given !== null) {
        const known = parms.get(given);
        predicted = known ?? predicts(given, resolve);
        if (known === undefined) parms.set(given, predicted);
      }
      const steps = names.map((kind) => ({ kind, predicted: predicted && (kind === 'flate' || kind === 'lzw') }));
      found.push({ id, steps, length, metadata });
    }
  } catch (error) {
    if (error instanceof TooDeep) return 'packed';
    throw error;
  }
  return found;
}

/** The steps of a resolved filter array, `/Crypt` skipped, or null when any item is a step qpdf leaves packed or not a name. */
function arraySteps(filter: unknown[], resolve: (value: unknown) => unknown): Step['kind'][] | null {
  const steps: Step['kind'][] = [];
  for (const item of filter) {
    const name = resolve(item);
    if (name === '/Crypt') continue;
    const kind = typeof name === 'string' ? kinds.get(name) : undefined;
    if (!kind) return null;
    steps.push(kind);
  }
  return steps;
}

/** Whether a resolved /DecodeParms value (itself, or any array entry) gives a /Predictor other than 1, wherever it sits. */
function predicts(given: object, resolve: (value: unknown) => unknown): boolean {
  const one = (dict: unknown) => isDict(dict) && '/Predictor' in dict && resolve(dict['/Predictor']) !== 1;
  if (isDict(given)) return one(given);
  if (!Array.isArray(given)) return false;
  for (const item of given) if (one(resolve(item))) return true;
  return false;
}

/** A step's output weight. */
const weightOf = (step: Step) => (step.predicted ? predictorWeight : step.kind === 'a85' ? ascii85Weight : 1);

/** The work and final size bound of `size` input bytes through `steps`, with the per-stream charge. */
function boundThrough(size: number, steps: readonly Step[], charge = repackStreamCharge): { work: number; out: number } {
  let work = charge;
  let out = size;
  for (const step of steps) {
    out *= stepRatios[step.kind];
    work += out * weightOf(step);
  }
  return { work, out };
}

/** A counted stream's dictionary bound: Infinity when its length is not known. */
export function boundOf(stream: Counted): { work: number; out: number } {
  if (stream.length === undefined) return { work: Number.POSITIVE_INFINITY, out: Number.POSITIVE_INFINITY };
  return boundThrough(stream.length, stream.steps);
}

/** How the raw data of chosen streams is read: a qpdf on the same instance, or pdf-lib's raw streams. */
export type RawReader = (ids: string[]) => RawRead | Promise<RawRead>;

export type CountOptions = {
  /** The work budget, in weighted units. */
  budget: number;
  /** The catalog metadata's budget, in unpacked bytes. */
  metadataBudget: number;
  /** Whether stated lengths are trusted (a clean listing): only then may the dictionary bound settle the count. */
  trusted: boolean;
  read: RawReader;
  /** The browser's decompressor, asked for only when a stream with a Flate step must be counted. */
  start: () => Promise<InflateStart | undefined>;
};

/**
 * Whether the counted streams pass either budget (design decisions 3 and 4). With trusted lengths and every bound within
 * both budgets, nothing is read. Otherwise raw data is read in calls of at most `rawCallIds` ids and `rawCallBytes`
 * stated bytes, largest bound first (the metadata first when its bound passes its own budget), at most `maxRawCalls`
 * calls; the count stops once it passes the budget, or once it plus the remaining bounds fits (trusted lengths only).
 * Any doubt is true: a read that failed, a stream not given whose bound is not finite or whose length is not trusted,
 * no decompressor when one is needed, or more calls than allowed.
 */
export async function countOver(streams: readonly Counted[], options: CountOptions): Promise<boolean> {
  return (await countWork(streams, options)).over;
}

/**
 * As `countOver`, with the work found: when not over, `work` is at most the budget and at least the work the streams
 * cost (the units counted plus the bounds not read), so a caller can add more streams to it (Compress's pictures, design
 * decision 7). When over, `work` is past the budget or not finite.
 */
export async function countWork(streams: readonly Counted[], options: CountOptions): Promise<{ over: boolean; work: number }> {
  const over = { over: true, work: Number.POSITIVE_INFINITY };
  if (streams.length === 0) return { over: false, work: 0 };
  const bounded = streams.map((stream) => ({ stream, bound: boundOf(stream) }));
  const metaOver = (out: number) => out > options.metadataBudget;
  let total = 0;
  let metadataSettled = true;
  // Every count here is a whole number of bytes times small whole weights, well within a double's exact range.
  for (const { stream, bound } of bounded) {
    total += bound.work;
    if (stream.metadata && metaOver(bound.out)) metadataSettled = false;
  }
  if (options.trusted && total <= options.budget && metadataSettled) return { over: false, work: total };
  // Largest bound first; a metadata whose bound passes its own budget goes first, so it is always counted.
  bounded.sort((a, b) => {
    const first = (entry: (typeof bounded)[number]) => (entry.stream.metadata && metaOver(entry.bound.out) ? 1 : 0);
    return first(b) - first(a) || (b.bound.work > a.bound.work ? 1 : b.bound.work < a.bound.work ? -1 : 0);
  });
  // The bounds not yet counted: finite ones summed, and how many are not finite (or not trusted).
  let remaining = 0;
  let unknown = options.trusted ? 0 : 1;
  for (const { bound } of bounded) {
    if (Number.isFinite(bound.work)) remaining += bound.work;
    else unknown += 1;
  }
  let counted = 0;
  let calls = 0;
  let start: InflateStart | undefined | null = null;
  let at = 0;
  while (at < bounded.length) {
    if (counted > options.budget) return over;
    if (metadataSettled && unknown === 0 && counted + remaining <= options.budget) return { over: false, work: counted + remaining };
    if (calls === maxRawCalls) return over;
    // The next call's ids: at most rawCallIds, and stated bytes up to rawCallBytes (a stream of no known length alone).
    const batch: typeof bounded = [];
    let bytes = 0;
    while (at < bounded.length && batch.length < rawCallIds) {
      const size = bounded[at]!.stream.length ?? Number.POSITIVE_INFINITY;
      if (batch.length > 0 && bytes + size > rawCallBytes) break;
      batch.push(bounded[at]!);
      bytes += size;
      at += 1;
    }
    calls += 1;
    const read = await options.read(batch.map((entry) => entry.stream.id));
    if (typeof read === 'string') return over;
    for (const { stream, bound } of batch) {
      if (Number.isFinite(bound.work)) remaining -= bound.work;
      else if (options.trusted) unknown -= 1;
      const raw = read.get(stream.id);
      read.delete(stream.id);
      let found: { work: number; out: number };
      // A stream qpdf did not give counts its bound only when its stated length is trusted; after a listing that was
      // not clean it is past the budget (stage 2, task 7.2).
      if (raw === undefined) found = options.trusted ? bound : { work: Number.POSITIVE_INFINITY, out: Number.POSITIVE_INFINITY };
      else {
        if (start === null && stream.steps.some((step) => step.kind === 'flate')) start = await options.start();
        found = await countStream(raw, stream.steps, options.budget - counted, start ?? undefined, stream.metadata ? options.metadataBudget : undefined);
      }
      counted += found.work;
      if (counted > options.budget) return over;
      if (stream.metadata) {
        if (metaOver(found.out)) return over;
        metadataSettled = true;
      }
    }
  }
  return counted > options.budget ? over : { over: false, work: counted };
}

/**
 * The re-pack count at reading (design decision 1): the counted streams of the reading's listing against
 * `repackBudget` and `metadataBudget` of the file's size. `'packed'` past either, or on any doubt.
 */
export async function repackProblem(
  plan: readonly Counted[] | 'packed',
  size: number,
  trusted: boolean,
  read: RawReader,
  start: () => Promise<InflateStart | undefined>,
): Promise<'packed' | undefined> {
  if (plan === 'packed') return 'packed';
  const over = await countOver(plan, { budget: repackBudget(size), metadataBudget: metadataBudget(size), trusted, read, start });
  return over ? 'packed' : undefined;
}

// ---------------------------------------------------------------------------
// Counting one stream.

/** The piece of raw data passed through the steps before a Flate or LZW step at a time. */
const rawPiece = 64 * 1024;

/**
 * The weighted work of unpacking `raw` through `steps`, with the per-stream charge, and its final size. Stops once the
 * work passes `room` (the answer is then past it). Steps before the Flate or LZW step are decoded in pieces; Flate goes
 * through the browser's decompressor, whose failure counts what came out plus `stepRatios.flate` times the input it had
 * not yet taken (design decision 4); LZW through a counter of string lengths, run for both early-change settings, the
 * larger kept; steps after LZW are bounded by their ratios. With no decompressor, a Flate step counts as past `room`.
 * It also stops once the final size passes `outRoom` (the metadata's own budget).
 */
export async function countStream(raw: Uint8Array, steps: readonly Step[], room: number, start: InflateStart | undefined, outRoom = Number.POSITIVE_INFINITY): Promise<{ work: number; out: number }> {
  const core = steps.findIndex((step) => step.kind === 'flate' || step.kind === 'lzw');
  const before = core === -1 ? steps : steps.slice(0, core);
  const after = core === -1 ? [] : steps.slice(core + 1);
  let work = repackStreamCharge;
  // The steps before the core step, as pieces, each stage's output counted with its weight as it comes.
  const stages = before.map((step) => ({ step, decoder: textDecoder(step.kind as 'a85' | 'ahx') }));
  let preOut = 0;
  function* decoded(): Generator<Uint8Array> {
    for (let at = 0; at <= raw.length; at += rawPiece) {
      const last = at + rawPiece >= raw.length;
      let piece: Uint8Array = raw.subarray(at, Math.min(at + rawPiece, raw.length));
      for (const { step, decoder } of stages) {
        piece = decoder.push(piece, last);
        work += piece.length * weightOf(step);
      }
      preOut += piece.length;
      if (piece.length > 0) yield piece;
      if (last) return;
    }
  }
  const input = decoded();
  if (core === -1) {
    for (const piece of input) {
      void piece;
      if (work > room || preOut > outRoom) break;
    }
    return { work, out: preOut };
  }
  const step = steps[core]!;
  if (step.kind === 'lzw') {
    const counters = [new LzwCount(0), new LzwCount(1)];
    for (const piece of input) {
      for (const counter of counters) counter.push(piece);
      const most = Math.max(counters[0]!.out, counters[1]!.out);
      if (work + most * weightOf(step) > room || most > outRoom) break;
    }
    const out = Math.max(counters[0]!.out, counters[1]!.out);
    work += out * weightOf(step);
    const tail = boundThrough(out, after, 0);
    return { work: work + tail.work, out: tail.out };
  }
  // Flate: the decoders after it run on its output as it comes. A second unpacking step, which the filter check turns
  // away before any count, and a missing decompressor count as past the room.
  if (!start || after.some((each) => each.kind === 'flate' || each.kind === 'lzw')) return { work: Number.POSITIVE_INFINITY, out: Number.POSITIVE_INFINITY };
  const tails = after.map((each) => ({ step: each, decoder: textDecoder(each.kind as 'a85' | 'ahx') }));
  let out = 0;
  let taken = 0;
  // Pieces given one at a time with no `return`, so the decompressor's loop stopping early does not end the generator,
  // and what it did not take can still be counted after a failure.
  const pieces: Iterable<Uint8Array> = {
    [Symbol.iterator]: () => ({
      next: () => input.next(),
    }),
  };
  const take = (chunk: Uint8Array) => {
    work += chunk.length * weightOf(step);
    let piece = chunk;
    for (const { step: each, decoder } of tails) {
      piece = decoder.push(piece, false);
      work += piece.length * weightOf(each);
    }
    out += piece.length;
    return work <= room && out <= outRoom;
  };
  try {
    const ended = await unpack(start, pieces, take, (bytes) => {
      taken += bytes;
    });
    if (ended) {
      let piece: Uint8Array = new Uint8Array(0);
      for (const { step: each, decoder } of tails) {
        piece = decoder.push(piece, true);
        work += piece.length * weightOf(each);
      }
      out += piece.length;
    }
  } catch {
    // What the decompressor had not taken: what was given it but not taken, and the rest of the steps before it.
    for (const piece of input) void piece;
    const left = Math.max(0, preOut - taken);
    const tail = boundThrough(left, [step, ...after], 0);
    work += tail.work;
    out += tail.out;
  }
  return { work, out };
}

// ---------------------------------------------------------------------------
// The counters.

/** A stateful ASCII85 or ASCIIHex decoder as qpdf's: whitespace skipped, an error or the end marker stops it. */
type TextDecoderStep = { push(piece: Uint8Array, last: boolean): Uint8Array };

const whitespace = (code: number) => code === 32 || code === 9 || code === 10 || code === 12 || code === 13 || code === 11 || code === 0;

/** A decoder for one text step: ASCII85 (`z` only between groups, `~>` ends) or ASCIIHex (`>` ends, an odd digit padded). */
export function textDecoder(kind: 'a85' | 'ahx'): TextDecoderStep {
  return kind === 'a85' ? ascii85() : asciiHex();
}

function ascii85(): TextDecoderStep {
  const group = new Uint8Array(5);
  let count = 0;
  let state: 'data' | 'tilde' | 'done' = 'data';
  const flush = (out: Uint8Array, at: number): number => {
    if (count === 0) return at;
    for (let index = count; index < 5; index += 1) group[index] = 117;
    let value = 0;
    for (let index = 0; index < 5; index += 1) value = value * 85 + (group[index]! - 33);
    // As qpdf's unsigned 32-bit value: a group past 2^32 wraps.
    value %= 2 ** 32;
    for (let index = 0; index < count - 1; index += 1) out[at++] = Math.floor(value / 256 ** (3 - index)) % 256;
    count = 0;
    return at;
  };
  return {
    push(piece, last) {
      // At most four bytes a character (`z`), and one group left over.
      const out = new Uint8Array(piece.length * 4 + 4);
      let at = 0;
      for (let index = 0; index < piece.length && state !== 'done'; index += 1) {
        const code = piece[index]!;
        if (state === 'tilde') {
          if (code === 62) at = flush(out, at);
          state = 'done';
        } else if (whitespace(code)) continue;
        else if (code === 126) state = 'tilde';
        else if (code === 122) {
          if (count !== 0) state = 'done';
          else at += 4;
        } else if (code < 33 || code > 117) state = 'done';
        else {
          group[count++] = code;
          if (count === 5) at = flush(out, at);
        }
      }
      if (last && state === 'data') {
        at = flush(out, at);
        state = 'done';
      }
      return out.subarray(0, at);
    },
  };
}

function asciiHex(): TextDecoderStep {
  let high = -1;
  let done = false;
  return {
    push(piece, last) {
      const out = new Uint8Array((piece.length >> 1) + 2);
      let at = 0;
      for (let index = 0; index < piece.length && !done; index += 1) {
        const code = piece[index]!;
        if (whitespace(code)) continue;
        const value = code >= 48 && code <= 57 ? code - 48 : code >= 65 && code <= 70 ? code - 55 : code >= 97 && code <= 102 ? code - 87 : -1;
        if (value < 0) {
          // `>` ends the data; any other character is an error, where qpdf stops too.
          done = true;
          break;
        }
        if (high < 0) high = value;
        else {
          out[at++] = high * 16 + value;
          high = -1;
        }
      }
      if ((done || last) && high >= 0) {
        out[at++] = high * 16;
        high = -1;
      }
      if (last) done = true;
      return out.subarray(0, at);
    },
  };
}

/**
 * Counts what qpdf's LZW decoder gives, keeping only each table entry's length: 9 to 12-bit codes read most significant
 * bit first, 256 clears the table, 257 ends; the code size grows when the next entry plus `earlyChange` reaches 511,
 * 1,023 or 2,047. It stops where qpdf stops: the end code, a code past the table, or a full table (4,096) with no clear.
 */
export class LzwCount {
  out = 0;
  private readonly lengths = new Uint16Array(4096 - 258);
  private size = 0;
  private codeSize = 9;
  private last = 256;
  private buffer = 0;
  private bits = 0;
  private done = false;
  constructor(private readonly earlyChange: 0 | 1) {}

  push(piece: Uint8Array): void {
    for (let at = 0; at < piece.length && !this.done; at += 1) {
      this.buffer = ((this.buffer << 8) | piece[at]!) & 0xffffff;
      this.bits += 8;
      while (this.bits >= this.codeSize && !this.done) {
        const code = (this.buffer >> (this.bits - this.codeSize)) & ((1 << this.codeSize) - 1);
        this.bits -= this.codeSize;
        this.handle(code);
      }
    }
  }

  private handle(code: number): void {
    if (code === 256) {
      this.size = 0;
      this.codeSize = 9;
    } else if (code === 257) {
      this.done = true;
      return;
    } else {
      if (this.last !== 256) {
        if (code > 257 && code - 258 > this.size) {
          this.done = true;
          return;
        }
        const next = 258 + this.size;
        if (next === 4096) {
          this.done = true;
          return;
        }
        this.lengths[this.size++] = (this.last < 256 ? 1 : this.lengths[this.last - 258]!) + 1;
        const change = next + this.earlyChange;
        if (change === 511 || change === 1023 || change === 2047) this.codeSize += 1;
      }
      if (code < 256) this.out += 1;
      else {
        const index = code - 258;
        if (index >= this.size) {
          this.done = true;
          return;
        }
        this.out += this.lengths[index]!;
      }
    }
    this.last = code;
  }
}
