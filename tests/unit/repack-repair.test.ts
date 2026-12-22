// The re-pack count in Repair PDF (bound-stream-unpacking, task 1.5): a damaged copy of a crafted file, read through
// pdf-lib, is turned away at reading and is too damaged in the job before qpdf is given pdf-lib's bytes; a crafted file
// given straight to the job stops on qpdf's own view before any rewrite; and a slightly damaged Flate array within the
// budget still repairs. Imports nothing from repack.ts, so it runs against main to fail first.

import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { makeInspect, makeRun, RepairFailed } from '../../src/engines/tools/repair-pdf';
import type { EngineTools } from '../../src/engines/types';
import { nodeInflate } from './listing-estimate-helpers';
import { craftedRepack, drawing, flateZeros, metadataFile, once, shapeFile } from './repack-helpers';
import { damagedCopy, qpdfOn, tools as repairTools } from './repair-helpers';
import { recordingTools } from './stamp-helpers';

const packed = { kind: 'unsupported', reason: 'too-many-parts' };
const noProgress = () => undefined;

/** Repair's tools with a recording qpdf and the browser's decompressor, as the worker gives them. */
function recorded(): { tools: EngineTools; calls: string[][][] } {
  const recording = recordingTools();
  return { tools: { ...repairTools, qpdf: recording.tools.qpdf, inflateStream: async () => ({ start: nodeInflate }) }, calls: recording.calls };
}

/** Every qpdf call that rewrote a file: the plain copy of the qpdf route (`--decrypt`) or of pdf-lib's bytes. */
const rewrites = (calls: string[][][]) => calls.flat().filter((args) => args.includes('--object-streams=disable'));

/** The shortest of two timed rounds of `step`, in ms. */
async function shortest(step: () => Promise<unknown>): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 2; round += 1) {
    const begun = performance.now();
    await step().catch(() => undefined);
    best = Math.min(best, performance.now() - begun);
  }
  return best;
}

/** The same-run reference rule (as entries 53 and 54): within 1.5 times the reference plus 200 ms, under a 10 s ceiling. */
async function expectWithinReference(crafted: () => Promise<unknown>, reference: () => Promise<unknown>): Promise<void> {
  const ordinary = await shortest(reference);
  const timed = await shortest(crafted);
  expect(timed).toBeLessThan(10_000);
  expect(timed).toBeLessThanOrEqual(1.5 * ordinary + 200);
}

/** A damaged ordinary file of about the same size: random data under one Flate step, which no write unpacks far. */
const ordinaryDamaged = (size: number) => once(`repair-ordinary ${size}`, () => damagedCopy(shapeFile('/Filter /FlateDecode', randomBytes(Math.max(1, size - 400)))));

const crafted = craftedRepack().filter((shape) => shape.name === '[/FlateDecode]' || shape.name.startsWith('the catalog /Metadata'));

describe('task 1.5: Repair PDF', () => {
  test.each(crafted.map((shape) => [shape.name, shape.bytes] as const))('a damaged copy of %s is turned away through pdf-lib', async (_name, make) => {
    const damaged = once(`damaged ${_name}`, () => damagedCopy(make()));
    // qpdf cannot read the damaged copy, so both steps go the pdf-lib way.
    expect((await qpdfOn(damaged, ['--show-npages'])).code).toBe(2);
    const reading = recorded();
    expect(await makeInspect()(damaged, undefined, reading.tools)).toEqual(packed);
    const job = recorded();
    await expect(makeRun()([damaged], {}, noProgress, job.tools)).rejects.toBeInstanceOf(RepairFailed);
    // qpdf is never given pdf-lib's bytes to write (its default write would unpack the stream).
    expect(rewrites(reading.calls)).toEqual([]);
    expect(rewrites(job.calls)).toEqual([]);
    const reference = ordinaryDamaged(damaged.length);
    expect(await makeInspect()(reference, undefined, recorded().tools)).toMatchObject({ kind: 'ready', pages: 1 });
    await expectWithinReference(
      () => makeRun()([damaged], {}, noProgress, recorded().tools),
      () => makeRun()([reference], {}, noProgress, recorded().tools),
    );
  }, 180_000);

  test.each(crafted.map((shape) => [shape.name, shape.bytes] as const))("%s given straight to the job stops on qpdf's own view", async (_name, make) => {
    const bytes = make();
    expect(await makeInspect()(bytes, undefined, recorded().tools)).toEqual(packed);
    const job = recorded();
    await expect(makeRun()([bytes], {}, noProgress, job.tools)).rejects.toBeInstanceOf(RepairFailed);
    // Judged before the structural check or any rewrite reads a stream.
    expect(rewrites(job.calls)).toEqual([]);
    expect(job.calls.flat().filter((args) => args.includes('--decode-level=none') && args.includes('/dev/null'))).toEqual([]);
  }, 180_000);

  test('a slightly damaged Flate array within the budget still repairs', async () => {
    // A Flate array (counted) whose data is cut short, in a file whose cross-reference is broken: read through pdf-lib,
    // counted by the failure rule (what came out), and repaired.
    const data = deflateSync(drawing, { level: 1 });
    const damaged = damagedCopy(shapeFile('/Filter [/FlateDecode]', data.subarray(0, data.length - 6)));
    const tools = recorded().tools;
    expect(await makeInspect()(damaged, undefined, tools)).toMatchObject({ kind: 'ready', pages: 1 });
    const [out] = await makeRun()([damaged], {}, noProgress, tools);
    expect(out).toBeDefined();
    expect((await qpdfOn(out!, ['--check'])).code).toBe(0);
    // The same on a metadata file within its budget.
    const meta = damagedCopy(metadataFile(flateZeros(1024 * 1024)));
    expect(await makeInspect()(meta, undefined, tools)).toMatchObject({ kind: 'ready', pages: 1 });
    expect((await makeRun()([meta], {}, noProgress, tools)).length).toBe(1);
  }, 60_000);
});
