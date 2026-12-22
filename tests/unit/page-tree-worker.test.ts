// The worker's side of the page-tree check (fix-page-tree-counts, tasks 4.2 and 4.3): the walked page ids are taken off
// a reading outcome before it is checked and posted, PDF.js's page count and first and last pages are compared with them
// once per file, before its first drawing in the worker that read it (fix-reading-comparison), every thumbnail and preview is compared as it is drawn, and the new reason is accepted only in its exact
// shape and only from an engine whose reading loads qpdf.

import { describe, expect, it, vi } from 'vitest';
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

const thumbnailOf = (page: number, requestId = 9) => ({ type: 'thumbnail' as const, requestId, toolId: 'delete-pdf-pages', file: blob('x'), page, box, documentKey: 'f1' });
const drawn = (seen: Seen) => seen.posted.filter((message) => message.type === 'thumbnail' || message.type === 'tree-mismatch');

describe('at reading', () => {
  it('posts the outcome at once without the walked ids, opening nothing in PDF.js', async () => {
    const { read, inspected, seen } = worker();
    await read();
    expect(inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
    expect(JSON.stringify(seen.posted)).not.toContain('R"');
    expect(seen.posted.every((message) => isFromWorker(message))).toBe(true);
    expect(seen.events).toEqual(['reading started', 'reading done']);
  });

  it('posts ready even when PDF.js would count other pages: the reading never waits for PDF.js or changes after', async () => {
    const { read, inspected } = worker({ count: 4 });
    await read();
    expect(inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
  });

  it('compares nothing for an outcome with no walk, and drops ids that are not object ids, one for each page', async () => {
    const plain = worker({ outcome: { kind: 'ready', pages: 3 }, count: 4 });
    await plain.read();
    await plain.handle(thumbnailOf(2));
    expect(drawn(plain.seen)).toEqual([{ type: 'thumbnail', requestId: 9, image: new Uint8Array([7]) }]);
    const odd = worker({ outcome: { kind: 'ready', pages: 3, walkedPages: ['4 0 R', 'x', '8 0 R'] }, count: 4 });
    await odd.read();
    expect(odd.inspected()).toEqual({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } });
    await odd.handle(thumbnailOf(2));
    expect(drawn(odd.seen)).toEqual([{ type: 'thumbnail', requestId: 9, image: new Uint8Array([7]) }]);
  });
});

describe('before the first drawing (fix-reading-comparison)', () => {
  it('compares the count and the first and last pages once, on the document the drawing opened, then the page drawn', async () => {
    const { handle, read, seen } = worker();
    await read();
    await handle(thumbnailOf(2));
    expect(seen.events).toEqual(['reading started', 'reading done', 'opened', 'asked page 1', 'asked page 3', 'asked page 2']);
    expect(drawn(seen)).toEqual([{ type: 'thumbnail', requestId: 9, image: new Uint8Array([7]) }]);
    // The ends are not asked again for later drawings of the same file.
    seen.events.length = 0;
    await handle(thumbnailOf(3, 10));
    expect(seen.events).toEqual(['asked page 3']);
  });

  it('gives no picture and says the file is damaged when PDF.js counts other pages, whichever page is drawn first', async () => {
    const { handle, read, seen } = worker({ count: 4 });
    await read();
    await handle(thumbnailOf(2));
    expect(drawn(seen)).toEqual([
      { type: 'tree-mismatch', requestId: 9, documentKey: 'f1' },
      { type: 'thumbnail', requestId: 9, image: null },
    ]);
  });

  it('gives no picture and says the file is damaged when PDF.js finds another first or last page, drawing page 2', async () => {
    for (const refs of [['9 0 R', '6 0 R', '8 0 R'], ['4 0 R', '6 0 R', '9 0 R'], ['4 1 R', '6 0 R', '8 0 R']]) {
      const { handle, read, seen } = worker({ refs });
      await read();
      await handle(thumbnailOf(2));
      expect(drawn(seen), refs.join()).toEqual([
        { type: 'tree-mismatch', requestId: 9, documentKey: 'f1' },
        { type: 'thumbnail', requestId: 9, image: null },
      ]);
    }
  });

  it('compares the preview the same way when it is the first drawing', async () => {
    const { handle, read, seen } = worker({ refs: ['4 0 R', '6 0 R', '9 0 R'] });
    await read();
    await handle({ type: 'preview', requestId: 4, toolId: 'delete-pdf-pages', file: blob('x'), page: 1, box, documentKey: 'f1' });
    expect(seen.posted.filter((message) => message.type === 'tree-mismatch' || message.type === 'preview')).toEqual([
      { type: 'tree-mismatch', requestId: 4, documentKey: 'f1' },
      { type: 'preview', requestId: 4, image: null, points: null },
    ]);
  });

  it('leaves the qpdf check alone to decide when PDF.js cannot open the file within its bounds, or cannot find an end', async () => {
    const refused = worker({ open: 'refuses', count: 4 });
    await refused.read();
    await refused.handle(thumbnailOf(2));
    expect(drawn(refused.seen)).toEqual([{ type: 'thumbnail', requestId: 9, image: null }]);
    const lost = worker({ refs: ['4 0 R', '6 0 R', new Error('past a bound')] });
    await lost.read();
    await lost.handle(thumbnailOf(2));
    expect(drawn(lost.seen)).toEqual([{ type: 'thumbnail', requestId: 9, image: new Uint8Array([7]) }]);
  });

  it('asks for the ends again at the next drawing when PDF.js could not give one', async () => {
    const { handle, read, seen } = worker({ refs: ['4 0 R', '6 0 R', new Error('past a bound')] });
    await read();
    await handle(thumbnailOf(2));
    seen.events.length = 0;
    await handle(thumbnailOf(2, 10));
    expect(seen.events).toEqual(['asked page 1', 'asked page 3', 'asked page 2']);
  });

  it('compares again after the file is read again', async () => {
    const { handle, read, seen } = worker();
    await read();
    await handle(thumbnailOf(2));
    await read();
    seen.events.length = 0;
    await handle(thumbnailOf(2, 10));
    expect(seen.events.filter((event) => event.startsWith('asked'))).toEqual(['asked page 1', 'asked page 3', 'asked page 2']);
  });
});

describe('a reading never waits for PDF.js', () => {
  it('posts the reading at once, compared with nothing, while the thumbnail code is still arriving', async () => {
    const seen: string[] = [];
    let arrive!: () => void;
    const held = new Promise<void>((resolve) => (arrive = resolve));
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: ['qpdf'], job: [] }, run: async () => [], inspect: async () => ({ kind: 'ready', pages: 3, walkedPages: walked }) }) as EngineModule,
      libraries: { qpdf: async () => ({}), pdfjs: () => held },
      tools: {},
      post: (message) => posted.push(message),
      settleHoldMs: 60_000,
      openDocument: async () => {
        seen.push('opened');
        throw new Error('not reached');
      },
    });
    await handle({ type: 'inspect', requestId: 1, toolId: 'delete-pdf-pages', file: blob('x'), documentKey: 'f1' });
    expect(posted).toEqual([{ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 3 } }]);
    expect(seen).toEqual([]);
    arrive();
  });
});

