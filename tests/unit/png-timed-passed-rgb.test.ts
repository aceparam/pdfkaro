// bound-png-embedding, task 3.4 (design decision 10, Build decision 15): two 6,000² RGB PNGs of identical two-valued rows,
// passed through as stored (decision 2): no decode and no packing at all.
// Judged against a reference job of the same files with every sample zero, in the same test, under the ceiling of 30 s
// plus 0.11 s for each MB of PNG data past 8 MiB. Failing first: `main` decoded both and packed them with pdf-lib at
// level 6, about 40 s.
import { describe, expect, it } from 'vitest';
import { run } from '../../src/engines/tools/images-to-pdf';
import { allTools } from './engine-loads-helpers';
import { shapePng } from './png-shapes';
import { judgedPng, tally } from './png-timed-helpers';

describe('Image to PDF on two passed-through RGB PNGs of two-valued rows', { timeout: 900_000 }, () => {
  it('converts them within the same-run bound', async () => {
    const crafted = [shapePng('two-valued RGB', 6000), shapePng('two-valued RGB', 6000, 6000, false, 12)];
    const reference = crafted.map(() => shapePng('two-valued RGB', 6000, 6000, true));
    const { units, charged } = tally(crafted);
    const job = (files: Uint8Array[]) => async () => {
      const [output] = await run(files.map((file) => file.slice()), {}, () => {}, allTools);
      expect(output!.length).toBeGreaterThan(0);
    };
    await judgedPng('Image to PDF, two passed-through RGB PNGs', job(crafted), job(reference), units, charged);
  });
});
