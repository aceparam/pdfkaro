// The PNG writer (src/engines/png.ts, add-extract-images design decision 7): every PNG is read chunk by chunk, every
// CRC checked, only IHDR, PLTE, IDAT and IEND allowed, and its samples compared with exactly the samples given.

import { readFileSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeCcitt } from '../../src/engines/ccitt';
import { faxPng, gatherBytes, paletteBytes, PngWriter, rowBytesOf, rowsPng, storedPng, unfilterRow, type PngShape } from '../../src/engines/png';
import { readTiff } from '../../src/engines/tiff';

const fflate = { Inflate, Deflate };

// A full collection before each reading, so what is measured is what is held, not garbage not yet collected.
setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc') as () => void;
/** The most array-buffer memory held at any of the samples `step` gives, above what was held when it was made. */
function holding() {
  collect();
  const before = process.memoryUsage().arrayBuffers;
  let most = 0;
  let calls = 0;
  return {
    sample(every = 1) {
      if (calls++ % every !== 0) return;
      collect();
      most = Math.max(most, process.memoryUsage().arrayBuffers - before);
    },
    get most() {
      return most;
    },
  };
}

export type ReadPng = { width: number; height: number; depth: number; colourType: number; palette?: Uint8Array; idat: Uint8Array; types: string[]; rows: Uint8Array[] };

/** Reads a PNG chunk by chunk, checking each CRC, the order and the types; gives its rows of samples, unfiltered. */
export function readPng(png: Uint8Array): ReadPng {
  const bytes = Buffer.from(png);
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const types: string[] = [];
  const idats: Buffer[] = [];
  let header: Buffer | undefined;
  let palette: Uint8Array | undefined;
  let at = 8;
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    expect(bytes.readUInt32BE(at + 8 + length), `CRC of ${type}`).toBe(crc32(bytes.subarray(at + 4, at + 8 + length)));
    types.push(type);
    if (type === 'IHDR') header = data;
    if (type === 'PLTE') palette = new Uint8Array(data);
    if (type === 'IDAT') idats.push(data);
    at += 12 + length;
  }
  expect(at).toBe(bytes.length);
  expect(types[0]).toBe('IHDR');
  expect(types.at(-1)).toBe('IEND');
  for (const type of types) expect(['IHDR', 'PLTE', 'IDAT', 'IEND']).toContain(type);
  const width = header!.readUInt32BE(0);
  const height = header!.readUInt32BE(4);
  const depth = header![8]!;
  const colourType = header![9]!;
  expect([header![10], header![11], header![12]]).toEqual([0, 0, 0]);
  if (colourType === 3) expect(palette!.length).toBe(3 * 2 ** depth);
  else expect(palette).toBeUndefined();
  const idat = Buffer.concat(idats);
  const raw = inflateSync(idat);
  const channels = colourType === 2 ? 3 : 1;
  const rowBytes = Math.ceil((width * channels * depth) / 8);
  const bpp = Math.max(1, (channels * depth) >> 3);
  expect(raw.length).toBe((rowBytes + 1) * height);
  const rows: Uint8Array[] = [];
  let previous = new Uint8Array(rowBytes);
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(raw.subarray(y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1)));
    expect(unfilterRow(raw[y * (rowBytes + 1)]!, row, previous, bpp)).toBe(true);
    rows.push(row);
    previous = row;
  }
  return { width, height, depth, colourType, palette, idat: new Uint8Array(idat), types, rows };
}

