# Tasks

## 1. Registry

- [ ] 1.1 No registry entry changes (a shared fix, not a tool). Verify: `git diff --stat` touches no file under `src/tools/` and no registry words; the registry test passes.

## 2. Engine

- [ ] 2.1 `picture.ts`: `walkPng` refuses a chunk typed IHDR after the first, before IEND (design decision 5). Export what `png-image.ts` needs from the walk as a type. Re-export the step. Verify: a unit test with a second IHDR gives `damaged` from `readPicture`, `pngDataFits`, `pngForPdf` and `pictureOutcome`, and every picture fixture reads as before.
- [ ] 2.2 `png-image.ts` (new, imported only by `picture.ts`): `PngJob` (the pdf-lib packing budget of 32 MiB, the picture work budget in units, `OverBudget` named as WebP and TIFF to PDF's), and `pngUnits(file)` from headers (decision 4). Verify: unit tests on each colour type, depth, interlace and `tRNS` give the formula's units; a test pins 32 MiB to `pack.ts`'s base.
- [ ] 2.3 `png-image.ts`: the passed-through path, with the four strict checks of decision 2 and palette padding (decision 1); any doubt, or no `inflateStream`, goes to the decode path and charges the difference. Verify: unit tests for each check failing (a wrong Adler-32, junk after the stream, a short stream, a filter byte of 5, a preset dictionary, a PLTE not whole or too long, and any other fault the build finds that fflate reads but strict zlib refuses) fall back and decode; a plain fixture passes through.
- [ ] 2.4 `png-image.ts`: the decode path. `PngEmbedder.for(pngForPdf(file))`; pdf-lib's `embedIntoContext` when the picture fits the pdf-lib budget, behind the fixed comment the guard looks for; otherwise `zlibDeflate` (no grant) into pdf-lib's dictionaries (decision 1). Verify: unit tests that a decoded picture within the budget is byte for byte `main`'s, and one past it decodes to the same pixels with the same dictionary keys.
- [ ] 2.5 `picture-pages.ts` (`addPicturePage`): the PNG branch through the step, with the profile on an RGB image or on the `/Indexed` base (decision 7). Verify: `profile.png` and a palette PNG with a P3 `iCCP` give `/ICCBased` in the right place.
- [ ] 2.6 `images-to-pdf.ts`: one `PngJob` from the job's input size, every file counted before the first page (`OverBudget` past it), and `inflateStream`'s `start` passed. Verify: the over-budget timed test of 3.4.
- [ ] 2.7 `sign-pdf.ts` (`pictureParts`): the PNG branch through the step on its scratch context. `pdfLibWork`, words and outcomes are unchanged. Verify: the `sign-pdf` unit tests pass unchanged apart from listed output pins, and the bound proof test of decision 4 (largest `pdfLibWork` picture of each colour type never reaches the units limit).
- [ ] 2.8 `webp-tiff-to-pdf.ts`: `cost` for PNG and JPG inputs when read (decision 8), the job's own check including them, and a `PngJob` for its pictures. Verify: unit tests that each input's cost matches the formula, and that a crafted PNG set past the budget is `over` in `overSharedBudget`.

## 3. Engine unit tests

- [ ] 3.1 The guards of design decision 9 (scanner, each with a positive control) and the capture test over the three engines on every picture fixture and crafted shape.
- [ ] 3.2 The pdf-lib field-shape pin (decision 1) on every picture fixture.
- [ ] 3.3 Measure ms per MiB for pdf-lib's packing, and ms per unit for each path, on every crafted shape (two-valued rows in grey, RGB and RGBA; 1-bit palette with `tRNS`; zeros; two letters at random; photo-like). Set the budget's base and growth (decision 4), and record the figures and the chosen numbers in `record.md`.
- [ ] 3.4 The timed tests of decision 10, one file a shape, each shown failing first against `main` (or recorded as a bound only), with times recorded.
- [ ] 3.5 Run every picture engine on every file in `tests/fixtures/` that it takes (`pictures/`, `item-pictures/`, `webp-tiff/`, and the PDF fixtures for Sign PDF) and compare with `main`. List every differing output with its size before and after. Run `qpdf --check` and the strict Flate reader on every PDF. Compare every passed-through image pixel for pixel with pdf-lib's decoding. Apply the stop rules (decision 10).
- [ ] 3.6 The ordinary sets of decision 10 in Image to PDF: none refused, each under 30 s in Node, sizes recorded. Apply the stop rules.
- [ ] 3.7 Update the output pins that move in `images-to-pdf.test.ts`, `sign-pdf.test.ts` and `webp-tiff-to-pdf.test.ts`, naming each in the record. Run `npm test` in full and record its time.

## 4. Worker wiring

- [ ] 4.1 `scripts/check-worker.mjs`: the rules of decision 9. Then `npm run build`, `npm run build:all`, `npm run build:harness`, `npm run check:worker` and `npm run weigh`. Verify: no built file added; `picture-*.js`'s gzip growth recorded against the 2.5 KB stop rule.

## 5. Page and page text

- [ ] 5.1 `src/content/tools/png-to-pdf.md`: the paragraph of decision 11, marked as a draft for the owner's text review. Verify: `page-text-length.test.ts` passes (500 words or under), and no other page's words change.

## 6. End-to-end tests

- [ ] 6.1 The Image to PDF, Sign PDF and WebP and TIFF to PDF e2e specs (published projects and `all-*`), `-- --trace off`. Add one Image to PDF test that a job past the picture work budget shows the over-budget sentence at once and keeps the list.

## 7. No-upload test

- [ ] 7.1 The no-upload and uniform-requests tests for `/jpg-to-pdf`, `/png-to-pdf`, `/image-to-pdf` and `/sign-pdf`, and `/webp-to-pdf` and `/tiff-to-pdf` in the full build. Verify: they pass with request lists unchanged.

## 8. Screenshots

- [ ] 8.1 `/png-to-pdf` at 360 px and 1280 px, for the pull request. Verify: the changed paragraph shows, and nothing from "Banned patterns" appears.

## 9. Licences and checks

- [ ] 9.1 No new dependency, so no `LICENSES.md` line. Verify: `package.json` and the lockfile are unchanged.
- [ ] 9.2 Run `npm run lint`, `npm run check`, `npm run check:csp`, `npm run check:seo`, `npm run check:base` and `npm run spec`. Verify: all pass.

## 10. Review

- [ ] 10.1 Run the review panel (stage 2) and settle its findings, recording each decision under the design's Build decisions.

## Workflow follow-up

- At archive: CLAUDE.md entry 71. It carries:
  - `bound-object-streams`, which still blocks launch;
  - `add-edit-pdf-images` must put pictures in through the shared step;
  - the design's "Left for later" list;
  - the `/png-to-pdf` sentence for the text review in issue #7;
  - the hand checks of passed-through images in Acrobat Reader, Preview, Chrome, Firefox and Safari, in issue #7.
