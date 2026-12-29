// The job step of useToolRun's `start` (src/hooks/run-job.ts), with a made-up client: what it gives back, and
// that a job which finished with a file or with no new file has forgotten the new password and the input file's
// own password by the time it returns, before anything else could clear them, while a failure, a run that throws
// and Cancel keep them.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Progress } from '../../src/engines/types';
import { runJob, type Job } from '../../src/hooks/run-job';
import type { NewPasswords } from '../../src/widget/options';
import { ToolError, type RunResult } from '../../src/workers/client';

const typed = 'Qz7 pw#%@ Kv4';

/** A holder like useToolRun's, and a job whose client answers with `answer`. */
function setUp(answer: () => Promise<RunResult>, hasNoSmallerWords = false) {
  const holder: { current: NewPasswords } = { current: { newPassword: { first: typed, again: typed } } };
  // Like useToolRun's map of each listed file's own password.
  const inputPasswords = new Map([['f1', 'open-sesame']]);
  // Which forgets ran, in order, so a test can tell they ran before the job returned.
  const order: string[] = [];
  const sent: { options?: Record<string, unknown>; passwords?: (string | undefined)[] } = {};
  const progress: Progress[] = [];
  const job: Job = {
    client: {
      async run(_files, passwords, options, onProgress) {
        sent.options = options;
        sent.passwords = passwords;
        onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
        return answer();
      },
    },
    inputs: [new Blob(['%PDF-1.7'])],
    passwords: [...inputPasswords.values()],
    options: { newPassword: holder.current.newPassword!.first },
    hasNoSmallerWords,
    onProgress: (step) => progress.push(step),
    forgetNewPasswords: () => {
      order.push('new');
      holder.current = {};
    },
    forgetInputPasswords: () => {
      order.push('input');
      inputPasswords.clear();
    },
  };
  return { holder, inputPasswords, order, sent, progress, job };
}