let seed = 1;
const noise = (length: number) => new Uint8Array(length).map(() => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 0xff);
const rowsOf = (shape: Pick<PngShape, 'width' | 'height' | 'depth' | 'colour'>) => Array.from({ length: shape.height }, () => noise(rowBytesOf(shape)));
/** The samples of a row as a PNG holds them: bits past the width are not samples, so they are masked off before comparing. */
function masked(row: Uint8Array, shape: Pick<PngShape, 'width' | 'depth' | 'colour'>): number[] {
  const bits = shape.width * (shape.colour === 'rgb' ? 3 : 1) * shape.depth;
  const copy = [...row];
  const spare = (8 - (bits % 8)) % 8;
  if (spare) copy[copy.length - 1]! &= (0xff << spare) & 0xff;
  return copy;
}
const zlibOf = (data: Uint8Array) => new Uint8Array(deflateSync(data));
/** PNG-style rows: each row behind a filter byte, the filter chosen by row number, filtered as PNG does. */
function filtered(rows: Uint8Array[], bpp: number): Uint8Array {
  const rowBytes = rows[0]!.length;
  const out = new Uint8Array((rowBytes + 1) * rows.length);
  let previous: Uint8Array = new Uint8Array(rowBytes);
  rows.forEach((row, y) => {
    const filter = y % 5;
    out[y * (rowBytes + 1)] = filter;
    for (let at = 0; at < rowBytes; at++) {
      const a = at >= bpp ? row[at - bpp]! : 0;
      const b = previous[at]!;
      const c = at >= bpp ? previous[at - bpp]! : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predict = [0, a, b, (a + b) >> 1, paeth][filter]!;
      out[y * (rowBytes + 1) + 1 + at] = (row[at]! - predict) & 0xff;
    }
    previous = row;
  });
  return out;
}

describe('the writer', () => {
  const shapes: PngShape[] = [
    ...([1, 2, 4, 8, 16] as const).map((depth) => ({ width: 37, height: 9, depth, colour: 'grey' as const })),
    ...([8, 16] as const).map((depth) => ({ width: 21, height: 7, depth, colour: 'rgb' as const })),
  ];
  for (const shape of shapes) {
    it(`writes ${shape.colour} at ${shape.depth} bits, chunk by chunk, with exactly the samples given`, () => {
      const rows = rowsOf(shape);
      const writer = new PngWriter(shape, Deflate);
      for (const row of rows) writer.row(row);
      const read = readPng(writer.finish());
      expect([read.width, read.height, read.depth, read.colourType]).toEqual([shape.width, shape.height, shape.depth, shape.colour === 'rgb' ? 2 : 0]);
      read.rows.forEach((row, y) => expect(masked(row, shape)).toEqual(masked(rows[y]!, shape)));
    });
  }

  it('pads a short palette to 2^depth entries by repeating the last colour, for a grey and an RGB base', () => {
    for (const depth of [1, 2, 4, 8] as const) {
      const hival = Math.max(0, 2 ** depth - 3);
      const lookup = noise((hival + 1) * 3);
      const palette = paletteBytes(lookup, hival, 3, depth)!;
      expect(palette.length).toBe(3 * 2 ** depth);
      expect([...palette.subarray(0, (hival + 1) * 3)]).toEqual([...lookup]);
      for (let index = hival + 1; index < 2 ** depth; index++) expect([...palette.subarray(3 * index, 3 * index + 3)]).toEqual([...lookup.subarray(3 * hival, 3 * hival + 3)]);
      const shape: PngShape = { width: 13, height: 4, depth, colour: 'palette', palette };
      const rows = rowsOf(shape);
      const writer = new PngWriter(shape, Deflate);
      for (const row of rows) writer.row(row);
      const read = readPng(writer.finish());
      expect(read.colourType).toBe(3);
      expect([...read.palette!]).toEqual([...palette]);
    }
    const grey = paletteBytes(Uint8Array.of(10, 200), 1, 1, 4)!;
    expect([...grey.subarray(0, 9)]).toEqual([10, 10, 10, 200, 200, 200, 200, 200, 200]);
    // A 4-bit palette of fewer than 16 colours holds 16 entries, the last colour repeated (the spec's scenario).
    expect(paletteBytes(noise(30), 9, 3, 4)!.length).toBe(48);
    expect(paletteBytes(noise(5), 1, 3, 1)).toBeUndefined();
    expect(paletteBytes(noise(800), 255, 3, 8)!.length).toBe(768);
  });

  it('gathers small rows into pieces of at least 64 KiB, and pushes a longer row alone', () => {
    const pushes: number[] = [];
    class Counting extends Deflate {
      override push(chunk: Uint8Array, final?: boolean) {
        pushes.push(chunk.length);
        super.push(chunk, final);
      }
    }
    const small: PngShape = { width: 100, height: 3000, depth: 8, colour: 'grey' };
    const writer = new PngWriter(small, Counting);
    for (let y = 0; y < 3000; y++) writer.row(new Uint8Array(100));
    writer.finish();
    expect(pushes.slice(0, -1).every((size) => size >= gatherBytes)).toBe(true);
    pushes.length = 0;
    const wide: PngShape = { width: 65_535, height: 3, depth: 16, colour: 'rgb' };
    const wideWriter = new PngWriter(wide, Counting);
    for (let y = 0; y < 3; y++) wideWriter.row(new Uint8Array(rowBytesOf(wide)));
    readPng(wideWriter.finish());
    expect(pushes.slice(0, 3)).toEqual([393_211, 393_211, 393_211]);
  });

  it('refuses more rows than its height, and a picture finished short', () => {
    const shape: PngShape = { width: 2, height: 1, depth: 8, colour: 'grey' };
    const writer = new PngWriter(shape, Deflate);
    expect(() => writer.finish()).toThrow();
    writer.row(new Uint8Array(2));
    expect(() => writer.row(new Uint8Array(2))).toThrow();
  });
});

