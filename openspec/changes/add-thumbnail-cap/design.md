# Design

## Context

See proposal.md for why. What shapes the approach:

- PDF.js runs in its own worker, started by the tool worker through `workerFromBlob` from `pdfjs-dist/build/pdf.worker.min.mjs?url` (`src/workers/tool.worker.ts`). A `?url` import is emitted as it is, with no transform, so a guard cannot be applied through it. Everything that unpacks or builds lives in that worker: the PDF parser and lexer (`Parser.getObj`, `Lexer.getString`, `getHexString`, `getName`), used for the file's objects, object streams, page dictionaries and every drawing; the decoders (`DecodeStream` and its subclasses, and the browser's `DecompressionStream` through `asyncGetBytesFromDecompressionStream`); pictures (`buildPaintImageXObject`); mesh shadings (`MeshStreamReader`, `_buildFigureFromPatch`); forms (`buildFormXObject`); sampled functions (`getSampleArray`); and field names (`_constructFieldName` for each widget, `#collectFieldObjects` for the document's field walk, which `_parsedAnnotations` awaits on every page that has any annotation). None of these classes is exported; the worker module exports only `WorkerMessageHandler`. So Repair PDF's way with pdf-lib (hooks on exported prototypes, `CLAUDE.md` entry 34) cannot reach them.
- Our drawing step, `src/engines/thumbnail.ts`, serves every caller: thumbnails on every PDF tool page (`render`, `AnnotationMode.ENABLE`), Crop PDF (`measure`: `getAnnotations` then a drawing with `ENABLE_STORAGE`; a fresh document per run of 2,000 pages), PDF to JPG and PNG (`draw`, `ENABLE_STORAGE`) and PDF to text (`text`, `streamTextContent`). Extract images uses no PDF.js in its job; Flatten PDF and Fill a form use it for thumbnails only. One PDF.js document is open at a time in a tool worker (`worker-core.ts` `kept` and its closing chain, and each engine opens and closes its own in turn).
- PDF.js's own options leave errors ignorable (`stopAtErrors` is not set): an error inside a page's drawing is logged and the rest drawn. On the page side, an operator-list error that arrives after the first chunk is swallowed and the drawing resolves (`_pumpOperatorList`), so an error alone cannot tell our step that a drawing was cut short.
- The thumbnail limit (10 s after the set has settled, `client.ts`) ends the worker on time, but memory peaks long before: the 1 GiB drawing reaches +2.2 GB in Chromium within 2 s.
- Requests must not depend on the file (owner, 22 Nov 2026); the 100 KB page budget; the Content Security Policy (`worker-src 'self' blob:`).

## Goals / Non-Goals

**Goals:**

- Bound, for each page PDF.js draws, measures or reads, and for opening a file and finding a page, what it unpacks, the objects and characters it reads, the pictures and mesh points it makes, and the field names it builds, on every PDF tool page and in every job that uses PDF.js, before the cost is paid.
- Leave every ordinary file's thumbnails, pictures, measurements and text exactly as they are.
- Tell the drawing step when a drawing was cut short, so no job gives a wrong picture or text silently.

**Non-Goals:**

- qpdf's own decoding of field drawings in Fill a form and Flatten PDF (`fix-field-drawing-reads`, after the box drawing).
- Memory inside the WebAssembly picture decoders past the four bytes a pixel charged before them, work on the page's own canvas, and drawing time none of the counts follows (proposal, out of scope; task 3.6 measures the first).
- Any change to PDF.js's drawing results, options or helper data.

## Decisions

### 1. Guards inside PDF.js's worker, added at build time by one function

`scripts/pdfjs-guard.mjs` exports `guardPdfjsWorker(source, bounds = defaultBounds)` and `defaultBounds`. It takes the bounds and nothing else: no environment, no measuring switch. It is a list of places, each an exact text, the number of times it must match and its replacement, applied in a fixed order; any place found a different number of times throws naming it. The prototype has 29 places (30 matches: the end of an operator list and of a text content share one text) and applied unchanged to `build/pdf.worker.mjs` and `legacy/build/pdf.worker.mjs` of 6.5.438.

The file's header holds the **upgrade procedure**: when `pdfjs-dist` changes, run the guard test; for each place it names, read the new PDF.js code around it, move the place's text to what PDF.js now says while keeping what the guard adds the same, and run the crafted-file tests (tasks 2.2, 3.5) and the fixture comparisons (3.4, 6.1) again before merging. A place that no longer exists in PDF.js is a design question, not a text fix: stop and update this change.

The inserted code holds no `fetch`, `fetchBinaryData`, `XMLHttpRequest`, `import(`, `importScripts`, `new URL`, `console`, `postMessage`, `process` or `globalThis` (a test reads every inserted text), and every error it makes carries fixed text.

### 2. How the guarded worker reaches the site

A Vite plugin in `astro.config.mjs` answers one import, `pdfjs-dist/build/pdf.worker.mjs?pdfkaro-guarded`, which `tool.worker.ts` imports in place of `pdf.worker.min.mjs?url`:

- **Build:** `load` reads PDF.js's worker source, guards it, minifies it with `minify` from `vite` (rolldown's minifier, the one the build already uses; no new dependency), puts back at the top PDF.js's licence notice and its `pdfjsVersion` and `pdfjsBuild` lines (the minifier drops them, and `check-worker.mjs` relies on `pdfjsVersion` to find PDF.js's code) followed by the changed-file notice, emits the result with `this.emitFile({ type: 'asset', name: 'pdf.worker.min.mjs', source })`, so it lands as `pdf.worker.min-<hash>.mjs` like today, and returns `export default import.meta.ROLLUP_FILE_URL_<ref>`.
- **Dev:** `configureServer` serves the guarded, unminified source at one fixed address under the base, and `load` returns that address.
- The tool worker still starts it through `workerFromBlob`. Prototype size: 1,197,368 B, 371,879 B by gzip -9 with the notices, against 379,243 B for `pdf.worker.min.mjs`.

