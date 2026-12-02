# Tasks

The contract is `add-fill-pdf-form` design decision 2b (60901d1). This change is built after `add-fill-pdf-form` task 0.1 (`src/widget/marks.ts`) and merged before `add-fill-pdf-form` is built.

## 0. Before the build

- [ ] 0.1 Confirm `add-fill-pdf-form` task 0.1 is merged and `src/widget/marks.ts` exports the mark cleaning unchanged (`markUnnamed` and its fast test). If it is not merged, stop. If it exports something else, update design decision 3 before building. Verify: `git log` shows the merge, and `src/widget/marks.ts` exists on the base branch.

## 1. Registry entry

- [ ] 1.1 Add `FormFieldsWords` (design decision 10) as an optional `formFields` on `ToolWidgetWords` in `src/tools/registry.ts`. No tool gets it. Extend `tests/unit/registry.test.ts` with the tool-registry delta's checks: plain words, all five reasons and three turned-away reasons, `unsupportedHeading` present, one file, no `options`; `answers`, `fieldCount` and `formKey` refused as any tool's option or preset key; the two new character rules refused for a text. Extend `tests/unit/engines-match-registry.test.ts`: `formFields` if and only if the engine declares `'form-fields'`. Each check gets a failing test entry or engine. Verify: `npm run check`, and `npx vitest run tests/unit/registry.test.ts tests/unit/engines-match-registry.test.ts --maxWorkers=2` pass with every existing tool unchanged.

## 2. Engine contract

- [ ] 2.1 In `src/engines/types.ts` add `LeftReason`, `TurnedAwayReason`, `FormField`, the form `ready` outcome, the widened `unsupported` reason and `'form-fields'` in `DeclaredOutcome` (design decision 1). Add `src/widget/form-limits.ts` (decision 2). In `src/widget/option-values.ts`, add `FieldCharacterRule` and the `'plain-ascii'` and `'plain-ascii-no-quotes'` sets, keeping `TextRule.characters` as `CharacterRule` (decision 4). Add `src/widget/form-answers.ts` with `Answer`, `answerProblem`, `formKeyOf`, `acceptedAnswers` and `AnswerRefused` (decision 5). Verify: `npm run check` and the tests of 3.1.
- [ ] 2.2 In `src/workers/messages.ts`, export `isInspectOutcome` with the form shape and the turned-away reasons (decision 3), and add `answer-refused` to the failure kinds. In `src/workers/worker-core.ts`, check every reading outcome with `isInspectOutcome` and the widened `declared` before posting (including the no-reader path), and map `'AnswerRefused'` to `answer-refused`. Then run every engine on every file in `tests/fixtures/` through the worker's check. Verify: the tests of 3.2 pass, and the `engine-loads-a..d` shards pass unchanged with the check in place.

## 3. Unit tests for the contract

