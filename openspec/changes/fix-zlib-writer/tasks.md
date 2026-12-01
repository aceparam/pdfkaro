# Tasks

A fix to shared engine code, not a tool: no registry entry, page, page text, component or dependency, and no screenshots, because nothing on a page changes (as `add-content-reader`). Run vitest one file at a time with `--maxWorkers=2`; never run a build while an end-to-end spec runs (`CLAUDE.md` entry 25).

## 1. Registry entry

- [ ] 1.1 Confirm no registry change is needed: no tool, page or option is added. Verify `git diff main -- src/tools/ src/content/ src/components/ src/pages/` is empty at the end of the work.

## 2. Failing first, through each real caller

- [ ] 2.1 Add `tests/unit/strict-flate.ts`: every `/FlateDecode` stream of a PDF (pdf-lib, object streams included) inflated by Node's zlib, giving the count and the first refusal; and a PNG's joined `IDAT` data inflated the same way and compared with its rows. Unit-test the helper on a stream made faulty on purpose (fflate 0.8.3's streaming `Deflate` at level 9 on seeded two-valued data, as design "Measured fault rates") and on a good one. Verify `npx vitest run tests/unit/strict-flate.test.ts --maxWorkers=2` passes.
- [ ] 2.2 Before any engine change, add failing tests through the real callers, each seeded and inflating every output with the helper: WebP and TIFF to PDF on `webp-tiff/rgba-associated.tif` and on 30 seeded black-and-white TIFFs, RGBA TIFFs with a two-value alpha, black-and-white lossless WebPs and WebPs with a two-value alpha (made in the test, or by `tests/fixtures/make-webp-tiff.py` only if Skia cannot write them); Compress PDF on 30 seeded PDFs of an 834 by 834 black-and-white scan in 2-pixel blocks, stored without compression, on a 200-point page; Compress to a target size at 100 KB on 30 seeded 1668 by 1668 scans in 4-pixel blocks; Grayscale PDF on drawing instructions with binary text codes and a black-and-white inline picture; the writer's planned callers alone (`zlibDeflate` at level 9, a level-6 band writer as `deflateBands` uses it, a level-1 PNG). Verify each fails on the current code for the reason measured in the design (Node's zlib "invalid distance too far back", or "qpdf could not write the new file (exit 2).") except Grayscale PDF's, which passes and stays as a guard, and record the counts in design "Measured fault rates" if they differ.

## 3. The engine: one shared writer

- [ ] 3.1 Write `ZlibWriter` in `src/engines/zlib.ts` as design decision 3 gives it (trying, confirmed, fallen back, end; input copied only if the check is still open when `push` returns; the fallback gathering a full 32 KiB before giving fflate its dictionary; header by level; rolling `Adler32`; the fixed sentence "A zlib stream was given more data after its end."); widen `DeflateClass`'s level to `1 | 6 | 9`; rebuild `zlibDeflate(data, fflate)` on it with 1 MiB pushes; remove the private `adler32` if nothing else uses it. Add the writer's tests to `tests/unit/zlib.test.ts` (design decision 6, "The writer"): 300 seeds of two-valued data at levels 1, 6 and 9 and every push size strictly readable and equal to the input; byte-identical to fflate's own output with header and Adler-32 when it did not fault; a fault found before 32 KiB came gives a full 32 KiB stored block; empty data; no piece handed on before confirmation (a counting `ondata`); a push after the end; the fixed sentence; and the version pin on `fflate` 0.8.3 with its message. Verify `npx vitest run tests/unit/zlib.test.ts --maxWorkers=2` passes.
- [ ] 3.2 Move `deflateBands` (`src/engines/tools/webp-tiff-to-pdf.ts`) onto the writer at level 6, taking fflate, with its own Adler-32 and the `Level6` cast removed and `OutputLimit` counted on every piece; change WebP and TIFF to PDF's `zlibDeflate` calls to pass `writer.fflate`. Change the `deflateBands` tests to the new argument. Verify `npx vitest run tests/unit/webp-tiff-to-pdf.test.ts --maxWorkers=2` and task 2.2's WebP and TIFF tests pass.
- [ ] 3.3 Move `PngWriter` (`src/engines/png.ts`) onto the writer at level 1: its stored-block code, `first` flag, header framing and `windowBytes` export removed, each piece one `IDAT`; `PngWriter` and `faxPng` take fflate; `extract-images.ts` passes it. Change `tests/unit/png.test.ts`' constructor lines (its strict test of 300 small pictures stays, now through the shared writer). Verify `npx vitest run tests/unit/png.test.ts --maxWorkers=2` and `extract-images.test.ts`, `extract-images-fixtures.test.ts` and `extract-images-hostile.test.ts` pass, and that every extracted PNG over the fixtures holds the same samples as before (decode both with Node's zlib in a scratch script; record the size change, about −31% in the design).
- [ ] 3.4 Change `encodeLossless(decoded, size, fflate)` in `src/engines/shrink.ts`, `compress-to-target.ts`'s `lossless.encode` calls, `grayscale-pdf.ts`'s call (`{ Inflate, Deflate }`), and `tests/unit/target-helpers.ts`' stand-in. Verify the Compress PDF, Compress to a target size and Grayscale PDF unit test files pass one at a time, and task 2.2's tests now all pass.
- [ ] 3.5 Add the "One writer" test (spec): no file under `src/engines/` but `zlib.ts` makes fflate's `Deflate` or writes an Adler-32 after deflated data (Repair PDF's constant empty stream named as the one exception). Verify it passes, and fails when a scratch copy of the old `deflateBands` is put back.

