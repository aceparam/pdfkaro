// bound-qpdf-packing, task 3.1 (design decision 7, with the build decisions of 18 Dec 2026): Compress PDF and Compress to a target size on 240 MiB of a slow repeat behind
// /FlateDecode, timed against a
// same-run reference, the same file with its crafted data replaced by data of the same size that packs quickly. A job
// passes within 1.5 × its reference, plus the level-6 time of the bytes it was granted, plus the level-1 time of the
// data its ungranted writes pack, both timed in the same run, plus 2 s, shortest of two rounds, and under 30 s in Node
// (`judged` in packing-helpers.ts). One shape a file, so Vitest runs them side by side.
// Failing first: against an unbounded level-6 final write (the stage 1 plan), Compress PDF took about 62 s.
import { describe, expect, it } from 'vitest';
import { OutputLimit } from '../../src/engines/qpdf';
import { run as compress } from '../../src/engines/tools/compress-pdf';
import { shrinkToBytes } from '../../src/engines/tools/compress-to-target';
import { flateForm, judged, mib, noOptions, packingTools, quickData, slowData } from './packing-helpers';
import { allTools } from './engine-loads-helpers';

describe('Compress PDF and Compress to a target size on 240 MiB of the slow repeat behind /FlateDecode', { timeout: 600_000 }, () => {
  // The data the ungranted final write packs at level 1, for the bound's level-1 term (build decision 2).
  const data = slowData(240 * mib);
  const crafted = flateForm(data);
  const reference = flateForm(quickData(240 * mib));

  it('the file is small, and the final write is refused a grant', async () => {
    expect(crafted.length).toBeLessThan(1_500_000);
    const watched = packingTools();
    await compress([crafted.slice()], noOptions, () => {}, watched.tools);
    expect(watched.writes()).toBe(1);
    expect(watched.grantedWrites()).toBe(0);
  });

  it('Compress PDF ends within its same-run bound', async () => {
    await judged('compress-pdf 240 MiB', (file) => compress([file], noOptions, () => {}, allTools), crafted, reference, data);
  });

  // Build decision 3: at level 1 the first write passes its cap (2 × input + 16 MiB), so the crafted file stops with the
  // output-limit words, within the bound; the reference runs to its end.
  it('Compress to a target size stops with output-limit within its same-run bound, with no write granted', async () => {
    const watched = packingTools();
    await expect(shrinkToBytes(crafted.slice(), 100_000, [], watched.tools, () => {})).rejects.toBeInstanceOf(OutputLimit);
    expect(watched.grantedWrites()).toBe(0);
    let stopped = 0;
    const job = async (file: Uint8Array) => {
      try {
        return await shrinkToBytes(file, 100_000, [], allTools, () => {});
      } catch (error) {
        if (!(error instanceof OutputLimit) || file.length !== crafted.length) throw error;
        stopped += 1;
        return undefined;
      }
    };
    await judged('compress-to-target 240 MiB', job, crafted, reference, data);
    expect(stopped).toBe(2);
  });
});
