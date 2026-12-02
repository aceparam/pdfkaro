# Proposal

## Why

This is a shared fix, not a tool, and takes no catalogue position. It is the second of the owner's "Two fixes before the box drawing (2 Dec 2026)" (`CLAUDE.md`): "after Fill a form, Flatten PDF's full-name limit, then a shared cap on what a thumbnail may unpack, then the drawing of several-line, comb, centred and right-aligned boxes". It is item 2 of `add-fill-pdf-form` design "Left for later", and it takes over the PDF.js name work that `fix-flatten-full-names` handed on (its proposal "Out of scope" and design "As built" 6). It is built and merged after `fix-flatten-full-names` (PR #56); task 0.1 rebases on that `main`.

Every PDF tool page draws thumbnails with PDF.js in its own worker, and Crop PDF, PDF to JPG and PNG and PDF to text use the same PDF.js worker for their jobs. PDF.js puts no bound on what it unpacks or builds while reading and drawing a page, so a small crafted file costs the visitor's browser gigabytes, already on `main`. Measured (one page drawn at thumbnail size, `pdfjs-dist` 6.5.438; Node is the process's peak RSS, Chromium the whole browser's peak over its baseline; rows marked † were measured by the stage 1 security review with its own generators, `scratchpad/sec/gen2.mjs`):

| Crafted file (size) | Node today | Chromium today |
| --- | --- | --- |
| Page drawing that unpacks to 1 GiB (1.0 MB) | 13.4 s, 2.31 GB | 7.1 s, +2,203 MB |
| A form field's drawing that unpacks to 1 GiB (1.0 MB) | 15.8 s, 2.30 GB | 8.5 s, +2,202 MB |
| A 1,000 × 1,000 picture whose data unpacks to 1 GiB (1.0 MB) | 8.9 s, 2.31 GB | 2.1 s, +2,213 MB |
| 200 widgets under one parent with a 1 MiB `/T` (1.1 MB) | 23.0 s, 2.13 GB | 8.6 s, +915 MB |
| 800 widgets, the same (1.1 MB; the shape stage 1 security of `fix-flatten-full-names` found) | 224 s, 2.77 GB | 135 s, +3,532 MB |
| A sampled function declaring 12,000 × 12,000 samples (1 KB) | 5.7 s, 1.63 GB | 5.6 s, +788 MB |
| One small form drawn 1,000,000 times (10 KB) | 91 s, 5.81 GB | 38 s, +5,643 MB |
| 64 MiB of `0 0 m` (0.1 MB) | 3.4 s, 0.59 GB | 2.7 s, +477 MB |
| 30 different 1-bit 4000 × 4000 grey pictures (66 KB) † | | +2,364 MB |
| 100 of them (220 KB) † | | +4,314 MB |
| 100 different 4000 × 4000 picture masks (220 KB) † | | +4,488 MB |
| A patch mesh of 16,000 patches at 1 bit a coordinate (1 KB) † | 3.3 GB | |
| A patch mesh whose data ends inside a patch (748 B) † | over 6 GB | still running at 60 s |
| An operand of nested arrays holding 12 million empty dictionaries (49 KB) † | 3.8 GB | +1,954 MB |
| A 100 MiB string shown with `Tj` (103 KB) † | 4.8 GB | +3,275 MB |
| A page dictionary in a packed object stream holding 12 million empty dictionaries (49 KB) | 9.6 s, 3.77 GB | 4.5 s, +1,970 MB |

`SPEC.md` "Privacy, limits and security" and "Definition of done" ("Never blocks the page…", "a clear message saying why it cannot") ask that a hostile file is handled without taking the tab down. A thumbnail is drawn on every pick, before any tool's own checks can turn a file away.

## What Changes