Why not otherwise: hooks at run time cannot reach the classes (Context); PDF.js's fake worker in the tool worker would not reach them either and gives up PDF.js's own worker; `?worker&url` would bundle PDF.js's worker as our own worker entry, with our chunk names and no place to guard; a qpdf pre-check (decision 10); waiting for upstream limits leaves every page exposed now.

### 3. Tests run the same guard

A Vitest `globalSetup` file guards the legacy worker once per run with the default bounds and writes it under `node_modules/.cache/pdfkaro/`, named by a hash of PDF.js's worker source, the guard's source and the bounds, written to a temporary name and renamed, so parallel runs never read half a file. A setup file imports it and sets `globalThis.pdfjsWorker`, which PDF.js's fake worker uses before importing its own file. Every unit test that draws then runs the guarded worker; a test checks that a crafted file is refused through the drawing step, so the guarded worker is the one in use. Tests that need other bounds build their own worker from `guardPdfjsWorker(source, small bounds)`.

Measuring scripts (never shipped, never in the suite) build the guard with `Infinity` bounds and append one line to their own copy that exposes the count state; `check:worker` refuses that line's name and `process.env` in the built worker.

### 4. One drawing, one set of counts

A drawing is a period in which PDF.js's worker runs at least one task of its own (`startWorkerTask`: operator lists, text content, annotations). The counts start at zero only when a task starts while none is running, and when a new document is made from the file's bytes; they are not reset when a task finishes, so pictures still decoding after a drawing's last task are counted in that drawing. The task's own message handler (from the closure of `startWorkerTask`) is kept as the one the signal goes to, so the signal reaches the document whose drawing it is. Our step asks for one drawing at a time per document; were two to overlap they would share one set of counts, which can only refuse sooner.

