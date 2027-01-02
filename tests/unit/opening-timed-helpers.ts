// Shared by the opening count's timed tests (bound-object-streams, task 3.4, design decision 9): best-of timings, the
// same-run references the bounds are judged against, and a line for each result in the file named by
// OPENING_TIMED_LOG, or in the run's log when it is `console`, so the figures can be recorded.

import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPdf } from '../../src/engines/inspect';
import { estimateListing } from '../../src/engines/listing-estimate';
import { countFile, openingBudget } from '../../src/engines/opening';
import { plainCopy } from '../../src/engines/plain';
import type { EngineTools } from '../../src/engines/types';
import { allTools } from './engine-loads-helpers';
import { openingTools } from './opening-helpers';
import { makeQpdf } from './stamp-helpers';

/** The shortest of `rounds` runs of `body`, in ms, and its last result. */
export async function best<T>(body: () => Promise<T>, rounds = 2): Promise<{ ms: number; result: T }> {
  let ms = Number.POSITIVE_INFINITY;
  let result: T | undefined;
  for (let round = 0; round < rounds; round++) {
    const started = performance.now();
    result = await body();
    ms = Math.min(ms, performance.now() - started);
  }
  return { ms, result: result! };
}

const text = new Uint8Array(readFileSync(join(__dirname, '../fixtures/text.pdf')));

/** qpdf's `--show-npages` on `text.pdf`, on a fresh instance: the reading's own fixed part. */
export async function npagesOnText(): Promise<number> {
  return (
    await best(async () => {
      const qpdf = await makeQpdf();
      qpdf.write('/in.pdf', text);
      qpdf.call(['--show-npages', '/in.pdf']);
    }, 3)
  ).ms;
}

/** The count alone on `file`, with the worker's tools, best of two. */
export const countAlone = async (file: Uint8Array) => (await best(() => countFile(file, openingTools))).ms;

/** A reading's time and outcome, best of two. */
export const reading = (file: Uint8Array, password?: string, tools: EngineTools = allTools) => best(() => readPdf(file, password, tools));

/** The tools as `main` read with: the early estimate and the re-pack count, but no opening count (no AES step, no count). */
export const withoutCount: EngineTools = (() => {
  // With no `inflateStream` the opening count makes no count (Build decision 2); the estimate and the re-pack count
  // then make none either, so this is `main`'s path less those two, which only make it quicker.
  const rest: EngineTools = { ...allTools };
  delete rest.inflateStream;
  delete rest.decryptAesCbc;
  return rest;
})();

/**
 * `main`'s reading of `file`, timed in this run: the reading with no opening count (`withoutCount`) plus the early
 * estimate it then skips (which `main` ran on files read with no password), best of two.
 */
export async function mainPath(file: Uint8Array, password?: string): Promise<{ ms: number; kind: string }> {
  const read = await reading(file, password, withoutCount);
  const estimate = password === undefined ? (await best(() => estimateListing(file, 64 * 1024 * 1024, openingTools.start))).ms : 0;
  return { ms: read.ms + estimate, kind: read.result.outcome.kind };
}

/** qpdf's own opening of `file`: a plain copy with no opening count (`withoutCount`), once. */
export async function qpdfOpening(file: Uint8Array): Promise<number> {
  return (await best(() => plainCopy(withoutCount, file, undefined), 1)).ms;
}

/** One line of figures, written to OPENING_TIMED_LOG when it is set; `console` prints it in the run's log, unrounded. */
export function record(name: string, figures: Record<string, number | string>): void {
  const file = process.env.OPENING_TIMED_LOG;
  if (!file) return;
  if (file === 'console') {
    console.log(`opening-timed ${JSON.stringify({ name, ...figures })}`);
    return;
  }
  appendFileSync(file, `${name}\t${Object.entries(figures).map(([key, value]) => `${key}=${typeof value === 'number' ? Math.round(value) : value}`).join('\t')}\n`);
}

/** The count's units for `file` and its share of one opening's budget. */
export async function share(file: Uint8Array): Promise<{ units: number; budget: number; share: number }> {
  const answer = await countFile(file, openingTools);
  const budget = openingBudget(file.length);
  const units = answer.kind === 'within' || answer.kind === 'unreadable' ? answer.units : Number.NaN;
  return { units, budget, share: units / budget };
}
