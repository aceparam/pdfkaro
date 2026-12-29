import { describe, expect, it } from 'vitest';
import { allReady, canRun, currentProblem, finishedAs, hugeFiles, initialState, isNoNewFile, isReading, isLarge, isUnreadable, reducer, totals, warnAboveBytes, type Action, type State } from '../../src/widget/state';

const play = (...actions: Action[]): State => actions.reduce(reducer, initialState);
const add = (...names: string[]): Action => ({ type: 'added', files: names.map((name, index) => ({ id: name, name: `${name}.pdf`, size: 1000 * (index + 1) })) });

describe('the steps of a tool', () => {
  it('lists added files as being read', () => {
    const state = play(add('a', 'b'));
    expect(state.step).toBe('listing');
    expect(state.files.map((file) => [file.id, file.status])).toEqual([['a', 'reading'], ['b', 'reading']]);
  });

  it('adds more files to the end', () => {
    expect(play(add('a'), add('b')).files.map((file) => file.id)).toEqual(['a', 'b']);
  });

  it('records what reading a file found', () => {
    const state = play(add('a', 'b', 'c'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }, { type: 'inspected', id: 'b', outcome: { kind: 'needs-password' } }, { type: 'inspected', id: 'c', outcome: { kind: 'damaged' } });
    expect(state.files.map((file) => file.status)).toEqual(['ready', 'needs-password', 'damaged']);
    expect(state.files[0]?.pages).toBe(3);
  });

  it('shows problems one at a time, in list order', () => {
    const state = play(add('a', 'b', 'c'), { type: 'inspected', id: 'c', outcome: { kind: 'damaged' } }, { type: 'inspected', id: 'b', outcome: { kind: 'needs-password' } });
    expect(currentProblem(state)?.id).toBe('b');
    expect(currentProblem(reducer(state, { type: 'removed', id: 'b' }))?.id).toBe('c');
  });

  it('keeps a file as the problem while its password is tried', () => {
    const asked = play(
      add('a', 'b', 'c'),
      { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1 } },
      { type: 'inspected', id: 'b', outcome: { kind: 'needs-password' } },
      { type: 'inspected', id: 'c', outcome: { kind: 'damaged' } },
    );
    const trying = reducer(asked, { type: 'reading-again', id: 'b' });
    expect(currentProblem(trying)?.id).toBe('b');
    expect(currentProblem(trying)?.checking).toBe(true);
    expect(isReading(trying)).toBe(true);
    const wrong = reducer(trying, { type: 'inspected', id: 'b', outcome: { kind: 'wrong-password' } });
    expect(currentProblem(wrong)).toMatchObject({ id: 'b', status: 'wrong-password', checking: false });
    const opened = reducer(reducer(wrong, { type: 'reading-again', id: 'b' }), { type: 'inspected', id: 'b', outcome: { kind: 'ready', pages: 2 } });
    expect(currentProblem(opened)?.id).toBe('c');
  });

  it('counts pages only once every file is open', () => {
    const some = play(add('a', 'b'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1 } }, { type: 'inspected', id: 'b', outcome: { kind: 'damaged' } });
    expect(allReady(some)).toBe(false);
    expect(allReady(reducer(some, { type: 'removed', id: 'b' }))).toBe(true);
    expect(allReady(initialState)).toBe(false);
  });

  it('moves a file and keeps the others in order', () => {
    const moved = play(add('a', 'b', 'c'), { type: 'moved', id: 'a', to: 2 });
    expect(moved.files.map((file) => file.id)).toEqual(['b', 'c', 'a']);
    expect(reducer(moved, { type: 'moved', id: 'a', to: 99 }).files.map((file) => file.id)).toEqual(['b', 'c', 'a']);
    // A place past either end is held at that end, so nothing changes at all.
    expect(reducer(moved, { type: 'moved', id: 'a', to: 99 })).toBe(moved);
    expect(reducer(moved, { type: 'moved', id: 'b', to: -3 })).toBe(moved);
    expect(reducer(moved, { type: 'moved', id: 'nope', to: 0 })).toBe(moved);
  });

  it('goes back to empty when the last file is removed', () => {
    expect(play(add('a'), { type: 'removed', id: 'a' })).toEqual(initialState);
  });

  it('runs only when every file is ready and enough are listed', () => {
    const one = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1 } });
    expect(canRun(one, 2)).toBe(false);
    const two = play(add('a', 'b'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1 } });
    expect(canRun(two, 2)).toBe(false);
    expect(canRun(reducer(two, { type: 'inspected', id: 'b', outcome: { kind: 'ready', pages: 2 } }), 2)).toBe(true);
  });

  it('keeps the bar from going back during a job', () => {
    let state = play(add('a'), { type: 'started' }, { type: 'progressed', progress: { stage: 'writing', percent: 50 } });
    expect(state.fraction).toBeCloseTo(0.6);
    state = reducer(state, { type: 'progressed', progress: { stage: 'reading', unit: 'file', done: 1, total: 2 } });
    expect(state.fraction).toBeCloseTo(0.6);
  });

  it('ignores progress that arrives after the job has ended', () => {
    const done = play(add('a'), { type: 'started' }, { type: 'finished', result: { name: 'a-merged.pdf', size: 10, extension: 'pdf' } });
    expect(reducer(done, { type: 'progressed', progress: { stage: 'writing', percent: 10 } })).toBe(done);
  });

  it('keeps the kind of file the job gave on the result, for its next steps, and forgets it on Start again', () => {
    for (const extension of ['pdf', 'jpg', 'png', 'txt', 'zip'] as const) {
      const done = play(add('a'), { type: 'started' }, { type: 'finished', result: { name: `a.${extension}`, size: 1, extension } });
      expect(done.result).toEqual({ name: `a.${extension}`, size: 1, extension });
      expect(reducer(done, { type: 'reset' }).result).toBeNull();
    }
  });

  it('keeps the files when a job fails or is cancelled, so the visitor can try again', () => {
    const failed = play(add('a', 'b'), { type: 'started' }, { type: 'failed', failure: 'memory' });
    expect(failed.step).toBe('failed');
    expect(failed.failure).toBe('memory');
    const back = reducer(failed, { type: 'back-to-files' });
    expect(back.step).toBe('listing');
    expect(back.files.map((file) => file.id)).toEqual(['a', 'b']);
    expect(back.failure).toBeNull();
  });

  it('adds up files, pages and sizes, and warns over 100 MB', () => {
    const state = play(add('a', 'b'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }, { type: 'inspected', id: 'b', outcome: { kind: 'ready', pages: 2 } });
    expect(totals(state)).toEqual({ files: 2, pages: 5, size: 3000 });
    expect(isLarge(state)).toBe(false);
    expect(isLarge(play({ type: 'added', files: [{ id: 'x', name: 'x.pdf', size: warnAboveBytes + 1 }] }))).toBe(true);
  });

  it('holds no bytes and no passwords', () => {
    const state = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'wrong-password' } });
    expect(JSON.stringify(state)).not.toMatch(/password":|bytes|Uint8Array/);
  });
});

