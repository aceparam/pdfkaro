# Tasks

This is a fix to two shipped tools' engines, not a new tool. It has no registry entry, page text, component or dependency, and no screenshots, because nothing on a page changes (as `fix-flatten-full-names` and `fix-flatten-font-lookup`). Run vitest one file at a time with `--maxWorkers=2`. Run heavy probes under the scratch `capped.sh` (6 GB). Never build in the main checkout, and leave port 4321 alone.

## 0. Order and the two moves

- [x] 0.1 Build on `main` after `fix-flatten-font-lookup` (PR #61) is merged and archived. Verify `openspec/changes/archive/` holds `2026-12-05-fix-flatten-font-lookup`, and no other change is in progress under `openspec/changes/` apart from this one.
- [x] 0.2 Two moves with no change in behaviour, in one pull request of their own with a stage 2 review (design decisions 2 and 6), as entries 27, 29, 33, 36 and 41 did.
  - **The decoder.** Move `decodeContent`, `decodesContent`, `stepsOf`, `stepOf`, the step functions, `Output`, `maxContentBytes`, `maxSteps`, `DecodedContent`, `Spend` and the decoder's `Resolve` from `src/engines/content.ts` into `src/engines/decode.ts`. `content.ts` imports what it uses and re-exports what it exported, so no other import line changes. `PageTooLarge` and the tokenizer stay in `content.ts`. Add a `check:worker` rule that `decode.ts` never imports `content.ts`.
  - **The copy weigher** (moved here from the old task 3.1 at stage 1, program manager). Move Flatten PDF's `unitsOf`, `leafUnits` and `weightOf` into `src/engines/fields.ts` as `copyWeigher(cap, longestNumber)`, and its `/DR`-font drawing charge as `drFontCopies(resources, indirect, resolve, weigh)` (with `copyUnitsOf` exported for step 3b's per-type charge). Flatten step 3b calls them.
  Verify:
  - Grayscale PDF, Repair PDF, Fill a form, Extract images and Flatten PDF give byte-identical outputs on every fixture, the trailer `/ID` aside where qpdf writes a fresh one (Flatten and Fill with `Date.now` fixed, `/ID` included). Compare their read outcomes too.
  - Flatten PDF's copy counts on every fixture and the five real forms are the same as on `main` (`fill-kinds.pdf` 165, IRS 1040 9, SF 2809 459, every other 0), and every Flatten PDF unit test passes unchanged.
  - Their tests change only in import lines (`content-decode.test.ts` and `content-generated.test.ts` may import from `decode.ts`).
  - `check:worker` passes. The built files are the same 64, with `decode.ts` inlined into `content-*.js`.
  - Record the gzip sizes of `content-*.js`, `fields-*.js` and `flatten-pdf-*.js` before and after.

## 1. Failing first

