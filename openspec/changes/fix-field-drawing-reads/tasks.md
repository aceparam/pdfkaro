# Tasks

This is a fix to two shipped tools' engines, not a new tool. It has no registry entry, page text, component or dependency, and no screenshots, because nothing on a page changes (as `fix-flatten-full-names` and `fix-flatten-font-lookup`). Run vitest one file at a time with `--maxWorkers=2`. Run heavy probes under the scratch `capped.sh` (6 GB). Never build in the main checkout, and leave port 4321 alone.

## 0. Order and the pure move

- [ ] 0.1 Build on `main` after `fix-flatten-font-lookup` (PR #61) is merged and archived. Verify `openspec/changes/archive/` holds `2026-12-05-fix-flatten-font-lookup`, and no other change is in progress under `openspec/changes/` apart from this one.
- [ ] 0.2 A pure move, in its own pull request with a stage 2 review (design decision 2), as entries 27, 29, 33, 36 and 41 did. Move `decodeContent`, `decodesContent`, `stepsOf`, `stepOf`, the step functions, `Output`, `maxContentBytes`, `maxSteps`, `DecodedContent`, `Spend` and the decoder's `Resolve` from `src/engines/content.ts` into `src/engines/decode.ts`. `content.ts` imports what it uses and re-exports what it exported, so no other import line changes. `PageTooLarge` and the tokenizer stay in `content.ts`. Add a `check:worker` rule that `decode.ts` never imports `content.ts`. Verify:
  - Grayscale PDF, Repair PDF and Fill a form give byte-identical outputs on every fixture, the trailer `/ID` aside where qpdf writes a fresh one. Compare their read outcomes too.
  - Their tests change only in import lines (`content-decode.test.ts` and `content-generated.test.ts` may import from `decode.ts`).
  - `check:worker` passes. The built files are the same 64, with `decode.ts` inlined into `content-*.js`.
  - Record `content-*.js`'s gzip size before and after.

## 1. Failing first

- [ ] 1.1 Add crafted-file writers to `tests/unit/flatten-files.ts`, re-exported from `flatten-helpers.ts` and `fill-helpers.ts`, never committed as fixtures:
  - `drawingBombForm(bytes, { need, value })`: the design's bomb, with `/NeedAppearances` and a value on the bomb field as asked. `tests/e2e/fill-files.ts` keeps its `drawingBomb`, or imports this one.
  - `edgeDrawingsForm(shapes)`: one text widget per shape of design "Measurements" ("Where the two readers differ": good, cut short, trailing data, bad Adler-32, `/Predictor 12`, `/Predictor 5`, raw deflate, `/F`, an array filter, empty).
  Verify each opens in qpdf (`--check` passes).
- [ ] 1.2 Before any engine change, add failing tests in `tests/unit/fields.test.ts` for the readers. Use a qpdf that records its arguments.
  - Neither `readDrawings` nor `measureDrawings` ever passes `--decode-level=generalized` (or any decode level but `none`).
  - The bomb gives `'over'` with no qpdf call holding more than the cap.
  - Each edge shape gives the design table's "Our decoder" column, with the good drawings beside raw deflate still read.
  - Raw data past the cap gives `'over'`.
  - Every widget and comment drawing of every fixture comes out with the same bytes (and sizes) as today's reader, recorded from today's reader before the change as an expected table in the test.
- [ ] 1.3 Add failing memory tests, each in a child process so `maxRSS` is the reader's own. Measured on head fa220c8 for the record: 1,941 ms and 1,164 MB, 3,446 ms and 1,239 MB, 1,794 ms and 1,160 MB.
  - Fill a form's read and job on `drawingBombForm(1 GiB)`.
  - Flatten PDF's read on `drawingBombForm(1 GiB, { need: true, value: true })`.
  - Each stays under the vitest baseline plus 150 MB and under 2 s.
  - The outcomes stay as today: the bomb field `left: cannot-check`, the other field fillable, Flatten `unsupported`.
- [ ] 1.4 Add failing tests in `tests/unit/fill-pdf-form.test.ts` for the copy count (design decision 6), with a counting qpdf.
  - `sharedFontForm(1000, 30000)`, with and without `direct`, and `sharedFontForm(2000, 100000)`, every field answered: each stops with `OutputLimit` before any `--generate-appearances` call, in under 3 s in Node (head: 14.9 s and 1.39 GB; 17.8 s and 1.40 GB; 32 s and 2.24 GB).
  - `sharedFontForm(1000, 30000, { own: true })` gives the file as today.
  - The same files with `junk`, through a shared indirect `/Resources` of 30,000 keys.
  - One answered field over the 30,000-entry list stops too, if one box's copy passes the bound. Otherwise add a case that does.
- [ ] 1.5 Add a failing test in `tests/unit/fill-pdf-form.test.ts` for decision 3: `edgeDrawingsForm` lists the raw-deflate, cut-short and `/F` fields as left (`cannot-check`) and every other field as fillable. Today every field with a drawing is left, because the call fails.

## 2. The engine: our own decoder for field drawings

- [ ] 2.1 In `src/engines/fields.ts`, change `readDrawings` and `measureDrawings` to take the plan's `Resolver` and the `Inflate` class (design decisions 1 and 2):
  - One fresh qpdf, also when there is nothing to read.
  - One call with `--decode-level=none --json-stream-data=inline` and the same cap.
  - Each drawing's dictionary taken from the resolver, its base64 turned into bytes one at a time, and unpacked with `decodeContent` and one `spend` across the call against the budget.
  - Fill keeps the bytes (`undefined` when `not-decoded`). Flatten keeps the sizes (`'over'` when any is not read). Both give `'over'` when the budget or the cap is passed.
  - Import `decode.ts`, never `content.ts`. Add a private `need` for `fflate`.
  - Update the header comments: these reads no longer call qpdf to unpack.
  Verify task 1.2 passes.
- [ ] 2.2 In `src/engines/tools/fill-pdf-form.ts` and `src/engines/tools/flatten-pdf.ts`:
  - Set `loads` to `{ read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] }`.
  - Pass the resolver and `Inflate` to the readers, in `formOf`, `makeInspect`'s fallback call and `judgeFile`.
  Verify tasks 1.3 and 1.5 pass, and `tests/unit/engine-loads.test.ts` and its shards pass with the new loads.
- [ ] 2.3 Update `scripts/check-worker.mjs`:
  - `fields.ts` may import `decode.ts` and never `content.ts`.
  - `decode.ts` never imports `content.ts`.
  - The summary line names both.
  Verify `npm run check:worker` passes after a build and fails on a scratch import of `content.ts` from `fields.ts` (not committed).
- [ ] 2.4 Update the `LICENSES.md` line for `fflate`, which now says it is fetched only by tools that can give several files and the picture tools: Fill a form and Flatten PDF also fetch it after every pick, to unpack field drawings with a limit. Verify `git diff main -- package.json package-lock.json` is empty.
- [ ] 2.5 Run the existing Fill a form, Flatten PDF, fields, Grayscale PDF and Repair PDF unit tests, one file at a time. All pass unchanged, apart from the expected-arguments tests of qpdf calls, which now expect `--decode-level=none`.
- [ ] 2.6 Build in this worktree with no end-to-end spec running. Run `npm run weigh`, `npm run check:worker`, `npm run check:csp` and `npm run check:seo`. Record in design "As built":
  - `decode-*.js`, `content-*.js`, `fields-*.js`, `fill-pdf-form-*.js` and `flatten-pdf-*.js` gzip sizes against `main`.
  - The built file count.
  - "Most fetched after a pick" (2,104.2 KB on `main`) and which page holds it.
  - Page weights, which must be unchanged.
- [ ] 2.7 Measure Flatten PDF measuring 80,000 drawings (`drawnFieldsForm(80,000, false, 1000, 20,000)`) before and after in Node (prototype: 4.4 s and 6.8–7.1 s), and the existing "Many field drawings measured" test. Record both in design "As built". If the time passes 10 s, stop and update the change.

## 3. The engine: Fill a form counts qpdf's copies

- [ ] 3.1 Move Flatten PDF's `unitsOf`, `leafUnits` and `weightOf` into `src/engines/fields.ts` as `copyWeigher(cap, longestNumber)`, and its `/DR`-font drawing charge as `drFontCopies(resourcesRaw, resolve, weigh)`, with no change in behaviour (design decision 6). Flatten step 3b calls them. Verify every Flatten PDF unit test passes unchanged and its copy counts on every fixture and the five real forms are the same as on `main` (`fill-kinds.pdf` 165, IRS 1040 9, SF 2809 459, every other 0).
- [ ] 3.2 In `src/engines/tools/fill-pdf-form.ts`:
  - Read with `readPages(…, { objects: true, numbers: true })`.
  - Keep `fromDr` on each `WidgetPlan` from `judgeText`'s `fontPlace` result.
  - Add `drawingCopies` to `limits` with its doc comment.
  - In `changesFor`, charge each changed widget qpdf redraws that has a drawing and a `fromDr` font `max(0, drFontCopies(…) − 5)` before anything is written. Throw `OutputLimit` past the bound.
  Verify task 1.4 passes.
- [ ] 3.3 Record in design "As built" the copy count with every field that can be filled changed: on every fixture and the five real forms (expected 0 everywhere, as measured), and on `sharedFontForm(2000, 20)` (about 82,000 units), an ordinary-looking crafted shape.
- [ ] 3.4 Set `limits.drawingCopies` by Flatten's rule (design decision 6):
  - Time and peak at the bound in Node for 2 boxes × one large list, 200 × 200, 2,000 × 20, a long name in the shared list, and a 1,000,000-digit number in it.
  - The costliest stays under 5 s at desktop × 3.5 and within 100 MB of the 2,000-field ordinary form.
  - Start at 80,000. Record the figures, and the bound chosen, in design "As built".

## 4. Every fixture and the real forms

- [ ] 4.1 Run Fill a form and Flatten PDF (read, then the job: Fill with the first field that can be filled answered, Flatten its job) on every file in `tests/fixtures/` and on the IRS 1040, W-9, W-4, 8822 and SF 2809. Run on `main` and after, with `Date.now` fixed (design decision 7).
  - Compare every read outcome and every output's sha-256, the trailer `/ID` included.
  - Record in design "As built" that none changed. If any did, stop and update the change.
  - The prototype already gave all 38 the same.
- [ ] 4.2 Verify the existing fixture loops in `fill-pdf-form.test.ts`, `flatten-pdf.test.ts` and `flatten-stage2.test.ts` pass unchanged, and that the qpdf instance count tests still see 5 at read and 7 or 4 in a job for Fill a form, and one judging qpdf for Flatten PDF.

## 5. Worker wiring

- [ ] 5.1 Confirm no worker change beyond the declared loads: `fflate` is already in `toolLibrary` and `libraryOrder`. Verify `git diff main -- src/workers/ src/widget/ src/components/ src/hooks/ src/pages/ src/tools/ src/content/` is empty.

## 6. End-to-end and requests

- [ ] 6.1 Update `tests/e2e/fill-pdf-form.spec.ts` and `tests/e2e/flatten-pdf.spec.ts`:
  - Remove `/fflate-/` from their forbidden lists.
  - Flatten keeps `/content-/` forbidden and allows `/decode-/`.
  - Add one case each: the 1 GiB bomb built in the test (`drawingBombForm`, about 1 MB) picked at 360px and 1280px. On Fill a form the bomb field is listed as left and the other is filled. On Flatten PDF (asks to be drawn) the row says it cannot be flattened.
  - Record the page's memory over its baseline in Chromium, where the spec can read it (`add-fill-pdf-form` O1d: +3.09 GB on Fill a form before the thumbnail cap; the cap removed PDF.js's +2.08 GB).
