// The shared PNG step (bound-png-embedding, tasks 2.1 to 2.5): the walk's chunk-order checks, the one fflate pass and
// its trailing count, the header description and its units, the passed-through path and its checks, the decode path and
// its packing budget, and where colour profiles go.

import { readFileSync, readdirSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { deflateRawSync, deflateSync, inflateRawSync, inflateSync } from 'node:zlib';
import * as PdfLib from '@cantoo/pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { Inflate } from 'fflate';
import {
  checkedAtReading,
  FileDamaged,
  pictureOutcome,
  pngDataFits,
  pngDataRead,
  pngForPdf,
  pngHeader,
  pngImage,
  pngUnits,
  PngJob,
  readPicture,
  readingCheckBytes,
  readingCheckRatio,
  startPngJob,
  workLimit,
  type PngHeader,
} from '../../src/engines/picture';
import { addPicturePage } from '../../src/engines/picture-pages';
import { pdfLibPacking } from '../../src/engines/png-image';
import { chunk, fflate, iccpOf, ihdr, idats, join, nodeStart, palette, png, rows, signature, storedZlib } from './png-image-helpers';

const picturesDir = joinPath(__dirname, '../fixtures/pictures');
const fixture = (name: string) => new Uint8Array(readFileSync(joinPath(picturesDir, name)));
const pngFixtures = readdirSync(picturesDir).filter((name) => name.endsWith('.png'));
const anyRule = { types: ['image/png', 'image/jpeg'] } as never;

describe('the walk refuses chunks out of order, in one pass (task 2.1)', () => {
  const plain = { width: 4, height: 4, colourType: 3, depth: 8, palette: palette(4) };
  const data = deflateSync(rows(4, 4, 3, 8, (x) => x));
  const shapes: Record<string, Uint8Array> = {
    'a second IHDR': join(signature, ihdr(4, 4, 8, 3), ihdr(8, 8, 8, 3), chunk('PLTE', palette(4)), ...idats(data), chunk('IEND')),
    'a second IHDR after IDAT': join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), ...idats(data), ihdr(8, 8, 8, 3), chunk('IEND')),
    'a second PLTE': join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), chunk('PLTE', palette(4)), ...idats(data), chunk('IEND')),
    'a second tRNS': join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), chunk('tRNS', new Uint8Array([0])), chunk('tRNS', new Uint8Array([0])), ...idats(data), chunk('IEND')),
    'a PLTE after IDAT': join(signature, ihdr(4, 4, 8, 2), ...idats(deflateSync(rows(4, 4, 2, 8, (x) => x))), chunk('PLTE', palette(4)), chunk('IEND')),
    'a tRNS after IDAT': join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), ...idats(data), chunk('tRNS', new Uint8Array([0])), chunk('IEND')),
    'IDAT chunks that are not consecutive': join(signature, ihdr(4, 4, 8, 3), chunk('PLTE', palette(4)), chunk('IDAT', data.subarray(0, 5)), chunk('tEXt', new TextEncoder().encode('a\0b')), chunk('IDAT', data.subarray(5)), chunk('IEND')),
  };

  it('reads the plain shape the others are made from', () => {
    const good = png({ ...plain, zlib: data });
    expect(readPicture(good)).toMatchObject({ kind: 'ok' });
    expect(pngDataFits(good, fflate)).toBe(true);
    expect(pngForPdf(good)).toBeDefined();
  });

  for (const [name, bytes] of Object.entries(shapes)) {
    it(`calls ${name} damaged in every reader`, () => {
      expect(readPicture(bytes)).toEqual({ kind: 'damaged' });
      expect(pngDataFits(bytes, fflate)).toBe(false);
      expect(pngForPdf(bytes)).toBeUndefined();
      expect(pictureOutcome(bytes, anyRule, fflate)).toEqual({ kind: 'damaged' });
      expect(pngHeader(bytes)).toBeUndefined();
    });
  }

  it('reads every picture fixture as before', () => {
    // As on main: broken.png, zero-size.png and data-bomb.png are the damaged ones, and nothing else.
    const damaged = pngFixtures.filter((name) => readPicture(fixture(name)).kind === 'damaged' || !pngDataFits(fixture(name), fflate));
    expect(damaged.sort()).toEqual(['broken.png', 'data-bomb.png', 'zero-size.png']);
  });

  it('walks 200,000 chunks in linear time', () => {
    const text = chunk('tEXt', new Uint8Array([97, 0, 98]));
    const many = (count: number) => new Uint8Array(Buffer.concat([signature, ihdr(4, 4, 8, 0), ...Array.from({ length: count }, () => text), ...idats(deflateSync(rows(4, 4, 0, 8, (x) => x))), chunk('IEND')]));
    const small = many(50_000);
    const large = many(200_000);
    const time = (bytes: Uint8Array) => {
      let best = Infinity;
      for (let round = 0; round < 3; round++) {
        const started = performance.now();
        readPicture(bytes);
        best = Math.min(best, performance.now() - started);
      }
      return best;
    };
    const quarter = time(small);
    // Four times the chunks take at most about four times as long (a search per chunk would take sixteen).
    expect(time(large)).toBeLessThan(8 * quarter + 20);
  });
});

