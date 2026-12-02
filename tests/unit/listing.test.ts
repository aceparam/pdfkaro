// The shared listing step's rules (add-heic-webp-tiff-to-pdf, design decision 17): first bytes read in order in
// slices that pause for the event loop, rows listed in batches that pause between them, both stopped by the pick's
// token, and what a new pick carries from one still listing.

import { describe, expect, it } from 'vitest';
import { drainSteps as runAtOnce } from '../../src/widget/steps';
import { carriedFiles, commitInBatches, readHeads, rowBatch, runInSlices, sliceMs, type Pace } from '../../src/widget/listing';

/** A clock that moves only when told, and a pause that records itself. */
function fakePace(): Pace & { pauses: number; clock: number; log: string[] } {
  const pace = {
    pauses: 0,
    clock: 0,
    log: [] as string[],
    now: () => pace.clock,
    pause: async () => {
      pace.pauses += 1;
      pace.log.push('pause');
    },
  };
  return pace;
}

describe('readHeads', () => {
  it('reads every file once, in order, and gives the heads in that order', async () => {
    const pace = fakePace();
    const order: number[] = [];
    const heads = await readHeads([1, 2, 3], async (file) => (order.push(file), Uint8Array.of(file)), () => true, pace);
    expect(order).toEqual([1, 2, 3]);
    expect(heads!.map((head) => head[0])).toEqual([1, 2, 3]);
    expect(pace.pauses).toBe(0);
  });

  it('pauses once a slice has used its time, and only then', async () => {
    const pace = fakePace();
    const files = Array.from({ length: 10 }, (_, index) => index);
    // Each read takes 3 ms: a slice of 8 ms holds three reads (0, 3, 6 < 8; 9 is over).
    await readHeads(files, async (file) => (pace.log.push(`read ${file}`), (pace.clock += 3), new Uint8Array(1)), () => true, pace);
    expect(sliceMs).toBeLessThanOrEqual(10);
    expect(pace.log).toEqual(['read 0', 'read 1', 'read 2', 'pause', 'read 3', 'read 4', 'read 5', 'pause', 'read 6', 'read 7', 'read 8', 'pause', 'read 9']);
  });

  it('gives undefined, reading nothing more, once the pick is no longer live', async () => {
    const pace = fakePace();
    let live = true;
    const read: number[] = [];
    const heads = await readHeads(
      [1, 2, 3, 4],
      async (file) => {
        read.push(file);
        if (file === 2) live = false;
        return new Uint8Array(1);
      },
      () => live,
      pace,
    );
    expect(heads).toBeUndefined();
    expect(read).toEqual([1, 2]);
  });
});

describe('commitInBatches', () => {
  it('lists in order in batches of the row batch, pausing between batches and not after the last', async () => {
    const pace = fakePace();
    const items = Array.from({ length: rowBatch * 2 + 3 }, (_, index) => index);
    const batches: number[][] = [];
    const listed = await commitInBatches(items, (batch) => (batches.push([...batch]), pace.log.push(`commit ${batch.length}`)), () => true, pace);
    expect(listed).toBe(items.length);
    expect(batches.flat()).toEqual(items);
    expect(pace.log).toEqual([`commit ${rowBatch}`, 'pause', `commit ${rowBatch}`, 'pause', 'commit 3']);
  });

  it('lists nothing more once the pick is no longer live, and says how many it listed', async () => {
    const pace = fakePace();
    let live = true;
    const items = Array.from({ length: rowBatch * 3 }, (_, index) => index);
    const listed = await commitInBatches(
      items,
      () => {
        live = false;
      },
      () => live,
      pace,
    );
    expect(listed).toBe(rowBatch);
  });

  it('lists nothing at all for no items, with no pause', async () => {
    const pace = fakePace();
    expect(await commitInBatches([], () => pace.log.push('commit'), () => true, pace)).toBe(0);
    expect(pace.log).toEqual([]);
  });

  it('is 20 rows a batch, so a batch of rows stays well inside a long task', () => {
    expect(rowBatch).toBe(20);
  });
});

describe('carriedFiles', () => {
  it('a several-file tool carries the files the earlier pick has not listed, in their order', () => {
    expect(carriedFiles(['a', 'b', 'c', 'd'], new Set(['a', 'c']), true)).toEqual(['b', 'd']);
  });

  it('a one-file tool carries nothing: the new pick replaces the file', () => {
    expect(carriedFiles(['a', 'b'], new Set(), false)).toEqual([]);
  });
});

describe('running steps in slices (Fill a form, task 6.3)', () => {
  function* count(to: number): Generator<void, number, void> {
    let total = 0;
    for (let at = 0; at < to; at++) {
      total += at;
      yield;
    }
    return total;
  }
  it('gives the same answer as one pass, pausing once a slice has used its time, and stops when no longer live', async () => {
    let now = 0;
    let pauses = 0;
    const pace = { now: () => (now += 3), pause: () => ((pauses += 1), Promise.resolve()) };
    expect(await runInSlices(count(100), pace)).toBe(runAtOnce(count(100)));
    expect(pauses).toBeGreaterThan(10);
    let live = true;
    const stopped = runInSlices(count(100), { now: () => (now += 10), pause: async () => { live = false; } }, () => live);
    expect(await stopped).toBeUndefined();
  });
});
