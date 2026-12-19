// bound-object-streams, task 3.4 (design decision 9), files at the bound: a dense file of repeated keys built to just
// under one opening's budget, at 64 KB and at 1 MB, and WT0 at its entry cap. One opening (a job's plain copy, its
// count included) under 0.3 s + 3 s per MB in Node. On `main` DICT4 (4 MiB of repeated keys, 6.6 KB) took 6.0 s and
// WT0 3.7 s for `--show-npages` alone.

import { describe, expect, it } from 'vitest';
import { entryCap } from '../../src/engines/opening';
import { plainCopy } from '../../src/engines/plain';
import { allTools } from './engine-loads-helpers';
import { basePlain, buildPdf, MiB, objstm, padding } from './opening-helpers';
import { best, record, share } from './opening-timed-helpers';

/** Repeated keys in one object stream, padded with incompressible bytes to about `size`. */
const dense = (keys: number, size: number) => {
  const pad = padding(Math.max(0, size - 2000));
  return buildPdf({ plain: [...basePlain, pad], streams: [objstm(10, [[11, `<< ${'/a 1 '.repeat(keys)}>>`]])] });
};

/** The most keys whose count stays within one opening's budget, by halving. */
async function justUnder(size: number): Promise<Uint8Array> {
  let low = 1;
  let high = 4_000_000;
  while (high - low > Math.max(1, low >> 9)) {
    const mid = (low + high) >> 1;
    const { units, budget } = await share(dense(mid, size));
    if (Number.isFinite(units) && units <= budget) low = mid;
    else high = mid;
  }
  return dense(low, size);
}

const wt0AtCap = () => {
  const pad: [number, string] = [5, `<< /Length ${MiB} >>\nstream\n${' '.repeat(MiB)}\nendstream`];
  const size = buildPdf({ plain: [...basePlain, pad], packedXref: true }).length;
  return buildPdf({ plain: [...basePlain, pad], freeRows: entryCap(size) - 1000, packedXref: true });
};

describe('one opening of a file at its bound', { timeout: 600_000 }, () => {
  it.each([
    ['dense, 64 KB', () => justUnder(64 * 1024)],
    ['dense, 1 MB', () => justUnder(MiB)],
    ['WT0 at the entry cap', async () => wt0AtCap()],
  ] as const)('%s: one opening within 0.3 s + 3 s per MB', async (name, make) => {
    const file = await make();
    const { units, budget } = await share(file);
    expect(units).toBeLessThanOrEqual(budget);
    const { ms } = await best(() => plainCopy(allTools, file, undefined));
    const limit = 300 + (3000 * file.length) / 1e6;
    record(`bound ${name}`, { bytes: file.length, units, budget, share: (units / budget) * 100, opening: ms, limit });
    expect(ms).toBeLessThan(limit);
  });
});
