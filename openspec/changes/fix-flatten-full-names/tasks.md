# Tasks

A fix to a shipped tool's engine, not a new tool: no registry entry, page text, component or dependency, and no screenshots, because nothing on a page changes (as `fix-zlib-writer`). Run vitest one file at a time with `--maxWorkers=2`; never run a build while an end-to-end spec runs (`CLAUDE.md` entry 25).

## 1. Registry entry

- [ ] 1.1 Confirm no registry change is needed: no tool, page, option or word is added. Verify `git diff main -- src/tools/ src/content/ src/components/ src/pages/ src/widget/` is empty at the end of the work.

## 2. Failing first

- [ ] 2.1 Add crafted-file helpers to `tests/unit/flatten-helpers.ts` (built in the test, not committed as fixtures): `sharedLongName(units, kids, kind)` with one page, a node in `/Fields` holding a `/T` of `units` characters over `kids` kids that are not widgets, and `kind` one of: an ordinary text field with its own drawing, a text field asking readers to draw it, or no widget and one drawn square; `deepKids(depth)` (a `/Kids` chain `depth` levels deep below `/Fields` over the long node); `longParents(nodes)` (a widget whose `/Parent` chain is `nodes` long); `parentLoop()` (two non-widget field nodes in `/Fields` whose parents loop, entered from two points); `directWidgets(listings)` (one direct widget dictionary with a `/Parent` to the long node, listed on enough pages to stay under 1,000 entries a page). Verify the helpers' files open in qpdf (`--check` passes, apart from the loop file).
- [ ] 2.2 Before any engine change, add failing tests in `tests/unit/flatten-stage2.test.ts`: `sharedLongName(512 * 1024, 2000, …)` for each of the three kinds, `deepKids(33)`, `longParents(20000)` and `parentLoop()` each give `{ kind: 'doubt', doubt: 'full-names' }` from `planOf`, `makeInspect` gives `{ kind: 'unsupported' }`, and the job rejects with `refusedSentence`, each within 5 s of wall time and with no qpdf flattening call (a counting `tools` wrapper sees no call carrying `--flatten-annotations`). Verify each fails on the current code; for one kind, record the current job's time and Node RSS (expected about 80 s and about 2.2 GB, then qpdf exit 2) by a separate, skipped-by-default measuring script, never in the test suite.
- [ ] 2.3 Add guards expected to pass before and after: `fieldsFile(20, 1000)` and `drawnFieldsForm(100000, …)` as in the existing round 3 tests are not turned away by the new bound; a form of 2,000 fields under a parent with a 400-unit `/T` flattens; the bound at the edge (a small `limits.fullNames` with the exact total flattens, one unit less turns away), as Fill a form's edge test.

## 3. The engine

- [ ] 3.1 In `src/engines/fields.ts`, give `fullNameWork` an optional `direct: Iterable<Dict> = []`, each counted every time it is given: its parent's memoised length and depth (same loop and 32-step rules) plus its own `/T` length and one step (design decision 3). Verify in `tests/unit/fields.test.ts`: with no `direct` it returns exactly what it returns today on every existing case; a direct widget given 1,000 times under a 1,000-unit parent adds about 1,000 × 1,002; a direct widget whose parent chain loops gives `Infinity`.
- [ ] 3.2 In `src/engines/tools/flatten-pdf.ts`: add `fullNames` to `limits` with its doc comment and `full-names` to `Doubt`; in `plan`, after the "nothing to flatten" and XFA-only checks and before step 2, call `reachedFieldsOf` (turn away on `cut`), count every widget reference on a page plus every reached node, and every direct widget entry, with `fullNameWork` against `bounds.fullNames` (design decision 1); reuse the `reached` set in step 3 in place of `reachedFields`. Verify tasks 2.2 and 2.3 pass, and `flatten-pdf.test.ts` and `flatten-stage2.test.ts` pass unchanged otherwise.
- [ ] 3.3 Measure qpdf at the bound: a `sharedLongName` file whose count is exactly `limits.fullNames` (flattened) and one unit past it (turned away), the job's time and Node maxRSS in a separate process, and the same file on `/flatten-pdf` in Chromium (time and memory over baseline). Keep 8 MiB if the job stays within 5 s and 100 MB over the same file with a short name in Node; otherwise lower the figure until it does and check task 2.3 still passes. Record the figures in design "As built".
- [ ] 3.4 Measure whether qpdf names a direct widget dictionary (its job time on `directWidgets` against the same file with a short parent name) and whether PDF.js's thumbnail read stays within the read's usual time on each crafted file of task 2.2 (in Chromium on `/flatten-pdf`). Record both in "As built"; change nothing for PDF.js here.

## 4. Every fixture

- [ ] 4.1 Run Flatten PDF on every file in `tests/fixtures/`, before and after, and check each output byte for byte, trailer `/ID` included, and each read outcome unchanged. Record in "As built" the largest full-name total and the deepest `/Kids` level and `/Parent` chain among the fixtures and the test forms of task 2.3. Verify the existing fixture loop in `flatten-pdf.test.ts` passes unchanged.

## 5. Worker wiring

- [ ] 5.1 Confirm no worker change: the outcome is the existing `unsupported`, and the job's failure the existing refusal. Verify `git diff main -- src/workers/ src/hooks/` is empty.

## 6. Build, page and end-to-end

- [ ] 6.1 Build, then run `npm run weigh`, `npm run check:worker`, `npm run check:csp` and `npm run check:seo`; record `fields-*.js` and `flatten-pdf-*.js` gzip sizes beside `main` in "As built".
- [ ] 6.2 Run `tests/e2e/flatten-pdf.spec.ts` and the `/flatten-pdf` part of `uniform-requests.spec.ts` unchanged: the turned-away path, the no-upload test and the request sets are the same. No new end-to-end test, as the page path is the existing turned-away one (unit tests cover the new cases).
- [ ] 6.3 No screenshots: no page changes. Confirm `/flatten-pdf` still passes "Banned patterns" (no words changed).

## 7. Checks

- [ ] 7.1 Run `npm run lint`, `npm run check`, `npm test`, `npm run e2e -- --trace off` (after the build, nothing building meanwhile) and `npm run spec`. All pass, with no test skipped, disabled or loosened.
- [ ] 7.2 Add a line for `CLAUDE.md` "Where the project stands" for this change once merged, and remove item 1 from the follow-ups named in `add-fill-pdf-form` design "Found, not changed" when that change is archived.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (`review-panel` skill: security, code, architect, privacy at least), settle every must-fix finding with failing-first tests, and put the verdicts and the owner questions (proposal) in the pull request description.
