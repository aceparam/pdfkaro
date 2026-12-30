// The lines two texts do not share, for Compare two PDFs (add-text-tools, design decision 3). Each text is a list of
// numbers, one a line, equal when the lines are equal. Gives the smallest runs it can find that must be taken out of
// the first and put into the second.
//
// Bounded whatever the texts hold: no recursion, one work count shared by every step, and a limit on how far apart two
// runs may be before they are given whole. Lines that appear once in each text are matched first ("patience"), which
// copes with an inserted page; the runs between them go through Myers' greedy search, up to `maxEdits` edits.

/** A run of lines `[from, to)` in each text that the other does not have at that place. */
export type Hunk = { aFrom: number; aTo: number; bFrom: number; bTo: number };
export type Diff = { hunks: Hunk[]; /** Whether some run was given whole because comparing it took too much work. */ rough: boolean };

export type DiffLimits = { edits: number; work: number };
/** The most edits looked for in one run (its table is this squared over two numbers of 4 bytes: 8 MB). */
export const maxEdits = 2_000;
/** The most steps in all: a few seconds. */
export const maxDiffWork = 400_000_000;

/** The longest rising run of `values`, as their places, in n log n. */
function longestRising(values: readonly number[]): number[] {
  const ends: number[] = [];
  const before = new Int32Array(values.length);
  for (let at = 0; at < values.length; at++) {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[ends[middle]!]! < values[at]!) low = middle + 1;
      else high = middle;
    }
    before[at] = low > 0 ? ends[low - 1]! : -1;
    ends[low] = at;
  }
  const places: number[] = [];
  for (let at = ends.length > 0 ? ends[ends.length - 1]! : -1; at >= 0; at = before[at]!) places.push(at);
  return places.reverse();
}

export function diffLines(a: Uint32Array, b: Uint32Array, kinds: number, limits: Partial<DiffLimits> = {}): Diff {
  const { edits, work } = { edits: maxEdits, work: maxDiffWork, ...limits };
  const hunks: Hunk[] = [];
  let rough = false;
  let left = work;
  // For each line kind, how often it is in the run looked at, and where; cleared after each run by walking it again.
  const inA = new Uint32Array(kinds);
  const inB = new Uint32Array(kinds);
  const whereB = new Uint32Array(kinds);

  /** Myers' greedy search over one run: its hunks, or undefined when they are too far apart or the work runs out. */
  const greedy = ({ aFrom, aTo, bFrom, bTo }: Hunk): Hunk[] | undefined => {
    const [n, m] = [aTo - aFrom, bTo - bFrom];
    const most = Math.min(n + m, edits);
    const reach = new Int32Array(2 * most + 3);
    const middle = most + 1;
    const trail: Int32Array[] = [];
    for (let d = 0; d <= most; d++) {
      // The furthest places after d - 1 edits, kept so the way back can be walked.
      trail.push(reach.slice(middle - d, middle + d + 1));
      left -= 2 * d + 1;
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && reach[middle + k - 1]! < reach[middle + k + 1]!) ? reach[middle + k + 1]! : reach[middle + k - 1]! + 1;
        let y = x - k;
        const start = x;
        while (x < n && y < m && a[aFrom + x] === b[bFrom + y]) {
          x++;
          y++;
        }
        left -= x - start;
        reach[middle + k] = x;
        if (x >= n && y >= m) return back(trail, d, n, m, aFrom, bFrom);
      }
      if (left < 0) return undefined;
    }
    return undefined;
  };

  /** Walks the search back from its end, giving its edits joined into runs, first to last. */
  const back = (trail: Int32Array[], edited: number, n: number, m: number, aFrom: number, bFrom: number): Hunk[] => {
    const found: Hunk[] = [];
    let [x, y] = [n, m];
    for (let d = edited; d > 0; d--) {
      const row = trail[d]!;
      // `row` holds the places from -d to d, as they were after d - 1 edits.
      const at = (k: number) => row[k + d]!;
      const k = x - y;
      const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
      const beforeX = down ? at(k + 1) : at(k - 1);
      const beforeY = beforeX - (down ? k + 1 : k - 1);
      const [toX, toY] = down ? [beforeX, beforeY + 1] : [beforeX + 1, beforeY];
      const last = found.at(-1);
      // Next to the edit found before it, with no shared line between: one run.
      if (last && last.aFrom === aFrom + toX && last.bFrom === bFrom + toY) {
        last.aFrom = aFrom + beforeX;
        last.bFrom = bFrom + beforeY;
      } else found.push({ aFrom: aFrom + beforeX, aTo: aFrom + toX, bFrom: bFrom + beforeY, bTo: bFrom + toY });
      [x, y] = [beforeX, beforeY];
    }
    return found.reverse();
  };

  const waiting: Hunk[] = [{ aFrom: 0, aTo: a.length, bFrom: 0, bTo: b.length }];
  for (let run = waiting.pop(); run; run = waiting.pop()) {
    let { aFrom, aTo, bFrom, bTo } = run;
    left -= 1;
    while (aFrom < aTo && bFrom < bTo && a[aFrom] === b[bFrom]) {
      aFrom++;
      bFrom++;
    }
    while (aFrom < aTo && bFrom < bTo && a[aTo - 1] === b[bTo - 1]) {
      aTo--;
      bTo--;
    }
    if (aFrom === aTo && bFrom === bTo) continue;
    const whole = { aFrom, aTo, bFrom, bTo };
    if (aFrom === aTo || bFrom === bTo) {
      hunks.push(whole);
      continue;
    }
    left -= 4 * (aTo - aFrom + bTo - bFrom);
    if (left < 0) {
      rough = true;
      hunks.push(whole);
      continue;
    }
    for (let at = aFrom; at < aTo; at++) inA[a[at]!]! += 1;
    for (let at = bFrom; at < bTo; at++) {
      inB[b[at]!]! += 1;
      whereB[b[at]!] = at;
    }
    const onceA: number[] = [];
    const onceB: number[] = [];
    for (let at = aFrom; at < aTo; at++) {
      const kind = a[at]!;
      if (inA[kind] !== 1 || inB[kind] !== 1) continue;
      onceA.push(at);
      onceB.push(whereB[kind]!);
    }
    for (let at = aFrom; at < aTo; at++) inA[a[at]!] = 0;
    for (let at = bFrom; at < bTo; at++) inB[b[at]!] = 0;
    const anchors = longestRising(onceB);
    if (anchors.length > 0) {
      let [fromA, fromB] = [aFrom, bFrom];
      for (const anchor of anchors) {
        waiting.push({ aFrom: fromA, aTo: onceA[anchor]!, bFrom: fromB, bTo: onceB[anchor]! });
        [fromA, fromB] = [onceA[anchor]! + 1, onceB[anchor]! + 1];
      }
      waiting.push({ aFrom: fromA, aTo, bFrom: fromB, bTo });
      continue;
    }
    const found = greedy(whole);
    if (found) for (const hunk of found) hunks.push(hunk);
    else {
      rough = true;
      hunks.push(whole);
    }
  }
  hunks.sort((one, other) => one.aFrom - other.aFrom || one.bFrom - other.bFrom);
  return { hunks, rough };
}
