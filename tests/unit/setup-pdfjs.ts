// Vitest's setup file (vitest.config.ts): hands the guarded PDF.js worker that global-pdfjs.ts wrote to PDF.js's fake
// worker, which uses `globalThis.pdfjsWorker` before importing its own file. Every unit test that draws with PDF.js then
// runs it under its bounds, as the site does. The worker (about 2.4 MB) is loaded only when PDF.js first asks for it,
// synchronously (PDF.js reads the property synchronously), so a test file that never opens a PDF never loads it.

import { createRequire } from 'node:module';
import { inject } from 'vitest';

const file = inject('pdfjsGuardedWorker');
const require = createRequire(import.meta.url);
let handler: unknown;
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = {
  get WorkerMessageHandler() {
    return (handler ??= (require(file) as { WorkerMessageHandler: unknown }).WorkerMessageHandler);
  },
};
