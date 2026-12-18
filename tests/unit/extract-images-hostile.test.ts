// Extract images on hostile and large files (add-extract-images, task 3.3), through the real qpdf: work past the budget
// stops before any picture data is read; tall pictures of tiny rows are charged by their rows; pictures too large, of
// too many scans, damaged or bombs are left out; too many pictures stop before reading; shared and looping resources
// are read once. The measurements at the real limits, by hand, are in the fixtures README under "Extract images".

import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { batchIds, extractWith, maxPairs, maxPictureBytes, maxRounds, pairCost, planCharge, rowCost, type ExtractLimits, type ScanStats } from '../../src/engines/tools/extract-images';
import { packWeight, workBudget } from '../../src/widget/budget';
import { OutputTooLarge, TooBigForZip, zipMaxFiles } from '../../src/widget/zip-limits';
import { drawingPdf, formChainsPdf, greyRows, resourcelessFormsPdf, sharedXObjectPdf, tallFax, tallRows, type Picture } from './extract-hostile-helpers';
import { frameOnlyJpeg, rawPdf, streamObject } from './target-helpers';
import { pictureKind } from './extract-helpers';
import { readPng } from './png-helpers';
import { makeQpdf } from './stamp-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

type Run = { outputs: Uint8Array[]; written: (Uint8Array | undefined)[]; stats?: ScanStats; error?: unknown; qpdfs: number; ms: number; progress: string[] };

async function run(pdf: Uint8Array, limits: Partial<ExtractLimits> = {}): Promise<Run> {
  let qpdfs = 0;
  const tools = { ...drawingTools, qpdf: async () => (qpdfs++, makeQpdf()) };
  const written: (Uint8Array | undefined)[] = [];
  const progress: string[] = [];
  let stats: ScanStats | undefined;
  const started = performance.now();
  try {
    const outputs = await extractWith({ work: workBudget, maxOutput: maxPictureBytes, maxPairs, maxRounds, batchIds, onScan: (found) => (stats = found), onWritten: (_, bytes) => written.push(bytes), ...limits })(
      [pdf],
      {},
      (step) => progress.push(step.stage),
      tools,
    );
    return { outputs, written, stats, qpdfs, ms: performance.now() - started, progress };
  } catch (error) {
    return { outputs: [], written, stats, error, qpdfs, ms: performance.now() - started, progress };
  }
}

const tinyPicture = (index: number): Picture => ({ entries: '/Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', data: Buffer.of(index & 0xff) });

describe('the work budget', () => {
  it('stops pictures past the work budget before any picture data is read, with OutputTooLarge and no limit', { timeout: 60_000 }, async () => {
    const pdf = drawingPdf(3, () => tallFax);
    const charge = planCharge({ id: '', kind: 'fax', width: 1, height: 65_535, length: 0, mode: { kind: 't6' }, blackIs1: false, invert: false, endOfBlock: true });
    expect(charge).toBe((2 + packWeight) * 2 * 65_535 + rowCost * 65_535);
    // Room for the drawing and two pictures, not three.
    const within = await run(pdf, { work: 3 * charge + 1024 * 1024 });
    const past = await run(pdf, { work: 2 * charge + 2 * pairCost });
    expect(within.outputs).toHaveLength(3);
    expect(past.error).toBeInstanceOf(OutputTooLarge);
    expect((past.error as OutputTooLarge).limit).toBeUndefined();
    // No picture written and no picture batch read: one qpdf fewer than the job that fits.
    expect(past.written).toEqual([]);
    expect(past.progress).not.toContain('working');
    expect(past.qpdfs).toBe(within.qpdfs - 1);
  });

  it('charges a fax picture 1 wide and 65,535 tall with no data by its rows, and gives it as 65,535 white rows', { timeout: 60_000 }, async () => {
    const result = await run(drawingPdf(3, () => tallFax));
    expect(result.outputs).toHaveLength(3);
    for (const png of result.outputs) {
      const read = readPng(png);
      expect([read.width, read.height, read.depth]).toEqual([1, 65_535, 1]);
      expect(read.rows.every((row) => (row[0]! & 0x80) === 0x80)).toBe(true);
    }
  });

  it('charges a tall picture of tiny rows by its rows and gives its samples', { timeout: 60_000 }, async () => {
    const result = await run(drawingPdf(2, () => tallRows));
    expect(result.outputs).toHaveLength(2);
    const read = readPng(result.outputs[0]!);
    expect([read.width, read.height, read.depth]).toEqual([1, 65_535, 8]);
    expect(read.rows.every((row) => row[0] === 0)).toBe(true);
  });

  it('packs rows of two values in random order quickly: 4 MiB in well under the 18 s level 9 took', { timeout: 60_000 }, async () => {
    const rows = Buffer.from(randomBytes(4096 * 1024).map((byte) => (byte & 1) * 255));
    const result = await run(drawingPdf(1, () => greyRows(4096, 1024, rows, 1)));
    expect(result.outputs).toHaveLength(1);
    const read = readPng(result.outputs[0]!);
    expect(Buffer.compare(Buffer.from(read.rows[1023]!), rows.subarray(1023 * 4096))).toBe(0);
    // Level 1: about 0.5 s on the build machine; level 9 took 17.8 s.
    expect(result.ms).toBeLessThan(8000);
  });
});

