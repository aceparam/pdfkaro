// The PNG writer (src/engines/png.ts, add-extract-images design decision 7): every PNG is read chunk by chunk, every
// CRC checked, only IHDR, PLTE, IDAT and IEND allowed, and its samples compared with exactly the samples given.

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { deflateSync } from 'node:zlib';
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeCcitt } from '../../src/engines/ccitt';
import { faxPng, gatherBytes, paletteBytes, PngTooLarge, PngWriter, rowBytesOf, rowsPng, storedPng, type PngShape } from '../../src/engines/png';
import { readTiff } from '../../src/engines/tiff';
import { readPng } from './png-helpers';

const fflate = { Inflate, Deflate };

// A full collection before each reading, so what is measured is what is held, not garbage not yet collected.
setFlagsFromString('--expose_gc');
const gc = runInNewContext('gc') as () => void;
// Twice: V8 frees array buffers on a helper thread after a collection and finishes that work when the next one starts,
// so after one collection a sample could still count memory already let go (seen at 20 to 34 MB, against 3.4 MB).
const collect = () => {
  gc();
  gc();
};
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
      const writer = new PngWriter(shape, fflate);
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
      const writer = new PngWriter(shape, fflate);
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
    const writer = new PngWriter(small, { Inflate, Deflate: Counting });
    for (let y = 0; y < 3000; y++) writer.row(new Uint8Array(100));
    writer.finish();
    // Every row starts with its filter byte 0, so the shared writer checks the start (fix-zlib-writer): fflate is given
    // the first gathered piece's first 64 KiB, then its rest once the check closes; every later push but the last is a
    // whole gathered piece.
    expect(pushes[0]).toBe(64 * 1024);
    expect(pushes[0]! + pushes[1]!).toBeGreaterThanOrEqual(gatherBytes);
    expect(pushes.slice(2, -1).every((size) => size >= gatherBytes)).toBe(true);
    pushes.length = 0;
    const wide: PngShape = { width: 65_535, height: 3, depth: 16, colour: 'rgb' };
    const wideWriter = new PngWriter(wide, { Inflate, Deflate: Counting });
    for (let y = 0; y < 3; y++) wideWriter.row(new Uint8Array(rowBytesOf(wide)));
    readPng(wideWriter.finish());
    expect(pushes.slice(0, 4)).toEqual([64 * 1024, 393_211 - 64 * 1024, 393_211, 393_211]);
  });

  it('writes data every strict reader can unpack: no match reaches back before the start (stage 2)', () => {
    // fflate 0.8.3's streaming Deflate alone gave about 1 in 18 of these an "invalid distance too far back"; the shared
    // writer (fix-zlib-writer) now checks and rewrites such a start.
    const shape: PngShape = { width: 256, height: 256, depth: 8, colour: 'grey' };
    let bad = 0;
    for (let run = 0; run < 300; run++) {
      const rows = randomBytes(256 * 256).map((byte) => (byte & 1) * 255);
      const writer = new PngWriter(shape, fflate);
      for (let y = 0; y < 256; y++) writer.row(rows.subarray(y * 256, (y + 1) * 256));
      try {
        const read = readPng(writer.finish());
        if (!read.rows.every((row, y) => Buffer.from(row).equals(rows.subarray(y * 256, (y + 1) * 256)))) bad++;
      } catch {
        bad++;
      }
    }
    expect(bad).toBe(0);
  });

  it('stores a picture of fewer than 32 KiB of rows in one final stored block', () => {
    const shape: PngShape = { width: 10, height: 10, depth: 8, colour: 'grey' };
    const writer = new PngWriter(shape, fflate);
    const rows = rowsOf(shape);
    for (const row of rows) writer.row(row);
    const read = readPng(writer.finish());
    expect(read.idat[2]).toBe(1);
    read.rows.forEach((row, y) => expect([...row]).toEqual([...rows[y]!]));
  });

  it('refuses more rows than its height, and a picture finished short', () => {
    const shape: PngShape = { width: 2, height: 1, depth: 8, colour: 'grey' };
    const writer = new PngWriter(shape, fflate);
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
    const made: number[] = [];
    class Watching extends Inflate {
      constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
        const at = made.push(0) - 1;
        super((chunk, final) => {
          made[at]! += chunk.length;
          memory.sample(64);
          ondata(chunk, final);
        });
      }
    }
    const read = storedPng(data, big, { Inflate: Watching, Deflate });
    expect(read).toBeDefined();
    // The check, then the rows path: inflated twice whole, the second time into rows; the third Inflate is the shared
    // zlib writer's check of the new PNG's start (fix-zlib-writer), which inflates no more than fflate made from 64 KiB.
    expect(made).toHaveLength(3);
    expect(made.filter((bytes) => bytes === zeros.length)).toHaveLength(2);
    expect(made.filter((bytes) => bytes <= 64 * 1024)).toHaveLength(1);
    expect(Buffer.from(read!).includes(Buffer.from(data.subarray(2, 2 + 64)))).toBe(false);
    // Far below the 64 MiB the picture unpacks to: a row buffer, a gathered piece, fflate's own windows and output
    // pieces, and its hash table for packing (3.4 MB measured at level 9; level 1 holds less).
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
    const read = readPng(faxPng(data, { ...shape, blackIs1: false, invert: false }, fflate)!);
    expect([read.depth, read.colourType, read.width, read.height]).toEqual([1, 0, page.width, page.height]);
    read.rows.forEach((row, y) => expect(masked(row, { width: page.width, depth: 1, colour: 'grey' })).toEqual(masked(decoded[y]!.map((byte) => byte ^ 0xff), { width: page.width, depth: 1, colour: 'grey' })));
  });

  it('keeps the decoder’s bits for /BlackIs1 true, and flips them again for an inverted /Decode', () => {
    const blackIs1 = readPng(faxPng(data, { ...shape, blackIs1: true, invert: false }, fflate)!);
    blackIs1.rows.forEach((row, y) => expect([...row]).toEqual([...decoded[y]!]));
    const both = readPng(faxPng(data, { ...shape, blackIs1: true, invert: true }, fflate)!);
    both.rows.forEach((row, y) => expect(masked(row, { width: page.width, depth: 1, colour: 'grey' })).toEqual(masked(decoded[y]!.map((byte) => byte ^ 0xff), { width: page.width, depth: 1, colour: 'grey' })));
  });

  it('makes the rows after the data ends from one row, white as the PDF shows them', () => {
    const cut = data.subarray(0, Math.floor(data.length / 4));
    const read = readPng(faxPng(cut, { ...shape, blackIs1: false, invert: false }, fflate)!);
    expect(read.rows).toHaveLength(page.height);
    expect(read.rows.at(-1)!.every((byte) => byte === 0xff)).toBe(true);
  });

  it('leaves out damaged fax data', () => {
    const damaged = data.slice();
    damaged.fill(0, 20, 60);
    expect(faxPng(damaged, { ...shape, blackIs1: false, invert: false }, fflate)).toBeUndefined();
  });

  // A full collection at every 64th of 4,000 rows takes a few seconds, more under a full parallel run (over 5 s once).
  it('decodes a fax picture 65,535 pixels wide with working memory the size of its rows', { timeout: 30_000 }, () => {
    // An all-white Group 4 picture: one V0 code ('1') a row, against the imaginary white reference row.
    // 4,000 rows of 65,535 pixels: 32 MiB unpacked, so holding the picture could not pass for holding rows.
    const width = 65_535;
    const height = 4000;
    const white = new Uint8Array(Math.ceil(height / 8)).fill(0xff);
    const memory = holding();
    class Watching extends Deflate {
      override push(chunk: Uint8Array, final?: boolean) {
        memory.sample();
        super.push(chunk, final);
      }
    }
    const png = faxPng(white, { width, height, mode: { kind: 't6' }, blackIs1: false, invert: false, endOfBlock: true }, { Inflate, Deflate: Watching })!;
    // A scratch of 8 bytes a pixel of width (512 KiB), a row, a gathered piece and fflate's buffers (2.87 MB in all,
    // measured at level 9; level 1 holds less): a constant, never the 32 MiB picture, so a quarter of it is the bound,
    // leaving room for memory the process counts outside this test.
    expect(memory.most).toBeLessThan(8 * 1024 * 1024);
    const read = readPng(png);
    expect([read.width, read.height]).toEqual([width, height]);
    expect(read.rows.every((row) => masked(row, { width, depth: 1, colour: 'grey' }).every((byte, at, all) => byte === (at === all.length - 1 ? 0xfe : 0xff)))).toBe(true);
  });
});