- [x] 1.1 Add crafted-file writers to `tests/unit/flatten-files.ts`, re-exported from `flatten-helpers.ts` and `fill-helpers.ts`, never committed as fixtures:
  - `drawingBombForm(bytes, { need, value })`: the design's bomb, with `/NeedAppearances` and a value on the bomb field as asked. `tests/e2e/fill-files.ts` keeps its `drawingBomb`, or imports this one.
  - `edgeDrawingsForm(shapes)`: one text widget per shape of design "Measurements" ("Where the two readers differ": good, cut short, trailing data, bad Adler-32, `/Predictor 12`, `/Predictor 2`, `/Predictor 5`, raw deflate, `/F`, an array filter, empty).
  - `predictorForm(parms, { need, value })`: one small lone Flate drawing (below Flatten's guess) with the `/DecodeParms` given, beside an ordinary field: `/Predictor 12 /Columns 4`, `/Predictor 2 /Columns 4`, and `/Predictor 12 /Columns 500000000` (the huge-row shape, about 1.2 KB).
  Verify each opens in qpdf (`--check` passes).
- [x] 1.2 Before any engine change, add failing tests in `tests/unit/fields.test.ts` for the readers. Use a qpdf that records its arguments.
  - Neither `readDrawings` nor `measureDrawings` ever passes `--decode-level=generalized` (or any decode level but `none`).
  - The bomb gives `'over'` with no qpdf call holding more than the cap.
  - Each edge shape gives the design table's "Our decoder" column, with the good drawings beside raw deflate still read.
  - Raw data past the cap gives `'over'`.
  - Stated `/Length`s adding up past the budget give `'over'` with exactly one fresh qpdf started and no call made on it (stage 1, security S3). Under the budget, the file's cap is `ceil(sum × 4 / 3) + Σ dictionaryRoom + 1,024 × ids + 4,096` (the dictionary room added at build, design decision 1).
  - The huge-row predictor drawing is not read, within about 150 MB.
  - A negative, a fractional and an indirect `/Length` each count as past the budget: `'over'`, one fresh qpdf started and no call made (stage 1, security L1).
  - Every widget and comment drawing of every fixture comes out with the same bytes (and sizes) as today's reader, recorded from today's reader before the change as an expected table in the test.
- [x] 1.3 Add failing memory tests, each in a child process so `maxRSS` is the reader's own. Measured on head fa220c8 for the record: 1,941 ms and 1,164 MB, 3,446 ms and 1,239 MB, 1,794 ms and 1,160 MB; the huge-row shape (security, stage 1) 1.64 GB for Fill's read and 2.55 GB for its read and job, and 1.92 GB for Flatten's job.
  - Fill a form's read and job on `drawingBombForm(1 GiB)`, and on `predictorForm(huge rows)` (stage 1, security S4).
  - Flatten PDF's read on `drawingBombForm(1 GiB, { need: true, value: true })`, and its read and job on `predictorForm(huge rows, { need: true, value: true })`.
  - Each stays under the vitest baseline plus 150 MB and under 2 s.
  - The bomb outcomes stay as today: the bomb field `left: cannot-check`, the other field fillable, Flatten `unsupported`. The huge-row shape: the field left in Fill a form, the file `unsupported` in Flatten PDF (today it plans to flatten).
- [x] 1.4 Add failing tests in `tests/unit/fill-pdf-form.test.ts` for the copy count (design decision 6), with a counting qpdf.
  - `sharedFontForm(1000, 30000)`, with and without `direct`, and `sharedFontForm(2000, 100000)`, every field answered: each stops with `OutputLimit` before any `--generate-appearances` call, in under 3 s in Node (head: 14.9 s and 1.39 GB; 17.8 s and 1.40 GB; 32 s and 2.24 GB). The job starts exactly four qpdf instances, as any job refused before writing does (stage 1, privacy P3).
  - `sharedFontForm(1000, 30000, { own: true })` gives the file as today.
  - The same files with `junk`, through a shared indirect `/Resources` of 30,000 keys.
  - One answered field over the 30,000-entry list stops too, if one box's copy passes the bound. Otherwise add a case that does.
- [x] 1.5 Add a failing test in `tests/unit/fill-pdf-form.test.ts` for decision 3: `edgeDrawingsForm` lists the raw-deflate, cut-short and `/F` fields as left (`cannot-check`) and every other field as fillable. Today every field with a drawing is left, because the call fails.

- [x] 1.6 Add failing tests in `tests/unit/flatten-stage2.test.ts` for design decision 8 (stage 1, security S1), with a qpdf that records its calls:
  - `predictorForm(/Predictor 12 /Columns 4)` and `(/Predictor 2 /Columns 4)`, asked to be drawn, below the guess: the plan asks to measure them (today it does not), and the job flattens them with the same bytes as on `main`.
  - `predictorForm(huge rows)`: `{ kind: 'doubt', doubt: 'text-work' }` at read time and in the job, with no flattening call.
## 2. The engine: our own decoder for field drawings

- [x] 2.1 In `src/engines/fields.ts`, change `readDrawings` and `measureDrawings` to take the plan's `Resolver` (design decisions 1 and 2). They get `Inflate` themselves, through one private `need(tools, 'fflate')` in `fields.ts`, and take no `Inflate` argument (stage 1, architect A4).
  - One fresh qpdf, also when there is nothing to read, and also when the stated sizes pass the budget.
  - The stated `/Length`s summed first, any `/Length` that is not a direct whole number from 0 up counting as past the budget: past the budget, `'over'` with no call. Check that the cap is a finite whole number before `capFile`. Otherwise one call with `--decode-level=none --json-stream-data=inline`, capped at `ceil(sum × 4 / 3) + 1,024 × ids + 4,096`.
  - Each drawing's dictionary taken from the resolver, its base64 turned into bytes one at a time, and unpacked with `decodeContent` and one `spend` across the call against the budget.
  - Fill keeps the bytes (`undefined` when `not-decoded`). Flatten keeps the sizes (`'over'` when any is not read). Both give `'over'` when the budget or the cap is passed.
  - Import `decode.ts`, never `content.ts`.
  - Update the header comments: these reads no longer call qpdf to unpack.
  Verify task 1.2 passes.
- [x] 2.2 In `src/engines/tools/fill-pdf-form.ts` and `src/engines/tools/flatten-pdf.ts`:
  - Set `loads` to `{ read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] }`.
  - Pass the resolver to the readers, in `formOf`, `makeInspect`'s fallback call and `judgeFile`.
  - In Flatten PDF's `judge`, add a lone Flate drawing whose `/DecodeParms` is present and not `null` to the drawings to measure, whatever the guess, and make `plan` ask to measure when any is unmeasured (design decision 8). Correct the comment above it.
  Verify tasks 1.3, 1.5 and 1.6 pass, and `tests/unit/engine-loads.test.ts` and its shards pass with the new loads.
- [x] 2.3 Update `scripts/check-worker.mjs` (design decision 2, stage 1 architect A3):
  - `fields.ts` may import `decode.ts` and never `content.ts`.
  - `decode.ts` has exactly one run-time import, `./zlib`, and type-only imports otherwise (as the `text-box.ts` rule does).
  - Following the built imports from `flatten-pdf-*.js`: `content-*.js` is refused and `decode-*.js` is required.
  - The decoder is found by a marker in exactly one built file, named `decode-[hash].js` (named in `astro.config.mjs` as `ccitt` is), never inlined into an engine, `content-*.js` or the worker.
  - `decode.ts` joins `lateSources`, with a marker only the decoder holds.
  - The summary line names each rule.
  Verify `npm run check:worker` passes after a build. Verify it fails, each on a scratch change that is not committed, on: an import of `content.ts` from `fields.ts`; a run-time import other than `./zlib` in `decode.ts`; and the decoder inlined into `flatten-pdf-*.js`.
- [x] 2.4 Update the `LICENSES.md` line for `fflate`, which now says it is fetched only by tools that can give several files and the picture tools: Fill a form and Flatten PDF also fetch it after every pick, to unpack field drawings with a limit. Verify `git diff main -- package.json package-lock.json` is empty.
- [x] 2.5 Run the existing Fill a form, Flatten PDF, fields, Grayscale PDF, Repair PDF and Extract images unit tests, one file at a time. All pass unchanged, apart from the expected-arguments tests of qpdf calls, which now expect `--decode-level=none`.
- [x] 2.6 Build in this worktree with no end-to-end spec running. Run `npm run weigh`, `npm run check:worker`, `npm run check:csp` and `npm run check:seo`. Record in design "As built":
  - `decode-*.js`, `content-*.js`, `fields-*.js`, `fill-pdf-form-*.js` and `flatten-pdf-*.js` gzip sizes against `main`, against the estimate (decoder half about 3.3 KB, tokenizer half about 4.8 KB).
  - What each of `/fill-pdf-form`, `/flatten-pdf`, `/grayscale-pdf`, `/repair-pdf` and `/extract-images-from-pdf` fetches after a pick, against `main` (estimates: about +7.2 KB, +11.8 KB, and one request with about +0.8 to 0.9 KB on the other three).
  - The built file count.
  - "Most fetched after a pick" (2,104.2 KB on `main`), which page holds it, and whether one of these five pages now does.
  - Re-state the figures in `proposal.md` (What Changes and owner question 3) and the design's page-budget paragraph.
  - Page weights, which must be unchanged.
- [x] 2.7 Measure Flatten PDF measuring 80,000 drawings (`drawnFieldsForm(80,000, false, 1000, 20,000)`) before and after in Node (prototype: 4.4 s and 6.8–7.1 s), and the existing "Many field drawings measured" test. Record both in design "As built". If the time passes 10 s, stop and update the change.

## 3. The engine: Fill a form counts qpdf's copies

The weigher and the `/DR`-font charge are already in `fields.ts` from task 0.2.

- [x] 3.1 In `src/engines/tools/fill-pdf-form.ts`:
  - Read with `readPages(…, { objects: true, numbers: true })`.
  - Keep `fromDr` on each `WidgetPlan` from `judgeText`'s `fontPlace` result.
  - Add `drawingCopies` to `limits` with its doc comment.
  - In `changesFor`, charge each changed widget qpdf redraws that has a drawing and a `fromDr` font `max(0, drFontCopies(…) − 5)` before anything is written. Throw `OutputLimit` past the bound.
  Verify task 1.4 passes.
- [x] 3.2 Record in design "As built" the copy count with every field that can be filled changed: on every fixture and the five real forms (expected 0 everywhere, as measured), and on `sharedFontForm(2000, 20)` (about 82,000 units), an ordinary-looking crafted shape.
- [x] 3.3 Set `limits.drawingCopies` (design decision 6, departure 5):
  - Time and peak at the bound in Node for 2 boxes × one large list, 200 × 200, 2,000 × 20, a long name in the shared list, and a 1,000,000-digit number in it.
  - Judged as built: the copies' share of the costliest job at the bound, beyond the ordinary 2,000-box form (which alone takes about 5.1 s at desktop × 3.5), stays small, and every shape stays within 100 MB of that ordinary form. (Flatten's rule, the whole job under 5 s at × 3.5, failed for 2,000 × 20, 6.2 s, as the ordinary form alone passes 5 s.)
  - Start at 80,000. Record the figures, and the bound chosen, in design "As built".

