// The shared decoding budget of a job (WebP and TIFF to PDF, add-heic-webp-tiff-to-pdf design decision 9; the owner's
// limits of 30 Nov 2026). Each file's reading tells its own cost; this adds the listed files' costs up in list order,
// on every add, remove, "Leave this file out" and reorder, so a file over the budget only because of others becomes
// ready again once it fits, with no new reading and no state in the engine. A plain function, also read by the
// engine, which checks the total again before a job decodes anything.

import type { FileCost } from '../engines/types';

/** The most decoding work one job may do, read-time checks included: 2 GiB. */
export const workBudget = 2 * 1024 * 1024 * 1024;
/**
 * What each byte our own deflate packs is charged against `workBudget`, beside the decoding before it
 * (bound-fflate-packing, design decision 6). WebP and TIFF to PDF and Extract images pack at level 1; on the slowest
 * shape measured in Node (two-valued rows repeating every 32,000 bytes, which a file holds in little) a job of 500 MiB
 * unpacked and packed took about 22 s, so at this weight a job at the whole budget packs at most 2 GiB / 5 of Deflate
 * data (2 GiB / 4 of other data) and ends in about 17 s.
 */
export const packWeight = 3;
/** The most pictures the browser may decode for one job (JPEG strips and tiles). */
export const decodeBudget = 10_000;
/** The most pixels a picture the browser must decode may have (the owner's limit of 30 Nov 2026). */
export const pixelBudget = 100_000_000;

/** Whether a cost alone fits the budget. */
export function fitsBudget(cost: FileCost, limits: { work: number; decodes: number } = { work: workBudget, decodes: decodeBudget }): boolean {
  return cost.work <= limits.work && cost.decodes <= limits.decodes;
}

/**
 * The listed files over the shared budget: in list order, a ready file with a cost that would push the running
 * totals past either limit is over, and is left out of the totals, so later files are measured against what is left.
 */
export function overSharedBudget(
  files: readonly { id: string; status: string; cost?: FileCost }[],
  limits: { work: number; decodes: number } = { work: workBudget, decodes: decodeBudget },
): Set<string> {
  const over = new Set<string>();
  let work = 0;
  let decodes = 0;
  for (const file of files) {
    if (file.status !== 'ready' || !file.cost) continue;
    if (work + file.cost.work > limits.work || decodes + file.cost.decodes > limits.decodes) {
      over.add(file.id);
      continue;
    }
    work += file.cost.work;
    decodes += file.cost.decodes;
  }
  return over;
}