describe('a file saved in a way the tool cannot read', () => {
  it('is a problem like a damaged file, shown in list order, and holds the main button back', () => {
    const state = play(
      add('a', 'b', 'c'),
      { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1 } },
      { type: 'inspected', id: 'b', outcome: { kind: 'unsupported' } },
      { type: 'inspected', id: 'c', outcome: { kind: 'damaged' } },
    );
    expect(state.files.map((file) => file.status)).toEqual(['ready', 'unsupported', 'damaged']);
    expect(currentProblem(state)?.id).toBe('b');
    expect(isUnreadable(currentProblem(state))).toBe(true);
    expect(canRun(state, 1)).toBe(false);
    const left = reducer(reducer(state, { type: 'removed', id: 'b' }), { type: 'removed', id: 'c' });
    expect(currentProblem(left)).toBeUndefined();
    expect(canRun(left, 1)).toBe(true);
  });

  it('is not unreadable when it needs a password, and nothing is unreadable when there is no problem', () => {
    const asked = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'needs-password' } });
    expect(isUnreadable(currentProblem(asked))).toBe(false);
    expect(isUnreadable(undefined)).toBe(false);
  });
});

describe('a very large picture', () => {
  it('keeps its pixels once read, and is listed for its notice without holding the main button back', () => {
    const state = play(
      add('a', 'b'),
      { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1, pixels: 256_000_000 } },
      { type: 'inspected', id: 'b', outcome: { kind: 'ready', pages: 1 } },
    );
    expect(state.files[0]?.pixels).toBe(256_000_000);
    expect(state.files[1]?.pixels).toBeUndefined();
    expect(hugeFiles(state).map((file) => file.id)).toEqual(['a']);
    expect(canRun(state, 1)).toBe(true);
    expect(hugeFiles(reducer(state, { type: 'removed', id: 'a' }))).toEqual([]);
  });

  it('is not listed for a notice before it has been read', () => {
    expect(hugeFiles(play(add('a')))).toEqual([]);
  });

  it('gives PDF outcomes no pixels, so page tools are unchanged', () => {
    const state = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 12 } });
    expect(hugeFiles(state)).toEqual([]);
    expect(state.files[0]).toMatchObject({ status: 'ready', pages: 12 });
  });
});

describe('a job that gives no new file', () => {
  it('finishes with a result that has no name, size or link, and keeps the bar full', () => {
    const state = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }, { type: 'started' }, { type: 'finished', result: { none: true } });
    expect(state.step).toBe('done');
    expect(isNoNewFile(state.result)).toBe(true);
    expect(state.fraction).toBe(1);
    expect(isNoNewFile(play(add('a'), { type: 'started' }, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } }).result)).toBe(false);
    expect(isNoNewFile(null)).toBe(false);
  });

  it('Start again forgets it', () => {
    const state = play(add('a'), { type: 'started' }, { type: 'finished', result: { none: true } }, { type: 'reset' });
    expect(state).toEqual(initialState);
  });
});

describe('what a finished job shows', () => {
  it('shows any file the engine gives, whatever its size: the engine says what counts as smaller', () => {
    expect(finishedAs(true, true)).toBe('file');
    expect(finishedAs(true, false)).toBe('file');
  });

  it('with no file: the words for "no smaller" for a tool that has them, else the engine failure, so other tools are unchanged', () => {
    expect(finishedAs(false, true)).toBe('no-new-file');
    expect(finishedAs(false, false)).toBe('engine-failure');
  });
});