describe('rows from a picture’s zlib data', () => {
  it('inflates plain rows into PNG rows, inverted when asked', () => {
    const shape: PngShape = { width: 33, height: 20, depth: 4, colour: 'grey' };
    const rows = rowsOf(shape);
    const data = zlibOf(Buffer.concat(rows));
    const plain = readPng(rowsPng(data, { ...shape, predicted: false, invert: false }, fflate)!);
    plain.rows.forEach((row, y) => expect(masked(row, shape)).toEqual(masked(rows[y]!, shape)));
    const inverted = readPng(rowsPng(data, { ...shape, predicted: false, invert: true }, fflate)!);
    inverted.rows.forEach((row, y) => expect(masked(row, shape)).toEqual(masked(rows[y]!.map((byte) => byte ^ 0xff), shape)));
  });

  it('undoes PNG predictors row by row before inverting, at 8 and 16 bits', () => {
    for (const shape of [{ width: 19, height: 11, depth: 8, colour: 'rgb' }, { width: 9, height: 12, depth: 16, colour: 'grey' }] as PngShape[]) {
      const rows = rowsOf(shape);
      const bpp = Math.max(1, ((shape.colour === 'rgb' ? 3 : 1) * shape.depth) >> 3);
      const data = zlibOf(filtered(rows, bpp));
      const read = readPng(rowsPng(data, { ...shape, predicted: true, invert: true }, fflate)!);
      read.rows.forEach((row, y) => expect([...row]).toEqual([...rows[y]!.map((byte) => byte ^ 0xff)]));
    }
  });

  it('leaves out data with more than its rows, fewer, a filter byte past 4, or damage', () => {
    const shape: PngShape = { width: 8, height: 8, depth: 8, colour: 'grey' };
    const rows = Buffer.concat(rowsOf(shape));
    expect(rowsPng(zlibOf(Buffer.concat([rows, Buffer.alloc(1)])), { ...shape, predicted: false, invert: false }, fflate)).toBeUndefined();
    expect(rowsPng(zlibOf(rows.subarray(1)), { ...shape, predicted: false, invert: false }, fflate)).toBeUndefined();
    const withFilters = filtered(rowsOf(shape), 1);
    withFilters[9 * 3] = 5;
    expect(rowsPng(zlibOf(withFilters), { ...shape, predicted: true, invert: false }, fflate)).toBeUndefined();
    const damaged = zlibOf(rows);
    damaged.fill(0xff, 4, 12);
    expect(rowsPng(damaged, { ...shape, predicted: false, invert: false }, fflate)).toBeUndefined();
    expect(rowsPng(Uint8Array.of(1, 2, 3), { ...shape, predicted: false, invert: false }, fflate)).toBeUndefined();
  });
});

