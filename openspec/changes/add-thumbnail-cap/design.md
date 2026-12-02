# Design

## Context

See proposal.md for why. What shapes the approach:

- PDF.js runs in its own worker, started by the tool worker through `workerFromBlob` from `pdfjs-dist/build/pdf.worker.min.mjs?url` (`src/workers/tool.worker.ts`). Everything that unpacks or builds lives in that worker: the decoders (`DecodeStream` and its subclasses, and the browser's `DecompressionStream` through `asyncGetBytesFromDecompressionStream`), the drawing-instruction reader (`EvaluatorPreprocessor.read`), forms (`buildFormXObject`), sampled functions (`getSampleArray`) and field names (`_constructFieldName` for each widget, `#collectFieldObjects` for the document's field walk, which `_parsedAnnotations` awaits on every page that has any annotation). None of these classes is exported; the worker module exports only `WorkerMessageHandler`. So Repair PDF's way with pdf-lib (hooks on exported prototypes, `CLAUDE.md` entry 34) cannot reach them.
- Our drawing step, `src/engines/thumbnail.ts`, serves every caller: thumbnails on every PDF tool page (`render`, `AnnotationMode.ENABLE`), Crop PDF (`measure`: `getAnnotations` then a drawing with `ENABLE_STORAGE`), PDF to JPG and PNG (`draw`, `ENABLE_STORAGE`) and PDF to text (`text`, `streamTextContent`). Extract images uses no PDF.js in its job; Flatten PDF and Fill a form use it for thumbnails only. One PDF.js document is open at a time in a tool worker (`worker-core.ts` `kept`, and each engine opens and closes its own in turn).
- PDF.js's own options leave errors ignorable (`stopAtErrors` is not set): an error inside a page's drawing is logged and the rest drawn. On the page side, an operator-list error that arrives after the first chunk is swallowed and the drawing resolves (`_pumpOperatorList`), so an error alone cannot tell our step that a drawing was cut short.
- The thumbnail limit (10 s after the set has settled, `client.ts`) ends the worker on time, but memory peaks long before: the 1 GiB drawing reaches +2.2 GB in Chromium within 2 s.
- Requests must not depend on the file (owner, 22 Nov 2026); the 100 KB page budget; the Content Security Policy (`worker-src 'self' blob:`).

## Goals / Non-Goals

**Goals:**

- Bound, for each page PDF.js draws, measures or reads, what it unpacks, the drawing work it does and the field names it builds, on every PDF tool page and in every job that uses PDF.js, before the cost is paid.
- Leave every ordinary file's thumbnails, pictures, measurements and text exactly as they are.
- Tell the drawing step when a drawing was cut short, so no job gives a wrong picture or text silently.

**Non-Goals:**

- qpdf's own decoding of field drawings in Fill a form and Flatten PDF (proposal, out of scope; `fix-field-drawing-reads` next).
- Memory inside the WebAssembly picture decoders and drawing time none of the counts follows (proposal, out of scope; task 3.6 measures the first).
- Any change to PDF.js's drawing results, options or helper data.

## Decisions

### 1. Guards inside PDF.js's worker, added at build time

`scripts/pdfjs-guard.mjs` exports `guardPdfjsWorker(source, bounds = defaultBounds)`: a pure function from PDF.js's worker source to the guarded source, made of exact-text insertions, each of which must match exactly once (else it throws naming the place). The prototype used 14 places; the same function applied unchanged to `build/pdf.worker.mjs` and `legacy/build/pdf.worker.mjs` of 6.5.438.

