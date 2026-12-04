# Tasks

A fix to a shipped tool's engine, not a new tool: no registry entry, page text, component or dependency, and no screenshots, because nothing on a page changes (as `fix-zlib-writer`). Run vitest one file at a time with `--maxWorkers=2`; never run a build while an end-to-end spec runs (`CLAUDE.md` entry 25).

## 0. Order

- [x] 0.1 Start the build only after `add-fill-pdf-form` (PR #55) is merged and archived; rebase this branch on that `main` first. Every diff and size in tasks 1.1, 5.1, 6.1 and 4.1's "before" outputs is measured against that `main`. Verify `git merge-base --is-ancestor <PR #55 merge commit> HEAD` and that `openspec/changes/archive/` holds `add-fill-pdf-form`.

## 1. Registry entry

- [x] 1.1 Confirm no registry change is needed: no tool, page, option or word is added. Verify `git diff main -- src/tools/ src/content/ src/components/ src/pages/ src/widget/` is empty at the end of the work.

## 2. Failing first

- [x] 2.1 Add crafted-file helpers to `tests/unit/flatten-files.ts` (its own writer, no Node module paths, so the end-to-end test can use them; re-exported from `flatten-helpers.ts`), built in the test, never committed as fixtures: `sharedLongName(units, kids, kind, { sharedString?, utf16? })` with one page, a node in `/Fields` holding a `/T` of `units` characters over `kids` kids that are not widgets, `kind` one of an ordinary text field with its own drawing, a text field asking readers to draw it, or no widget and one drawn square; `sharedString` makes each kid's own `/T` a reference to one shared indirect string of `units` characters; `utf16` writes the long `/T` as a UTF-16 string; `orphanWidgets(units, widgets)` (widgets on pages, not reached from `/Fields`, whose `/Parent` has a long `/T`); `deepKids(depth)` (a `/Kids` chain `depth` levels deep below `/Fields` over the long node); `longParents(nodes)` (a node in `/Fields` whose `/Parent` chain is `nodes` long); `parentLoop()` (two non-widget field nodes in `/Fields` whose parents loop, entered from two points); `directWidgets(listings)` (one direct widget dictionary with a `/Parent` to the long node, listed on enough pages to stay under 1,000 entries a page). Verify each file opens in qpdf (`--check` passes, apart from the loop file).
- [x] 2.2 Before any engine change, add failing tests in `tests/unit/flatten-stage2.test.ts`: `sharedLongName(512 * 1024, 2000, …)` for each of the three kinds, with `sharedString`, and with `utf16`; `orphanWidgets`; `deepKids(33)`; `longParents(20000)`; `parentLoop()`; and `directWidgets` past the bound. Each gives `{ kind: 'doubt', doubt: 'full-names' }` from `planOf`, `{ kind: 'unsupported' }` from `makeInspect`, and the job rejects with `refusedSentence`, each within 5 s of wall time and with no qpdf call carrying `--flatten-annotations` (a counting `tools` wrapper). `deepKids(32)` is not turned away for its depth (the edge). Verify each new turn-away fails on the current code; record the current job's time and Node RSS on one kind (expected about 80 s and about 2.2 GB, then qpdf exit 2) with a separate measuring script, never in the test suite.
- [x] 2.3 Add guards expected to pass before and after: `fieldsFile(20, 1000)` and `drawnFieldsForm(100000, …)` as in the existing round 3 tests are not turned away by the new bound; a form of 100,000 widgets with full names of about 35 units over 3 to 4 levels (about 3.9 million counted) flattens (or, if past the shared reading caps, its plan is `flatten`); a form of 2,000 fields under a parent with a 400-unit `/T` flattens; the bound at the edge (a small `limits.fullNames` with the exact total flattens, one unit less turns away), as Fill a form's edge test.

## 3. The engine

- [x] 3.1 In `src/engines/fields.ts`, widen `fullNameWork`'s `nodes` to `Iterable<string | Dict>`: a reference memoised and counted once a call as today, a dictionary counted every time it is given, from its parent's memoised length and depth (same loop and 32-step rules) plus its own `/T` length and one step (design decision 3). Remove the `reachedFields` wrapper, which has no production caller left after task 3.2; point its tests in `tests/unit/fields.test.ts` at `reachedFieldsOf(…).reached`. Verify in `tests/unit/fields.test.ts`: given references only it returns exactly what it returns today on every existing case and on Fill a form's crafted files; a direct widget given 1,000 times under a 1,000-unit parent adds 1,000 × (1,000 + 1 + its own `/T` + its steps); a direct widget whose parent chain loops gives `Infinity`; and Fill a form's tests pass unchanged.
- [x] 3.2 In `src/engines/tools/flatten-pdf.ts`: add `fullNames` to `limits` with its doc comment and `full-names` to `Doubt`; in `plan`, after the "nothing to flatten" and XFA-only checks and before step 2, call `reachedFieldsOf` (turn away on `cut`); build one `Set` of every widget reference on a page united with every reached node, then add each direct widget entry once per page listing by iterating `pageArrays`; count with `fullNameWork` against `bounds.fullNames` (design decision 1); reuse `reached` in step 3 in place of `reachedFields`. Verify tasks 2.2 and 2.3 pass, and `flatten-pdf.test.ts` and `flatten-stage2.test.ts` pass unchanged otherwise.
- [x] 3.3 Calibrate the bound: for three shapes (plain names over many kids; a UTF-16 Chinese `/T`; a long leaf under 31 empty-named ancestors), a file whose count is exactly `limits.fullNames` (flattened) and one unit past it (turned away); the job's time and Node maxRSS in a separate process, and the same file on `/flatten-pdf` in Chromium (time and memory over baseline). Set the figure from the worst shape: keep 8 MiB if every job stays within 5 s and 100 MB over the same file with short names in Node, otherwise lower it until it does and check task 2.3 still passes. Then measure one large file (the 110 MB form of `add-flatten-pdf`, or a padded equivalent) with names at the bound, in Node and Chromium, and record its peak beside Flatten PDF's owner question (11). Record every figure in design "As built".
- [x] 3.4 Measure, and record in "As built": whether qpdf names a direct widget dictionary (its job time on `directWidgets` against the same file with a short parent name); and the PDF.js widget-name shape found at stage 1 (200 and 800 widgets on a page under a shared 1 MB `/T`) on `/flatten-pdf` in Chromium after this change: time and memory of the thumbnail read and whether the row is turned away. Change nothing for PDF.js here; name the figures in the pull request as handed to the shared thumbnail cap.

## 4. Every fixture

- [x] 4.1 Run Flatten PDF on every file in `tests/fixtures/`, on `main` (after task 0.1) and after, and check each output byte for byte, trailer `/ID` included, and each read outcome unchanged. Record in "As built" the largest full-name total and the deepest `/Kids` level and `/Parent` chain among the fixtures and the test forms of task 2.3. Verify the existing fixture loop in `flatten-pdf.test.ts` passes unchanged.

## 5. Worker wiring

- [x] 5.1 Confirm no worker change: the outcome is the existing `unsupported`, and the job's failure the existing refusal. Verify `git diff main -- src/workers/ src/hooks/` is empty.

## 6. Build, page and end-to-end

- [x] 6.1 Build, then run `npm run weigh`, `npm run check:worker`, `npm run check:csp` and `npm run check:seo`; record `fields-*.js` and `flatten-pdf-*.js` gzip sizes beside `main` in "As built".
- [x] 6.2 Add one end-to-end case to `tests/e2e/flatten-pdf.spec.ts`: `sharedLongName(512 * 1024, 2000, 'drawn-widget')` built in the test and picked on `/flatten-pdf` at 360px and 1280px; the row says "Cannot be flattened by this tool", the page "<name> cannot be flattened by this tool." with the advice and "Choose another file", no main button. Run the whole spec and the `/flatten-pdf` part of `uniform-requests.spec.ts` unchanged otherwise (turned-away path, no-upload test and request sets the same).
- [x] 6.3 No screenshots: no page changes. Confirm `/flatten-pdf` still passes "Banned patterns" (no words changed).

## 7. Checks

- [x] 7.1 Run `npm run lint`, `npm run check`, `npm test`, `npm run e2e -- --trace off` (after the build, nothing building meanwhile) and `npm run spec`. All pass, with no test skipped, disabled or loosened.
- [x] 7.2 No dependency is added or changed. Verify `git diff main -- package.json package-lock.json LICENSES.md` is empty.
- [x] 7.3 Write the `CLAUDE.md` "Where the project stands" line for this change once merged, saying that item 1 of `add-fill-pdf-form` design "Found, not changed" (Flatten PDF's full-name bound) is done, and that the PDF.js widget-name cost is handed to the shared thumbnail cap. Do not edit the archived `add-fill-pdf-form` artifacts.

## 8. Review

- [x] 8.1 Run the review panel, stage 2 (`review-panel` skill), settle every must-fix finding with failing-first tests, and put the verdicts and the two owner questions (proposal, default keep, not blocking) in the pull request description.
