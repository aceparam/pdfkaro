// bound-fflate-packing, task 3.5 (design decisions 4 and 7): Compress to a target size on the 8 slow lossless pictures
// of packing-timed-lossless-compress.test.ts (without its pictures of zeros, which only Compress PDF's lossless work
// budget needs), with a target neither it nor its reference can reach (the reference is under 100 KB), so it measures every step and makes its
// writes, timed against the same reference and judged by the same bound (the work term is Compress PDF's lossless
// budget for this file's size, `losslessBudgetFor`, times the measured cost of a unit of lossless work; this tool's own
// plan bounds its lossless work by pixels and components).
// Failing first: on `main` (level 9 for every measured and written size) the 8 slow pictures alone ran past 240 s
// and were stopped.
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { losslessBudgetFor, losslessWork, shrinkLossless, type Candidate } from '../../src/engines/shrink';
import { shrinkToBytes } from '../../src/engines/tools/compress-to-target';
import { allTools } from './engine-loads-helpers';
import { greyPicture, judged, losslessPictures, twoValuedBlocks } from './packing-helpers';

const limit = 1650;
const candidate: Candidate = { kind: 'lossless', width: 3300, height: 3300, components: 1, deviceGray: true, predictor: false };

function workMs(budget: number): number {
  const { data } = greyPicture(3300, twoValuedBlocks(3300, 100));
  const start = performance.now();
  const replaced = shrinkLossless(data, { '/Width': 3300, '/Height': 3300 }, candidate, limit, { Deflate, Inflate });
  const took = performance.now() - start;
  if (!replaced) throw new Error('The slow picture was not redone.');
  return (took / losslessWork(candidate, limit)) * budget;
}

describe('Compress to a target size on lossless pictures it cannot bring to the target', { timeout: 900_000 }, () => {
  const crafted = losslessPictures(8, 0);
  const reference = losslessPictures(8, 0, true);

  it('the reference is over the target too, so it runs every step', () => {
    expect(reference.length).toBeGreaterThan(20_000);
  });

  it('ends within its same-run bound, each slow picture under one deflate grant for all its encodes', async () => {
    const job = (file: Uint8Array) => shrinkToBytes(file, 20_000, [], allTools, () => {});
    const rounds = await judged('compress-to-target lossless pictures', job, crafted, reference, { work: () => workMs(losslessBudgetFor(crafted.length)) });
    for (const each of rounds) {
      expect(each.deflateGrants.length).toBeGreaterThan(0);
      // One grant a picture at most: each covers every encode it may make.
      expect(each.deflateGrants.length).toBeLessThanOrEqual(8);
    }
  });
});
