// The worker's side of the page-tree check (fix-page-tree-counts, tasks 4.2 and 4.3): the walked page ids are taken off
// a reading outcome before it is checked and posted, PDF.js's page count and first and last pages are compared with them
// at every reading, once PDF.js's set has settled (held to one limit per worker, fix-reading-comparison), every thumbnail and preview is compared as it is drawn, and the new reason is accepted only in its exact
// shape and only from an engine whose reading loads qpdf.

import { describe, expect, it } from 'vitest';
import type { EngineModule, InspectOutcome } from '../../src/engines/types';
import { treeReasons, turnedAwayReasons } from '../../src/widget/form-limits';
import { isFromWorker, isInspectOutcome, type FromWorker } from '../../src/workers/messages';
import { createHandler, declared, splitWalked, type KeptDocument } from '../../src/workers/worker-core';

const blob = (text: string) => new Blob([text]);
const walked = ['4 0 R', '6 0 R', '8 0 R'];
const box = { width: 104, height: 136 };

type Seen = { events: string[]; posted: FromWorker[] };

/** A worker whose engine reads `outcome` (with the walk unless told not to) and whose PDF.js document finds `refs`. */
function worker({
  outcome = { kind: 'ready', pages: 3, walkedPages: walked } as InspectOutcome & Record<string, unknown>,
  refs = walked as (string | Error)[],
  count = 3,
  open = 'opens' as 'opens' | 'refuses',
  loads = { read: ['qpdf'], job: ['qpdf'] } as EngineModule['loads'],
} = {}) {
  const seen: Seen = { events: [], posted: [] };
  const engine: EngineModule = {
    loads,
    run: async () => [],
    inspect: async () => {
      seen.events.push('reading started');
      await Promise.resolve();
      seen.events.push('reading done');
      return outcome;
    },
  };
  const handle = createHandler({
    loadEngine: async () => engine,
    libraries: { qpdf: async () => ({}), pdfjs: async () => ({}) },
    tools: {},
    post: (message) => seen.posted.push(message),
    settleHoldMs: 50,
    openDocument: async () => {
      seen.events.push('opened');
      if (open === 'refuses') throw new Error('past a bound');
      const doc: KeptDocument = {
        pages: count,
        pageRef: async (page) => {
          seen.events.push(`asked page ${page}`);
          const found = refs[page - 1];
          if (found instanceof Error) throw found;
          if (found === undefined) throw new Error('No such page.');
          return found;
        },
        render: async () => new Uint8Array([7]),
        size: async () => ({ width: 595, height: 842 }),
        preview: async () => new Uint8Array([8]),
        close: async () => {
          seen.events.push('closed');
        },
      };
      return doc;
    },
  });
  const read = () => handle({ type: 'inspect', requestId: 1, toolId: 'delete-pdf-pages', file: blob('x'), documentKey: 'f1' });
  const inspected = () => seen.posted.find((message) => message.type === 'inspected' || message.type === 'failed');
  return { handle, seen, read, inspected };
}

