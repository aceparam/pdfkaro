// Every zlib stream an engine writes must be read whole by a strict reader (fix-zlib-writer, task 2.2). fflate 0.8.3's
// streaming Deflate, given no dictionary, can write a match reaching before the data's start when the data is nearly
// two-valued from its first bytes; PDF.js reads such a stream, Node's zlib, qpdf and Adobe Reader do not. These tests run
// the real callers on seeded data of that shape and inflate every output with Node's zlib. Compress PDF's and Compress
// to a target size's are in zlib-callers-compress.test.ts.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { PackAllowance } from '../../src/engines/pack';
import { createQpdf } from '../../src/engines/qpdf';
import { run as extract } from '../../src/engines/tools/extract-images';
import { run as grayscale } from '../../src/engines/tools/grayscale-pdf';
import { deflateBands, run as webpTiff } from '../../src/engines/tools/webp-tiff-to-pdf';
import type { EngineTools } from '../../src/engines/types';
import { zlibDeflate } from '../../src/engines/zlib';
import { build } from './grayscale-helpers';
import { strictPdf, strictPng, twoValued } from './strict-flate';
import { picturePdf, seeded } from './target-helpers';
import { tools as drawingTools } from './thumbnail-helpers';
import { buildTiff, plainEntries } from './tiff-helpers';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
const tools: EngineTools = { ...drawingTools, qpdf: makeQpdf };
const seeds = Array.from({ length: 30 }, (_, index) => index + 1);
const side = 512;

/** Each pixel black or white by a seeded coin. */
const blackWhite = (seed: number, pixels: number) => {
  const random = seeded(seed);
  return Uint8Array.from({ length: pixels }, () => (random() < 0.5 ? 0 : 255));
};

/** Seeded RGBA pixels: noise colour, alpha 0 or 255. */
const noiseWithAlpha = (seed: number, pixels: number) => {
  const random = seeded(seed);
  const out = new Uint8Array(pixels * 4);
  for (let index = 0; index < pixels; index++) {
    out[index * 4] = Math.floor(random() * 256);
    out[index * 4 + 1] = Math.floor(random() * 256);
    out[index * 4 + 2] = Math.floor(random() * 256);
    out[index * 4 + 3] = random() < 0.5 ? 0 : 255;
  }
  return out;
};

const greyTiff = (seed: number) => buildTiff([{ entries: plainEntries(side, side), strips: [blackWhite(seed, side * side)] }]);
const rgbaTiff = (seed: number) =>
  buildTiff([
    {
      entries: [...plainEntries(side, side, { samples: 3 }).map((entry) => (entry.tag === 258 ? { ...entry, values: [8, 8, 8, 8] } : entry.tag === 277 ? { ...entry, values: [4] } : entry)), { tag: 338, type: 3, values: [2] }],
      strips: [noiseWithAlpha(seed, side * side)],
    },
  ]);

/** A WebP written by Skia: quality 100 is lossless. */
function webp(rgba: Uint8Array, quality: number): Uint8Array {
  const canvas = createCanvas(side, side);
  const context = canvas.getContext('2d');
  const image = context.createImageData(side, side);
  image.data.set(rgba);
  context.putImageData(image, 0, 0);
  return new Uint8Array(canvas.encodeSync('webp', quality));
}
const blackWhiteWebp = (seed: number) => {
  const grey = blackWhite(seed, side * side);
  const rgba = new Uint8Array(side * side * 4);
  for (let index = 0; index < grey.length; index++) rgba.set([grey[index]!, grey[index]!, grey[index]!, 255], index * 4);
  return webp(rgba, 100);
};
const alphaWebp = (seed: number) => webp(noiseWithAlpha(seed, side * side), 80);

/** Runs WebP and TIFF to PDF on each seed's file and gives the seeds whose PDF holds a stream Node's zlib refuses. */
async function refusedSeeds(make: (seed: number) => Uint8Array): Promise<string[]> {
  const refused: string[] = [];
  for (const seed of seeds) {
    const [output] = await webpTiff([make(seed)], {}, () => {}, tools);
    const report = await strictPdf(output!);
    expect(report.streams).toBeGreaterThan(0);
    if (report.refused) refused.push(`seed ${seed}: ${report.first}`);
  }
  return refused;
}