- **PDF.js's worker is shipped with PDFkaro's guards added at build time.** One pure function, `guardPdfjsWorker(source, bounds)` in `scripts/pdfjs-guard.mjs`, makes small, anchored insertions at 29 places (30 matches) in `pdfjs-dist/build/pdf.worker.mjs`, each found exactly the expected number of times, in a fixed order, or the build fails naming it. A Vite plugin loads PDF.js's worker source, guards it, minifies it with Vite's own minifier, puts PDF.js's licence notice, its version lines and a changed-file notice back at the top, and emits it as one file; the tool worker imports the plugin's address instead of `pdf.worker.min.mjs?url`. The same function guards the legacy worker the unit tests use. No new dependency; `LICENSES.md` says the shipped file is changed (Apache-2.0 §4(b)).
- **PDF.js's work is bounded for each drawing** (one thumbnail, one page drawn or measured, or one page's text). The counts are kept where the work is made, so every object and every picture counts, at any depth, wherever PDF.js reads it:
  - **Unpacked bytes, 256 MiB:** every decoder's buffer growth; twice what the browser's own inflater gives; eight bytes a sample before a sampled function's samples are made; four bytes a pixel for every picture, picture mask and soft mask drawn, before it is decoded; 256 bytes for every point of a mesh shading, read or split.
  - **Reading units, 20,000,000:** every object the PDF parser makes, at any depth (8 for a dictionary, 2 for an array, 1 for anything else and for each dictionary key), every character of every string, hex string and name, and 500 for each form drawn. One string or hex string holds at most 4 Mi characters and one name at most 4,096. Outside drawings (opening the file, finding a page) the bound is 20,000,000 plus 1 for each byte of the file, because reading a file's own structure grows with its size.
  - **Field-name units, 8 MiB:** the parts of every field name PDF.js builds, counted before it builds it, for each widget and for its document-wide field walk.
  - Once a bound is passed, every later count in that drawing refuses at once, whatever the bound.
- **Pictures unpack only what they show.** A picture whose size is known stops unpacking once it has its bytes (`compress-flate-bomb.pdf`: 100 MB unpacked today, under 1 MiB after). The browser's inflater is given the packed data 16 KiB at a time, waiting for room, because Chromium otherwise unpacks a whole stream at once whatever is read (measured: +1,113 MB with the counts but without this). A mesh shading stops at the end of its data instead of reading past it.
- **Past a bound, PDF.js stops that drawing's work and says so once** to the drawing step through its existing helper-data messages; the drawing step then treats the drawing as too large:
  - a thumbnail gives no picture (the existing state), on every PDF tool page;
  - Crop PDF leaves that page as it is, as for a page it cannot measure; when opening a run's copy of the file passes a bound, every page of that run is left;
  - PDF to JPG and PNG and PDF to text stop with the existing `page-too-large` failure naming the page ("Page 3 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest."), or "A page …" when opening the file passed a bound; both tools gain `pageTooLargeAction: 'convert'`, and Crop PDF gains `'crop'` as a backstop it is not expected to show.
- **Ordinary files stay inside the bounds:** measured on every page of every fixture, the five real government forms of Fill a form's survey and the first 60 pages of the generated large files, the largest counts per drawing are 97 MiB unpacked (`compress-scans.pdf`, pictures counted at four bytes a pixel), 137,755 reading units among fixtures and real forms, 13,737,085 on Grayscale PDF's generated 124 MB dense vector stress file (69% of the bound), and 49,645 name units (IRS 1040). Opening the 120,000-page test file takes 9,480,139 units (0.57 a byte). Tasks 3.4 and 6.1 check that every fixture draws, converts, crops and reads as before.
- **After:** every crafted file above ends in 1.6 s or less at +30 to +450 MB in Chromium, the worst being the object stream and the nested dictionaries at the reading bound (design "Measurements"). Ordinary drawing time is unchanged within measuring noise.

Out of scope:

- **Unpacking Fill a form's and Flatten PDF's field drawings ourselves** (`add-fill-pdf-form` proposal O1d, "Beside it" in its "Left for later" 2). This change removes the thumbnail's 2.08 GB on those pages; the roughly 1 GB qpdf adds when it decodes a field drawing in Fill a form's reading or Flatten PDF's measuring call stays. It is its own change, `fix-field-drawing-reads`, after the box drawing (owner, 2 Dec 2026).
- Memory inside PDF.js's WebAssembly picture decoders (JPEG 2000, JBIG2) beyond the four bytes a pixel charged before them; measured in task 3.6 and named.
- Work on the page's own canvas (transparency groups and soft masks are drawn by the page's PDF.js display code, not the worker): measured for 2,000 nested groups (+52 MB) and not bounded here.
- Drawing time that none of the counts follows (a few costly operations); the existing 10-second thumbnail limit still ends the worker.
- The box drawing, `fix-flatten-font-lookup`, and any change to the page text below the tools.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: PDF.js's work is bounded per drawing; pictures unpack only what they show; what the drawing step does past a bound; the guarded worker.
- `pdf-to-images`: a page past the bounds stops the job with the page-too-large sentence.
- `pdf-to-text`: the same.
- `crop-pdf`: a page past the bounds is left as it is.

## Impact

