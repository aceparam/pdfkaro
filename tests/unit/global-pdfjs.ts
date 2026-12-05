// Vitest's global setup (vitest.config.ts): writes PDF.js's legacy worker, guarded with the default bounds by the same
// function that guards the shipped worker (scripts/pdfjs-guard.mjs), once per run (guarded-worker.ts), so every unit
// test that draws runs PDF.js's work under its bounds. Its path reaches each test file through `provide`, read by
// setup-pdfjs.ts.

import type { TestProject } from 'vitest/node';
import { defaultWorkerFile } from './guarded-worker';

declare module 'vitest' {
  export interface ProvidedContext {
    pdfjsGuardedWorker: string;
  }
}

export default function setup(project: TestProject) {
  project.provide('pdfjsGuardedWorker', defaultWorkerFile());
}