/** The true count of bytes after a deflate stream in `data` (a zlib stream with its header): its Adler-32 and any junk. */
function trueTrailing(data: Uint8Array): number {
  // Node's raw inflater reports how much it used.
  const raw = data.subarray(2);
  const result = inflateRawSync(raw, { info: true }) as unknown as { engine: { bytesWritten: number } };
  return raw.length - result.engine.bytesWritten;
}

describe('one fflate pass gives what follows the stream (task 2.1, decision 2)', () => {
  const raw = rows(64, 64, 2, 8, (x, y, c) => (x * y + c * 31) % 251);

  it('counts the bytes after the stream exactly on levels 0 to 9, junk of 0 to 9 bytes and chunks of 1 byte to 16 KiB', () => {
    for (let level = 0; level <= 9; level++) {
      const stream = deflateSync(raw, { level });
      for (let junk = 0; junk <= 9; junk++) {
        const data = join(stream, new Uint8Array(junk).fill(0x55));
        for (const split of [1, 7, 4096, 16 * 1024]) {
          const bytes = png({ width: 64, height: 64, colourType: 2, zlib: data, split });
          const read = pngDataRead(bytes, fflate);
          expect(read, `level ${level} junk ${junk} split ${split}`).toEqual({ fits: true, trailing: trueTrailing(data) });
          expect(trueTrailing(data)).toBe(4 + junk);
        }
      }
    }
  });

  it('counts them when the final block ends exactly at a 16 KiB piece’s end', () => {
    // One stored final block of 16,379 bytes: 5 bytes of block header, so the deflate data is exactly 16 KiB.
    const picture = rows(10, 1489, 0, 8, (x, y) => x + y);
    expect(picture.length).toBe(16_379);
    const data = storedZlib(picture);
    expect(data.length - 2 - 4).toBe(16 * 1024);
    for (const junk of [0, 1, 4, 5]) {
      const bytes = png({ width: 10, height: 1489, colourType: 0, zlib: join(data, new Uint8Array(junk)) });
      expect(pngDataRead(bytes, fflate)).toEqual({ fits: true, trailing: 4 + junk });
    }
  });

  it('counts a stream ending in a stored block', () => {
    const data = storedZlib(raw.subarray(0, 3 * 193));
    const bytes = png({ width: 64, height: 3, colourType: 2, zlib: join(data, new Uint8Array([1, 2, 3])) });
    expect(pngDataRead(bytes, fflate)).toEqual({ fits: true, trailing: 7 });
  });

  it('reads a 16 × 16 PNG with 32 MiB of junk after its stream in under a second (main took over a minute)', () => {
    const bytes = png({ width: 16, height: 16, colourType: 2, junk: new Uint8Array(32 * 1024 * 1024).fill(7) });
    const started = performance.now();
    const read = pngDataRead(bytes, fflate);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(read).toEqual({ fits: true, trailing: 4 + 32 * 1024 * 1024 });
  });

  it('reads 99,000 one-byte IDAT chunks in about 100 ms (main took about 1.6 s)', () => {
    let seed = 1;
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed & 255;
    };
    const data = deflateSync(rows(182, 182, 2, 8, next), { level: 9 });
    const bytes = png({ width: 182, height: 182, colourType: 2, zlib: data, split: 1 });
    expect(data.length).toBeGreaterThan(99_000);
    let best = Infinity;
    for (let round = 0; round < 3; round++) {
      const started = performance.now();
      expect(pngDataRead(bytes, fflate)).toEqual({ fits: true, trailing: 4 });
      best = Math.min(best, performance.now() - started);
    }
    expect(best).toBeLessThan(150);
  });

  it('does not fit data that stops before its stream ends, or that inflates past the header', () => {
    const data = deflateSync(raw);
    expect(pngDataRead(png({ width: 64, height: 64, colourType: 2, zlib: data.subarray(0, data.length - 10) }), fflate)).toEqual({ fits: false });
    expect(pngDataRead(png({ width: 64, height: 32, colourType: 2, zlib: data }), fflate)).toEqual({ fits: false });
  });
});