## 4. Every fixture and the real forms

- [x] 4.1 Run Fill a form and Flatten PDF (read, then the job: Fill with the first field that can be filled answered, Flatten its job) on every file in `tests/fixtures/` and on the IRS 1040, W-9, W-4, 8822 and SF 2809. Run on `main` and after, with `Date.now` fixed (design decision 7).
  - Compare every read outcome and every output's sha-256, the trailer `/ID` included.
  - Record in design "As built" that none changed. If any did, stop and update the change.
  - The prototype already gave all 38 the same.
- [x] 4.2 Verify the existing fixture loops in `fill-pdf-form.test.ts`, `flatten-pdf.test.ts` and `flatten-stage2.test.ts` pass unchanged, and that the qpdf instance count tests still see 5 at read and 7 or 4 in a job for Fill a form, and one judging qpdf for Flatten PDF.

## 5. Worker wiring

- [x] 5.1 Confirm no worker change beyond the declared loads: `fflate` is already in `toolLibrary` and `libraryOrder`. Verify `git diff main -- src/workers/ src/widget/ src/components/ src/hooks/ src/pages/ src/tools/ src/content/` is empty.

## 6. End-to-end and requests

- [x] 6.1 Update `tests/e2e/fill-pdf-form.spec.ts` and `tests/e2e/flatten-pdf.spec.ts`:
  - Remove `/fflate-/` from their forbidden lists. Flatten keeps `/content-/` forbidden.
  - The required-file lists (stage 1, privacy P2): `/fflate-/`, `/zlib-/` and `/decode-/` on both tools. Also `/decode-/` in `grayscale-pdf.spec.ts`, `repair-pdf.spec.ts` and `extract-images.spec.ts`.
  - Add one case each: the 1 GiB bomb built in the test (`drawingBombForm`, about 1 MB) picked at 360px and 1280px. On Fill a form the bomb field is listed as left and the other is filled. On Flatten PDF (asks to be drawn) the row says it cannot be flattened.
  - Record the page's memory over its baseline in Chromium, where the spec can read it (`add-fill-pdf-form` O1d: +3.09 GB on Fill a form before the thumbnail cap; the cap removed PDF.js's +2.08 GB).