describe('what the options show', () => {
  const ready = (id = 'a'): Action => ({ type: 'inspected', id, outcome: { kind: 'ready', pages: 3 } });
  const set = (value: string, key = 'position'): Action => ({ type: 'option-set', key, value });

  it('starts with every option at its start, holding nothing', () => {
    expect(initialState.choices).toEqual({});
    expect(play(add('a'), ready()).choices).toEqual({});
  });

  it('marks the file a job found damaged and goes back to the list as it was (stage 2, code C1)', () => {
    const listed = play(add('a', 'b', 'c'), ready('a'), ready('b'), ready('c'));
    const working = reducer(listed, { type: 'started' });
    const back = reducer(working, { type: 'job-file-damaged', file: 2 });
    expect(back.step).toBe('listing');
    expect(back.files.map((file) => [file.id, file.status])).toEqual([
      ['a', 'ready'],
      ['b', 'damaged'],
      ['c', 'ready'],
    ]);
    expect(back.failure).toBeNull();
    // A number outside the list changes nothing but the step: the failure sentence is shown instead.
    expect(reducer(working, { type: 'job-file-damaged', file: 9 })).toMatchObject({ step: 'failed', failure: 'file-damaged' });
    expect(reducer(working, { type: 'job-file-damaged', file: 0 })).toMatchObject({ step: 'failed', failure: 'file-damaged' });
    // Only while working.
    expect(reducer(listed, { type: 'job-file-damaged', file: 2 })).toBe(listed);
  });

  it('keeps the limit an output-too-large failure names, and clears it wherever the failure is cleared (PDF to text)', () => {
    const working = play(add('a'), ready(), { type: 'started' });
    const failed = reducer(working, { type: 'failed', failure: 'output-too-large', limit: 268_435_456 });
    expect(failed).toMatchObject({ step: 'failed', failure: 'output-too-large', failedLimit: 268_435_456, failedPage: null });
    expect(reducer(failed, { type: 'back-to-files' }).failedLimit).toBeNull();
    expect(reducer(failed, { type: 'started' }).failedLimit).toBeNull();
    expect(reducer(failed, { type: 'reset' }).failedLimit).toBeNull();
    expect(reducer(failed, { type: 'removed', id: failed.files[0]!.id }).failedLimit).toBeNull();
    // The work stop sends none; another kind keeps none; a bad number is not kept.
    expect(reducer(working, { type: 'failed', failure: 'output-too-large' }).failedLimit).toBeNull();
    expect(reducer(working, { type: 'failed', failure: 'too-many-pictures', limit: 1024 }).failedLimit).toBeNull();
    for (const limit of [0, 1.5, Number.NaN, undefined]) expect(reducer(working, { type: 'failed', failure: 'output-too-large', limit }).failedLimit).toBeNull();
    expect(initialState.failedLimit).toBeNull();
  });

  it('keeps the page a page-too-large failure names, and clears it wherever the failure is cleared', () => {
    const working = play(add('a'), ready(), { type: 'started' });
    const failed = reducer(working, { type: 'failed', failure: 'page-too-large', page: 14 });
    expect(failed).toMatchObject({ step: 'failed', failure: 'page-too-large', failedPage: 14 });
    expect(reducer(failed, { type: 'back-to-files' }).failedPage).toBeNull();
    expect(reducer(failed, { type: 'started' }).failedPage).toBeNull();
    expect(reducer(failed, { type: 'reset' }).failedPage).toBeNull();
    expect(reducer(failed, { type: 'removed', id: failed.files[0]!.id }).failedPage).toBeNull();
    // Only with that kind, and only a whole number from 1.
    expect(reducer(working, { type: 'failed', failure: 'output-limit', page: 14 }).failedPage).toBeNull();
    for (const page of [0, 1.5, Number.NaN, undefined]) expect(reducer(working, { type: 'failed', failure: 'page-too-large', page }).failedPage).toBeNull();
    expect(initialState.failedPage).toBeNull();
  });

  it('records a choice only while listing', () => {
    expect(play(add('a'), ready(), set('top-right')).choices).toEqual({ position: 'top-right' });
    expect(play(set('top-right')).choices).toEqual({});
    const working = play(add('a'), ready(), { type: 'started' });
    expect(reducer(working, set('top-right'))).toBe(working);
    const done = reducer(working, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } });
    expect(reducer(done, set('top-right'))).toBe(done);
    const failed = reducer(working, { type: 'failed', failure: 'engine' });
    expect(reducer(failed, set('top-right'))).toBe(failed);
  });

  it('changes nothing when the same value is chosen again, and keeps a key such as __proto__ as its own', () => {
    const chosen = play(add('a'), ready(), set('top-right'));
    expect(reducer(chosen, set('top-right'))).toBe(chosen);
    const odd = reducer(chosen, set('x', '__proto__'));
    expect(Object.hasOwn(odd.choices, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(odd.choices)).toBe(Object.prototype);
  });

  it('keeps a choice through Cancel, a failure, going back and a file replaced while listing', () => {
    const chosen = play(add('a'), ready(), set('top-right'));
    const kept = { position: 'top-right' };
    expect(play(add('a'), ready(), set('top-right'), { type: 'started' }, { type: 'back-to-files' }).choices).toEqual(kept);
    expect(play(add('a'), ready(), set('top-right'), { type: 'started' }, { type: 'failed', failure: 'engine' }, { type: 'back-to-files' }).choices).toEqual(kept);
    expect(play(add('a'), ready(), set('top-right'), { type: 'started' }, { type: 'progressed', progress: { stage: 'writing', percent: 5 } }).choices).toEqual(kept);
    // A one-file tool replaces its file: the new one is listed, then the old one removed.
    const replaced = [add('b'), { type: 'removed', id: 'a' } as Action, ready('b')].reduce(reducer, chosen);
    expect(replaced.files.map((file) => file.id)).toEqual(['b']);
    expect(replaced.choices).toEqual(kept);
  });

  it('forgets a choice when the last file is removed, which ends the working area', () => {
    const chosen = play(add('a'), ready(), set('top-right'));
    expect(reducer(chosen, { type: 'removed', id: 'a' })).toBe(initialState);
  });

  it('records a text exactly as typed, only while listing, and keeps it through Cancel, a failure and a replaced file', () => {
    const typed = play(add('a'), ready(), set(' Draft  copy ', 'text'));
    expect(typed.choices).toEqual({ text: ' Draft  copy ' });
    expect(play(set('Draft', 'text')).choices).toEqual({});
    const working = reducer(typed, { type: 'started' });
    expect(reducer(working, set('Other', 'text'))).toBe(working);
    const kept = { text: ' Draft  copy ' };
    expect(reducer(working, { type: 'back-to-files' }).choices).toEqual(kept);
    expect([{ type: 'failed', failure: 'text-refused' } as Action, { type: 'back-to-files' } as Action].reduce(reducer, working).choices).toEqual(kept);
    expect([add('b'), { type: 'removed', id: 'a' } as Action, ready('b')].reduce(reducer, typed).choices).toEqual(kept);
    // A long paste is held as it is; it is refused, never sent.
    const long = 'x'.repeat(100_000);
    expect(reducer(typed, set(long, 'text')).choices.text).toHaveLength(100_000);
  });

  it('forgets a text when the last file is removed and on Start again', () => {
    const typed = play(add('a'), ready(), set('Draft', 'text'));
    expect(reducer(typed, { type: 'removed', id: 'a' })).toBe(initialState);
    const again = [{ type: 'started' } as Action, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } } as Action, { type: 'reset' } as Action].reduce(reducer, typed);
    expect(again.choices).toEqual({});
  });

  it('keeps a hidden text as typed: typed for "a", "b" chosen, then "a" again', () => {
    const typed = play(add('a'), ready(), set('Signed', 'textA'));
    const other = reducer(typed, set('b', 'way'));
    expect(other.choices).toEqual({ textA: 'Signed', way: 'b' });
    const back = reducer(other, set('a', 'way'));
    expect(back.choices).toEqual({ textA: 'Signed', way: 'a' });
  });

  it('forgets the choice and both texts on Start again and when the last file is removed', () => {
    const both = play(add('a'), ready(), set('Signed', 'textA'), set('b', 'way'), set('Initials', 'textB'));
    expect(both.choices).toEqual({ textA: 'Signed', way: 'b', textB: 'Initials' });
    const again = [{ type: 'started' } as Action, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } } as Action, { type: 'reset' } as Action].reduce(reducer, both);
    expect(again.choices).toEqual({});
    expect(reducer(both, { type: 'removed', id: 'a' })).toBe(initialState);
    expect([add('b'), ready('b')].reduce(reducer, reducer(both, { type: 'removed', id: 'a' })).choices).toEqual({});
  });

  it('goes back to every option at its start on Start again', () => {
    const state = play(add('a'), ready(), set('top-right'), { type: 'started' }, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } }, { type: 'reset' });
    expect(state).toEqual(initialState);
    expect(state.choices).toEqual({});
  });
});

describe('a drawing in the state', () => {
  const ready = (id = 'a'): Action => ({ type: 'inspected', id, outcome: { kind: 'ready', pages: 3 } });
  const lines = [[10, 20, 30, 40], [500, 200]];
  const draw = (drawing: unknown, key = 'drawing'): Action => ({ type: 'drawing-set', key, drawing } as Action);

  it('records a drawing only while listing', () => {
    const drawn = play(add('a'), ready(), draw(lines));
    expect(drawn.choices).toEqual({ drawing: lines });
    expect(play(draw(lines)).choices).toEqual({});
    const working = reducer(drawn, { type: 'started' });
    expect(reducer(working, draw([[1, 1]]))).toBe(working);
    const done = reducer(working, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } });
    expect(reducer(done, draw([[1, 1]]))).toBe(done);
    // Clear: an empty drawing.
    expect(reducer(drawn, draw([])).choices).toEqual({ drawing: [] });
  });

  it('refuses what is not lines of numbers: not an array, a line that is not, or a point that is not a number', () => {
    const listing = play(add('a'), ready());
    for (const value of [undefined, null, 'lines', 5, {}, [5], [[1, '2']], [[1, null]], [null]]) {
      expect(reducer(listing, draw(value)), JSON.stringify(value) ?? String(value)).toBe(listing);
    }
    expect(reducer(listing, { type: 'drawing-set', key: 5, drawing: lines } as unknown as Action)).toBe(listing);
  });

  it('keeps a drawing through Cancel, a failure, going back and a file replaced while listing', () => {
    const drawn = play(add('a'), ready(), draw(lines));
    const kept = { drawing: lines };
    expect(play(add('a'), ready(), draw(lines), { type: 'started' }, { type: 'back-to-files' }).choices).toEqual(kept);
    expect(play(add('a'), ready(), draw(lines), { type: 'started' }, { type: 'failed', failure: 'drawing-refused' }, { type: 'back-to-files' }).choices).toEqual(kept);
    expect([add('b'), { type: 'removed', id: 'a' } as Action, ready('b')].reduce(reducer, drawn).choices).toEqual(kept);
  });

  it('forgets a drawing when the last file is removed and on Start again', () => {
    const drawn = play(add('a'), ready(), draw(lines));
    expect(reducer(drawn, { type: 'removed', id: 'a' })).toBe(initialState);
    const again = [{ type: 'started' } as Action, { type: 'finished', result: { name: 'a.pdf', size: 1, extension: 'pdf' } } as Action, { type: 'reset' } as Action].reduce(reducer, drawn);
    expect(again.choices).toEqual({});
  });

  it('keeps a key such as __proto__ as its own', () => {
    const odd = play(add('a'), ready(), draw(lines, '__proto__'));
    expect(Object.hasOwn(odd.choices, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(odd.choices)).toBe(Object.prototype);
  });
});