describe('the header description and its units (task 2.2, decision 4)', () => {
  const describeOf = (bytes: Uint8Array) => pngHeader(bytes)!;
  const cases: [string, Uint8Array, Partial<PngHeader>][] = [
    ['grey 8', png({ width: 10, height: 4, colourType: 0 }), { path: 'candidate', size: 11 * 4, pixels: 40, channels: 3 }],
    ['grey 1', png({ width: 10, height: 4, colourType: 0, depth: 1 }), { path: 'candidate', size: 3 * 4, channels: 3 }],
    ['grey 16', png({ width: 10, height: 4, colourType: 0, depth: 16 }), { path: 'decoded', size: 21 * 4, channels: 3 }],
    ['RGB', png({ width: 10, height: 4, colourType: 2 }), { path: 'candidate', size: 31 * 4, channels: 3 }],
    ['palette 4', png({ width: 10, height: 4, colourType: 3, depth: 4, palette: palette(16) }), { path: 'candidate', size: 6 * 4, channels: 3 }],
    ['palette with tRNS', png({ width: 10, height: 4, colourType: 3, palette: palette(4), trns: new Uint8Array([0]) }), { path: 'decoded', channels: 4 }],
    ['grey with tRNS', png({ width: 10, height: 4, colourType: 0, trns: new Uint8Array([0, 0]) }), { path: 'decoded', channels: 4 }],
    ['grey alpha', png({ width: 10, height: 4, colourType: 4 }), { path: 'decoded', size: 21 * 4, channels: 4 }],
    ['RGBA', png({ width: 10, height: 4, colourType: 6 }), { path: 'decoded', size: 41 * 4, channels: 4 }],
    ['RGB interlaced', png({ width: 10, height: 4, colourType: 2, interlace: 1 }), { path: 'decoded', interlaced: true, channels: 3 }],
  ];

  for (const [name, bytes, expected] of cases) {
    it(`describes ${name} and gives the formula's units`, () => {
      const header = describeOf(bytes);
      expect(header).toMatchObject(expected);
      const walkCharged = header.charged;
      const decoded = header.path === 'decoded' ? header.channels * header.pixels : 0;
      expect(pngUnits(header)).toBe(3 * walkCharged + Math.ceil(header.size / 4) + decoded + header.profile);
      expect(pngUnits(header, 'decoded') - pngUnits(header, 'candidate')).toBe(header.channels * header.pixels);
    });
  }

  it('charges the IDAT bytes and a profile at its most inflated size, only on a colour PNG', () => {
    const profile = new Uint8Array(3000).fill(1);
    const iccp = iccpOf(profile);
    const colour = describeOf(png({ width: 8, height: 8, colourType: 2, iccp }));
    expect(colour.profile).toBe(1032 * iccp.length);
    const grey = describeOf(png({ width: 8, height: 8, colourType: 0, iccp }));
    expect(grey.profile).toBe(0);
    const bytes = png({ width: 8, height: 8, colourType: 2, split: 10 });
    let charged = 0;
    for (let at = 33; at + 8 < bytes.length; ) {
      const length = new DataView(bytes.buffer).getUint32(at);
      if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === 'IDAT') charged += length;
      at += 12 + length;
    }
    expect(describeOf(bytes).charged).toBe(charged);
  });

  it('caps a profile at 4 MiB inflated', () => {
    let seed = 7;
    const iccp = iccpOf(Uint8Array.from({ length: 8192 }, () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24));
    expect(iccp.length * 1032).toBeGreaterThan(4 * 1024 * 1024);
    expect(describeOf(png({ width: 8, height: 8, colourType: 6, iccp })).profile).toBe(4 * 1024 * 1024);
  });

  it('gives a job a limit that grows with its charged bytes', () => {
    expect(workLimit(0)).toBe(640 * 1024 * 1024);
    expect(workLimit(1024)).toBe(640 * 1024 * 1024 + 52 * 1024);
    expect(workLimit(16 * 1024 * 1024)).toBe(640 * 1024 * 1024 + 48 * 8 * 1024 * 1024 + 4 * 16 * 1024 * 1024);
  });

  it('throws OverBudget past the limit and lends pdf-lib whole pictures within 16 MiB', () => {
    const job = new PngJob(0);
    job.charge(job.limit);
    expect(() => job.charge(1)).toThrow(expect.objectContaining({ name: 'OverBudget' }));
    const packing = new PngJob(0);
    expect(packing.takePacking(pdfLibPacking + 1)).toBe(false);
    expect(packing.takePacking(pdfLibPacking - 10)).toBe(true);
    expect(packing.takePacking(11)).toBe(false);
    expect(packing.takePacking(10)).toBe(true);
  });
});