- Code: new `scripts/pdfjs-guard.mjs` (the guard function, its places and bounds, and the upgrade procedure); `astro.config.mjs` (the Vite plugin that guards, minifies and emits PDF.js's worker, and serves it in dev); `src/workers/tool.worker.ts` (imports the guarded worker's address); `src/engines/thumbnail.ts` (counts PDF.js's signal apart from refused helper data; `render`, `draw`, `measure`, `text`, opening; its own `PageTooLarge`); `src/engines/tools/crop-pdf.ts` (an opening past a bound leaves that run's pages); `src/tools/registry.ts` (`pageTooLargeAction` for PDF to JPG and PNG, PDF to text and Crop PDF); `scripts/check-worker.mjs` and `scripts/page-weight.mjs`; `LICENSES.md`.
- Tests: `tests/unit/pdfjs-guard.test.ts`, a Vitest `globalSetup` that writes the guarded legacy worker once per run and a setup file that loads it, crafted files built in the tests (never committed), fixture comparisons, `tests/e2e/thumbnail-cap.spec.ts`, and crafted inputs added to `uniform-requests.spec.ts`.
- Where files are processed: in the browser, in the tool worker and PDF.js's worker, as now. No request is added; no request carries file contents, names or passwords; the set of files fetched after a pick is the same, with PDF.js's worker under a new hashed name. The signal is a message between the two workers; the inserted code makes no request and holds no `fetch`, `XMLHttpRequest`, `import(`, `importScripts`, `new URL`, `console` or `postMessage`.
- Page budget: no change before a pick. After a pick, PDF.js's worker is 371,879 B by gzip -9 with its notices (prototype) against 379,243 B for `pdf.worker.min.mjs` today.
- WebAssembly: fetched when a file is picked, as now.
- Content Security Policy: unchanged; the guarded worker starts through `workerFromBlob` as now.
- Dependencies: none added or changed. The plugin uses `minify` from `vite`, the version Astro already brings.

## Open decisions and owner questions touched

- **"There is no fixed size limit"** (`SPEC.md` "Privacy, limits and security"): these are limits on PDF.js's work per page against hostile files, not on file size, like the decoding limits of 30 Nov and 1 Dec 2026. Outside drawings the reading bound grows with the file, so no file is refused for its size alone.
- **"Character maps for PDF to JPG and PNG"** and **"PDF.js's helper data is one fixed set"**: unchanged; the guard's signal uses the helper-data messages but asks for no data and is not counted as a refusal.
- **"Shared pieces in tool pull requests"**: the three `pageTooLargeAction` words ride along with the shared fix that needs them.

Questions for the owner, for the pull request:

1. **A changed PDF.js (blocks the build):** the site ships PDF.js's worker with these guards added (allowed by its Apache-2.0 licence, with a notice in the file and in `LICENSES.md`), rather than waiting for PDF.js to add limits. Default: yes. Asked on 2 Dec 2026, not yet answered; task 0.1 does not start until it is.
2. **The revised bounds (does not block):** the owner chose "Thumbnails and jobs" on bounds quoted as 256 MiB unpacked, 16,000,000 drawing units and 8 MiB of names. Stage 1 security showed that counting only operators and operands missed pictures, meshes, nested objects, long strings and page dictionaries, so the counts now sit in PDF.js's parser and picture and mesh code, and the reading bound is 20,000,000 (the dense vector test file now reaches 69% of it; at 16,000,000 it would reach 86%). A page past them still gets no thumbnail, is left by Crop PDF and stops PDF to JPG and PNG and PDF to text. Default: keep the revised bounds.
3. **Crop PDF when opening passes a bound (does not block):** every page of that run of up to 2,000 pages is left as it is, giving "No pages were cropped." when none is cut, rather than failing the job. Default: keep.

## Decided by the owner (2 Dec 2026, stage 1)

- **What the cap reaches: "Thumbnails and jobs".** The bounds (asked as 256 MiB unpacked, 16,000,000 drawing units with 500 per form drawn, 8 MiB of field-name units, per page drawn; revised after stage 1, question 2) apply to thumbnails, PDF to JPG and PNG, PDF to text and Crop PDF: thumbnails show no picture, the two conversions stop with `page-too-large` naming the page, Crop PDF leaves that page uncut.
- **Order: "Box drawing next".** After this change comes the drawing of several-line, comb, centred and right-aligned boxes; `fix-field-drawing-reads` waits until after it.
- **A modified PDF.js worker: "Yes, modify it"** (asked again on 2 Dec 2026). The site may ship PDF.js's worker with our limits added at build time, with notices in the file and `LICENSES.md`, accepting that each PDF.js upgrade needs the insertions re-checked. This no longer blocks the build.
- **Order: "Yes, build it now"** (2 Dec 2026): the box drawing may be built and merged before this change if this change is still waiting.
