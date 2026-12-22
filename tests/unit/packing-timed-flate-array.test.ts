// bound-qpdf-packing, task 3.1 (design decision 7, with the build decisions of 18 Dec 2026): the plain copy of 200 MiB of a slow repeat behind [/FlateDecode], timed against a
// same-run reference, the same file with its crafted data replaced by data of the same size that packs quickly. A job
// passes within 1.5 × its reference, plus the level-6 time of the bytes it was granted, plus the level-1 time of the
// data its ungranted writes pack, both timed in the same run, plus 2 s, shortest of two rounds, and under 30 s in Node
// (`judged` in packing-helpers.ts). One shape a file, so Vitest runs them side by side.
// Failing first: against `main`'s packing.
import { describe, expect, it } from 'vitest';
import { run as rotate } from '../../src/engines/tools/rotate-pdf';
import { flateForm, judged, mib, packingTools, quickData, slowData } from './packing-helpers';
import { allTools } from './engine-loads-helpers';

describe('the plain copy of 200 MiB of the slow repeat behind [/FlateDecode]', { timeout: 600_000 }, () => {
  const data = slowData(200 * mib);
  const crafted = flateForm(data, true);
  const reference = flateForm(quickData(200 * mib), true);
  const turn = (file: Uint8Array) => rotate([file], { turns: { all: 1, pages: [] }, passwords: [] } as never, () => {}, allTools);

  it('the copy packs at level 1, and Rotate PDF ends within its same-run bound', async () => {
    expect(crafted.length).toBeLessThan(3_500_000);
    const watched = packingTools();
    await rotate([crafted.slice()], { turns: { all: 1, pages: [] }, passwords: [] } as never, () => {}, watched.tools);
    const copy = watched.calls.find(({ args }) => args.includes('/plain.pdf'));
    expect(copy?.args[0]).toBe('--compression-level=1');
    await judged('rotate-pdf 200 MiB [/FlateDecode]', turn, crafted, reference, data);
  });
});
