// Checks the built site: every engine stays its own file, fetched by the
// worker only when its tool runs, and no engine's code lands in the worker
// file itself. Run after a build.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { ocrLanguages } from './built-files.mjs';

// The built folder: dist by default, or the one named (dist-all for the full test build, hold-phase-2-tools).
const builtDir = process.argv[2] ?? 'dist';
const assets = join(builtDir, '_astro');
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

if (!existsSync(assets)) fail(`There is no ${builtDir}/_astro folder. Run the build first.`);

const files = readdirSync(assets);
const workers = files.filter((name) => /^tool\.worker-[A-Za-z0-9_-]{8}\.js$/.test(name));
if (workers.length !== 1) fail(`Expected one tool worker file in ${assets}, found ${workers.length}.`);
const worker = readFileSync(join(assets, workers[0]), 'utf8');

const engineIds = readdirSync(join('src', 'engines', 'tools'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => name.replace(/\.ts$/, ''));

const problems = [];
for (const id of engineIds) {
  const chunks = files.filter((name) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(name));
  if (chunks.length !== 1) {
    problems.push(`The ${id} engine is not its own file (found ${chunks.length}). Its code may be inside the worker.`);
    continue;
  }
  const chunk = chunks[0];
  if (!worker.includes(`import(\`./${chunk}\`)`) && !worker.includes(`import("./${chunk}")`)) {
    problems.push(`The worker does not load ${chunk} with import(), so it is not loaded late.`);
  }
  if (new RegExp(`(?:from|import)\\s*["'\`]\\./${chunk.replace('.', '\\.')}["'\`]`).test(worker)) {
    problems.push(`The worker imports ${chunk} as soon as it starts.`);
  }
}

// A sentence from each engine's own source, and from the page engines' shared
// steps, must not be found in the worker file.
const lateSources = [
  ...engineIds.map((id) => ({ what: `the ${id} engine`, path: join('src', 'engines', 'tools', `${id}.ts`) })),
  { what: "the page engines' shared steps (plain.ts)", path: join('src', 'engines', 'plain.ts') },
  { what: "the page engines' shared steps (outline.ts)", path: join('src', 'engines', 'outline.ts') },
  { what: "the shared qpdf JSON steps (qpdf-json.ts)", path: join('src', 'engines', 'qpdf-json.ts') },
  // The dictionary reader holds no sentence only it holds; the qpdf option only it writes stands in (fix-page-tree-counts).
  { what: 'the dictionary reader (qpdf-dicts.ts)', path: join('src', 'engines', 'qpdf-dicts.ts'), markers: ['--json-stream-data=none'] },
  { what: 'the page-tree check (page-tree.ts)', path: join('src', 'engines', 'page-tree.ts') },
  { what: 'the picture resampling (resample.ts)', path: join('src', 'engines', 'resample.ts') },
  { what: 'the page drawing and its canvas budget (thumbnail.ts)', path: join('src', 'engines', 'thumbnail.ts') },
  { what: 'the drawing step that draws on pages (stamp.ts)', path: join('src', 'engines', 'stamp.ts') },
  { what: 'the page reading and page update steps (pages.ts)', path: join('src', 'engines', 'pages.ts') },
  // shrink.ts's one sentence moved to picture.ts with encodeJpeg, so qpdf's lossless options it alone holds stand in.
  { what: 'the picture steps that make pictures smaller (shrink.ts)', path: join('src', 'engines', 'shrink.ts'), markers: ['--recompress-flate', '--remove-unreferenced-resources=yes'] },
  { what: 'the step that puts pages on sheets (sheets.ts)', path: join('src', 'engines', 'sheets.ts') },
  { what: 'the content reader (content.ts)', path: join('src', 'engines', 'content.ts') },
  // The decoder holds no sentence of its own; the step name only it spells stands in (the filter check at reading spells
  // the filter names too, fix-filter-chains).
  { what: 'the shared decoder (decode.ts)', path: join('src', 'engines', 'decode.ts'), markers: ['asciihex'] },
  // The shared zlib writer's fixed sentences (fix-zlib-writer) are named too, so the check fails if they are reworded away.
  { what: 'the shared zlib steps (zlib.ts)', path: join('src', 'engines', 'zlib.ts'), markers: ['A zlib stream was not the length it was given.', 'A zlib stream was given more data after its end.'] },
  { what: 'the shared text steps (page-text.ts)', path: join('src', 'engines', 'page-text.ts') },
  // The Office converters' shared steps (add-office-to-pdf, add-pdf-to-office).
  { what: 'the Office file reading (zip-read.ts)', path: join('src', 'engines', 'zip-read.ts') },
  { what: 'the page setting (text-flow.ts)', path: join('src', 'engines', 'text-flow.ts'), markers: ['justify'] },
  { what: 'the PDF writing (pdf-draw.ts)', path: join('src', 'engines', 'pdf-draw.ts') },
  { what: 'the page reading for Office files (page-parts.ts)', path: join('src', 'engines', 'page-parts.ts') },
  { what: 'the Office file writing (office-write.ts)', path: join('src', 'engines', 'office-write.ts'), markers: ['<Override PartName='] },
  { what: "Repair PDF's pre-pass (rebuild.ts)", path: join('src', 'engines', 'rebuild.ts') },
  { what: 'the OCR driver (ocr.ts)', path: join('src', 'engines', 'ocr.ts') },
  { what: "OCR's invisible text (ocr-text.ts)", path: join('src', 'engines', 'ocr-text.ts') },
  { what: 'the early listing estimate (listing-estimate.ts)', path: join('src', 'engines', 'listing-estimate.ts') },
  { what: 'the filter check at reading (stream-filters.ts)', path: join('src', 'engines', 'stream-filters.ts') },
  { what: 'the incremental update (incremental.ts)', path: join('src', 'engines', 'incremental.ts') },
  { what: 'the signature step (cms.ts)', path: join('src', 'engines', 'cms.ts') },
  { what: 'the certificate reader (certificate.ts)', path: join('src', 'engines', 'certificate.ts') },
];
for (const { what, path, markers } of lateSources) {
  const source = readFileSync(path, 'utf8');
  const sentences = [...source.matchAll(/['"`]([A-Z][^'"`\n$]{15,})['"`]/g)].map((match) => match[1]);
  for (const marker of markers ?? []) {
    if (!source.includes(marker)) problems.push(`${path} no longer holds "${marker}", so this check would find nothing.`);
    sentences.push(marker);
  }
  if (sentences.length === 0) problems.push(`No sentence was found in ${path} to look for in the worker file.`);
  for (const sentence of sentences) {
    if (worker.includes(sentence)) problems.push(`The worker file holds code from ${what} ("${sentence}").`);
  }
}

// PDF.js and its helper data load late, from files of their own, never inside the worker file.
const pdfjsDisplay = files.filter((name) => /^pdf-[A-Za-z0-9_-]{8}\.js$/.test(name));
const pdfjsWorker = files.filter((name) => /^pdf\.worker\.min-[A-Za-z0-9_-]{8}\.mjs$/.test(name));
const pdfjsData = files.filter((name) => /^pdfjs-data-[A-Za-z0-9_-]{8}\.js$/.test(name));
for (const [what, found] of [['PDF.js', pdfjsDisplay], ["PDF.js's worker", pdfjsWorker], ["PDF.js's helper data", pdfjsData]]) {
  if (found.length !== 1) problems.push(`Expected ${what} as one file of its own in ${assets}, found ${found.length}.`);
}
if (worker.includes('Invalid factory url') || worker.includes('pdfjsVersion')) problems.push('The worker file holds code from PDF.js.');
// PDF.js reaches engines through `tools` only (lint refuses its value imports there), so no engine's file holds it.
for (const name of files.filter((each) => engineIds.some((id) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(each)))) {
  const source = readFileSync(join(assets, name), 'utf8');
  if (source.includes('Invalid factory url') || source.includes('pdfjsVersion')) problems.push(`${name} holds code from PDF.js.`);
}
if (worker.includes('data:application/octet-stream;base64') || worker.includes('data:font/')) problems.push("The worker file holds PDF.js's helper data.");

// Tesseract (add-ocr) loads late, from this site alone: its loader, its script and one file for each language, none of
// them in the worker's own file or in an engine's, and no address on another host in any of them. The names of the
// hosts tesseract.js fetches from by default are looked for everywhere, so that package can never slip in.
const tesseractFiles = ['ocr', 'tesseract-core-simd-lstm', ...ocrLanguages.map((language) => `ocr-${language}`)];
for (const name of tesseractFiles) {
  const found = files.filter((each) => new RegExp(`^${name}-[A-Za-z0-9_-]{8}\\.js$`).test(each));
  if (found.length !== 1) problems.push(`Expected ${name} as one file of its own in ${assets}, found ${found.length}.`);
  for (const each of found) {
    // The licence's own web addresses are words, not places to fetch from.
    const source = readFileSync(join(assets, each), 'utf8').replace(/https?:\/\/www\.apache\.org\/licenses\/[A-Z0-9.-]*/g, '');
    if (/https?:\/\//.test(source)) problems.push(`${each} holds an address on another host.`);
  }
}
if (files.filter((name) => /^tesseract-core.*\.wasm$/.test(name)).length !== 1) problems.push(`Expected one build of Tesseract's WebAssembly in ${assets}.`);
if (worker.includes('TessBaseAPI')) problems.push("The worker file holds Tesseract's code or its driver.");
for (const name of files.filter((each) => /\.m?js$/.test(each))) {
  if (/jsdelivr|unpkg|projectnaptha/i.test(readFileSync(join(assets, name), 'utf8'))) problems.push(`${name} names a host tesseract.js fetches from.`);
}
// Tesseract is shipped with its licence and the notices of the libraries inside it, held back tool or not.
const ocrNotices = ["This software is based in part on the work of the Independent JPEG Group.", 'Leptonica.  All rights reserved.', 'Copyright (c) 2010, Google Inc.', '1988-1997 Sam Leffler'];
const ocrLoader = files.find((name) => /^ocr-[A-Za-z0-9_-]{8}\.js$/.test(name));
const ocrText = ocrLoader ? readFileSync(join(assets, ocrLoader), 'utf8') : '';
for (const sentence of ['TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION', ...ocrNotices]) {
  if (!ocrText.includes(sentence)) problems.push(`Tesseract's loader does not hold the notice "${sentence}".`);
}
// The most one file may be on the host the site is meant for (Cloudflare Pages: 25 MiB).
for (const name of files) if (statSync(join(assets, name)).size > 25 * 1024 * 1024) problems.push(`${name} is over 25 MiB, more than the host takes.`);

// fflate's zip step loads late, from a file of its own, never inside the worker file.
const fflate = files.filter((name) => /^fflate-[A-Za-z0-9_-]{8}\.js$/.test(name));
if (fflate.length !== 1) problems.push(`Expected fflate as one file of its own in ${assets}, found ${fflate.length}.`);
else if (!worker.includes(`import(\`./${fflate[0]}\`)`) && !worker.includes(`import("./${fflate[0]}")`)) {
  problems.push(`The worker does not load ${fflate[0]} with import(), so it is not loaded late.`);
}
// The page engines' shared steps load late: besides their sentences, above, qpdf's option for the plain copy.
if (worker.includes('--object-streams=disable')) problems.push("The worker file holds the page engines' shared steps.");
// Compress PDF's steps load late: besides their sentences, above, qpdf's options for reading raw streams and writing again.
for (const option of ['--json-stream-prefix=', '--recompress-flate', '--update-from-json=']) {
  if (worker.includes(option)) problems.push(`The worker file holds Compress PDF's steps ("${option}").`);
}

// fflate's own error words, present only if fflate itself is in the file. (Its code-length order table, checked here
// before, is the zlib standard's and is also in the opening count's own small inflater, Build decision 48.)
const fflateMarker = 'invalid length/literal';
if (!fflate.some((name) => readFileSync(join(assets, name), 'utf8').includes(fflateMarker))) problems.push(`fflate's file no longer holds "${fflateMarker}", so the checks for fflate's code would find nothing.`);
if (worker.includes(fflateMarker)) problems.push("The worker file holds fflate's code.");

// The native canvas package used by tests in Node must never be shipped. PDF.js names it,
// for Node only, in its own script; nothing else may.
for (const name of files.filter((each) => /\.m?js$/.test(each) && !pdfjsDisplay.includes(each))) {
  if (readFileSync(join(assets, name), 'utf8').includes('@napi-rs')) problems.push(`${name} names @napi-rs, a package that is never shipped.`);
}

// PDF.js must run no generated code: the version is what protects against
// CVE-2024-4367, and this keeps a later version from bringing such code back.
for (const name of [...pdfjsDisplay, ...pdfjsWorker]) {
  const source = readFileSync(join(assets, name), 'utf8');
  if (/\beval\(|new Function\(/.test(source)) problems.push(`${name} holds eval( or new Function(.`);
}

// pdf-lib loads late, from one file of its own, never inside the worker file or an engine's file
// (Image to PDF's engine takes it from its tools, with `import type` only). A sentence from pdf-lib's
// own source marks its code.
const pdflib = files.filter((name) => /^pdflib-[A-Za-z0-9_-]{8}\.js$/.test(name));
const pdflibSentence = 'SOI not found in JPEG';
let pdflibNote = '';
if (pdflib.length !== 1) problems.push(`Expected pdf-lib as one file of its own in ${assets}, found ${pdflib.length}.`);
else {
  if (!worker.includes(`import(\`./${pdflib[0]}\`)`) && !worker.includes(`import("./${pdflib[0]}")`)) {
    problems.push(`The worker does not load ${pdflib[0]} with import(), so it is not loaded late.`);
  }
  const library = readFileSync(join(assets, pdflib[0]), 'utf8');
  if (!library.includes(pdflibSentence)) problems.push(`${pdflib[0]} does not hold pdf-lib's sentence "${pdflibSentence}", so this check would find nothing.`);
  // node-html-better-parser comes with pdf-lib (for drawing SVG); the bundler cannot leave it out. Noted, not refused.
  pdflibNote = library.includes('<!--[^]*?(?=-->)-->') ? `; node-html-better-parser is in ${pdflib[0]}` : `; node-html-better-parser is not in ${pdflib[0]}`;
}
for (const name of [workers[0], ...files.filter((each) => engineIds.some((id) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(each)))]) {
  if (readFileSync(join(assets, name), 'utf8').includes(pdflibSentence)) problems.push(`${name} holds pdf-lib's code.`);
}
// node-forge's parts that read a certificate file (Sign with a certificate) load late, from one file of their own, which
// no other file imports; its engine takes them from its tools. The words mark forge's DER reader; its network, TLS and
// random parts are never in it.
const certificates = files.filter((name) => /^certificates-[A-Za-z0-9_-]{8}\.js$/.test(name));
const forgeMarker = 'Too few bytes to parse DER.';
if (certificates.length !== 1) problems.push(`Expected the certificate library as one file of its own in ${assets}, found ${certificates.length}.`);
else {
  if (!worker.includes(`import(\`./${certificates[0]}\`)`) && !worker.includes(`import("./${certificates[0]}")`)) problems.push(`The worker does not load ${certificates[0]} with import(), so it is not loaded late.`);
  const library = readFileSync(join(assets, certificates[0]), 'utf8');
  if (!library.includes(forgeMarker)) problems.push(`${certificates[0]} does not hold node-forge's "${forgeMarker}", so this check would find nothing.`);
  if (/XMLHttpRequest|\bfetch\(|WebSocket|\beval\(|new Function\(|TLS_RSA/.test(library)) problems.push(`${certificates[0]} holds node-forge code that reaches the network or runs generated code.`);
  for (const name of files.filter((each) => /\.m?js$/.test(each) && each !== certificates[0])) {
    if (readFileSync(join(assets, name), 'utf8').includes(forgeMarker)) problems.push(`${name} holds node-forge's code.`);
  }
}
// The drawing step (stamp.ts, for Add page numbers, then Watermark and Sign PDF) takes pdf-lib from its tools too,
// and the page reading and page update steps it shares with Crop PDF and Resize pages (pages.ts) use no pdf-lib at
// all: whichever file holds each one's code, found by a sentence of its own, holds none of pdf-lib's, and is not the worker.
const holdersOf = {};
for (const [what, sentence] of [
  ['the drawing step (stamp.ts)', 'A drawing used an object that cannot be written.'],
  ['the page reading and page update steps (pages.ts)', 'A page is too small or too large to draw on.'],
]) {
  const holders = files.filter((name) => /\.js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(sentence));
  holdersOf[what] = holders;
  if (holders.length !== 1) problems.push(`Expected ${what} in one file, found ${holders.length}.`);
  for (const name of holders) {
    if (name === workers[0]) problems.push(`The worker file holds ${what}.`);
    if (readFileSync(join(assets, name), 'utf8').includes(pdflibSentence)) problems.push(`${name}, which holds ${what}, holds pdf-lib's code.`);
  }
}
// The drawing step's file is for the tools that draw with pdf-lib: no engine file may import it unless that
// engine's job loads pdf-lib (`loads.job`, read from its source), so a tool that only reads and places pages
// (Crop PDF, Resize pages) never fetches it. At least one engine must import it, so the rule cannot pass by finding nothing.
const stampHolders = holdersOf['the drawing step (stamp.ts)'] ?? [];
let stampImporters = 0;
for (const id of engineIds) {
  const engineFile = files.find((each) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(each));
  if (!engineFile) continue;
  const job = /export const loads[^=]*=\s*\{[^}]*\bjob:\s*\[([^\]]*)\]/.exec(readFileSync(join('src', 'engines', 'tools', `${id}.ts`), 'utf8'));
  if (!job) {
    problems.push(`Could not read loads.job of ${id}.`);
    continue;
  }
  const drawsWithPdflib = /['"]pdflib['"]/.test(job[1]);
  const text = readFileSync(join(assets, engineFile), 'utf8');
  for (const name of stampHolders) {
    if (!text.includes(name)) continue;
    stampImporters++;
    if (!drawsWithPdflib) problems.push(`${engineFile} imports the drawing step (${name}), but ${id}'s job does not load pdf-lib.`);
  }
}
if (stampImporters === 0) problems.push('No engine imports the drawing step, so the rule on who may import it found nothing to check.');

// Repair PDF's pre-pass (rebuild.ts) rewrites a file for pdf-lib's reader: only an engine whose read set lists pdf-lib
// may import it (read from the sources), and it is inlined into that engine's file, with no file of its own.
const prepassSentence = 'The pre-pass was given something other than bytes.';
let prepassImporters = 0;
for (const id of engineIds) {
  const source = readFileSync(join('src', 'engines', 'tools', `${id}.ts`), 'utf8');
  if (!/from\s+['"]\.\.\/rebuild['"]/.test(source)) continue;
  prepassImporters++;
  const read = /export const loads[^=]*=\s*\{\s*read:\s*\[([^\]]*)\]/.exec(source);
  if (!read || !/['"]pdflib['"]/.test(read[1])) problems.push(`${id} imports the pre-pass (rebuild.ts), but its read set does not list pdf-lib.`);
  const engineFile = files.find((each) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(each));
  if (!engineFile || !readFileSync(join(assets, engineFile), 'utf8').includes(prepassSentence)) problems.push(`The pre-pass (rebuild.ts) is not inlined into ${id}'s own file.`);
}
if (prepassImporters === 0) problems.push('No engine imports the pre-pass (rebuild.ts), so the rule on who may import it found nothing to check.');
const prepassHolders = files.filter((name) => /\.js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(prepassSentence));
if (prepassHolders.length !== 1) problems.push(`Expected the pre-pass (rebuild.ts) in one file, found ${prepassHolders.length}.`);

// No engine imports another engine (read from the sources): what two tools share lives outside src/engines/tools/
// (shrink.ts, pages.ts, plain.ts and so on), so loading one tool never brings another tool's engine with it.
const toolsDir = resolve('src', 'engines', 'tools');
let engineImports = 0;
for (const id of engineIds) {
  const source = readFileSync(join(toolsDir, `${id}.ts`), 'utf8');
  const specifiers = [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"`]([^'"`\n]+)['"`]/g)].map((match) => match[1]);
  for (const specifier of specifiers) {
    engineImports++;
    if (!specifier.startsWith('.')) continue;
    const target = resolve(toolsDir, specifier);
    if (dirname(target) === toolsDir || target === toolsDir || target.startsWith(toolsDir + sep)) {
      problems.push(`src/engines/tools/${id}.ts imports another engine's file (${specifier}); shared steps belong outside src/engines/tools/.`);
    }
  }
}
if (engineImports === 0) problems.push('No import was found in any engine source, so the rule that no engine imports another found nothing to check.');
// Nor does a shared file under src/engines/ import an engine: it would bring that tool's engine into every tool that
// shares it.
const enginesDir = resolve('src', 'engines');
let sharedImports = 0;
for (const name of readdirSync(enginesDir).filter((each) => /\.ts$/.test(each))) {
  const source = readFileSync(join(enginesDir, name), 'utf8');
  for (const [, specifier] of source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"`]([^'"`\n]+)['"`]/g)) {
    sharedImports++;
    if (!specifier.startsWith('.')) continue;
    const target = resolve(enginesDir, specifier);
    if (target === toolsDir || target.startsWith(toolsDir + sep)) problems.push(`src/engines/${name} imports an engine's file (${specifier}); a shared step must not depend on one tool.`);
  }
}
if (sharedImports === 0) problems.push('No import was found in any shared engine file, so the rule that none imports an engine found nothing to check.');

// The picture reader never imports the picture steps that make pictures smaller (shrink.ts): every tool that reads
// pictures would then fetch shrink.ts, plain.ts and qpdf's steps with it. encodeJpeg lives in picture.ts for this.
const importsOf = (path) => [...readFileSync(path, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"`]([^'"`\n]+)['"`]/g)].map((match) => match[1]);
// A relative specifier as the module it names: with or without `.ts` or `.js`, or a folder's `index`.
const targetOf = (from, specifier) => resolve(dirname(from), specifier).replace(/\.(ts|js|mjs)$/, '').replace(new RegExp(`\\${sep}index$`), '');
const sources = (dir) => readdirSync(dir).filter((each) => /\.(ts|tsx|mjs|js)$/.test(each)).map((each) => join(dir, each));
const engineSources = [...sources(enginesDir), ...engineIds.map((id) => join(toolsDir, `${id}.ts`))];
const pictureImports = importsOf(join(enginesDir, 'picture.ts'));
if (pictureImports.length === 0) problems.push('No import was found in src/engines/picture.ts, so the rule that it never imports shrink.ts found nothing to check.');
for (const specifier of pictureImports) {
  if (specifier.startsWith('.') && targetOf(join(enginesDir, 'picture.ts'), specifier) === join(enginesDir, 'shrink')) {
    problems.push(`src/engines/picture.ts imports the picture steps that make pictures smaller (${specifier}); the picture reader must never bring shrink.ts with it.`);
  }
  // Nor the picture work count (fix-sign-picture-budget), which only Sign PDF's engine and item-pictures.ts may bring.
  if (specifier.startsWith('.') && targetOf(join(enginesDir, 'picture.ts'), specifier) === join(enginesDir, 'picture-work')) {
    problems.push(`src/engines/picture.ts imports the picture work count (${specifier}); the picture reader must never bring picture-work.ts with it.`);
  }
}
// The form-field rules (fields.ts) never import the content reader (content.ts): Flatten PDF fetches fields.ts with its
// job, and would then fetch content-*.js too. Fill a form's /Tx check lives in its own engine file for this
// (add-fill-pdf-form, task 4.2).
const fieldsImports = importsOf(join(enginesDir, 'fields.ts'));
if (fieldsImports.length === 0) problems.push('No import was found in src/engines/fields.ts, so the rule that it never imports content.ts found nothing to check.');
for (const specifier of fieldsImports) {
  if (specifier.startsWith('.') && targetOf(join(enginesDir, 'fields.ts'), specifier) === join(enginesDir, 'content')) {
    problems.push(`src/engines/fields.ts imports the content reader (${specifier}); the form-field rules must never bring content.ts with them.`);
  }
}
// The decoder (decode.ts) never imports the content reader (content.ts): content.ts re-exports the decoder, and the
// form tools will import the decoder without the tokenizer (fix-field-drawing-reads, task 0.2).
const decodeImports = importsOf(join(enginesDir, 'decode.ts'));
if (decodeImports.length === 0) problems.push('No import was found in src/engines/decode.ts, so the rule that it never imports content.ts found nothing to check.');
for (const specifier of decodeImports) {
  if (specifier.startsWith('.') && targetOf(join(enginesDir, 'decode.ts'), specifier) === join(enginesDir, 'content')) {
    problems.push(`src/engines/decode.ts imports the content reader (${specifier}); the decoder must never bring content.ts with it.`);
  }
}
// The decoder's one run-time import is the shared zlib steps; anything else it imports is a type, erased from the build
// (fix-field-drawing-reads, task 2.3), so it never brings the tokenizer, qpdf or a library with it.
{
  const path = join(enginesDir, 'decode.ts');
  const runtime = [...readFileSync(path, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  if (runtime.length === 0) problems.push('No run-time import was found in src/engines/decode.ts, so the rule that it imports only the zlib steps found nothing to check.');
  for (const specifier of runtime) {
    if (!specifier.startsWith('.') || targetOf(path, specifier) !== join(enginesDir, 'zlib')) problems.push(`src/engines/decode.ts imports ${specifier} at run time; the decoder may bring only the shared zlib steps (./zlib).`);
  }
}
// The page-tree check (page-tree.ts, fix-page-tree-counts, task 2.1) and the filter check (stream-filters.ts,
// fix-filter-chains, task 5.1) bring only the dictionary reader at run time, so every PDF tool's reading fetches no
// update-writing step, library or other engine code with them.
for (const [file, what] of [['page-tree.ts', 'the page-tree check'], ['stream-filters.ts', 'the filter check']]) {
  const path = join(enginesDir, file);
  const runtime = [...readFileSync(path, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  if (runtime.length === 0) problems.push(`No run-time import was found in src/engines/${file}, so the rule that it imports only the dictionary reader found nothing to check.`);
  for (const specifier of runtime) {
    if (!specifier.startsWith('.') || targetOf(path, specifier) !== join(enginesDir, 'qpdf-dicts')) problems.push(`src/engines/${file} imports ${specifier} at run time; ${what} may bring only the dictionary reader (./qpdf-dicts).`);
  }
}
/** Every engine source that imports `module` (a path under src/engines/, without extension), by file. */
const importersOf = (module) => engineSources.filter((name) => importsOf(name).some((specifier) => specifier.startsWith('.') && targetOf(name, specifier) === module));
const toolOf = (name) => (dirname(name) === toolsDir ? name.slice(toolsDir.length + 1, -3) : undefined);
// The page-building steps for pictures (picture-pages.ts) are imported only by the two picture tools' engines, and with
// two importers they are a file of their own, which the worker file never holds.
const picturePagesImporters = new Set(['images-to-pdf', 'webp-tiff-to-pdf', 'scan-to-pdf']);
const picturePagesUsers = importersOf(join(enginesDir, 'picture-pages'));
if (picturePagesUsers.length === 0) problems.push('No engine imports the picture page steps (picture-pages.ts), so the rule on who may import it found nothing to check.');
for (const name of picturePagesUsers) {
  if (!picturePagesImporters.has(toolOf(name))) problems.push(`${name} imports the picture page steps (picture-pages.ts); only ${[...picturePagesImporters].join(', ')} may.`);
}
const picturePagesFiles = files.filter((name) => /^picture-pages-[A-Za-z0-9_-]{8}\.js$/.test(name));
const picturePagesMarker = 'A picture is not the size its header says.';
if (picturePagesFiles.length !== 1) problems.push(`Expected the picture page steps (picture-pages.ts) as one file of their own, found ${picturePagesFiles.length}.`);
else if (!readFileSync(join(assets, picturePagesFiles[0]), 'utf8').includes(picturePagesMarker)) problems.push(`${picturePagesFiles[0]} does not hold "${picturePagesMarker}", so this check would find nothing.`);
if (worker.includes(picturePagesMarker)) problems.push('The worker file holds the picture page steps (picture-pages.ts).');
// The resampling (resample.ts) stays imported by Compress PDF's picture steps and Compress to a target size alone, so it
// stays inside shrink's file and no other tool's job fetches one more file for it.
const resampleImporters = new Set([join(enginesDir, 'shrink.ts'), join(toolsDir, 'compress-to-target.ts')]);
for (const name of importersOf(join(enginesDir, 'resample'))) {
  if (!resampleImporters.has(name)) problems.push(`${name} imports the resampling (resample.ts); only shrink.ts and compress-to-target.ts may, so it is never split into a file of its own.`);
}
// No dynamic import() in engine or thumbnail code: no code is fetched by a choice made from a file. The worker's own
// import() calls are the fixed ones below, and its engines come from the table by tool id.
for (const name of engineSources) {
  if (/\bimport\s*\(/.test(readFileSync(name, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))) problems.push(`${name} calls import(); engine and thumbnail code fetches nothing.`);
}
const workerSourceAllowed = new Set(['fflate', '../engines/qpdf', '@neslinesli93/qpdf-wasm', './pdfjs-data', './pdflib', './ocr', './certificates', 'pdfjs-dist', '../engines/thumbnail', '../engines/picture-thumbnail']);
const workerSource = readFileSync(join('src', 'workers', 'tool.worker.ts'), 'utf8');
for (const [, specifier] of workerSource.matchAll(/\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) {
  // The harness tools' test engine, imported only under the harness build's flag (add-page-placement), which the
  // published build folds away: allowed in the source only inside that branch, and never in the built worker.
  if (specifier === '../harness/engine') {
    if (!/if \(__PDFKARO_HARNESS__\) \{\s*const \{ harnessEngines \} = await import\('\.\.\/harness\/engine'\);/.test(workerSource)) {
      problems.push("src/workers/tool.worker.ts imports the harness engine outside its flag's branch.");
    }
    continue;
  }
  if (!workerSourceAllowed.has(specifier)) problems.push(`src/workers/tool.worker.ts calls import('${specifier}'), which is not one of its fixed libraries.`);
}
if (/harness/i.test(worker)) problems.push('The built tool worker names the harness.');
if (/\bimport\s*\(\s*[^'"`\s]/.test(workerSource.replace(/\/\/.*$/gm, ''))) problems.push('src/workers/tool.worker.ts calls import() with a computed name.');
// No worker file imports the registry (src/tools/): the worker knows a tool by its engine, never by its words.
for (const name of sources(join('src', 'workers'))) {
  for (const specifier of importsOf(name)) {
    if (specifier.startsWith('.') && targetOf(name, specifier).startsWith(resolve('src', 'tools'))) problems.push(`${name} imports from src/tools/ (${specifier}); a worker file never reads the registry.`);
  }
}
// WebP and TIFF to PDF's readers (webp.ts, tiff.ts) sit inside its engine's file, never in the worker file.
const webpTiffFile = files.find((name) => /^webp-tiff-to-pdf-[A-Za-z0-9_-]{8}\.js$/.test(name));
const webpTiffEngine = webpTiffFile ? readFileSync(join(assets, webpTiffFile), 'utf8') : '';
for (const [what, marker] of [
  ['the TIFF reader (tiff.ts)', 'The TIFF data is damaged.'],
  ['the WebP reader (webp.ts)', 'ALPH'],
]) {
  if (!webpTiffEngine.includes(marker)) problems.push(`WebP and TIFF to PDF's engine file does not hold ${what} ("${marker}").`);
  if (worker.includes(marker)) problems.push(`The worker file holds ${what} ("${marker}").`);
}
// The fax decoder (ccitt.ts) has two importers, WebP and TIFF to PDF and Extract images (add-extract-images), so it is
// one shared file of its own, named ccitt-[hash].js in astro.config.mjs: found by its marker in exactly one built
// file, that one, never in the worker file or an engine's file.
const faxMarker = 'The fax data is damaged.';
if (!readFileSync(join('src', 'engines', 'ccitt.ts'), 'utf8').includes(faxMarker)) problems.push(`src/engines/ccitt.ts no longer holds "${faxMarker}", so this check would find nothing.`);
const faxHolders = files.filter((name) => /\.js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(faxMarker));
const engineFile = (name) => engineIds.some((id) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(name));
if (faxHolders.length !== 1) problems.push(`Expected the fax decoder (ccitt.ts) in one built file, found ${faxHolders.length}.`);
for (const name of faxHolders) {
  if (!/^ccitt-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`The fax decoder (ccitt.ts) is in ${name}, not in ccitt-[hash].js.`);
  if (name === workers[0]) problems.push('The worker file holds the fax decoder (ccitt.ts).');
  if (engineFile(name)) problems.push(`The engine file ${name} holds the fax decoder (ccitt.ts); with two importers it is a shared file of its own.`);
}

// The shared decoder (decode.ts) has importers in several engines' files (through content.ts and fields.ts), so it is
// one shared file of its own, named decode-[hash].js in astro.config.mjs: found by its marker in exactly one built file,
// never in the worker file, an engine's file or the tokenizer's file (content-*.js). Flatten PDF's engine reaches the
// decoder through its static imports and never the tokenizer (fix-field-drawing-reads, task 2.3).
const decodeMarker = 'asciihex';
if (!readFileSync(join('src', 'engines', 'decode.ts'), 'utf8').includes(`'${decodeMarker}'`)) problems.push(`src/engines/decode.ts no longer holds "${decodeMarker}", so this check would find nothing.`);
// The minifier may write the marker in any quote (fix-filter-chains, design decision 8).
const quotedDecodeMarker = new RegExp(`["'\`]${decodeMarker}["'\`]`);
const decodeHolders = files.filter((name) => /\.js$/.test(name) && quotedDecodeMarker.test(readFileSync(join(assets, name), 'utf8')));
if (decodeHolders.length !== 1) problems.push(`Expected the shared decoder (decode.ts) in one built file, found ${decodeHolders.length} (${decodeHolders.join(', ')}).`);
for (const name of decodeHolders) {
  if (!/^decode-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`The shared decoder (decode.ts) is in ${name}, not in decode-[hash].js.`);
  if (name === workers[0]) problems.push('The worker file holds the shared decoder (decode.ts).');
  if (engineFile(name)) problems.push(`The engine file ${name} holds the shared decoder (decode.ts); it is a shared file of its own.`);
}
/** Every built file a built file reaches through its static imports, itself left out. */
const builtImports = (start) => {
  const reached = new Set();
  const queue = [start];
  while (queue.length > 0) {
    const name = queue.shift();
    const text = readFileSync(join(assets, name), 'utf8');
    for (const match of text.matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"']+)["']/g)) {
      if (!reached.has(match[1]) && files.includes(match[1])) {
        reached.add(match[1]);
        queue.push(match[1]);
      }
    }
  }
  return reached;
};
const flattenEngine = files.find((name) => /^flatten-pdf-[A-Za-z0-9_-]{8}\.js$/.test(name));
if (!flattenEngine) problems.push('Flatten PDF has no engine file of its own.');
else {
  const reached = [...builtImports(flattenEngine)];
  if (!reached.some((name) => /^decode-[A-Za-z0-9_-]{8}\.js$/.test(name))) problems.push(`${flattenEngine} does not reach the shared decoder's file (decode-[hash].js) through its imports.`);
  for (const name of reached) if (/^content-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`${flattenEngine} reaches the tokenizer's file (${name}); Flatten PDF brings the decoder without it.`);
}

// The picture reader and the picture thumbnail load late, from files of their own, never inside the worker file.
// picture.ts's marker names stand in for its code, with the one sentence it holds (encodeJpeg's).
const sentencesIn = (path) => [...readFileSync(path, 'utf8').matchAll(/['"`]([A-Z][^'"`\n$]{15,})['"`]/g)].map((match) => match[1]);
for (const [what, pattern, markers] of [
  ['the picture reader', /^picture-[A-Za-z0-9_-]{8}\.js$/, ['ICC_PROFILE', 'mntr', 'acTL', 'A picture step was given a picture it cannot redo.']],
  ['the picture thumbnail', /^picture-thumbnail-[A-Za-z0-9_-]{8}\.js$/, sentencesIn(join('src', 'engines', 'picture-thumbnail.ts'))],
]) {
  const found = files.filter((name) => pattern.test(name));
  if (found.length !== 1) {
    problems.push(`Expected ${what} as one file of its own in ${assets}, found ${found.length}.`);
    continue;
  }
  const own = readFileSync(join(assets, found[0]), 'utf8');
  if (markers.length === 0) problems.push(`Nothing was found to mark ${what}'s code.`);
  for (const marker of markers) {
    if (!own.includes(marker)) problems.push(`${found[0]} does not hold "${marker}", so this check would find nothing.`);
    if (worker.includes(marker)) problems.push(`The worker file holds code from ${what} ("${marker}").`);
  }
}

// The shared PNG step (png-image.ts, bound-png-embedding, design decision 9) is imported by the picture reader alone,
// so it is built into picture-*.js, which every tool that puts a PNG into a PDF already fetches: a second importer would
// split it into a file of its own, one more request on three tools. picture-*.js brings only the zlib steps with it:
// never pdf-lib's file, fflate's chunk, the qpdf wrapper's file or the packing allowance.
{
  const pngImageUsers = importersOf(join(enginesDir, 'png-image'));
  if (pngImageUsers.length === 0) problems.push('No engine imports the shared PNG step (png-image.ts), so the rule on who may import it found nothing to check.');
  for (const name of pngImageUsers) if (name !== join(enginesDir, 'picture.ts')) problems.push(`${name} imports the shared PNG step (png-image.ts); only src/engines/picture.ts may.`);
  if (files.some((name) => /^png-image-[A-Za-z0-9_-]{8}\.js$/.test(name))) problems.push('The shared PNG step (png-image.ts) was built as a file of its own; it belongs inside picture-*.js.');
  const pngImageMarker = 'These files would pass the picture work budget.';
  const holders = files.filter((name) => /\.m?js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(pngImageMarker));
  const pictureFiles = holders.filter((name) => /^picture-[A-Za-z0-9_-]{8}\.js$/.test(name));
  if (pictureFiles.length !== 1 || holders.length !== 1) problems.push(`The shared PNG step's sentence ("${pngImageMarker}") should be in picture-*.js only; found in ${holders.join(', ') || 'no file'}.`);
  if (worker.includes(pngImageMarker)) problems.push('The worker file holds the shared PNG step (png-image.ts).');
  const pictureFile = files.find((name) => /^picture-[A-Za-z0-9_-]{8}\.js$/.test(name));
  if (pictureFile) {
    const imported = [...readFileSync(join(assets, pictureFile), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']\.\/([^"']+)["']/g)].map((match) => match[1]);
    if (imported.length === 0) problems.push(`${pictureFile} imports nothing, so the rule that it imports only the zlib steps found nothing to check.`);
    for (const name of imported) if (!/^zlib-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`${pictureFile} imports ${name}; the picture reader may bring only the zlib steps (zlib-*.js).`);
  }
}

// Every worker starts from a blob: address that imports the real file, so it runs under the page's
// Content Security Policy (src/workers/start-worker.ts); one started straight from a file would run
// with none, and the policy's worker-src 'self' cannot stop that. So each `new Worker(` in the built
// files must be the start helper's own: just before it, in the same function, the blob holding only
// `import ${JSON.stringify(address)};` as text/javascript, and the worker started from that blob's
// address. The one named exception is PDF.js's display file, whose own worker starts are never reached:
// the site sets GlobalWorkerOptions.workerPort and never workerSrc or rendererSrc (a unit test checks).
// The other is one place in node-forge's util.js: `estimateCores`, which counts processor cores for making keys and which
// nothing on this site calls (no source names it, checked here, and node-forge's key-making files are not shipped).
// No SharedWorker is started anywhere.
// `new Worker(`, `new self.Worker(`, and a computed `new globalThis["Worker"](`, '…' or `…` form.
const workerStart = /new\s+(?:[\w$]+(?:\.|\[\s*["'`](?=(?:Shared)?Worker["'`])))*(Shared)?Worker(?:["'`]\s*\])?\s*\(/g;
const blobText = 'new Blob([`import ${JSON.stringify(';
let helperStarts = 0;
const helperFiles = [];
let forgeStarts = 0;
for (const name of [...engineSources, ...sources(join('src', 'workers')), ...sources(join('src', 'types'))]) if (readFileSync(name, 'utf8').includes('estimateCores')) problems.push(`${name} names node-forge's estimateCores, which starts a worker with no policy.`);
for (const name of files.filter((each) => /\.m?js$/.test(each))) {
  const source = readFileSync(join(assets, name), 'utf8');
  for (const match of source.matchAll(workerStart)) {
    if (match[1]) {
      problems.push(`${name} starts a SharedWorker; the site starts none.`);
      continue;
    }
    if (pdfjsDisplay.includes(name)) continue;
    if (name === certificates[0] && (forgeStarts += 1) === 1 && /\.estimateCores\s*=\s*function/.test(source.slice(Math.max(0, match.index - 1500), match.index))) continue;
    const before = source.slice(Math.max(0, match.index - 400), match.index);
    const blobAt = before.lastIndexOf(blobText);
    const between = blobAt === -1 ? '' : before.slice(blobAt);
    const object = /([\w$]+)=URL\.createObjectURL\([\w$]+\)/.exec(between);
    const started = /^new\s+Worker\s*\(\s*([\w$]+)\s*,/.exec(source.slice(match.index, match.index + 60));
    const isHelper =
      blobAt !== -1 &&
      between.includes('{type:`text/javascript`}') &&
      !/function|=>/.test(between) &&
      object !== null &&
      started !== null &&
      started[1] === object[1];
    if (isHelper) {
      helperStarts += 1;
      helperFiles.push(name);
    }
    else problems.push(`${name} starts a worker outside the blob: start helper (src/workers/start-worker.ts), so it would run with no policy.`);
  }
}
// The page starts the tool worker and the tool worker starts PDF.js's: the helper starts a worker in the page's
// workspace chunk and in the tool worker file, once each.
const helperIn = (pattern) => helperFiles.filter((name) => pattern.test(name)).length;
if (helperIn(/^ToolWorkspace\.[A-Za-z0-9_-]{8}\.js$/) !== 1) problems.push(`Expected one blob: worker start in the page's ToolWorkspace chunk, found ${helperIn(/^ToolWorkspace\./)}.`);
if (helperIn(/^tool\.worker-[A-Za-z0-9_-]{8}\.js$/) !== 1) problems.push(`Expected one blob: worker start in the tool worker file, found ${helperIn(/^tool\.worker-/)}.`);

// The thumbnail code a pick starts after its reading libraries (worker-core's draw set) may statically import only
// files the worker and the tool's engine already load. Otherwise starting it would bring a further request that
// waits on the worker's own event loop, which a long qpdf call holds, so its timing could follow the file.
const staticImports = (name) =>
  [...readFileSync(join(assets, name), 'utf8').matchAll(/(?:from|import)\s*["'`]\.\/([^"'`]+)["'`]/g)].map((match) => match[1]);
function staticClosure(name) {
  const seen = new Set([name]);
  const queue = [name];
  while (queue.length > 0) {
    for (const next of staticImports(queue.shift())) {
      if (seen.has(next) || !files.includes(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}
const oneFile = (pattern) => files.filter((name) => pattern.test(name));
const drawChunks = {
  pdf: [...pdfjsDisplay, ...pdfjsData, ...oneFile(/^thumbnail-[A-Za-z0-9_-]{8}\.js$/)],
  picture: oneFile(/^picture-thumbnail-[A-Za-z0-9_-]{8}\.js$/),
};
if (drawChunks.pdf.length !== 3) problems.push(`Expected PDF.js, its data and the thumbnail step as three files, found ${drawChunks.pdf.length}.`);
if (drawChunks.picture.length !== 1) problems.push(`Expected the picture thumbnail step as one file, found ${drawChunks.picture.length}.`);
const workerLoads = staticClosure(workers[0]);
for (const id of engineIds) {
  const chunk = files.find((name) => new RegExp(`^${id}-[A-Za-z0-9_-]{8}\\.js$`).test(name));
  if (!chunk) continue;
  // How the engine draws its thumbnails: `export const thumbnails = 'picture'` or `'none'` (Text and Markdown to PDF,
  // whose files have nothing to draw, add-text-tools), with or without a type. Any other
  // mention of `thumbnails` as an export is a form this check does not know, so it fails rather than guess.
  const source = readFileSync(join('src', 'engines', 'tools', `${id}.ts`), 'utf8');
  const declared = /export\s+const\s+thumbnails\s*(?::\s*[^=;]+)?=\s*(['"])(picture|none)\1\s*(?:as\s+const\s*)?;/.exec(source)?.[2];
  if (!declared && /export\s+(?:const|let|var|function|\{[^}]*\bthumbnails\b)[^;]*\bthumbnails\b/.test(source)) {
    problems.push(`The ${id} engine exports thumbnails in a form check-worker.mjs cannot read.`);
  }
  if (declared === 'none') continue;
  const kind = declared ?? 'pdf';
  const already = new Set([...workerLoads, ...staticClosure(chunk)]);
  for (const draw of drawChunks[kind]) {
    for (const brought of staticClosure(draw)) {
      if (brought !== draw && !already.has(brought)) problems.push(`${draw}, started for ${id}'s thumbnails, imports ${brought}, which neither the worker nor the ${id} engine loads.`);
    }
  }
}

// Every PDF tool's reading (inspect.ts) brings the page-tree check and the dictionary reader, never qpdf's update-writing
// steps (fix-page-tree-counts, design decision 7): its built file holds the page-tree check's own sentence and neither
// of the options only those steps write.
{
  const inspectFiles = files.filter((name) => /^inspect-[A-Za-z0-9_-]{8}\.js$/.test(name));
  const treeSentence = 'The page tree was given something other than a listing.';
  if (!readFileSync(join('src', 'engines', 'page-tree.ts'), 'utf8').includes(treeSentence)) problems.push(`src/engines/page-tree.ts no longer holds "${treeSentence}", so this check would find nothing.`);
  if (inspectFiles.length !== 1) problems.push(`Expected the shared reading (inspect.ts) as one file of its own, inspect-[hash].js, found ${inspectFiles.length}.`);
  // The filter check (fix-filter-chains, task 5.1) is built into the shared reading's file alone.
  const filterSentence = 'The filter check was given something other than a listing.';
  if (!readFileSync(join('src', 'engines', 'stream-filters.ts'), 'utf8').includes(filterSentence)) problems.push(`src/engines/stream-filters.ts no longer holds "${filterSentence}", so this check would find nothing.`);
  for (const name of files.filter((file) => file.endsWith('.js') && !inspectFiles.includes(file))) {
    if (readFileSync(join(assets, name), 'utf8').includes(filterSentence)) problems.push(`${name} holds the filter check ("${filterSentence}"); it belongs in the shared reading's file alone.`);
  }
  for (const name of inspectFiles) {
    const text = readFileSync(join(assets, name), 'utf8');
    if (!text.includes(treeSentence)) problems.push(`${name} does not hold the page-tree check ("${treeSentence}").`);
    if (!text.includes(filterSentence)) problems.push(`${name} does not hold the filter check ("${filterSentence}").`);
    // The fresh-instance raw reader (`readRawStreams`, `/raw.json`) stays out too; the same-instance one the re-pack count
    // reads with (`readRawHere`, bound-stream-unpacking) is part of the reading.
    for (const option of ['--update-from-json=', '/raw.json']) if (text.includes(option)) problems.push(`${name}, the shared reading, holds qpdf's update-writing steps ("${option}").`);
    // Nothing from the tool worker's own file (stage 2, architect: a run-time key in types.ts made it import the
    // worker's file for one string).
    if (/["'`]\.\/tool\.worker-[A-Za-z0-9_-]+\.js["'`]/.test(text)) problems.push(`${name}, the shared reading, imports from the tool worker's file.`);
  }
}

// The early listing estimate (fix-listing-estimate, design decision 7) is built into the shared reading's file alone: its
// own sentence is in inspect-[hash].js and in no other built file; it imports nothing at run time; the shared reading
// brings no zlib steps, decoder, fflate or shrink code with it (the estimate unpacks with the browser's own
// decompressor, which the tool worker gives as `inflateStream`); and no engine names the browser's decompressor or
// compressor itself (lint refuses them, and Response and Request, too).
{
  const estimatePath = join('src', 'engines', 'listing-estimate.ts');
  const estimateSource = readFileSync(estimatePath, 'utf8');
  const estimateSentence = 'The listing estimate was given a limit it cannot use.';
  if (!estimateSource.includes(estimateSentence)) problems.push(`${estimatePath} no longer holds "${estimateSentence}", so this check would find nothing.`);
  const runtime = [...estimateSource.matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  // Since bound-object-streams (task 0.1) the estimate imports the chain reader (xref.ts), which imports nothing.
  for (const specifier of runtime) if (specifier !== './xref') problems.push(`${estimatePath} imports ${specifier} at run time; the early listing estimate imports only the chain reader (./xref), so it stays in the shared reading's file.`);
  const xrefPath = join('src', 'engines', 'xref.ts');
  const xrefRuntime = [...readFileSync(xrefPath, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  for (const specifier of xrefRuntime) problems.push(`${xrefPath} imports ${specifier} at run time; the chain reader imports nothing.`);
  const holding = files.filter((name) => /\.m?js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(estimateSentence));
  if (holding.length !== 1 || !/^inspect-[A-Za-z0-9_-]{8}\.js$/.test(holding[0])) problems.push(`Expected the early listing estimate's sentence in the shared reading's file (inspect-[hash].js) only, found it in ${holding.length === 0 ? 'none' : holding.join(', ')}.`);
  for (const name of files.filter((each) => /^inspect-[A-Za-z0-9_-]{8}\.js$/.test(each))) {
    const text = readFileSync(join(assets, name), 'utf8');
    for (const imported of staticImports(name)) {
      if (/^(zlib|decode|fflate|shrink)-[A-Za-z0-9_-]{8}\.js$/.test(imported)) problems.push(`${name}, the shared reading, imports ${imported}; the early listing estimate unpacks with the browser's own decompressor only.`);
    }
    for (const marker of ['--recompress-flate', '--remove-unreferenced-resources=yes', fflateMarker, pdflibSentence, quotedDecodeMarker]) {
      if (typeof marker === 'string' ? text.includes(marker) : marker.test(text)) problems.push(`${name}, the shared reading, holds code from shrink.ts, fflate or the decoder ("${marker}").`);
    }
  }
  // The opening count's small inflater (bound-object-streams, Build decisions 48 and 51): its own source file, imported
  // only by opening.ts, importing nothing, and inlined into the shared reading's file, never a file of its own.
  const smallPath = join(enginesDir, 'small-inflate.ts');
  const smallImporters = importersOf(join(enginesDir, 'small-inflate')).map((name) => relative(enginesDir, name));
  if (smallImporters.length !== 1 || smallImporters[0] !== 'opening.ts') problems.push(`src/engines/small-inflate.ts is imported by ${smallImporters.join(', ') || 'nothing'}; only opening.ts may import it.`);
  if (importsOf(smallPath).length > 0) problems.push('src/engines/small-inflate.ts imports something; it imports nothing.');
  if (files.some((name) => /^small-inflate-[A-Za-z0-9_-]{8}\.js$/.test(name))) problems.push('The small inflater was built as a file of its own; it stays inside the shared reading (inspect-[hash].js).');
  const smallMarker = '[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]';
  if (!readFileSync(smallPath, 'utf8').includes(smallMarker.slice(1, -1).split(',').join(', '))) problems.push('src/engines/small-inflate.ts no longer holds its code-length order table, so this check would find nothing.');
  const smallHolders = files.filter((name) => /^inspect-[A-Za-z0-9_-]{8}\.js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(smallMarker));
  if (smallHolders.length !== 1) problems.push(`Expected the small inflater inside the shared reading's file (inspect-[hash].js), found it in ${smallHolders.length} such files.`);
  if (!/inflateStream\s*:/.test(worker) || !worker.includes('DecompressionStream')) problems.push(`${workers[0]} does not give engines the browser's decompressor as inflateStream.`);
  for (const name of engineSources) {
    const source = readFileSync(name, 'utf8').replace(/\/\/.*$|\/\*[^]*?\*\//gm, '');
    // Response and Request are kept out of engines by lint's globals rule, which knows a property from a global.
    for (const global of ['DecompressionStream', 'CompressionStream']) {
      if (new RegExp(`\\b${global}\\b`).test(source)) problems.push(`${name} names ${global}; engines get the browser's decompressor through tools.inflateStream.`);
    }
  }
}

// The re-pack count (repack.ts, bound-stream-unpacking, task 2.6) imports at run time only the dictionary reader, the
// filter check and the early listing estimate, so it brings no update-writing step, decoder, zlib step, picture code or
// library; and it is built into the shared reading's file alone, found by its table of step ratios as minified.
{
  const path = join(enginesDir, 'repack.ts');
  const allowed = new Set(['qpdf-dicts', 'stream-filters', 'listing-estimate'].map((each) => join(enginesDir, each)));
  const runtime = [...readFileSync(path, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  if (runtime.length === 0) problems.push('No run-time import was found in src/engines/repack.ts, so the rule on its imports found nothing to check.');
  for (const specifier of runtime) {
    if (!specifier.startsWith('.') || !allowed.has(targetOf(path, specifier))) problems.push(`src/engines/repack.ts imports ${specifier} at run time; the re-pack count may bring only ./qpdf-dicts, ./stream-filters and ./listing-estimate.`);
  }
  const marker = /flate:1032,lzw:4096/;
  if (!/flate: 1032, lzw: 4096/.test(readFileSync(path, 'utf8'))) problems.push('src/engines/repack.ts no longer holds its step ratios as "flate: 1032, lzw: 4096", so the rule on where it lands found nothing to check.');
  const holders = files.filter((name) => /\.m?js$/.test(name) && marker.test(readFileSync(join(assets, name), 'utf8')));
  if (holders.length !== 1 || !/^inspect-[A-Za-z0-9_-]{8}\.js$/.test(holders[0])) problems.push(`Expected the re-pack count's step ratios in the shared reading's file (inspect-[hash].js) only, found them in ${holders.length === 0 ? 'none' : holders.join(', ')}.`);
}

// The opening count (opening.ts, bound-object-streams, task 4.2) and its narrow key reader (encrypt-json.ts) are built
// into the shared reading's file alone, found by the count's one sentence; no built file is named after the count, the
// chain reader or the key reader; the count imports at run time only the chain reader, the early estimate (for its
// decompressor step) and the filter check; and Web Crypto appears only in the tool worker's own file, where
// `decryptAesCbc` is filled.
{
  const path = join(enginesDir, 'opening.ts');
  const sentence = 'The opening count was given a key it cannot use.';
  if (!readFileSync(path, 'utf8').includes(sentence)) problems.push(`${path} no longer holds "${sentence}", so this check would find nothing.`);
  const holders = files.filter((name) => /\.m?js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(sentence));
  if (holders.length !== 1 || !/^inspect-[A-Za-z0-9_-]{8}\.js$/.test(holders[0])) problems.push(`Expected the opening count's sentence in the shared reading's file (inspect-[hash].js) only, found it in ${holders.length === 0 ? 'none' : holders.join(', ')}.`);
  for (const name of files) if (/^(opening|xref|encrypt-json)-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`${name} is a built file of its own; the opening count, the chain reader and the key reader belong in the shared reading's file.`);
  const allowed = new Set(['xref', 'listing-estimate', 'stream-filters', 'small-inflate'].map((each) => join(enginesDir, each)));
  const runtime = [...readFileSync(path, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  if (runtime.length === 0) problems.push('No run-time import was found in src/engines/opening.ts, so the rule on its imports found nothing to check.');
  for (const specifier of runtime) {
    if (!specifier.startsWith('.') || !allowed.has(targetOf(path, specifier))) problems.push(`src/engines/opening.ts imports ${specifier} at run time; the opening count may bring only ./xref, ./listing-estimate, ./stream-filters and ./small-inflate.`);
  }
  const subtle = files.filter((name) => /\.m?js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes('crypto.subtle'));
  const toolWorker = subtle.filter((name) => /^tool\.worker-[A-Za-z0-9_-]{8}\.js$/.test(name));
  if (toolWorker.length !== 1 || subtle.length !== 1) problems.push(`Expected Web Crypto (crypto.subtle) in the tool worker's own file only, found it in ${subtle.length === 0 ? 'none' : subtle.join(', ')}.`);
}

// PDF to text (add-pdf-to-text) reads text with PDF.js in its job, and since fix-page-tree-counts its job loads qpdf
// through `tools` to walk the page tree first. Its steps are shared with PDF to Markdown and Compare two PDFs in
// page-text.ts (add-text-tools), one built file that holds their own sentence; neither the engine nor anything it
// imports statically holds the qpdf library (only the qpdf wrapper, through inspect), pdf-lib or fflate. Its file is
// found by name; the qpdf library by the script loader it carries.
const textEngine = files.find((name) => /^pdf-to-text-[A-Za-z0-9_-]{8}\.js$/.test(name));
const textSentence = 'The text did not take the bytes it was counted at.';
if (!textEngine) problems.push('PDF to text has no engine file of its own.');
else {
  if (!readFileSync(join('src', 'engines', 'page-text.ts'), 'utf8').includes(textSentence)) problems.push(`src/engines/page-text.ts no longer holds "${textSentence}", so this check would find nothing.`);
  const holders = files.filter((name) => /\.m?js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(textSentence));
  if (holders.length !== 1 || !staticClosure(textEngine).has(holders[0])) problems.push(`Expected the shared text steps ("${textSentence}") in one file that ${textEngine} imports, found them in ${holders.length === 0 ? 'none' : holders.join(', ')}.`);
  const qpdfLibrary = files.filter((name) => /^qpdf-[A-Za-z0-9_-]{8}\.js$/.test(name) && readFileSync(join(assets, name), 'utf8').includes('document.currentScript'));
  if (qpdfLibrary.length !== 1) problems.push(`Expected the qpdf library as one file, found ${qpdfLibrary.length}.`);
  const brought = [...staticClosure(textEngine)].filter((name) => name !== workers[0] && !workerLoads.has(name));
  for (const name of brought) {
    const text = readFileSync(join(assets, name), 'utf8');
    if (qpdfLibrary.includes(name)) problems.push(`${textEngine} imports the qpdf library (${name}); its job may reach qpdf only through tools.`);
    if (fflate.includes(name) || text.includes(fflateMarker)) problems.push(`${textEngine} brings fflate's code (${name}).`);
    if (pdflib.includes(name) || text.includes(pdflibSentence)) problems.push(`${textEngine} brings pdf-lib's code (${name}).`);
  }
}

// Extract images (add-extract-images): its engine file holds its own sentence; neither it nor what it imports statically
// holds PDF.js, pdf-lib, the picture steps that make pictures smaller (shrink.ts), the drawing step (stamp.ts) or the
// picture page steps (picture-pages.ts). The PNG writer (png.ts) is imported by this engine alone, so it stays inside
// the engine's file. No file of its own is made for the output limits or the PNG writer.
const extractEngine = files.find((name) => /^extract-images-[A-Za-z0-9_-]{8}\.js$/.test(name));
const extractSentence = 'Extract images was given no file.';
const pngSentence = 'A PNG was asked for with a size or depth it cannot hold.';
if (!extractEngine) problems.push('Extract images has no engine file of its own.');
else {
  for (const [path, sentence] of [[join('src', 'engines', 'tools', 'extract-images.ts'), extractSentence], [join('src', 'engines', 'png.ts'), pngSentence]]) {
    if (!readFileSync(path, 'utf8').includes(sentence)) problems.push(`${path} no longer holds "${sentence}", so this check would find nothing.`);
  }
  const own = readFileSync(join(assets, extractEngine), 'utf8');
  if (!own.includes(extractSentence)) problems.push(`${extractEngine} does not hold Extract images' own sentence ("${extractSentence}").`);
  if (!own.includes(pngSentence)) problems.push(`${extractEngine} does not hold the PNG writer (png.ts, "${pngSentence}").`);
  const brought = [...staticClosure(extractEngine)].filter((name) => name !== workers[0] && !workerLoads.has(name));
  for (const name of brought) {
    const text = readFileSync(join(assets, name), 'utf8');
    if (pdfjsDisplay.includes(name) || pdfjsWorker.includes(name) || text.includes('pdfjsVersion')) problems.push(`${extractEngine} brings PDF.js (${name}).`);
    if (pdflib.includes(name) || text.includes(pdflibSentence)) problems.push(`${extractEngine} brings pdf-lib's code (${name}).`);
    if (text.includes('--recompress-flate')) problems.push(`${extractEngine} brings the picture steps that make pictures smaller (shrink.ts, ${name}).`);
    if (/^stamp-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`${extractEngine} brings the drawing step (stamp.ts, ${name}).`);
    if (text.includes(picturePagesMarker)) problems.push(`${extractEngine} brings the picture page steps (picture-pages.ts, ${name}).`);
  }
  for (const name of files) {
    if (name !== extractEngine && readFileSync(join(assets, name), 'utf8').includes(pngSentence)) problems.push(`${name} holds the PNG writer (png.ts); only Extract images' engine file may.`);
  }
}
const pngUsers = importersOf(join(enginesDir, 'png'));
if (pngUsers.length === 0) problems.push('No engine imports the PNG writer (png.ts), so the rule on who may import it found nothing to check.');
for (const name of pngUsers) if (toolOf(name) !== 'extract-images') problems.push(`${name} imports the PNG writer (png.ts); only extract-images may.`);
for (const name of files.filter((each) => /^(png|zip-limits|text-limits|output-limits)-[A-Za-z0-9_-]{8}\.js$/.test(each))) problems.push(`${name} is a file of its own; the PNG writer stays in Extract images' engine and the output limits in the worker's file.`);

// Fill a form's own drawing of centred, right-aligned, comb and several-line boxes (add-form-box-drawing, decision 9):
// only Fill a form imports the layout (text-box.ts), only the layout imports the width table (standard-widths.ts), and
// neither brings qpdf, the content reader or page code with it, so both stay inside Fill a form's engine file. No file
// under src/ imports pdf-lib's standard-fonts export, which would ship every metric file (stage 1 round 2, architect).
const textBoxUsers = importersOf(join(enginesDir, 'text-box'));
if (textBoxUsers.length === 0) problems.push('No engine imports the box layout (text-box.ts), so the rule on who may import it found nothing to check.');
for (const name of textBoxUsers) if (toolOf(name) !== 'fill-pdf-form') problems.push(`${name} imports the box layout (text-box.ts); only fill-pdf-form may.`);
const widthsUsers = importersOf(join(enginesDir, 'standard-widths'));
if (widthsUsers.length === 0) problems.push('Nothing imports the width table (standard-widths.ts), so the rule on who may import it found nothing to check.');
for (const name of widthsUsers) if (name !== join(enginesDir, 'text-box.ts')) problems.push(`${name} imports the width table (standard-widths.ts); only src/engines/text-box.ts may.`);
for (const [file, allowed] of [
  ['text-box.ts', new Set([join(enginesDir, 'standard-widths')])],
  ['standard-widths.ts', new Set()],
]) {
  const path = join(enginesDir, file);
  // Type-only imports are erased from the build; every other import must be one the rule allows.
  const runtime = [...readFileSync(path, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  for (const specifier of runtime) {
    if (!specifier.startsWith('.') || !allowed.has(targetOf(path, specifier))) problems.push(`src/engines/${file} imports ${specifier}; it may bring no qpdf, content reader, page code or library with it.`);
  }
}
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : /\.(ts|tsx|mjs|js|astro)$/.test(entry.name) ? [join(dir, entry.name)] : []));
for (const name of walk('src')) {
  if (/['"`]@cantoo\/pdf-lib\/standard-fonts['"`]/.test(readFileSync(name, 'utf8'))) problems.push(`${name} imports @cantoo/pdf-lib/standard-fonts; only scripts/standard-widths.mjs and tests may.`);
}
const fillEngine = files.find((name) => /^fill-pdf-form-[A-Za-z0-9_-]{8}\.js$/.test(name));
const textBoxSentence = 'An answer held a character this box cannot draw.';
// The start of Times-Roman's row, as the minified build writes it.
const widthsMarker = '[250,333,408,500,500,833,778,180,333,333,500,564,250,333,250,278,';
if (!readFileSync(join(enginesDir, 'text-box.ts'), 'utf8').includes(textBoxSentence)) problems.push(`src/engines/text-box.ts no longer holds "${textBoxSentence}", so this check would find nothing.`);
if (!readFileSync(join(enginesDir, 'standard-widths.ts'), 'utf8').replace(/, /g, ',').includes(widthsMarker)) problems.push(`src/engines/standard-widths.ts no longer holds Times-Roman's row as "${widthsMarker}", so this check would find nothing.`);
if (!fillEngine) problems.push('Fill a form has no engine file of its own.');
else {
  const own = readFileSync(join(assets, fillEngine), 'utf8');
  if (!own.includes(textBoxSentence)) problems.push(`${fillEngine} does not hold the box layout (text-box.ts).`);
  if (!own.includes(widthsMarker)) problems.push(`${fillEngine} does not hold the width table (standard-widths.ts).`);
  // Adobe's terms: the notices kept, and the paragraph unmodified, in the shipped file too (the header is a legal comment).
  for (const kept of ['Adobe Systems Incorporated.  All Rights Reserved.Helvetica', 'Adobe Systems Incorporated.  All Rights Reserved.Times', 'and that this paragraph is not modified', "MODIFIED FROM ADOBE'S CORE 14 AFM FILES"]) {
    if (!own.includes(kept)) problems.push(`${fillEngine} does not keep "${kept}" from the width table's header.`);
  }
  for (const name of files) {
    if (name === fillEngine || !name.endsWith('.js')) continue;
    const text = readFileSync(join(assets, name), 'utf8');
    if (text.includes(textBoxSentence) || text.includes(widthsMarker)) problems.push(`${name} holds the box layout or the width table; only Fill a form's engine file may.`);
  }
}
for (const name of files.filter((each) => /^(text-box|standard-widths)-[A-Za-z0-9_-]{8}\.js$/.test(each))) problems.push(`${name} is a file of its own; the box layout and the width table stay in Fill a form's engine file.`);

// PDF.js's worker is shipped with PDFkaro's bounds added at build time (add-thumbnail-cap, scripts/pdfjs-guard.mjs and
// scripts/pdfjs-guard-plugin.mjs): exactly one worker file, the same bytes the plugin makes, holding the guard's fixed
// text, PDF.js's licence notice and version lines and the changed-file notice; started by the tool worker; no other file
// holding PDF.js's code apart from its display file; no measuring hook; and no more requests than PDF.js's own worker.
const { shippedWorker } = await import('./pdfjs-guard-plugin.mjs');
const { changedFileNotice, pdfjsVersion } = await import('./pdfjs-guard.mjs');
const walkDist = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walkDist(join(dir, entry.name)) : [join(dir, entry.name)]));
const distFiles = walkDist(builtDir);
let guardedNote = '';
if (pdfjsWorker.length === 1) {
  const name = pdfjsWorker[0];
  const shipped = readFileSync(join(assets, name), 'utf8');
  if (shipped !== (await shippedWorker())) problems.push(`${name} is not the guarded PDF.js worker the plugin makes.`);
  for (const text of ['PDFkaro: past a bound', 'pdfkaroLimit', 'PdfkaroLimit', changedFileNotice, '@licstart', `pdfjsVersion = ${pdfjsVersion}`, ' * pdfjsBuild = ']) {
    if (!shipped.includes(text)) problems.push(`${name} does not hold "${text.split('\n')[0]}", so it may not be guarded.`);
  }
  if (!shipped.startsWith('/**\n * @licstart')) problems.push(`${name} does not start with PDF.js's licence notice.`);
  for (const hook of ['__pkStats', 'process.env']) if (shipped.includes(hook)) problems.push(`${name} holds "${hook}", a measuring hook.`);
  if (!worker.includes(`"/${assets.split(sep).slice(1).join('/')}/${name}"`) && !new RegExp(`["'\`][^"'\`]*/_astro/${name.replaceAll('.', '\\.')}["'\`]`).test(worker)) {
    problems.push(`The tool worker does not name ${name} as a base-prefixed address, so it may not start it.`);
  }
  const original = readFileSync(join('node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'), 'utf8');
  const count = (text, part) => text.split(part).length - 1;
  // Calls, not names: a minifier writes property names such as fetchUncompressed differently, never calls.
  for (const part of ['fetch(', 'XMLHttpRequest', 'import(', 'new URL', 'import.meta.url']) {
    if (count(shipped, part) !== count(original, part)) problems.push(`${name} holds "${part}" ${count(shipped, part)} times, PDF.js's own minified worker ${count(original, part)}.`);
  }
  guardedNote = `; PDF.js's worker guarded (${name})`;
}
for (const path of distFiles) {
  if (!/\.(m?js|map)$/.test(path)) continue;
  const base = path.split(sep).at(-1);
  if (/^pdf\.worker/.test(base) && !pdfjsWorker.includes(base)) problems.push(`${path} is another file for PDF.js's worker.`);
  if (pdfjsWorker.includes(base) || pdfjsDisplay.includes(base) || base.endsWith('.map')) continue;
  if (readFileSync(path, 'utf8').includes('pdfjsVersion')) problems.push(`${path} holds PDF.js's code, apart from its worker and display files.`);
}

// Edit PDF's engine (add-edit-pdf, task 3.1): its own file, drawing through the drawing step's file and holding the
// placement checks' file (places.ts, a file of its own since Redact PDF imports it too, add-picture-tools), importing no other tool's engine
// and nothing of pdf-lib's (which comes through `tools`).
const placesFiles = files.filter((name) => /^places-[A-Za-z0-9_-]{8}\.js$/.test(name));
if (placesFiles.length !== 1 || !readFileSync(join(assets, placesFiles[0]), 'utf8').includes('The placement was refused.')) problems.push(`Expected the placement checks (places.ts) as one file of their own, found ${placesFiles.length}.`);
// Only the engines of tools with a placement bring them, so no other tool's pick fetches the file.
const placesUsers = importersOf(join(enginesDir, 'places')).map(toolOf).filter(Boolean).sort();
if (placesUsers.join() !== 'edit-pdf,redact-pdf') problems.push(`The placement checks (places.ts) are imported by ${placesUsers.join(', ') || 'no engine'}; only edit-pdf and redact-pdf may.`);
const editFiles = files.filter((name) => /^edit-pdf-[A-Za-z0-9_-]{8}\.js$/.test(name));
if (editFiles.length !== 1) problems.push(`Expected Edit PDF's engine as one file of its own in ${assets}, found ${editFiles.length}.`);
for (const name of editFiles) {
  const text = readFileSync(join(assets, name), 'utf8');
  const imported = [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([^"'`]+)["'`]/g)].map((match) => match[1]);
  const stampFile = (holdersOf['the drawing step (stamp.ts)'] ?? [])[0];
  if (!stampFile || !imported.includes(stampFile)) problems.push(`${name} does not import the drawing step's file (${stampFile ?? 'none found'}).`);
  if (text.includes('The placement was refused.')) problems.push(`${name} holds the placement checks (places.ts), which belong in their own file.`);
  if (!imported.some((target) => target === placesFiles[0])) problems.push(`${name} does not import the placement checks' file (${placesFiles[0] ?? 'none found'}).`);
  for (const id of engineIds.filter((each) => each !== 'edit-pdf')) if (imported.some((target) => target.startsWith(`${id}-`))) problems.push(`${name} imports the ${id} engine.`);
  if (text.includes(pdflibSentence)) problems.push(`${name} holds pdf-lib's code.`);
}
// The worker knows a refused placement by its error's name only; the checks themselves load late, with the engine.
if (worker.includes('The placement was refused.')) problems.push('The worker file holds the placement checks (places.ts).');

// The page placer (add-page-placement): its own chunk, imported late by the workspace, never by the worker, and holding
// no engine code: it imports only the page's own shared chunks (React and the JSX runtime), nothing under src/engines/,
// and nothing named after an engine or a worker library.
const placerFiles = files.filter((name) => /^PagePlacer\.[A-Za-z0-9_-]{8}\.js$/.test(name));
if (placerFiles.length !== 1) problems.push(`Expected the page placer as one file of its own in ${assets}, found ${placerFiles.length}.`);
for (const name of placerFiles) {
  const placer = readFileSync(join(assets, name), 'utf8');
  if (worker.includes(name)) problems.push(`The tool worker names ${name}, the page placer.`);
  const imported = [...placer.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([^"'`]+)["'`]/g)].map((match) => match[1]);
  for (const target of imported) {
    if (!/^(react|jsx-runtime|rolldown-runtime)\.[A-Za-z0-9_-]{8}\.js$/.test(target)) problems.push(`The page placer (${name}) imports ${target}, which is not one of the page's own shared chunks.`);
  }
  for (const id of engineIds) if (imported.some((target) => target.startsWith(`${id}-`))) problems.push(`The page placer imports the ${id} engine.`);
  for (const sentence of ['qpdf could not', 'The pages could not be read.', 'pdfjsVersion']) if (placer.includes(sentence)) problems.push(`The page placer (${name}) holds engine code ("${sentence}").`);
}
// The page viewer (View PDF, add-picture-tools): its own chunk by the same rule, never in the workspace's.
const viewerFiles = files.filter((name) => /^PageViewer\.[A-Za-z0-9_-]{8}\.js$/.test(name));
if (viewerFiles.length !== 1) problems.push(`Expected the page viewer as one file of its own in ${assets}, found ${viewerFiles.length}.`);
for (const name of viewerFiles) {
  for (const match of readFileSync(join(assets, name), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([^"'`]+)["'`]/g)) {
    if (!/^(react|jsx-runtime|rolldown-runtime)\.[A-Za-z0-9_-]{8}\.js$/.test(match[1])) problems.push(`The page viewer (${name}) imports ${match[1]}, which is not one of the page's own shared chunks.`);
  }
}
// The placement steps (places.ts) stay out of the page reading (pages.ts), so the page tools that read pages never fetch
// option-values-*.js through pages-*.js (add-page-placement).
for (const specifier of importsOf(resolve('src', 'engines', 'pages.ts'))) {
  if (/option-values|places/.test(specifier)) problems.push(`src/engines/pages.ts imports ${specifier}; the placement steps belong in places.ts.`);
}
// The placement and contents checks live in places.ts, which only engines with a placement import, never in
// option-values-*.js, which every tool fetches after a pick (add-placement-contents, design decision 1): their fixed
// refusal, the five place keys the place check lists, and the contents check's own key test.
const placementChecks = [
  ['the placement refusal', (text) => text.includes('The placement was refused.')],
  ['the place check (its five keys)', (text) => /\[\s*[`"']page[`"']\s*,\s*[`"']left[`"']\s*,\s*[`"']top[`"']\s*,\s*[`"']width[`"']\s*,\s*[`"']height[`"']\s*\]/.test(text)],
  ['the contents check (its key test)', (text) => /hasOwn\(\s*[\w$]+\s*,\s*[`"']kind[`"']\s*\)/.test(text)],
];
const optionValueFiles = files.filter((name) => /^option-values-[A-Za-z0-9_-]{8}\.js$/.test(name));
for (const name of optionValueFiles) {
  const text = readFileSync(join(assets, name), 'utf8');
  for (const [what, found] of placementChecks) if (found(text)) problems.push(`${name}, which every tool fetches after a pick, holds ${what}; it belongs in src/engines/places.ts.`);
}
// The workspace keeps its own copy of the item names (heldItemName in options.ts) and never imports the placer's rules,
// whose own sentences would then sit in the workspace's chunk (add-placement-contents, design decision 5).
const workspaceFiles = files.filter((name) => /^ToolWorkspace\.[A-Za-z0-9_-]{8}\.js$/.test(name));
for (const name of workspaceFiles) {
  const text = readFileSync(join(assets, name), 'utf8');
  for (const sentence of ['From the left edge (mm)', 'Use a number, such as 25 or 25.5.', 'This page is too small to place ']) {
    if (text.includes(sentence)) problems.push(`${name}, the workspace's chunk, holds the placer's own sentence "${sentence}"; it must not import src/widget/placement.ts.`);
  }
}
// Its source imports nothing under src/engines/ either.
for (const path of sources(resolve('src', 'components', 'PagePlacer')).concat([resolve('src', 'widget', 'placement.ts')])) {
  for (const specifier of importsOf(path)) {
    const target = targetOf(path, specifier);
    if (target.includes(`${sep}src${sep}engines${sep}`)) problems.push(`${path} imports ${specifier}, under src/engines/.`);
  }
}

// Placed items' pictures (add-placement-pictures, task 2.5). The placement checks (places.ts) never import the picture
// reader or the item-picture checks, so Edit PDF's engine fetches no picture code until it draws pictures; the item-picture
// checks (item-pictures.ts) import only types from option-values.ts, so they never put that module in a chunk graph it
// was not in; Edit PDF's engine imports no picture-*.js; and the picture reader's file and the two published engines that
// read pictures hold none of the item-picture code (its over-budget answer).
for (const specifier of importsOf(join(enginesDir, 'places.ts'))) {
  if (!specifier.startsWith('.')) continue;
  const target = targetOf(join(enginesDir, 'places.ts'), specifier);
  if (target === join(enginesDir, 'picture') || target === join(enginesDir, 'item-pictures')) problems.push(`src/engines/places.ts imports ${specifier}; the placement checks must not bring the picture code.`);
}
{
  const itemPicturesSource = readFileSync(join(enginesDir, 'item-pictures.ts'), 'utf8');
  const valueImports = [...itemPicturesSource.matchAll(/^import\s+(?!type\b)[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  if (valueImports.length === 0) problems.push('No value import was found in src/engines/item-pictures.ts, so the rule on its option-values import found nothing to check.');
  for (const specifier of valueImports) if (/option-values/.test(specifier)) problems.push(`src/engines/item-pictures.ts imports a value from ${specifier}; it may import only types from option-values.ts.`);
}
for (const name of editFiles) {
  const imported = [...readFileSync(join(assets, name), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([^"'`]+)["'`]/g)].map((match) => match[1]);
  if (imported.some((target) => /^picture-[A-Za-z0-9_-]{8}\.js$/.test(target))) problems.push(`${name}, Edit PDF's engine, imports the picture reader's file.`);
}
for (const name of files.filter((each) => /^(picture|images-to-pdf)-[A-Za-z0-9_-]{8}\.js$/.test(each))) {
  if (readFileSync(join(assets, name), 'utf8').includes('over-budget')) problems.push(`${name} holds the item-picture checks (item-pictures.ts) or the picture work count (picture-work.ts).`);
}

// Sign PDF's picture work count (fix-sign-picture-budget, design decision 6). The count (picture-work.ts) is inside Sign
// PDF's engine file, which answers over-budget, and in no other published built file: its packed-data bound as minified
// stands in for its code. Only Sign PDF's engine and the item-picture checks import it; picture.ts never does, so the six
// tools that fetch picture-*.js fetch none of it; and it makes no value import from the zlib steps, fflate or
// option-values.ts, so it never brings them into an importer's chunk graph.
{
  const marker = '/8192)+4096';
  const signFiles = files.filter((name) => /^sign-pdf-[A-Za-z0-9_-]{8}\.js$/.test(name));
  for (const name of signFiles) {
    const text = readFileSync(join(assets, name), 'utf8');
    if (!text.includes('over-budget')) problems.push(`${name}, Sign PDF's engine, does not answer over-budget: the picture work count is not in it.`);
    if (!text.includes(marker)) problems.push(`${name}, Sign PDF's engine, does not hold the picture work count (picture-work.ts, "${marker}").`);
  }
  for (const name of files.filter((each) => /\.(js|mjs)$/.test(each) && !signFiles.includes(each))) {
    if (readFileSync(join(assets, name), 'utf8').includes(marker)) problems.push(`${name} holds the picture work count (picture-work.ts, "${marker}"); only Sign PDF's engine may.`);
  }
  const workPath = join(enginesDir, 'picture-work.ts');
  const workUsers = importersOf(join(enginesDir, 'picture-work'));
  if (workUsers.length === 0) problems.push('No engine imports the picture work count (picture-work.ts), so the rule on who may import it found nothing to check.');
  for (const name of workUsers) {
    if (toolOf(name) !== 'sign-pdf' && name !== join(enginesDir, 'item-pictures.ts')) problems.push(`${name} imports the picture work count (picture-work.ts); only Sign PDF's engine and item-pictures.ts may.`);
  }
  const runtime = [...readFileSync(workPath, 'utf8').matchAll(/^(?:import|export)\s+(?:(?!type\b)[^;'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  if (runtime.length === 0) problems.push('No run-time import was found in src/engines/picture-work.ts, so the rule on its imports found nothing to check.');
  for (const specifier of runtime) {
    if (/(^|\/)(zlib|option-values)$|^fflate$/.test(specifier.replace(/\.(ts|js)$/, ''))) problems.push(`src/engines/picture-work.ts imports a value from ${specifier}; it may import only types from the zlib steps, fflate and option-values.ts.`);
  }
}

// Whether qpdf may drop unused resources when it selects pages (page-resources.ts, bound-final-check, task 5.1): imported
// only by the Split PDF, Extract pages and Delete pages engines, so its budget as minified stands in for its code and is
// in their shared file only, never in the shared reading (inspect-[hash].js) or the plain copy's file (plain-[hash].js).
{
  const marker = '25165824';
  const pruneUsers = importersOf(join(enginesDir, 'page-resources'));
  if (pruneUsers.length === 0) problems.push('No engine imports page-resources.ts, so the rule on who may import it found nothing to check.');
  for (const name of pruneUsers) {
    if (!['split-pdf', 'extract-pdf-pages', 'delete-pdf-pages'].includes(toolOf(name))) problems.push(`${name} imports page-resources.ts; only the Split PDF, Extract pages and Delete pages engines may.`);
  }
  const holders = files.filter((name) => /\.(js|mjs)$/.test(name) && readFileSync(join(assets, name), 'utf8').includes(marker));
  if (holders.length === 0) problems.push(`No built file holds page-resources.ts's budget ("${marker}"), so the rule on where it lands found nothing to check.`);
  for (const name of holders) {
    if (/^(plain|inspect)-[A-Za-z0-9_-]{8}\.js$/.test(name)) problems.push(`${name} holds page-resources.ts's budget ("${marker}"); it must stay out of the shared reading and the plain copy's file.`);
  }
}

// How hard qpdf may pack (pack.ts, bound-qpdf-packing, task 4.1): imported by the qpdf wrapper, so it sits in the
// wrapper's own built file, never a file of its own (pack-[hash].js) and never anywhere else; the wrapper's file is the
// one holding its level-1 option, and the allowance's sum as minified stands in for pack.ts's code. It imports
// nothing at run time.
{
  const levelMarker = '--compression-level=1';
  // `32 * mib + 8 * size` as the minifier writes it: 33554432+8*e (either order).
  const allowanceMarker = /\b33554432\s*\+\s*8\s*\*\s*[A-Za-z_$]|\b8\s*\*\s*[A-Za-z_$][\w$]*\s*\+\s*33554432\b/;
  const packSource = readFileSync(join(enginesDir, 'pack.ts'), 'utf8');
  if (!/32 \* mib/.test(packSource)) problems.push('src/engines/pack.ts no longer holds "32 * mib", so the rule on where it lands would find nothing.');
  for (const line of packSource.split('\n').filter((text) => /^\s*(import|export)\b.*\bfrom\s/.test(text))) {
    if (!/^\s*(import|export)\s+type\b/.test(line)) problems.push(`src/engines/pack.ts imports at run time ("${line.trim()}"); it may import nothing.`);
  }
  if (files.some((name) => /^pack-[A-Za-z0-9_-]{8}\.js$/.test(name))) problems.push('pack.ts is a built file of its own (pack-[hash].js); it belongs in the qpdf wrapper\'s file.');
  const scripts = files.filter((name) => /\.(js|mjs)$/.test(name));
  const wrappers = scripts.filter((name) => readFileSync(join(assets, name), 'utf8').includes(levelMarker));
  if (wrappers.length !== 1) problems.push(`Expected the qpdf wrapper's level-1 option ("${levelMarker}") in one built file, found ${wrappers.length}.`);
  const holders = scripts.filter((name) => allowanceMarker.test(readFileSync(join(assets, name), 'utf8')));
  if (holders.length === 0) problems.push("No built file holds pack.ts's allowance (32 MiB), so the rule on where it lands found nothing to check.");
  for (const name of holders) {
    if (!wrappers.includes(name)) problems.push(`${name} holds pack.ts's allowance (32 MiB) but not the qpdf wrapper's level option; pack.ts belongs in the wrapper's file only.`);
  }
}

// The shared zlib steps and the qpdf wrapper stay apart (bound-fflate-packing, task 4.1): `zlib.ts` takes grants as a
// type only, so its built file (zlib-[hash].js) imports nothing, as before this change, and the qpdf wrapper's file does
// not import it.
{
  const zlibMarker = 'A zlib stream was not the length it was given.';
  const scripts = files.filter((name) => /\.(js|mjs)$/.test(name));
  const zlibFiles = scripts.filter((name) => /^zlib-[A-Za-z0-9_-]{8}\.js$/.test(name));
  if (zlibFiles.length !== 1) problems.push(`Expected the shared zlib steps as one file of their own (zlib-[hash].js), found ${zlibFiles.length}.`);
  const holders = scripts.filter((name) => readFileSync(join(assets, name), 'utf8').includes(zlibMarker));
  for (const name of holders) {
    if (!zlibFiles.includes(name)) problems.push(`${name} holds the zlib steps' sentence ("${zlibMarker}"); the zlib steps belong in zlib-[hash].js only.`);
  }
  const importsOf = (name) => [...readFileSync(join(assets, name), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([^"'`]+)["'`]/g)].map((match) => match[1]);
  const wrappers = scripts.filter((name) => readFileSync(join(assets, name), 'utf8').includes('--compression-level=1'));
  for (const name of zlibFiles) {
    for (const target of importsOf(name)) problems.push(`The zlib steps (${name}) import ${target}${wrappers.includes(target) ? ", the qpdf wrapper's file" : ''}; they may import nothing.`);
  }
  for (const name of wrappers) {
    for (const target of importsOf(name)) {
      if (zlibFiles.includes(target)) problems.push(`The qpdf wrapper's file (${name}) imports the zlib steps (${target}).`);
    }
  }
}

// The placed item's picture field (add-placement-pictures, task 2.5): its own chunk, imported late by the workspace, never
// by the worker, importing only React, the JSX runtime, the runtime chunk and the file picker's chunk; and its own words
// (the work-budget sentences) never in the workspace's chunk, which every tool fetches after a pick.
const slotFiles = files.filter((name) => /^ItemPictureSlot\.[A-Za-z0-9_-]{8}\.js$/.test(name));
if (slotFiles.length !== 1) problems.push(`Expected the item picture field as one file of its own in ${assets}, found ${slotFiles.length}.`);
for (const name of slotFiles) {
  const text = readFileSync(join(assets, name), 'utf8');
  if (worker.includes(name)) problems.push(`The tool worker names ${name}, the item picture field.`);
  for (const target of [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]\.\/([^"'`]+)["'`]/g)].map((match) => match[1])) {
    if (!/^(react|jsx-runtime|rolldown-runtime|FilePicker)\.[A-Za-z0-9_-]{8}\.js$/.test(target)) problems.push(`The item picture field (${name}) imports ${target}, which is not React, the JSX runtime, the runtime chunk or the file picker.`);
  }
  if (!text.includes('would take too much work to unpack')) problems.push(`The item picture field (${name}) does not hold its own words.`);
}
for (const name of workspaceFiles) {
  const text = readFileSync(join(assets, name), 'utf8');
  for (const sentence of ['would take too much work to unpack', 'pictures are very large', "Its box now has the picture's shape"]) {
    if (text.includes(sentence)) problems.push(`${name}, the workspace's chunk, holds the item picture field's own words ("${sentence}").`);
  }
}

if (problems.length > 0) fail(problems.join('\n'));
console.log(
  `${engineIds.length} engine(s), each its own file and loaded late by ${workers[0]}, none holding PDF.js${guardedNote}; the shared qpdf JSON steps, resampling, page drawing, page reading, the drawing step and the picture steps out of it; PDF.js, its helper data, fflate, pdf-lib and the picture code in files of their own${pdflibNote}; every worker (${helperStarts}) started from a blob: address; the thumbnail code imports nothing the worker and engine do not already load; no engine imports another, and no shared file imports an engine; picture.ts never imports shrink.ts or picture-work.ts; fields.ts never imports content.ts; decode.ts never imports content.ts and brings only the zlib steps, in decode-[hash].js of its own, which Flatten PDF reaches without the tokenizer; only the three picture tools import picture-pages.ts, its own file; resample.ts stays in shrink's file; no engine or thumbnail code calls import(), and the worker only its fixed ones; no worker file reads the registry; WebP and TIFF to PDF's readers inside its engine and the fax decoder in one shared file; PDF to text's engine with its own sentence and no qpdf library (reached through tools only), pdf-lib or fflate; the shared reading (inspect-[hash].js) holding the page-tree check, the filter check, the early listing estimate and the re-pack count (importing only the dictionary reader, the filter check and the estimate) (the last two's sentences in no other file, no run-time import, no zlib, decoder, fflate or shrink code), no update-writing step and nothing from the tool worker's file; the tool worker giving the browser's decompressor as inflateStream, and no engine naming it or its compressor; Extract images' engine with its own sentence and the PNG writer, and no PDF.js, pdf-lib, shrink, stamp or picture-pages code; the box layout and the width table only in Fill a form's engine file, and nothing under src/ importing pdf-lib's standard fonts; Edit PDF's engine its own file, importing the drawing step's file, the placement checks' own file (which only Edit PDF and Redact PDF bring) and no other engine; the page placer its own file, importing only React and the JSX runtime and nothing from the engines; no placement check in option-values-[hash].js and none of the placer's sentences in the workspace's chunk; places.ts brings no picture code, item-pictures.ts only option-values' types, Edit PDF's engine no picture file, and the picture tools' files none of the item-picture checks; page-resources.ts imported only by Split, Extract and Delete and out of the shared reading and plain copy's files; the picture work count only in Sign PDF's engine file, imported only by Sign PDF and item-pictures.ts, with no value import from the zlib steps, fflate or option-values.ts; the item picture field its own file, importing only React, the JSX runtime and the file picker, with its words out of the workspace's chunk; pack.ts inside the qpdf wrapper's file only, importing nothing at run time; the zlib steps in their own file, importing nothing and not imported by the qpdf wrapper's file.`,
);
