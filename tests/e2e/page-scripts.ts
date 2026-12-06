// The page-script watcher shared by the no-upload tests of pictures chosen on a page (moved from sign-pdf.spec.ts by
// add-placement-pictures, task 5.3, unchanged in behaviour): every Blob given an address, every image the page shows,
// every blob: script loaded, and what each run message carries besides the files.

import { type BrowserContext, type Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Seen } from './no-upload';

/**
 * Every blob: address the browser loaded as a script in each context. Workers start from blob: scripts
 * (src/workers/start-worker.ts), and PDF.js's worker's is made inside the tool worker, out of the page's sight.
 */
const workerScripts = new WeakMap<BrowserContext, Set<string>>();
function trackWorkerScripts(context: BrowserContext) {
  if (workerScripts.has(context)) return;
  const scripts = new Set<string>();
  workerScripts.set(context, scripts);
  context.on('request', (request) => {
    if (request.url().startsWith('blob:') && request.resourceType() === 'script') scripts.add(request.url());
  });
}

/**
 * Watches, from before the page's own scripts run: each Blob given to URL.createObjectURL (its type, size, address,
 * and whether its bytes hold the marker), every image address the page shows, and what each message to a worker
 * carries besides the file (the picture keys of a run, never the bytes).
 */
export async function watchPageScripts(context: BrowserContext, marker: string) {
  trackWorkerScripts(context);
  await context.addInitScript((mark) => {
    const made: { type: string; size: number; url: string; marked?: boolean; text?: string }[] = [];
    const shown = new Set<string>();
    const runs: { pictures: string[]; options: string[]; items?: { key: string; files: ({ size: number; named: boolean; marked?: boolean } | null)[]; tokens: boolean } }[] = [];
    // Each picture read's Blob (add-placement-pictures, stage 2): its size and whether it carries a name.
    const reads: { size: number; named: boolean; kind?: string }[] = [];
    const scope = window as unknown as { made: typeof made; shown: string[]; runs: typeof runs; reads: typeof reads };
    scope.made = made;
    scope.reads = reads;
    Object.defineProperty(scope, 'shown', { get: () => [...shown] });
    scope.runs = runs;
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (object: Blob | MediaSource) => {
      const url = create(object);
      if (object instanceof Blob) {
        const entry: (typeof made)[number] = { type: object.type, size: object.size, url };
        made.push(entry);
        void object.arrayBuffer().then((buffer) => {
          // The tool worker's start script is kept whole, so the test can read that it holds only an import.
          if (object.type === 'text/javascript') entry.text = new TextDecoder().decode(buffer);
          entry.marked = new TextDecoder('latin1').decode(buffer).includes(mark);
        });
      }
      return url;
    };
    new MutationObserver(() => {
      for (const image of document.querySelectorAll('img')) if (image.src) shown.add(image.src);
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const sent = message as { type?: string; pictures?: Record<string, unknown>; options?: Record<string, unknown>; itemPictures?: { key: string; files: (Blob | null)[] } } | null;
      const read = message as { type?: string; file?: Blob; kind?: string } | null;
      if (read && read.type === 'inspect-picture' && read.file) reads.push({ size: read.file.size, named: typeof (read.file as File).name === 'string' && (read.file as File).name !== '', ...(read.kind ? { kind: read.kind } : {}) });
      if (sent && sent.type === 'run') {
        const run: (typeof runs)[number] = { pictures: Object.keys(sent.pictures ?? {}), options: Object.keys(sent.options ?? {}) };
        // Placed items' pictures (add-placement-pictures): each Blob's size, whether it carries a name, and whether its
        // bytes hold the marker; and whether any item's content in the options carries a token.
        if (sent.itemPictures) {
          const files = sent.itemPictures.files.map((file) => {
            if (file === null) return null;
            const entry: { size: number; named: boolean; marked?: boolean } = { size: file.size, named: typeof (file as File).name === 'string' && (file as File).name !== '' };
            void file.arrayBuffer().then((buffer) => {
              entry.marked = new TextDecoder('latin1').decode(buffer).includes(mark);
            });
            return entry;
          });
          run.items = { key: sent.itemPictures.key, files, tokens: JSON.stringify(sent.options ?? {}).includes('"picture"') };
        }
        runs.push(run);
      }
      return (post as (...args: unknown[]) => void).call(this, message, ...rest);
    } as typeof Worker.prototype.postMessage;
  }, marker);
}

export async function pageRecords(page: Page) {
  return page.evaluate(() => {
    const scope = window as unknown as {
      made: { type: string; size: number; url: string; marked?: boolean; text?: string }[];
      shown: string[];
      runs: { pictures: string[]; options: string[]; items?: { key: string; files: ({ size: number; named: boolean; marked?: boolean } | null)[]; tokens: boolean } }[];
      reads: { size: number; named: boolean; kind?: string }[];
    };
    return { made: scope.made, shown: scope.shown, runs: scope.runs, reads: scope.reads };
  });
}

/**
 * Every Blob is the result (a PDF), a page thumbnail shown in the row, or the tool worker's start script, which
 * holds only an import of the worker file (src/workers/start-worker.ts); none is the picture: not its size, not its
 * marker; every blob: address fetched was made so, or was loaded as a worker's start script.
 */
export async function expectNoPictureBlob(page: Page, seen: Seen[], pictureSize: number, resultTypes: readonly string[] = ['application/pdf']) {
  await expect.poll(async () => (await pageRecords(page)).made.every((entry) => entry.marked !== undefined)).toBe(true);
  const { made, shown } = await pageRecords(page);
  expect(made.length).toBeGreaterThan(0);
  for (const entry of made) {
    expect(entry.marked, entry.url).toBe(false);
    expect(entry.size, entry.url).not.toBe(pictureSize);
    if (resultTypes.includes(entry.type)) continue;
    if (entry.type === 'text/javascript') {
      expect(entry.text, entry.url).toMatch(new RegExp(`^import "${new URL(test.info().project.use.baseURL ?? 'http://localhost:4321').origin.replaceAll('/', '\\/').replaceAll('.', '\\.')}\\/_astro\\/tool\\.worker-[A-Za-z0-9_-]{8}\\.js";$`));
      continue;
    }
    // An image Blob is only ever a page thumbnail, a PNG the row shows.
    expect(entry.type, entry.url).toBe('image/png');
    expect(shown, entry.url).toContain(entry.url);
  }
  // A blob: address fetched is one the page made, or a worker's start script loaded as a script: PDF.js's worker's
  // is made inside the tool worker by the same helper, which the unit tests and check:worker pin, and never holds file data.
  const addresses = new Set([...made.map((entry) => entry.url), ...(workerScripts.get(page.context()) ?? [])]);
  for (const request of seen.filter((each) => each.url.startsWith('blob:'))) expect(addresses.has(request.url), request.url).toBe(true);
}

