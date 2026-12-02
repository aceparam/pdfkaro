// Running a list of steps (a generator that yields between pieces of work) to its end in one go: the worker's form
// check, the reducer's form preparation and the tests. A plain module with no imports, so the worker's bundle never
// brings the page's slice pacing (listing.ts) with it; the page runs the same steps in slices with `runInSlices`.

/** Runs `steps` to its end in one go and gives what they return. */
export function drainSteps<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}