## 4. Engine checks over every fixture, and measurements

- [ ] 4.1 Add the strict helper to every fixture loop of Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images (PDF streams, PNG `IDAT` data, PNGs inside zips). Verify each file passes alone, and that the WebP and TIFF loop fails on `rgba-associated.tif` with the writer change reverted in a scratch copy.
- [ ] 4.2 Run each of the five tools on every file in `tests/fixtures/` (Compress to a target size at all five targets; `password.pdf` and `compress-password.pdf` with `open-sesame`) on `main` and on this branch with a scratch script, comparing outputs byte for byte (encrypted outputs after decrypting, the trailer `/ID` aside) and inflating every stream strictly. Verify only `rgba-associated.tif`'s output and Extract images' PNGs differ, as design decisions 1 and 4 say; record the counts and sizes in the pull request. Then measure on `main` and this branch, against the figures `CLAUDE.md` records: Compress PDF and Compress to a target size (100 KB) on `make-large.mjs --lossless` and `--hostile-lossless`; Grayscale PDF on `--vector` (time and Node maxRSS against the 1.19 GB ceiling) and on `make-many-pages.mjs`' 120,000 pages; WebP and TIFF to PDF on its largest lossless page (256 MiB) and the 2 GiB Deflate budget file (`add-heic-webp-tiff-to-pdf`'s measuring scripts); Extract images on `--lossless`. Record before and after in design decision 9; stop and update the design if any time grows by more than 10% or any peak by more than 16 MiB.

## 5. Worker wiring and built files

- [ ] 5.1 Confirm `src/workers/` needs no change (every engine already gets fflate's `Inflate` and `Deflate`). Add the writer's fixed sentence to `zlib.ts`'s entry in `scripts/check-worker.mjs`, and name WebP and TIFF to PDF in `scripts/page-weight.mjs`' `zlib` description if the build shows it imports `zlib-*.js`. Verify `npm run lint`, `npm run check`, `npm run build`, `npm run weigh` and `npm run check:worker` pass; record `zlib-*.js`'s size, the list of built files importing it (the same seven as before) and the most fetched after a pick in the pull request.

## 6. Page and page text

- [ ] 6.1 None: no page, page text, words or Privacy draft sentence changes (the fix changes no request and nothing a visitor reads). Verify `git diff main -- src/content/ src/pages/ src/tools/` is empty.

## 7. End-to-end test

- [ ] 7.1 In `tests/e2e/webp-tiff-to-pdf.spec.ts`, convert `rgba-associated.tif` on `/tiff-to-pdf` at 360px and 1280px, download, and inflate every `/FlateDecode` stream with Node's zlib. Verify it fails on a build of `main` and passes on this branch (`npm run build`, then `npm run e2e -- tests/e2e/webp-tiff-to-pdf.spec.ts --trace off`).

## 8. No-upload tests

- [ ] 8.1 Run the existing no-upload tests of Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images, and `tests/e2e/uniform-requests.spec.ts`, unchanged. Verify they pass with the same file lists.

## 9. Screenshots

- [ ] 9.1 None: no page changes. Say so in the pull request.

## 10. Fixtures

- [ ] 10.1 Record the fixture outcomes of task 4.2 in `tests/fixtures/README.md` where it states sizes or outcomes for these tools (only `rgba-associated.tif`'s WebP and TIFF to PDF output and Extract images' PNG sizes can change). Verify the README matches the scratch run.

## 11. Dependencies

- [ ] 11.1 None: no dependency is added or changed; `fflate` stays at 0.8.3. Verify `git diff main -- package.json package-lock.json LICENSES.md` is empty.

## 12. Checks and review

- [ ] 12.1 Run `npm run lint`, `npm run check`, `npm test` (one file at a time, `--maxWorkers=2`, if memory is short), `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off` and `npm run spec`. Verify all pass, with nothing skipped or loosened.
- [ ] 12.2 Add the hand checks to issue #7: the outputs of Compress PDF, Compress to a target size, Grayscale PDF and WebP and TIFF to PDF on `rgba-associated.tif`, a black-and-white scan and a fixture each, and an Extract images PNG, reopened in Adobe Reader, macOS Preview, Firefox and Chrome; and `rgba-associated.tif`'s output from `main` opened in the same four, to record which readers refused it. Verify the issue lists them.
- [ ] 12.3 Run the review panel, stage 2 (`.claude/skills/review-panel/SKILL.md`), resolve every must-fix finding with a failing test first where it is a bug, and put the verdicts and owner question F1 in the pull request description.

## Workflow follow-up

- After merge: archive with `/opsx:archive`, and add an entry to "Where the project stands" in `CLAUDE.md` (the writer, the measured rates, the files that changed, issue #7's checks, owner question F1); remove "the fflate streaming-Deflate fault" from entry 39's "Left for later".
- Owner question F1 under "Questions waiting for the owner" in `CLAUDE.md`, with its default.
