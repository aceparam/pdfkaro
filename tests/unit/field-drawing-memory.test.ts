// The form tools' reads and jobs on drawings qpdf would unpack whole (fix-field-drawing-reads, task 1.3): a field drawing
// that unpacks to 1 GiB and a predictor asking for rows of 500,000,000 columns. Vitest runs each test file in its own
// process, so this file's peak memory (maxRSS) is these cases' own: it is a high-water mark, so a case that passes the
// bound either raises the peak itself or follows a case that already did and failed.
// Measured on 3d0fb90 for the record: Fill a form's read of the bomb 1.94 s at 1,164 MB and its job 3.45 s at
// 1,239 MB; Flatten PDF's read of the bomb asked to be drawn 1.79 s at 1,160 MB; the huge-row shape (stage 1, security)
// 1.64 GB for Fill a form's read, 2.55 GB with its job, and 1.92 GB for Flatten PDF's job.

import { beforeAll, describe, expect, it } from 'vitest';
import * as fill from '../../src/engines/tools/fill-pdf-form';
import * as flatten from '../../src/engines/tools/flatten-pdf';
import type { FormField } from '../../src/engines/types';
import { fixture, tools } from './fill-helpers';
import { drawingBombForm, predictorForm } from './flatten-files';

const MiB = 1024 * 1024;
/** How much one case may raise the process's peak memory above where it stood after the warm-up. */
const allowedGrowth = 150 * MiB;
const peak = () => process.resourceUsage().maxRSS * 1024;
let baseline = 0;

/** Runs a step, giving its outcome (or error), its time, and how far the peak rose above the baseline. */
async function measured<T>(step: () => Promise<T>): Promise<{ result: T | Error; seconds: number; growth: number }> {
  const started = performance.now();
  let result: T | Error;
  try {
    result = await step();
  } catch (error) {
    result = error as Error;
  }
  return { result, seconds: (performance.now() - started) / 1000, growth: peak() - baseline };
}

async function fillRead(bytes: Uint8Array) {
  const outcome = await fill.inspect(bytes, undefined, tools);
  return outcome as { kind: string; fields?: FormField[]; formKey?: string };
}

describe('field drawings that would make qpdf unpack them whole', { timeout: 300_000 }, () => {
  const bomb = drawingBombForm(1024 * MiB);
  const bombDrawn = drawingBombForm(1024 * MiB, { need: true, value: true });
  const huge = predictorForm('huge');
  const hugeDrawn = predictorForm('huge', { need: true, value: true });

  beforeAll(async () => {
    // Warm up both engines and qpdf on an ordinary form, so the baseline holds what every read holds.
    await fill.inspect(fixture('form.pdf'), undefined, tools);
    await flatten.inspect(fixture('form.pdf'), undefined, tools);
    baseline = peak();
  });

  // Since fix-filter-chains, every tool's reading turns away a predictor row past 4 MiB as too many parts to check,
  // so the 500,000,000-column form no longer reaches Fill a form's own field rules.
  it('Fill a form: a predictor asking for rows of 500,000,000 columns is turned away at reading as too many parts, small', async () => {
    const read = await measured(() => fillRead(huge));
    expect(read.result).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    expect(read.growth, 'read').toBeLessThan(allowedGrowth);
    expect(read.seconds, 'read').toBeLessThan(2);
    // A job given the file straight (Fill a form's job does not read it again) still stays small. Its form key and field
    // count come from a twin of the same two fields' kinds, the drawing-bomb form, read as ready.
    const twin = await fillRead(bomb);
    expect(twin.kind).toBe('ready');
    const job = await measured(() => fill.run([huge], { answers: [[1, 'Hello']], fieldCount: twin.fields!.length, formKey: twin.formKey }, () => {}, tools));
    expect(job.result).not.toBeInstanceOf(Error);
    expect(job.growth, 'job').toBeLessThan(allowedGrowth);
    expect(job.seconds, 'job').toBeLessThan(2);
  });

  for (const [label, bytes] of [['a drawing that unpacks to 1 GiB', bomb]] as const) {
    it(`Fill a form: ${label} leaves its field, and the read and a job filling the other field stay small`, async () => {
      const read = await measured(() => fillRead(bytes));
      expect(read.growth, 'read').toBeLessThan(allowedGrowth);
      expect(read.seconds, 'read').toBeLessThan(2);
      const outcome = read.result as Awaited<ReturnType<typeof fillRead>>;
      expect(outcome.kind).toBe('ready');
      const fields = outcome.fields!;
      expect(fields.map((field) => `${field.label}:${field.kind === 'left' ? field.why : field.kind}`)).toEqual([`${label.includes('1 GiB') ? 'bomb' : 'pred'}:cannot-check`, 'plain:text']);
      const job = await measured(() => fill.run([bytes], { answers: [[1, 'Hello']], fieldCount: fields.length, formKey: outcome.formKey }, () => {}, tools));
      expect(job.result).not.toBeInstanceOf(Error);
      expect(job.growth, 'job').toBeLessThan(allowedGrowth);
      expect(job.seconds, 'job').toBeLessThan(2);
    });
  }

  it('Flatten PDF: a 1 GiB drawing it must measure turns the file away at read time, small', async () => {
    const read = await measured(() => flatten.inspect(bombDrawn, undefined, tools));
    expect(read.result).toEqual({ kind: 'unsupported' });
    expect(read.growth).toBeLessThan(allowedGrowth);
    expect(read.seconds).toBeLessThan(2);
  });

  it('Flatten PDF: a predictor asking for rows of 500,000,000 columns is turned away at reading, and the job refuses it, small', async () => {
    const read = await measured(() => flatten.inspect(hugeDrawn, undefined, tools));
    // Turned away by every tool's reading first, since fix-filter-chains.
    expect(read.result).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    expect(read.growth, 'read').toBeLessThan(allowedGrowth);
    expect(read.seconds, 'read').toBeLessThan(2);
    const job = await measured(() => flatten.run([hugeDrawn], {}, () => {}, tools));
    expect(job.result).toBeInstanceOf(Error);
    expect((job.result as Error).message).toBe(flatten.refusedSentence);
    expect(job.growth, 'job').toBeLessThan(allowedGrowth);
    expect(job.seconds, 'job').toBeLessThan(2);
  });
});
