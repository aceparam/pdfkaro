// The thumbnail's way through the worker: the message checks, the handler that
// turns every drawing problem into "no picture", the client's time limit, and
// the PDF.js loader that stops drawing once PDF.js's own worker fails.

import { describe, expect, it, vi } from 'vitest';
import type { FromWorker, ToWorker } from '../../src/workers/messages';
import { isFromWorker, isToWorker } from '../../src/workers/messages';
import { createHandler } from '../../src/workers/worker-core';
import { ToolClient, type WorkerLike } from '../../src/workers/client';
import { createPdfjsLoader, type NestedWorker } from '../../src/workers/pdfjs-loader';
import { nestedWorker } from './thumbnail-helpers';

const file = new Blob(['%PDF-1.7']);
const box = { width: 104, height: 136 };

describe('thumbnail messages', () => {
  it('accept a request for a page that fits inside a sensible box', () => {
    expect(isToWorker({ type: 'thumbnail', requestId: 1, toolId: 'merge-pdf', file, page: 1, box, documentKey: 'f1' })).toBe(true);
    expect(isToWorker({ type: 'thumbnail', requestId: 1, toolId: 'merge-pdf', file, password: 'x', page: 3, box: { width: 16, height: 400 }, documentKey: 'f123456789' })).toBe(true);
  });

  it('refuse a bad page, box or file', () => {
    for (const change of [
      { page: 0 },
      { page: 1.5 },
      { page: '1' },
      { box: { width: 15, height: 136 } },
      { box: { width: 104, height: 401 } },
      { box: { width: 104.5, height: 136 } },
      { box: null },
      { file: 'not a blob' },
      { password: 42 },
      { documentKey: undefined },
      { documentKey: 'report.pdf' },
      { documentKey: 'f' },
      { documentKey: 'f1234567890' },
      { documentKey: 'f1:2' },
      { documentKey: 1 },
    ]) {
      expect(isToWorker({ type: 'thumbnail', requestId: 1, toolId: 'merge-pdf', file, page: 1, box, documentKey: 'f1', ...change }), JSON.stringify(change)).toBe(false);
    }
  });

  it('accept a close message', () => {
    expect(isToWorker({ type: 'close', requestId: 1, toolId: 'merge-pdf' })).toBe(true);
    expect(isToWorker({ type: 'close', requestId: 1, toolId: '../x' })).toBe(false);
  });

  it('accept a reply with a picture or with none, and nothing else', () => {
    expect(isFromWorker({ type: 'thumbnail', requestId: 1, image: new Uint8Array([1]) })).toBe(true);
    expect(isFromWorker({ type: 'thumbnail', requestId: 1, image: null })).toBe(true);
    expect(isFromWorker({ type: 'thumbnail', requestId: 1, image: 'data:image/png;base64,' })).toBe(false);
    expect(isFromWorker({ type: 'thumbnail', requestId: 1 })).toBe(false);
  });
});

describe('the worker handling a thumbnail', () => {
  function setup(renderPage?: (page: number, box: unknown, password: string | undefined) => Promise<Uint8Array>) {
    const posted: { message: FromWorker; transfer?: Transferable[] }[] = [];
    const handle = createHandler({
      // The engine is asked only how its files are drawn (Image to PDF's design); a PDF tool's says nothing.
      loadEngine: async () => ({ loads: { read: [], job: [] }, run: async () => [] }),
      libraries: {},
      tools: {},
      post: (message, transfer) => posted.push({ message, transfer }),
      openDocument: renderPage
        ? async (_file, password) => ({ render: (page, given) => renderPage(page, given, password), close: async () => {} })
        : undefined,
    });
    return { handle, posted: posted as typeof posted, replies: () => posted.filter(({ message }) => message.type !== 'prepared') };
  }
  const request: ToWorker = { type: 'thumbnail', requestId: 7, toolId: 'merge-pdf', file, password: 'pw', page: 1, box, documentKey: 'f1' };

  it('sends the picture back, moved', async () => {
    const seen: unknown[] = [];
    const { handle, replies } = setup(async (...args) => {
      seen.push(args);
      return new Uint8Array([137, 80]);
    });
    await handle(request);
    expect(seen).toEqual([[1, box, 'pw']]);
    expect(replies()[0]!.message).toEqual({ type: 'thumbnail', requestId: 7, image: new Uint8Array([137, 80]) });
    expect(replies()[0]!.transfer).toHaveLength(1);
  });

  it('turns a drawing error into no picture, never a failure', async () => {
    const { handle, replies } = setup(async () => {
      throw new RangeError('Array buffer allocation failed');
    });
    await handle(request);
    expect(replies()).toEqual([{ message: { type: 'thumbnail', requestId: 7, image: null }, transfer: undefined }]);
  });

  it('gives no picture when it has nothing to draw with', async () => {
    const { handle, replies } = setup(undefined);
    await handle(request);
    expect(replies()[0]!.message).toEqual({ type: 'thumbnail', requestId: 7, image: null });
  });
});

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  ended = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  postMessage(message: ToWorker) {
    this.sent.push(message);
  }
  terminate() {
    this.ended = true;
  }
  reply(data: unknown) {
    this.onmessage?.({ data });
  }
}

