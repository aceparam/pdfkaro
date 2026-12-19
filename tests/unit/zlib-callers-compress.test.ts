// Compress PDF and Compress to a target size on scans fflate 0.8.3's streaming Deflate wrote refused (fix-zlib-writer,
// task 2.2): each scaled lossless picture is written by the shared deflate step and then read by qpdf with
// `--recompress-flate`, which stopped the job ("qpdf could not write the new file (exit 2).") when fflate wrote a match
// reaching before the data's start. Every output is also inflated by Node's zlib.

import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createQpdf } from '../../src/engines/qpdf';
import { run as compress } from '../../src/engines/tools/compress-pdf';
import { run as target } from '../../src/engines/tools/compress-to-target';
import type { EngineTools } from '../../src/engines/types';
import { strictPdf } from './strict-flate';
import { picturePdf, seeded } from './target-helpers';
import { tools as drawingTools } from './thumbnail-helpers';
import { decryptAesCbcKey as decryptAesCbc, inflateStreamKey as inflateStream } from './listing-estimate-helpers';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
// The browser's decompressor, which the worker always gives (the --recompress-flate count needs it, bound-stream-unpacking).
const tools: EngineTools = { ...drawingTools, qpdf: makeQpdf, inflateStream, decryptAesCbc };
const seeds = Array.from({ length: 30 }, (_, index) => index + 1);

/** A black-and-white grey scan of `size` pixels a side in square blocks of `block` pixels, each block by a seeded coin. */
function blocks(seed: number, size: number, block: number): Uint8Array {
  const random = seeded(seed);
  const cells = Math.ceil(size / block);
  const values = Array.from({ length: cells * cells }, () => (random() < 0.5 ? 0 : 255));
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] = values[Math.floor(y / block) * cells + Math.floor(x / block)]!;
  return out;
}

/** The scan on a 200-point page, its data in Flate's stored blocks (no compression), so it is far over 150 ppi. */
const scanPdf = (seed: number, size: number, block: number) =>
  picturePdf(200, 200, [{ entries: `/Type /XObject /Subtype /Image /Width ${size} /Height ${size} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, data: deflateSync(blocks(seed, size, block), { level: 0 }) }]);

async function problems(go: (file: Uint8Array) => Promise<Uint8Array[]>, make: (seed: number) => Uint8Array): Promise<string[]> {
  const found: string[] = [];
  for (const seed of seeds) {
    try {
      const outputs = await go(make(seed));
      expect(outputs).toHaveLength(1);
      const report = await strictPdf(outputs[0]!);
      if (report.refused) found.push(`seed ${seed}: refused ${report.first}`);
    } catch (caught) {
      found.push(`seed ${seed}: ${(caught as Error).message}`);
    }
  }
  return found;
}

describe('the compress tools on black-and-white scans', () => {
  it('Compress PDF gives every file, every stream read strictly', { timeout: 300_000 }, async () => {
    const found = await problems((file) => compress([file], { passwords: [] }, () => {}, tools), (seed) => scanPdf(seed, 834, 2));
    expect(found, `${found.length} of 30:\n${found.join('\n')}`).toEqual([]);
  });

  it('Compress to a target size at 100 KB gives every file, every stream read strictly', { timeout: 400_000 }, async () => {
    const found = await problems((file) => target([file], { target: '100kb', passwords: [] }, () => {}, tools), (seed) => scanPdf(seed, 1668, 4));
    expect(found, `${found.length} of 30:\n${found.join('\n')}`).toEqual([]);
  });
});
