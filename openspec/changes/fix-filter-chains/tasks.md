# Tasks

This is a shared fix to how every PDF tool reads a file. There is no registry entry, tool engine, page text, dependency or `LICENSES.md` line. The order follows the project's: shared step, its unit tests, wiring, end-to-end, no-upload, fixtures, measurements, review. No page changes, so no screenshots are taken; task 6.3 checks that the built pages before a pick are unchanged.

The tests of section 2 are written first and seen failing against `main`'s reading before section 1 is called done.

## 1. The check

- [x] 1.1 Write `src/engines/stream-filters.ts`: `filterProblemIn(source)` and `filterProblem(listing)`, giving `'packed' | undefined`, with the rules of design decision 2 and the bounds of decision 3. `maxPredictorRow` is 4,194,304; references are followed once each and a chain past 32 gives `'packed'`; resolved values are judged once each; there is no recursion; at run time it imports only `isRef` and `isDict` from `qpdf-dicts.ts`; and a marker sentence only it holds.
- [x] 1.2 `readPdf` in `src/engines/inspect.ts`: run it on the listing before `pageTree`; on `'packed'` return `unsupported`, `too-many-parts`, tree `'packed'`. Add `'packed'` to `TreeState`, and make its doc comment describe the reading's state.
- [x] 1.3 Repair PDF (`src/engines/tools/repair-pdf.ts`): its reading turns away any outcome given as too many parts; `pdflibFilterSource` (decision 6); the rules run on what pdf-lib read, at reading (too many parts) and in the job before `save()` (`RepairFailed`); in the job, `qpdfReads` lists and judges qpdf's own view on its checking qpdf before its `--check` or any rewrite, and a file qpdf cannot list goes the pdf-lib route (decision 6, stage 1 security).

## 2. Unit tests (written first, seen failing against `main`'s `readPdf`)

- [x] 2.1 A shared builder in `tests/unit/` for one-page PDFs with a chosen stream dictionary and data, and indirect filter and parameter objects.
- [x] 2.2 `tests/unit/stream-filters.test.ts`, `readPdf` on every crafted shape of the design's table that the rules cover: two Flate layers, short names, Flate over RunLength, the five predictor shapes, LZW with a predictor, many colours, an indirect filter array. Each gives `too-many-parts` with one qpdf asked only to count and list (recorded tools), and takes no more than 1.5 × the reading of an ordinary file of the same shape timed in the same run + 200 ms. Also measure at reading, and record under "As built", an object stream under `[/Fl /Fl]` and a cross-reference stream with a huge `/Columns` (decision 7).
- [x] 2.3 The rules one by one on `filterProblem` with listings built in the test: defaults, the bound exactly (4,194,304 passes, 4,194,305 does not), non-whole and below-1 values, `/Predictor` 1 and missing, `/DP` ignored, a filter value that is neither name nor array, non-name entries, one unpacking step beside `/ASCII85Decode`, `/ASCIIHexDecode` and `/DCTDecode`, indirect filters and parameters, a reference loop, a missing object and a stream as a referenced value (each null), and a chain of 32 references (passes) and of 33 (`'packed'`).
- [x] 2.4 Bounds: many streams whose own different references all lead to one shared filter array of 400,000 `/ASCIIHexDecode` names; the same for a shared parameters array; 20,000 streams each behind a 32-long reference chain. Each in time linear against a quarter-size reference, shortest of two rounds, 10 s ceiling.
- [x] 2.5 Jobs and other readings: the PDF to JPG and PNG and PDF to text engines run straight on a crafted file stop with "The pages could not be read." on one qpdf; Fill a form's, Flatten PDF's and Remove a password's readings give `too-many-parts` on one qpdf (no `plainCopy`, no certificate path); Repair PDF's reading turns away a crafted file and a crafted file with a failing tree; a damaged copy of each crafted file that qpdf cannot read is turned away by Repair's reading and stops its job with `RepairFailed`, each within 5 s; an ordinary damaged file still reads the repair way; Repair's job on a crafted file qpdf counts but cannot list stops with `RepairFailed` within 5 s and never asks qpdf to rewrite the file itself; given either crafted file straight, the job asks qpdf for no `--check` and no rewrite (each fails without its change).

## 3. Every fixture, every engine

- [x] 3.1 Every tool reads every file in `tests/fixtures/` with the same outcome and page count as on `main` (`filterProblem` gives no answer on any fixture's listing, with and without its password); the `engine-loads` shards and every engine's fixture loop pass unchanged; record in `tests/fixtures/README.md` that no fixture meets the check.

## 4. End-to-end and no-upload

- [x] 4.1 One e2e test on Compress PDF (a one-file tool, so the main button's state shows the check) picks the two-layer crafted file, built in the test, and sees the too-many-parts notice with no Repair link and the main button unavailable; then picks an ordinary file in its place and sees it ready with the main button available; in the phone and desktop projects (Firefox in CI).
- [x] 4.2 The same test runs under the shared no-upload watch, with the worker's console empty.

## 5. Checks

- [x] 5.1 `check:worker`: the marker sentence is in `inspect-*.js` only; `stream-filters.ts` imports only `./qpdf-dicts` at run time; the shared decoder's marker is `asciihex` (decision 8).
- [x] 5.2 `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run build:all`, `npm run e2e -- --trace off` (the specs this touches, all of them in CI), `npm run spec`.

## 6. Measurements and record

- [x] 6.1 Reading time with and without the check on `pages-500.pdf`, the 110 MB file, the 120,000-page file and the 585,000-dictionary file, in Node; stop if any grows by more than 5% plus 50 ms.
- [x] 6.2 Weight: `inspect-*.js` before and after, most fetched after a pick; stop over 1.5 KB gzip more.
- [x] 6.3 No built page changes before a pick (byte-identical HTML and CSS).
- [ ] 6.4 Fill in "As built" in `design.md`; after merge, add the entry in `CLAUDE.md` "Where the project stands", and record there `bound-final-check` as a launch item that still blocks launch: bound by time and memory, not file size, or replace every qpdf call in a job that unpacks streams (`plainCopy`, the rewrites in Protect, Remove a password and Repair, and the final `qpdf --check`), which have no bound of their own on one stream named many times from pages' `/Contents`, single steps with large ratios, and progressive JPG scans, also behind one Flate step (1.7 KB → 20.6 s) and through Sign PDF's signature JPG.

## 7. Review

- [x] 7.1 Run the review panel, stage 2: code, security, privacy, architect and program manager. Fix every must-fix finding behind a failing-first test, and put the verdicts in the pull request description.
