// How a pick of many files is listed without blocking the page (add-heic-webp-tiff-to-pdf, design decision 17),
// as plain functions `useToolRun` calls: each file's first bytes are read in order, in slices that pause for the
// event loop once they have used a few milliseconds, and the accepted files are listed in batches of rows, each its
// own commit, with a pause between batches. Both stop as soon as the pick is no longer live (Start again, Remove or
// a newer pick), and a newer pick on a tool that takes several files carries the files not yet listed.

/** How long a slice of first-bytes reads may run before it pauses for the event loop, in milliseconds. */
export const sliceMs = 8;

/** How many rows are listed in one commit. */
export const rowBatch = 20;

/** The clock and the pause, so a test can drive them. */
export type Pace = { now(): number; pause(): Promise<void> };

/** The browser's clock, and a pause of one macrotask, so the page can draw and take input between slices. */
export const browserPace: Pace = {
  now: () => performance.now(),
  pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
};

/**
 * Reads each file's first bytes with `read`, one at a time and in order, pausing whenever a slice has used `sliceMs`.
 * Gives the heads in the files' order, or undefined as soon as `live()` is false (checked after each read and pause).
 */
export async function readHeads<F>(files: readonly F[], read: (file: F) => Promise<Uint8Array>, live: () => boolean, pace: Pace): Promise<Uint8Array[] | undefined> {
  const heads: Uint8Array[] = [];
  let sliceStart = pace.now();
  for (let index = 0; index < files.length; index++) {
    if (index > 0 && pace.now() - sliceStart >= sliceMs) {
      await pace.pause();
      if (!live()) return undefined;
      sliceStart = pace.now();
    }
    heads.push(await read(files[index]!));
    if (!live()) return undefined;
  }
  return heads;
}

/**
 * Hands `items` to `commit` in order, `rowBatch` at a time, pausing between batches and not after the last.
 * Stops once `live()` is false; gives how many items were handed.
 */
export async function commitInBatches<T>(items: readonly T[], commit: (batch: readonly T[]) => void, live: () => boolean, pace: Pace): Promise<number> {
  let listed = 0;
  while (listed < items.length) {
    if (listed > 0) {
      await pace.pause();
      if (!live()) break;
    }
    const batch = items.slice(listed, listed + rowBatch);
    commit(batch);
    listed += batch.length;
    if (!live()) break;
  }
  return listed;
}

/** What a newer pick takes over from one still listing: on a tool that takes several files, its files not yet listed, in order. */
export function carriedFiles<F>(files: readonly F[], listed: ReadonlySet<F>, multiple: boolean): F[] {
  return multiple ? files.filter((file) => !listed.has(file)) : [];
}

/**
 * Runs `steps` to its end, after one pause, in slices that pause for the event loop once a slice has used `sliceMs`, so long work on the
 * page (a form's outcome check and its preparation, Fill a form's task 6.3) never blocks for one long task. Gives what
 * the steps return, or undefined once `live` says the work is no longer wanted.
 */
export async function runInSlices<T>(steps: Generator<void, T, void>, pace: Pace, live: () => boolean = () => true): Promise<T | undefined> {
  // A pause first, so the task that asked (a worker's message, whose own receiving can be long) ends before any step.
  await pace.pause();
  if (!live()) return undefined;
  let sliceStart = pace.now();
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    if (pace.now() - sliceStart >= sliceMs) {
      await pace.pause();
      if (!live()) return undefined;
      sliceStart = pace.now();
    }
  }
}

/** Runs `steps` to its end in one go: the same work, off the page or in a test. */
export function runAtOnce<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}