function client(limitMs = 10_000) {
  const workers: FakeWorker[] = [];
  const tool = new ToolClient(
    'merge-pdf',
    () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    limitMs,
  );
  return { tool, workers };
}

describe('the client asking for a thumbnail', () => {
  it('gives the picture, or null, and keeps the worker', async () => {
    const { tool, workers } = client();
    const asked = tool.thumbnail(file, undefined, 1, box, 'f1');
    const sent = workers[0]!.sent[0]!;
    expect(sent).toMatchObject({ type: 'thumbnail', page: 1, box, documentKey: 'f1' });
    workers[0]!.reply({ type: 'thumbnail', requestId: sent.requestId, image: null });
    await expect(asked).resolves.toBeNull();
    expect(workers[0]!.ended).toBe(false);
  });

  it('ends the worker and gives null when drawing takes too long once the set has settled', async () => {
    vi.useFakeTimers();
    try {
      const { tool, workers } = client(50);
      const asked = tool.thumbnail(file, undefined, 1, box, 'f1');
      workers[0]!.reply({ type: 'prepared', requestId: 0 });
      await vi.advanceTimersByTimeAsync(60);
      await expect(asked).resolves.toBeNull();
      expect(workers[0]!.ended).toBe(true);
      // The next request starts a fresh worker.
      void tool.inspect(file);
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels its time limit once the picture arrives, so a later read is never ended by it', async () => {
    vi.useFakeTimers();
    try {
      const { tool, workers } = client(50);
      const asked = tool.thumbnail(file, undefined, 1, box, 'f1');
      workers[0]!.reply({ type: 'thumbnail', requestId: workers[0]!.sent[0]!.requestId, image: new Uint8Array([1]) });
      await expect(asked).resolves.toEqual(new Uint8Array([1]));
      const read = tool.inspect(file);
      vi.advanceTimersByTime(200);
      expect(workers[0]!.ended).toBe(false);
      workers[0]!.reply({ type: 'inspected', requestId: workers[0]!.sent[1]!.requestId, outcome: { kind: 'ready', pages: 1 } });
      await expect(read).resolves.toEqual({ kind: 'ready', pages: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a read that follows a stopped thumbnail finish on a fresh worker, so no file is left reading', async () => {
    const { tool, workers } = client();
    const asked = tool.thumbnail(file, undefined, 1, box, 'f1');
    // What the page does when a file is about to be read while a thumbnail is drawn.
    tool.end();
    await expect(asked).resolves.toBeNull();
    const read = tool.inspect(file);
    expect(workers).toHaveLength(2);
    workers[1]!.reply({ type: 'inspected', requestId: workers[1]!.sent[0]!.requestId, outcome: { kind: 'ready', pages: 1 } });
    await expect(read).resolves.toEqual({ kind: 'ready', pages: 1 });
  });

  it('leaves a pending read alone when a thumbnail fails', async () => {
    const { tool, workers } = client();
    const read = tool.inspect(file);
    const asked = tool.thumbnail(file, undefined, 1, box, 'f1');
    const [readRequest, thumbRequest] = workers[0]!.sent;
    workers[0]!.reply({ type: 'thumbnail', requestId: thumbRequest!.requestId, image: null });
    await expect(asked).resolves.toBeNull();
    expect(workers[0]!.ended).toBe(false);
    workers[0]!.reply({ type: 'inspected', requestId: readRequest!.requestId, outcome: { kind: 'ready', pages: 2 } });
    await expect(read).resolves.toEqual({ kind: 'ready', pages: 2 });
  });
});

describe('the one document kept open in the worker', () => {
  function setup(failOpen = false) {
    const log: string[] = [];
    let opened = 0;
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () => ({
        loads: { read: [], job: [] },
        inspect: async () => {
          log.push('inspect');
          return { kind: 'ready', pages: 2 };
        },
        run: async () => {
          log.push('run');
          return [new Uint8Array([1])];
        },
      }),
      libraries: {},
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async (bytes) => {
        const id = ++opened;
        log.push(`open ${id} (${bytes.length} bytes)`);
        if (failOpen) throw new Error('damaged');
        return {
          render: async (page) => {
            log.push(`draw ${id}:${page}`);
            return new Uint8Array([page]);
          },
          close: async () => {
            log.push(`close ${id}`);
          },
        };
      },
    });
    const thumb = (documentKey: string, page: number, blob = file): ToWorker => ({
      type: 'thumbnail',
      requestId: page,
      toolId: 'merge-pdf',
      file: blob,
      page,
      box,
      documentKey,
    });
    return { handle, log, posted, thumb };
  }

  it('draws many pages of one file from one open document', async () => {
    const { handle, log, thumb } = setup();
    for (const page of [1, 2, 40]) await handle(thumb('f1', page));
    expect(log).toEqual(['open 1 (8 bytes)', 'draw 1:1', 'draw 1:2', 'draw 1:40']);
  });

  it('closes it when another file is asked for', async () => {
    const { handle, log, thumb } = setup();
    await handle(thumb('f1', 1));
    await handle(thumb('f2', 1, new Blob(['%PDF-2.0 other'])));
    expect(log).toEqual(['open 1 (8 bytes)', 'draw 1:1', 'close 1', 'open 2 (14 bytes)', 'draw 2:1']);
  });

  it('closes it before a read and before a job, so neither runs beside a kept copy', async () => {
    const { handle, log, thumb } = setup();
    await handle(thumb('f1', 1));
    await handle({ type: 'inspect', requestId: 2, toolId: 'merge-pdf', file });
    await handle(thumb('f1', 2));
    await handle({ type: 'run', requestId: 3, toolId: 'merge-pdf', files: [file], passwords: [undefined], options: {} });
    expect(log).toEqual(['open 1 (8 bytes)', 'draw 1:1', 'close 1', 'inspect', 'open 2 (8 bytes)', 'draw 2:2', 'close 2', 'run']);
  });

  it('closes it when the page says so, and opens it again when asked', async () => {
    const { handle, log, thumb } = setup();
    await handle(thumb('f1', 1));
    await handle({ type: 'close', requestId: 2, toolId: 'merge-pdf' });
    await handle({ type: 'close', requestId: 3, toolId: 'merge-pdf' });
    await handle(thumb('f1', 2));
    expect(log).toEqual(['open 1 (8 bytes)', 'draw 1:1', 'close 1', 'open 2 (8 bytes)', 'draw 2:2']);
  });

  it('keeps nothing for a file that cannot be opened, and gives no picture', async () => {
    const { handle, log, posted, thumb } = setup(true);
    await handle(thumb('f1', 1));
    await handle(thumb('f1', 2));
    expect(log).toEqual(['open 1 (8 bytes)', 'open 2 (8 bytes)']);
    expect(posted.filter((message) => message.type !== 'prepared')).toEqual([
      { type: 'thumbnail', requestId: 1, image: null },
      { type: 'thumbnail', requestId: 2, image: null },
    ]);
  });
});

describe('the PDF.js loader', () => {
  function setup() {
    const started: NestedWorker[] = [];
    const pdfjs = { GlobalWorkerOptions: { workerPort: null as unknown } };
    const loader = createPdfjsLoader(
      async () => pdfjs,
      () => {
        const nested: NestedWorker = nestedWorker();
        started.push(nested);
        return nested;
      },
    );
    return { loader, started, pdfjs };
  }

  it("starts PDF.js's own worker once, however many thumbnails ask", async () => {
    const { loader, started, pdfjs } = setup();
    await Promise.all([loader.load(), loader.load(), loader.load()]);
    expect(started).toHaveLength(1);
    expect(pdfjs.GlobalWorkerOptions.workerPort).toBe(started[0]);
  });

  it('stops a drawing in progress and refuses later ones at once when that worker fails', async () => {
    const { loader, started } = setup();
    await loader.load();
    const drawing = loader.guard(new Promise<Uint8Array>(() => {}));
    const preventDefault = vi.fn();
    started[0]!.onerror!({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    await expect(drawing).rejects.toThrow(/stopped/);
    await expect(loader.load()).rejects.toThrow(/unavailable/);
    expect(started).toHaveLength(1);
  });

  // PDF.js's worker starts in the same step as the import, so its request never waits on the tool worker's event loop.
  function held() {
    const log: string[] = [];
    let resolveImport: (value: { GlobalWorkerOptions: { workerPort: unknown } }) => void = () => {};
    let rejectImport: (reason: Error) => void = () => {};
    const pdfjs = { GlobalWorkerOptions: { workerPort: null as unknown } };
    const nested = nestedWorker({ held: true, terminate: () => log.push('terminated') });
    const loader = createPdfjsLoader(
      () => {
        log.push('import');
        return new Promise((resolve, reject) => {
          resolveImport = resolve;
          rejectImport = reject;
        });
      },
      () => {
        log.push('worker');
        return nested;
      },
    );
    return { log, loader, nested, pdfjs, resolve: () => resolveImport(pdfjs), reject: () => rejectImport(new Error('network')), ready: () => nested.ready() };
  }

  it("starts PDF.js's worker before the import resolves, and hands it over once it does", async () => {
    const { log, loader, nested, pdfjs, resolve, ready } = held();
    const loading = loader.load();
    expect(log).toEqual(['import', 'worker']);
    expect(nested.onerror).not.toBeNull();
    expect(pdfjs.GlobalWorkerOptions.workerPort).toBeNull();
    resolve();
    ready();
    await loading;
    expect(pdfjs.GlobalWorkerOptions.workerPort).toBe(nested);
  });

  it("counts PDF.js as loaded only once its worker has said ready, so its script is always asked for first", async () => {
    const { loader, nested, resolve, ready } = held();
    let loaded = false;
    const loading = loader.load().then(() => (loaded = true));
    resolve();
    await new Promise((done) => setTimeout(done, 10));
    expect(loaded).toBe(false);
    ready();
    await loading;
    expect(loaded).toBe(true);
    // The loader stops listening once it has heard, and takes nothing from PDF.js, which listens on its own.
    expect(nested.listening()).toBe(0);
  });

  it('leaves PDF.js failed when its worker fails before the import resolves', async () => {
    const { loader, nested, resolve } = held();
    const loading = loader.load();
    const preventDefault = vi.fn();
    nested.onerror!({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    resolve();
    await expect(loading).rejects.toThrow(/stopped/);
    await expect(loader.load()).rejects.toThrow(/unavailable/);
  });

  it('ends the nested worker when it fails after saying ready but before the import resolves', async () => {
    const { log, loader, nested, resolve, ready } = held();
    const loading = loader.load();
    ready();
    nested.onerror!({ preventDefault() {} });
    resolve();
    await expect(loading).rejects.toThrow(/stopped|unavailable/);
    expect(log).toContain('terminated');
  });

  it('ends the nested worker when the import fails', async () => {
    const { log, loader, reject } = held();
    const loading = loader.load();
    reject();
    await expect(loading).rejects.toThrow(/network/);
    expect(log).toEqual(['import', 'worker', 'terminated']);
  });
});

describe('closing and opening documents in the worker', () => {
  it('never opens a document while the last one is still closing', async () => {
    const log: string[] = [];
    let closing = 0;
    let overlapped = false;
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: [], job: [] }, run: async () => [] }),
      libraries: {},
      tools: {},
      post: () => {},
      openDocument: async () => {
        if (closing > 0) overlapped = true;
        log.push('open');
        return {
          render: async () => new Uint8Array([1]),
          close: async () => {
            closing++;
            log.push('close start');
            // PDF.js tears a document down over a few turns of the event loop.
            await new Promise((done) => setTimeout(done, 20));
            log.push('close end');
            closing--;
          },
        };
      },
    });
    const thumb = (documentKey: string, requestId: number): ToWorker => ({ type: 'thumbnail', requestId, toolId: 'merge-pdf', file, page: 1, box, documentKey });
    await handle(thumb('f1', 1));
    // What the page does for a list of files: close, then at once ask for the next file, without waiting.
    const closed = handle({ type: 'close', requestId: 2, toolId: 'merge-pdf' });
    const next = handle(thumb('f2', 3));
    await Promise.all([closed, next]);
    expect(overlapped).toBe(false);
    expect(log).toEqual(['open', 'close start', 'close end', 'open']);
  });
});

// ---------------------------------------------------------------------------
// The page preview (add-page-placement, design decision 5).

describe('preview messages', () => {
  const preview = { type: 'preview', requestId: 1, toolId: 'harness-placement', file, page: 1, box: { width: 984, height: 1392 }, documentKey: 'f1' };
  it('accept a request inside the preview limits, and nothing more', () => {
    expect(isToWorker(preview)).toBe(true);
    expect(isToWorker({ ...preview, password: 'pw', box: { width: 16, height: 2048 } })).toBe(true);
    expect(isToWorker({ ...preview, box: { width: 2000, height: 2000 } })).toBe(true);
    for (const change of [
      { box: { width: 15, height: 100 } },
      { box: { width: 2049, height: 100 } },
      { box: { width: 2048, height: 2048 } },
      { box: { width: 984.5, height: 100 } },
      { page: 0 },
      { documentKey: 'x' },
      { file: 'x' },
      { extra: true },
    ]) {
      expect(isToWorker({ ...preview, ...change }), JSON.stringify(change)).toBe(false);
    }
  });

  it("accept a reply's size only when finite and from 1 to 10^8 points, and nothing more", () => {
    expect(isFromWorker({ type: 'preview', requestId: 1, image: new Uint8Array([1]), points: { width: 595.28, height: 841.89 } })).toBe(true);
    expect(isFromWorker({ type: 'preview', requestId: 1, image: null, points: null })).toBe(true);
    expect(isFromWorker({ type: 'preview-size', requestId: 1, points: { width: 1, height: 1e8 } })).toBe(true);
    for (const points of [{ width: 0.5, height: 1 }, { width: 1, height: 1e8 + 1 }, { width: Number.NaN, height: 1 }, { width: 1 }, 'x', { width: 1, height: 1, more: 1 }]) {
      expect(isFromWorker({ type: 'preview', requestId: 1, image: null, points }), JSON.stringify(points)).toBe(false);
      expect(isFromWorker({ type: 'preview-size', requestId: 1, points }), JSON.stringify(points)).toBe(false);
    }
    expect(isFromWorker({ type: 'preview', requestId: 1, image: 'x', points: null })).toBe(false);
    expect(isFromWorker({ type: 'preview', requestId: 1, image: null, points: null, extra: 1 })).toBe(false);
  });
});

describe('the worker drawing a preview', () => {
  function setup() {
    const log: string[] = [];
    let inProgress = 0;
    let most = 0;
    let opened = 0;
    const gates: (() => void)[] = [];
    const posted: { message: FromWorker; transfer?: Transferable[] }[] = [];
    const held = (label: string) => async () => {
      inProgress += 1;
      most = Math.max(most, inProgress);
      log.push(`start ${label}`);
      await new Promise<void>((resolve) => gates.push(resolve));
      log.push(`end ${label}`);
      inProgress -= 1;
    };
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: [], job: [] }, run: async () => [] }),
      libraries: {},
      tools: {},
      post: (message, transfer) => posted.push({ message, transfer }),
      openDocument: async () => {
        const id = ++opened;
        log.push(`open ${id}`);
        return {
          render: async (page) => {
            await held(`thumb ${id}:${page}`)();
            return new Uint8Array([page]);
          },
          size: async (page) => ({ width: 600, height: 800 + page }),
          preview: async (page) => {
            await held(`preview ${id}:${page}`)();
            return new Uint8Array([100 + page]);
          },
          close: async () => {
            log.push(`close ${id}`);
          },
        };
      },
    });
    const release = async () => {
      for (let tries = 0; tries < 50 && gates.length === 0; tries += 1) await new Promise((resolve) => setTimeout(resolve, 0));
      gates.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    return { handle, log, posted, release, most: () => most, replies: () => posted.filter(({ message }) => message.type !== 'prepared') };
  }
  const box = { width: 984, height: 1392 };
  const preview = (requestId: number, page: number, documentKey = 'f1'): ToWorker => ({ type: 'preview', requestId, toolId: 'harness-placement', file, page, box, documentKey });
  const thumb = (requestId: number, page: number, documentKey = 'f1'): ToWorker => ({ type: 'thumbnail', requestId, toolId: 'harness-placement', file, page, box: { width: 104, height: 136 }, documentKey });

  it('says the page size first, then sends the picture back, moved', async () => {
    const { handle, release, replies } = setup();
    const done = handle(preview(5, 2));
    await release();
    await done;
    expect(replies().map(({ message }) => message)).toEqual([
      { type: 'preview-size', requestId: 5, points: { width: 600, height: 802 } },
      { type: 'preview', requestId: 5, image: new Uint8Array([102]), points: { width: 600, height: 802 } },
    ]);
    expect(replies()[1]!.transfer).toHaveLength(1);
  });

  it('never draws two at once, whatever the page sends', async () => {
    const { handle, release, most, log } = setup();
    const all = [handle(preview(1, 1)), handle(thumb(2, 1)), ...[2, 3, 4, 5, 6].map((page) => handle(preview(10 + page, page))), handle(thumb(3, 2))];
    for (let i = 0; i < 8; i += 1) await release();
    await Promise.all(all);
    expect(most()).toBe(1);
    expect(log.filter((line) => line.startsWith('start')).length).toBe(8);
  });

  it('closes the old document only after the running drawing has settled', async () => {
    const { handle, release, log } = setup();
    const first = handle(preview(1, 1, 'f1'));
    const second = handle(preview(2, 1, 'f2'));
    await release();
    await release();
    await Promise.all([first, second]);
    expect(log).toEqual(['open 1', 'start preview 1:1', 'end preview 1:1', 'close 1', 'open 2', 'start preview 2:1', 'end preview 2:1']);
  });

  it('gives no picture, with its size, when the page cannot be drawn; and neither when it cannot be read', async () => {
    const posted: FromWorker[] = [];
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: [], job: [] }, run: async () => [] }),
      libraries: {},
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async () => ({
        render: async () => new Uint8Array([1]),
        size: async (page) => {
          if (page === 9) throw new Error('No such page.');
          return { width: 600, height: 800 };
        },
        preview: async () => {
          throw new Error('PageTooLarge');
        },
        close: async () => {},
      }),
    });
    await handle(preview(1, 1));
    await handle(preview(2, 9));
    expect(posted.filter((message) => message.type === 'preview')).toEqual([
      { type: 'preview', requestId: 1, image: null, points: { width: 600, height: 800 } },
      { type: 'preview', requestId: 2, image: null, points: null },
    ]);
  });
});

