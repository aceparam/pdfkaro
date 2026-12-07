# Tasks

No registry entry, engine of its own, page text, dependency or `LICENSES.md` dependency line: this is a shared fix to how every PDF tool reads a file. The order follows the project's (shared steps, their unit tests, wiring, page, end-to-end, no-upload, screenshots, review), each group with its own tests.

## 1. Moves and the fixture

- [ ] 1.1 Move `Dict`, `isRef`, `isDict`, `idOfKey`, `callWithPassword`, `longestNumber`, `ObjectEntry`, `Dictionaries` and `readDictionaries` into `src/engines/qpdf-dicts.ts`, re-exported by `qpdf-json.ts` (design decision 7). Verify no behaviour change: every test passes unchanged and every engine's fixture outputs are byte for byte (trailer `/ID` aside, `Date.now` fixed).
- [ ] 1.2 Add `listDictionaries` (`'over' | 'failed' | Dictionaries`) with `readDictionaries` built on it (both failures `null`); unit tests for each of the four causes.
- [ ] 1.3 Add `page-tree-lies.pdf` to `tests/fixtures/make.mjs` (the four-page shape of `lyingCounts` in `tests/unit/edit-pdf.test.ts`), check two runs give the same bytes, add its README row, and record that `qpdf --check` passes it and PDF.js shows "one, three, four, four".

## 2. The shared check