describe('the certificate chosen to sign with', () => {
  const listing = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 2 } });
  const details = { name: 'Asha Example', issuer: 'Test Authority', from: 0, until: 1, dates: 'current' as const };
  const held = reducer(listing, { type: 'certificate-set', entry: { name: 'me.p12', status: 'ready', details } });

  it('starts with none, and holds its name, status and details', () => {
    expect(initialState.certificate).toBeNull();
    expect(held.certificate).toEqual({ name: 'me.p12', status: 'ready', details });
  });

  it('is kept through a job, Cancel, a failure and another PDF', () => {
    const after = (...actions: Action[]) => actions.reduce(reducer, held).certificate;
    expect(after({ type: 'started' }, { type: 'back-to-files' })).toEqual(held.certificate);
    expect(after({ type: 'started' }, { type: 'failed', failure: 'engine' }, { type: 'back-to-files' })).toEqual(held.certificate);
    expect(after(add('b'), { type: 'removed', id: 'a' })).toEqual(held.certificate);
  });

  it('is forgotten by a null entry at any step, by Start again and with the last file; and set only while listing', () => {
    const working = reducer(held, { type: 'started' });
    expect(reducer(working, { type: 'certificate-set', entry: null }).certificate).toBeNull();
    expect(reducer(working, { type: 'certificate-set', entry: { name: 'other.p12', status: 'reading' } })).toBe(working);
    expect(reducer(held, { type: 'reset' }).certificate).toBeNull();
    expect(reducer(held, { type: 'removed', id: 'a' }).certificate).toBeNull();
  });
});

describe('a picture chosen for an option', () => {
  const listing = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 2 } });
  const chosen: Action = { type: 'picture-chosen', key: 'picture', name: 'signature.png', size: 5000, status: 'reading' };
  const read: Action = { type: 'picture-read', key: 'picture', outcome: { kind: 'ready', pixels: 300_000 } };
  const withPicture = [chosen, read].reduce(reducer, listing);

  it('starts with none, and records a pick being read, then what reading it found, never its bytes', () => {
    expect(initialState.pictures).toEqual({});
    expect(reducer(listing, chosen).pictures).toEqual({ picture: { name: 'signature.png', size: 5000, status: 'reading' } });
    expect(withPicture.pictures).toEqual({ picture: { name: 'signature.png', size: 5000, status: 'ready', pixels: 300_000 } });
    for (const kind of ['damaged', 'unsupported'] as const) {
      expect(reducer(reducer(listing, chosen), { type: 'picture-read', key: 'picture', outcome: { kind } }).pictures).toEqual({ picture: { name: 'signature.png', size: 5000, status: kind } });
    }
    // An over-budget answer is kept as its own status, with no work (it was damaged before fix-sign-picture-budget).
    expect(reducer(reducer(listing, chosen), { type: 'picture-read', key: 'picture', outcome: { kind: 'over-budget', work: 68_717_446_159 } }).pictures).toEqual({
      picture: { name: 'signature.png', size: 5000, status: 'over-budget' },
    });
  });

  it('records a pick the page turned away as refused, replacing a ready one', () => {
    const refused = reducer(withPicture, { type: 'picture-chosen', key: 'picture', name: 'notes.png', size: 10, status: 'refused' });
    expect(refused.pictures).toEqual({ picture: { name: 'notes.png', size: 10, status: 'refused' } });
  });

  it('takes an answer only for a picture still being read', () => {
    expect(reducer(withPicture, { type: 'picture-read', key: 'picture', outcome: { kind: 'damaged' } })).toBe(withPicture);
    expect(reducer(listing, read)).toBe(listing);
    expect(reducer(reducer(listing, chosen), { type: 'picture-read', key: 'other', outcome: { kind: 'damaged' } }).pictures.picture?.status).toBe('reading');
    expect(reducer(listing, { type: 'picture-read', key: 'toString', outcome: { kind: 'damaged' } })).toBe(listing);
  });

  it('takes both actions only while listing', () => {
    const working = reducer(withPicture, { type: 'started' });
    expect(reducer(working, { ...chosen, name: 'other.png' })).toBe(working);
    expect(reducer(initialState, chosen)).toBe(initialState);
    const failed = reducer(reducer(listing, chosen), { type: 'failed', failure: 'engine-load' });
    expect(reducer(failed, read)).toBe(failed);
    expect(reducer(listing, { ...chosen, status: 'ready' } as unknown as Action)).toBe(listing);
  });

  it('keeps the picture through Cancel, a failure, another file and removing a file that is not the last', () => {
    const cancelled = [{ type: 'started' }, { type: 'back-to-files' }].reduce((now, action) => reducer(now, action as Action), withPicture);
    expect(cancelled.pictures).toEqual(withPicture.pictures);
    const failed = [{ type: 'started' }, { type: 'failed', failure: 'picture-refused' }, { type: 'back-to-files' }].reduce((now, action) => reducer(now, action as Action), withPicture);
    expect(failed.pictures).toEqual(withPicture.pictures);
    // "Choose another file": the new file is listed before the old one goes.
    const replaced = [add('b'), { type: 'removed', id: 'a' }].reduce((now, action) => reducer(now, action as Action), withPicture);
    expect(replaced.files.map((file) => file.id)).toEqual(['b']);
    expect(replaced.pictures).toEqual(withPicture.pictures);
  });

  it('forgets the picture on "Start again" and on removing the last file', () => {
    expect(reducer(withPicture, { type: 'reset' }).pictures).toEqual({});
    expect(reducer(withPicture, { type: 'removed', id: 'a' }).pictures).toEqual({});
  });
});