describe('runJob', () => {
  it('a run that gives a file: the file, and the new password forgotten as it returns', async () => {
    const output = new Uint8Array([1, 2, 3]);
    const { holder, inputPasswords, order, sent, progress, job } = setUp(async () => ({ outputs: [output] }));
    const outcome = await runJob(job);
    expect(holder.current).toEqual({});
    // The input file's own password, forgotten by runJob itself as it returns, beside the new password.
    expect(inputPasswords.size).toBe(0);
    expect(order).toEqual(['new', 'input']);
    expect(outcome).toEqual({ kind: 'file', output, parts: undefined });
    expect(sent).toEqual({ options: { newPassword: typed }, passwords: ['open-sesame'] });
    expect(progress).toEqual([{ stage: 'reading', unit: 'file', done: 0, total: 1 }]);
  });

  it('hands a chosen certificate to the client, by itself', async () => {
    const { job } = setUp(async () => ({ outputs: [new Uint8Array([1])] }));
    const seen: unknown[] = [];
    const client: Job['client'] = { run: async (...args) => (seen.push(args.at(-1)), { outputs: [new Uint8Array([1])] }) };
    const certificate = { key: 'certificate', file: new Blob(['0']), password: 'x' };
    await runJob({ ...job, client, certificate });
    expect(seen).toEqual([certificate]);
  });

  it('a zip of several files: the zip and how many it holds', async () => {
    const output = new Uint8Array([9]);
    const { job } = setUp(async () => ({ outputs: [output], parts: 3 }));
    expect(await runJob(job)).toEqual({ kind: 'file', output, parts: 3 });
  });

  it('a run that gives no new file, for a tool with words for it: no new file, and the new password forgotten', async () => {
    const { holder, inputPasswords, order, job } = setUp(async () => ({ outputs: [] }), true);
    expect(await runJob(job)).toEqual({ kind: 'no-new-file' });
    expect(holder.current).toEqual({});
    expect(inputPasswords.size).toBe(0);
    expect(order).toEqual(['new', 'input']);
  });

  it('no file from a tool without words for it is the engine failure, and keeps the new password', async () => {
    const { holder, inputPasswords, order, job } = setUp(async () => ({ outputs: [] }), false);
    expect(await runJob(job)).toEqual({ kind: 'failed', failure: 'engine' });
    expect(holder.current).toEqual({ newPassword: { first: typed, again: typed } });
    expect(inputPasswords.get('f1')).toBe('open-sesame');
    expect(order).toEqual([]);
  });

  it('an engine failure keeps the new password and the input password, and gives its kind', async () => {
    for (const kind of ['engine', 'memory', 'output-limit', 'password-refused', 'engine-load'] as const) {
      const { holder, inputPasswords, order, job } = setUp(async () => Promise.reject(new ToolError(kind)));
      expect(await runJob(job)).toEqual({ kind: 'failed', failure: kind });
      expect(holder.current).toEqual({ newPassword: { first: typed, again: typed } });
      expect(inputPasswords.get('f1')).toBe('open-sesame');
      expect(order).toEqual([]);
    }
  });

  it("gives a page-too-large failure's page number in its outcome", async () => {
    const { job } = setUp(async () => Promise.reject(new ToolError('page-too-large', 14)));
    expect(await runJob(job)).toEqual({ kind: 'failed', failure: 'page-too-large', page: 14 });
  });

  it("gives an output-too-large failure's limit in its outcome, and none for the work stop (PDF to text)", async () => {
    const sized = setUp(async () => Promise.reject(new ToolError('output-too-large', undefined, undefined, 268_435_456)));
    expect(await runJob(sized.job)).toEqual({ kind: 'failed', failure: 'output-too-large', limit: 268_435_456 });
    const work = setUp(async () => Promise.reject(new ToolError('output-too-large')));
    expect(await runJob(work.job)).toEqual({ kind: 'failed', failure: 'output-too-large' });
  });

  it("gives a file-damaged failure's file number in its outcome (stage 2, code C1)", async () => {
    const { job } = setUp(async () => Promise.reject(new ToolError('file-damaged', undefined, 2)));
    expect(await runJob(job)).toEqual({ kind: 'failed', failure: 'file-damaged', file: 2 });
  });

  it('a run that throws something else is the engine failure, and keeps the new password and the input password', async () => {
    const { holder, inputPasswords, order, job } = setUp(async () => Promise.reject(new Error('broken')));
    expect(await runJob(job)).toEqual({ kind: 'failed', failure: 'engine' });
    expect(holder.current).toEqual({ newPassword: { first: typed, again: typed } });
    expect(inputPasswords.get('f1')).toBe('open-sesame');
    expect(order).toEqual([]);
  });

  it('Cancel keeps the new password and the input password', async () => {
    const { holder, inputPasswords, order, job } = setUp(async () => Promise.reject(new ToolError('cancelled')));
    expect(await runJob(job)).toEqual({ kind: 'cancelled' });
    expect(holder.current).toEqual({ newPassword: { first: typed, again: typed } });
    expect(inputPasswords.get('f1')).toBe('open-sesame');
    expect(order).toEqual([]);
  });
});

describe('JobTurn: which job is the page’s, and whether it has made its file (stage 2, code C3)', () => {
  it('a job is current until the next starts, Start again or unmount ends it, checked at once with no state read', async () => {
    const { JobTurn } = await import('../../src/hooks/run-job');
    const turns = new JobTurn();
    const first = turns.begin();
    expect(turns.isCurrent(first)).toBe(true);
    const second = turns.begin();
    expect(turns.isCurrent(first)).toBe(false);
    expect(turns.isCurrent(second)).toBe(true);
    turns.end();
    expect(turns.isCurrent(second)).toBe(false);
  });

  it('Cancel ends a job that has not made its file, and does nothing once it has', async () => {
    const { JobTurn } = await import('../../src/hooks/run-job');
    const turns = new JobTurn();
    const running = turns.begin();
    expect(turns.cancel()).toBe(true);
    expect(turns.isCurrent(running)).toBe(false);
    const made = turns.begin();
    turns.produced(made);
    // The file exists and the passwords are already forgotten: Cancel is ignored and the result is shown.
    expect(turns.cancel()).toBe(false);
    expect(turns.isCurrent(made)).toBe(true);
    // Start again still ends it.
    turns.end();
    expect(turns.isCurrent(made)).toBe(false);
  });

  it('a late "produced" from an older job changes nothing', async () => {
    const { JobTurn } = await import('../../src/hooks/run-job');
    const turns = new JobTurn();
    const old = turns.begin();
    const now = turns.begin();
    turns.produced(old);
    expect(turns.cancel()).toBe(true);
    expect(turns.isCurrent(now)).toBe(false);
  });
});

