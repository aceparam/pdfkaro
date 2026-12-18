// bound-qpdf-packing, task 3.1 (design decision 7, with the build decisions of 18 Dec 2026): Compress PDF on an 8 MiB stored stream of two letters, timed against a
// same-run reference, the same file with its crafted data replaced by data of the same size that packs quickly. A job
// passes within 1.5 × its reference, plus the level-6 time of the bytes it was granted, plus the level-1 time of the
// data its ungranted writes pack, both timed in the same run, plus 2 s, shortest of two rounds, and under 30 s in Node
// (`judged` in packing-helpers.ts). One shape a file, so Vitest runs them side by side.
// Failing first: against `main`'s packing.
import { describe, expect, it } from 'vitest';
import { run as compress } from '../../src/engines/tools/compress-pdf';
import { judged, mib, noOptions, packingTools, quickData, storedForm, twoLetters } from './packing-helpers';
import { allTools } from './engine-loads-helpers';

describe('Compress PDF on an 8 MiB stored stream of two letters', { timeout: 600_000 }, () => {
  const crafted = storedForm(twoLetters(8 * mib));
  const reference = storedForm(quickData(8 * mib));

  it('the final write holds a grant, and ends within its same-run bound', async () => {
    const watched = packingTools();
    await compress([crafted.slice()], noOptions, () => {}, watched.tools);
    expect(watched.grantedWrites()).toBe(1);
    await judged('compress-pdf 8 MiB stored', (file) => compress([file], noOptions, () => {}, allTools), crafted, reference);
  });
});
