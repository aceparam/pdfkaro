// bound-fflate-packing, task 3.5 (design decisions 6 and 7): Compress PDF on lossless pictures that scale to data our
// deflate packs slowest (0 and 255 at random), and on pictures of zeros past its lossless work budget, timed against a
// same-run reference: the same file with the slow pictures replaced by zeros of the same size. A job passes within
// 1.5 × its reference, plus the level-6 time of what its qpdf and deflate grants allow, plus the budget times the
// measured cost of a unit of lossless work on the slow pictures, plus 2 s (no free level-1 term), shortest of two
// rounds, and under 30 s in Node (`judged` in packing-helpers.ts).
// Failing first: on `main` (level 9 for every lossless picture, no budget) the 8 slow pictures alone took 129.3 s.
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { losslessWork, losslessWorkBudget, shrinkLossless, type Candidate } from '../../src/engines/shrink';
import { run as compress } from '../../src/engines/tools/compress-pdf';
import { allTools } from './engine-loads-helpers';
import { qpdfOn } from './stamp-helpers';
import { greyPicture, judged, losslessPictures, noOptions, twoValuedBlocks } from './packing-helpers';

// A Letter page's longer side at 150 ppi: what Compress PDF scales a picture to.
const limit = 1650;
const candidate: Candidate = { kind: 'lossless', width: 3300, height: 3300, components: 1, deviceGray: true, predictor: false };

/** The work term: the budget times the time a unit of lossless work took on one slow picture, at level 1, in this run. */
function workMs(): number {
  const { data } = greyPicture(3300, twoValuedBlocks(3300, 100));
  const start = performance.now();
  const replaced = shrinkLossless(data, { '/Width': 3300, '/Height': 3300 }, candidate, limit, { Deflate, Inflate });
  const took = performance.now() - start;
  if (!replaced) throw new Error('The slow picture was not redone.');
  return (took / losslessWork(candidate, limit)) * losslessWorkBudget;
}

describe('Compress PDF on lossless pictures past its lossless work budget', { timeout: 600_000 }, () => {
  // 8 slow pictures (largest work first, all within the budget), then 30 of zeros, of which the last pass it.
  const crafted = losslessPictures(8, 30);
  const reference = losslessPictures(8, 30, true);

  it('the file is a few MB, its slow pictures are within the budget and the last of zeros past it', () => {
    expect(crafted.length).toBeLessThan(5_000_000);
    const slow = losslessWork(candidate, limit);
    const zeros = losslessWork({ ...candidate, width: 3000, height: 3000 }, limit);
    expect(8 * slow).toBeLessThan(losslessWorkBudget);
    expect(8 * slow + 30 * zeros).toBeGreaterThan(losslessWorkBudget);
  });

  it('ends within its same-run bound, with the slow pictures packed under deflate grants and the note that some parts were left', async () => {
    let kept = 0;
    const outputs: Uint8Array[] = [];
    const job = async (file: Uint8Array) => {
      const signals: string[] = [];
      const output = await compress([file], noOptions, (progress) => signals.push(progress.stage), allTools);
      if (signals.includes('kept')) kept += 1;
      outputs.push(...output);
      return output;
    };
    const rounds = await judged('compress-pdf lossless pictures', job, crafted, reference, { work: workMs });
    // Both rounds: the crafted file and its reference, each past the budget.
    expect(kept).toBe(4);
    // Any file given passes qpdf's check. (The crafted file gives none: written again, it is no smaller; record.md.)
    for (const output of outputs) expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    // The slow pictures come first and each is granted level 6 for its scaled size, while the allowance lasts.
    for (const each of rounds) {
      expect(each.deflateGrants.length).toBeGreaterThan(0);
      expect(each.deflateGrants[0]).toBe(1650 * 1650);
    }
  });
});