describe('the reading check and the job start, shared by the three engines (Build decision 19)', () => {
  it('checks data at reading up to 64 MiB and 256 times the packed data, each side of each', () => {
    expect(readingCheckBytes).toBe(64 * 1024 * 1024);
    expect(readingCheckRatio).toBe(256);
    const big = readingCheckBytes; // charged large enough that only the 64 MiB rule decides
    expect(checkedAtReading({ size: readingCheckBytes, charged: big })).toBe(true);
    expect(checkedAtReading({ size: readingCheckBytes + 1, charged: big })).toBe(false);
    // Only the ratio decides.
    expect(checkedAtReading({ size: 256 * 1000, charged: 1000 })).toBe(true);
    expect(checkedAtReading({ size: 256 * 1000 + 1, charged: 1000 })).toBe(false);
    // Both at once: the smaller wins.
    expect(checkedAtReading({ size: readingCheckBytes, charged: readingCheckBytes / 256 })).toBe(true);
    expect(checkedAtReading({ size: readingCheckBytes + 1, charged: readingCheckBytes })).toBe(false);
  });

  it('counts every file before asking for fflate, then reads each PNG once', async () => {
    const first = png({ width: 4, height: 4, colourType: 2 });
    const jpeg = fixture('wide.jpg');
    const second = png({ width: 8, height: 8, colourType: 0 });
    const asked = vi.fn(async () => fflate);
    const { job, reads } = await startPngJob([first, jpeg, second], asked);
    expect(asked).toHaveBeenCalledTimes(1);
    expect([first, jpeg, second].map((file) => job.counted(file))).toEqual([true, true, true]);
    expect(reads.map((read) => read?.fits)).toEqual([true, undefined, true]);
    expect(job.limit).toBe(workLimit(pngHeader(first)!.charged + pngHeader(second)!.charged));
  });

  it('never asks for fflate when no file is a PNG', async () => {
    const asked = vi.fn(async () => fflate);
    const jpeg = fixture('wide.jpg');
    const { reads } = await startPngJob([jpeg], asked);
    expect(asked).not.toHaveBeenCalled();
    expect(reads).toEqual([undefined]);
  });

  it('names the first PNG whose data does not fit, from 1', async () => {
    const good = png({ width: 4, height: 4, colourType: 0 });
    // Rows for 20,000 lines under a header of 4: the data inflates well past what the header says.
    const long = join(signature, ihdr(4, 4, 8, 0), ...idats(deflateSync(rows(4, 20_000, 0, 8, (x) => x))), chunk('IEND'));
    const error = await startPngJob([good, long, long], async () => fflate).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(FileDamaged);
    expect((error as FileDamaged).file).toBe(2);
  });

  it('refuses in the picture step a file the job never counted', async () => {
    const bytes = png({ width: 4, height: 4, colourType: 2 });
    const header = pngHeader(bytes)!;
    const job = new PngJob(header.charged);
    job.charge(pngUnits(header));
    const doc = await PdfLib.PDFDocument.create();
    await expect(pngImage(doc.context, bytes, { lib: PdfLib, fflate, start: nodeStart, job, read: pngDataRead(bytes, fflate) })).rejects.toThrow('without being counted');
  });
});

