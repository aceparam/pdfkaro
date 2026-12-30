// Adds up what each built page makes a browser download before a file is
// chosen: the HTML, its stylesheets and its scripts, compressed.
// Fails if any page is over the budget in SPEC.md (100 KB), measured by gzip,
// the stricter of the two common compressions.
//
// It fails closed. A script or stylesheet in dist/ that no page reaches
// through a link, a script tag or a static import is an error, unless it is
// named in `loadedLater` (scripts/built-files.mjs). So a file fetched by import() or as a Worker
// cannot slip past the budget unnoticed.

import { existsSync, readFileSync } from 'node:fs';
import { relative, posix, sep } from 'node:path';
import { loadedLaterEntries, pageFiles, walk } from './built-files.mjs';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

// The built folder: dist by default, or the one named (dist-all for the full test build, hold-phase-2-tools).
const dist = process.argv[2] ?? 'dist';
const budgetBytes = 100 * 1024;

// Which built files a page reaches, and which load only after a pick (`loadedLater`), are written once in
// scripts/built-files.mjs, so scripts/check-harness.mjs derives its list of allowed files from the same rules.
const loadedLater = loadedLaterEntries();
const filesFor = (htmlFile) => pageFiles(dist, htmlFile);

if (!existsSync(dist)) {
  console.error(`There is no ${dist}/ folder. Run the build first.`);
  process.exit(1);
}

const everyFile = walk(dist);
const pages = everyFile.filter((file) => file.endsWith('.html')).sort();
if (pages.length === 0) {
  console.error(`No pages found in ${dist}/. Run the build first.`);
  process.exit(1);
}

const kb = (bytes) => (bytes / 1024).toFixed(1).padStart(6);
const reached = new Set();
let over = false;

console.log('  gzip  brotli  files  page');
for (const htmlFile of pages) {
  const files = filesFor(htmlFile);
  let gzip = 0;
  let brotli = 0;
  for (const file of files) {
    reached.add(file);
    const bytes = readFileSync(file);
    gzip += gzipSync(bytes, { level: 9 }).length;
    brotli += brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  }
  const tooBig = gzip > budgetBytes;
  over ||= tooBig;
  const page = '/' + posix.normalize(relative(dist, htmlFile).split(sep).join('/')).replace(/\.html$/, '').replace(/^index$/, '');
  console.log(`${kb(gzip)}  ${kb(brotli)}  ${String(files.length).padStart(5)}  ${page}${tooBig ? '   OVER 100 KB' : ''}`);
}

const uncounted = everyFile
  .filter((file) => /\.(?:css|m?js)$/.test(file) && !reached.has(file))
  .filter((file) => !loadedLater.some((entry) => entry.pattern.test(relative(dist, file).split(sep).join('/'))));

// For information: what a visitor fetches once they pick a file, with the WebAssembly. OCR's own files are left out:
// about 11 MB that one tool's page fetches, which would hide any growth of the others.
const onlyOcr = /^(?:ocr|tesseract-core)-/;
const later = everyFile.filter(
  (file) => !reached.has(file) && !onlyOcr.test(posix.basename(file.split(sep).join('/'))) && (file.endsWith('.wasm') || loadedLater.some((entry) => entry.pattern.test(relative(dist, file).split(sep).join('/')))),
);
if (later.length > 0) {
  const gzip = later.reduce((sum, file) => sum + gzipSync(readFileSync(file), { level: 9 }).length, 0);
  console.log(`\nAfter a pick, at most this more is fetched (${later.length} files, with the WebAssembly; OCR's own files are not counted):`);
  console.log(`${kb(gzip)}  gzip`);
}

if (uncounted.length > 0) {
  console.error('\nThese files are in the build but no page was seen to load them, so they were not counted:');
  for (const file of uncounted) console.error(`  ${file}`);
  console.error('If a file loads only after the visitor picks a file, name it in loadedLater in scripts/built-files.mjs.');
  process.exit(1);
}

if (over) {
  console.error('\nA page is over the 100 KB budget.');
  process.exit(1);
}
