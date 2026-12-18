// bound-fflate-packing, task 3.5 (design decisions 2, 6 and 7): WebP and TIFF to PDF on a TIFF of grey Deflate pages of
// two-valued rows repeating every 32,000 bytes, as many pages as the 2 GiB work budget takes now that what our deflate
// packs is charged at `packWeight` a byte. Every page packs at level 1, with no allowance. Judged under the 30 s ceiling
// in Node, shortest of two runs.
// Failing first: `main` charged only the unpacking (2 × stored), so twice as many pages fit, each packed at level 6.
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { pageCost, readTiff } from '../../src/engines/tiff';
import { inspect, run } from '../../src/engines/tools/webp-tiff-to-pdf';
import { packWeight, workBudget } from '../../src/widget/budget';
import { allTools } from './engine-loads-helpers';
import { ceilingMs, twoValuedRows } from './packing-helpers';
import { buildTiff, plainEntries } from './tiff-helpers';

const width = 8000;
const height = 8192;
const strip = new Uint8Array(deflateSync(twoValuedRows(width * height), { level: 9 }));
const tiff = (pages: number) => buildTiff(Array.from({ length: pages }, () => ({ entries: plainEntries(width, height, { compression: 8 }), strips: [strip] })));

describe('WebP and TIFF to PDF at the whole work budget of slow-packing Deflate pages', { timeout: 600_000 }, () => {
  const one = readTiff(tiff(1));
  if (one.kind !== 'ok') throw new Error('The page could not be read.');
  const each = pageCost(one.pages[0]!).work;
  const pages = Math.floor(workBudget / each);

  it('charges each page its unpacking twice and its packing at packWeight, so a file of one more page is refused', async () => {
    expect(each).toBe((2 + packWeight) * width * height);
    expect(pages).toBe(8);
    expect(tiff(pages).length).toBeLessThan(2_000_000);
    expect(await inspect(tiff(pages), undefined, allTools)).toMatchObject({ kind: 'ready', pages });
    expect(await inspect(tiff(pages + 1), undefined, allTools)).toEqual({ kind: 'too-large', reason: 'work' });
  });

  it('converts the most pages the budget takes under the ceiling', async () => {
    const file = tiff(pages);
    const times: number[] = [];
    for (let at = 0; at < 2; at++) {
      const start = performance.now();
      const [output] = await run([file.slice()], {}, () => {}, allTools);
      times.push(performance.now() - start);
      expect(output!.length).toBeGreaterThan(0);
    }
    if (process.env.PACKING_LOG) (await import('node:fs')).appendFileSync(process.env.PACKING_LOG, `[packing] webp-tiff-to-pdf ${pages} pages: file ${file.length} B; job ${Math.round(Math.min(...times))} ms (slowest ${Math.round(Math.max(...times))})\n`);
    expect(Math.min(...times)).toBeLessThan(ceilingMs);
  });
});