describe('the stored path', () => {
  const shape: PngShape = { width: 64, height: 40, depth: 8, colour: 'rgb' };
  const rows = rowsOf(shape);
  const stored = zlibOf(filtered(rows, 3));

  it('puts PNG-style rows that pass every check into one IDAT as they are', () => {
    const read = readPng(storedPng(stored, shape, fflate)!);
    expect(Buffer.from(read.idat).equals(Buffer.from(stored))).toBe(true);
    expect(read.types).toEqual(['IHDR', 'IDAT', 'IEND']);
    read.rows.forEach((row, y) => expect([...row]).toEqual([...rows[y]!]));
  });

  it('inflates again straight into rows when the stored check fails: a wrong Adler-32, bytes after the deflate data, or a bad header', () => {
    const wrongSum = stored.slice();
    wrongSum[wrongSum.length - 1]! ^= 1;
    const deflated = stored.subarray(2, stored.length - 4);
    const padded = new Uint8Array([...stored.subarray(0, 2), ...deflated, 0, 0, 0, ...stored.subarray(stored.length - 4)]);
    for (const data of [wrongSum, padded]) {
      const read = readPng(storedPng(data, shape, fflate)!);
      expect(Buffer.from(read.idat).equals(Buffer.from(data))).toBe(false);
      read.rows.forEach((row, y) => expect([...row]).toEqual([...rows[y]!]));
    }
    // No Adler-32 at all: the last four bytes are deflate data, so the stored check cannot pass.
    const noSum = stored.subarray(0, stored.length - 4);
    const read = readPng(storedPng(noSum, shape, fflate)!);
    read.rows.forEach((row, y) => expect([...row]).toEqual([...rows[y]!]));
  });

  it('leaves out stored data with a filter byte past 4, more than its rows, or damage before its rows are out', () => {
    const bad = filtered(rows, 3);
    bad[(shape.width * 3 + 1) * 5] = 7;
    expect(storedPng(zlibOf(bad), shape, fflate)).toBeUndefined();
    expect(storedPng(zlibOf(Buffer.concat([filtered(rows, 3), Buffer.alloc(3)])), shape, fflate)).toBeUndefined();
    // A block of the reserved type 3 straight after the zlib header: damage before any row.
    expect(storedPng(Uint8Array.of(0x78, 0x9c, 0x07, 0, 0, 0, 0, 0, 0, 0, 0), shape, fflate)).toBeUndefined();
    // Damage inside stored (uncompressed) deflate blocks cannot be seen but by the Adler-32: the rows come out as
    // stored, as PDF readers draw them, through the rows path.
    const changed = stored.slice();
    changed.fill(0x01, 10, 40);
    const read = storedPng(changed, shape, fflate);
    expect(read === undefined || !Buffer.from(readPng(read).idat).equals(Buffer.from(changed))).toBe(true);
  });

  it('reads fflate 0.8.3’s inflater state as the stored check expects: the end of the deflate data and the bytes left', () => {
    const data = new Uint8Array(deflateSync(Buffer.alloc(5000, 7), { level: 9 }).subarray(2));
    const body = data.subarray(0, data.length - 4);
    const inflater = new Inflate(() => {}) as unknown as { push(chunk: Uint8Array, final?: boolean): void; s: { f: number; l: unknown; p: number }; p: Uint8Array };
    inflater.push(body.subarray(0, body.length - 1), false);
    expect(Boolean(inflater.s.f) && !inflater.s.l).toBe(false);
    inflater.push(body.subarray(body.length - 1), true);
    expect(Boolean(inflater.s.f) && !inflater.s.l).toBe(true);
    expect(inflater.p.length - (inflater.s.p > 0 ? 1 : 0)).toBe(0);
    // With three bytes after the deflate data, the end is still found, with those bytes left.
    const extra = new Inflate(() => {}) as unknown as typeof inflater;
    extra.push(new Uint8Array([...body, 1, 2, 3]), true);
    expect(Boolean(extra.s.f) && !extra.s.l).toBe(true);
    expect(extra.p.length - (extra.s.p > 0 ? 1 : 0)).toBe(3);
  });

  it('keeps memory the size of a row when the stored check fails at its last bytes', () => {
    // 4,000 rows of 16 KiB of zeros: 64 MiB unpacked, a few hundred KB packed; only the Adler-32 is wrong.
    const big: PngShape = { width: 16_384, height: 4000, depth: 8, colour: 'grey' };
    const zeros = new Uint8Array((big.width + 1) * big.height);
    const data = zlibOf(zeros);
    data[data.length - 1]! ^= 1;
    zeros.fill(0);
    const memory = holding();
    let inflaters = 0;
    class Watching extends Inflate {
      constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
        inflaters++;
        super((chunk, final) => {
          memory.sample(64);
          ondata(chunk, final);
        });
      }
    }
    const read = storedPng(data, big, { Inflate: Watching, Deflate });
    expect(read).toBeDefined();
    // The check, then the rows path: inflated twice, the second time into rows.
    expect(inflaters).toBe(2);
    expect(Buffer.from(read!).includes(Buffer.from(data.subarray(2, 2 + 64)))).toBe(false);
    // Far below the 64 MiB the picture unpacks to: a row buffer, a gathered piece and fflate's own windows.
    expect(memory.most).toBeLessThan(8 * 1024 * 1024);
  });
});