describe('at reading', () => {
  it('posts the outcome without the walked ids, after PDF.js finds the same count and first and last pages', async () => {
    const { read, inspected, seen } = worker();
    await read();
    expect(inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
    expect(JSON.stringify(seen.posted)).not.toContain('R"');
    expect(seen.posted.every((message) => isFromWorker(message))).toBe(true);
    // The reading (its qpdf inside it) finished before PDF.js opened the file, and the document was closed again.
    expect(seen.events).toEqual(['reading started', 'reading done', 'opened', 'asked page 1', 'asked page 3', 'closed']);
  });

  it('calls the file damaged when PDF.js counts other pages', async () => {
    const { read, inspected } = worker({ count: 4 });
    await read();
    expect(inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'damaged' } });
  });

  it('calls the file damaged when PDF.js finds another first or last page', async () => {
    for (const refs of [['9 0 R', '6 0 R', '8 0 R'], ['4 0 R', '6 0 R', '9 0 R'], ['4 1 R', '6 0 R', '8 0 R']]) {
      const { read, inspected } = worker({ refs });
      await read();
      expect(inspected(), refs.join()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'damaged' } });
    }
  });

  it('leaves the qpdf check alone to decide when PDF.js cannot open the file within its bounds, or cannot find a page', async () => {
    const refused = worker({ open: 'refuses' });
    await refused.read();
    expect(refused.inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
    const lost = worker({ refs: ['4 0 R', '6 0 R', new Error('past a bound')] });
    await lost.read();
    expect(lost.inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
  });

  it('compares nothing for an outcome with no walk, and drops ids that are not object ids, one for each page', async () => {
    const plain = worker({ outcome: { kind: 'ready', pages: 3 } });
    await plain.read();
    expect(plain.seen.events).not.toContain('opened');
    const odd = worker({ outcome: { kind: 'ready', pages: 3, walkedPages: ['4 0 R', 'x', '8 0 R'] } });
    await odd.read();
    expect(odd.inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
    expect(odd.seen.events).not.toContain('opened');
  });
});

/**
 * A worker whose PDF.js set arrives only when `arrive()` is called, or fails on `fail()` (fix-reading-comparison). Its
 * PDF.js document finds `refs`, and opens only once the set has arrived, as the real one needs PDF.js's code.
 */
function heldWorker({ refs = walked as string[], count = 3, hold = 50 } = {}) {
  const events: string[] = [];
  const posted: FromWorker[] = [];
  let arrive!: () => void;
  let fail!: () => void;
  let arrived = false;
  const set = new Promise<void>((resolve, reject) => {
    arrive = () => {
      arrived = true;
      resolve();
    };
    fail = () => reject(new Error('refused'));
  });
  set.catch(() => {});
  let reads = 0;
  const handle = createHandler({
    loadEngine: async () =>
      ({
        loads: { read: ['qpdf'], job: [] },
        run: async () => [],
        inspect: async () => {
          reads += 1;
          if (reads > 1 && failSecond) throw new Error('unreadable');
          return { kind: 'ready', pages: 3, walkedPages: walked };
        },
      }) as EngineModule,
    libraries: { qpdf: async () => ({}), pdfjs: () => set },
    tools: {},
    post: (message) => posted.push(message),
    settleHoldMs: hold,
    openDocument: async () => {
      if (!arrived) throw new Error('PDF.js is not here');
      events.push('opened');
      return {
        pages: count,
        pageRef: async (page: number) => refs[page - 1]!,
        render: async () => new Uint8Array([7]),
        size: async () => ({ width: 595, height: 842 }),
        preview: async () => new Uint8Array([8]),
        close: async () => {
          events.push('closed');
        },
      } satisfies KeptDocument;
    },
  });
  let failSecond = false;
  const read = (requestId: number, documentKey = 'f1') => handle({ type: 'inspect', requestId, toolId: 'delete-pdf-pages', file: blob('x'), documentKey });
  const answers = () => posted.filter((message) => message.type === 'inspected' || message.type === 'failed');
  return { handle, events, posted, read, answers, arrive: () => arrive(), fail: () => fail(), failNext: () => (failSecond = true) };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a reading waits for PDF.js, held to the limit', () => {
  it('posts nothing while PDF.js is arriving, then opens, compares and posts once', async () => {
    const w = heldWorker({ hold: 60_000 });
    const reading = w.read(1);
    await wait(20);
    expect(w.answers()).toEqual([]);
    expect(w.events).toEqual([]);
    w.arrive();
    await reading;
    expect(w.answers()).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } }]);
    expect(w.events).toEqual(['opened', 'closed']);
  });

  it('posts damaged once when PDF.js, arriving after the reading, counts other pages', async () => {
    const w = heldWorker({ hold: 60_000, count: 4 });
    const reading = w.read(1);
    await wait(20);
    w.arrive();
    await reading;
    expect(w.answers()).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'damaged' } }]);
  });

  it('past the hold, posts the qpdf outcome uncompared, and a later drawing in that worker is still compared', async () => {
    const w = heldWorker({ refs: ['4 0 R', '7 0 R', '8 0 R'] });
    await w.read(1);
    expect(w.answers()).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } }]);
    expect(w.events).toEqual([]);
    // The set arrives just after the hold: drawings are compared with the walk kept.
    w.arrive();
    await wait(0);
    w.posted.length = 0;
    await w.handle({ type: 'thumbnail', requestId: 2, toolId: 'delete-pdf-pages', file: blob('x'), page: 2, box, documentKey: 'f1' });
    expect(w.posted.filter((message) => message.type !== 'prepared')).toEqual([
      { type: 'tree-mismatch', requestId: 2, documentKey: 'f1' },
      { type: 'thumbnail', requestId: 2, image: null },
    ]);
  });

  it('when the thumbnail code fails to load, the qpdf check decides, posted once the set has settled', async () => {
    const w = heldWorker({ hold: 60_000, count: 4 });
    const reading = w.read(1);
    await wait(20);
    expect(w.answers()).toEqual([]);
    w.fail();
    await reading;
    expect(w.answers()).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } }]);
  });

  it('waits one hold for the whole worker: a second reading, and a failure, after it post at once', async () => {
    const w = heldWorker({ hold: 80 });
    const first = Date.now();
    await w.read(1);
    expect(Date.now() - first).toBeGreaterThanOrEqual(70);
    const second = Date.now();
    await w.read(2, 'f2');
    w.failNext();
    await w.read(3, 'f3');
    expect(Date.now() - second).toBeLessThan(60);
    expect(w.answers()).toEqual([
      { type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } },
      { type: 'inspected', requestId: 2, outcome: { kind: 'ready', pages: 3 } },
      { type: 'failed', requestId: 3, kind: 'engine' },
    ]);
  });

  it('a worker ended during the wait (Cancel): the file read again in a new worker is compared', async () => {
    const ended = heldWorker({ hold: 60_000, count: 4 });
    void ended.read(1);
    await wait(10);
    expect(ended.answers()).toEqual([]);
    const fresh = heldWorker({ hold: 60_000, count: 4 });
    fresh.arrive();
    await fresh.read(2);
    expect(fresh.answers()).toEqual([{ type: 'inspected', requestId: 2, outcome: { kind: 'damaged' } }]);
    ended.arrive();
  });
});

