# Tasks

A change to a shipped tool's engine and page text, not a new tool: no registry entry, component, option, built file or dependency. Run vitest one file at a time with `--maxWorkers=2`; never run a build while an end-to-end spec runs (`CLAUDE.md` entry 25). Real forms are fetched into a scratch folder for measuring only, never committed.

## 0. Order

- [ ] 0.1 Start the build only after `fix-flatten-full-names` (PR #56) is merged and archived; rebase this branch on that `main` first (and on `add-thumbnail-cap` if it has merged, re-running its checks). Verify `git merge-base --is-ancestor <PR #56 merge commit> HEAD`, that `openspec/changes/archive/` holds `fix-flatten-full-names`, and that `npx openspec validate --all --strict` passes after the rebase (both changes touch `fill-pdf-form`'s spec; this one modifies other requirements than "Bounded work on hostile files").

## 1. Registry entry

- [ ] 1.1 Confirm no registry change: no tool, page, option, failure kind or word in `src/tools/` changes. Verify `git diff main -- src/tools/ src/components/ src/widget/ src/workers/ src/hooks/` is empty at the end of the work.

## 2. The engine

- [ ] 2.1 Failing first: add `tests/unit/text-box.test.ts` and `tests/unit/standard-widths.test.ts` with the cases of design "Tests" (codes, widths and refusals, each layout's numbers worked by hand, automatic size at its edges and the 4 pt floor, escaping of `(`, `)`, `\`, `€`, `ÿ`, written bytes read back by `content.ts`' tokenizer as one `/Tx` part, no exponent or NaN for random bounded inputs, the table against pdf-lib). Verify they fail because the modules do not exist.
- [ ] 2.2 Write `scripts/standard-widths.mjs` and generate `src/engines/standard-widths.ts` (design decision 8: 8 tables of WinAnsi codes 32 to 255, Courier as 600, Adobe's notice and how it was derived in the header). Verify `standard-widths.test.ts` passes and the file is about 1.1 KB by gzip.
- [ ] 2.3 Write `src/engines/text-box.ts` (design decisions 3 and 4): `fontWidths`, the WinAnsi code table, `daParts`, the one-line, comb and several-line layouts, automatic size, escaping, and the `/Tx` part's content, each a pure function counting its work. Verify `text-box.test.ts` passes.
- [ ] 2.4 Failing first in `tests/unit/fill-pdf-form.test.ts`: every row of design decision 2 at its edge and one past it; `fill-kinds.pdf`'s `lines`, `comb`, `centred` and `right` listed as text fields and filled (value; drawing outside the `/Tx` part byte for byte; `Old` gone; PDF.js text extraction finds each answer, its position within 0.01 pt of decision 4's numbers); the list box still left; the crafted forms of design "Tests", built in memory in `tests/unit/fill-helpers.ts`, never committed (a `/Widths` font, `/MissingWidth`, an unmeasurable font, comb without `/MaxLen`, comb and several-line together, `/MK /R 90` with no drawing, a drawing of lines only, an unbalanced inside, a centred drop-down, a several-line value holding a line break, widgets of one field with different `/Q`, automatic size per kind, a centred pair sharing one drawing); a drawn box kept byte for byte through qpdf's call; every untouched field byte for byte; text work at the bound and one past it (`OutputLimit`, no file); instance counts 5 / 7 / 4; no thrown message holding a field name, label, value or answer. Verify each new case fails on the current engine for the right reason.
- [ ] 2.5 In `src/engines/tools/fill-pdf-form.ts`: the judge (decision 2; the four kinds no longer `cannot-fill-yet`; list boxes and several-line values with a line break still are); the drawing checks in `finish` (one `/Tx` part with balanced insides, or a drawing that shows nothing); `changesFor` writing each drawn widget's stream (decision 5) and leaving it out of `redrawn`; the text work and `budgetFor` (decision 7). Verify tasks 2.1 to 2.4 pass, and every existing test in `fill-pdf-form.test.ts`, `fields.test.ts` and `form-answers.test.ts` passes with only the `fill-kinds.pdf` expectations for these four fields changed (each such change listed in the pull request).
- [ ] 2.6 Add the `check:worker` rule (no engine but `fill-pdf-form` imports `text-box.ts`; `text-box.ts` and `standard-widths.ts` import no qpdf, `content.ts` or page code). Build and record `fill-pdf-form-*.js` gzip size beside `main`, the same list of built files, and `fields-*.js` byte for byte. Verify `npm run check:worker` and `npm run weigh` pass.

## 3. Measurements

- [ ] 3.1 On the five real forms (scratch folder): the field counts by kind and reason before and after (expected 90 then 257 fillable text boxes); fill every hard box with the sample answers of design "Measurements" through the engine, and compare word positions with poppler's own drawing (`pdftotext -bbox`) and PDF.js's text positions; record the figures in design "As built". Stop and update the design if any form's horizontal offset passes 2 pt or baseline 3 pt.
- [ ] 3.2 Time and Node maxRSS, each in its own process: the 110 MB form's job with a centred box changed (against `main`'s job changing a left box); the crafted form at the text-work bound; Chromium job time on the same. Stop if the 110 MB job's peak passes `add-fill-pdf-form`'s recorded 1.14 GB by more than 20 MB.