describe('the room a PNG is given (stage 2)', () => {
  it('gives a PNG of exactly its room, and stops a byte short, on each way in', () => {
    const shape: PngShape = { width: 300, height: 200, depth: 8, colour: 'grey' };
    const rows = rowsOf(shape);
    const plain = zlibOf(new Uint8Array(rows.flatMap((row) => [...row])));
    const stored = zlibOf(filtered(rows, 1));
    const bytes = new Uint8Array(readFileSync('tests/fixtures/webp-tiff/g4.tif'));
    const tiff = readTiff(bytes);
    if (tiff.kind !== 'ok') throw new Error('g4.tif');
    const page = tiff.pages[0]!;
    const fax = bytes.subarray(page.offsets[0]!, page.offsets[0]! + page.counts[0]!);
    const faxShape = { width: page.width, height: page.height, mode: { kind: 't6' as const }, endOfBlock: true, blackIs1: false, invert: false };
    const ways: ((room?: number) => Uint8Array | undefined)[] = [
      (room) => rowsPng(plain, { ...shape, predicted: false, invert: false }, fflate, room),
      (room) => storedPng(stored, shape, fflate, room),
      (room) => faxPng(fax, faxShape, fflate, room),
    ];
    for (const [index, way] of ways.entries()) {
      const whole = way()!;
      expect(way(whole.length), `way ${index}`).toEqual(whole);
      expect(() => way(whole.length - 1), `way ${index}`).toThrow(PngTooLarge);
    }
  });

  it('stops packing as soon as the parts pass the room, holding no more than the room and one piece', () => {
    const shape: PngShape = { width: 4096, height: 1024, depth: 8, colour: 'grey' };
    const room = 200_000;
    const writer = new PngWriter(shape, fflate, room);
    let rows = 0;
    expect(() => {
      for (; rows < shape.height; rows++) writer.row(randomBytes(4096));
    }).toThrow(PngTooLarge);
    // Noise packs to about its own size, so the stop comes within a gathered piece or two past the room.
    expect(rows * 4097).toBeLessThan(room + 3 * gatherBytes);
  });
});