describe('the client asking for a preview', () => {
  function previewClient(limitMs = 50) {
    return client(limitMs);
  }
  it('gives the picture and its size, and keeps the worker', async () => {
    const { tool, workers } = previewClient();
    const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
    const sent = workers[0]!.sent[0]!;
    expect(sent).toMatchObject({ type: 'preview', page: 1, documentKey: 'f1' });
    workers[0]!.reply({ type: 'preview-size', requestId: sent.requestId, points: { width: 600, height: 800 } });
    workers[0]!.reply({ type: 'preview', requestId: sent.requestId, image: new Uint8Array([7]), points: { width: 600, height: 800 } });
    await expect(asked).resolves.toEqual({ kind: 'drawn', image: new Uint8Array([7]), points: { width: 600, height: 800 } });
    expect(workers[0]!.ended).toBe(false);
  });

  it('says not drawn, with the size, when the worker gives no picture', async () => {
    const { tool, workers } = previewClient();
    const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
    const sent = workers[0]!.sent[0]!;
    workers[0]!.reply({ type: 'preview', requestId: sent.requestId, image: null, points: null });
    await expect(asked).resolves.toEqual({ kind: 'not-drawn', points: null });
  });

  it('drops a preview by message, then ends the worker at the time limit, keeping the size said first', async () => {
    vi.useFakeTimers();
    try {
      const { tool, workers } = previewClient(50);
      const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
      const sent = workers[0]!.sent[0]!;
      workers[0]!.reply({ type: 'prepared', requestId: 0 });
      workers[0]!.reply({ type: 'preview-size', requestId: sent.requestId, points: { width: 600, height: 800 } });
      // A worker that never answers the preview.
      await vi.advanceTimersByTimeAsync(60);
      await expect(asked).resolves.toEqual({ kind: 'timed-out', points: { width: 600, height: 800 } });
      expect(workers[0]!.ended).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a preview still waiting for the set, keeping the worker, as a thumbnail', async () => {
    vi.useFakeTimers();
    try {
      const workers: FakeWorker[] = [];
      const tool = new ToolClient('harness-placement', () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      }, 50, 100);
      const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
      await vi.advanceTimersByTimeAsync(110);
      const drop = workers[0]!.sent.find((message) => message.type === 'drop-thumbnail');
      expect(drop).toBeDefined();
      workers[0]!.reply({ type: 'preview', requestId: drop!.requestId, image: null, points: null });
      await expect(asked).resolves.toEqual({ kind: 'stopped' });
      expect(workers[0]!.ended).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says stopped when the visitor ends the worker', async () => {
    const { tool } = previewClient();
    const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
    tool.end();
    await expect(asked).resolves.toEqual({ kind: 'stopped' });
  });
});

describe('a preview whose worker crashes (stage 2, C1)', () => {
  it('is not drawn, with the size said first, so the page marks it failed and never asks again in a loop', async () => {
    const { tool, workers } = client(50);
    const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
    const sent = workers[0]!.sent[0]!;
    workers[0]!.reply({ type: 'preview-size', requestId: sent.requestId, points: { width: 600, height: 800 } });
    workers[0]!.onerror?.({});
    await expect(asked).resolves.toEqual({ kind: 'not-drawn', points: { width: 600, height: 800 } });
  });

  it('with no size said, is not drawn with no size', async () => {
    const { tool, workers } = client(50);
    const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
    workers[0]!.onerror?.({});
    await expect(asked).resolves.toEqual({ kind: 'not-drawn', points: null });
  });

  it('is still stopped when the visitor ends the worker, to be asked for again', async () => {
    const { tool } = client(50);
    const asked = tool.preview(file, undefined, 1, { width: 984, height: 1392 }, 'f1');
    tool.end();
    await expect(asked).resolves.toEqual({ kind: 'stopped' });
  });
});

describe("the worker checks a page's size before it draws a preview (stage 2, S1)", () => {
  async function previewOf(size: { width: number; height: number }) {
    const posted: FromWorker[] = [];
    let drawn = 0;
    const handle = createHandler({
      loadEngine: async () => ({ loads: { read: [], job: [] }, run: async () => [] }),
      libraries: {},
      tools: {},
      post: (message) => posted.push(message),
      openDocument: async () => ({
        render: async () => new Uint8Array([1]),
        size: async () => size,
        preview: async () => {
          drawn += 1;
          return new Uint8Array([2]);
        },
        close: async () => {},
      }),
    });
    await handle({ type: 'preview', requestId: 3, toolId: 'harness-placement', file, page: 1, box: { width: 984, height: 1392 }, documentKey: 'f1' });
    return { replies: posted.filter((message) => message.type === 'preview' || message.type === 'preview-size'), drawn };
  }

  it('gives no size and no picture, and draws nothing, for a page under 1 point or over 10^8 points', async () => {
    for (const size of [
      { width: 0.5, height: 0.5 },
      { width: 14400 * 75000, height: 14400 * 75000 },
      { width: Number.NaN, height: 800 },
    ]) {
      const { replies, drawn } = await previewOf(size);
      expect(replies, JSON.stringify(size)).toEqual([{ type: 'preview', requestId: 3, image: null, points: null }]);
      expect(drawn).toBe(0);
    }
  });

  it('draws a page inside the bounds', async () => {
    const { replies, drawn } = await previewOf({ width: 600, height: 800 });
    expect(replies.map((message) => message.type)).toEqual(['preview-size', 'preview']);
    expect(drawn).toBe(1);
  });

  it('meets such pages as PDF.js reads them', async () => {
    const { openDocument } = await import('../../src/engines/thumbnail');
    const bombs = await import('./pdfjs-bombs');
    const { tools } = await import('./thumbnail-helpers');
    const { isPagePoints } = await import('../../src/workers/messages');
    for (const entries of ['/MediaBox [0 0 0.5 0.5]', '/MediaBox [0 0 14400 14400] /UserUnit 75000']) {
      const pdf = await bombs.onePage(async (writer) => ({ page: `${entries} /Contents ${writer.add(bombs.stream('', ''))} 0 R` }));
      const doc = await openDocument(pdf, undefined, tools);
      try {
        expect(isPagePoints(await doc.size(1)), entries).toBe(false);
      } finally {
        await doc.close();
      }
    }
  });
});