describe('what is given', () => {
  it('stops once the pictures given pass the limit, with OutputTooLarge naming it; 256 MiB in a real job', { timeout: 60_000 }, async () => {
    expect(maxPictureBytes).toBe(256 * 1024 * 1024);
    const noise = (index: number) => greyRows(256, 256, randomBytes(65_536).map((byte) => byte ^ index), 1);
    const result = await run(drawingPdf(4, noise), { maxOutput: 3 * 65_536 });
    expect(result.error).toBeInstanceOf(OutputTooLarge);
    expect((result.error as OutputTooLarge).limit).toBe(3 * 65_536);
    // The third PNG stops while it is being packed, as soon as it would pass what is left (stage 2), never made whole.
    expect(result.written).toHaveLength(2);
  });

  it('stops one PNG larger than the limit while it is packed, naming the limit (stage 2)', { timeout: 60_000 }, async () => {
    const big = () => greyRows(2048, 2048, randomBytes(2048 * 2048), 1);
    const result = await run(drawingPdf(1, big), { maxOutput: 100_000 });
    expect(result.error).toBeInstanceOf(OutputTooLarge);
    expect((result.error as OutputTooLarge).limit).toBe(100_000);
    expect(result.written).toEqual([]);
  });
});

describe('pictures left out', () => {
  it('leaves out a fax picture 65,536 wide without reading it, and gives the picture beside it', { timeout: 60_000 }, async () => {
    const wide: Picture = { entries: '/Width 65536 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 65536 >>', data: Buffer.alloc(8) };
    const result = await run(drawingPdf(2, (index) => (index === 0 ? wide : tinyPicture(1))));
    expect(result.outputs).toHaveLength(1);
    // Only the small picture was planned and written.
    expect(result.written).toHaveLength(1);
  });

  it('gives a JPG of 1,000 scans and leaves out one of 1,001', { timeout: 60_000 }, async () => {
    const scans = (count: number) => {
      const one = frameOnlyJpeg(8, 8, 1);
      // SOI and the frame, then the one scan (header and two data bytes) `count` times, then EOI.
      const sosAt = one.findIndex((byte, at) => byte === 0xff && one[at + 1] === 0xda);
      const head = one.subarray(0, sosAt);
      const scan = one.subarray(sosAt, one.length - 2);
      const parts = [head, ...Array.from({ length: count }, () => scan), Uint8Array.of(0xff, 0xd9)];
      return Buffer.concat(parts);
    };
    const picture = (count: number): Picture => ({ entries: '/Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode', data: scans(count) });
    const result = await run(drawingPdf(2, (index) => picture(index === 0 ? 1000 : 1001)));
    expect(result.written.map((bytes) => (bytes ? pictureKind(bytes) : undefined))).toEqual(['jpg', undefined]);
  });

  it('unpacks a Flate bomb only to its described size and leaves it out, quickly', { timeout: 60_000 }, async () => {
    // 100 by 100 grey, whose data unpacks to 64 MiB.
    const bomb: Picture = { entries: '/Width 100 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', data: deflateSync(Buffer.alloc(64 * 1024 * 1024), { level: 9 }) };
    const result = await run(drawingPdf(2, (index) => (index === 0 ? bomb : tinyPicture(2))));
    expect(result.written[0]).toBeUndefined();
    expect(result.outputs).toHaveLength(1);
    expect(result.ms).toBeLessThan(10_000);
  });

  it('leaves out a fax picture whose data is damaged', { timeout: 60_000 }, async () => {
    const damaged: Picture = { entries: '/Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 64 >>', data: Buffer.alloc(64, 0x00) };
    const result = await run(drawingPdf(2, (index) => (index === 0 ? damaged : tinyPicture(3))));
    expect(result.written[0]).toBeUndefined();
    expect(result.outputs).toHaveLength(1);
  });
});

describe('the count of pictures', () => {
  it('stops 65,536 drawn pictures with TooBigForZip before reading any picture data', { timeout: 300_000 }, async () => {
    expect(zipMaxFiles).toBe(65_535);
    const result = await run(drawingPdf(65_536, tinyPicture));
    expect(result.error).toBeInstanceOf(TooBigForZip);
    expect((result.error as TooBigForZip).reason).toBe('files');
    expect(result.written).toEqual([]);
    expect(result.stats!.pictures).toBe(65_536);
  });
});

