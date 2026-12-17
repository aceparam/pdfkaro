# Tasks

This is a shared fix to how every PDF tool reads and writes a file. There is no registry entry, tool engine, page text, dependency or `LICENSES.md` line. No page changes, so no screenshots are taken; task 6.3 checks that the built pages before a pick are unchanged. The tests of section 2 are written first and seen failing against `main` before the step they cover is called done.

## 1. The steps

- [ ] 1.1 `checkWritten(qpdf, path, passwordArgs = [])` in `src/engines/qpdf.ts` (design decision 1); replace the ten in-job `--check` calls (`writePages`, `writeTurned`, `writePageUpdate`, `writeUpdate`, Split's parts, Protect's two, Remove a password's, Repair's two), each judged as before.
- [ ] 1.2 `--remove-unreferenced-resources=no` on Merge PDF's write and on `writePages` when Reorder calls it; `pruneMode(tools, plain)` in `src/engines/page-resources.ts` (decision 2) and its use in Split's parts and `keepPages` (Extract, Delete); `writePages` takes the mode.
- [ ] 1.3 Move `rawBatches` and `readRawStreams` into `qpdf-dicts.ts`, re-exported from `qpdf-json.ts` (callers unchanged).
- [ ] 1.4 `recodedProblem` in `src/engines/recoded.ts` (decision 3): the streams, the quick pass, the measure (A85, AHx, RunLength and LZW lengths, Flate through `InflateStart`), the budget; `readPdf` runs it after `filterProblem` and gives `unsupported`, `too-many-parts`, tree `'recoded'`; Repair PDF's reading turns it away as it does every too-many-parts reading.
- [ ] 1.5 Repair PDF (decision 4): `qpdfReads` on the structural check giving `'clean'`; the job gives no file for a clean file whose plain copy finished with exit 0 and whose sweep and tree changed nothing; the final check is the structural one.
- [ ] 1.6 Protect and Remove a password on the structural check (decision 5).

## 2. Unit tests (written first)

- [ ] 2.1 A builder for the crafted shapes: pages naming one large stream many times, shared or own `/Resources`, forms, one-item Flate arrays, LZW and RunLength streams, a corrupt `/DCTDecode`.
- [ ] 2.2 Every writing engine run straight on the repeated-drawing file: under 5 s and 200 MB more each in Node (fails on `main` by its final check). Its output passes real `qpdf --check`.
- [ ] 2.3 `checkWritten` against `qpdf --check` on every fixture, with and without its password: same exit codes. Corrupt JPG data passes the structural check and fails `--check`.
- [ ] 2.4 `pruneMode`: `auto` with no sharing; `auto` within the budget and the four-font part holding one font; `no` past the budget, on a form chain past 64 levels, on a listing past its cap and on a non-Flate drawing; inherited resources count as sharing. Split, Extract and Delete on the shared repeated file under 5 s (fails on `main`). Shapes qpdf's `auto` treats as not shared (own direct resources, shared `/Font` sub-dictionary only, shared annotation appearance resources) stay fast with `auto`, timed against a same-run reference.
- [ ] 2.5 `recodedProblem`: each step's length counter against a real decode on seeded data (A85, AHx, RunLength, LZW with and without `/EarlyChange 0`, Flate); the quick pass makes no qpdf call; the budget exactly; damaged data; the one-item Flate array file turned away by every reading within 5 s (fails on `main`: it reads as ready); an LZW file at 40 times its size reads as ready; filters with `/DCTDecode` counted as left alone, and qpdf's `plainCopy` leaving them alone pinned.
- [ ] 2.6 Repair PDF: `text.pdf` gives no file; a copy whose one Flate drawing is cut short gives a file (fails if only the structural check decides); `page-tree-lies.pdf` gives a file; every earlier result byte for byte.
- [ ] 2.7 A guard that no file under `src/engines` passes `'--check'` to qpdf.

## 3. Every fixture, every engine

- [ ] 3.1 Every engine's fixture loop and the `engine-loads` shards pass unchanged; every output byte for byte as on `main` (trailer `/ID` aside, `Date.now` fixed); every reading's outcome, page count and qpdf instance count unchanged on every fixture.

## 4. End-to-end and no-upload

- [ ] 4.1 One e2e test on Rotate PDF picks the repeated-drawing file, built in the test, turns a page and downloads within the ordinary job time, in the phone and desktop projects (Firefox in CI), under the shared no-upload watch with the worker's console empty.

## 5. Checks

- [ ] 5.1 `check:worker`: `recoded.ts` imports only `./qpdf-dicts` and `./stream-filters` at run time, and its marker is in `inspect-*.js` only; `page-resources.ts` imports nothing under `tools/`.
- [ ] 5.2 `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run build:all`, `npm run e2e -- --trace off` (the specs this touches; all of them in CI), `npm run spec`.

## 6. Measurements and record

- [ ] 6.1 Job time on `pages-500.pdf`, the 110 MB file and the 120,000-page file for Rotate, Split and Protect, before and after; reading time on the same files and on a real `[/FlateDecode]` file; stop if any ordinary job or reading grows by more than 5% plus 50 ms.
- [ ] 6.2 Weight: `inspect-*.js` and the page tools' job files before and after; stop over 4 KB gzip more after a pick.
- [ ] 6.3 No built page changes before a pick.
- [ ] 6.4 Fill in "As built" in `design.md`; after merge, add the entry in `CLAUDE.md` and mark `bound-final-check` done as a launch item.

## 7. Review

- [ ] 7.1 Run the review panel, stage 2: code, security, privacy, architect and program manager. Fix every must-fix finding behind a failing-first test, and put the verdicts in the pull request description.
