# Tasks

## 0. Before the build

- [ ] 0.1 Move Flatten PDF's pure field rules (`daFont`, the `/DA` grammar, the flag bits, the font and encoding check, `drawable`, `textOf`) into `src/engines/fields.ts`, add `actions` (which of `/K`, `/F`, `/V`, `/C` a widget or its chain has) to `widgetSettingsReader`, and move `measureDrawings` into `src/engines/qpdf-json.ts` (design decision 2a), with no change in behaviour, in its own pull request with a stage 2 review. Verify: Flatten PDF's output byte-identical on every fixture (trailer `/ID` aside), its tests change only in import lines, `check:worker` passes, and any new built file (`fields-*.js`) is named in that pull request.
- [ ] 0.2 Confirm `add-form-fields` is merged and archived with the contract of design decision 2b (outcome, guard, state, component, holds, sending, words, `answer-refused`, no-fields notice, dynamic import); where it settled anything differently, update this change's spec and design first. Verify: `npx openspec show form-fields --type spec` (or the capability it created) matches decision 2b, and `npm run spec` passes.
- [ ] 0.3 Record the owner's answer to question A (left as they are, or drawn in this change with alternative D). If drawn, revise proposal, spec, design and these tasks before task 1.1. Verify: the answer is in `CLAUDE.md` "Owner decisions" and the artifacts match it.

## 1. Registry entry

- [ ] 1.1 Add the `fill-pdf-form` entry to `src/tools/registry.ts` right after `sign-pdf`, with the words of design decision 11 (`formFields`, `unsupportedHeading`, `unsupportedAdvice`, result notes), and the `edit` hub's new description (under 155 characters) and sentence. Verify: `tests/unit/registry.test.ts` (entry, order, hub words, lengths, related slugs published, `formFields` present exactly when the engine declares `'form-fields'`) passes.

## 2. Engine

- [ ] 2.1 Add to `src/engines/fields.ts`: field identity (nearest node with a text-string `/T`, by reference), full names, label cleaning (NFC, controls and direction characters to "�", spaces, 200 characters with "…"), and the fill rules of decision 4 that are not Flatten's (WinAnsi only; font looked up in the widget's `/AP /N` resources, then `/DR`). Verify: `tests/unit/fields.test.ts` covers each, and Flatten PDF's tests pass unchanged.
- [ ] 2.2 Write `plan` in `src/engines/tools/fill-pdf-form.ts` (decisions 3, 4, 7, 8): catalog through trailer `/Root`; every page's `/Annots` entry by entry with the 100,000 bound; fields in page and box order with `alsoOn`; kinds; labels; radio and drop-down words; each `left` reason; the per-field and whole-file bounds stopping at the first passed; the description list of decision 2b. Verify: the `plan` tests of task 3.1.
- [ ] 2.3 Write `loads`, `inspect` and `run` (decisions 5, 6, 9): `readPdf`, `plainCopy`, `readPages`, `plan`, the measurement call started for every readable file; in the job the `fieldCount` check, every answer checked before writing (`AnswerRefused`), the first update (values, button states, `/NeedAppearances`, `/XFA` removed, `/Annots` set aside under `/PDFkaroAll` one pair per distinct array, a planted key replaced) with `--generate-appearances --object-streams=disable` through `writePageUpdate` with `intermediate: true`; the re-read; the second update (`/Annots` restored, key deleted, `/NeedAppearances` put back when the file had it) with the final write and `--check`; each update counted through `pageUpdateWriter` against the budget of decision 8; the text-work sum before the first call. Each qpdf lives only inside its step. Verify: the engine tests of task 3.1.
- [ ] 2.4 Stop condition: if any row of the measurement table cannot be answered by these steps, or a hostile case of the threats table does not finish in time proportional to its size, stop and take it back to the owner. Verify: recorded in `design.md` under "As built" either way.

## 3. Engine unit tests