describe('fax pictures', () => {
  const bytes = new Uint8Array(readFileSync('tests/fixtures/webp-tiff/g4.tif'));
  const tiff = readTiff(bytes);
  if (tiff.kind !== 'ok') throw new Error('g4.tif');
  const page = tiff.pages[0]!;
  const data = bytes.subarray(page.offsets[0]!, page.offsets[0]! + page.counts[0]!);
  const decoded: Uint8Array[] = [];
  decodeCcitt(data, page.width, page.height, { kind: 't6' }, (row) => decoded.push(row));
  const shape = { width: page.width, height: page.height, mode: { kind: 't6' as const }, endOfBlock: true };

  it('gives a one-bit grey PNG, black where the decoder says black (1 there, 0 in the PNG), for /BlackIs1 false', () => {
    const read = readPng(faxPng(data, { ...shape, blackIs1: false, invert: false }, Deflate)!);
    expect([read.depth, read.colourType, read.width, read.height]).toEqual([1, 0, page.width, page.height]);
    read.rows.forEach((row, y) => expect(masked(row, { width: page.width, depth: 1, colour: 'grey' })).toEqual(masked(decoded[y]!.map((byte) => byte ^ 0xff), { width: page.width, depth: 1, colour: 'grey' })));
  });

  it('keeps the decoder’s bits for /BlackIs1 true, and flips them again for an inverted /Decode', () => {
    const blackIs1 = readPng(faxPng(data, { ...shape, blackIs1: true, invert: false }, Deflate)!);
    blackIs1.rows.forEach((row, y) => expect([...row]).toEqual([...decoded[y]!]));
    const both = readPng(faxPng(data, { ...shape, blackIs1: true, invert: true }, Deflate)!);
    both.rows.forEach((row, y) => expect(masked(row, { width: page.width, depth: 1, colour: 'grey' })).toEqual(masked(decoded[y]!.map((byte) => byte ^ 0xff), { width: page.width, depth: 1, colour: 'grey' })));
  });

  it('makes the rows after the data ends from one row, white as the PDF shows them', () => {
    const cut = data.subarray(0, Math.floor(data.length / 4));
    const read = readPng(faxPng(cut, { ...shape, blackIs1: false, invert: false }, Deflate)!);
    expect(read.rows).toHaveLength(page.height);
    expect(read.rows.at(-1)!.every((byte) => byte === 0xff)).toBe(true);
  });

  it('leaves out damaged fax data', () => {
    const damaged = data.slice();
    damaged.fill(0, 20, 60);
    expect(faxPng(damaged, { ...shape, blackIs1: false, invert: false }, Deflate)).toBeUndefined();
  });

  it('decodes a fax picture 65,535 pixels wide with working memory the size of its rows', () => {
    // An all-white Group 4 picture: one V0 code ('1') a row, against the imaginary white reference row.
    const width = 65_535;
    const height = 200;
    const white = new Uint8Array(Math.ceil(height / 8)).fill(0xff);
    const memory = holding();
    class Watching extends Deflate {
      override push(chunk: Uint8Array, final?: boolean) {
        memory.sample();
        super.push(chunk, final);
      }
    }
    const png = faxPng(white, { width, height, mode: { kind: 't6' }, blackIs1: false, invert: false, endOfBlock: true }, Watching)!;
    // A scratch of 8 bytes a pixel of width (512 KiB), a row, a gathered piece and fflate's buffers: never the picture.
    expect(memory.most).toBeLessThan(2 * 1024 * 1024);
    const read = readPng(png);
    expect([read.width, read.height]).toEqual([width, height]);
    expect(read.rows.every((row) => masked(row, { width, depth: 1, colour: 'grey' }).every((byte, at, all) => byte === (at === all.length - 1 ? 0xfe : 0xff)))).toBe(true);
  });
});
