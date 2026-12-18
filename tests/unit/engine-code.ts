// The code of every engine and worker file, comments left out, for the guards that scan what the engines may name:
// `--check` (bound-final-check, task 2.6) and the packing level and grants (bound-qpdf-packing, design decision 6).
// Moved out of bounded-check-steps.test.ts unchanged, and widened to src/workers.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The folders scanned, from the repository's root. */
export const scannedFolders = ['src/engines', 'src/workers'] as const;

/** A source text with its comments left out: block comments, and line comments not inside an address (`https://`). */
export const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** Every `.ts` file under the scanned folders, by its path from the repository's root, with its code, comments left out. */
export function engineCode(): Map<string, string> {
  const root = join(__dirname, '../..');
  const found = new Map<string, string>();
  for (const folder of scannedFolders) {
    const names = (readdirSync(join(root, folder), { recursive: true }) as string[]).filter((name) => name.endsWith('.ts')).sort();
    for (const name of names) found.set(`${folder}/${name}`, withoutComments(readFileSync(join(root, folder, name), 'utf8')));
  }
  return found;
}
