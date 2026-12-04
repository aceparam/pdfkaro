// Vitest's global setup (vitest.config.ts): writes PDF.js's legacy worker, guarded with the default bounds by the same
// function that guards the shipped worker (scripts/pdfjs-guard.mjs), once per run, so every unit test that draws runs
// PDF.js's work under its bounds. The file sits under node_modules/.cache/pdfkaro/, named by a hash of PDF.js's worker
// source, the guard's source and the bounds; it is written to a temporary name and renamed, so two runs started
// together never read half a file. Its path reaches each test file through `provide`, read by setup-pdfjs.ts.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { defaultBounds, guardPdfjsWorker } from '../../scripts/pdfjs-guard.mjs';

declare module 'vitest' {
  export interface ProvidedContext {
    pdfjsGuardedWorker: string;
  }
}

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, '../..');

/** The guarded legacy worker's path, written if it is not there yet. */
export function guardedWorkerFile(): string {
  const source = readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
  const guard = readFileSync(join(root, 'scripts/pdfjs-guard.mjs'), 'utf8');
  const hash = createHash('sha256').update(source).update('\0').update(guard).update('\0').update(JSON.stringify(defaultBounds)).digest('hex').slice(0, 16);
  const folder = join(root, 'node_modules/.cache/pdfkaro');
  const file = join(folder, `pdf.worker.guarded-${hash}.mjs`);
  if (existsSync(file)) return file;
  mkdirSync(folder, { recursive: true });
  // Without its source-map comment: the map is not beside the copy.
  const guarded = guardPdfjsWorker(source).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
  const temporary = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temporary, guarded);
  renameSync(temporary, file);
  return file;
}

export default function setup(project: TestProject) {
  project.provide('pdfjsGuardedWorker', guardedWorkerFile());
}