describe('WebP and TIFF to PDF writes only streams a strict reader reads', () => {
  it('on rgba-associated.tif, whose soft mask fflate wrote refused', async () => {
    const file = new Uint8Array(readFileSync(join(__dirname, '../fixtures/webp-tiff/rgba-associated.tif')));
    const [output] = await webpTiff([file], {}, () => {}, tools);
    const report = await strictPdf(output!);
    expect(report.refused, report.first).toBe(0);
  });

  it('on 512 by 512 black-and-white grey TIFFs', { timeout: 120_000 }, async () => {
    const refused = await refusedSeeds(greyTiff);
    expect(refused, `${refused.length} of 30 refused:\n${refused.join('\n')}`).toEqual([]);
  });

  it('on 512 by 512 RGBA TIFFs with a two-value alpha', { timeout: 120_000 }, async () => {
    const refused = await refusedSeeds(rgbaTiff);
    expect(refused, `${refused.length} of 30 refused:\n${refused.join('\n')}`).toEqual([]);
  });

  it('on lossless black-and-white WebPs', { timeout: 120_000 }, async () => {
    const refused = await refusedSeeds(blackWhiteWebp);
    expect(refused, `${refused.length} of 30 refused:\n${refused.join('\n')}`).toEqual([]);
  });

  it('on lossy WebPs with a two-value alpha', { timeout: 120_000 }, async () => {
    const refused = await refusedSeeds(alphaWebp);
    expect(refused, `${refused.length} of 30 refused:\n${refused.join('\n')}`).toEqual([]);
  });
});

describe('the shared deflate steps alone', () => {
  // bound-fflate-packing: level 9 is gone; zlibDeflate packs at level 1, or at level 6 under a deflate grant.
  for (const granted of [false, true]) {
    it(`zlibDeflate at level ${granted ? 6 : 1} on two-valued data`, { timeout: 60_000 }, () => {
      const refused: string[] = [];
      for (let seed = 1; seed <= 30; seed++) {
        const data = twoValued(seed, 64 * 1024);
        try {
          const written = zlibDeflate(data, { Inflate, Deflate }, granted ? new PackAllowance(0).deflateGrant(data.length) : undefined);
          expect(written[1]).toBe(granted ? 0x9c : 0x01);
          expect(new Uint8Array(inflateSync(written))).toEqual(data);
        } catch (caught) {
          refused.push(`seed ${seed}: ${(caught as Error).message}`);
        }
      }
      expect(refused, `${refused.length} of 30 refused:\n${refused.join('\n')}`).toEqual([]);
    });
  }

  it('a level-1 band writer as deflateBands uses it, on two-valued bands', { timeout: 60_000 }, () => {
    const refused: string[] = [];
    for (let seed = 1; seed <= 100; seed++) {
      const data = twoValued(seed, 100_000);
      const bands = deflateBands({ Inflate, Deflate }, 10_000_000);
      for (let at = 0; at < data.length; at += 20_000) bands.push(data.subarray(at, at + 20_000));
      const { pieces } = bands.finish();
      try {
        expect(new Uint8Array(inflateSync(Buffer.concat(pieces)))).toEqual(data);
      } catch (caught) {
        refused.push(`seed ${seed}: ${(caught as Error).message}`);
      }
    }
    expect(refused, `${refused.length} of 100 refused:\n${refused.join('\n')}`).toEqual([]);
  });
});

describe('guards that pass before the fix too', () => {
  it('Grayscale PDF: edited drawing with binary text codes and a black-and-white inline picture reads strictly', { timeout: 60_000 }, async () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const random = seeded(seed);
      const parts: number[] = [];
      const put = (text: string) => {
        for (const char of text) parts.push(char.charCodeAt(0));
      };
      while (parts.length < 64 * 1024) {
        put(`${random().toFixed(3)} ${random().toFixed(3)} ${random().toFixed(3)} rg BT /F1 12 Tf ${Math.floor(random() * 180)} ${Math.floor(random() * 180)} Td (`);
        for (let k = 0; k < 40; k++) {
          let code = 1 + Math.floor(random() * 120);
          if (code === 0x28 || code === 0x29 || code === 0x5c) code = 0x41;
          parts.push(0, code);
        }
        put(') Tj ET\n');
      }
      put('q 1 0 0 1 0 0 cm 50 0 0 50 10 10 cm BI /W 128 /H 128 /CS /G /BPC 8 ID ');
      for (const value of blackWhite(seed, 128 * 128)) parts.push(value);
      put('\nEI Q\n');
      const file = build({ pages: [{ contents: [new Uint8Array(parts)], resources: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>' }] });
      const [output] = await grayscale([file], { passwords: [] }, () => {}, tools);
      const report = await strictPdf(output!);
      expect(report.refused, report.first).toBe(0);
      // The drawing was edited, so its new stream went through the deflate step.
      expect(Buffer.from(output!).includes(Buffer.from(`/Length ${parts.length}`))).toBe(false);
    }
  });

  it('Extract images: level-1 PNGs of two-valued rows read strictly, with the same rows', { timeout: 60_000 }, async () => {
    for (const seed of seeds) {
      const width = 300;
      const height = 300;
      const samples = blackWhite(seed, width * height);
      const pdf = picturePdf(200, 200, [{ entries: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, data: deflateSync(samples) }]);
      const [png] = await extract([pdf], { passwords: [] }, () => {}, tools);
      const rows = new Uint8Array((width + 1) * height);
      for (let row = 0; row < height; row++) rows.set(samples.subarray(row * width, (row + 1) * width), row * (width + 1) + 1);
      expect(strictPng(png!, rows), `seed ${seed}`).toMatchObject({ ok: true });
    }
  });
});