- [x] 6.2 Update `tests/e2e/uniform-requests.spec.ts` (and `request-record.ts` tables, if they list files) for the new read and job sets of `/fill-pdf-form` and `/flatten-pdf`, and for `decode-*.js` on Grayscale PDF, Repair PDF, Fill a form and Extract images. Add rows built with `madeFile` (stage 1, privacy P1):
  - `/flatten-pdf`: `drawingBombForm(1 GiB, { need: true, value: true })`, job false (the measured path, turned away).
  - `/fill-pdf-form`: `drawingBombForm(1 GiB)`, job true, and `edgeDrawingsForm`, job true.
  Verify each phase fetches the same set for every input on those pages, the new rows included.
- [x] 6.3 The no-upload tests of both tools run unchanged and pass. Every request is in the allowlist read from the build.
- [x] 6.4 No screenshots: no page changes. Confirm `/fill-pdf-form` and `/flatten-pdf` still pass "Banned patterns" (no words changed). Confirm the Privacy draft's request paragraphs for both tools stay true: the qpdf instance counts are unchanged, and the added files depend on the tool only. Reread the Fill a form paragraph's sentence on a job turned away before writing (`src/pages/privacy.astro`, line 208 on fa220c8): a copy-bound refusal starts four instances, as task 1.4 checks, so the sentence covers it (stage 1, privacy P3).

