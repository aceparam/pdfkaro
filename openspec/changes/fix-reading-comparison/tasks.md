# Tasks

No registry entry, engine, page, page text, dependency or `LICENSES.md` line changes in this change.

## 1. Worker

- [ ] 1.1 In `src/workers/worker-core.ts`, make `pdfjsAgrees` await `settledOrHeld()` before checking `postedPrepared`, so every ready reading with a walk is compared once the set settles, held to the limit (design decisions 1 and 2); update its comment and the reading's comment.

## 2. Unit tests

- [ ] 2.1 In `tests/unit/page-tree-worker.test.ts`, replace "a reading never waits for PDF.js" with failing-first tests: (a) a reading that ends before PDF.js arrives posts nothing until it arrives, then opens, compares and posts once; (b) the same with a stand-in document counting other pages posts `damaged` once; (c) past the hold the outcome is posted uncompared and a later drawing is still compared; (d) a set whose thumbnail code fails posts the qpdf outcome. Run them against the old code first and record that (a) and (b) fail.
- [ ] 2.2 Keep every existing comparison case passing unchanged.
- [ ] 2.3 Run every PDF engine's reading against every file in `tests/fixtures/` through the worker (the `engine-loads` shards) and record that no outcome changes.

## 3. Browser checks

- [ ] 3.1 Run the uniform-requests e2e (`tests/e2e/uniform-requests.spec.ts`), the no-upload tests and `page-tree` e2e checks in Chromium; record that they pass unchanged.
- [ ] 3.2 Measure the row's time on `text.pdf` and the 110 MB file in Chromium, with PDF.js held back and not, and on a first pick with a throttled link (Fast 3G); record in "As built".
- [ ] 3.3 Run the full unit suite, lint, type check, build, `weigh`, `check:worker`, `check:csp`, `check:seo` and `npm run spec`.

## 4. Records

- [ ] 4.1 Fill in "As built" in `design.md`; after merge, add the entry to `CLAUDE.md` "Where the project stands" and the owner question.

## 5. Review

- [ ] 5.1 Run the review panel, stage 2 (`review-panel` skill): code, security, privacy and architect at least; fix every must-fix finding behind a failing-first test; put the verdicts and the owner question in the pull request description.
