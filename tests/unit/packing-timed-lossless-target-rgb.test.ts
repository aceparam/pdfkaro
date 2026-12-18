// bound-fflate-packing, stage 2 (security, Compress to a target size): its plan counts lossless work by components, so
// an RGB picture counts three times a grey one of the same pixels. This fills the plan's budget with RGB lossless
// pictures of the slowest shape for each unit of it (`twoValuedRgb`): two of 3,300 and one of 2,400 pixels square,
// plus a smaller one the plan leaves alone, so the plan holds over 90% of `pixelWorkBudget` at steps 1, 4 and 7. Timed
// against a same-run reference (the same pictures as zeros), judged by the shared bound, its work term the plan's work
// times the cost of a unit measured on one slow picture in this run, shortest of two rounds, and under 30 s in Node.
// Failing first: on `main` the plan counted RGB as grey (all four pictures kept, at every step) and packed at level 9.
import { describe, expect, it } from 'vitest';
import { pixelWorkBudget, shrinkToBytes, type Trace } from '../../src/engines/tools/compress-to-target';
import { allTools } from './engine-loads-helpers';
import { judged, pdfWith, rgbPicture, twoValuedRgb } from './packing-helpers';

const sides = [3300, 3300, 2400, 1700];
const file = (zeros: boolean) => pdfWith(sides.map((side, at) => rgbPicture(side, zeros ? new Uint8Array(side * side * 3) : twoValuedRgb(side, 40 + at))));
const job = (bytes: Uint8Array) => shrinkToBytes(bytes, 20_000, [], allTools, () => {});

describe('Compress to a target size on RGB lossless pictures filling its plan', { timeout: 900_000 }, () => {
  const crafted = file(false);
  const reference = file(true);
  let planned: Trace['plan'] = null;

  it('plans over 90% of its budget, at steps 1, 4 and 7, leaving the smallest picture alone', async () => {
    // A plan only: the stand-in steps do no pixel work.
    const traced = await shrinkToBytes(crafted, 20_000, [], allTools, () => {}, { lossless: { decode: () => undefined, encode: () => new Uint8Array(0) } as never });
    planned = traced.plan;
    expect(planned!.steps).toEqual([0, 3, 6]);
    expect(planned!.kept).toHaveLength(3);
    expect(planned!.work).toBeGreaterThan(0.9 * pixelWorkBudget);
    expect(planned!.work).toBeLessThanOrEqual(pixelWorkBudget);
  });

  it('ends within its same-run bound and under 30 s', async () => {
    // The work term: the plan's work times the time one unit took on one slow picture alone, in this run.
    const work = async () => {
      const one = pdfWith([rgbPicture(3300, twoValuedRgb(3300, 40))]);
      const start = performance.now();
      const traced = await job(one);
      return ((performance.now() - start) / traced.plan!.work) * planned!.work;
    };
    await judged('compress-to-target RGB lossless pictures', job, crafted, reference, { work });
  });
});
