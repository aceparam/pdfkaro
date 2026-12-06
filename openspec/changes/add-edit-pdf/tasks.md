# Tasks

Depends on `add-placement-contents` being merged. Do not start before it is.

## 0. Before building

- [ ] 0.1 Confirm `add-placement-contents` is merged and archived, and that the owner has answered question 1 (publish before images) or accepted its default; verify the answer is recorded in `CLAUDE.md` "Owner decisions".
- [ ] 0.2 Record `npm run weigh` and `npm run check:worker` on `main` (page sizes, `option-values-*.js`, `ToolWorkspace-*.js`, most fetched after a pick); verify the figures are written into design.md "Page weight" under a "Measured" line.
- [ ] 0.3 Check Helvetica's FontBBox (−225 to 931) against Adobe's `Helvetica.afm` as pdf-lib ships it; verify the figure in design.md decision 3 matches, or correct the text rule there first.

## 1. Registry entry

- [ ] 1.1 Add the `edit-pdf` entry after `fill-pdf-form` in `src/tools/registry.ts` with the words of design decision 2 (marked as drafts for the owner), and its line with the five kinds' rules in `optionPlacements` in `src/widget/option-values.ts`; verify `npm test -- registry` passes the placement and kinds checks and `npm run check` passes.
- [ ] 1.2 Update the "Edit and sign" hub's `description` and `sentence` (design decision 7, drafts); verify `npm run build && npm run check:seo` passes, the description is under 155 characters, and the hub lists Edit PDF fifth.

## 2. Engine

- [ ] 2.1 Write `src/engines/tools/edit-pdf.ts` (design decision 3): checks before reading, `plainCopy`, the page-count check, grouping by page, `stampPages` with `only`, `prepare` and `draw` for the five kinds in kind order, progress; verify `npm run lint` (engine rules) and `npm run check` pass.
- [ ] 2.2 Write `tests/unit/edit-pdf.test.ts` for every engine scenario in design.md "Tests" (drawing checked by the content reader and PDF.js at 288 ppi, kind order, text size rule, untouched pages, tags, kept objects, passwords dropped, crafted messages refused before `plainCopy`, `qpdf --check`, output limit); verify `npm test -- edit-pdf` passes, and that removing the page-count check or the kind order makes a test fail.
- [ ] 2.3 Run the engine against every file in `tests/fixtures/` (one item of each kind on page 1, a text on the last page), add it to the page-stream fixture loop and to `tests/unit/multilingual.test.ts`, and record each outcome in `tests/fixtures/README.md`; verify every PDF gives an output that passes `qpdf --check` with its own page streams unchanged, and the damaged, password and not-a-PDF files give their messages.
- [ ] 2.4 Measure the 120,000-page file (text on the last page) and the generated 100 MB file (whiteout on page 1) in Node and Chromium; verify time and peak memory are within the shared ceilings and record them in design.md.

## 3. Worker wiring

- [ ] 3.1 Check the engine is picked up by the worker's engine table and `engine-loads` shards, and add `edit-pdf`'s chunk and imports (`stamp`, `places`, no other tool) to `scripts/check-worker.mjs`; verify `npm run build && npm run check:worker` passes, and record `edit-pdf-*.js`'s size and whether `option-values-*.js` grew (design.md "Page weight").
- [ ] 3.2 Confirm no new dependency is added; verify `package.json` and `LICENSES.md` are unchanged.

## 4. Page and page text

- [ ] 4.1 Write `src/content/tools/edit-pdf.md`: three or four how-to steps and real questions (changing the PDF's own words, whiteout and hidden text, links under a whiteout, pictures not yet possible, letters text takes, text size, drawing order, what is kept, passwords, forgetting the file), 250 to 500 words, marked as a draft; verify the word count, no banned word or pattern, and no question restating the title.
- [ ] 4.2 Add the result notes (design decision 5 and "What the page says about the new file"); verify they show in the e2e result screenshot.
- [ ] 4.3 Add Edit PDF's Privacy draft sentences (design decision 6) and extend `tests/unit/privacy-page.test.ts` to guard them (the tool named by its registry name, the widened kept-open sentence, the whiteout sentence); verify the test passes and `/privacy` still carries `noindex` and stays out of the sitemap.

## 5. End-to-end test

- [ ] 5.1 Write `tests/e2e/edit-pdf.spec.ts` for every browser scenario of the `edit-pdf` spec at 360px and 1280px (design.md "Tests"), with the download checked by qpdf and drawn; verify it passes.
- [ ] 5.2 Add the CPU ×4 drag and typing case to `tests/e2e/performance.spec.ts`; verify no own task over 100 ms.
- [ ] 5.3 Add `/edit-pdf` to `tests/e2e/uniform-requests.spec.ts` and `tests/e2e/tool-files.ts` (four kinds of pick, two jobs with different items); verify the spec passes, also in its slow mode.

## 6. No-upload test

- [ ] 6.1 Add the no-upload cases of "Nothing is uploaded" to `tests/e2e/edit-pdf.spec.ts` (the protected `qz7letter.pdf`, typed words as secrets, the hidden-text fixtures); verify they pass with the exact file list.

## 7. Screenshots and checks

- [ ] 7.1 Take the screenshots in design.md "Tests" at 360px and 1280px into `.github/pr-screenshots/add-edit-pdf/`, and check `/edit-pdf`, the "Edit and sign" hub, the home page and `/privacy` against "Banned patterns"; verify the files exist and the check finds nothing.
- [ ] 7.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run check:base`, `npm run e2e -- --trace off` and `npm run spec`; verify all pass and record the measured page weights in design.md.
- [ ] 7.3 Add the hand checks of design.md to issue #7; verify the issue lists them.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (the `review-panel` skill), fix every must-fix finding behind a failing-first test, and put the verdicts and the owner questions in the pull request description; verify every reviewer approves.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive` and add its entry to `CLAUDE.md` "Where the project stands".
- Then plan the shared per-item picture piece and `add-edit-pdf-images`, the third pull request of the owner's "All five".
