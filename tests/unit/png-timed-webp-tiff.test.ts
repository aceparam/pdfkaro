// bound-png-embedding, task 3.4 (design decision 10, Build decision 15): WebP and TIFF to PDF with a 6,000² RGB PNG of
// identical two-valued rows beside TIFF pages, the PNG passed through as stored.
// Judged against a reference job with every sample zero, in the same test, under the ceiling of 30 s plus 0.11 s for each
// MB of PNG data past 8 MiB. Failing first: `main` decoded it and packed it with pdf-lib at level 6, about 20 s.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/engines/tools/webp-tiff-to-pdf';
import { allTools } from './engine-loads-helpers';
import { shapePng } from './png-shapes';
import { judgedPng, tally } from './png-timed-helpers';

const tiff = new Uint8Array(readFileSync(join(__dirname, '../fixtures/webp-tiff/three-pages.tif')));

describe('WebP and TIFF to PDF with an RGB PNG of two-valued rows beside TIFF pages', { timeout: 900_000 }, () => {
  it('converts within the same-run bound', async () => {
    const crafted = shapePng('two-valued RGB', 6000);
    const reference = shapePng('two-valued RGB', 6000, 6000, true);
    const { units, charged } = tally([crafted]);
    const job = (png: Uint8Array) => async () => {
      const [output] = await run([tiff.slice(), png.slice()], {}, () => {}, allTools);
      expect(output!.length).toBeGreaterThan(0);
    };
    await judgedPng('WebP and TIFF to PDF, RGB two-valued PNG beside TIFF pages', job(crafted), job(reference), units, charged);
  });
});
