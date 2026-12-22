// bound-png-embedding, task 3.4 (design decision 10, Build decision 15): 2,000² RGBA PNGs whose rows hold two letters at random,
// as many as the budget takes: about 143.5 MB of PNG data, so its ceiling is about 45 s (Build decision 15).
// Judged against a reference job of the same kinds of file with every sample zero, in the same test, under the ceiling of 30 s
// plus 0.11 s for each MB of PNG data past 8 MiB. Failing first: `main` packed every copy with pdf-lib at level 6, about 3 s a copy.
import { describe, expect, it } from 'vitest';
import { run } from '../../src/engines/tools/images-to-pdf';
import { allTools } from './engine-loads-helpers';
import { shapePng, type ShapeName } from './png-shapes';
import { filled, judgedPng, tally } from './png-timed-helpers';

const shape: ShapeName = 'two letters RGBA';
const side = 2000;

describe('Image to PDF on two-letter RGBA PNGs filled to the budget', { timeout: 900_000 }, () => {
  it('converts the most copies the budget takes, within the same-run bound', async () => {
    const crafted = filled([], shapePng(shape, side));
    // The reference fills the budget with zeros of the same kind and size: zeros pack smaller, so fewer copies fit.
    const reference = filled([], shapePng(shape, side, side, true));
    const { units, charged } = tally(crafted);
    expect(crafted.length).toBeGreaterThan(1);
    const job = (files: Uint8Array[]) => async () => {
      const [output] = await run(files.map((file) => file.slice()), {}, () => {}, allTools);
      expect(output!.length).toBeGreaterThan(0);
    };
    await judgedPng(`Image to PDF on two-letter RGBA PNGs filled to the budget (${crafted.length} copies)`, job(crafted), job(reference), units, charged);
  });
});
