# Tasks

## 1. Registry

- [ ] 1.1 `src/tools/registry.ts`: Image to PDF's `tooLarge` words (`row` "Too large to convert", `work` "would take this tool past what it can convert in one go.", `workAloneAdvice` "Save a copy with fewer pixels, and add the copy."); the `tooLarge` type's page, pixel and shared-budget members become optional (design decision 11). No other registry words change. Verify: the registry test passes, still requires WebP and TIFF to PDF's full words, and requires `tooLarge` words exactly where the engine declares `'too-large'`.

## 2. Engine

- [ ] 2.1 `picture.ts`: `walkPng` calls a PNG damaged for a second IHDR, a second PLTE, a second tRNS, a PLTE or tRNS after the first IDAT, or IDAT chunks that are not consecutive, each before IEND (design decision 5). Export what `png-image.ts` needs from the walk as a type. Re-export the step, with a comment saying why it must have no other importer (decision 6). Verify: unit tests give each shape `damaged` from `readPicture`, `pngDataFits`, `pngForPdf` and `pictureOutcome`; every picture fixture reads as before.
- [ ] 2.2 `png-image.ts` (new, imported only by `picture.ts`, pdf-lib as types only): `pngHeader(file)` (path, unpacked size, pixels, channels, profile's most inflated size), `PngJob` (the pdf-lib packing budget of 32 MiB, the picture work budget in units), `pngUnits`, and the shared `OverBudget` (decision 4). Verify: unit tests on each colour type, depth, interlace, `tRNS` and profile give the formula's units; a test pins 32 MiB to `pack.ts`'s base.
- [ ] 2.3 `png-image.ts`: the passed-through path, with the checks of decision 2: our own count of where the deflate data ends (fflate's pinned `Inflate` state), the strict decompressor through the unchanged copy of `unpack` with row and Adler-32 checks in `take`, no output kept; palette padding and hex palette (decision 1). Any doubt, or no `start`, goes to the decode path and charges the difference. Verify: unit tests for each failure (a wrong Adler-32; junk of 1, 4 and 5 bytes after the stream; the Adler-32 written again after junk; a short stream; a filter byte of 5; a preset dictionary; a PLTE not whole or too long; any other fault the build finds that fflate reads but strict zlib refuses) fall back and decode; a plain fixture passes through; the fflate pin test covers the `Inflate` state read.
- [ ] 2.4 `png-image.ts`: the decode path. `lib.PngEmbedder.for(pngForPdf(file))`; pdf-lib's `embedIntoContext` when the picture fits the pdf-lib budget, behind the fixed comment the guard looks for; otherwise `zlibDeflate` (no grant) into pdf-lib's dictionaries built with `context.obj` and `PDFRawStream.of` (decision 1). Verify: unit tests that a decoded picture within the budget is byte for byte `main`'s, and one past it decodes to the same pixels with the same dictionary keys.
- [ ] 2.5 `picture-pages.ts` (`addPicturePage`): the PNG branch through the step `(context, file, { lib, fflate, start, job })`, with the profile on an RGB image or on the `/Indexed` base; every profile, PNG or JPG, packed by `zlibDeflate` at level 1 (decision 7). Verify: `profile.png` and a palette PNG with a P3 `iCCP` give `/ICCBased` in the right place; `p3.jpg` keeps its profile; no `flateStream` call is made for a profile.
- [ ] 2.6 `images-to-pdf.ts`: `outcomes` declares `'too-large'`; `inspect` checks the file's own units against its lone limit before `pngDataFits` and gives `too-large`/`work` past it; the job makes one `PngJob` from the input size, counts every file before any inflate, check or decode (`OverBudget` past it), and passes `start` from its unchanged copy of `inflateFrom`. Verify: the header-bomb reading test (under 100 ms, failing first against `main`); a test that an over-budget set throws `OverBudget` with `pngDataFits`, the strict check and `PngEmbedder.for` never called; a test that reading gives only reason `work`.
- [ ] 2.7 `sign-pdf.ts` (`pictureParts`): the PNG branch through the step on its scratch context. `pdfLibWork` (now read from `pngHeader`), words and outcomes are unchanged. Verify: the `sign-pdf` unit tests pass unchanged apart from listed output pins, and the proof test of decision 4: on the largest picture `pdfLibWork` allows in each colour type and depth, the job never throws `OverBudget` (a stop rule).
- [ ] 2.8 `webp-tiff-to-pdf.ts`: `cost` for PNG and JPG inputs from `pngHeader` (decision 8), checked against the budget before `pngDataFits`; the job's own check including them; a `PngJob` for its pictures; its private `OverBudget` removed for the shared one. Verify: unit tests that each input's cost matches the formula, that a crafted PNG past the budget is `too-large` at reading with nothing inflated, and that a crafted set past the budget is `over` in `overSharedBudget`.
- [ ] 2.9 `src/widget/failures.ts`: the over-budget failure names the file when one file is listed and the tool has `tooLarge` words ("<name> would take this tool past what it can convert in one go. Save a copy with fewer pixels, and add the copy."); `tooLargeNotice` falls back to the shared words for a reason with no words. Update the comments at `src/widget/state.ts:76` and `src/workers/worker-core.ts:93` to name the shared `OverBudget` and both tools. Verify: unit tests of both sentences and the fallback.

## 3. Engine unit tests

- [ ] 3.1 The guards of design decision 9 (scanner, each with a positive control, including `flateStream(` and the pdf-lib type-only import) and the capture test over the three engines on every picture fixture and crafted shape, wrapping `PngEmbedder.for`, `embedIntoContext` and `PDFContext.prototype.flateStream` for the whole job.
- [ ] 3.2 The pdf-lib field-shape pin (`image.rgbChannel`, `image.alphaChannel`, decision 1) on every picture fixture. The body comparison of the `unpack` and `inflateFrom` copies, and both `unpack`s run on the same inputs, including output past 128 KiB (decision 2).
- [ ] 3.3 Measure ms per MiB for pdf-lib's packing, and ms per unit for each path, on every crafted shape (two-valued rows in grey, RGB and RGBA; 1-bit palette with `tRNS`; grey with `tRNS`; zeros; two letters at random; photo-like) and on the ordinary sets. Confirm or move the base (640 MiB) and growth (48 a byte) of decision 4 only within its hard stop rules, and record figures and chosen numbers in `record.md`. If no figures hold both the crafted time bound and every ordinary set with 15% to spare, stop: the change goes back to planning.
- [ ] 3.4 The timed tests of decision 10, one file a shape, each shown failing first against `main` (or recorded as a bound only), with times recorded.
- [ ] 3.5 Run every picture engine on every file in `tests/fixtures/` that it takes (`pictures/`, `item-pictures/`, `webp-tiff/`), and Sign PDF on every PDF fixture with each PNG signature, passed-through ones included, and compare with `main`. List every differing output with its size before and after, profile streams included. Run `qpdf --check` and the strict Flate reader on every PDF, Sign PDF's included. Compare every passed-through image pixel for pixel with pdf-lib's decoding. Add the palette fixture whose palette holds `(`, `)`, `\`, CR and LF, and check it the same way. Apply the stop rules (decision 10).
- [ ] 3.6 The ordinary sets of decision 10 in Image to PDF: none refused, each with at least 15% of its limit to spare, each under 30 s in Node, units and sizes recorded. Apply the stop rules.
- [ ] 3.7 Update the output pins that move in `images-to-pdf.test.ts`, `sign-pdf.test.ts` and `webp-tiff-to-pdf.test.ts`, naming each in the record. Run `npm test` in full and record its time.

## 4. Worker wiring

- [ ] 4.1 `scripts/check-worker.mjs`: the rules of decision 9, including that `picture-*.js` imports only `zlib-*.js`. Then `npm run build`, `npm run build:all`, `npm run build:harness`, `npm run check:worker` and `npm run weigh`. Verify: no built file added; `picture-*.js`'s gzip growth (from 4,106 B) recorded against the 2.5 KB stop rule; `weigh`'s most fetched after a pick recorded.

## 5. Page and page text

- [ ] 5.1 `src/content/tools/png-to-pdf.md`: the two answers of decision 11 ("Why is the PDF bigger than my PNG files?" and the first sentence of "Is there a limit on size?"), marked as drafts for the owner's text review. Verify: `page-text-length.test.ts` passes (about 445 words, 500 or under), and no other page's words change.

## 6. End-to-end tests

- [ ] 6.1 The Image to PDF, Sign PDF and WebP and TIFF to PDF e2e specs (published projects and `all-*`), `-- --trace off`. Add Image to PDF tests (decision 10, "End to end"): a job past the picture work budget with several files listed, and with one file listed, each showing its sentence at once; in each, the failure heading takes focus, the sentence is announced, "Go back to your files" (or "file") returns the same list in the same order, and the main button works again; a lone file past its budget refused when read, its row "Too large to convert", its words announced and "Leave this file out" (or "Choose another file") offered. Add a test, in Chromium and Firefox, that a plain PNG with junk after its stream falls back to decoding and gives a PDF whose Flate streams read strictly, and that the `unpack` copies agree past 128 KiB.

## 7. No-upload test

- [ ] 7.1 The no-upload and uniform-requests tests for `/jpg-to-pdf`, `/png-to-pdf`, `/image-to-pdf` and `/sign-pdf`, and `/webp-to-pdf` and `/tiff-to-pdf` in the full build. Verify: they pass with request lists unchanged.

## 8. Screenshots

- [ ] 8.1 Screenshots at 360 px and 1280 px, light and dark, saved in the scratchpad and attached to the pull request: `/png-to-pdf` with the changed answers; the over-budget failure with several files and with one file; and the one-file reading refusal row. Verify: the changed answers show, the sentences wrap cleanly at 360 px, and nothing from "Banned patterns" appears.

## 9. Licences and checks

- [ ] 9.1 No new dependency, so no `LICENSES.md` line. Verify: `package.json` and the lockfile are unchanged.
- [ ] 9.2 Run `npm run lint`, `npm run check`, `npm run check:csp`, `npm run check:seo`, `npm run check:base` and `npm run spec`. Verify: all pass.

## 10. Review

- [ ] 10.1 Run the review panel (stage 2) and settle its findings, recording each decision under the design's Build decisions.

## Workflow follow-up

- At archive: CLAUDE.md entry 71. It carries:
  - Image to PDF's picture work budget as a lasting agent decision under "The agent decides and ships", with the figures chosen at task 3.3 (units, base and growth), the reading refusal of a lone file, and that it departs from `SPEC.md`'s "There is no fixed size limit" as a limit on work, not file size, and that its too-large words give no limit or size, departing from the Too large row for the same reason;
  - the same budget as a Known problems candidate for the owner (a very large picture, or a set of them, can be refused);
  - `bound-object-streams`, which still blocks launch;
  - `add-edit-pdf-images` must put pictures in through the shared step;
  - the design's "Left for later" list;
  - the two `/png-to-pdf` answers for the text review in issue #7, with the note that many screenshots carry an alpha channel, so even "Many PNGs" may overstate;
  - WebP and TIFF to PDF's scanning-app advice on a PNG past its budget, for its text review in issue #7;
  - the hand checks in issue #7: passed-through images in Acrobat Reader, Preview, Chrome, Firefox and Safari; and in Safari and iOS Safari, that a plain PNG with junk after its stream falls back to decoding.