- **Build:** a Vite plugin in `astro.config.mjs` transforms `pdfjs-dist/build/pdf.worker.mjs` with it, and `tool.worker.ts` imports that file instead of `pdf.worker.min.mjs`, so the build bundles and minifies it as one worker file (served in dev the same way). The file gains a notice that it was changed, beside PDF.js's own licence notice, which must survive minifying (`check:worker` checks both). If Vite cannot keep it to one file or the notice, the plugin instead minifies with the build's own minifier and emits it as one asset; task 4.1 settles which, without changing anything else here. Prototype size: 1,195,724 B, 371,115 B by gzip (rolldown's minifier), against 378,112 B for PDF.js's own minified file.
- **Tests:** a Vitest setup file builds the guarded legacy worker once per run into `node_modules/.cache/pdfkaro/`, imports it and sets `globalThis.pdfjsWorker`, which PDF.js's fake worker uses before importing its own file. Every unit test that draws then runs the guarded worker; a test checks it is in use.
- **Why not otherwise:** (a) hooks at run time cannot reach the classes (Context); (b) PDF.js's fake worker in the tool worker would not reach them either and would give up PDF.js's own worker; (c) a pre-check with qpdf (decision 9); (d) waiting for upstream limits would leave every page exposed now. Patching the shipped minified file was tried and set aside: its anchors are minified names that the unit tests could not exercise.

### 2. One drawing, one set of counts

A drawing is a period in which PDF.js's worker runs at least one task of its own (`startWorkerTask`/`finishWorkerTask`: operator lists, text content, annotations): the counts start at zero when the set of running tasks goes from empty to not empty, and again when it empties, so work between drawings (opening the file, finding a page) is counted on its own and never added to a drawing's. Our step asks for one drawing at a time per document; were two to overlap they would share one set of counts, which can only refuse sooner. Per drawing, not per document: a 500-page file's pages would add up past any useful bound, and the large scans file unpacks 26 MB a page.

### 3. What is counted, and the bounds

| Count | Counted | Bound | Largest ordinary | Why this bound |
| --- | --- | --- | --- | --- |
| Unpacked | each `ensureBuffer` growth (new size less old); twice each piece from the browser's inflater (the pieces, then the copy that joins them); `8 × samples` before a sampled function's array is made | 256 MiB (268,435,456) | 64 MiB (`compress-scans.pdf`'s 2480 × 3508 lossless page) | four times the largest ordinary drawing; a picture at PDF.js's own 16-million-pixel cap (64 MiB at 4 bytes a pixel) fits whichever path unpacks it |
| Drawing units | in `read`, one per object read, plus the entries of an array or dictionary operand; 500 for each form drawn | 16,000,000 | 29,196 (fixtures and real forms); 11,587,679 (the 124 MB dense vector stress file, page 1) | keeps the densest drawing we have, with a third to spare; a form costs PDF.js about as much memory as 500 operands (measured: at 100 a form, one form drawn a million times still reached 580 MB in Node) |
| Field-name units | for each widget, every `/T` on its `/Parent` chain plus one a step, counted before the name is built; in the field walk, each full name's length before it is joined | 8 MiB (8,388,608) | 49,645 (IRS 1040) | Flatten PDF's own bound for qpdf (`fix-flatten-full-names`); 8 MiB took about 1 s |

Past a bound, every later decoder growth, `read`, form, sampled function and name in that drawing is refused at once, so the rest of the drawing costs almost nothing. A widget whose name is refused gets an empty name (nothing PDF.js draws on a canvas reads it), and the field walk stops where it is.

### 4. Pictures stop at their own size

`FlateStream.getImageData(length)` already asks for the bytes a picture shows, but the browser path unpacks the whole stream first. The guard passes that length to `asyncGetBytesFromDecompressionStream` and stops reading once it has it; the bytes used are the same as today (PDF.js already cut the data to `length`), so the picture is the same. The JavaScript path already stops at `length`. Measured: the 1 GiB picture bomb now unpacks about 3 MB (Node 0.08 s, Chromium +62 MB) and draws the same.

### 5. The browser's inflater is fed in pieces

Today PDF.js writes the whole packed stream to `DecompressionStream` at once. Chromium then unpacks all of it into the stream's queue whatever is read: with the counts in place but this unchanged, the 1 GiB drawing still reached +1,113 MB in Chromium (Node: +150 MB). The guard writes 16 KiB at a time, waiting on `writer.ready` before each piece, so at most one piece's output (at most about 16.5 MB, Flate's largest ratio) is queued beyond what was read; on a refusal the reader is cancelled and the writer stops. Measured after: +172 MB. No slower on an ordinary large stream (120 MiB of spaces: 0.71 s before and after in Chromium).

### 6. Telling the drawing step

On the first refusal in a drawing, the guard sends one helper-data request with the kind `pdfkaroLimit` and an empty file name through the current document's message handler (the handler is kept when `createDocumentHandler` makes it; one document at a time, Context). The request is sent before the drawing's last message, so our step has counted it by the time the drawing resolves (measured on every crafted file in Node and Chromium). Our `BinaryDataFactory` answers it with an empty array and counts it in `limited`, never in `refused`, so Crop PDF's and PDF to text's handling of refused helper data is unchanged. As a second signal, an operator list, text content or annotation read that finishes in a refused drawing ends with an error (which reaches our step when nothing was sent yet).

The kind is fixed text in our guard; nothing in the file can make PDF.js send it.

### 7. What each caller does

`thumbnail.ts` reads `limited` before and after each step:

- `render` (thumbnails): rose → throws; the worker's thumbnail answer is no picture, as for any failed thumbnail. The next page is drawn on its own counts.
- `measure` (Crop PDF): rose → `{ kind: 'unsafe' }` for that page only. Not sticky, unlike `refused`: a dense legitimate page does not stop later pages being measured.
- `draw` (PDF to JPG and PNG) and `text` (PDF to text): rose → throws an error named `PageTooLarge` with that page, which `worker-core.ts` already turns into `page-too-large` with the page number. The class lives in `thumbnail.ts` with the same name and message as `content.ts`'s, because importing `content.ts` would add its 7 KB built file to every PDF page's pick set. Both tools gain `pageTooLargeAction: 'convert'`; the registry test's rule widens to tools whose engines call `draw` or `text`.
- `openDocument`: a refusal while opening → closes and throws `PageTooLarge` with no page (the sentence then reads "A page has too much drawing on it…").

### 8. Words

No new sentence. The existing `pageTooLargeSentence(page, 'convert')` is shown on PDF to JPG, PDF to PNG and PDF to text; a thumbnail with no picture and a page Crop leaves are existing states. The page text below the tools is unchanged.

### 9. No qpdf pre-check

Finding bombs with qpdf before PDF.js draws was set aside. It would read every stream's raw data at every pick on every PDF page (Extract images' plan on the 106 MB scans file peaks at 0.92 GB in Node) and inflate it with `fflate`; each extra qpdf instance is another WebAssembly request (`CLAUDE.md` entry 24), and batches would make the count depend on the file. It would also miss most of the measured shapes: field names, a form drawn a million times, short instructions and sampled functions are not unpacking problems, and which streams a page reaches is PDF.js's own walk. Counting inside PDF.js costs nothing on ordinary files and sees exactly what PDF.js does.

### 10. Draw without annotations past a name count

Set aside: the count would have to come from qpdf (decision 9's costs), PDF.js's document-wide field walk runs for any page with any annotation, links included, and Crop PDF and PDF to JPG and PNG need the annotations drawn.

### Rules for the code

Engines stay pure: `thumbnail.ts` makes no request and reaches PDF.js only through `tools`. PDF.js still runs in its own worker, started from the tool worker; the UI thread processes nothing. WebAssembly is fetched after a pick, as now. No file hands over between tools here; no server.

### Page budget, WebAssembly and requests

Before a pick: unchanged (no page file changes). After a pick on a PDF page: the same files in the same order; PDF.js's worker changes name and size (prototype 371,115 B by gzip, −6,997 B), measured in task 4.3 with "most fetched after a pick". The signal is a message between two workers. `uniform-requests.spec.ts` and `page-weight.mjs` learn the new name.

## Measurements

Prototype guard (bounds as above; 14 places) on `pdfjs-dist` 6.5.438, one page drawn at 0.3 scale with annotations; crafted files built by script. Node: the process's peak RSS. Chromium 1243 headless: the whole browser's peak over its baseline (about 400 MB), page drawn by PDF.js with its own worker.

| Crafted file | Node before | Node after | Chromium before | Chromium after | Reported |
| --- | --- | --- | --- | --- | --- |
| Page drawing to 1 GiB | 13.4 s, 2.31 GB | 0.80 s, 0.27 GB | 7.1 s, +2,203 MB | 0.24 s, +172 MB | yes |
| Field drawing to 1 GiB | 15.8 s, 2.30 GB | 0.78 s, 0.27 GB | 8.5 s, +2,202 MB | 0.26 s, +173 MB | yes |
| Picture data to 1 GiB | 8.9 s, 2.31 GB | 0.07 s, 0.13 GB | 2.1 s, +2,213 MB | 0.18 s, +62 MB | no, drawn as before |
| 200 widgets, 1 MiB `/T` | 23.0 s, 2.13 GB | 0.42 s, 0.24 GB | 8.6 s, +915 MB | 0.28 s, +99 MB | yes |
| 800 widgets, 1 MiB `/T` | 224 s, 2.77 GB | 0.56 s, 0.28 GB | 135 s, +3,532 MB | 0.33 s, +118 MB | yes |
| Sampled function 12,000² | 5.7 s, 1.63 GB | 0.02 s, 0.12 GB | 5.6 s, +788 MB | 0.15 s, +31 MB | yes |
| One form drawn 1,000,000 times | 91 s, 5.81 GB | 1.7 s, 0.27 GB (8 M units) | 38 s, +5,643 MB | 1.1 s, +294 MB | yes |
| 64 MiB of `0 0 m` | 3.4 s, 0.59 GB | 2.1 s, 0.69 GB (16 M units) | 2.7 s, +477 MB | 1.5 s, +327 MB | yes |
| 16 forms of 16 MiB of spaces | 3.5 s, 0.21 GB | 1.8 s, 0.20 GB | 1.4 s, +170 MB | 0.8 s, +187 MB | yes, after 8 |
| 120 MiB of spaces (under the bound) | 1.6 s, 0.39 GB | 1.8 s, 0.38 GB | 0.71 s, +287 MB | 0.71 s, +286 MB | no |

Ordinary files, with the guard counting but refusing nothing, every page drawn at thumbnail size with form values (Node): all 33 PDFs at the top of `tests/fixtures/`, up to 600 pages each (the three password files aside; task 3.4 adds them), the five forms of Fill a form's survey, and the first 60 pages of the generated large files. Largest per drawing: unpacked 64 MiB (`compress-scans.pdf`), 21 MiB (`compress-lossless.pdf`), 120 MiB (`vector.pdf`), under 1 MiB elsewhere; drawing units 29,196 (W-4), 21,901 (1040), 1,929 (`fill-kinds.pdf`), 11,587,679 (`vector.pdf`, which takes about 70 s a page in Node today, past the thumbnail limit); names 49,645 (1040), 8,191 (W-4), 841 (`fill-kinds.pdf`). The 110 MB file, `scans.pdf`, the 20,000-page and 5,000-page files stay under 1 MiB a drawing.

JPGs whose frame disagrees with their dictionary (20,000 × 20,000 under 100 × 100, baseline and progressive) were checked: PDF.js 6.5.438 refuses them in 0.1 s at 122 MB, and uses the browser's `ImageDecoder` only when the frame matches the dictionary, so no guard is added for them.

## Threats considered

| Threat | Handling |
| --- | --- |
| Decode bombs in any filter (Flate on both paths, LZW, RunLength, ASCII85, ASCIIHex, Brotli, predictors, decryption) in page drawings, forms, field and note drawings, fonts, functions, colour profiles, patterns, soft masks | every growth counted against 256 MiB per drawing (decisions 3, 5) |
| Picture data that unpacks far past its size | stops at its size (decision 4) |
| A form, pattern or field drawing reused many times | 500 units a form; each reuse unpacked again is counted again |
| Very dense or very short drawing instructions; huge array or dictionary operands | drawing units |
| Long or deep field names, loops in `/Parent` | name units, counted before joining; PDF.js's own loop checks kept |
| Sampled functions declaring billions of samples | counted before the array is made |
| Object or cross-reference stream bombs while opening | counted in the opening's own counts; reported, opening fails (decision 7) |
| JPG frames that disagree with their dictionary | refused by PDF.js today (Measurements) |
| JPEG 2000 and JBIG2 codestreams whose own header asks for a huge picture | WebAssembly decoders; task 3.6 measures; named in the pull request if open |
| A crafted file making PDF.js send our signal | the kind is fixed text in our code; at worst a page is treated as too large |
| Hostile file name | never reaches PDF.js or any sentence; the sentence holds only a page number |
| Content Security Policy | unchanged; the guarded worker is a same-origin file started through `workerFromBlob`; nothing evaluates strings |

## Risks / Trade-offs

- [PDF.js is upgraded and a guarded place moves] → the guard function throws, so the build and unit tests fail naming the place; a test checks every place in both builds.
- [The guarded worker drifts from what the tests run] → the same function guards both builds, and `check:worker` checks the built file holds the guards; task 5.2 runs the crafted files on the built site in Chromium and Firefox.
- [Minifying PDF.js with our build instead of PDF.js's own changes behaviour] → every fixture's thumbnails, pictures and text are compared before and after (tasks 3.4, 6.1), and the end-to-end suite runs every tool page in Chromium and Firefox.
- [A legitimate very dense page passes the drawing units] → no thumbnail; PDF to JPG and PNG and PDF to text stop naming the page; Crop leaves it. The densest page we have reaches 72%. Owner question 1.
- [Two drawings overlap and share counts] → stricter only; our step does not overlap them.
- [A refused name changes what a hostile form draws] → only past 8 MiB of names, which is reported anyway.
- [The signal shares the helper-data channel] → counted apart from refusals; `chinese-unembedded.pdf`'s refused map is checked unchanged.

## Migration Plan

None for data. Rolling back is importing `pdf.worker.min.mjs` again and removing the plugin, the setup file and the `limited` count; the two `pageTooLargeAction` words can stay.

## Left for later

- `fix-field-drawing-reads`: Fill a form's `readDrawings` and Flatten PDF's `measureDrawings` unpack field drawings from raw data with `inflateReadable` (or `decodeContent`) and the text work budget, so qpdf never decodes a 1 GiB drawing (`add-fill-pdf-form` O1d: 1.25 GB Node, +3.09 GB Chromium on Fill a form, of which this change removes the thumbnail's 2.08 GB). It adds `fflate` to both tools' loads.
- Offer the bounds to PDF.js upstream.