- [ ] 3.1 Write `tests/unit/form-answers.test.ts` as the design's Tests list it, including the character-rule sizes (95 and 93). Verify: `npx vitest run tests/unit/form-answers.test.ts --maxWorkers=2` passes.
- [ ] 3.2 Add the form cases to `tests/unit/messages.test.ts` (every limit at its edge and one past, extra and `undefined` keys, unknown kinds, rules and reasons, marks, empty words, `alsoOnMore`, the turned-away reasons, `answer-refused`) and to `tests/unit/worker-core.test.ts` (a test engine declaring `'form-fields'`: well-formed posted; malformed, ready without fields, or no reader each the engine's failure; an undeclared engine giving fields or a turned-away reason refused; `AnswerRefused` mapped with nothing else on the message). Verify: both files pass alone with `--maxWorkers=2`, and their existing cases pass unchanged.

## 4. State, rules and worker wiring

- [ ] 4.1 In `src/widget/state.ts`, add `form`, `answers`, `fieldsShown`, `FileEntry.turnedAway`, `answer-set`, `fields-shown-more` and `answer-refused`, kept and cleared as design decision 7 says. Add `src/widget/form-fields.ts` (decision 6). In `src/widget/options.ts`, export the refused-character sentence (named letters, or "Some characters cannot be used.") and use it from `textSentence` with no change in what it gives. In `src/widget/failures.ts`, add the `answer-refused` sentence, and give `unreadableNotice` the turned-away reason's advice. Verify: new cases in `tests/unit/state.test.ts`, `tests/unit/form-fields.test.ts`, `tests/unit/failures.test.ts` and `tests/unit/options.test.ts`, each file alone with `--maxWorkers=2`, with existing cases unchanged.
- [ ] 4.2 In `src/hooks/useToolRun.ts`, add `setAnswer(field, value)` and `showMoreFields()`, and make `jobOption()` return `answersToSend(state.form, state.answers)` for a tool with `formFields` (decision 8). Nothing else is held outside the reducer, and `clear` already resets. Verify: in `tests/unit/client.test.ts`, a form outcome passes through the real `ToolClient`; a run built with `answersToSend` and `jobOptions` carries the answers once in `options`, and no thumbnail, close, prepare or inspect message holds a marked answer (fake worker).

## 5. Page

- [ ] 5.1 Add `src/components/FormFieldList/` with `FormFieldList.tsx` and `FormFieldList.module.css` (design decision 9): hand-written CSS, the site's tokens, controls at least 2.75rem, the control edge, corners of 4px, a full-width `select`, the radio look copied from `ChoiceGroup` on purpose, and `overflow-wrap: anywhere` on labels. In `ToolWorkspace`, import it statically, draw it after the large-file notices and before the actions while listing once the file is read, move focus to its heading by the existing rule, add `formHold` to `ready` and the tied sentence, say a field's sentence once when it appears or changes, wire `onEnter` to `nextTarget`, wire show more with its focus move and announcement, and draw the no-fields notice (focus to its heading, main button shown and waiting, described by it). Verify: `FormFieldList` markup tests in `tests/unit/components.test.tsx` as the design's Tests list them, with every existing component test unchanged.
- [ ] 5.2 Build, then confirm that no page changes before a pick apart from chunk names, and record the workspace chunk's gzip size beside the last build's, the tool worker file's growth, and any new built file (`marks-*.js` or `form-limits-*.js`). If a new built file appears, add it to `check:worker`'s and `uniform-requests.spec.ts`'s expectations. If the workspace chunk grows by more than 8 KB by gzip, stop and take it to the owner (design, "Page weight"). No page text: no page shows a form yet. Verify: `npm run build`, `npm run weigh` and `npm run check:worker` pass, with the figures recorded in `design.md` under "As built".

## 6. End-to-end test

- [ ] 6.1 No end-to-end test in this change, as no published page lists form fields. Every existing end-to-end test must pass unchanged. Fill a form's tasks 6.1 and 6.2 are the first browser tests of the list, its keyboard path and its performance. Verify: `npm run e2e -- --trace off` passes.

## 7. No-upload test

- [ ] 7.1 No request, storage or address is added, and the existing no-upload tests pass unchanged. Fill a form's no-upload test (its task 7.1) marks labels, values and answers as secrets. Verify: the existing no-upload tests pass.

## 8. Screenshots

- [ ] 8.1 No page changes how it looks, so no screenshots. The pull request says so, and Fill a form's pull request carries the list at 360px and 1280px, light and dark, and at 200% text (its task 8.1). Verify: the pull request description says so.

## 9. Checks and review

- [ ] 9.1 Run the tools against every file in `tests/fixtures/`. Every reading outcome passes the worker's new check, and no tool's outcome changes (task 2.2). No form engine exists yet. Verify: the `engine-loads` shards and every tool's fixture loop pass, and `tests/fixtures/README.md` needs no change.
- [ ] 9.2 `LICENSES.md`: no change, as no dependency is added. Verify: `git diff LICENSES.md` is empty.
- [ ] 9.3 Run lint, the type check, unit tests (one file at a time, `--maxWorkers=2`), the build, `weigh`, `check:worker`, `check:base`, `check:csp`, `check:seo`, end-to-end tests, `npm audit` and `npm run spec`. Verify: each passes.
- [ ] 9.4 Run the review panel (see the review-panel skill), stage 2, and resolve its findings. The pull request names: decision 2b as the contract; the table "What 2b left open" with each settlement; the dependency on `add-fill-pdf-form` task 0.1; that the worker's new check applies to every tool; the workspace chunk growth; the shared words as drafts for the owner's text review; and that it is merged before `add-fill-pdf-form`. Verify: the panel's verdicts are in the pull request description, using `.github/pull_request_template.md`.

## Workflow follow-up

- After the merge, run `/opsx:archive` and add the entry to "Where the project stands" in `CLAUDE.md`.
- Then `add-fill-pdf-form` task 0.2: check this change against decision 2b and update that change for the settled items 1, 2, 3 and 6 (the third character rule and `plainAsciiNoQuotes`, `alsoOnMore`, a word for every choice, `formKeyOf` from `form-answers.ts`), and its engine imports `acceptedAnswers` and `AnswerRefused` from `src/widget/form-answers.ts`.
