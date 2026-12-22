// bound-fflate-packing, task 3.5 (design decisions 6 and 7): Extract images on a PDF of grey Flate pictures of
// two-valued rows repeating every 32,000 bytes, as many as the 2 GiB work budget takes now that what the PNG writer
// packs is charged at `packWeight` a byte. Every PNG packs at level 1. Judged under the 30 s ceiling in Node, shortest
// of two runs.
// Failing first: `main` charged only the unpacking (2 × each row and its filter byte), so twice as many pictures fit.
import { describe, expect, it } from 'vitest';
import { planCharge, run, type Planned } from '../../src/engines/tools/extract-images';
import { packWeight, workBudget } from '../../src/widget/budget';
import { OutputTooLarge } from '../../src/widget/zip-limits';
import { drawingPdf, greyRows } from './extract-hostile-helpers';
import { ceilingMs, twoValuedRows } from './packing-helpers';
import { tools } from './thumbnail-helpers';
import { makeQpdf } from './stamp-helpers';

const width = 8000;
const height = 8192;
const picture = greyRows(width, height, twoValuedRows(width * height), 9);
const pdf = (count: number) => drawingPdf(count, () => picture);
const planned: Planned = { id: '', kind: 'png-rows', shape: { width, height, depth: 8, colour: 'grey' }, length: picture.data.length, predicted: false, invert: false };
const engineTools = { ...tools, qpdf: () => makeQpdf() };

describe('Extract images at the whole work budget of slow-packing pictures', { timeout: 600_000 }, () => {
  const charge = planCharge(planned);
  const count = Math.floor(workBudget / charge);

  it('charges each picture its rows unpacked twice and packed at packWeight, and stops a file of more before reading any', async () => {
    expect(charge).toBe((2 + packWeight) * (width + 1) * height + 64 * height);
    expect(count).toBe(6);
    expect(pdf(count + 1).length).toBeLessThan(5_000_000);
    const start = performance.now();
    await expect(run([pdf(count + 1)], {}, () => {}, engineTools)).rejects.toBeInstanceOf(OutputTooLarge);
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  it('extracts the most pictures the budget takes under the ceiling', async () => {
    const file = pdf(count);
    const times: number[] = [];
    for (let at = 0; at < 2; at++) {
      const start = performance.now();
      const outputs = await run([file.slice()], {}, () => {}, engineTools);
      times.push(performance.now() - start);
      expect(outputs).toHaveLength(count);
    }
    if (process.env.PACKING_LOG) (await import('node:fs')).appendFileSync(process.env.PACKING_LOG, `[packing] extract-images ${count} pictures: file ${file.length} B; job ${Math.round(Math.min(...times))} ms (slowest ${Math.round(Math.max(...times))})\n`);
    expect(Math.min(...times)).toBeLessThan(ceilingMs);
  });
});