type Embedded = { doc: PdfLib.PDFDocument; ref: PdfLib.PDFRef; decode: ReturnType<typeof vi.fn> };

/** Runs the step on a new document with `start`, counting pdf-lib's decoder. */
async function embed(bytes: Uint8Array, start: typeof nodeStart | 'none' = nodeStart, job = new PngJob(pngHeader(bytes)!.charged)): Promise<Embedded & { image: Awaited<ReturnType<typeof pngImage>> }> {
  const decode = vi.fn(PdfLib.PngEmbedder.for.bind(PdfLib.PngEmbedder));
  const lib = { ...PdfLib, PngEmbedder: { for: decode } } as unknown as typeof PdfLib;
  const doc = await PdfLib.PDFDocument.create();
  const header = pngHeader(bytes)!;
  job.count(bytes, pngUnits(header));
  // The reference made first, as pdf-lib's embedPng and addPicturePage make it.
  const ref = doc.context.nextRef();
  const image = await pngImage(doc.context, bytes, { lib, fflate, start: start === 'none' ? undefined : start, job, read: pngDataRead(bytes, fflate), ref });
  return { doc, ref: image.ref, decode, image };
}

const streamOf = (doc: PdfLib.PDFDocument, ref: PdfLib.PDFRef) => doc.context.lookup(ref) as PdfLib.PDFRawStream;
const keysOf = (stream: PdfLib.PDFRawStream) => stream.dict.keys().map((key) => key.asString()).sort();