describe('a form, its answers and its batches (add-form-fields)', () => {
  const formKey = '0123456789abcdef';
  const fields = [
    { kind: 'text' as const, label: 'Name', page: 1, value: ' Old ', maxLength: 9, characters: 'standard-font' as const },
    { kind: 'check' as const, label: 'Agree', page: 1, checked: false },
    { kind: 'radio' as const, label: 'Size', page: 1, choices: ['Small', 'Large'], chosen: 0 },
    { kind: 'choice' as const, label: 'State', page: 2, choices: ['A', 'B'], chosen: null },
    { kind: 'left' as const, label: 'Sign here', page: 2, why: 'signature' as const },
  ];
  const read: Action = { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 2, fields, formKey } };
  const set = (field: number, value: string | boolean | number | null): Action => ({ type: 'answer-set', field, value });
  const listed = () => play(add('a'), read);

  it('sets the form once on a ready outcome with fields, cleaned starts worked out, the first batch shown', () => {
    const state = listed();
    expect(state.form?.fileId).toBe('a');
    expect(state.form?.fields).toBe(fields);
    expect(state.form?.starts).toEqual(['Old', null, null, null, null]);
    expect(state.form?.fillable).toBe(true);
    expect(state.form?.hasStandardText).toBe(true);
    expect(state.answers).toEqual({});
    expect(state.fieldsShown).toBe(200);
    expect(play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 2 } }).form).toBeNull();
  });

  it('takes answers of each field kind and refuses anything else, case by case', () => {
    let state = listed();
    state = reducer(state, set(0, 'Ann'));
    state = reducer(state, set(1, true));
    state = reducer(state, set(2, 1));
    state = reducer(state, set(3, 1));
    state = reducer(state, set(3, null));
    expect(state.answers).toEqual({ 0: 'Ann', 1: true, 2: 1, 3: null });
    const before = state;
    for (const action of [set(0, true), set(1, 'yes'), set(2, 2), set(2, -1), set(2, 0.5), set(2, null), set(3, 2), set(4, 'x'), set(5, 'x'), set(-1, 'x'), set(0.5, 'x'), set(1, 1)]) {
      expect(reducer(before, action), JSON.stringify(action)).toBe(before);
    }
    // The same answer again changes nothing.
    expect(reducer(before, set(0, 'Ann'))).toBe(before);
    // Only while listing with a form.
    expect(reducer(play(add('a')), set(0, 'x')).answers).toEqual({});
    expect(reducer(reducer(state, { type: 'started' }), set(0, 'Bob')).answers).toEqual(state.answers);
  });

  it('keeps a long answer’s count only beside its own text, and forgets both on every way a form is forgotten (stage 2, round 2)', () => {
    const secret = 'S'.repeat(5_000);
    const typed = (): State => reducer(listed(), { type: 'answer-set', field: 0, value: secret, length: 5_000 });
    const held = (state: State) => JSON.stringify(state).includes(secret) || Object.keys(state.answerLengths).length > 0;
    expect(typed().answerLengths).toEqual({ 0: 5_000 });
    expect(held(typed())).toBe(true);
    // Another answer for the field drops its count; a count that cannot be its text's is not kept.
    expect(reducer(typed(), set(0, 'Ann')).answerLengths).toEqual({});
    expect(reducer(listed(), { type: 'answer-set', field: 0, value: 'short', length: 6 }).answerLengths).toEqual({});
    expect(reducer(listed(), { type: 'answer-set', field: 1, value: true, length: 1 }).answerLengths).toEqual({});
    // Start again, removing the file, replacing it with another reading, and a different form read again.
    const otherFields = [fields[1]!];
    const forgotten: State[] = [
      reducer(typed(), { type: 'reset' }),
      reducer(typed(), { type: 'removed', id: 'a' }),
      reducer(typed(), { type: 'inspected', id: 'a', outcome: { kind: 'needs-password' } }),
      reducer(typed(), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1, fields: otherFields, formKey: 'fedcba9876543210' } }),
    ];
    for (const state of forgotten) expect(held(state)).toBe(false);
  });

  it('back from a result asks for a forgotten password again, keeping the form and answers through a wrong try and the same form read again (Fill a form, stage 2 UX)', () => {
    let state = reducer(listed(), set(0, 'Ann'));
    state = reducer(state, { type: 'started' });
    state = reducer(state, { type: 'back-to-files' });
    state = reducer(state, { type: 'password-again', ids: ['a'] });
    expect(state.files[0]).toMatchObject({ status: 'needs-password', askedAgain: true });
    expect(state.answers).toEqual({ 0: 'Ann' });
    state = reducer(state, { type: 'inspected', id: 'a', outcome: { kind: 'wrong-password' } });
    expect(state.form).not.toBeNull();
    expect(state.answers).toEqual({ 0: 'Ann' });
    state = reducer(state, read);
    expect(state.files[0]!.status).toBe('ready');
    expect(state.files[0]!.askedAgain).toBeUndefined();
    expect(state.answers).toEqual({ 0: 'Ann' });
    // A different form, or a read that was not asked for again, starts afresh.
    const other: Action = { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 2, fields: fields.slice(0, 2), formKey: 'fedcba9876543210' } };
    expect(reducer(reducer(listed(), set(0, 'Ann')), read).answers).toEqual({});
    expect(reducer(reducer(listed(), set(0, 'Ann')), other).answers).toEqual({});
  });

  it('keeps the answers through a job, Cancel, a failure, "Go back to your file" and the result', () => {
    const typed = reducer(listed(), set(0, 'Ann'));
    const kept = [
      reducer(typed, { type: 'started' }),
      reducer(reducer(typed, { type: 'started' }), { type: 'back-to-files' }),
      reducer(reducer(typed, { type: 'started' }), { type: 'failed', failure: 'answer-refused' }),
      reducer(reducer(reducer(typed, { type: 'started' }), { type: 'failed', failure: 'answer-refused' }), { type: 'back-to-files' }),
      reducer(reducer(typed, { type: 'started' }), { type: 'finished', result: { name: 'a-filled.pdf', size: 10, extension: 'pdf' } }),
      reducer(reducer(typed, { type: 'started' }), { type: 'progressed', progress: { stage: 'writing', percent: 50 } }),
    ];
    for (const state of kept) {
      expect(state.answers).toEqual({ 0: 'Ann' });
      expect(state.form).toBe(typed.form);
    }
  });

  it('clears the form and answers on a new file, removing it, Start again, and a new reading', () => {
    const typed = reducer(reducer(listed(), set(0, 'Ann')), { type: 'fields-shown-more' });
    for (const state of [
      reducer(typed, add('b')),
      reducer(typed, { type: 'removed', id: 'a' }),
      reducer(typed, { type: 'reset' }),
      reducer(typed, { type: 'inspected', id: 'a', outcome: { kind: 'damaged' } }),
    ]) {
      expect(state.form).toBeNull();
      expect(state.answers).toEqual({});
      expect(state.fieldsShown).toBe(200);
    }
    // A new reading of the same file replaces the form and clears the answers.
    const again = reducer(typed, read);
    expect(again.form).not.toBe(typed.form);
    expect(again.answers).toEqual({});
    expect(again.fieldsShown).toBe(200);
    // Replacing the file from "Choose another file": the new one is listed before the old one is removed.
    const replaced = reducer(reducer(reducer(typed, add('b')), { type: 'removed', id: 'a' }), { type: 'inspected', id: 'b', outcome: { kind: 'ready', pages: 2, fields, formKey } });
    expect(replaced.form?.fileId).toBe('b');
    expect(replaced.answers).toEqual({});
  });

  it('shows the next batch, and does nothing without a form', () => {
    expect(reducer(listed(), { type: 'fields-shown-more' }).fieldsShown).toBe(400);
    const plain = play(add('a'));
    expect(reducer(plain, { type: 'fields-shown-more' })).toBe(plain);
  });

  it('keeps the turned-away reason on the entry, and only a known one', () => {
    for (const reason of ['xfa-only', 'too-many-fields', 'too-large-to-check'] as const) {
      const state = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'unsupported', reason } });
      expect(state.files[0]?.status).toBe('unsupported');
      expect(state.files[0]?.turnedAway).toBe(reason);
    }
    expect(play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'unsupported', reason: 'browser' } }).files[0]?.turnedAway).toBeUndefined();
    const read = play(add('a'), { type: 'inspected', id: 'a', outcome: { kind: 'unsupported', reason: 'xfa-only' } }, { type: 'inspected', id: 'a', outcome: { kind: 'unsupported' } });
    expect(read.files[0]?.turnedAway).toBeUndefined();
  });
});

