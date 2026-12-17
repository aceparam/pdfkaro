# Tasks

This is a shared fix to how every PDF tool checks and selects pages in a job. There is no registry entry, tool engine, dependency or `LICENSES.md` line. Stage 2 added one sentence to the Split, Extract and Delete page text and the Privacy draft (As built, departure 9), so those pages get screenshots at 360px and 1280px; task 6.3 checks that every other built page before a pick is unchanged. The tests of section 2 are written first and seen failing against `main` before the step they cover is called done.

## 1. The steps

- [x] 1.1 `checkWritten(qpdf, path, passwordArgs = [])` in `src/engines/qpdf.ts` (design decision 1), passing a password only in memory, so one with a line break works (As built, departure 1); replace the ten in-job `--check` calls (`writePages`, `writeTurned`, `writePageUpdate`, `writeUpdate`, Split's parts, Protect's two, Remove a password's, Repair's two), each judged as before.
- [x] 1.2 `--remove-unreferenced-resources=no` on Merge PDF's write and on Reorder's `writePages`; `pruneMode(tools, plain)` in `src/engines/page-resources.ts` (decision 2: listing, qpdf's sharing test copied exactly, one capped raw read always started, counting with the browser's decompressor, 24 MiB, doubt gives `no`); Split, Extract and Delete import it and pass the mode to their writes (`writePages` and `keepPages` take it).
- [x] 1.3 Repair PDF (decision 3): `qpdfReads` on the structural check giving `'clean'`; `rewrite` gains an `onCode` option (return type unchanged); the sweep returns whether it changed anything; every readable file runs the plain copy, sweep, final write and final check, and a clean file whose plain copy finished with exit 0 and whose sweep and tree changed nothing gives no file.
- [x] 1.4 Protect and Remove a password on the structural check (decision 4).

## 2. Unit tests (written first)

- [x] 2.1 A builder for the crafted shapes: pages naming one large stream many times, shared or own `/Resources`, `/Resources` on the root `/Pages`, shared `/XObject` dictionaries, forms sharing resources, a corrupt `/DCTDecode`.
- [x] 2.2 Every engine that ran `--check` before (Rotate, Add page numbers, Watermark, Sign PDF, Edit PDF, Crop, Resize, Grayscale, Compress PDF, Compress to a target size, Flatten PDF, Fill a form, Split, Extract, Delete, Reorder, Protect, Remove a password, Repair) run straight on the repeated-drawing file (4 MiB named ten times on each of four pages): under 5 s each in Node (fails on `main` by its final check); its output opens in qpdf (As built, departure 10).
- [x] 2.3 `checkWritten` against `qpdf --check` on every fixture, with and without its password: same exit codes; corrupt JPG data passes the structural check and fails `--check`; a password with a line break works (As built, departure 1); the call order on Protect's, Remove a password's, `qpdfReads`' and Repair's final instances pinned (recorded tools).
- [x] 2.4 `pruneMode`: `auto` with nothing shared and no raw read used; `auto` within the budget and the four-font part holding one font; `no` past 24 MiB, past 2,000 streams, on a stated raw sum past the budget, on a form chain past 64 levels, on a listing past its cap, on a non-Flate or predictor drawing and with no decompressor; a root `/Resources` naming a large form for pages with no resources of their own (counted, inherited through `/Parent`), a `/Parent` climb past 64 levels (`no`), root `/Resources`, a shared indirect `/Resources`, a shared `/XObject` dictionary and forms sharing resources each found as shared. For every shape `pruneMode` calls not shared, qpdf's `auto` on the repeated drawing stays within 1.5 × a same-run `no` reference + 200 ms (so a mismatch with qpdf's test shows as time). Merge, Reorder, Split, Extract and Delete on the shared repeated file and on the root-`/Resources` file under 5 s (fail on `main`). The same instance count for every file in Split, Extract and Delete jobs.
- [x] 2.5 Repair PDF: `text.pdf` gives no file with the instances of a repair; a copy whose one Flate drawing is cut short gives a file (fails if only the structural check decides); a file whose only fault is corrupt JPG data gives no file; `page-tree-lies.pdf` gives a file; every earlier result byte for byte.
- [x] 2.6 A guard that no file under `src/engines` passes `'--check'` to qpdf.

## 3. Every fixture, every engine

- [x] 3.1 Every engine's fixture loop and the `engine-loads` shards pass unchanged; every output byte for byte as on `main` (trailer `/ID` aside, `Date.now` fixed), including Merge and Reorder under `no`; every reading's outcome, page count and qpdf instance count unchanged on every fixture.

## 4. End-to-end and no-upload

- [x] 4.1 One e2e test on Rotate PDF picks the repeated-drawing file, built in the test, turns a page and downloads within 15 s (where `main` takes over a minute), in the phone and desktop projects (Firefox in CI), under the shared no-upload watch with the worker's console empty.
- [x] 4.2 `uniform-requests.spec.ts` covers `/split-pdf` with the shared-resources file beside the files it runs, so each phase fetches the same files.

## 5. Checks

- [x] 5.1 `check:worker`: `page-resources.ts` imports nothing under `tools/`, is imported only by the Split, Extract and Delete engines, and its marker is in no `plain-*.js` or `inspect-*.js`.
- [ ] 5.2 `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run build:all`, `npm run e2e -- --trace off` (the specs this touches; all of them in CI), `npm run spec`.

## 6. Measurements and record

- [x] 6.1 Job time on `pages-500.pdf`, the 110 MB file and the 120,000-page file for Rotate, Split, Extract and Protect, before and after; stop if Rotate or Protect grows by more than 5% plus 50 ms; record Split's and Extract's added listing time.
- [x] 6.2 Weight: the Split, Extract and Delete engine files and any file split out, before and after; most fetched after a pick; stop over 3 KB gzip more on any page.
- [x] 6.3 No built page changes before a pick.
- [x] 6.5 Stage 2 fixes, each behind a failing-first test in `bounded-check-steps.test.ts` (As built, "Stage 2"): forms counted per naming key, a `/Subtype` by reference answered `no`, the browser's decompressor through the shared `unpack` with any failure `no`, `/Contents` items charged, the reading instance started after the listing is let go, `checkWritten` taking call options, Repair's fast web view rule for appended files and for two dictionaries, and the page words for kept shared resources.
- [ ] 6.4 Fill in "As built" in `design.md`; after merge, add the entry in `CLAUDE.md`, and record `bound-stream-unpacking` (design decision 7) as the launch item that still blocks launch.

## 7. Review

- [ ] 7.1 Run the review panel, stage 2: code, security, privacy, architect and program manager. Fix every must-fix finding behind a failing-first test, and put the verdicts in the pull request description.
