# Tasks

No registry entry, engine, page, page text, dependency or `LICENSES.md` line changes in this change.

## 1. Worker

- [x] 1.1 First route, built and dropped: every ready reading waited for the pick set (held) and compared before posting. The browser checks failed it against tool-page "A thumbnail never holds up the job" (design decision 1).
- [ ] 1.2 In `src/workers/worker-core.ts`, remove `pdfjsAgrees`; before every thumbnail and preview, compare the count and the first and last pages once per file (`sameTree`, `comparedEnds`, cleared by a new reading and by `forget`), on the kept document; give `settledOrHeld()` one deadline per worker, answering `'settled'` or `'held'` (design decisions 1 to 4); update the comments.

## 2. Unit tests

- [ ] 2.1 In `tests/unit/page-tree-worker.test.ts`, failing-first against `main`'s worker: the reading posts at once and opens nothing, even when PDF.js would count other pages; the first drawing compares the ends once, then the page; count, first and last differences at the first drawing (thumbnail and preview) give `tree-mismatch`; a document PDF.js cannot open, or a lost end, leaves the qpdf check to decide; a new reading compares again; a reading never waits for PDF.js; one hold for reading failures. Record which fail on `main`.
- [ ] 2.2 Keep every existing drawing and forgetting case passing.
- [ ] 2.3 Run every PDF engine's reading against every file in `tests/fixtures/` through the worker (the `engine-loads` shards) and record that no outcome changes.

## 3. Browser checks

- [ ] 3.1 Run `page-tree.spec.ts`, `uniform-requests.spec.ts`, `no-upload.spec.ts`, `thumbnails.spec.ts`, `merge-pdf.spec.ts` and `edit-pdf.spec.ts` on the phone and desktop projects; record that they pass.
- [ ] 3.2 Measure the row's time on `text.pdf` and the 110 MB file in Chromium, with PDF.js held back and not, and Merge PDF with 20 and 50 files, against `main`'s build; record in "As built".
- [ ] 3.3 Run the full unit suite, lint, type check, build, `weigh`, `check:worker`, `check:csp`, `check:seo` and `npm run spec`.

## 4. Records

- [ ] 4.1 Fill in "As built" in `design.md`; after merge, add the entry to `CLAUDE.md` "Where the project stands" and the owner questions under "Questions waiting for the owner", as well as in the pull request description.

## 5. Review

- [ ] 5.1 Run the review panel again on the new route (program manager, architect and security, whose stage 1 approvals were for the first route), then stage 2 (`review-panel` skill): code, security, privacy, architect and program manager; fix every must-fix finding behind a failing-first test; put the verdicts and the owner questions in the pull request description.
