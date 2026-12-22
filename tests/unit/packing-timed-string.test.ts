// bound-qpdf-packing, task 3.1 (design decision 7, with the build decisions of 18 Dec 2026): Rotate PDF on a long string inside an object stream, timed against a
// same-run reference, the same file with its crafted data replaced by data of the same size that packs quickly. A job
// passes within 1.5 × its reference, plus the level-6 time of the bytes it was granted, plus the level-1 time of the
// data its ungranted writes pack, both timed in the same run, plus 2 s, shortest of two rounds, and under 30 s in Node
// (`judged` in packing-helpers.ts). One shape a file, so Vitest runs them side by side.
// Not failing first (build decision 4): the string is charged within the allowance and packs at level 6, as on `main`.
// Rotate PDF only: Add page numbers' `writePageUpdate` charge is pinned by argument capture in packing-guard.test.ts.
import { describe, expect, it } from 'vitest';
import { PackAllowance } from '../../src/engines/pack';
import { run as rotate } from '../../src/engines/tools/rotate-pdf';
import { judged, mib, packingTools, slowData, stringInObjectStream } from './packing-helpers';
import { allTools } from './engine-loads-helpers';

const stringMib = 8;
const size = stringMib * mib;

describe(`a ${stringMib} MiB string inside an object stream`, { timeout: 600_000 }, () => {
  it('Rotate PDF packs it at level 6 only within the allowance, within its same-run bound', async () => {
    const data = slowData(size);
    const crafted = await stringInObjectStream(data);
    // The reference is a string of the letter `a`, so qpdf does not write it as hex (build decision 5).
    const reference = await stringInObjectStream(Buffer.alloc(size, 97));
    expect(crafted.length).toBeLessThan(200_000);
    const turn = (file: Uint8Array, tools = allTools) => rotate([file], { turns: { all: 1, pages: [] }, passwords: [] } as never, () => {}, tools);
    const watched = packingTools();
    await turn(crafted.slice(), watched.tools);
    expect(watched.grantedWrites()).toBeGreaterThan(0);
    const rounds = await judged(`rotate-pdf ${stringMib} MiB string`, (file) => turn(file), crafted, reference, data);
    for (const { grants } of rounds) {
      const sum = grants.reduce((total, bytes) => total + bytes, 0);
      // The string is granted, and every grant fits the job's one allowance.
      expect(sum).toBeGreaterThanOrEqual(size);
      expect(sum).toBeLessThanOrEqual(new PackAllowance(crafted.length).left);
    }
  });
});