- [ ] 2.1 Write `src/engines/page-tree.ts`: `treeDepthLimit` (imported by `pages.ts` from here), `pageTree` and `pageTreeCounts` by design decisions 3 and 4, importing only `qpdf-dicts.ts` and types, with a marker sentence only it holds. Add it to `lateSources` and a `check:worker` rule that its run-time imports are only `qpdf-dicts`; verify with `npm run check:worker` after a build.
- [ ] 2.2 Unit tests in `tests/unit/page-tree.test.ts`, written first and seen failing against a stub that accepts everything: every scenario of tool-engines "What a page tree must be to pass" and "Repeated page listings are bounded", each by its problem code or page count.
- [ ] 2.3 The agreement test: fixtures, crafted shapes and 300 seeded random files with every shape decision 3 lists (linearization dictionaries, second cross-reference tables, lying `/Parent`s, null and missing-object `/Kids`, duplicate object numbers in an object stream's header, mismatched generations); when the check passes, the guarded PDF.js (as shipped, `tests/unit/guarded-pdfjs.ts`) and qpdf find the same object for every page number, drawing the same text. Verify it fails with the count rule removed, with the `/Parent` rule removed and with task 3.1's linearization place removed.
- [ ] 2.4 Linear work: the three shapes of spec "Linear work on hostile trees" within `1.5 × the listing's own time + 200 ms`, both timed in the same run, shortest of two rounds, under a 10 s ceiling; verify a walk that re-enters shared arrays fails it.

## 3. PDF.js finds pages as qpdf does

- [ ] 3.1 Add the linearization place to `scripts/pdfjs-guard.mjs` (`get linearization()` gives `null`, modern and legacy builds, found exactly once each), its line in the header's list and upgrade steps (the agreement test), and the changed-file note in `LICENSES.md`. `tests/unit/pdfjs-guard.test.ts` counts it; the three linearized shapes of the measurements give qpdf's pages through the guarded worker, failing-first against today's guard.
- [ ] 3.2 Give `KeptDocument` in `thumbnail.ts` `pageRef(n)` (`N G R`, generation included). Unit test on fixtures against qpdf's page list.

## 4. Reading: every PDF tool

- [ ] 4.1 In `inspect.ts`, after `--show-npages` says ready, list on the same instance and run `pageTree`; return `{ outcome, printed, tree, pageIds }` by decision 8 (`over` → `too-many-parts`, `failed` → damaged, fails → damaged). Unit tests: instance count unchanged on a ready, lying, damaged and protected file (`recordingTools`); the listing written to a capped file, never to standard output; no outcome or error holds text of the file.
- [ ] 4.2 Add `too-many-parts`: its string and accepted list in `src/widget/failures.ts`'s reason lists, the type only in `src/engines/types.ts`; `isInspectOutcome` accepts exactly `kind` and `reason`; the worker accepts it only from engines whose `loads.read` holds `qpdf`. Unit tests for each refusal.
- [ ] 4.3 In `worker-core.ts`, strip `pageIds` from the inspector's result before checking and posting; open the kept PDF.js document and compare `numPages` and pages 1 and N (damaged on a difference; the qpdf check alone when the cap refuses the opening); compare each thumbnail's and preview's page with the walked id and post `tree-mismatch` (file id only, guarded) on a difference. Unit tests with stand-in documents for each case, and that `pageIds` never appear in a posted message.
- [ ] 4.4 Every tool through `readPdf`: a test over the registry's PDF engines reading `page-tree-lies.pdf`, a root-count-3 file, the linearized decoy, the lying `/Parent`, the `/Kids null` leaf, the 1,002-listing file and `compress-json-bomb.pdf` gives damaged ×6 and `too-many-parts`; with its password, a protected lying file is damaged. Verify it fails on `main`'s `inspect.ts`.
- [ ] 4.5 Run every engine against every file in `tests/fixtures/`: add `page-tree-lies.pdf` to each engine test's list of damaged fixtures, record its outcome and `compress-json-bomb.pdf`'s new outcome in the README for every tool, and verify every other fixture's outcome and page count are unchanged (`engine-loads` shards included).

## 5. Checks in the job

- [ ] 5.1 `readPages`: run `pageTree` on its listing and require qpdf's order; otherwise "The pages could not be read.". Unit test with a lying plain copy given straight to Edit PDF, Add page numbers and Crop PDF, failing-first; the design and a code comment say it sees qpdf's tidied copy only.
- [ ] 5.2 Crop PDF compares each measured page's object with `readPages`' id; PDF to JPG and PNG and PDF to text gain `qpdf` in `loads.job`, walk the file, and compare `numPages` and each drawn page. Unit tests with stand-ins for a difference in each; every fixture output unchanged.
- [ ] 5.3 Replace `add-edit-pdf`'s recorded test in `tests/unit/edit-pdf.test.ts` with the refusal (reading damaged; engine "The pages could not be read." and no file), keeping the PDF.js observation as the reason.

## 6. The page

- [ ] 6.1 Show `too-many-parts` with the draft heading, advice and row words (decision 6), replacing the tool's own unsupported heading, advice and row words, with no Repair link; handle `tree-mismatch` as that file's damaged notice. Unit tests of `unreadableNotice` and the row words for both, including Remove a password's and Flatten PDF's own words.

## 7. Repair PDF

- [ ] 7.1 Reading by decision 9: `fails` read as ready with qpdf's pages; `over` on a file qpdf reads as `too-many-parts`; past the repeated-listing allowance, damaged. Unit tests for each, and a node listed twice read the repair way.
- [ ] 7.2 "Nothing to repair" needs the tree to pass; the sweep adds `/Count` and `/Parent` fixes from `pageTreeCounts`; the final instance checks the result's tree before giving it (`RepairFailed` otherwise). Unit tests, failing-first: every shape of the repair-pdf delta (a shared indirect `/Kids` array on the qpdf route included) gives a file whose tree passes, whose pages PDF.js and qpdf find alike, and which carries no `/Linearized`; `text.pdf` still gives no file; instance counts unchanged (`Meter`).
- [ ] 7.3 Every Repair output on every fixture, the 36 damaged kinds and the crafted shapes passes `pageTree`; outputs of files whose tree passed are byte for byte as before; record in the README.

## 8. Measurements and weight

- [ ] 8.1 Measure reading time and peak memory before and after, in Node (`maxRSS`, each file in its own process) and Chromium (page memory over its baseline), with a phone estimate (×3.5): `pages-500.pdf`, the 110 MB file, both 120,000-page files, the 600,000-dictionary file just under the cap (made in the test or by a new `make-large.mjs` option), three of those read one after another on Merge PDF, and `compress-json-bomb.pdf`; Flatten PDF's and Fill a form's readings on 120,000 pages; Repair PDF's reading and job on the 110 MB damaged file and 120,000 pages. Record them in design "As built" against the shared ceilings. If any passes a ceiling, stop and update the change first (the fallbacks named in decisions 9 and Risks: Repair's check after the bytes are read off; an indexed listing parsing only the tree's objects).
- [ ] 8.2 After a build, run `npm run weigh` and `npm run check:worker` (with the rule that the built file holding `inspect.ts` has neither `--update-from-json=` nor `--json-stream-prefix=`); record every built file added, moved or grown, the gzip bytes fetched after a pick on each PDF page (Merge, PDF to JPG and PNG and PDF to text named), the job sets of PDF to JPG and PNG and PDF to text, and the most fetched after a pick; confirm weight before a pick is unchanged on every page.

## 9. End to end, requests and no upload

- [ ] 9.1 `tests/e2e/page-tree.spec.ts`, at 360px and 1280px, every scenario of the tool-page delta that a browser shows: the lying file on Delete pages, Edit PDF and Merge PDF; status announcements and Tab order (not assuming focus on the heading); Repair PDF repairing it and the download read as ready on Delete pages; `compress-json-bomb.pdf` on Compress PDF, Remove a password, Flatten PDF, Merge PDF beside `text.pdf` and Repair PDF (desktop only); the linearized decoy on Edit PDF previewing qpdf's page 2.
- [ ] 9.2 `tests/e2e/uniform-requests.spec.ts`: `page-tree-lies.pdf` picks on `/delete-pdf-pages`, `/edit-pdf` and `/repair-pdf` (job on Repair) fetch what `text.pdf` fetches in each phase; the new job sets of `/pdf-to-jpg`, `/pdf-to-png` and `/pdf-to-text` in `tests/e2e/tool-files.ts`, the same for every file; and the Privacy draft's request paragraphs for those pages updated if they list the job's files.
- [ ] 9.3 The no-upload test of tool-engines' last requirement passes, and every existing no-upload test still passes.
- [ ] 9.4 Screenshots at 360px and 1280px in `.github/pr-screenshots/fix-page-tree-counts/`: the damaged notice for `page-tree-lies.pdf` on Delete pages, the too-many-parts notice on Compress PDF and its row on Merge PDF, Repair PDF's result for the lying file; check both notices against "Banned patterns".

## 10. Checks

- [ ] 10.1 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off` (nothing building meanwhile) and `npm run spec`. All must pass, with no test skipped, disabled or weakened. Write in design "As built" any departure from the plan.

## 11. Review

- [ ] 11.1 Run the review panel, stage 2 (`review-panel` skill), and settle every must-fix finding with failing-first tests. Put the verdicts, the measurements, the screenshots, the owner's 7 Dec decisions and the open questions (design "Owner questions": reading time and memory, the draft words, the repeated-listing allowance; none blocking) in the pull request description.

## Workflow follow-up

- After the pull request is merged, run `/opsx:archive`.
- Add the entry to "Where the project stands" in `CLAUDE.md`, mark entry 56's "check each `/Pages` node's `/Count`" and entry 34's repeated page references as done, and add the open questions with their defaults.
- Then plan `fix-sign-picture-budget` (owner, 7 Dec, "Yes, next change").