describe('while drawing', () => {
  it('gives no thumbnail and says the file is damaged when a page is another object than the walk found', async () => {
    const { handle, read, seen } = worker({ refs: ['4 0 R', '6 0 R', '8 0 R'] });
    await read();
    seen.posted.length = 0;
    // The same file, now drawn by a document that finds another page 2.
    const other = worker({ refs: ['4 0 R', '7 0 R', '8 0 R'] });
    await other.read();
    other.seen.posted.length = 0;
    await other.handle({ type: 'thumbnail', requestId: 2, toolId: 'delete-pdf-pages', file: blob('x'), page: 2, box, documentKey: 'f1' });
    expect(other.seen.posted.filter((message) => message.type !== 'prepared')).toEqual([
      { type: 'tree-mismatch', requestId: 2, documentKey: 'f1' },
      { type: 'thumbnail', requestId: 2, image: null },
    ]);
    await handle({ type: 'thumbnail', requestId: 3, toolId: 'delete-pdf-pages', file: blob('x'), page: 2, box, documentKey: 'f1' });
    expect(seen.posted.filter((message) => message.type !== 'prepared')).toEqual([{ type: 'thumbnail', requestId: 3, image: new Uint8Array([7]) }]);
  });

  it('gives no preview and says the file is damaged in the same way', async () => {
    const other = worker({ refs: ['4 0 R', '7 0 R', '8 0 R'] });
    await other.read();
    other.seen.posted.length = 0;
    await other.handle({ type: 'preview', requestId: 4, toolId: 'delete-pdf-pages', file: blob('x'), page: 2, box, documentKey: 'f1' });
    expect(other.seen.posted.filter((message) => message.type !== 'prepared')).toEqual([
      { type: 'tree-mismatch', requestId: 4, documentKey: 'f1' },
      { type: 'preview', requestId: 4, image: null, points: null },
    ]);
  });

  it('the page accepts tree-mismatch only with the file id', () => {
    expect(isFromWorker({ type: 'tree-mismatch', requestId: 2, documentKey: 'f1' })).toBe(true);
    expect(isFromWorker({ type: 'tree-mismatch', requestId: 2, documentKey: 'f1', page: 2 })).toBe(false);
    expect(isFromWorker({ type: 'tree-mismatch', requestId: 2, documentKey: '4 0 R' })).toBe(false);
    expect(isFromWorker({ type: 'tree-mismatch', requestId: 2 })).toBe(false);
  });
});

