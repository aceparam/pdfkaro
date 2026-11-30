// The zlib steps shared by engines: fflate's streaming inflater and deflater
// as types, a zlib header check (`isZlib`), data deflated and framed as zlib
// data (`zlibDeflate`), raw deflate inflated with a cap (`inflateLimited`),
// and the first bytes of zlib data (`inflatePrefix`). Moved from `shrink.ts`
// and `picture.ts` with no change in behaviour. A pure module with no library:
// fflate's classes come in as arguments, so no engine imports fflate as a value.

/** fflate's streaming inflater, the one part of fflate used here. */
export type InflateClass = new (ondata: (chunk: Uint8Array, final: boolean) => void) => { push(chunk: Uint8Array, final?: boolean): void };
/** fflate's streaming deflater. */
export type DeflateClass = new (options: { level: 9 }, ondata: (chunk: Uint8Array, final: boolean) => void) => { push(chunk: Uint8Array, final?: boolean): void };
/** fflate's streaming inflater and deflater. */
export type Fflate = { Inflate: InflateClass; Deflate: DeflateClass };

class TooLong extends Error {}

/** fflate's streaming inflater, once made. */
type Inflater = InstanceType<InflateClass>;

/** Input that gives no output for this long means the deflate stream has ended (see `pushPieces`). */
export const quietInput = 68_096;

/**
 * Pushes raw deflate data into fflate's inflater in 1 KiB pieces, so no one
 * piece can make much more than a megabyte; the last piece is pushed as final.
 *
 * fflate does not say when the deflate stream has ended: the `final` its
 * `ondata` passes on is only the push's own flag, and every push after the end
 * copies all the input still pending, so trailing bytes would take time
 * growing with their square (16 MiB took 42 s, 32 MiB 564 s). No block holds
 * back output for more than a stored block's 65,535 bytes and its header, so
 * once `quietInput` bytes (66.5 KiB) in a row have made nothing, the next
 * piece is pushed as the final one and nothing more is pushed. fflate then
 * returns at once if the stream had already ended (the bytes after it are
 * trailing, ignored), finishes it if its final block ends within that piece,
 * and throws otherwise, so the data is refused. The next piece, not an empty
 * one: fflate accepts an empty final push whenever no input is pending, even
 * in the middle of a stream, so blocks that make nothing, lined up with the
 * pieces, could otherwise cut a stream short at a prefix. A stream holding
 * that many such blocks before more data is refused, which is safe. When no
 * piece is left, the last one was already pushed as final. `made` counts the
 * output so far; `stopped` ends the pushing early.
 */
export function pushPieces(inflater: Inflater, data: Uint8Array, made: () => number, stopped: () => boolean = () => false): void {
  const piece = 1024;
  let quiet = 0;
  for (let at = 0; at < data.length && !stopped(); at += piece) {
    const before = made();
    const last = at + piece >= data.length || quiet >= quietInput;
    inflater.push(data.subarray(at, at + piece), last);
    if (last) return;
    if (made() !== before) quiet = 0;
    else quiet += piece;
  }
}

/**
 * Inflates raw deflate data, pushing it in small pieces (`pushPieces`), and
 * stops as soon as the output passes `limit`.
 */