describe('placed items\' pictures (add-placement-pictures)', async () => {
  const { forgetItemFiles } = await import('../../src/hooks/run-job');
  const { reducer, initialState } = await import('../../src/widget/state');
  type Action = import('../../src/widget/state').Action;
  const listed = [
    { type: 'added', files: [{ id: 'a', name: 'a.pdf', size: 10 }] },
    { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } },
    { type: 'placement-set', key: 'places', places: [1, 2].map(() => ({ page: 1, left: 0, top: 0, width: 1200, height: 1200 })), contents: { key: 'items', items: [{ kind: 'photo' }, { kind: 'photo' }] } },
    { type: 'item-picture-chosen', key: 'places', contentsKey: 'items', index: 0, token: 'item-1', kind: 'photo', name: 'a.jpg', size: 1, status: 'reading' },
    { type: 'item-picture-chosen', key: 'places', contentsKey: 'items', index: 1, token: 'item-2', kind: 'photo', name: 'b.jpg', size: 1, status: 'reading' },
  ] as Action[];
  const state = listed.reduce(reducer, initialState);
  const held = ['picture', 'item-1', 'item-2'];

  it('forgets no copy while every item names it, and never an option picture', () => {
    expect(forgetItemFiles(held, state.itemPictures)).toEqual([]);
  });

  it("forgets a removed item's copy, a replaced pick's, and every copy after a new reading", () => {
    const removed = reducer(state, { type: 'placement-set', key: 'places', places: [{ page: 1, left: 0, top: 0, width: 1200, height: 1200 }], contents: { key: 'items', items: [{ kind: 'photo', picture: 'item-2' }] } });
    expect(forgetItemFiles(held, removed.itemPictures)).toEqual(['item-1']);
    const repicked = reducer(state, { type: 'item-picture-chosen', key: 'places', contentsKey: 'items', index: 0, token: 'item-3', kind: 'photo', name: 'c.jpg', size: 1, status: 'reading' });
    expect(forgetItemFiles([...held, 'item-3'], repicked.itemPictures)).toEqual(['item-1']);
    const read = reducer(state, { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } });
    expect(forgetItemFiles(held, read.itemPictures)).toEqual(['item-1', 'item-2']);
  });

  it('keeps every copy when the file asks for its password again after a result', () => {
    const again = [{ type: 'password-again', ids: ['a'] }, { type: 'reading-again', id: 'a' }, { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 3 } }] as Action[];
    expect(forgetItemFiles(held, again.reduce(reducer, state).itemPictures)).toEqual([]);
  });

  it('sends the item pictures beside the files, by reference', async () => {
    const pictures = { key: 'pictures', files: [null, new Blob(['x'])] };
    let got: unknown;
    const job: Job = {
      client: {
        async run(_files, _passwords, _options, _onProgress, _zip, _pictures, itemPictures) {
          got = itemPictures;
          return { outputs: [new Uint8Array([1])] };
        },
      },
      inputs: [new Blob(['%PDF'])],
      passwords: [undefined],
      options: {},
      itemPictures: pictures,
      hasNoSmallerWords: false,
      onProgress: () => {},
      forgetNewPasswords: () => {},
      forgetInputPasswords: () => {},
    };
    await runJob(job);
    expect(got).toBe(pictures);
  });
});

describe('the picking code for placed items\' pictures (add-placement-pictures, privacy)', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const slot = read('../../src/components/ItemPictureSlot/ItemPictureSlot.tsx');
  const hook = read('../../src/hooks/useToolRun.ts');
  const pick = hook.slice(hook.indexOf('const pickItemPicture = useCallback('), hook.indexOf('// A held copy no item names any more'));

  it('never makes an address for a picture, reads past its first bytes, or writes to storage', () => {
    expect(pick.length).toBeGreaterThan(200);
    for (const code of [slot, pick]) {
      expect(code).not.toMatch(/createObjectURL|localStorage|sessionStorage|indexedDB|document\.cookie|FileReader|\.text\(\)|\.stream\(\)|console\.|history\.|location\.|<img/);
    }
    // The one read on the page: the first bytes, for the type.
    expect([...pick.matchAll(/arrayBuffer\(/g)]).toHaveLength(1);
    expect(pick).toContain('file.slice(0, sniffLength).arrayBuffer()');
    expect(slot).not.toContain('arrayBuffer');
    // The copy held carries no name.
    expect(pick).toContain('file.slice(0, file.size, file.type)');
  });
});