describe('shared and repeated resources', () => {
  it('reads pages with their own resources sharing one /XObject dictionary as one pair a stream, and each picture once', { timeout: 120_000 }, async () => {
    const result = await run(sharedXObjectPdf(2000, 50, 50));
    expect(result.outputs).toHaveLength(50);
    // The pages' shared content stream once, and each form once: they all run with the one /XObject dictionary or their own.
    expect(result.stats!.pairs).toBe(1 + 50);
    expect(result.stats!.rounds).toBe(2);
  });

  it('gives a picture that 500 pages share once', { timeout: 60_000 }, async () => {
    const result = await run(sharedXObjectPdf(500, 0, 1));
    expect(result.outputs).toHaveLength(1);
  });

  it('charges resource-less forms per page that draws them, and falls back to the resource list at the pair limit', { timeout: 120_000 }, async () => {
    // 40 pages, each its own /XObject dictionary naming 50 resource-less forms in chains of 10: 40 × 50 pairs and pages.
    const pdf = resourcelessFormsPdf(40, 50, 10);
    const all = await run(pdf);
    expect(all.stats!.pairs).toBe(40 + 40 * 50);
    // The pages' round and ten rounds of chained forms.
    expect(all.stats!.rounds).toBe(11);
    expect(all.outputs).toHaveLength(1);
    const capped = await run(pdf, { maxPairs: 500 });
    expect(capped.stats!.pairs).toBe(500);
    expect(capped.stats!.fallbacks['too-many']).toBeGreaterThan(0);
    expect(capped.outputs).toHaveLength(1);
    // Every pair costs at least its fixed cost, so a small budget stops the scan.
    const stopped = await run(pdf, { work: 1000 * pairCost });
    expect(stopped.error).toBeInstanceOf(OutputTooLarge);
  });

  it('reads many tiny streams over many rounds, each once', { timeout: 120_000 }, async () => {
    const result = await run(formChainsPdf(300, 20));
    expect(result.stats!.pairs).toBe(1 + 300 * 20);
    expect(result.stats!.rounds).toBe(21);
    expect(result.outputs).toHaveLength(1);
  });
});

describe('palette lookups qpdf writes as text', () => {
  it('leaves out a palette whose lookup qpdf writes as text, and keeps one it writes as hex (stage 2)', { timeout: 60_000 }, async () => {
    const flat = (lookup: string) => ({ entries: `/Width 1 /Height 1 /ColorSpace [/Indexed /DeviceRGB 0 ${lookup}] /BitsPerComponent 8 /Filter /FlateDecode`, data: deflateSync(Buffer.of(0)) });
    // FE FF 00 is a byte-order mark and a zero: qpdf writes the lookup as "u:" text, which would read as 41 42 43.
    const text = await run(drawingPdf(1, () => flat('<FEFF004100420043>')));
    expect(text.error).toBeUndefined();
    expect(text.outputs).toEqual([]);
    expect(text.written).toEqual([]);
    const hex = await run(drawingPdf(1, () => flat('<FE0102>')));
    expect(hex.outputs).toHaveLength(1);
    // Padded to 2^8 entries with its one colour.
    expect([...readPng(hex.outputs[0]!).palette!]).toEqual(Array.from({ length: 256 }, () => [0xfe, 0x01, 0x02]).flat());
  });
});

describe('palette lookups shared by pictures of different sizes', () => {
  it('gives each picture sharing one lookup stream by its own need: the one it holds enough for, not the one it does not (stage 2)', { timeout: 60_000 }, async () => {
    const picture = (hival: number) => streamObject(`/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace [/Indexed /DeviceRGB ${hival} 7 0 R] /BitsPerComponent 8 /Filter /FlateDecode`, deflateSync(Buffer.of(0)));
    const pdf = rawPdf([
      Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
      Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
      Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /XObject << /A 5 0 R /B 6 0 R >> >> /Contents 4 0 R >>'),
      streamObject('', Buffer.from('q 100 0 0 100 0 0 cm /A Do /B Do Q', 'latin1')),
      // A needs two colours (6 bytes), B four (12); the lookup holds two.
      picture(1),
      picture(3),
      streamObject('/Filter /FlateDecode', deflateSync(Buffer.from([10, 20, 30, 40, 50, 60]))),
    ]);
    const result = await run(pdf);
    expect(result.error).toBeUndefined();
    expect(result.written.map((bytes) => bytes !== undefined)).toEqual([true, false]);
    expect([...readPng(result.outputs[0]!).palette!.subarray(0, 6)]).toEqual([10, 20, 30, 40, 50, 60]);
  });
});
