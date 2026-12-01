// A PNG writer with no library of its own, for Extract images (add-extract-images, design decision 7): the signature,
// IHDR, PLTE for a palette, IDAT and IEND, and nothing else (no text, time, profile or other chunk). The zlib framing
// is written here, on fflate's streaming Deflate (given as an argument) and the rolling Adler32 from zlib.ts.
//
// Three ways in, each holding memory the size of a row, never of a picture:
// - `storedPng`: a PDF picture already stored as PNG-style rows behind a zlib header goes into one IDAT as it is,
//   once every check passes while it is inflated with a cap; otherwise it is inflated again straight into rows.
// - `rowsPng`: a picture's zlib data inflated with an exact cap into one row buffer, each row written with filter
//   byte 0 (or kept with its own PNG filter), inverted when its /Decode inverts it.
// - `faxPng`: a black-and-white fax picture decoded row by row into one buffer (ccitt.ts), the rows after its data
//   ends made once.
// A pure module: no page, no network.

import { CcittDamaged, ccittScratch, decodeCcitt, type CcittMode } from './ccitt';
import { Adler32, isZlib, pushPieces, type DeflateClass, type InflateClass } from './zlib';

/** What a PNG holds: its size, bit depth, colour type and, for a palette, the 2^depth RGB colours. */
export type PngShape = {
  width: number;
  height: number;
  depth: 1 | 2 | 4 | 8 | 16;
  colour: 'grey' | 'rgb' | 'palette';
  /** For a palette: exactly 3 × 2^depth bytes (`paletteBytes` pads a lookup to it). */
  palette?: Uint8Array;
};

const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const colourType = { grey: 0, rgb: 2, palette: 3 } as const;
/** Samples a pixel has, by colour. */
const samples = { grey: 1, rgb: 3, palette: 1 } as const;

/** Rows are gathered into pieces of at least this many bytes before each push to fflate. */
export const gatherBytes = 64 * 1024;
/** The first bytes of every PNG's data, written as a stored block and given to fflate as its dictionary (`push`). */
export const windowBytes = 32 * 1024;

const sentences = {
  shape: 'A PNG was asked for with a size or depth it cannot hold.',
  rows: 'A PNG was given more rows than its height.',
  room: 'A PNG would be larger than the room it was given.',
};

/**
 * Thrown as soon as a PNG would pass the room it was given (the bytes a job may still give), so a picture over the
 * output stop ends the job while it is being packed, not once whole (add-extract-images stage 2, security).
 */
export class PngTooLarge extends Error {
  constructor() {
    super(sentences.room);
    this.name = 'PngTooLarge';
  }
}

/** The bytes of one row of samples, without its filter byte. */
export function rowBytesOf(shape: Pick<PngShape, 'width' | 'depth' | 'colour'>): number {
  return Math.ceil((shape.width * samples[shape.colour] * shape.depth) / 8);
}

/** The bytes each pixel takes for PNG's filters: at least one. */
const bytesPerPixel = (shape: Pick<PngShape, 'depth' | 'colour'>) => Math.max(1, (samples[shape.colour] * shape.depth) >> 3);

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of `data`, carried on from `crc` (start with 0xFFFFFFFF, end by XOR with it). */
function crcOver(crc: number, data: Uint8Array): number {
  let c = crc;
  for (let at = 0; at < data.length; at++) c = crcTable[(c ^ data[at]!) & 0xff]! ^ (c >>> 8);
  return c;
}