- [ ] 3.1 Write `tests/unit/fill-pdf-form.test.ts` and `tests/unit/fill-helpers.ts` as the design's Tests list them, including every bound at its edge and one past it, P1 and P2, labels, the untouched fields byte for byte, `/Annots` order, `/NeedAppearances` restored, `/XFA` removed, answers refused, the `fieldCount` check, the drawing bomb, a planted key, the unplain-file update pinned, seven instances in every job and five at read, and no thrown message holding a field name, label, value, answer, password or file name. Verify: each test file passes alone with `npx vitest run <file> --maxWorkers=2`.
- [ ] 3.2 Add section 21 to `tests/fixtures/make.mjs` making `fill-kinds.pdf` and `fill-xfa.pdf` with their `SECRET-` markers (design decision 14), and describe them in `tests/fixtures/README.md`; add both to every tool's fixture lists with their observed outcomes. Verify: running `make.mjs` twice gives the same bytes for both, the other unencrypted fixtures are unchanged, and every tool's fixture loop passes.
- [ ] 3.3 Run the tool against every file in `tests/fixtures/` and record each outcome in `tests/fixtures/README.md` under "Fill a form" (fields listed and which are left, no fields, turned away, damaged, password), filling one field where any can be filled, and listing which `SECRET-` markers remain in each output and why. Add `fill-pdf-form` to an `engine-loads` shard. Verify: the README table matches the design, the multilingual file shows no fields, and the shard passes.
- [ ] 3.4 Measure and record in `design.md`: read (time to ready) and job on `form.pdf`, `fill-kinds.pdf`, a 2,000-field form, the 110 MB file and 120,000 pages, and each hostile bound at its edge, time and peak memory in Node (`maxRSS`, read and job in separate processes) and in Chromium against the shared ceilings. Verify: the figures are in "Measurements" or "As built".

## 4. Worker wiring

- [ ] 4.1 Confirm the worker gives the engine `qpdf` in both steps; that a ready outcome with fields reaches the page through the guard; `fields: []` shows the no-fields notice; `unsupported` the tool's notice with "Choose another file"; `AnswerRefused` as `answer-refused`; `OutputLimit` as `output-limit`. Verify: `tests/unit/engines-match-registry.test.ts`, `client.test.ts` and the e2e test of 6.1 pass.
- [ ] 4.2 Build, then confirm with `npm run check:worker` that `fill-pdf-form-*.js` is its own file loaded late and which shared built files the job fetches (`fields-*.js` expected since task 0.1); name any new one in the pull request and in the other tools' expectations. Verify: `check:worker` passes.

## 5. Page and page text

- [ ] 5.1 Check the built `/fill-pdf-form` page: title, description, heading, sentence, the row once `form.pdf` is read, the field list, the main button and its held sentence, the status line. Verify: the e2e test in 6.1.
- [ ] 5.2 Write `src/content/tools/fill-pdf-form.md` as design decision 12 gives it, 250 to 500 words, marked as a draft. Add the Fill a form paragraph and request sentences (decision 13) to `src/pages/privacy.astro`, guarded in `tests/unit/privacy-page.test.ts`. Verify: `npm test` (that file alone) and `npm run check:seo` pass; a word count is between 250 and 500.

## 6. End-to-end test

- [ ] 6.1 Write `tests/e2e/fill-pdf-form.spec.ts`, importing `test` from `tests/e2e/fixtures.ts`, at 360px and 1280px: the page; "Getting ready"; two files dropped; not a PDF; `form.pdf` read with focus on the first field, the held main button, a tick and a typed answer, the job, the result notes and the downloaded file read back; `fill-kinds.pdf` with every kind and every reason shown, a refused Hindi answer and a too-long answer beside their fields; another file replacing the form forgets the answers; `password.pdf` with a wrong and the right password; `text.pdf` with the no-fields notice; an XFA-only form turned away; `damaged-xref.pdf` with "Choose another file" and the Repair link; Cancel keeping the answers; "Start again" forgetting them; keyboard only (Space, arrow keys, Enter in a text field doing nothing); the status announcements. Verify: `npm run e2e -- --trace off tests/e2e/fill-pdf-form.spec.ts` passes.
- [ ] 6.2 Add "Fill a form: a 2,000-field form blocks the page for no more than 100 ms at a time" to `tests/e2e/performance.spec.ts` (reading, the first 200 fields, "Show the next 200 fields", typing, the job, at CPU ×4). Verify: it passes five times in a row in Chromium.

