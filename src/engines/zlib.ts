// The zlib steps shared by engines: fflate's streaming inflater and deflater
// as types, a zlib header check (`isZlib`), the one streaming zlib writer every
// engine deflates through (`ZlibWriter`, fix-zlib-writer) and data deflated
// whole on it (`zlibDeflate`), raw deflate inflated with a cap (`inflateLimited`),
// the first bytes of zlib data (`inflatePrefix`), and a rolling Adler-32 (`Adler32`).
// A pure module with no library: fflate's classes come in as arguments, so no
// engine imports fflate as a value. It packs at level 1 (`quickLevel`), or at
// level 6 (`grantedLevel`) under a deflate grant from the job's packing
// allowance (pack.ts, bound-fflate-packing), imported as a type only, so this
// file gains no run-time import.

import type { PackGrant } from './pack';

/** fflate's streaming inflater, the one part of fflate used here. */
export type InflateClass = new (ondata: (chunk: Uint8Array, final: boolean) => void) => { push(chunk: Uint8Array, final?: boolean): void };
/** The levels our deflate may pack at: never 9 (bound-fflate-packing, design decision 5). */
export type DeflateLevel = 1 | 6;
/** The level every deflate packs at without a grant: never past about 51 ms per MiB on any data measured. */
export const quickLevel = 1;
/** The level a deflate packs at under a deflate grant with a use left: up to about 0.28 s per MiB. */
export const grantedLevel = 6;

/** fflate's streaming deflater. */
export type DeflateClass = new (options: { level: DeflateLevel; dictionary?: Uint8Array }, ondata: (chunk: Uint8Array, final: boolean) => void) => { push(chunk: Uint8Array, final?: boolean): void };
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

/**
 * The Adler-32 checksum zlib puts after its data, counted piece by piece as data comes (`ZlibWriter`): `update` with
 * each piece, in order, then `value`. The same sum for any split of the data, reduced at most every 5,552 bytes as
 * zlib does, so the sums never pass 2^53.
 */