describe('one hold for the whole worker (fix-reading-comparison)', () => {
  it('a reading failure waits the hold once; later failures in that worker are posted at once', async () => {
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () =>
        ({
          loads: { read: ['qpdf'], job: [] },
          run: async () => [],
          inspect: async () => {
            throw new Error('unreadable');
          },
        }) as EngineModule,
      libraries: { qpdf: async () => ({}), pdfjs: () => new Promise<void>(() => {}) },
      tools: {},
      post: (message) => posted.push(message),
      settleHoldMs: 80,
    });
    const read = (requestId: number) => handle({ type: 'inspect', requestId, toolId: 'delete-pdf-pages', file: blob('x'), documentKey: `f${requestId}` });
    vi.useFakeTimers();
    try {
      let firstDone = false;
      const first = read(1).then(() => (firstDone = true));
      await vi.advanceTimersByTimeAsync(79);
      expect(firstDone).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await first;
      // No clock moves from here: the later failures must not wait for one.
      let laterDone = false;
      const later = Promise.all([read(2), read(3)]).then(() => (laterDone = true));
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
      expect(laterDone).toBe(true);
      await later;
    } finally {
      vi.useRealTimers();
    }
    expect(posted).toEqual([
      { type: 'failed', requestId: 1, kind: 'engine' },
      { type: 'failed', requestId: 2, kind: 'engine' },
      { type: 'failed', requestId: 3, kind: 'engine' },
    ]);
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
