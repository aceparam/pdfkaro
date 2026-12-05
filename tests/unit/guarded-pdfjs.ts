// The drawing step's tools with a copy of PDF.js of its own, for tests that need other bounds than the default or
// PDF.js's own worker (the worker files come from guarded-worker.ts).

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { defaultBounds } from '../../scripts/pdfjs-guard.mjs';
import type { EngineTools } from '../../src/engines/types';
import { workerFile, type Bounds } from './guarded-worker';
import { onePage, plainPage } from './pdfjs-bombs';
import { tools } from './thumbnail-helpers';

const require = createRequire(import.meta.url);
const pdfMjs = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href;
let made = 0;
let chain: Promise<unknown> = Promise.resolve();
const byBounds = new Map<string, Promise<EngineTools>>();

/**
 * The drawing step's tools with a copy of PDF.js of its own whose worker is guarded with the default bounds and `over`,
 * or is PDF.js's own worker with `null`. PDF.js takes its fake worker from `globalThis.pdfjsWorker` once per copy, when
 * the copy sets up its first fake worker, so that is done here while it is set, one copy at a time.
 */
export function toolsWith(over: Partial<Bounds> | null): Promise<EngineTools> {
  const key = JSON.stringify(over);
  let found = byBounds.get(key);
  if (!found) {
    found = chain.then(async () => {
      const worker = await import(pathToFileURL(workerFile(over === null ? null : { ...defaultBounds, ...over })).href);
      const scope = globalThis as { pdfjsWorker?: unknown };
      const before = Object.getOwnPropertyDescriptor(scope, 'pdfjsWorker');
      scope.pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
      try {
        const pdfjs = await import(`${pdfMjs}?copy=${++made}`);
        // The file may pass this worker's bounds (some are set below a plain page's): only the set-up matters.
        const task = pdfjs.getDocument({ data: await onePage(plainPage()), verbosity: 0 });
        await task.promise.catch(() => {});
        await task.destroy();
        return { ...tools, pdfjs: async () => pdfjs } as EngineTools;
      } finally {
        if (before) Object.defineProperty(scope, 'pdfjsWorker', before);
        else delete scope.pdfjsWorker;
      }
    }) as Promise<EngineTools>;
    chain = found.catch(() => {});
    byBounds.set(key, found);
  }
  return found;
}
