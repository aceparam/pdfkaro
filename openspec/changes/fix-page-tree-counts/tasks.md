# Tasks

No registry entry, engine of its own, page text, dependency or `LICENSES.md` line: this is a shared fix to how every PDF tool reads a file. The order follows the project's (shared step, its unit tests, wiring, page, end-to-end, no-upload, screenshots, review), each group with its own tests.

## 1. The crafted fixture

- [ ] 1.1 Add `page-tree-lies.pdf` to `tests/fixtures/make.mjs` (the four-page shape of `lyingCounts` in `tests/unit/edit-pdf.test.ts`: inner counts 1 and 2 for two pages and one, "four" on the root, root count 4), regenerate, and check that `make.mjs` gives the same bytes twice. Add its row to `tests/fixtures/README.md`'s list of files. Verify `qpdf --check` passes it and PDF.js shows "one, three, four, four" (a unit test records both, failing-first evidence for later groups).

## 2. The shared check

- [ ] 2.1 Write `src/engines/page-tree.ts`: `pageTree(objects, trailer)` giving the page ids in walk order or a fixed problem code, and `pageTreeCounts` (the same walk, each node's pages found), by design decisions 3 and 4 (explicit stack, nodes and indirect arrays each once, 64 levels). It imports only types. Add a `check:worker` rule that it imports nothing at run time, and verify `npm run check:worker` after a build.
- [ ] 2.2 Unit tests in `tests/unit/page-tree.test.ts`, written first and seen failing against a stub that accepts everything: every shape of the spec's "A PDF's page tree is checked when it is read" scenarios (inner lies, root low and high, count missing, `(x)`, 2.5 and 0 over pages, an empty node, a node twice, a loop to an ancestor, a shared indirect `/Kids` array, a page typed `/Page` with `/Kids`, an in-place kid, a missing or non-dictionary kid, `/Kids` not an array, 64 and 65 levels, a direct catalog `/Pages`, a page listed twice), each by its code or its page count.
- [ ] 2.3 The agreement test: for every fixture the check passes, every crafted shape it passes and 300 seeded random trees (random fan-out 0 to 6, depth up to 8, counts right or wrong, repeated pages and nodes, shared arrays), PDF.js's page N and qpdf's page N (`pageStreams`) draw the same word when the check passes; every refused tree is reported with a code. Verify it fails with the rule "counts are compared" removed.
- [ ] 2.4 Linear work: a 20,000-node tree naming one 20,000-entry indirect array, a 64-level chain with 20,000 pages at the bottom, and 120,000 pages on the root, each walked within `1.5 × the listing's own time + 200 ms`, both timed in the same run, shortest of two rounds, under a 10 s ceiling (as entries 53 and 54); verify a walk that re-enters shared arrays fails it.

## 3. Reading: every PDF tool

- [ ] 3.1 In `src/engines/inspect.ts`, after `--show-npages` says ready, list the dictionaries on the same instance (`readDictionaries` with the password arguments) and run `pageTree`; return `{ outcome, printed, tree }` with the mapping of design decision 7, the page count being the walked pages. Verify by unit test that the instance count of `readPdf` is unchanged on a ready, lying, damaged and protected file (`recordingTools`), that the listing is written to a capped file and never to standard output, and that no outcome or error holds text of the file.
- [ ] 3.2 Add `too-many-parts` to the `unsupported` reasons in `src/engines/types.ts`; allow it for every engine in `worker-core.ts`'s declared check; accept it in `isInspectOutcome` with exactly `kind` and `reason`. Unit tests: the worker passes it from any engine, and refuses it with an extra key or an unknown reason.
- [ ] 3.3 Every tool through `readPdf`: a unit test over the registry's PDF engines (every engine whose `inspect` reads PDFs, Repair aside) reading `page-tree-lies.pdf`, a root-count-3 file and `compress-json-bomb.pdf` gives damaged, damaged and `unsupported`/`too-many-parts`; with `password.pdf`'s password applied to a protected lying file, damaged after the password. Verify it fails on `main`'s `inspect.ts`.
- [ ] 3.4 Run every engine against every file in `tests/fixtures/`: add `page-tree-lies.pdf` to each engine test's list of damaged fixtures, record its outcome and `compress-json-bomb.pdf`'s new outcome in `tests/fixtures/README.md` for every tool, and verify every other fixture's outcome and page count are unchanged (`engine-loads` shards included).

## 4. Page reading in the job

- [ ] 4.1 In `readPages`, run `pageTree` on the dictionaries and trailer it holds and require its pages to equal qpdf's page list in order; otherwise throw "The pages could not be read.". Unit test with a lying plain copy given straight to the engine (Edit PDF, Add page numbers, Crop PDF), failing-first.
- [ ] 4.2 Replace `add-edit-pdf`'s recorded test in `tests/unit/edit-pdf.test.ts` with the refusal (inspect damaged; engine "The pages could not be read." and no file), and keep its PDF.js observation ("one, three, four, four") as the reason. Verify every page-reading engine's fixture outputs are byte for byte as before (trailer `/ID` aside, `Date.now` fixed).

## 5. The page

- [ ] 5.1 In `src/widget/failures.ts` and the widget state, show `too-many-parts` with "<name> has too many parts for this tool to check." and "Try another copy of it." (draft words), replacing the tool's own unsupported heading and advice, with no Repair link; the damaged notice is unchanged. Unit tests of `unreadableNotice` for both, including Remove a password's words.

## 6. Repair PDF

- [ ] 6.1 Reading: treat `tree` `fails` or `unchecked` as ready and count qpdf's pages (decision 8). Unit tests: `page-tree-lies.pdf` 4 pages, root 3 and 6 files 4 pages, a node listed twice read the repair way.
- [ ] 6.2 "Nothing to repair" needs the tree to pass or be unchecked, listed on the checker instance; the sweep adds every node whose `/Count` differs, from `pageTreeCounts`; the final instance checks the result's tree before giving it (`RepairFailed` otherwise). Unit tests, failing-first: every shape of the repair-pdf delta gives a file whose tree passes and whose PDF.js and qpdf pages agree; `text.pdf` still gives no file; `compress-json-bomb.pdf` keeps today's outcome; instance counts unchanged (`Meter`).
- [ ] 6.3 Every Repair output on every fixture, the 36 damaged kinds and the crafted shapes passes `pageTree`; outputs of files whose tree passed are byte for byte as before (trailer `/ID` aside, `Date.now` fixed); record in the fixtures README.

## 7. End to end, requests and no upload

- [ ] 7.1 A spec, `tests/e2e/page-tree.spec.ts`, at 360px and 1280px: `page-tree-lies.pdf` on Delete pages and Edit PDF shows the damaged notice with "Go to Repair PDF" and no grid, preview or main button; on Merge PDF beside `text.pdf` the merge runs once it is left out; Tab order and the status announcement as every damaged notice; on Repair PDF it is listed with 4 pages and repaired, and the download picked on Delete pages is ready with 4 pages whose thumbnails read "one" to "four" (text checked through the download's pages, not pixels); `compress-json-bomb.pdf` on Compress PDF and Remove a password shows the new sentence and no Repair link (desktop only).
- [ ] 7.2 `tests/e2e/uniform-requests.spec.ts`: add `page-tree-lies.pdf` picks on `/delete-pdf-pages`, `/edit-pdf` and `/repair-pdf` (job on Repair), and verify each phase fetches the same files as for `text.pdf`; update `tests/e2e/tool-files.ts` for any built file decision 10 adds or moves.
- [ ] 7.3 The no-upload test picks `page-tree-lies.pdf` and `text.pdf` on Delete pages and Edit PDF (spec "The no-upload test"); every existing no-upload test still passes.
- [ ] 7.4 Screenshots at 360px and 1280px in `.github/pr-screenshots/fix-page-tree-counts/`: the damaged notice for `page-tree-lies.pdf` on Delete pages, the too-many-parts notice on Compress PDF, Repair PDF's result for the lying file; check both notices against "Banned patterns".

## 8. Measurements and weight

- [ ] 8.1 Measure reading time and peak memory before and after, in Node (maxRSS, read in its own process) and Chromium (page memory over its baseline): `pages-500.pdf`, the 110 MB file, the two 120,000-page files (flat, from `make-many-pages.mjs`, and a balanced tree made in the test or by a new `--balanced` option), and `compress-json-bomb.pdf`; record them against the shared ceilings in design "As built".
- [ ] 8.2 After a build, run `npm run weigh` and `npm run check:worker`; record every built file added, moved or grown, the gzip bytes fetched after a pick on each PDF page and the most fetched after a pick; confirm weight before a pick is unchanged on every page.

## 9. Checks

- [ ] 9.1 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off` (nothing building meanwhile) and `npm run spec`. All must pass, with no test skipped, disabled or weakened. Write in design "As built" any departure from the plan.

## 10. Review

- [ ] 10.1 Run the review panel, stage 2 (`review-panel` skill), and settle every must-fix finding with failing-first tests. Put the verdicts, the measurements, the screenshots and the five owner questions (design, each with its default, none blocking) in the pull request description.

## Workflow follow-up

- After the pull request is merged, run `/opsx:archive`.
- Add the entry to "Where the project stands" in `CLAUDE.md`, mark entry 56's "check each `/Pages` node's `/Count`" as done, and add the owner questions with their defaults.
- Then plan `fix-sign-picture-budget` (design A6).
