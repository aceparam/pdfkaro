// Merge PDF's total across files (bound-stream-unpacking, task 1.6, design decision 6): each file is read with its own
// budget, so a merge of 20 files each just within it costs at most 20 times one file's share, plus a same-run margin;
// and the same file one step larger is turned away at reading. Imports nothing from repack.ts, so it runs against main.
// On main the timing half would pass too (each file is unpacked once, so the total is linear there as well); what fails
// first on main is the `past` file, which reads as ready there instead of too many parts.

import { describe, expect, test } from 'vitest';
import { readPdf } from '../../src/engines/inspect';
import { run } from '../../src/engines/tools/merge-pdf';
import type { EngineTools } from '../../src/engines/types';
import { nodeInflate } from './listing-estimate-helpers';
import { flateZeros, shapeFile } from './repack-helpers';
import { tools as repairTools } from './repair-helpers';

// As repack.ts sets them (repeated here so this file runs against main).
const repackBudget = (size: number) => 32 * 1024 * 1024 + 64 * size;
const repackStreamCharge = 4096;
const tools: EngineTools = { qpdf: repairTools.qpdf!, inflateStream: async () => ({ start: nodeInflate }) };
const step = 64 * 1024;

/** A one-page file whose drawing is a Flate array over `unpacked` zeros: qpdf's default write unpacks it. */
const arrayFile = (unpacked: number) => shapeFile('/Filter [/FlateDecode]', flateZeros(unpacked));
const within = (unpacked: number) => unpacked + repackStreamCharge <= repackBudget(arrayFile(unpacked).length);

/** The shortest of two timed rounds of `call`, in ms. */
async function shortest(call: () => Promise<unknown>): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 2; round += 1) {
    const begun = performance.now();
    await call();
    best = Math.min(best, performance.now() - begun);
  }
  return best;
}

describe('task 1.6: Merge PDF across files', () => {
  test('20 files each just within its budget read as ready, and merge within 20 times one file', async () => {
    let unpacked = 32 * 1024 * 1024;
    while (within(unpacked + step)) unpacked += step;
    const file = arrayFile(unpacked);
    const past = arrayFile(unpacked + step);
    expect(within(unpacked)).toBe(true);
    expect((await readPdf(file, undefined, tools)).outcome).toMatchObject({ kind: 'ready', pages: 1 });
    // One step larger is past the file's own budget.
    expect((await readPdf(past, undefined, tools)).outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    const files = Array.from({ length: 20 }, () => file.slice());
    // One file's share: a merge of two, halved.
    const two = await shortest(() => run([file.slice(), file.slice()], {}, () => undefined, tools));
    const twenty = await shortest(() => run(files.map((each) => each.slice()), {}, () => undefined, tools));
    expect(twenty).toBeLessThan(60_000);
    expect(twenty).toBeLessThanOrEqual(1.5 * 10 * two + 200);
  }, 300_000);
});