Per drawing, not per document: a 500-page file's pages would add up past any useful bound, and the large scans file unpacks 26 MB a page.

Outside a drawing (opening the file, finding a page) the counts go on, and the reading bound is 20,000,000 plus 1 unit for each byte of the file: reading a file's own structure grows with its size (opening the 120,000-page test file takes 9,480,139 units, 0.57 a byte, and every other ordinary file measured stays under 0.5 a byte), so no file is refused for being large, while a small file cannot amplify.

### 5. What is counted

The rule: **count where the work is made.** Every object the parser makes, at any depth and wherever it is read (drawings, page dictionaries, annotations, object streams, function arrays); every character of every string, hex string and name the lexer reads; every picture's and mask's output before it is decoded; every mesh point read or made; every decoder's growth; every field name's parts. A count that was passed refuses every later count in the drawing.

| Count | Counted | Bound | Largest ordinary | Why this bound |
| --- | --- | --- | --- | --- |
| Unpacked | each `ensureBuffer` growth (new size less old); twice each piece from the browser's inflater (the pieces, then the copy that joins them); 8 × samples before a sampled function's array is made; width × height × 4 for every picture, picture mask and soft mask drawn, before its decoding (cached pictures are not charged again); 256 bytes for each mesh point read and for each point a patch is split into, before they are made | 256 MiB (268,435,456) | 97 MiB (`compress-scans.pdf`'s 2480 × 3508 lossless page: 64 MiB of decoding and 33 MiB of picture output) | over twice the largest ordinary drawing; a picture at PDF.js's own 16-million-pixel cap (64 MiB at 4 bytes a pixel) is charged once for its output and fits with its decoding |
| Reading units | in `Parser.getObj`, 1 for every object, plus 8 for a dictionary and 2 for an array; 1 for each dictionary key; 1 for each character of a string, hex string or name; 500 for each form drawn | 20,000,000 while a drawing runs; 20,000,000 + 1 per file byte outside | 137,755 (fixtures and real forms; SF 2809); 13,737,085 (the 124 MB dense vector stress file, page 1, 69%); 9,480,139 opening the 120,000-page file | the dense vector file with a third to spare; at the bound every measured shape stays under +450 MB in Chromium (a dictionary costs PDF.js about as much as 8 numbers; a form as about 500 operands) |
| One token | a string or hex string past 4 Mi characters, a name past 4,096 bytes, refused before more is held | | not measured past 64 KiB (signature contents) | names are at most 127 bytes in the PDF standard; long strings in drawings are rare |
| Field-name units | for each widget, every `/T` on its `/Parent` chain plus one a step, counted before the name is built; in the field walk, each full name's length before it is joined | 8 MiB (8,388,608) | 49,645 (IRS 1040) | chosen equal to Flatten PDF's bound for qpdf (`fix-flatten-full-names`) on purpose, for the same reason, but not shared code: one is a PDF.js guard, the other an engine limit |

Past a bound a widget whose name is refused gets an empty name (nothing PDF.js draws on a canvas reads it), and the field walk stops where it is.

### 6. Pictures stop at their own size; the inflater is fed in pieces; meshes stop at their end

`FlateStream.getImageData(length)` already asks for the bytes a picture shows, but the browser path unpacks the whole stream first. The guard passes that length to `asyncGetBytesFromDecompressionStream` and stops reading once it has it; the bytes used are the same as today (PDF.js already cut the data to `length`). Measured: the 1 GiB picture bomb now unpacks about 10 MB with its output charge and draws the same.

Today PDF.js writes the whole packed stream to `DecompressionStream` at once, and Chromium unpacks all of it whatever is read: with the counts in place but this unchanged, the 1 GiB drawing still reached +1,113 MB in Chromium. The guard writes 16 KiB at a time, waiting on `writer.ready` before each piece; on a refusal the reader is cancelled and the writer stops. Measured after: +170 MB; an ordinary 120 MiB stream is no slower (0.67 s against 0.71 s).

`MeshStreamReader.readBits` ORs `getByte`'s −1 into its buffer when the data ends inside a value, so `hasData` never turns false on a stream with no known end. The guard marks the reader ended when `getByte` gives −1, and `hasData` then answers false: the shading is drawn from the points read. A mesh whose data ends cleanly is unchanged.

### 7. Telling the drawing step

On the first refusal in a drawing, the guard sends one helper-data request with the kind `pdfkaroLimit` and an empty file name through the kept handler, whatever `useWorkerFetch` says, and ignores its answer or failure (`.catch(() => {})`, inside a `try`). It is sent before the drawing's last message, so our step has counted it by the time the drawing resolves (measured on every crafted file in Node and Chromium). Our `BinaryDataFactory` answers it with an empty array and counts it in `limited`, never in `refused`. As a second signal, an operator list, text content or annotation read that finishes in a refused drawing ends with an error.

The kind is fixed text in our guard; nothing in the file can make PDF.js send it.

### 8. What each caller does

`thumbnail.ts` reads `limited` before and after each step:

- `render` (thumbnails): rose → throws; the worker's thumbnail answer is no picture, as for any failed thumbnail.
- `measure` (Crop PDF): rose → `{ kind: 'unsafe' }` for that page only. Not sticky, unlike `refused`.
- `draw` (PDF to JPG and PNG) and `text` (PDF to text): rose → throws an error named `PageTooLarge` with that page.
- `openDocument`: a refusal while opening → closes and throws `PageTooLarge` with no page. Crop PDF catches it for that run and leaves every page of the run (owner question 3); PDF to JPG and PNG and PDF to text let it through, and the worker reports `page-too-large` with no page ("A page has too much drawing on it to convert here…").
- `PageTooLarge` lives in `thumbnail.ts` with the same name and message as `content.ts`'s, with a comment saying why it is a copy (importing `content.ts` would add its 7 KB built file to every PDF page's pick set) and that it differs only in also allowing no page. `worker-core.ts` already maps the name to `page-too-large`; a unit test checks it does so with and without a page.
- The registry test's rule widens to engines that call the drawing step's `openDocument`, `draw` or `text`: `pdf-to-images` and `pdf-to-text` get `'convert'`, `crop-pdf` gets `'crop'` as a backstop.