## 7. Checks

- [x] 7.1 Run `npm run lint`, `npm run check`, `npm test` (one file at a time with `--maxWorkers=2` where run by hand), `npm run e2e -- --trace off` after the build with nothing building meanwhile, and `npm run spec`. All must pass, with no test skipped, disabled or weakened.
- [x] 7.2 Write in design "As built" the measured figures of tasks 1.3, 2.6, 2.7, 3.2, 3.3 and 6.1, and any departure from the plan.

## 8. Review

- [x] 8.1 Run the review panel, stage 2 (`review-panel` skill), and settle every must-fix finding with failing-first tests. Put the verdicts, the measurements and the three owner questions (proposal, each with its default, none blocking) in the pull request description.

## Workflow follow-up

- After the pull request is merged, run `/opsx:archive`.
- Add the entry to "Where the project stands" in `CLAUDE.md`: Fill a form and Flatten PDF unpack field drawings from raw data with the shared decoder (`decode.ts`), never through qpdf; Fill a form counts qpdf's per-box copies (`limits.drawingCopies`); both load `fflate`. Mark `add-fill-pdf-form` O1d and `add-form-box-drawing` question 7 as settled by this change.
- Add the three owner questions, with their defaults, under "Questions waiting for the owner".
- Fill a form (4): 2,000 boxes take about 5.1 s at the phone estimate on an ordinary form, 6.2 s at the copy bound.
- Task 7.1's end-to-end item: tick once CI's full run on port 4321 (including `sign-pdf` and `performance`) passes.

Ticked after merge: CI's full run on PR #63 (head 35f3ca5) passed 1,420 end-to-end tests in 29.0 min, `sign-pdf` and `performance` included, and 3,775 unit tests; the panel's verdicts are in the pull request.
