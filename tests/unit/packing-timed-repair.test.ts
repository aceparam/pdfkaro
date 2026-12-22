// bound-qpdf-packing, task 3.1 (design decision 7, with the build decisions of 18 Dec 2026): Repair PDF's sweep write, with recovered unfiltered data at its kept budget, timed against a
// same-run reference, the same file with its crafted data replaced by data of the same size that packs quickly. A job
// passes within 1.5 × its reference, plus the level-6 time of the bytes it was granted, plus the level-1 time of the
// data its ungranted writes pack, both timed in the same run, plus 2 s, shortest of two rounds, and under 30 s in Node
// (`judged` in packing-helpers.ts). One shape a file, so Vitest runs them side by side.
// Not failing first (build decision 4): the sweep is charged within the allowance and packs at level 6, as on `main`.
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { run as repair } from '../../src/engines/tools/repair-pdf';
import { judged, mib, noOptions, packingTools, quickData, slowData } from './packing-helpers';
import { allTools } from './engine-loads-helpers';
import { hostile, latin1 } from './repair-helpers';

describe("Repair PDF's sweep write, with recovered unfiltered data at its kept budget", { timeout: 600_000 }, () => {
  // One picture unpacking to 18 MiB, cut 64 bytes short, beside 1.5 MB of padding so the kept budget (2 × the plain
  // copy + 16 MiB) holds what it recovers: the sweep keeps it unfiltered, and its write packs it.
  const zlib = (data: Uint8Array) => deflateSync(data, { level: 9 });
  const make = (data: Uint8Array) => hostile.cutPictures(latin1(new Uint8Array(zlib(data))), 1, data.length, true, 1_500_000);

  it('ends within its same-run bound', async () => {
    const crafted = make(slowData(18 * mib));
    const reference = make(quickData(18 * mib));
    const watched = packingTools();
    const [out] = await repair([crafted.slice()], noOptions, () => {}, watched.tools);
    expect(out).toBeDefined();
    // The sweep write held a grant for what it recovered.
    const sweep = watched.calls.find(({ args }) => args.includes('--update-from-json=/update.json') && args.at(-1) === '/out.pdf');
    expect(sweep?.given).toBe(true);
    await judged('repair-pdf sweep 18 MiB', (file) => repair([file], noOptions, () => {}, allTools), crafted, reference);
  });
});