/** One chunk: length, type, data, CRC over type and data. */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) out[4 + index] = type.charCodeAt(index);
  out.set(data, 8);
  view.setUint32(8 + data.length, (crcOver(0xffffffff, out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

function checkShape(shape: PngShape): void {
  const allowed = { grey: [1, 2, 4, 8, 16], rgb: [8, 16], palette: [1, 2, 4, 8] }[shape.colour];
  const whole = (value: number) => Number.isInteger(value) && value >= 1 && value <= 0x7fffffff;
  if (!whole(shape.width) || !whole(shape.height) || !allowed.includes(shape.depth)) throw new Error(sentences.shape);
  if (shape.colour === 'palette' && shape.palette?.length !== 3 * 2 ** shape.depth) throw new Error(sentences.shape);
}

/** The signature, IHDR and, for a palette, PLTE. */
function head(shape: PngShape): Uint8Array[] {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, shape.width);
  view.setUint32(4, shape.height);
  header[8] = shape.depth;
  header[9] = colourType[shape.colour];
  // Compression 0, filter 0, no interlace.
  const parts = [Uint8Array.from(signature), chunk('IHDR', header)];
  if (shape.colour === 'palette') parts.push(chunk('PLTE', shape.palette!));
  return parts;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * A palette padded to 2^depth colours by repeating the last (`hival`) colour, so no sample can index past it;
 * a grey base is expanded to equal triplets. `lookup` holds at least (hival + 1) × base colours bytes (a longer one
 * is cut); undefined when it is shorter.
 */
export function paletteBytes(lookup: Uint8Array, hival: number, base: 1 | 3, depth: 1 | 2 | 4 | 8): Uint8Array | undefined {
  if (!Number.isInteger(hival) || hival < 0 || hival > 255 || lookup.length < (hival + 1) * base) return undefined;
  const entries = 2 ** depth;
  const out = new Uint8Array(3 * entries);
  for (let index = 0; index < entries; index++) {
    const from = Math.min(index, hival) * base;
    for (let part = 0; part < 3; part++) out[3 * index + part] = lookup[from + (base === 3 ? part : 0)]!;
  }
  return out;
}

/**
 * Writes rows into a PNG as they come: each row with its filter byte gathered into pieces of at least `gatherBytes`
 * (a longer row alone) and pushed to fflate's Deflate at level 1; each part fflate gives becomes an IDAT. Only the
 * rows still being gathered and the packed parts are held. Level 1, not 9: fflate's level 9 packs rows of two
 * values in random order at about 0.2 MB/s (level 6 at 3.5 MB/s), so a hostile picture within the work budget
 * would take hours; level 1 is never slower than about 19 MB/s (add-extract-images task 3.3).
 */
export class PngWriter {
  private readonly parts: Uint8Array[];
  /** The bytes of the parts so far. */
  private size: number;
  /** Made at the first push, once the first `windowBytes` are stored (see `push`). */
  private deflater: InstanceType<DeflateClass> | undefined;
  private readonly adler = new Adler32();
  private readonly gather: Uint8Array;
  private gathered = 0;
  private rows = 0;
  private first = true;
  readonly rowBytes: number;

  constructor(
    private readonly shape: PngShape,
    private readonly Deflate: DeflateClass,
    /** The most bytes the whole PNG may take; past it, `PngTooLarge` as soon as the parts pass it. */
    private readonly room = Infinity,
  ) {
    checkShape(shape);
    this.rowBytes = rowBytesOf(shape);
    this.parts = head(shape);
    this.size = 0;
    this.grew(this.parts.reduce((sum, part) => sum + part.length, 0));
    // Room for a gathered piece and one more row, so every push but the last holds at least `gatherBytes`.
    this.gather = new Uint8Array(gatherBytes + this.rowBytes + 1);
  }

  /** Counts bytes added to the parts, and stops once they pass the room. */
  private grew(bytes: number): void {
    this.size += bytes;
    if (this.size > this.room) throw new PngTooLarge();
  }

  private idat(data: Uint8Array): void {
    if (data.length === 0) return;
    // Counted before the chunk is made, so the parts never hold more than the room and one part.
    this.grew(12 + data.length + (this.first ? 2 : 0));
    if (this.first) {
      // The zlib header: deflate with a 32 KB window, fastest compression; checks as a multiple of 31.
      this.first = false;
      const framed = new Uint8Array(2 + data.length);
      framed[0] = 0x78;
      framed[1] = 0x01;
      framed.set(data, 2);
      this.parts.push(chunk('IDAT', framed));
    } else this.parts.push(chunk('IDAT', data));
  }

  /**
   * fflate 0.8.3's streaming Deflate starts with 32 KiB of zeros before the data and lets a match reach back into
   * them, so data with zero bytes near its start can be written with distances past its beginning, which readers
   * refuse ("invalid distance too far back"; about 1 in 30 PNGs of rows of two values at level 1, found at stage 2).
   * So the first `windowBytes` are written as one stored block of our own, and fflate packs the rest with them as its
   * dictionary: any match it makes into them reaches real data. The stored block ends on a byte, where fflate's
   * output begins.
   */
  private push(final: boolean): void {
    const piece = this.gather.subarray(0, this.gathered);
    this.adler.update(piece);
    this.gathered = 0;
    if (this.deflater) {
      this.deflater.push(piece, final);
      return;
    }
    // Every push but the last holds at least `gatherBytes`, more than `windowBytes`, so only a last push is shorter.
    const stored = piece.subarray(0, Math.min(windowBytes, piece.length));
    const rest = piece.subarray(stored.length);
    const last = final && rest.length === 0;
    const block = new Uint8Array(5 + stored.length);
    block[0] = last ? 1 : 0;
    block[1] = stored.length & 0xff;
    block[2] = stored.length >> 8;
    block[3] = ~stored.length & 0xff;
    block[4] = (~stored.length >> 8) & 0xff;
    block.set(stored, 5);
    this.idat(block);
    if (last) return;
    this.deflater = new this.Deflate({ level: 1, dictionary: stored.slice() }, (data) => this.idat(data));
    this.deflater.push(rest, final);
  }

  /** One row of `rowBytes` samples, with PNG filter `filter` (0 unless the row is already filtered). */
  row(samples: Uint8Array, filter = 0): void {
    if (this.rows >= this.shape.height) throw new Error(sentences.rows);
    this.rows++;
    this.gather[this.gathered++] = filter;
    this.gather.set(samples.subarray(0, this.rowBytes), this.gathered);
    this.gathered += this.rowBytes;
    if (this.gathered >= gatherBytes) this.push(false);
  }

  /** The rows given so far. */
  get given(): number {
    return this.rows;
  }

  /** The whole PNG, once every row has been given. */
  finish(): Uint8Array {
    if (this.rows !== this.shape.height) throw new Error(sentences.rows);
    this.push(true);
    if (this.first) this.idat(new Uint8Array(0));
    const sum = new Uint8Array(4);
    new DataView(sum.buffer).setUint32(0, this.adler.value());
    this.grew(12 + 4 + 12);
    this.parts.push(chunk('IDAT', sum), chunk('IEND', new Uint8Array(0)));
    const out = join(this.parts);
    this.parts.length = 0;
    return out;
  }
}

/** Undoes one row's PNG filter in place (`row` without its filter byte), against the previous row (zeros for the first). */
export function unfilterRow(filter: number, row: Uint8Array, previous: Uint8Array, bpp: number): boolean {
  const length = row.length;
  switch (filter) {
    case 0:
      return true;
    case 1:
      for (let at = bpp; at < length; at++) row[at] = (row[at]! + row[at - bpp]!) & 0xff;
      return true;
    case 2:
      for (let at = 0; at < length; at++) row[at] = (row[at]! + previous[at]!) & 0xff;
      return true;
    case 3:
      for (let at = 0; at < length; at++) row[at] = (row[at]! + (((at >= bpp ? row[at - bpp]! : 0) + previous[at]!) >> 1)) & 0xff;
      return true;
    case 4:
      for (let at = 0; at < length; at++) {
        const a = at >= bpp ? row[at - bpp]! : 0;
        const b = previous[at]!;
        const c = at >= bpp ? previous[at - bpp]! : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        row[at] = (row[at]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      }
      return true;
    default:
      return false;
  }
}

/** How the rows of a picture come: plain samples, or PNG-style rows each with its own filter byte. */
export type RowsShape = PngShape & { predicted: boolean; invert: boolean };

class TooLong extends Error {}
class Refused extends Error {}

/**
 * A picture's zlib data inflated with a cap of exactly its rows into one row buffer, and written to a PNG: plain
 * rows get filter byte 0; PNG-style rows keep their own filter (checked from 0 to 4) or, to be inverted, are
 * unfiltered against the previous row first. Undefined when the data is damaged, holds more than its rows, or
 * fewer (left out).
 */
export function rowsPng(raw: Uint8Array, shape: RowsShape, fflate: { Inflate: InflateClass; Deflate: DeflateClass }, room = Infinity): Uint8Array | undefined {
  if (!isZlib(raw)) return undefined;
  const writer = new PngWriter(shape, fflate.Deflate, room);
  const rowBytes = writer.rowBytes;
  const lineBytes = rowBytes + (shape.predicted ? 1 : 0);
  const expected = lineBytes * shape.height;
  const line = new Uint8Array(lineBytes);
  const previous = shape.predicted && shape.invert ? new Uint8Array(rowBytes) : undefined;
  const bpp = bytesPerPixel(shape);
  let filled = 0;
  let total = 0;
  const finishLine = () => {
    if (!shape.predicted) {
      if (shape.invert) for (let at = 0; at < rowBytes; at++) line[at] = line[at]! ^ 0xff;
      writer.row(line);
      return;
    }
    const filter = line[0]!;
    const samplesOf = line.subarray(1);
    if (filter > 4) throw new Refused();
    if (!previous) {
      writer.row(samplesOf, filter);
      return;
    }
    unfilterRow(filter, samplesOf, previous, bpp);
    previous.set(samplesOf);
    for (let at = 0; at < rowBytes; at++) samplesOf[at] = samplesOf[at]! ^ 0xff;
    writer.row(samplesOf);
  };
  const inflater = new fflate.Inflate((data) => {
    if (total + data.length > expected) throw new TooLong();
    total += data.length;
    for (let at = 0; at < data.length; ) {
      const take = Math.min(lineBytes - filled, data.length - at);
      line.set(data.subarray(at, at + take), filled);
      filled += take;
      at += take;
      if (filled === lineBytes) {
        finishLine();
        filled = 0;
      }
    }
  });
  try {
    pushPieces(inflater, raw.subarray(2), () => total, () => total === expected);
  } catch (error) {
    if (error instanceof PngTooLarge) throw error;
    // A damaged end after every row has come out still gives the picture, as readers draw it.
    if (error instanceof TooLong || error instanceof Refused || total !== expected) return undefined;
  }
  if (total !== expected) return undefined;
  return writer.finish();
}

/**
 * fflate 0.8.3's inflater state, read to know where the deflate data ends: `s.f` is set at the final block and
 * `s.l` cleared at its end; `p` holds the input not yet used, from the byte holding bit `s.p`. Pinned by a test.
 */
type InflaterState = { s?: { f?: unknown; l?: unknown; p?: unknown }; p?: unknown };

/** Whether the deflate data has ended, and how many whole input bytes are left after where it ended. */
function streamEnd(inflater: unknown): { ended: boolean; left: number } | undefined {
  const state = inflater as InflaterState;
  if (!state.s || !(state.p instanceof Uint8Array) || typeof state.s.p !== 'number') return undefined;
  const ended = Boolean(state.s.f) && !state.s.l;
  // After a push, `p` starts at the byte holding bit `s.p` (0 to 7): that byte is used if `s.p` is past 0.
  const left = state.p.length - (state.s.p > 0 ? 1 : 0);
  return { ended, left };
}

/**
 * A picture stored as PNG-style rows behind a zlib header (`/FlateDecode` with a PNG predictor matching it), with
 * no inversion: its stored data becomes the PNG's IDAT as it is, once, while inflating `raw[2 .. len − 4]` with a cap of
 * exactly its rows and holding nothing but a filter-byte position and a rolling Adler-32: the zlib header is good;
 * every row's filter byte is 0 to 4; the total is exactly its rows; the last deflate byte, `raw[len − 5]`, pushed alone,
 * is the one where the deflate data ends (it has not ended before it, and ends on it with nothing after it); and the
 * Adler-32 equals the stored last four bytes. On any other mismatch, or a stop while checking, the data is inflated
 * again, straight into rows (`rowsPng`, no piece of the first pass kept), which leaves out damaged data. Data that
 * holds more than its rows gives undefined (left out).
 */
export function storedPng(raw: Uint8Array, shape: PngShape, fflate: { Inflate: InflateClass; Deflate: DeflateClass }, room = Infinity): Uint8Array | undefined {
  checkShape(shape);
  const lineBytes = rowBytesOf(shape) + 1;
  const expected = lineBytes * shape.height;
  const fallBack = () => rowsPng(raw, { ...shape, predicted: true, invert: false }, fflate, room);
  if (!isZlib(raw) || raw.length < 2 + 1 + 4) return fallBack();
  const adler = new Adler32();
  let total = 0;
  let badFilter = false;
  const inflater = new fflate.Inflate((data) => {
    if (total + data.length > expected) throw new TooLong();
    // Every row's first byte is its filter, at positions 0, lineBytes, 2 × lineBytes and so on.
    let at = (lineBytes - (total % lineBytes)) % lineBytes;
    for (; at < data.length; at += lineBytes) if (data[at]! > 4) badFilter = true;
    adler.update(data);
    total += data.length;
  });
  const last = raw.length - 5;
  let endedEarly = false;
  try {
    for (let at = 2; at < last; at += 1024) {
      inflater.push(raw.subarray(at, Math.min(at + 1024, last)), false);
      const end = streamEnd(inflater);
      if (!end || end.ended) {
        endedEarly = true;
        break;
      }
    }
    if (!endedEarly) inflater.push(raw.subarray(last, last + 1), true);
  } catch (error) {
    // More than its rows leaves it out; any other stop (damage, or deflate data that goes on past where the stored
    // check cut it) is judged again by the rows path, which leaves out damaged data.
    if (error instanceof TooLong) return undefined;
    return fallBack();
  }
  const end = endedEarly ? undefined : streamEnd(inflater);
  const stored = new DataView(raw.buffer, raw.byteOffset + raw.length - 4, 4).getUint32(0);
  if (badFilter || endedEarly || !end || !end.ended || end.left !== 0 || total !== expected || adler.value() !== stored) return fallBack();
  // The stored data's length is known: past the room, stop before the PNG is made.
  if (head(shape).reduce((sum, part) => sum + part.length, 0) + 12 + raw.length + 12 > room) throw new PngTooLarge();
  return withOneIdat(shape, raw);
}

/** A PNG of the head, one IDAT holding `idat` and IEND, written into one buffer, so the stored data is copied once. */
function withOneIdat(shape: PngShape, idat: Uint8Array): Uint8Array {
  const start = head(shape);
  const end = chunk('IEND', new Uint8Array(0));
  const before = start.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(before + 12 + idat.length + end.length);
  let at = 0;
  for (const part of start) {
    out.set(part, at);
    at += part.length;
  }
  const view = new DataView(out.buffer);
  view.setUint32(at, idat.length);
  for (let index = 0; index < 4; index++) out[at + 4 + index] = 'IDAT'.charCodeAt(index);
  out.set(idat, at + 8);
  view.setUint32(at + 8 + idat.length, (crcOver(crcOver(0xffffffff, out.subarray(at + 4, at + 8)), idat) ^ 0xffffffff) >>> 0);
  out.set(end, at + 12 + idat.length);
  return out;
}

/** How a fax picture is coded and turned into PNG samples. */
export type FaxShape = { width: number; height: number; mode: CcittMode; blackIs1: boolean; invert: boolean; endOfBlock: boolean };

/**
 * A black-and-white fax picture as a one-bit grey PNG, black where the page paints: decoded row by row into one
 * buffer with one scratch (`ccitt.ts`), each row turned into the PDF's own samples (the decoder gives 1 for black;
 * with /BlackIs1 false a PDF sample 0 is black, as PNG's is) and inverted again for an inverted /Decode. Once the
 * data ends, the rest of the rows are one row made once. Undefined when the data is damaged (left out).
 */
export function faxPng(raw: Uint8Array, shape: FaxShape, Deflate: DeflateClass, room = Infinity): Uint8Array | undefined {
  const png: PngShape = { width: shape.width, height: shape.height, depth: 1, colour: 'grey' };
  const writer = new PngWriter(png, Deflate, room);
  const rowBytes = writer.rowBytes;
  const flip = (shape.blackIs1 ? 0 : 0xff) ^ (shape.invert ? 0xff : 0);
  const row = new Uint8Array(rowBytes);
  let endedAt = -1;
  try {
    decodeCcitt(
      raw,
      shape.width,
      shape.height,
      shape.mode,
      (given) => {
        if (flip) for (let at = 0; at < rowBytes; at++) given[at] = given[at]! ^ flip;
        writer.row(given);
      },
      ccittScratch(shape.width),
      { row, ended: (rows) => (endedAt = rows), ...(shape.endOfBlock ? { endOfBlock: true as const } : {}) },
    );
  } catch (error) {
    if (error instanceof CcittDamaged) return undefined;
    throw error;
  }
  if (endedAt >= 0) {
    const white = new Uint8Array(rowBytes).fill(flip);
    for (let y = endedAt; y < shape.height; y++) writer.row(white);
  }
  return writer.finish();
}