describe('a placement in the state (add-page-placement)', () => {
  const places = [{ page: 1, left: 100, top: 200, width: 5000, height: 1500 }];
  const listed = (pages = 3): State =>
    [
      { type: 'added', files: [{ id: 'a', name: 'a.pdf', size: 10 }] },
      { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages } },
    ].reduce((now, action) => reducer(now, action as Action), initialState);
  const placed = () => reducer(listed(), { type: 'placement-set', key: 'places', places });

  it('is set only while listing, and only with the shape of places', () => {
    expect(placed().choices).toEqual({ places });
    expect(reducer(initialState, { type: 'placement-set', key: 'places', places }).choices).toEqual({});
    expect(reducer(listed(), { type: 'placement-set', key: 'places', places: [[1, 2]] as unknown as typeof places }).choices).toEqual({});
    expect(reducer(listed(), { type: 'placement-set', key: 'places', places: 'x' as unknown as typeof places }).choices).toEqual({});
    // An empty list is a placement with nothing placed.
    expect(reducer(placed(), { type: 'placement-set', key: 'places', places: [] }).choices).toEqual({ places: [] });
  });

  it('is kept through a job, Cancel, a failure and "Go back to your file"', () => {
    let state = reducer(placed(), { type: 'started' });
    expect(state.choices).toEqual({ places });
    state = reducer(state, { type: 'back-to-files' });
    expect(state.choices).toEqual({ places });
    state = reducer(reducer(state, { type: 'started' }), { type: 'failed', failure: 'placement-refused' });
    expect(state.failure).toBe('placement-refused');
    expect(reducer(state, { type: 'back-to-files' }).choices).toEqual({ places });
    state = reducer(reducer(placed(), { type: 'started' }), { type: 'finished', result: { name: 'a.txt', size: 3, extension: 'txt' } });
    expect(reducer(state, { type: 'back-to-files' }).choices).toEqual({ places });
  });

  it('is kept when the same file asks for its password again after a result', () => {
    let state = reducer(placed(), { type: 'password-again', ids: ['a'] });
    state = reducer(state, { type: 'reading-again', id: 'a' });
    state = reducer(state, { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } });
    expect(state.choices).toEqual({ places });
  });

  it('is cleared by "Start again", removing or replacing the file, a new reading, and leaving the page', () => {
    // "Start again" and leaving the page (pagehide calls clear('all'), which resets).
    expect(reducer(placed(), { type: 'reset' }).choices).toEqual({});
    // Removing the file.
    expect(reducer(placed(), { type: 'removed', id: 'a' }).choices).toEqual({});
    // Replacing it ("Choose another file" lists the new file before removing the old).
    const replaced = reducer(reducer(placed(), { type: 'added', files: [{ id: 'b', name: 'b.pdf', size: 10 }] }), { type: 'removed', id: 'a' });
    expect(replaced.choices).toEqual({});
    // A new reading of it.
    expect(reducer(placed(), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }).choices).toEqual({});
  });

  it('leaves other options alone when places are cleared', () => {
    const both = reducer(reducer(listed(), { type: 'option-set', key: 'way', value: 'b' }), { type: 'placement-set', key: 'places', places });
    const drawn = reducer(both, { type: 'drawing-set', key: 'drawing', drawing: [[1, 2, 3, 4]] });
    const replaced = reducer(drawn, { type: 'added', files: [{ id: 'b', name: 'b.pdf', size: 10 }] });
    expect(replaced.choices).toEqual({ way: 'b', drawing: [[1, 2, 3, 4]] });
  });
});

describe('a placement with contents in the state (add-placement-contents)', () => {
  const places = [
    { page: 1, left: 100, top: 200, width: 5000, height: 1500 },
    { page: 2, left: 100, top: 200, width: 5000, height: 1500 },
  ];
  const contents = [{ kind: 'box' }, { kind: 'label', text: 'Paid' }];
  const listed = (pages = 3): State =>
    [
      { type: 'added', files: [{ id: 'a', name: 'a.pdf', size: 10 }] },
      { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages } },
    ].reduce((now, action) => reducer(now, action as Action), initialState);
  const placed = () => reducer(listed(), { type: 'placement-set', key: 'places', places, contents: { key: 'items', items: contents } });

  it('sets the places and their contents in one action, only while listing', () => {
    expect(placed().choices).toEqual({ places, items: contents });
    expect(reducer(initialState, { type: 'placement-set', key: 'places', places, contents: { key: 'items', items: contents } }).choices).toEqual({});
    // Typing changes the contents alone, the places given again as they are.
    const typed = reducer(placed(), { type: 'placement-set', key: 'places', places, contents: { key: 'items', items: [contents[0]!, { kind: 'label', text: 'Paid in full' }] } });
    expect(typed.choices).toEqual({ places, items: [{ kind: 'box' }, { kind: 'label', text: 'Paid in full' }] });
    // Without contents, as before: the places alone.
    expect(reducer(listed(), { type: 'placement-set', key: 'places', places }).choices).toEqual({ places });
  });

  it('refuses lists out of step, or contents that are not a list of plain objects, by its light check', () => {
    const refuse = (items: unknown, key: unknown = 'items') => reducer(listed(), { type: 'placement-set', key: 'places', places, contents: { key, items } as never }).choices;
    expect(refuse([contents[0]])).toEqual({});
    expect(refuse([...contents, { kind: 'box' }])).toEqual({});
    expect(refuse('x')).toEqual({});
    expect(refuse([['box'], { kind: 'box' }])).toEqual({});
    expect(refuse([null, { kind: 'box' }])).toEqual({});
    expect(refuse(contents, 5)).toEqual({});
    // The contents key is never the places' own.
    expect(refuse(contents, 'places')).toEqual({});
  });

  it('keeps both keys through a job, Cancel, a failure and "Go back to your file"', () => {
    let state = reducer(placed(), { type: 'started' });
    expect(state.choices).toEqual({ places, items: contents });
    state = reducer(state, { type: 'back-to-files' });
    expect(state.choices).toEqual({ places, items: contents });
    state = reducer(reducer(state, { type: 'started' }), { type: 'failed', failure: 'placement-refused' });
    expect(reducer(state, { type: 'back-to-files' }).choices).toEqual({ places, items: contents });
    state = reducer(reducer(placed(), { type: 'started' }), { type: 'finished', result: { name: 'a.txt', size: 3, extension: 'txt' } });
    expect(reducer(state, { type: 'back-to-files' }).choices).toEqual({ places, items: contents });
  });

  it('clears both keys on "Start again", leaving the page, removing or replacing the file, and a new reading', () => {
    // "Start again", and pagehide, which calls clear('all') and so resets.
    expect(reducer(placed(), { type: 'reset' }).choices).toEqual({});
    expect(reducer(placed(), { type: 'removed', id: 'a' }).choices).toEqual({});
    const replaced = reducer(reducer(placed(), { type: 'added', files: [{ id: 'b', name: 'b.pdf', size: 10 }] }), { type: 'removed', id: 'a' });
    expect(replaced.choices).toEqual({});
    expect(reducer(placed(), { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }).choices).toEqual({});
  });

  it('clears any non-empty list of objects under an unrelated key with them: contents are cleared by their shape, not their key (design Risks)', () => {
    const other = reducer(placed(), { type: 'placement-set', key: 'unrelated', places: [{ page: 1, left: 0, top: 0, width: 1200, height: 1200 }] });
    expect(Object.keys(other.choices).sort()).toEqual(['items', 'places', 'unrelated']);
    expect(reducer(other, { type: 'removed', id: 'a' }).choices).toEqual({});
  });
});

