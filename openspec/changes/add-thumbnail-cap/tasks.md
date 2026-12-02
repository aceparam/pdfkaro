# Tasks

A shared fix, not a new tool: no new registry entry, page text or component. Run Vitest one file at a time with `--maxWorkers=2`; never run a build while an end-to-end spec runs (`CLAUDE.md` entry 25). Crafted files are built in the tests and never committed.

## 0. Order

- [ ] 0.1 Start only after `fix-flatten-full-names` (PR #56) is merged and archived; rebase this branch on that `main`. Verify `git merge-base --is-ancestor <PR #56 merge commit> HEAD` and that `openspec/changes/archive/` holds `fix-flatten-full-names`. Every "before" figure and output in tasks 2.2, 3.4, 4.3 and 6.1 is taken on that `main`.

## 1. Registry entry

- [ ] 1.1 In `src/tools/registry.ts`, give `pdf-to-images` and `pdf-to-text` `pageTooLargeAction: 'convert'` (design decision 7). Widen the rule in `tests/unit/registry.test.ts` from engines whose source names `PageTooLarge` to also engines that call the drawing step's `draw` or `text`, and check `crop-pdf` needs none. Verify the registry test fails before the two words are added and passes after; `git diff main -- src/content/` is empty.

## 2. Failing first

- [ ] 2.1 Add `tests/unit/pdfjs-bombs.ts` (its own PDF writer, no Node module paths, so `tests/e2e/` can use it; deflating through a streaming deflater so 1 GiB is never held): a page drawing that unpacks to `n` bytes; the same as a widget's own drawing; a picture of `w` × `h` RGB whose data unpacks to `n`; `n` widgets under a parent whose `/T` is `units` long; the same parent in `/Fields` with a link as the page's only annotation (the document-wide field walk alone); a sampled function of `s` × `s`; one small unfiltered form drawn `k` times; `n` bytes of `0 0 m`; `f` forms of `n` bytes; and a three-page file whose page 2 holds any one of these. Verify each opens in qpdf and in PDF.js.
- [ ] 2.2 Before any other change, add failing tests in `tests/unit/thumbnail-cap.test.ts` against the drawing step: for each crafted shape of proposal "Why" (1 GiB drawing, 1 GiB field drawing, 200 and 800 widgets under a 1 MiB `/T`, the field walk alone, the 12,000² function, a form drawn 1,000,000 times, 64 MiB of `0 0 m`), `render` rejects, `draw` rejects with `PageTooLarge` naming page 1 and `measure` gives `unsafe`, each within 5 s of wall time; `text` rejects the same way for the shapes a text reading reaches (the 1 GiB drawing, the form drawn a million times, 64 MiB of `0 0 m`) and reads the others as today; the 1 GiB picture's thumbnail is pixel for pixel today's, drawn within 1 s. Verify each fails on the current code (today every drawing succeeds, after 3 to 225 s), and record each shape's time and Node peak on `main` with a separate measuring script, never in the suite.

## 3. The guard and the drawing step

- [ ] 3.1 Write `scripts/pdfjs-guard.mjs`: `guardPdfjsWorker(source, bounds)` and `defaultBounds` (`unpacked` 268,435,456; `drawingUnits` 16,000,000; `formUnits` 500; `nameUnits` 8,388,608), each place an exact text that must match once, else a thrown error naming it (design decisions 1 to 6), plus the changed-file notice. Add `tests/unit/pdfjs-guard.test.ts`: every place is found once in `pdfjs-dist/build/pdf.worker.mjs` and `legacy/build/pdf.worker.mjs`; a source missing any one place throws naming it; the output imports as a module and exports `WorkerMessageHandler`; the version pinned in `package.json` is the one the places were written for. Verify the test passes.
- [ ] 3.2 Add a Vitest setup file (`tests/unit/setup-pdfjs.ts`, in `vitest.config.ts`) that writes the guarded legacy worker once per run under `node_modules/.cache/pdfkaro/`, imports it and sets `globalThis.pdfjsWorker`; a test checks that a crafted file is refused through the drawing step, so the guarded worker is the one in use. Verify the whole unit suite passes file by file with it, unchanged apart from task 2.2's tests.
- [ ] 3.3 In `src/engines/thumbnail.ts`: count `pdfkaroLimit` requests in `limited`, answered with an empty array and never counted in `refused`; `render` throws, `measure` gives `{ kind: 'unsafe' }` for that page only, `draw` and `text` throw an error named `PageTooLarge` carrying the page, opening closes the document and throws it with no page, each when `limited` rose during that step (design decision 7). Verify task 2.2's tests now pass; a three-page file with only page 2 past a bound gives thumbnails for pages 1 and 3, `unsafe` for page 2 only, and `draw` fails naming page 2.
- [ ] 3.4 Ordinary files unchanged: for every PDF in `tests/fixtures/` (password files with their passwords), every page up to 600, compare against `main` with the unguarded worker: thumbnails pixel for pixel, `draw` at PDF to JPG and PNG's settings byte for byte, `measure` results equal, `text` pieces equal; and no `limited` count anywhere. Record the largest counts per drawing in design "As built" (guard built with counting only, in a measuring script). Verify `thumbnail.test.ts`, `thumbnails.test.ts`, `multilingual.test.ts`, `crop-pdf.test.ts`, `pdf-to-images.test.ts` and `pdf-to-text*.test.ts` pass unchanged.
- [ ] 3.5 Each bound at its edge, with a guarded worker built in the test from `guardPdfjsWorker(source, small bounds)` in its own test file: unpacked, drawing units, form units and name units each drawn at exactly the bound and refused one past; the counts start afresh for each drawing (two pages each just under the bound both draw); the work between drawings (opening a file whose object stream unpacks past the bound) is counted on its own and fails opening with no page. Verify each case passes.
- [ ] 3.6 Measure, in a separate script and in Chromium, a JPEG 2000 picture and a JBIG2 picture whose own headers ask for 60,000 × 60,000 under a 100 × 100 dictionary, with the guard: time and peak. If either passes +500 MB, stop and update this change before going on; otherwise record the figures in "As built" and name them in the pull request.

## 4. Worker wiring and build

- [ ] 4.1 Add the Vite plugin to `astro.config.mjs` that guards `pdfjs-dist/build/pdf.worker.mjs`, and import it from `src/workers/tool.worker.ts` in place of `pdf.worker.min.mjs?url`, still started through `workerFromBlob`. Settle design decision 1's emission (bundled worker, or one minified asset) and record which in "As built". Verify `npm run build` gives exactly one PDF.js worker file holding PDF.js's licence notice and the changed-file notice, and `npm run dev` serves the guarded worker.
- [ ] 4.2 Extend `scripts/check-worker.mjs`: exactly one PDF.js worker file; it holds each guard's fixed text and both notices; the tool worker starts it; no unguarded copy of PDF.js's worker in `dist/`. Update `scripts/page-weight.mjs`'s entry for the new name. Verify `npm run check:worker`, `npm run check:csp` and `npm run weigh` pass, and that `check:worker` fails on a build with the plugin removed.
- [ ] 4.3 Record in "As built": PDF.js's worker size by gzip before and after, every page's weight (unchanged before a pick), and "most fetched after a pick". Verify `git diff main -- src/workers/messages.ts src/workers/worker-core.ts` is empty.

## 5. Pages and end-to-end

- [ ] 5.1 Add `tests/e2e/thumbnail-cap.spec.ts` at 360 and 1280, with files from `pdfjs-bombs.ts` built in the test: on `/merge-pdf` and `/flatten-pdf`, the 1 GiB drawing and the 800-widget file are listed, their thumbnails give no picture within 5 s, and the page keeps answering (the main button and Remove respond); on `/pdf-to-jpg` and `/pdf-to-text`, the three-page file with page 2 past the bound fails with "Page 2 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest." in the status announcement, focus as for any failure, keyboard reaching "Go back to your file"; on `/crop-pdf` it gives a file with pages 1 and 3 cut and page 2 as it was. Run it in Chromium and, in CI, Firefox. Verify it passes.
- [ ] 5.2 Measure the built site in Chromium: each crafted shape of proposal "Why" picked on `/merge-pdf`, the browser's peak over its baseline and the time to the empty thumbnail, before (on `main`) and after; and `vector.pdf` and the 110 MB file's first thumbnail before and after. Record them in "As built". If any shape passes +500 MB, stop and update this change.
- [ ] 5.3 Run `uniform-requests.spec.ts` with the new PDF.js worker name and `no-upload.spec.ts`, unchanged otherwise: the same files fetched after a pick on every PDF page, whatever the file, the crafted files included, and no request carrying anything from a file. Verify both pass.
- [ ] 5.4 Screenshots of `/pdf-to-jpg` and `/pdf-to-text` showing the page-too-large failure at 360 and 1280, light and dark. Check them against "Banned patterns" in `SPEC.md`; no other page changes.

## 6. Every fixture

- [ ] 6.1 Run Crop PDF, PDF to JPG, PDF to PNG and PDF to text on every file in `tests/fixtures/` before (on `main`) and after; outputs byte for byte the same (Crop apart from the trailer `/ID`), failures the same. Record the outcome table in "As built". Verify the existing fixture loops pass unchanged.

## 7. Licences

- [ ] 7.1 Update the `pdfjs-dist` line in `LICENSES.md`: the worker is shipped with PDFkaro's guards added at build time by `scripts/pdfjs-guard.mjs`, and the file says so (Apache-2.0 §4(b)). No dependency is added or changed: verify `git diff main -- package.json package-lock.json` is empty.

## 8. Checks

- [ ] 8.1 Run `npm run lint`, `npm run check`, `npm test` (file by file as above), `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, then `npm run e2e -- --trace off` with nothing building, and `npm run spec`. All pass, with no test skipped, disabled or loosened.
- [ ] 8.2 Write the `CLAUDE.md` "Where the project stands" line for this change once merged: item 2 of `add-fill-pdf-form` "Left for later" is done for PDF.js; `fix-field-drawing-reads` is next, then the box drawing. Do not edit archived changes.

## 9. Review

- [ ] 9.1 Run the review panel, stage 2 (`review-panel` skill), settle every must-fix finding with failing-first tests, and put the verdicts and the two owner questions (proposal; default keep, not blocking) in the pull request description.