export class Adler32 {
  private a = 1;
  private b = 0;
  update(data: Uint8Array): void {
    let { a, b } = this;
    for (let at = 0; at < data.length; ) {
      const end = Math.min(data.length, at + 5552);
      for (; at < end; at++) {
        a += data[at]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
    this.a = a;
    this.b = b;
  }
  value(): number {
    return ((this.b << 16) | this.a) >>> 0;
  }
}

/**
 * The window zlib data reaches back over. fflate 0.8.3's streaming `Deflate`, given no dictionary, starts with this
 * many zero bytes before the data and lets a match made in the data's first `windowBytes` reach back into them, which
 * strict readers refuse ("invalid distance too far back"); PDF.js reads such data, so drawing never showed it. Such a
 * match is accepted only when its first byte equals the byte it points at (fflate's `dflt` compares from the match's
 * first byte, `nl` counted from 0, and takes a match only when `nl > l` with `l >= 2`), so it starts on a zero byte in
 * the first `windowBytes` of the data: data with no zero byte there cannot be written refused (fix-zlib-writer,
 * design decision 2; `tests/unit/zlib.test.ts` pins fflate's version on it).
 */
export const windowBytes = 32 * 1024;
/** While the check is open, fflate is given at most this much input in all, so a fault wastes at most this much work. */
const tryBytes = 64 * 1024;
/** fflate's output is given to the checker this much at a time, so it never inflates far past the window. */
const checkSlice = 8 * 1024;
/** The zlib header's second byte by level: deflate with a 32 KB window; each pair checks as a multiple of 31. */
const levelFlags: Record<DeflateLevel, number> = { 1: 0x01, 6: 0x9c };
const sentences = {
  wrongLength: 'A zlib stream was not the length it was given.',
  ended: 'A zlib stream was given more data after its end.',
};

/** The checker's output differed from the data (thrown inside fflate's `Inflate` and caught by the writer). */
class Differs extends Error {}

/**
 * The one streaming zlib writer every engine deflates through (fix-zlib-writer, design decision 3). It runs fflate's
 * streaming `Deflate` as before and hands each piece to `ondata`, the first with the zlib header, the last the Adler-32.
 *
 * When the data's first `windowBytes` hold a zero byte, fflate could write them refused, so until that is ruled out
 * fflate is given at most `tryBytes` of input in all (the rest of a push waits), nothing is handed on, and fflate's own
 * `Inflate` checks the output against the first `windowBytes`, up to their last zero byte. Confirmed, the held pieces
 * go out and the rest goes to the same `Deflate` unchecked. Refused or different, that first attempt is dropped and the
 * stream is written again from the data in hand: the first `windowBytes` as one stored block, then a new `Deflate`
 * with them as its dictionary, so every match reaches data the reader has seen. With no zero byte in the window,
 * nothing is checked and the output is exactly fflate's. A push is used in place while `push` runs and copied only if
 * the check is still open when it returns.
 *
 * Its level: `grantedLevel` when `grant` is a deflate grant with a use left (one use taken here, once, and every push
 * then takes its bytes from the grant, which throws a fixed sentence past them); `quickLevel` otherwise, a single-use
 * grant included (bound-fflate-packing, design decision 1).
 *
 * `options.size`, when the caller knows the stream's whole length: at most `windowBytes` gives one stored block with no
 * compressor; data past it, or a final push short of it, throws a fixed sentence.
 */
export class ZlibWriter {
  private state: 'trying' | 'direct' | 'stored' = 'trying';
  private deflater: InstanceType<DeflateClass> | undefined;
  private checker: InstanceType<InflateClass> | undefined;
  private stored: StoredWindow | undefined;
  /** The first `windowBytes` of input: what the checker's output is compared with. */
  private readonly window = new Uint8Array(windowBytes);
  private windowHeld = 0;
  /** Copies of earlier pushes, kept only while the check is open. */
  private copies: Uint8Array[] = [];
  /** fflate's pieces, held until the check closes. */
  private held: Uint8Array[] = [];
  private heldFinal = false;
  private feedIndex = 0;
  private feedAt = 0;
  /** Bytes the checker has given back; the check needs `needed` of them (one past the window's last zero byte). */
  private checked = 0;
  private needed = 0;
  private refused = false;
  /** Input given to the first `Deflate` while the check is open. */
  private given = 0;
  private total = 0;
  private headed = false;
  private ended = false;
  private wroteAgain = false;
  private readonly adler = new Adler32();
  private readonly size: number | undefined;
  private readonly level: DeflateLevel;
  /** The grant each push takes its bytes from, when packing at level 6. */
  private readonly chargedGrant: PackGrant | undefined;

  constructor(
    private readonly fflate: Fflate,
    grant: PackGrant | undefined,
    private readonly ondata: (piece: Uint8Array) => void,
    options: { size?: number } = {},
  ) {
    const granted = grant !== undefined && grant.use();
    this.level = granted ? grantedLevel : quickLevel;
    this.chargedGrant = granted ? grant : undefined;
    this.size = options.size;
    const level = this.level;
    if (options.size !== undefined && options.size <= windowBytes) {
      this.state = 'stored';
      this.stored = new StoredWindow(fflate.Deflate, level, (piece) => this.emit(piece));
      return;
    }
    this.deflater = new fflate.Deflate({ level }, (chunk, final) => this.made(chunk, final));
  }

  /** The level this writer packs at (tests read it). */
  get packedAt(): DeflateLevel {
    return this.level;
  }

  /** Whether this stream was written again with its window stored (tests read it). */
  get fellBack(): boolean {
    return this.wroteAgain;
  }

  push(data: Uint8Array, final = false): void {
    if (this.ended) throw new Error(sentences.ended);
    if (this.size !== undefined && (this.total + data.length > this.size || (final && this.total + data.length !== this.size))) throw new Error(sentences.wrongLength);
    this.chargedGrant?.take(data.length);
    this.adler.update(data);
    this.total += data.length;
    if (this.state === 'stored') this.stored!.push(data, final);
    else if (this.state === 'direct') this.deflater!.push(data, final);
    else this.tryPush(data, final);
    if (final) this.end();
  }

  finish(): void {
    this.push(new Uint8Array(0), true);
  }

  private tryPush(data: Uint8Array, final: boolean): void {
    const take = Math.min(windowBytes - this.windowHeld, data.length);
    if (take > 0) {
      const part = data.subarray(0, take);
      this.window.set(part, this.windowHeld);
      const zero = part.lastIndexOf(0);
      if (zero >= 0) this.needed = this.windowHeld + zero + 1;
      this.windowHeld += take;
    }
    const windowDone = this.windowHeld >= windowBytes || final;
    if (this.needed === 0 && windowDone) {
      // No zero byte in the window: nothing can be refused (decision 2), so fflate takes the push whole, unchecked.
      this.direct();
      this.deflater!.push(data, final);
      return;
    }
    const head = data.subarray(0, Math.max(0, tryBytes - this.given));
    const rest = data.subarray(head.length);
    this.given += head.length;
    this.deflater!.push(head, final && rest.length === 0);
    this.feed();
    if (!this.refused && windowDone && this.checked >= this.needed) {
      this.direct();
      if (rest.length) this.deflater!.push(rest, final);
    } else if (this.refused || final || rest.length) this.writeAgain([...this.copies, data], final);
    else this.copies.push(data.slice());
  }

  /** The check is closed: the held pieces go out in order, and later ones straight to `ondata`. */
  private direct(): void {
    this.state = 'direct';
    this.checker = undefined;
    this.copies = [];
    for (const piece of this.held) this.emit(piece);
    this.held = [];
  }

  private made(chunk: Uint8Array, final: boolean): void {
    if (this.state !== 'trying') {
      this.emit(chunk);
      return;
    }
    this.held.push(chunk);
    if (final) this.heldFinal = true;
  }

  /** Gives held pieces to the checker, `checkSlice` bytes at a time, until it has confirmed `needed` bytes. */
  private feed(): void {
    if (this.refused || this.checked >= this.needed) return;
    this.checker ??= new this.fflate.Inflate((chunk) => this.compare(chunk));
    try {
      while (this.checked < this.needed && this.feedIndex < this.held.length) {
        const piece = this.held[this.feedIndex]!;
        const end = Math.min(piece.length, this.feedAt + checkSlice);
        const last = this.heldFinal && this.feedIndex === this.held.length - 1 && end === piece.length;
        this.checker.push(piece.subarray(this.feedAt, end), last);
        this.feedAt = end;
        if (this.feedAt === piece.length) {
          this.feedIndex++;
          this.feedAt = 0;
        }
      }
    } catch {
      // fflate's own refusal ("invalid distance") or a difference: either way the stream is written again.
      this.refused = true;
    }
  }

  /** Compares what the checker gives with the window; bytes past the window are only counted. */
  private compare(chunk: Uint8Array): void {
    const within = Math.max(0, Math.min(chunk.length, windowBytes - this.checked));
    for (let index = 0; index < within; index++) if (chunk[index] !== this.window[this.checked + index]) throw new Differs();
    this.checked += chunk.length;
  }

  /** Drops the first attempt and writes the stream again from the data in hand, its window stored. */
  private writeAgain(input: Uint8Array[], final: boolean): void {
    this.wroteAgain = true;
    this.state = 'stored';
    this.deflater = undefined;
    this.checker = undefined;
    this.held = [];
    this.copies = [];
    this.stored = new StoredWindow(this.fflate.Deflate, this.level, (piece) => this.emit(piece));
    input.forEach((part, index) => this.stored!.push(part, final && index === input.length - 1));
  }

  /** Hands a piece on, the first with the zlib header before it. */
  private emit(piece: Uint8Array): void {
    if (!this.headed) {
      this.headed = true;
      const framed = new Uint8Array(2 + piece.length);
      framed[0] = 0x78;
      framed[1] = levelFlags[this.level];
      framed.set(piece, 2);
      this.ondata(framed);
    } else if (piece.length) this.ondata(piece);
  }

  private end(): void {
    this.ended = true;
    const sum = new Uint8Array(4);
    new DataView(sum.buffer).setUint32(0, this.adler.value());
    this.emit(sum);
  }
}

/**
 * Raw deflate data whose first `windowBytes` (or all of it, if shorter) are one stored block, the rest fflate's with
 * them as its dictionary. It gathers a full window before writing, so the dictionary never sits after zeros again.
 */
class StoredWindow {
  private deflater: InstanceType<DeflateClass> | undefined;
  private readonly window = new Uint8Array(windowBytes);
  private held = 0;

  constructor(
    private readonly Deflate: DeflateClass,
    private readonly level: DeflateLevel,
    private readonly ondata: (piece: Uint8Array) => void,
  ) {}

  push(data: Uint8Array, final: boolean): void {
    if (this.deflater) {
      this.deflater.push(data, final);
      return;
    }
    const take = Math.min(windowBytes - this.held, data.length);
    this.window.set(data.subarray(0, take), this.held);
    this.held += take;
    const rest = data.subarray(take);
    if (this.held < windowBytes && !final) return;
    const last = final && rest.length === 0;
    const block = new Uint8Array(5 + this.held);
    block[0] = last ? 1 : 0;
    block[1] = this.held & 0xff;
    block[2] = this.held >> 8;
    block[3] = ~this.held & 0xff;
    block[4] = (~this.held >> 8) & 0xff;
    block.set(this.window.subarray(0, this.held), 5);
    this.ondata(block);
    if (last) return;
    this.deflater = new this.Deflate({ level: this.level, dictionary: this.window }, (chunk) => this.ondata(chunk));
    this.deflater.push(rest, final);
  }
}

/**
 * Data deflated through `ZlibWriter` in 1 MiB pushes, as zlib data, which /FlateDecode reads: at level 6 under a
 * deflate grant with a use left, else at level 1.
 */
export function zlibDeflate(data: Uint8Array, fflate: Fflate, grant?: PackGrant): Uint8Array {
  const parts: Uint8Array[] = [];
  const writer = new ZlibWriter(fflate, grant, (piece) => parts.push(piece));
  const piece = 1024 * 1024;
  if (data.length === 0) writer.finish();
  for (let at = 0; at < data.length; at += piece) writer.push(data.subarray(at, at + piece), at + piece >= data.length);
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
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
 *
 * With `partial`, data that ends before `bytes` bytes gives what it made
 * (perhaps nothing) instead of undefined; data that fails still gives
 * undefined (Extract images' palette lookups, which judge each picture by its
 * own need).
 */
export function inflatePrefix(data: Uint8Array, Inflate: InflateClass, bytes: number, options: { partial?: boolean } = {}): Uint8Array | undefined {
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
  if (size >= bytes) return out;
  return options.partial ? out.subarray(0, size) : undefined;
}
