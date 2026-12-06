# Tasks

Depends on `add-placement-contents` being merged. Do not start before it is.

## 0. Before building

- [x] 0.1 Confirm `add-placement-contents` is merged and archived (the owner answered "Publish now, images later" on 6 Dec 2026, so nothing else gates the build); verify `npx openspec list` no longer shows it in progress and `src/engines/places.ts` holds `acceptedContents`.
- [x] 0.2 Record `npm run weigh` and `npm run check:worker` on `main` (page sizes, `option-values-*.js`, `ToolWorkspace-*.js`, most fetched after a pick); verify the figures are written into design.md "Page weight" under a "Measured" line.
- [x] 0.3 Check Helvetica's FontBBox (−225 to 931) against Adobe's `Helvetica.afm` as pdf-lib ships it; verify the figure in design.md decision 3 matches, or correct the text rule there first.

## 1. Registry entry

- [x] 1.1 Add the `edit-pdf` entry after `fill-pdf-form` in `src/tools/registry.ts` with the words of design decision 2 (marked as drafts for the owner; "rectangles" in the sentence, summary and description; the whiteout kind's note), and its line with the five kinds' rules in `optionPlacements` in `src/widget/option-values.ts`; verify `npm test -- registry` passes the placement and kinds checks and `npm run check` passes.
- [x] 1.2 Update the "Edit and sign" hub's `description` and `sentence` (design decision 7, drafts); verify `npm run build && npm run check:seo` passes, the description is under 155 characters, and the hub lists Edit PDF fifth.

## 2. Engine

- [x] 2.0 Add `leave` (typed by the allowed list `leavableKeys = ['/Thumb']` held in `src/engines/stamp.ts`, and checked at call time) and `budget: 'chosen'` to `StampSteps` (design decision 8), updating `stamp.ts`'s header comment to say `/Thumb` is removed when asked, with tests that `leave` refuses any key not on the list (`/Resources`, `/Contents`, `/Parent`, `/Type`, `/Annots`) before writing, that the crafted shared-`/XObject` file stops with `output-limit` with `budget: 'chosen'` and would pass with `'all'` (failing-first), and that Add page numbers, Watermark and Sign PDF stay byte for byte on every fixture (`Date.now` fixed, trailer `/ID` aside); verify `npm test -- stamp` and the three tools' tests pass.
- [x] 2.1 Write `src/engines/tools/edit-pdf.ts` (design decision 3), importing the checks from `src/engines/places.ts`, with `budget: 'chosen'` and `leave: ['/Thumb']`: checks before reading, `plainCopy`, the page-count check, grouping by page, `stampPages` with `only`, `prepare` and `draw` for the five kinds in kind order, progress; verify `npm run lint` (engine rules) and `npm run check` pass.
- [x] 2.2 Write `tests/unit/edit-pdf.test.ts` for every engine scenario in design.md "Tests" (drawing checked by the content reader and PDF.js at 288 ppi, kind order, text size rule, untouched pages, tags, kept objects, passwords dropped, crafted messages refused before `plainCopy`, `qpdf --check`, output limit, `/Thumb` removed from `grey-only.pdf`'s page 2 only when it has an item, and the thumbnail's picture object gone from the output unless another page still points to it, the crafted `/Count` file's behaviour recorded and named in design.md Threats); verify `npm test -- edit-pdf` passes, and that removing the page-count check or the kind order makes a test fail.
- [x] 2.3 Run the engine against every file in `tests/fixtures/` (one item of each kind on page 1, a text on the last page), add it to the page-stream fixture loop and to `tests/unit/multilingual.test.ts`, and record each outcome in `tests/fixtures/README.md`; verify every PDF gives an output that passes `qpdf --check` with its own page streams unchanged, and the damaged, password and not-a-PDF files give their messages.
- [x] 2.4 Measure the 120,000-page file (text on the last page) and the generated 100 MB file (whiteout on page 1) in Node and Chromium; verify time and peak memory are within the shared ceilings and record them in design.md.

## 3. Worker wiring

- [x] 3.1 Check the engine is picked up by the worker's engine table and `engine-loads` shards, and add `edit-pdf`'s chunk and imports (`stamp`, `places`, no other tool) to `scripts/check-worker.mjs`; verify `npm run build && npm run check:worker` passes, and record `edit-pdf-*.js`'s size and `option-values-*.js`'s (expected about +22 B for Edit PDF's rule line only; `add-placement-contents`' rule keeps the checks out of it) in design.md "Page weight".
- [x] 3.2 Confirm no new dependency is added; verify `package.json` and `LICENSES.md` are unchanged.

## 4. Page and page text

- [x] 4.1 Write `src/content/tools/edit-pdf.md`: three or four how-to steps and real questions (changing the PDF's own words, "Does whiteout remove the text under it?" answered with the full list of design decision 5, links, fields and notes under a whiteout, stored thumbnails, pictures not yet possible, letters text takes, text size, drawing order, what is kept, passwords, forgetting the file), 250 to 500 words, marked as a draft; verify the word count, no banned word or pattern, and no question restating the title.
- [x] 4.2 Add the result notes with the whiteout note first (design decision 5 and "What the page says about the new file") and "Go back to your file" on the result (`Result`'s `onBack`, design decision 9); verify they show in the e2e result screenshot.
- [x] 4.3 Add Edit PDF's Privacy draft sentences (design decision 6) and extend `tests/unit/privacy-page.test.ts` to guard them (the tool named by its registry name, the widened kept-open sentence, the "anyone who has the file" sentence, the links, fields and notes sentence, stored thumbnails removed, "Start again" among the preview-address moments); verify the test passes and `/privacy` still carries `noindex` and stays out of the sitemap.

## 5. End-to-end test

- [x] 5.1 Write `tests/e2e/edit-pdf.spec.ts` for every browser scenario of the `edit-pdf` spec at 360px and 1280px (design.md "Tests"), including the whiteout note read with its box and "Go back to your file" from the result, with the download checked by qpdf and drawn; verify it passes.
- [x] 5.1a Add the preview-address checks in their own context with `bypassCSP` (Next page, remove, replace, "Start again" with no new pick, `pagehide`), and name the test in the claim comment in `privacy.astro`; verify each fails if the address is not revoked at that moment.
- [x] 5.2 Add the CPU ×4 drag and typing case to `tests/e2e/performance.spec.ts`; verify no own task over 100 ms.
- [x] 5.3 Add `/edit-pdf` to `tests/e2e/uniform-requests.spec.ts` and `tests/e2e/tool-files.ts` (four kinds of pick, two jobs with different items); verify the spec passes, also in its slow mode.

## 6. No-upload test

- [x] 6.1 Add the no-upload cases of "Nothing is uploaded" to `tests/e2e/edit-pdf.spec.ts` (the protected `qz7letter.pdf`, typed words as secrets, the hidden-text fixtures); verify they pass with the exact file list.

## 7. Screenshots and checks

- [x] 7.1 Take the screenshots in design.md "Tests" at 360px and 1280px into `.github/pr-screenshots/add-edit-pdf/`, including `edit-whiteout`, and check `/edit-pdf`, the "Edit and sign" hub, the home page and `/privacy` against "Banned patterns"; verify the files exist and the check finds nothing.
- [x] 7.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run check:base`, `npm run e2e -- --trace off` and `npm run spec`; verify all pass and record the measured page weights in design.md.
- [x] 7.3 Add the hand checks of design.md to issue #7; verify the issue lists them.

## 8. Review

- [x] 8.1 Run the review panel, stage 2 (the `review-panel` skill), fix every must-fix finding behind a failing-first test, and put the verdicts, the owner questions (4, 5, 6 and 8 to 15) and the "Left for later" items (the preview-page check against a crafted page tree; budgeting every `only` user by its chosen pages; next steps after the result) in the pull request description; verify every reviewer approves.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive` and add its entry to `CLAUDE.md` "Where the project stands".
- Then plan the shared per-item picture piece and `add-edit-pdf-images`, the third pull request of the owner's "All five".