describe('the new reason', () => {
  it('is its own list beside the form reasons, never one of them', () => {
    expect(treeReasons).toEqual(['too-many-parts']);
    expect(turnedAwayReasons).not.toContain('too-many-parts');
  });

  it('is accepted in its exact shape only', () => {
    expect(isInspectOutcome({ kind: 'unsupported', reason: 'too-many-parts' })).toBe(true);
    expect(isInspectOutcome({ kind: 'unsupported', reason: 'too-many-parts', pages: 3 })).toBe(false);
    expect(isInspectOutcome({ kind: 'unsupported', reason: 'too-many-part' })).toBe(false);
    expect(isInspectOutcome({ kind: 'ready', pages: 3, walkedPages: walked })).toBe(false);
  });

  it('is declared only by an engine whose reading loads qpdf, and the form gate is unchanged', () => {
    const tree = { kind: 'unsupported', reason: 'too-many-parts' } as const;
    expect(declared({ loads: { read: ['qpdf'], job: [] } }, tree)).toBe(true);
    expect(declared({ loads: { read: ['pictureThumbnail'], job: ['qpdf'] } }, tree)).toBe(false);
    expect(declared({}, tree)).toBe(false);
    expect(declared({ loads: { read: ['qpdf'], job: [] } }, { kind: 'unsupported', reason: 'xfa-only' })).toBe(false);
  });

  it('from an engine whose reading does not load qpdf, fails the reading as the engine\'s', async () => {
    const { read, inspected } = worker({ outcome: { kind: 'unsupported', reason: 'too-many-parts' }, loads: { read: [], job: [] } });
    await read();
    expect(inspected()).toEqual({ type: 'failed', requestId: 1, kind: 'engine' });
    const fine = worker({ outcome: { kind: 'unsupported', reason: 'too-many-parts' } });
    await fine.read();
    expect(fine.inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'unsupported', reason: 'too-many-parts' } });
  });

  it('splitWalked takes the ids off and keeps them only in shape', () => {
    expect(splitWalked({ kind: 'ready', pages: 2, walkedPages: ['1 0 R', '2 0 R'] })).toEqual({ outcome: { kind: 'ready', pages: 2 }, walked: ['1 0 R', '2 0 R'] });
    expect(splitWalked({ kind: 'ready', pages: 3, walkedPages: ['1 0 R', '2 0 R'] }).walked).toBeUndefined();
    expect(splitWalked({ kind: 'damaged', walkedPages: ['1 0 R'] })).toEqual({ outcome: { kind: 'damaged' }, walked: undefined });
    expect(splitWalked({ kind: 'ready', pages: 1 })).toEqual({ outcome: { kind: 'ready', pages: 1 }, walked: undefined });
  });
});

describe('forgetting a file', () => {
  it('drops its walk, so a later drawing is compared with nothing, and leaves other files alone', async () => {
    const refs = [...walked];
    const { handle, read, seen } = worker({ refs });
    await read();
    await handle({ type: 'inspect', requestId: 5, toolId: 'delete-pdf-pages', file: blob('x'), documentKey: 'f2' });
    expect(seen.posted.filter((message) => message.type === 'inspected')).toHaveLength(2);
    // The documents drawn from now on find another page 2: a page neither walk found.
    refs[1] = '7 0 R';
    seen.posted.length = 0;
    await handle({ type: 'forget', requestId: 6, toolId: 'delete-pdf-pages', documentKey: 'f1' });
    expect(seen.posted).toEqual([]);
    await handle({ type: 'thumbnail', requestId: 7, toolId: 'delete-pdf-pages', file: blob('x'), page: 2, box, documentKey: 'f1' });
    await handle({ type: 'thumbnail', requestId: 8, toolId: 'delete-pdf-pages', file: blob('x'), page: 2, box, documentKey: 'f2' });
    expect(seen.posted.filter((message) => message.type !== 'prepared')).toEqual([
      { type: 'thumbnail', requestId: 7, image: new Uint8Array([7]) },
      { type: 'tree-mismatch', requestId: 8, documentKey: 'f2' },
      { type: 'thumbnail', requestId: 8, image: null },
    ]);
  });

  it('the worker takes forget only with the file id, and nothing else', async () => {
    const { isToWorker } = await import('../../src/workers/messages');
    expect(isToWorker({ type: 'forget', requestId: 1, toolId: 'delete-pdf-pages', documentKey: 'f1' })).toBe(true);
    expect(isToWorker({ type: 'forget', requestId: 1, toolId: 'delete-pdf-pages' })).toBe(false);
    expect(isToWorker({ type: 'forget', requestId: 1, toolId: 'delete-pdf-pages', documentKey: '4 0 R' })).toBe(false);
    expect(isToWorker({ type: 'forget', requestId: 1, toolId: 'delete-pdf-pages', documentKey: 'f1', file: blob('x') })).toBe(false);
  });
});
