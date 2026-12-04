// Vitest's setup file (vitest.config.ts): loads the guarded PDF.js worker that global-pdfjs.ts wrote, and hands it to
// PDF.js's fake worker, which uses `globalThis.pdfjsWorker` before importing its own file. Every unit test that draws
// with PDF.js then runs it under its bounds, as the site does.

import { pathToFileURL } from 'node:url';
import { inject } from 'vitest';

const worker = await import(pathToFileURL(inject('pdfjsGuardedWorker')).href);
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