## 4. Every fixture

- [ ] 4.1 Run Fill a form on every file in `tests/fixtures/` before and after: every read outcome and every output byte for byte the same except `fill-kinds.pdf`'s list (the four fields now fillable, so its form key changes) and jobs that change those four. Update `tests/fixtures/README.md`'s `fill-kinds.pdf` row (which fields are filled and which left). Verify the fixture loop in `fill-pdf-form.test.ts` passes.

## 5. Worker wiring

- [ ] 5.1 Confirm no worker change: the outcomes, messages and failure kinds are the existing ones. Verify `git diff main -- src/workers/` is empty and the `engine-loads` shard for `fill-pdf-form` passes (still `qpdf` only).

## 6. Page and page text

- [ ] 6.1 Update `src/content/tools/fill-pdf-form.md` (design decision 10): "Which fields can I fill in?", "Why can some fields not be filled?" and the new "What if my answer is longer than its box?", marked as a draft, 250 to 500 words. Verify the page-text test and `npm run check:seo` pass, and the page passes "Banned patterns" (no banned word, no capitals for emphasis, no exclamation mark).
- [ ] 6.2 Confirm the Privacy draft needs no change (no new data leaves the page or the worker). Verify `privacy-page.test.ts` passes unchanged.

## 7. End-to-end and no-upload

- [ ] 7.1 Add to `tests/e2e/fill-pdf-form.spec.ts`, at 360px and 1280px: `fill-kinds.pdf`'s four boxes listed as text fields with their limits, filled by keyboard (Enter in the several-line field moves to the next control), downloaded and read back (values and drawn text). Verify the whole spec passes.
- [ ] 7.2 Run the no-upload test (with `SECRET-ANSWER` typed into a centred and a several-line box) and the `/fill-pdf-form` part of `uniform-requests.spec.ts`; both pass with no change to their allowlists or request sets.

## 8. Screenshots

- [ ] 8.1 Screenshots at 360px and 1280px, light and dark: `/fill-pdf-form` with `fill-kinds.pdf` read (the four boxes now as fields) and its result. Then the filled boxes drawn by PDF.js (the site's PDF to PNG in Chromium) and by poppler for `fill-kinds.pdf` and the five real forms, beside poppler's own drawing of the same values; real forms' images are kept out of the repo and attached to the pull request only.

## 9. Licences

- [ ] 9.1 Add the `LICENSES.md` line for the width data (Adobe Core 14 AFM metrics as carried by `@cantoo/pdf-lib`, MIT; notice kept in the generated file). Verify `git diff main -- package.json package-lock.json` is empty.

## 10. Checks

- [ ] 10.1 Run `npm run lint`, `npm run check`, `npm test` (one file at a time where memory needs it), the build, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run e2e -- --trace off` (nothing building meanwhile) and `npm run spec`. All pass, with no test skipped, disabled or loosened.
- [ ] 10.2 Write the hand checks for issue #7 (the four kinds in Acrobat Reader, Preview, Chrome, Firefox and when printed, on `fill-kinds.pdf` and the five real forms; automatic size; a box clicked and edited in Acrobat afterwards) and the `CLAUDE.md` "Where the project stands" line for when this is merged. Do not edit the archived `add-fill-pdf-form` artifacts.

## 11. Review

- [ ] 11.1 Run the review panel, stage 2 (`review-panel` skill), settle every must-fix finding with failing-first tests, and put the verdicts and the five owner questions (proposal; defaults; question 1 a scope question) in the pull request description.

## Workflow follow-up

- Archive the change once the pull request is merged and Fill a form passes "Definition of done".
