// PDF.js's legacy worker for the unit tests, guarded by scripts/pdfjs-guard.mjs with the bounds given (or left as PDF.js
// ships it, with `null`), written once under node_modules/.cache/pdfkaro/ (so it is loaded as it is), named by a hash of
// PDF.js's worker source, the guard's source and the bounds, through a temporary name and a rename, so two runs started
// together never read half a file. Used by the global setup (global-pdfjs.ts, the default bounds) and by the tests that
// need other bounds or PDF.js's own worker (`toolsWith` in guarded-pdfjs.ts), which each get their own copy of PDF.js.
// It imports nothing that draws, so the global setup stays light.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { defaultBounds, guardPdfjsWorker } from '../../scripts/pdfjs-guard.mjs';

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, '../..');
const workerSource = () => readFileSync(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');

export type Bounds = Record<string, number>;

/** The guarded (or, with `null`, unguarded) legacy worker's path, written if it is not there yet. */
export function workerFile(bounds: Bounds | null): string {
  const source = workerSource();
  const guard = readFileSync(join(root, 'scripts/pdfjs-guard.mjs'), 'utf8');
  const hash = createHash('sha256').update(source).update('\0').update(guard).update('\0').update(JSON.stringify(bounds)).digest('hex').slice(0, 16);
  const folder = join(root, 'node_modules/.cache/pdfkaro');
  const file = join(folder, bounds ? `pdf.worker.guarded-${hash}.mjs` : `pdf.worker.own-${hash}.mjs`);
  if (existsSync(file)) return file;
  mkdirSync(folder, { recursive: true });
  // Without its source-map comment: the map is not beside the copy.
  const text = (bounds ? guardPdfjsWorker(source, bounds) : source).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
  const temporary = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temporary, text);
  renameSync(temporary, file);
  return file;
}

/** The guarded legacy worker with the default bounds, as the site ships it. */
export const defaultWorkerFile = () => workerFile({ ...defaultBounds });

