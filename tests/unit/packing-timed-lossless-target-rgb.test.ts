// bound-fflate-packing, stage 2 (security, Compress to a target size): its plan counts lossless work by components, so
// an RGB picture counts three times a grey one of the same pixels, against a budget that grows with the file
// (`pixelBudgetFor`). This fills that budget with RGB lossless pictures of a slow shape for each unit of it
// (`twoValuedRgbBlocks`, packed tightly so the file is about 5 MB): two of 3,300 pixels square, one of 2,400 and one of
// 1,700, so the plan holds over 90% of the file's budget at steps 1, 4 and 7. Timed against a same-run reference (the
// same pictures as zeros; its smaller file has a smaller budget, so it may plan less), judged by the shared bound, its
// work term the plan's work times the cost of a unit measured on one slow picture in this run, shortest of two rounds,
// and under 30 s in Node.
// Failing first: on `main` the plan counted RGB as grey and packed at level 9 (record.md).
import { beforeAll, describe, expect, it } from 'vitest';
import { pixelBudgetFor, shrinkToBytes, type Trace } from '../../src/engines/tools/compress-to-target';
import { allTools } from './engine-loads-helpers';
import { judged, pdfWith, rgbPicture, twoValuedRgbBlocks } from './packing-helpers';

const sides = [3300, 3300, 2400, 1700];
const file = (zeros: boolean) => pdfWith(sides.map((side, at) => rgbPicture(side, zeros ? new Uint8Array(side * side * 3) : twoValuedRgbBlocks(side, 40 + at), 9)));
const job = (bytes: Uint8Array) => shrinkToBytes(bytes, 20_000, [], allTools, () => {});

describe('Compress to a target size on RGB lossless pictures filling its plan', { timeout: 900_000 }, () => {
  const crafted = file(false);
  const reference = file(true);
  let planned: NonNullable<Trace['plan']>;

  // A plan only, made once for both tests, so each runs alone: the stand-in steps do no pixel work.
  beforeAll(async () => {
    const traced = await shrinkToBytes(crafted, 20_000, [], allTools, () => {}, { lossless: { decode: () => undefined, encode: () => new Uint8Array(0) } as never });
    if (!traced.plan) throw new Error('The crafted file gave no plan.');
    planned = traced.plan;
  });

  it('is a few MB and plans over 90% of its budget, at steps 1, 4 and 7', () => {
    expect(crafted.length).toBeLessThan(8_000_000);
    expect(planned.steps).toEqual([0, 3, 6]);
    expect(planned.kept).toHaveLength(4);
    expect(planned.work).toBeGreaterThan(0.9 * pixelBudgetFor(crafted.length));
    expect(planned.work).toBeLessThanOrEqual(pixelBudgetFor(crafted.length));
  });

  it('ends within its same-run bound and under 30 s', async () => {
    // The work term: the plan's work times the time one unit took on one slow picture alone, in this run.
    const work = async () => {
      const one = pdfWith([rgbPicture(3300, twoValuedRgbBlocks(3300, 40), 9)]);
      const start = performance.now();
      const traced = await job(one);
      return ((performance.now() - start) / traced.plan!.work) * planned.work;
    };
    await judged('compress-to-target RGB lossless pictures', job, crafted, reference, { work });
  });
});
