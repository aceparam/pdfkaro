// The timed tests of bound-png-embedding (design decision 10, task 3.4, Build decision 15): each shape's job on the real
// job path (`run` with the real tools), shortest of two rounds, beside a reference job of the same kinds of file with every sample
// zero, run in the same test. The bound is `1.5 × reference + 16 MiB × pdf-lib's worst ms per MiB + units used × the worst
// ms per unit + 2 s`, under a ceiling of 30 s plus 0.11 s for each MB of the job's PNG data past 8 MiB.

import { appendFileSync } from 'node:fs';
import { expect } from 'vitest';
import { pdfLibPacking, steepCap, workLimit } from '../../src/engines/png-image';
import { counted } from '../../src/engines/tools/images-to-pdf';

/** pdf-lib's level-6 packing on two-valued rows, the slowest measured (task 3.3): 210.2 ms a MiB. */
export const pdfLibMsPerMiB = 210.2;
/** The slowest measured job time a unit used, on the level-1 path (task 3.3): 21.9 ns, the interlaced 16-bit RGBA shape. */
export const msPerUnit = 22e-6;
/** The measured rate per unit net of what a copy earns (Build decision 15): 27 ns, so 0.11 s a MB past 8 MiB. */
export const msPerMbPastCap = 110;

/** 30 s, plus 0.11 s for each MB of PNG data past 8 MiB (Build decision 15). */
export function ceilingMs(pngBytes: number): number {
  return 30_000 + (msPerMbPastCap * Math.max(0, pngBytes - steepCap)) / 1e6;
}

/** Units, charged bytes and PNG data of a set of files, counted as Image to PDF counts them. */
export function tally(files: readonly Uint8Array[]): { units: number; charged: number } {
  let units = 0;
  let charged = 0;
  for (const file of files) {
    const each = counted(file);
    if (!each) throw new Error('A file in a timed test could not be counted.');
    units += each.units;
    charged += each.charged;
  }
  return { units, charged };
}

/** The shortest of two runs of `job`. */
export async function shortest(job: () => Promise<unknown>): Promise<number> {
  let best = Infinity;
  for (let round = 0; round < 2; round++) {
    const start = performance.now();
    await job();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

/** Times the crafted job and its reference, and holds the crafted one to the same-run bound and the ceiling. */
export async function judgedPng(name: string, crafted: () => Promise<unknown>, reference: () => Promise<unknown>, units: number, pngBytes: number): Promise<{ job: number; reference: number; bound: number; ceiling: number }> {
  const job = await shortest(crafted);
  const ref = await shortest(reference);
  const bound = 1.5 * ref + (pdfLibPacking / (1024 * 1024)) * pdfLibMsPerMiB + units * msPerUnit + 2_000;
  const ceiling = ceilingMs(pngBytes);
  if (process.env.PNG_TIMED_LOG) appendFileSync(process.env.PNG_TIMED_LOG, `[png] ${name}: job ${Math.round(job)} ms, reference ${Math.round(ref)} ms, bound ${Math.round(bound)} ms, ceiling ${Math.round(ceiling)} ms, units ${(units / 1e6).toFixed(1)} M, PNG data ${(pngBytes / 1e6).toFixed(1)} MB\n`);
  expect(job).toBeLessThan(bound);
  expect(job).toBeLessThan(ceiling);
  return { job, reference: ref, bound, ceiling };
}

/** `given` followed by as many copies of `filler` as the budget takes (`workLimit` of all the charged bytes). */
export function filled(given: readonly Uint8Array[], filler: Uint8Array): Uint8Array[] {
  const files = [...given];
  const one = tally([filler]);
  let { units, charged } = tally(files);
  while (units + one.units <= workLimit(charged + one.charged)) {
    files.push(filler);
    units += one.units;
    charged += one.charged;
  }
  return files;
}
