// The shared work budget (add-heic-webp-tiff-to-pdf, design decision 9): added up over the listed files in list order,
// given back when a file goes, with no new reading.
import { describe, expect, it } from 'vitest';
import { decodeBudget, overSharedBudget, workBudget } from '../../src/widget/budget';
import { initialState, reducer, canRun, currentProblem, type State } from '../../src/widget/state';

const GiB = 1024 ** 3;
const file = (id: string, work: number, decodes = 0) => ({ id, status: 'ready' as const, cost: { work, decodes } });

describe('overSharedBudget', () => {
  it('is the owner limits: 2 GiB of work and 10,000 browser decodes a job', () => {
    expect(workBudget).toBe(2 * GiB);
    expect(decodeBudget).toBe(10_000);
  });

  it('marks the first file that passes the budget, in list order, and every later one that does not fit what is left', () => {
    expect([...overSharedBudget([file('a', 1.5 * GiB), file('b', 1 * GiB), file('c', 0.4 * GiB), file('d', 0.2 * GiB)])]).toEqual(['b', 'd']);
  });

  it('counts browser decodes the same way', () => {
    expect([...overSharedBudget([file('a', 1, 6000), file('b', 1, 5000), file('c', 1, 4000)])]).toEqual(['b']);
  });

  it('counts only ready files with a cost', () => {
    expect([...overSharedBudget([{ id: 'r', status: 'reading' as const }, { id: 'x', status: 'ready' as const }, file('a', 2 * GiB)])]).toEqual([]);
  });
});

/** A state with ready files of the given costs, read in order. */
function listed(costs: number[]): State {
  let state = reducer(initialState, { type: 'added', files: costs.map((_, index) => ({ id: `f${index}`, name: `scan${index}.tif`, size: 1000 })) });
  costs.forEach((work, index) => {
    state = reducer(state, { type: 'inspected', id: `f${index}`, outcome: { kind: 'ready', pages: 1, cost: { work, decodes: 0 } } });
  });
  return state;
}
const shared = (state: State) => state.files.filter((each) => each.shared).map((each) => each.id);

describe('the shared budget in the widget state', () => {
  it('marks a file over the shared budget, which holds the main button and is the problem shown', () => {
    const state = listed([1.5 * GiB, 1 * GiB]);
    expect(shared(state)).toEqual(['f1']);
    expect(canRun(state, 1)).toBe(false);
    expect(currentProblem(state)?.id).toBe('f1');
  });

  it('gives a removed file share back, with no new reading, so the other becomes ready', () => {
    const state = reducer(listed([1.5 * GiB, 1 * GiB]), { type: 'removed', id: 'f0' });
    expect(shared(state)).toEqual([]);
    expect(state.files[0]).toMatchObject({ id: 'f1', status: 'ready' });
    expect(canRun(state, 1)).toBe(true);
  });

  it('brings several files back in list order until the budget is used', () => {
    const state = reducer(listed([1.9 * GiB, 0.5 * GiB, 0.9 * GiB, 0.9 * GiB]), { type: 'removed', id: 'f0' });
    expect(shared(state)).toEqual(['f3']);
  });

  it('moves the mark when the files are reordered', () => {
    const state = reducer(listed([1.5 * GiB, 1 * GiB]), { type: 'moved', id: 'f1', to: 0 });
    expect(shared(state)).toEqual(['f0']);
  });

  it('never changes a file refused by itself, nor a listed ready file, when another goes', () => {
    let state = listed([0.5 * GiB, 1 * GiB, 1 * GiB]);
    state = reducer(state, { type: 'added', files: [{ id: 'big', name: 'big.tif', size: 1 }] });
    state = reducer(state, { type: 'inspected', id: 'big', outcome: { kind: 'too-large', reason: 'work' } });
    expect(shared(state)).toEqual(['f2']);
    const after = reducer(state, { type: 'removed', id: 'f1' });
    expect(after.files.find((each) => each.id === 'big')).toMatchObject({ status: 'too-large', tooLarge: { reason: 'work' } });
    expect(after.files.find((each) => each.id === 'f0')).toMatchObject({ status: 'ready' });
    expect(shared(after)).toEqual([]);
  });
});