describe('pictures for placed items in the state (add-placement-pictures)', () => {
  const box = { page: 1, left: 1000, top: 2000, width: 14400, height: 4800 };
  const photo = { page: 1, left: 1000, top: 2000, width: 14400, height: 14400 };
  const photo2 = { page: 2, left: 0, top: 0, width: 14400, height: 14400 };
  const listed = (): State =>
    [
      { type: 'added', files: [{ id: 'a', name: 'a.pdf', size: 10 }] },
      { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } },
    ].reduce((now, action) => reducer(now, action as Action), initialState);
  const set = (places: object[], items: object[]): Action => ({ type: 'placement-set', key: 'places', places: places as never, contents: { key: 'items', items: items as never } });
  const placed = () => reducer(listed(), set([box, photo, photo2], [{ kind: 'box' }, { kind: 'photo' }, { kind: 'photo' }]));
  const chosen = (index: number, token: string, name = 'wide.jpg', status: 'reading' | 'refused' = 'reading', kind = 'photo'): Action => ({ type: 'item-picture-chosen', key: 'places', contentsKey: 'items', index, token, kind, name, size: 51_140, status });
  const read = (token: string, outcome: object = { kind: 'ready', pixels: 3_000_000, width: 2000, height: 1500, work: 0 }): Action => ({ type: 'item-picture-read', token, outcome: outcome as never, minSide: 12 });
  const items = (state: State) => state.choices.items as unknown as { kind: string; picture?: string }[];
  const places = (state: State) => state.choices.places as unknown as { width: number; height: number; left: number; top: number }[];
  const play2 = (state: State, ...actions: Action[]) => actions.reduce(reducer, state);

  it('writes the token into the item and makes its entry, only while listing, for an item of that kind with no words', () => {
    const state = reducer(placed(), chosen(1, 'item-1'));
    expect(items(state)[1]).toEqual({ kind: 'photo', picture: 'item-1' });
    expect(state.itemPictures['item-1']).toEqual({ key: 'places', contentsKey: 'items', kind: 'photo', name: 'wide.jpg', size: 51_140, status: 'reading' });
    expect(reducer(reducer(placed(), { type: 'started' }), chosen(1, 'item-1')).itemPictures).toEqual({});
    expect(reducer(placed(), chosen(0, 'item-1')).itemPictures).toEqual({});
    expect(reducer(placed(), chosen(5, 'item-1')).itemPictures).toEqual({});
    expect(reducer(placed(), chosen(1, 'photo.jpg')).itemPictures).toEqual({});
    expect(reducer(placed(), chosen(1, 'item-x')).itemPictures).toEqual({});
    // A token already used is never used again.
    expect(reducer(state, chosen(2, 'item-1')).itemPictures['item-1']?.name).toBe('wide.jpg');
    expect(items(reducer(state, chosen(2, 'item-1')))[2]).toEqual({ kind: 'photo' });
  });

  it('takes a read only for an entry still being read, and shapes the box to the picture', () => {
    let state = play2(placed(), chosen(1, 'item-1'), read('item-1'));
    expect(state.itemPictures['item-1']).toMatchObject({ status: 'ready', pixels: 3_000_000, work: 0, shown: { width: 2000, height: 1500 }, minSide: 12, shaped: true });
    expect(places(state)[1]).toEqual({ page: 1, left: 1000, top: 3800, width: 14400, height: 10800 });
    // A later read changes nothing.
    state = reducer(state, read('item-1', { kind: 'damaged' }));
    expect(state.itemPictures['item-1']?.status).toBe('ready');
    // A read before listing, or for a token never chosen, changes nothing.
    expect(reducer(placed(), read('item-9')).itemPictures).toEqual({});
    expect(play2(placed(), chosen(1, 'item-1'), { type: 'started' }, read('item-1')).itemPictures['item-1']?.status).toBe('reading');
  });

  it('leaves the box as it was for a picture too narrow, with no shaped mark', () => {
    const state = play2(placed(), chosen(1, 'item-1', 'narrow.png'), read('item-1', { kind: 'ready', pixels: 20_000, width: 2000, height: 10, work: 81_024 }));
    expect(state.itemPictures['item-1']).toMatchObject({ status: 'ready' });
    expect(state.itemPictures['item-1']?.shaped).toBeUndefined();
    expect(places(state)[1]).toEqual(photo);
  });

  it('records each problem, and a ready answer with no size or work as damaged', () => {
    expect(play2(placed(), chosen(1, 'item-1'), read('item-1', { kind: 'damaged' })).itemPictures['item-1']?.status).toBe('damaged');
    expect(play2(placed(), chosen(1, 'item-1'), read('item-1', { kind: 'unsupported' })).itemPictures['item-1']?.status).toBe('unsupported');
    expect(play2(placed(), chosen(1, 'item-1', 'bomb.png'), read('item-1', { kind: 'over-budget', work: 34_358_756_359 })).itemPictures['item-1']).toMatchObject({ status: 'over-budget', work: 34_358_756_359 });
    expect(play2(placed(), chosen(1, 'item-1'), read('item-1', { kind: 'ready', pixels: 6 })).itemPictures['item-1']?.status).toBe('damaged');
    // A wrong pick keeps its token, with no held copy, and replaces the ready picture before it.
    const refused = play2(placed(), chosen(1, 'item-1'), read('item-1'), chosen(1, 'item-2', 'notes.txt', 'refused'));
    expect(refused.itemPictures).toEqual({ 'item-2': expect.objectContaining({ name: 'notes.txt', status: 'refused' }) });
    expect(items(refused)[1]).toEqual({ kind: 'photo', picture: 'item-2' });
  });

  it("refuses the last pick past the job's budget, keeping its work, and never an earlier one", () => {
    const big = (work: number) => ({ kind: 'ready', pixels: 6, width: 3, height: 2, work });
    const gb = 1024 ** 3;
    let state = play2(placed(), chosen(1, 'item-1'), read('item-1', big(1.8 * gb)), chosen(2, 'item-2'), read('item-2', big(0.4 * gb)));
    expect(state.itemPictures['item-1']?.status).toBe('ready');
    expect(state.itemPictures['item-2']).toMatchObject({ status: 'over-job-budget', work: 0.4 * gb, shown: { width: 3, height: 2 }, minSide: 12 });
    expect(places(state)[2]).toEqual(photo2);
    // Removing the other item sets the refused one back to ready, and shapes it then.
    state = reducer(state, set([box, photo2], [{ kind: 'box' }, { kind: 'photo', picture: 'item-2' }]));
    expect(state.itemPictures['item-1']).toBeUndefined();
    expect(state.itemPictures['item-2']).toMatchObject({ status: 'ready', shaped: true });
    expect(places(state)[1]).toEqual({ page: 2, left: 0, top: 2400, width: 14400, height: 9600 });
    // Replacing the earlier picture with a smaller one does the same.
    let again = play2(placed(), chosen(1, 'item-1'), read('item-1', big(1.8 * gb)), chosen(2, 'item-2'), read('item-2', big(0.4 * gb)));
    again = play2(again, chosen(1, 'item-3'), read('item-3', big(0.1 * gb)));
    expect(again.itemPictures['item-2']?.status).toBe('ready');
    expect(again.itemPictures['item-3']?.status).toBe('ready');
    // A ready picture is never made refused: an earlier refused one does not take its room.
    const three = play2(listed(), set([photo, photo, photo], [{ kind: 'photo' }, { kind: 'photo' }, { kind: 'photo' }]), chosen(0, 'item-1'), read('item-1', big(1.5 * gb)), chosen(1, 'item-2'), read('item-2', big(1 * gb)), chosen(2, 'item-3'), read('item-3', big(0.4 * gb)));
    expect([three.itemPictures['item-1']?.status, three.itemPictures['item-2']?.status, three.itemPictures['item-3']?.status]).toEqual(['ready', 'over-job-budget', 'ready']);
    const removedFirst = reducer(three, set([photo, photo], [{ kind: 'photo', picture: 'item-2' }, { kind: 'photo', picture: 'item-3' }]));
    expect([removedFirst.itemPictures['item-2']?.status, removedFirst.itemPictures['item-3']?.status]).toEqual(['ready', 'ready']);
  });

  it('keeps a token on placement-set only where the content held it, for the same kind, and at most once', () => {
    const state = reducer(placed(), chosen(1, 'item-1'));
    // Kept as it moves with its item when an earlier item is removed.
    const moved = reducer(state, set([photo, photo2], [{ kind: 'photo', picture: 'item-1' }, { kind: 'photo' }]));
    expect(items(moved)).toEqual([{ kind: 'photo', picture: 'item-1' }, { kind: 'photo' }]);
    expect(moved.itemPictures['item-1']).toBeDefined();
    // A forged token, a known token copied to a later place, and a token moved to another kind are dropped.
    const forged = reducer(state, set([box, photo, photo2], [{ kind: 'box' }, { kind: 'photo', picture: 'item-1' }, { kind: 'photo', picture: 'item-7' }]));
    expect(items(forged)[2]).toEqual({ kind: 'photo' });
    const copied = reducer(state, set([box, photo, photo2], [{ kind: 'box' }, { kind: 'photo', picture: 'item-1' }, { kind: 'photo', picture: 'item-1' }]));
    expect(items(copied).map((each) => each.picture)).toEqual([undefined, 'item-1', undefined]);
    const otherKind = reducer(state, set([box, photo, photo2], [{ kind: 'box', picture: 'item-1' }, { kind: 'photo' }, { kind: 'photo' }]));
    expect(items(otherKind)[0]).toEqual({ kind: 'box' });
    expect(otherKind.itemPictures).toEqual({});
  });

  it('prunes an entry after every action that leaves no item naming it', () => {
    const state = play2(placed(), chosen(1, 'item-1'), chosen(2, 'item-2'));
    // Removing its item.
    expect(Object.keys(reducer(state, set([box, photo2], [{ kind: 'box' }, { kind: 'photo', picture: 'item-2' }])).itemPictures)).toEqual(['item-2']);
    // A new pick for the item forgets the old picture.
    expect(Object.keys(reducer(state, chosen(1, 'item-3')).itemPictures).sort()).toEqual(['item-2', 'item-3']);
  });

  it('keeps item pictures through a job, Cancel, a failure, the result and "Go back to your file", and when the password is asked again', () => {
    const ready = play2(placed(), chosen(1, 'item-1'), read('item-1'));
    let state = play2(ready, { type: 'started' }, { type: 'back-to-files' });
    expect(state.itemPictures).toEqual(ready.itemPictures);
    state = play2(state, { type: 'started' }, { type: 'failed', failure: 'picture-refused' }, { type: 'back-to-files' });
    expect(state.itemPictures).toEqual(ready.itemPictures);
    state = play2(state, { type: 'started' }, { type: 'finished', result: { name: 'a.txt', size: 3, extension: 'txt' } }, { type: 'back-to-files' });
    expect(state.itemPictures).toEqual(ready.itemPictures);
    state = play2(state, { type: 'password-again', ids: ['a'] }, { type: 'reading-again', id: 'a' }, { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } });
    expect(state.itemPictures).toEqual(ready.itemPictures);
    expect(items(state)[1]).toEqual({ kind: 'photo', picture: 'item-1' });
  });

  it('clears item pictures on "Start again" and leaving the page, removing or replacing the file, and a new reading', () => {
    const ready = play2(placed(), chosen(1, 'item-1'), read('item-1'));
    expect(reducer(ready, { type: 'reset' }).itemPictures).toEqual({});
    expect(reducer(ready, { type: 'removed', id: 'a' }).itemPictures).toEqual({});
    expect(play2(ready, { type: 'added', files: [{ id: 'b', name: 'b.pdf', size: 10 }] }, { type: 'removed', id: 'a' }).itemPictures).toEqual({});
    expect(reducer(ready, { type: 'added', files: [{ id: 'b', name: 'b.pdf', size: 10 }] }).itemPictures).toEqual({});
    expect(reducer(ready, { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }).itemPictures).toEqual({});
  });
});