## 7. No-upload and uniform-requests tests

- [ ] 7.1 Write the no-upload tests in the same spec: `qz7form.pdf` (a protected form with `SECRET-` names, tooltips and values) filled with its password, `SECRET-ANSWER` typed and choices made; `qz7none.pdf` (no fields) and `qz7xfa.pdf` (turned away) picked; every file name and stem, the password, names, tooltips, values and answers (plain and URL-encoded) in the secret list. Add `/fill-pdf-form-/` to other tools' forbidden lists. Verify: the spec and every other tool's no-upload test pass.
- [ ] 7.2 Add `/fill-pdf-form` to `tests/e2e/uniform-requests.spec.ts` and `tool-files.ts` with `form.pdf`, `fill-kinds.pdf`, `text.pdf`, `fill-xfa.pdf`, `damaged-xref.pdf` and `password.pdf`, recording the named instance-count differences at read time and the same count in every job. Verify: the spec passes.

## 8. Screenshots

- [ ] 8.1 Take screenshots of `/fill-pdf-form` at 360px and 1280px, light and dark, of: empty; `form.pdf` read; `fill-kinds.pdf` read (top of the list, a radio group, left fields, "Show the next fields" where shown); a refused answer; password field; working; result with its notes; no fields; turned away; damaged. Check each against "Banned patterns" in `SPEC.md`. Verify: the screenshots are attached to the pull request.

## 9. Checks and review

- [ ] 9.1 `LICENSES.md`: confirm no new line is needed (no dependency added). Verify: `git diff LICENSES.md` is empty.
- [ ] 9.2 Run lint, the type check, unit tests (one file at a time, `--maxWorkers=2`), the build, `weigh` (the page stays about 80 KB), `check:worker`, `check:base`, `check:csp`, `check:seo`, end-to-end tests, `npm audit` and `npm run spec`. Verify: each passes.
- [ ] 9.3 Write this tool's hand checks for issue #7 (`issue-7-hand-checks.md` in this change): filled `form.pdf`, `fill-kinds.pdf` and a real government or bank form opened in Chrome, Firefox, Adobe Reader and macOS Preview (answers drawn in their boxes, left fields unchanged, answers changeable again, no save prompt on closing in Adobe Reader); `fill-xfa.pdf` in Adobe Reader; printing; browsers and phones (a long form at 360px, phone keyboards, a native drop-down); keyboard and screen reader (page headings, radio groups, left reasons, refused answers); the multilingual file. Verify: the file exists and lists each check.
- [ ] 9.4 When the pull request opens, name in it: the measurements; the owner's decisions of 1 Dec 2026 and the answer to question A; questions 1 to 13 with their defaults; the task 0.1 move and `add-form-fields` it builds on; the request differences; and the hand checks waiting in issue #7. Verify: the pull request description holds each.
- [ ] 9.5 Run the review panel (see the review-panel skill), stage 2, and resolve its findings. Verify: the panel's verdicts are in the pull request description, using `.github/pull_request_template.md`.

## Workflow follow-up

- Run the review panel, stage 1, on this plan, settle its findings in these artifacts, and then propose `add-form-fields` from design decision 2b.
- After the pull request is merged, run `/opsx:archive`, add the entry to "Where the project stands" in `CLAUDE.md`, and add questions 1 to 13 to "Questions waiting for the owner".