### 9. Words

No new sentence. The existing `pageTooLargeSentence(page, action)` is shown on PDF to JPG, PDF to PNG and PDF to text; a thumbnail with no picture, a page Crop leaves and "No pages were cropped." are existing states. The page text below the tools is unchanged.

### 10. No qpdf pre-check

Finding bombs with qpdf before PDF.js draws was set aside. It would read every stream's raw data at every pick on every PDF page (Extract images' plan on the 106 MB scans file peaks at 0.92 GB in Node) and inflate it with `fflate`; each extra qpdf instance is another WebAssembly request (`CLAUDE.md` entry 24), and batches would make the count depend on the file. It would also miss most measured shapes: field names, forms drawn many times, nested objects, long strings, pictures from little data, meshes and sampled functions are not unpacking problems, and which objects a page reaches is PDF.js's own walk.

### 11. Draw without annotations past a name count

Set aside: the count would have to come from qpdf (decision 10's costs), PDF.js's document-wide field walk runs for any page with any annotation, links included, and Crop PDF and PDF to JPG and PNG need the annotations drawn.

### Rules for the code

Engines stay pure: `thumbnail.ts` makes no request and reaches PDF.js only through `tools`. PDF.js still runs in its own worker, started from the tool worker; the UI thread processes nothing. WebAssembly is fetched after a pick, as now. No file hands over between tools here; no server.

### Page budget, WebAssembly and requests

Before a pick: unchanged. After a pick on a PDF page: the same files in the same order; PDF.js's worker changes name and size (prototype 371,879 B by gzip -9, −7,364 B), measured in task 4.3. The inserted code makes no request; `check:worker` checks that the built worker's counts of `fetch`, `XMLHttpRequest`, `import(`, `new URL` and `import.meta.url` equal those of PDF.js's own minified worker (prototype: 33, 1, 1, 2 and 2 in both) and that no other asset is emitted for it. `uniform-requests.spec.ts` gains crafted inputs (task 5.3).

## Measurements

Prototype guard (bounds as above) on `pdfjs-dist` 6.5.438, one page drawn at 0.3 scale with annotations. Node: the process's peak RSS. Chromium 1243 headless: the whole browser's peak over its baseline (about 400 MB), the page drawn by PDF.js with its own worker. "Today" for the rows marked † is the stage 1 security review's.

| Crafted file | Node today | Node after | Chromium today | Chromium after | Reported |
| --- | --- | --- | --- | --- | --- |
| Page drawing to 1 GiB | 13.4 s, 2.31 GB | 0.73 s, 0.27 GB | 7.1 s, +2,203 MB | 0.27 s, +170 MB | yes |
| Field drawing to 1 GiB | 15.8 s, 2.30 GB | 0.72 s, 0.27 GB | 8.5 s, +2,202 MB | 0.26 s, +173 MB | yes |
| Picture data to 1 GiB | 8.9 s, 2.31 GB | 0.08 s, 0.13 GB | 2.1 s, +2,213 MB | 0.17 s, +63 MB | no, drawn as before |
| 200 widgets, 1 MiB `/T` | 23.0 s, 2.13 GB | 0.27 s, 0.22 GB | 8.6 s, +915 MB | 0.34 s, +91 MB | yes |
| 800 widgets, 1 MiB `/T` | 224 s, 2.77 GB | 0.31 s, 0.25 GB | 135 s, +3,532 MB | 0.31 s, +92 MB | yes |
| Sampled function 12,000² | 5.7 s, 1.63 GB | 0.02 s, 0.12 GB | 5.6 s, +788 MB | 0.14 s, +30 MB | yes |
| One form drawn 1,000,000 times | 91 s, 5.81 GB | 2.5 s, 0.37 GB | 38 s, +5,643 MB | 1.35 s, +329 MB | yes |
| 64 MiB of `0 0 m` | 3.4 s, 0.59 GB | 2.0 s, 0.69 GB | 2.7 s, +477 MB | 1.33 s, +338 MB | yes |
| 16 forms of 16 MiB of spaces | 3.5 s, 0.21 GB | 1.3 s, 0.21 GB | 1.4 s, +170 MB | 1.28 s, +136 MB | yes |
| 30 / 60 / 100 1-bit 4000² grey pictures † | | 0.03 s, 0.12 GB | +2,364 / – / +4,314 MB | 0.2 s, +33 to +35 MB | yes |
| 60 / 100 4000² picture masks † | | 0.6 s, 0.18 GB | – / +4,488 MB | 0.8 s, +380 / +387 MB | yes |
| Patch mesh, 16,000 / 64,000 patches † | 3.3 GB / – | 0.5 s, 0.47 / 0.44 GB | | 0.75 / 0.56 s, +309 / +257 MB | yes |
| Patch mesh of 1 MiB | | 0.41 s, 0.41 GB | | 0.44 s, +245 MB | yes |
| Patch mesh ending inside a patch † | over 6 GB | 0.45 s, 0.18 GB | still running at 60 s | 0.57 s, +83 MB | no, stops at its end |
| Nested operand, 4 / 12 million dictionaries † | – / 3.8 GB | 1.1 / 1.5 s, 0.81 / 0.87 GB | – / +1,954 MB | 0.95 s, +436 / +443 MB | yes |
| Nested operand of 64 Mi numbers † | | 1.4 s, 0.68 GB | | 0.96 s, +273 MB | yes |
| 30 / 100 MiB string with `Tj` † | – / 4.8 GB | 0.35 / 0.96 s, 0.29 / 0.43 GB | – / +3,275 MB | 0.31 / 0.35 s, +119 / +214 MB | yes |
| 64 MiB hex string; 100 MiB name † | | 0.64 / 0.70 s, 0.35 / 0.34 GB | | 0.34 / 0.29 s, +221 / +140 MB | yes |
| Page dictionary in an object stream, 12 million dictionaries | 9.6 s, 3.77 GB | 1.33 s, 0.83 GB | 4.5 s, +1,970 MB | 0.86 s, +450 MB | yes, the page cannot be found |
| 120 MiB of spaces (under the bound) | 1.6 s, 0.39 GB | 1.3 s, 0.38 GB | 0.71 s, +287 MB | 0.67 s, +285 MB | no |
| 2,000 nested transparency groups † | | 0.25 s, 0.18 GB | | 0.22 s, +52 MB | no (page canvas) |
| CFF subroutine fan-out, four shapes † | | 0.8 to 1.5 s, 0.12 to 0.26 GB | | 0.7 to 1.25 s, +34 to +143 MB | no |

Node's figures at the reading bound (0.68 to 0.87 GB) include about 0.12 GB of Node itself; the stop for tasks 5.2 and 3.6 is +500 MB in Chromium.

Ordinary files, with the guard counting but refusing nothing, every page drawn at thumbnail size with form values (Node): the PDFs at the top of `tests/fixtures/`, up to 600 pages each (the password files aside; task 3.4 adds them), the five forms of Fill a form's survey, and the first 60 pages of the generated large files. Largest per drawing: unpacked 97 MiB (`compress-scans.pdf`, `compress-small-jpg.pdf`), 35 MiB (`compress-lossless.pdf`), 33 MiB (`scans.pdf`), 120 MiB (`vector.pdf`); reading units 1,336,623 (`compress-json-bomb.pdf`, opening), 137,755 (SF 2809), 120,736 (1040), 82,927 (`pages-500.pdf`, opening), 20,333 (`fill-kinds.pdf`), 13,737,085 (`vector.pdf`, which takes about 60 s a page in Node today, past the thumbnail limit); opening: 9,480,139 (120,000 pages), 1,640,139 (20,000 pages); names 49,645 (1040), 8,191 (W-4), 841 (`fill-kinds.pdf`). With the default bounds no ordinary file passes any bound. Drawing and reading text of six ordinary files (best of three, Node) took the same time within noise with the guard (`pages-500.pdf` 222 against 223 ms; SF 2809 822 against 856 ms; `fill-kinds.pdf` 31 against 22 ms).

JPGs whose frame disagrees with their dictionary (20,000 × 20,000 under 100 × 100, baseline and progressive) were checked: PDF.js 6.5.438 refuses them in 0.1 s at 122 MB, and uses the browser's `ImageDecoder` only when the frame matches the dictionary; the picture output charge (width × height × 4 from the dictionary) is made before either path.

## Threats considered

| Threat | Handling |
| --- | --- |
| Decode bombs in any filter (Flate on both paths, LZW, RunLength, ASCII85, ASCIIHex, Brotli, predictors, decryption) in page drawings, forms, field and note drawings, fonts, functions, colour profiles, patterns, soft masks, object streams | every growth counted against 256 MiB (decisions 5, 6) |
| Picture data that unpacks far past its size | stops at its size (decision 6) |
| Many large pictures or masks from little data, through any decoder (Flate, CCITT, JPG, JPEG 2000, JBIG2, the browser's decoders) | width × height × 4 charged before each is decoded, from its dictionary |
| Mesh shadings: many patches, splitting, data ending inside a value | 256 bytes a point read or made; reading stops at the end of the data |
| A form, pattern or field drawing reused many times | 500 units a form; each reuse parsed again is counted again |
| Nested arrays and dictionaries at any depth, in drawings, page dictionaries, annotations, function arrays and object streams | every object counted in the parser, dictionaries 8, arrays 2 |
| Very long strings, hex strings and names | every character counted; one token at most 4 Mi characters, a name at most 4,096 |
| Bombs read while opening a file or finding a page | the same counts, with the reading bound plus 1 a file byte |
| Long or deep field names, loops in `/Parent` | name units, counted before joining; PDF.js's own loop checks kept |
| Sampled functions declaring billions of samples | counted before the array is made |
| A refusal followed by work against another bound | every count refuses once one is passed, until the next drawing |
| Work still running after a drawing's last task | counted in that drawing; counts reset only when a drawing starts |
| JPG frames that disagree with their dictionary | refused by PDF.js today (Measurements) |
| JPEG 2000 and JBIG2 codestreams whose own header asks for more than their dictionary | WebAssembly decoders; task 3.6 measures; named in the pull request if open |
| CFF subroutine fan-out in fonts | measured: bounded by PDF.js today (Measurements) |
| Transparency groups and soft masks drawn on the page's canvas | not in the worker; measured, not bounded here |
| A crafted file making PDF.js send our signal | the kind is fixed text in our code; at worst a page is treated as too large |
| The signal reaching the wrong document | it goes through the running task's own handler |
| Hostile file name | never reaches PDF.js or any sentence; the sentence holds only a page number |
| Content Security Policy | unchanged; the guarded worker is a same-origin file started through `workerFromBlob`; nothing evaluates strings |

## Risks / Trade-offs

- [PDF.js is upgraded and a guarded place moves or appears a different number of times] → the guard function throws, so the build and unit tests fail naming the place; a test checks every place's count and order in both builds; the upgrade procedure in the guard file's header (decision 1) is followed before merging.
- [The guarded worker drifts from what the tests run] → the same function guards both builds, and `check:worker` checks the built file holds the guards; task 5.2 runs the crafted files on the built site in Chromium and Firefox.
- [Minifying PDF.js with our build instead of PDF.js's own changes behaviour] → every fixture's thumbnails, pictures and text are compared before and after (tasks 3.4, 6.1), and the end-to-end suite runs every tool page in Chromium and Firefox.
- [A legitimate very dense page passes the reading units] → no thumbnail; PDF to JPG and PNG and PDF to text stop naming the page; Crop leaves it. The densest page we have reaches 69%. Owner question 2.
- [A legitimate string over 4 Mi characters or name over 4,096] → that drawing or opening is refused. None measured; long strings are rare in drawings and in a file's objects.
- [A crafted file of a few megabytes can use more outside drawings, because the reading bound there grows by 1 a byte] → bounded by its own size: about 45 bytes of memory per unit, so a 10 MB file reaches about 30,000,000 units, under 1.4 GB in Node; small crafted files stay under +450 MB in Chromium.
- [Two drawings overlap and share counts] → stricter only; our step does not overlap them.
- [A refused name changes what a hostile form draws] → only past 8 MiB of names, which is reported anyway.
- [The signal shares the helper-data messages] → counted apart from refusals; `chinese-unembedded.pdf`'s refused map is checked unchanged.

## Migration Plan

None for data. Rolling back is importing `pdf.worker.min.mjs?url` again and removing the plugin, the Vitest setup and the `limited` count; the three `pageTooLargeAction` words can stay.

## Left for later

- `fix-field-drawing-reads`, after the box drawing (owner, 2 Dec 2026): Fill a form's `readDrawings` and Flatten PDF's `measureDrawings` unpack field drawings from raw data with `inflateReadable` (or `decodeContent`) and the text work budget, so qpdf never decodes a 1 GiB drawing (`add-fill-pdf-form` O1d: 1.25 GB Node, +3.09 GB Chromium on Fill a form, of which this change removes the thumbnail's 2.08 GB). It adds `fflate` to both tools' loads.
- Offer the bounds to PDF.js upstream.
