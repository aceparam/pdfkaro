# Tasks

A fix to two shipped tools' engines, not a new tool: no registry entry, page text, component or dependency, and no screenshots, because nothing on a page changes (as `fix-flatten-full-names`). Run vitest one file at a time with `--maxWorkers=2`; never run a build in the same tree while an end-to-end spec runs (`CLAUDE.md` entry 25).

## 0. Order

- [ ] 0.1 Build on `main` after `add-thumbnail-cap` (PR #59) is merged and archived. Verify `openspec/changes/archive/` holds `2026-12-05-add-thumbnail-cap` and no other change is in progress under `openspec/changes/` apart from this one. Every "before" output in task 4 is taken from that `main`.

## 1. Registry entry

- [ ] 1.1 Confirm no registry change: no tool, page, option or word is added. Verify at the end that `git diff main -- src/tools/ src/content/ src/components/ src/pages/ src/widget/ src/workers/ src/hooks/` is empty.

## 2. Failing first

- [ ] 2.1 Add a crafted-form writer to `tests/unit/flatten-files.ts` (its own writer, no Node module paths, re-exported from `flatten-helpers.ts`, never committed as a fixture): `fontPlaceForm({ dr, own, value, need })`, one page, one text widget `/DA (/Helv 12 Tf 0 g)` with a drawing `/Tx BMC EMC`, where `dr` is the `/AcroForm /DR /Font /Helv` value or none, `own` is the drawing's `/Resources` (none, a resources dictionary with a `/Font /Helv` entry of a given value, or a dictionary with no `/Font`), `value` a PDF string and `need` whether the form asks readers to draw its fields. Verify each file of the design's table A to K passes `qpdf --check`.
- [ ] 2.2 Before any engine change, add failing tests in `tests/unit/flatten-pdf.test.ts`, one per case, with UTF-16 values where a letter is outside ASCII: A (`/DR` none, drawing WinAnsi Helvetica, `it's` and `Zoë`) gives a `flatten` plan and a new file in which PDF.js finds the value as typed; B (drawing Symbol, `abc`), C (drawing Helvetica with no encoding, `it's`), E (drawing entry `5`) and F (drawing entry a reference to a stream) each give `{ kind: 'doubt', doubt: 'widget' }` from `planOf`, `{ kind: 'unsupported' }` from `makeInspect`, and a job that rejects with `refusedSentence`; G (`null`) and H (a missing object) are judged with `/DR`'s font as today (guards that pass before and after); I and J (a field's or widget's own `/DR` holding Symbol, no drawing) flatten with `/DR`'s Helvetica as today. Run D (drawing Mac Roman Helvetica, UTF-16 `Zoë`) on the current code and record its plan in design "As built": after the change it must be turned away (Flatten's rule allows only plain ASCII in a font that is not WinAnsi). Verify A, B, C, E and F fail on the current code, and record each current outcome (for B and C, the text PDF.js reads from today's output: `αβχ`, `it’s`).
- [ ] 2.3 Add a qpdf measurement test in `tests/unit/flatten-pdf.test.ts` that runs qpdf's flattening call (`flattenFlags`) on A to K and checks, from qpdf's JSON of the output, which font object each drawing's `/Helv` names (A to D the drawing's font; E and F the entry as written; G to J `/DR`'s Helvetica; K no `/Helv` resource at all), so a qpdf upgrade that changes the order fails here. Verify it passes before and after the engine change (it describes qpdf, not our code).
- [ ] 2.4 Add failing tests in `tests/unit/fill-pdf-form.test.ts`: a form whose left-aligned text box's drawing lists `/Helv` as `5`, and one whose centred box does the same, with `/AcroForm /DR /Helv` a WinAnsi Helvetica, each list that field as left with "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards." and keep it byte for byte when another field is filled; the same with the entry `null` is listed as fillable and filled as today (a guard). Verify the first two fail on the current code.

## 3. The engine

- [ ] 3.1 In `src/engines/fields.ts`, add `fontPlace(fontName, drawingDict, acroForm, resolve, streamDict)`, moved from `fill-pdf-form.ts` with decision 2's rule: an entry in the drawing's `/Font` that is there (not `null`, not a reference to a missing object, a stream counting as there) ends the lookup, giving `{ value, dict, fromDr: false }` for a dictionary and `undefined` for anything else; otherwise `/AcroForm /DR /Font` as today. Remove `fieldFont`. Change `fontDraws` to `(font: Dict | undefined, strings, resolve)`, the same rule on the dictionary given. Rewrite the lookup tests in `tests/unit/fields.test.ts` for `fontPlace` over every combination the old equality test in `fill-pdf-form.test.ts` built (drawing none, `{}`, own font, resources by reference, `/Font` by reference, direct font, a string entry, another name, resources not a dictionary; forms none, `{}`, `/DR` by reference and direct, `/Font` by reference, a string entry), plus `null`, a missing object and a stream entry, each against an expected value written in the test; remove the equality test. Verify `fields.test.ts` passes.
- [ ] 3.2 In `src/engines/tools/fill-pdf-form.ts`, import `fontPlace` from `fields.ts`, remove the local copy, and call it in `survey` (`fontPlace(…)?.dict` where `fieldFont` was) and in the drawn-box step, passing `streamDict`. Verify task 2.4 passes and `fill-pdf-form.test.ts`, `form-fields.test.ts` and `fields.test.ts` pass otherwise unchanged.
- [ ] 3.3 In `src/engines/tools/flatten-pdf.ts`, in `judge`, look the font up with `fontPlace(font, dict, acroForm, resolve, streamDict)` where `dict` is the widget's drawing found for its drawing work (none without `/AP /N`), and call `fontDraws(found?.dict, strings, resolve)` at the same place as today (decision 3); remove the plan-wide `dr` and `fonts`. Verify tasks 2.2 and 2.3 pass, and `flatten-pdf.test.ts` and `flatten-stage2.test.ts` pass otherwise unchanged.

## 4. Every fixture

- [ ] 4.1 Run Flatten PDF and Fill a form (read, then each fixture loop's job) on every file in `tests/fixtures/`, on `main` (task 0.1) and after, with `Date.now` fixed, and compare every read outcome and every output byte for byte, trailer `/ID` included. Record in design "As built" that none changed, or stop and update the change if any did. Verify the existing fixture loops in `flatten-pdf.test.ts` and `fill-pdf-form.test.ts` pass unchanged.
- [ ] 4.2 Run the design's scratch survey again (not committed) on the IRS 1040, W-9, W-4 and 8822 and, if it can be downloaded, OPM's SF 2809: both tools' read outcomes and listed reasons before and after. Record the figures in "As built", or that SF 2809 could not be fetched.

## 5. Worker wiring

- [ ] 5.1 Confirm no worker change: the outcomes are the existing `unsupported` (Flatten) and `cannot-check` field reason (Fill), and the job's failure the existing refusal. Covered by task 1.1's empty diff.

## 6. Build, page and end-to-end

- [ ] 6.1 In a separate worktree with its own `npm ci` (or with no end-to-end spec running), build, then run `npm run weigh`, `npm run check:worker`, `npm run check:csp` and `npm run check:seo`; record `fields-*.js`, `flatten-pdf-*.js` and `fill-pdf-form-*.js` gzip sizes beside `main` in "As built". No built file is added or removed.
- [ ] 6.2 Add one end-to-end case to `tests/e2e/flatten-pdf.spec.ts`: case B built in the test with `fontPlaceForm` and picked on `/flatten-pdf` at 360px and 1280px; the row says "Cannot be flattened by this tool", the page "<name> cannot be flattened by this tool." with the advice and "Choose another file", and no main button. Run the whole spec, `tests/e2e/fill-pdf-form.spec.ts`, and the `/flatten-pdf` and `/fill-pdf-form` parts of `uniform-requests.spec.ts` (the no-upload tests and request sets unchanged).
- [ ] 6.3 No screenshots: no page changes. Confirm `/flatten-pdf` and `/fill-pdf-form` still pass "Banned patterns" (no words changed), and that Flatten PDF's page text (`src/content/tools/flatten-pdf.md`, "letters outside Western European ones … and a few rarer kinds") stays true for every file this change turns away.

## 7. Checks

- [ ] 7.1 Run `npm run lint`, `npm run check`, `npm test` (one file at a time with `--maxWorkers=2` where run by hand), `npm run e2e -- --trace off` after the build with nothing building meanwhile, and `npm run spec`. All pass, with no test skipped, disabled or loosened.
- [ ] 7.2 No dependency is added or changed. Verify `git diff main -- package.json package-lock.json LICENSES.md` is empty.
- [ ] 7.3 Write the `CLAUDE.md` "Where the project stands" line for this change once merged: Flatten PDF finds a field's font in qpdf's order through the one shared `fontPlace`; the `/Tx` editing stays in `fill-pdf-form.ts` until Flatten's box drawing; case K and the two character rules are recorded for later.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (`review-panel` skill), settle every must-fix finding with failing-first tests, and put the verdicts and the two owner questions (proposal, default, not blocking) in the pull request description.