describe('the passed-through path (task 2.3)', () => {
  it('passes a plain RGB PNG’s own data through with PNG predictors', async () => {
    const bytes = png({ width: 30, height: 20, colourType: 2 });
    const { doc, ref, decode, image } = await embed(bytes);
    expect(decode).not.toHaveBeenCalled();
    const stream = streamOf(doc, ref);
    expect(Buffer.from(stream.contents)).toEqual(Buffer.from(deflateSync(rows(30, 20, 2, 8, (x, y, c) => (x * 7 + y * 3 + c * 50) % 256))));
    expect(stream.dict.get(PdfLib.PDFName.of('DecodeParms'))!.toString()).toBe('<<\n/Predictor 15\n/Colors 3\n/BitsPerComponent 8\n/Columns 30\n>>');
    expect(image).toMatchObject({ colours: 3, indexed: false, width: 30, height: 20 });
    expect(image.ref).toBe(ref);
  });

  it('pads a palette to 2^depth entries in a lookup stream packed at level 1, holding ( ) \\ CR and LF as bytes (Build decision 18)', async () => {
    const entries = new Uint8Array([0x28, 0x29, 0x5c, 0x0d, 0x0a, 0x00]);
    const bytes = png({ width: 4, height: 2, colourType: 3, depth: 2, palette: entries, raw: rows(4, 2, 3, 2, (x) => x & 1) });
    const { doc, ref, image } = await embed(bytes);
    expect(image.indexed).toBe(true);
    const space = streamOf(doc, ref).dict.get(PdfLib.PDFName.of('ColorSpace')) as PdfLib.PDFArray;
    expect(space.toString()).toMatch(/^\[ \/Indexed \/DeviceRGB 3 \d+ 0 R \]$/);
    const lookup = doc.context.lookup(space.get(3)) as PdfLib.PDFRawStream;
    expect(lookup).toBeInstanceOf(PdfLib.PDFRawStream);
    expect(lookup.dict.get(PdfLib.PDFName.of('Filter'))).toBe(PdfLib.PDFName.of('FlateDecode'));
    expect([...lookup.contents.subarray(0, 2)]).toEqual([0x78, 0x01]);
    expect([...inflateSync(lookup.contents)]).toEqual([0x28, 0x29, 0x5c, 0x0d, 0x0a, 0x00, 0, 0, 0, 0, 0, 0]);
  });

  // Every shape reads at fflate's pass (its data fits), is turned back by one of the passed-through checks (bytes after
  // the stream at `read.trailing !== 4`, the strict decompressor, the row count or filter bytes, the Adler-32, the
  // palette length), and is decoded by pdf-lib's decoder, which gives a picture (code review 2: each case asserts it).
  const fallbacks: [string, () => Uint8Array][] = [
    ['a wrong Adler-32', () => {
      const data = deflateSync(rows(8, 8, 2, 8, (x) => x));
      data[data.length - 1]! ^= 1;
      return png({ width: 8, height: 8, colourType: 2, zlib: data });
    }],
    ['junk of 1 byte after the stream', () => png({ width: 8, height: 8, colourType: 2, junk: new Uint8Array(1) })],
    ['junk of 4 bytes after the stream', () => png({ width: 8, height: 8, colourType: 2, junk: new Uint8Array(4) })],
    ['junk of 5 bytes after the stream', () => png({ width: 8, height: 8, colourType: 2, junk: new Uint8Array(5) })],
    ['the Adler-32 written again after junk', () => {
      const data = deflateSync(rows(8, 8, 2, 8, (x) => x));
      return png({ width: 8, height: 8, colourType: 2, zlib: join(data.subarray(0, data.length - 4), new Uint8Array(3), data.subarray(data.length - 4)) });
    }],
    ['a stream short of its rows', () => png({ width: 8, height: 8, colourType: 2, zlib: deflateSync(rows(8, 7, 2, 8, (x) => x)) })],
    ['a filter byte of 5', () => png({ width: 8, height: 8, colourType: 2, raw: rows(8, 8, 2, 8, (x) => x, 5) })],
    ['a PLTE too long for the depth', () => png({ width: 4, height: 4, colourType: 3, depth: 1, palette: palette(3), raw: rows(4, 4, 3, 1, () => 0) })],
  ];

  for (const [name, make] of fallbacks) {
    it(`falls back to decoding on ${name}`, async () => {
      const bytes = make();
      const header = pngHeader(bytes)!;
      expect(header.path).toBe('candidate');
      expect(pngDataRead(bytes, fflate).fits).toBe(true);
      const { decode, image } = await embed(bytes, nodeStart, new PngJob(header.charged));
      expect(decode).toHaveBeenCalledTimes(1);
      // The decoded path's 8-bit RGB picture, never the PNG's own data with predictors.
      expect(image.colours).toBe(3);
    });
  }

  it('calls a PLTE that is not whole damaged before any path (Build decision 19)', () => {
    expect(pngHeader(png({ width: 4, height: 4, colourType: 3, depth: 2, palette: new Uint8Array(7), raw: rows(4, 4, 3, 2, () => 0) }))).toBeUndefined();
  });

  it('decodes every candidate when no decompressor is given', async () => {
    const bytes = png({ width: 8, height: 8, colourType: 2 });
    const { decode } = await embed(bytes, 'none');
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('charges a candidate that falls back the decoding it now needs', async () => {
    const bytes = png({ width: 8, height: 8, colourType: 2, junk: new Uint8Array(1) });
    const header = pngHeader(bytes)!;
    const job = new PngJob(header.charged);
    const charge = vi.spyOn(job, 'charge');
    await embed(bytes, nodeStart, job);
    expect(charge.mock.calls.map(([units]) => units)).toEqual([pngUnits(header), header.channels * header.pixels]);
  });

  it('passes through a PNG whose data unpacks past 128 KiB', async () => {
    const bytes = png({ width: 400, height: 400, colourType: 2 });
    expect(pngHeader(bytes)!.size).toBeGreaterThan(128 * 1024);
    const { decode } = await embed(bytes);
    expect(decode).not.toHaveBeenCalled();
  });

  it('refuses a preset dictionary before any pass', () => {
    // A zlib header with FDICT set: fflate's pass reads the dictionary id as deflate data and refuses it, so the PNG is
    // damaged and never reaches either path.
    const body = deflateRawSync(rows(8, 8, 2, 8, (x) => x));
    const header = new Uint8Array([0x78, 0x20 | 0]);
    header[1] = header[1]! + (31 - ((header[0]! * 256 + header[1]!) % 31));
    const bytes = png({ width: 8, height: 8, colourType: 2, zlib: join(header, new Uint8Array(4), body, new Uint8Array(4)) });
    expect(pngDataFits(bytes, fflate)).toBe(false);
  });
});

describe('the decode path (task 2.4)', () => {
  /** The image pdf-lib's own embedPng writes for `bytes`: its dictionary as text and its data. */
  async function pdfLibOwn(bytes: Uint8Array) {
    const doc = await PdfLib.PDFDocument.create();
    const image = await doc.embedPng(bytes);
    // As main's addPicturePage did: embedded at once, before the next picture.
    await image.embed();
    await doc.save();
    const stream = streamOf(doc, image.ref);
    const mask = stream.dict.get(PdfLib.PDFName.of('SMask'));
    return { dict: stream.dict.toString(), data: stream.contents, mask: mask ? (doc.context.lookup(mask) as PdfLib.PDFRawStream).contents : undefined };
  }

  for (const name of ['alpha.png', 'grey16.png', 'small.png', 'screenshot.png', 'turn-6.png', 'palette.png']) {
    it(`writes ${name} as pdf-lib does within its budget`, async () => {
      const bytes = fixture(name);
      const own = await pdfLibOwn(pngForPdf(bytes)!);
      const { doc, ref } = await embed(bytes, 'none');
      await doc.save();
      const stream = streamOf(doc, ref);
      expect(stream.dict.toString()).toBe(own.dict);
      expect(Buffer.from(stream.contents)).toEqual(Buffer.from(own.data));
      const mask = stream.dict.get(PdfLib.PDFName.of('SMask'));
      if (own.mask) expect(Buffer.from((doc.context.lookup(mask) as PdfLib.PDFRawStream).contents)).toEqual(Buffer.from(own.mask));
    });

    it(`writes ${name} past the budget with the same pixels and keys`, async () => {
      const bytes = fixture(name);
      const own = await pdfLibOwn(pngForPdf(bytes)!);
      const job = new PngJob(pngHeader(bytes)!.charged);
      job.takePacking(pdfLibPacking);
      const { doc, ref } = await embed(bytes, 'none', job);
      await doc.save();
      const stream = streamOf(doc, ref);
      const ownDoc = await PdfLib.PDFDocument.create();
      const ownRef = (await ownDoc.embedPng(pngForPdf(bytes)!)).ref;
      await ownDoc.save();
      const ownStream = streamOf(ownDoc, ownRef);
      expect(keysOf(stream)).toEqual(keysOf(ownStream));
      expect(Buffer.from(inflateSync(stream.contents))).toEqual(Buffer.from(inflateSync(own.data)));
      const mask = stream.dict.get(PdfLib.PDFName.of('SMask'));
      if (own.mask) expect(Buffer.from(inflateSync((doc.context.lookup(mask) as PdfLib.PDFRawStream).contents))).toEqual(Buffer.from(inflateSync(own.mask)));
      // Our level-1 writer, not pdf-lib's level 6.
      expect(stream.contents[1]).toBe(0x01);
    });
  }

  it('never asks pdf-lib to pack past its 16 MiB in one job', async () => {
    const flate = vi.spyOn(PdfLib.PDFContext.prototype, 'flateStream');
    const job = new PngJob(0);
    const big = png({ width: 1200, height: 1200, colourType: 6 });
    // 1200 × 1200 × 4 = 5.5 MiB a picture: two fit, the third does not.
    for (let index = 0; index < 3; index++) await embed(big, 'none', job);
    expect(flate.mock.calls.length).toBe(4);
    flate.mockRestore();
  });
});

describe('profiles (task 2.5)', () => {
  async function page(bytes: Uint8Array) {
    const doc = await PdfLib.PDFDocument.create();
    const flate = vi.spyOn(PdfLib.PDFContext.prototype, 'flateStream');
    const header = pngHeader(bytes);
    const job = new PngJob(header?.charged ?? 0);
    if (header) job.count(bytes, pngUnits(header));
    await addPicturePage(doc, PdfLib, fflate, bytes, { job, start: nodeStart, read: header ? pngDataRead(bytes, fflate) : { fits: false } });
    const calls = flate.mock.calls.length;
    flate.mockRestore();
    const images = doc.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PdfLib.PDFRawStream && object.dict.get(PdfLib.PDFName.of('Subtype'))?.toString() === '/Image');
    return { doc, calls, images: images.map(([, object]) => object as PdfLib.PDFRawStream) };
  }

  it('puts profile.png’s profile on its RGB image', async () => {
    const { images, calls } = await page(fixture('profile.png'));
    expect(images[0]!.dict.get(PdfLib.PDFName.of('ColorSpace'))!.toString()).toMatch(/^\[ \/ICCBased \d+ 0 R \]$/);
    // The page's own content only: the picture is decoded or passed through, and the profile packed by our writer.
    expect(calls).toBeLessThanOrEqual(1);
  });

  it('puts a palette PNG’s P3 profile on its /Indexed base', async () => {
    const profile = new Uint8Array(readFileSync(joinPath(picturesDir, 'p3.icc')));
    const bytes = png({ width: 4, height: 4, colourType: 3, depth: 2, palette: palette(4), raw: rows(4, 4, 3, 2, (x) => x & 3), iccp: iccpOf(profile) });
    const { images, doc } = await page(bytes);
    const space = images[0]!.dict.get(PdfLib.PDFName.of('ColorSpace')) as PdfLib.PDFArray;
    expect(space.get(0).toString()).toBe('/Indexed');
    const given = space.get(1);
    const base = (given instanceof PdfLib.PDFRef ? doc.context.lookup(given) : given) as PdfLib.PDFArray;
    expect(base.get(0).toString()).toBe('/ICCBased');
    const stream = doc.context.lookup(base.get(1)) as PdfLib.PDFRawStream;
    expect(stream.contents[1]).toBe(0x01);
  });

  it('keeps p3.jpg’s profile, packed by our writer', async () => {
    const { images, doc, calls } = await page(fixture('p3.jpg'));
    const space = images[0]!.dict.get(PdfLib.PDFName.of('ColorSpace')) as PdfLib.PDFArray;
    expect(space.get(0).toString()).toBe('/ICCBased');
    const stream = doc.context.lookup(space.get(1)) as PdfLib.PDFRawStream;
    expect(stream.contents[1]).toBe(0x01);
    expect(calls).toBeLessThanOrEqual(1);
  });
});

describe('fflate’s Inflate state as pngDataRead reads it', () => {
  it('still has the fields read (s.f, s.l, s.p, p)', () => {
    const inflater = new Inflate(() => {});
    inflater.push(deflateRawSync(new Uint8Array(100)));
    const state = inflater as unknown as { s: { f?: number; l?: unknown; p?: number }; p: Uint8Array };
    expect(state.s.f).toBe(1);
    expect(state.s.l).toBeFalsy();
    expect(typeof state.s.p).toBe('number');
    expect(state.p).toBeInstanceOf(Uint8Array);
  });
});