describe('a shaped box set again from an older place (add-placement-pictures, stage 2)', () => {
  const photo = { page: 1, left: 1000, top: 2000, width: 14400, height: 14400 };
  const start = [
    { type: 'added', files: [{ id: 'a', name: 'a.pdf', size: 10 }] },
    { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } },
    { type: 'placement-set', key: 'places', places: [photo], contents: { key: 'items', items: [{ kind: 'photo' }] } },
    { type: 'item-picture-chosen', key: 'places', contentsKey: 'items', index: 0, token: 'item-1', kind: 'photo', name: 'wide.jpg', size: 1, status: 'reading' },
    { type: 'item-picture-read', token: 'item-1', outcome: { kind: 'ready', pixels: 3_000_000, width: 2000, height: 1500, work: 0 }, minSide: 12 },
  ] as Action[];
  const shaped = start.reduce(reducer, initialState);
  const set = (place: object) => reducer(shaped, { type: 'placement-set', key: 'places', places: [place as never], contents: { key: 'items', items: [{ kind: 'photo', picture: 'item-1' }] } });

  it("clears `shaped` when a place set later no longer has the picture's shape, such as from a drag begun before the reshape", () => {
    expect(shaped.itemPictures['item-1']?.shaped).toBe(true);
    // The pre-reshape square, moved by a drag that began before the read answered.
    expect(set({ ...photo, left: 3000 }).itemPictures['item-1']?.shaped).toBeUndefined();
  });

  it('keeps `shaped` for a move, and for a size kept to the shape within whole-hundredth rounding', () => {
    expect(set({ page: 1, left: 5000, top: 3800, width: 14400, height: 10800 }).itemPictures['item-1']?.shaped).toBe(true);
    expect(set({ page: 1, left: 1000, top: 3800, width: 9601, height: 7201 }).itemPictures['item-1']?.shaped).toBe(true);
  });
});

describe("a pick the page could not see taken in time (add-placement-pictures, stage 2 round 2)", () => {
  const base = [
    { type: 'added', files: [{ id: 'a', name: 'a.pdf', size: 10 }] },
    { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } },
    { type: 'placement-set', key: 'places', places: [{ page: 1, left: 0, top: 0, width: 14400, height: 14400 }], contents: { key: 'items', items: [{ kind: 'photo' }] } },
  ] as Action[];
  const chosen = (index: number): Action => ({ type: 'item-picture-chosen', key: 'places', contentsKey: 'items', index, token: 'item-1', kind: 'photo', name: 'wide.jpg', size: 1, status: 'reading' });
  const damaged: Action = { type: 'item-picture-read', token: 'item-1', outcome: { kind: 'damaged' }, minSide: 1 };

  it('is answered as damaged when the reducer took it, so it never stays being read', () => {
    expect([...base, chosen(0), damaged].reduce(reducer, initialState).itemPictures['item-1']?.status).toBe('damaged');
  });

  it('changes nothing when the reducer refused it', () => {
    const refused = [...base, chosen(5)].reduce(reducer, initialState);
    expect(reducer(refused, damaged)).toBe(refused);
  });
});