export function inflateLimited(data: Uint8Array, Inflate: InflateClass, limit: number): Uint8Array | undefined {
  const parts: Uint8Array[] = [];
  let size = 0;
  let ended = false;
  const inflater = new Inflate((chunk, final) => {
    size += chunk.length;
    if (size > limit) throw new TooLong();
    parts.push(chunk.slice());
    if (final) ended = true;
  });
  try {
    pushPieces(inflater, data, () => size, () => ended);
  } catch {
    return undefined;
  }
  // `ended` is set by the final push only, which fflate makes only for a stream that reached its final block.
  if (!ended) return undefined;
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * What `inflateReadable` gives: the whole stream; what came out before the data
 * failed or ran out (`cut`, possibly nothing); or `too-large`, once the output
 * would pass the limit.
 */
export type Readable = { kind: 'whole'; data: Uint8Array } | { kind: 'cut'; data: Uint8Array } | { kind: 'too-large' };

/**
 * Inflates raw deflate data as `inflateLimited` does, pushing it in small
 * pieces (`pushPieces`, `quietInput`), but keeps what came out before an error
 * or before the data ran out, for a step that recovers what it can from a
 * damaged stream (Repair PDF). Every byte made is passed to `spend` first;
 * `spend` throwing stops the inflate with its own error. Past `limit`, it gives
 * `too-large` and keeps nothing.
 */
export function inflateReadable(data: Uint8Array, Inflate: InflateClass, limit: number, spend: (bytes: number) => void): Readable {
  const parts: Uint8Array[] = [];
  let size = 0;
  let ended = false;
  let spent: unknown;
  const inflater = new Inflate((chunk, final) => {
    if (size + chunk.length > limit) throw new TooLong();
    try {
      spend(chunk.length);
    } catch (error) {
      spent = error;
      throw error;
    }
    size += chunk.length;
    parts.push(chunk.slice());
    if (final) ended = true;
  });
  let tooLong = false;
  try {
    pushPieces(inflater, data, () => size, () => ended);
  } catch (error) {
    if (spent !== undefined) throw spent;
    if (error instanceof TooLong) tooLong = true;
  }
  if (tooLong) return { kind: 'too-large' };
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  // `ended` is set by the final push only, which fflate makes only for a stream that reached its final block.
  return ended ? { kind: 'whole', data: out } : { kind: 'cut', data: out };
}

/** The Adler-32 checksum zlib puts after its data. */
function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let at = 0; at < data.length; ) {
    const end = Math.min(data.length, at + 5552);
    for (; at < end; at++) {
      a += data[at]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Data deflated at level 9 by fflate, framed as zlib data, which /FlateDecode reads. */
export function zlibDeflate(data: Uint8Array, Deflate: DeflateClass): Uint8Array {
  const parts: Uint8Array[] = [];
  const deflater = new Deflate({ level: 9 }, (chunk) => parts.push(chunk));
  const piece = 1024 * 1024;
  if (data.length === 0) deflater.push(data, true);
  for (let at = 0; at < data.length; at += piece) deflater.push(data.subarray(at, at + piece), at + piece >= data.length);
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(2 + size + 4);
  // CMF 0x78 (deflate, 32 KB window) and FLG 0xDA (best compression), which check as a multiple of 31.
  out[0] = 0x78;
  out[1] = 0xda;
  let at = 2;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  new DataView(out.buffer).setUint32(at, adler32(data));
  return out;
}

/** Thrown when what a band deflate makes passes its limit. */
export class DeflateLimit extends Error {
  constructor() {
    super('The deflated data would pass its limit.');
    this.name = 'OutputLimit';
  }
}

/**
 * Deflates rows pushed band by band into one zlib stream, as /FlateDecode reads, byte for byte what `zlibDeflate`
 * gives for the same bytes in one piece. Nothing holds a whole page of rows: each band is deflated and let go. What
 * it makes is counted against `limit` as it comes, and passing it throws (named as the shared output limit).
 */
export function deflateBands(Deflate: DeflateClass, limit: number): { push(band: Uint8Array): void; finish(): Uint8Array; made(): number } {
  const parts: Uint8Array[] = [];
  let size = 0;
  let a = 1;
  let b = 0;
  // zlibDeflate pushes 1 MiB pieces and marks the last; bands are gathered into the same pieces in one fixed buffer,
  // the full piece held back until more comes, so the last one can be marked.
  const piece = 1024 * 1024;
  let buffer = new Uint8Array(piece);
  let filled = 0;
  const deflater = new Deflate({ level: 9 }, (chunk) => {
    size += chunk.length;
    if (size + 6 > limit) throw new DeflateLimit();
    parts.push(chunk);
  });
  return {
    push(band) {
      for (let at = 0; at < band.length; ) {
        const end = Math.min(band.length, at + 5552);
        for (; at < end; at++) {
          a += band[at]!;
          b += a;
        }
        a %= 65521;
        b %= 65521;
      }
      for (let at = 0; at < band.length; ) {
        if (filled === piece) {
          deflater.push(buffer, false);
          buffer = new Uint8Array(piece);
          filled = 0;
        }
        const take = Math.min(band.length - at, piece - filled);
        buffer.set(band.subarray(at, at + take), filled);
        filled += take;
        at += take;
      }
    },
    finish() {
      deflater.push(buffer.subarray(0, filled), true);
      filled = 0;
      const out = new Uint8Array(2 + size + 4);
      out[0] = 0x78;
      out[1] = 0xda;
      let at = 2;
      for (const part of parts) {
        out.set(part, at);
        at += part.length;
      }
      new DataView(out.buffer).setUint32(at, ((b << 16) | a) >>> 0);
      parts.length = 0;
      return out;
    },
    made: () => size,
  };
}

/** Whether data starts with a zlib header for deflate with no preset dictionary. */
export const isZlib = (data: Uint8Array) => data.length >= 2 && (data[0]! & 0x0f) === 8 && (data[0]! >> 4) <= 7 && ((data[0]! << 8) | data[1]!) % 31 === 0 && (data[1]! & 0x20) === 0;

/** The most bytes `inflatePrefix` gives. */
const maxPrefix = 65_536;
const impossiblePrefix = 'The start of zlib data was asked for an impossible length.';

/** Stops the inflater once enough bytes are made; not a failure. */
class Enough extends Error {}

/**
 * The first `bytes` bytes of zlib data, inflated; stops as a success once they
 * are made, however large the data. Undefined without a zlib header (`isZlib`),
 * or when the data ends, or fails, before `bytes` bytes. It ignores predictors
 * and every other filter key: its caller must refuse a stream with
 * /DecodeParms, /DP, /F or any filter but a lone /FlateDecode.
 */
export function inflatePrefix(data: Uint8Array, Inflate: InflateClass, bytes: number): Uint8Array | undefined {
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > maxPrefix) throw new Error(impossiblePrefix);
  if (!isZlib(data)) return undefined;
  const out = new Uint8Array(bytes);
  let size = 0;
  const inflater = new Inflate((chunk) => {
    const take = Math.min(chunk.length, bytes - size);
    out.set(chunk.subarray(0, take), size);
    size += take;
    if (size >= bytes) throw new Enough();
  });
  try {
    pushPieces(inflater, data.subarray(2), () => size);
  } catch (error) {
    if (!(error instanceof Enough)) return undefined;
  }
  return size >= bytes ? out : undefined;
}