- [ ] 6.2 Update `tests/e2e/uniform-requests.spec.ts` (and `request-record.ts` tables, if they list files) for the new read and job sets of `/fill-pdf-form` and `/flatten-pdf`, and for `decode-*.js` on Grayscale PDF, Repair PDF and Fill a form. Verify each phase fetches the same set for every input on those pages, including the bomb.
- [ ] 6.3 The no-upload tests of both tools run unchanged and pass. Every request is in the allowlist read from the build.
- [ ] 6.4 No screenshots: no page changes. Confirm `/fill-pdf-form` and `/flatten-pdf` still pass "Banned patterns" (no words changed). Confirm the Privacy draft's request paragraphs for both tools stay true: the qpdf instance counts are unchanged, and the added files depend on the tool only.

## 7. Checks

- [ ] 7.1 Run `npm run lint`, `npm run check`, `npm test` (one file at a time with `--maxWorkers=2` where run by hand), `npm run e2e -- --trace off` after the build with nothing building meanwhile, and `npm run spec`. All must pass, with no test skipped, disabled or weakened.
- [ ] 7.2 Write in design "As built" the measured figures of tasks 1.3, 2.6, 2.7, 3.3, 3.4 and 6.1, and any departure from the plan.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (`review-panel` skill), and settle every must-fix finding with failing-first tests. Put the verdicts, the measurements and the three owner questions (proposal, each with its default, none blocking) in the pull request description.

## Workflow follow-up

- After the pull request is merged, run `/opsx:archive`.
- Add the entry to "Where the project stands" in `CLAUDE.md`: Fill a form and Flatten PDF unpack field drawings from raw data with the shared decoder (`decode.ts`), never through qpdf; Fill a form counts qpdf's per-box copies (`limits.drawingCopies`); both load `fflate`. Mark `add-fill-pdf-form` O1d and `add-form-box-drawing` question 7 as settled by this change.
- Add the three owner questions, with their defaults, under "Questions waiting for the owner".
