# Design

## Context

See `proposal.md` for why. The contract is `add-fill-pdf-form` design decision 2b (on `claude/fervent-curie-3if62o` at 60901d1), with decisions 3, 4, 8 and 13 and that change's UX items. This design builds 2b; it does not re-decide it.

What is in the repo today:

- **Reading outcomes** (`InspectOutcome` in `src/engines/types.ts`): `ready` with pages (and `pixels` or `cost` for two tools), password, damaged, `unsupported` (optionally `browser`), `too-large`. Outcomes beyond the shared ones must be declared on the engine module (`outcomes`, `DeclaredOutcome`). The worker checks only that they were declared (`declared` in `worker-core.ts`).
- **The page's check** (`isOutcome` inside `isFromWorker`, `src/workers/messages.ts`). This checks every message the page receives. A message that fails it is dropped (`client.ts`, `receive`), so the request it answers is never settled.
- **Options** (`src/widget/options.ts`, `state.choices`) are fixed per tool in the registry. Text options are checked against `optionTexts` and `characterRules['standard-font']` (`option-values.ts`). Holds go through `optionsHold`, and Enter and focus rules are plain functions (`enterAction`, `focusMovesToOptions`, `readyKey`). `TextField` and `ChoiceGroup` draw one option each, with no hooks.
- **The job's options** are built by `jobOptions(preset, itemOption, options, choices, held)` in `useToolRun.start`. `itemOption` is what the page's items say (cuts, pages, turns or order). The registry test refuses an option key that a preset or the items use (`itemKeys`).
- **Forgetting:** `clear('all')` on "Start again" and `pagehide` resets the reducer to `initialState`. `added` starts from `initialState`, keeping only `choices` and `pictures`. A removed last file resets.
- **Batches:** `pageBatch` and `showMoreLabel` (`state.ts`, `format.ts`) for page grids; focus moves to the first new page.
- **The shared mark cleaning** (`toMark`, `hasToMark`, `markUnnamed`) is private to `src/engines/tools/pdf-to-text.ts` today. `add-fill-pdf-form` task 0.1, being built now, moves it unchanged into `src/widget/marks.ts`.

## Goals / Non-Goals

**Goals:**

- Build every item of 2b, so `add-fill-pdf-form` can be built on it with no change to the widget.
- Keep every rule a plain function tested in Node, and keep the component free of hooks except memoisation.
- Change nothing that any existing tool shows or sends.

**Non-Goals:**

- Reading a form (Fill a form's engine); the registry entry and words for Fill a form; any page text.
- A form in a tool of several files, or a form tool that also has registry options.
- A test-only page. The earlier shared pieces shipped none, and Fill a form's end-to-end test is the first browser test.

## Decisions

### 1. The types, beside the engines (`src/engines/types.ts`)

```ts
export type LeftReason = 'signature' | 'script' | 'read-only' | 'cannot-fill-yet' | 'cannot-check';
export type TurnedAwayReason = 'xfa-only' | 'too-many-fields' | 'too-large-to-check';
type FieldBase = { label: string; page: number; alsoOn?: number[]; alsoOnMore?: true; required?: true };
export type FormField =
  | (FieldBase & { kind: 'text'; value: string; maxLength: number; characters: FieldCharacterRule })
  | (FieldBase & { kind: 'check'; checked: boolean })
  | (FieldBase & { kind: 'radio' | 'choice'; choices: string[]; chosen: number | null })
  | (FieldBase & { kind: 'left'; why: LeftReason });
```

`InspectOutcome` gains `{ kind: 'ready'; pages: number; fields: FormField[]; formKey: string }` (no `pixels` or `cost` beside it). Its `unsupported` reason widens to `'browser' | TurnedAwayReason`. `DeclaredOutcome` gains `'form-fields'`. `FieldCharacterRule` is imported as a type from `option-values.ts`, as engines already import that module.

### 2. Limits written once: `src/widget/form-limits.ts`

`maxFields` 2,000; `fieldBatch` 200; `maxChoices` 500; `maxAllChoices` 20,000; `maxLabel` 200; `maxAnswer` 1,000; `maxAlsoOn` 20; `formKeyPattern` `/^[0-9a-f]{16}$/`. A plain module with no imports, read by `messages.ts`, `form-fields.ts`, `form-answers.ts` and (later) Fill a form's engine. Lengths count code points, as `textProblem` does.

### 3. The check, on both sides (`src/workers/messages.ts`, `worker-core.ts`)

`isOutcome` is exported as `isInspectOutcome` and accepts the form shape exactly:

- the outcome's keys exactly `kind`, `pages`, `fields`, `formKey`; `pages` a whole number, at least 1 when there are fields; `fields` a plain array of at most `maxFields`; `formKey` matching `formKeyPattern`;
- each field a plain object with exactly its kind's keys (optional keys may be absent, never `undefined`); `label` 1 to `maxLabel` code points; `page` from 1 to `pages`, and never less than the field before it;
- `alsoOn` 1 to `maxAlsoOn` whole numbers, strictly rising, each after `page` and at most `pages`; `alsoOnMore` only `true` and only with exactly `maxAlsoOn` pages; `required` only `true`;
- text: `maxLength` a whole number from 1 to `maxAnswer`; `value` a string of at most `maxLength` code points (it may be empty); `characters` one of the three rules;
- check: `checked` a boolean;
- radio and choice: `choices` a plain array of 1 to `maxChoices` strings, each 1 to `maxLabel` code points, the total over all fields at most `maxAllChoices`; `chosen` null or a whole number below `choices.length`;
- left: `why` one of the five reasons;
- every label, value and choice word unchanged by `marks.ts`'s cleaning (`markUnnamed(s) === s`, its fast test first). Labels and choice words must not be empty; values may be.

Every count is read before the strings, and a string's length is checked before it is scanned. The `unsupported` outcome accepts `reason` as `'browser'` or one of the three turned-away reasons.

**In the worker:** before posting `inspected`, `worker-core.ts` now calls `isInspectOutcome` and `declared` and throws (as the engine's failure) when either fails. This also covers the "no reader" path, which posts `ready` with 0 pages. `declared` gains: `ready` with `fields` if and only if the engine declares `'form-fields'`; a turned-away reason only with `'form-fields'`. Today the page drops a badly shaped message and leaves the row on "Getting ready". 2b's "anything else is the engine's failure" needs the worker to say so. This applies to every tool, but no existing engine gives such an outcome (task 2.2 runs every engine on every fixture through the check).

**Cost:** at the limits the outcome holds about 6.4 million characters (2,000 values of 1,000 and 20,000 choices of 200). The page checks it on the main thread with one regular-expression test per string. Fill a form's performance test (its task 6.2, a 2,000-field form at CPU ×4) measures it against the 100 ms rule.

### 4. Two more character rules (`src/widget/option-values.ts`)

`FieldCharacterRule = CharacterRule | 'plain-ascii' | 'plain-ascii-no-quotes'`. `characterRules` becomes `Record<FieldCharacterRule, ReadonlySet<number>>`: `'plain-ascii'` is U+0020 to U+007E (95 characters), and `'plain-ascii-no-quotes'` is the same less U+0027 and U+0060 (93). `TextRule.characters` stays `CharacterRule`, so a tool's typed text cannot name the new rules, and `ruleAdvice` is unchanged. The registry test also refuses them for a text (tool-registry delta).

2b names `'plain-ascii'` only. `add-fill-pdf-form` decision 4 also needs printable ASCII "without `'` and `` ` `` when the base is none or `/StandardEncoding`" (qpdf draws them as ’ and ‘ there). One rule for both would either let qpdf change letters without a word, or refuse "O'Brien" in the 54 SF 2809 Arial fields where qpdf draws `'` as itself. So there is a third rule. `add-fill-pdf-form` task 0.2 updates decisions 2b and 4 to name it, and its words gain `plainAsciiNoQuotes`.

### 5. The answer rule shared with engines: `src/widget/form-answers.ts`

This is a plain module that imports `option-values.ts` and `form-limits.ts`.

- `type Answer = string | boolean | number | null`.
- `answerProblem(raw, field)`: `cleanText`, then empty means no problem (it clears the field); else refused characters under the field's rule (each once, in typed order; a line break is refused like any other character), then length against `field.maxLength`.
- `formKeyOf(fields)`: 16 lowercase hex characters, a 64-bit FNV-1a over a fixed text of each field in order (its kind; for text, `maxLength` and `characters`; for radio and choice, the choice count). These are 2b's inputs. Labels, values and pages are not part of it, so it holds nothing a visitor typed.
- `acceptedAnswers(fields, formKey, sent)`: the cleaned answers when `sent` is a plain object whose `fieldCount` equals `fields.length` and whose `formKey` equals `formKey`, and whose `answers` is a plain array of 1 to `fields.length` plain two-item arrays, each `[index, value]` with a whole-number index in range, named once, not `left`, and a value of the field's kind (text: a string with no `answerProblem`, returned cleaned; check: boolean; radio and choice: a whole number below the choice count). Otherwise `undefined`. Sizes are read before values; only own keys count.
- `class AnswerRefused extends Error` (name `'AnswerRefused'`, message "The answers were refused.").

**Why a new file, not `option-values.ts`:** `option-values-*.js` is a built file shared by six engines. Form code there would grow what each of them fetches once Fill a form uses it. `form-answers.ts` will have one engine importer, so it is inlined into Fill a form's engine file. The page reads it too. 2b does not name this file. It holds only what both sides need.

### 6. The page's rules: `src/widget/form-fields.ts`

These are plain functions tested in Node. They import `form-answers.ts`, `form-limits.ts`, `format.ts` and `options.ts` (for the refused-character sentence, decision 9).

- `answerOf(field, answers)`: the answer held for a field, else its starting value (`value`, `checked` or `chosen`).
- `isChanged(field, answer)`: text, when `cleanText(answer) !== cleanText(field.value)` (an emptied field is changed); check, when it differs from `checked`; radio and choice, when it differs from `chosen` (back on "No choice" is unchanged).
- `fieldProblem(field, answers)`: a problem only for a changed text answer, so a current value in another script never holds the button.
- `formHold(form, answers)`: `null` | `{ kind: 'no-fields' }` | `{ kind: 'nothing-fillable' }` | `{ kind: 'answer', field }` | `{ kind: 'unchanged' }`, in that order. The first problem in list order is named.
- `answersToSend(form, answers)`: `{ answers, fieldCount, formKey }`, with only changed fields, in list order, texts cleaned. `{}` when there is no form.
- Words, all drafts: `limitHint(n)` "Up to 9 characters." / "Up to 1 character."; `alsoOnWords(pages, more)` "Also on page 3" / "Also on pages 3 and 5" / "Also on pages 3, 5, 7 and more"; `requiredLabel(label, required)` adds " (required)"; `needsChangeSentence(label, page)` "“Email address” on page 2 needs a change."; `tooLongSentence(length, max)` "This answer is 10 characters long. It can be up to 9."; `showMoreFieldsLabel(shown, total)` "Show the next 200 fields" / "Show the next field"; `shownFieldsAnnouncement(shown, total)` "Showing 400 of 2,000 fields".
- `nextTarget(fields, shown, index)`: the next field after `index` among those shown that is not `left`. When there is none, `'more'` while fields remain unshown, else `'main'`.
- `firstAdded(fields, from)`: the field that takes focus after "Show the next …": the first one added, whatever its kind.

### 7. The state (`src/widget/state.ts`)

`State` gains `form: { fileId: string; fields: readonly FormField[]; formKey: string } | null`, `answers: Readonly<Record<string, Answer>>` (field number as an own key) and `fieldsShown: number` (`fieldBatch`). `FileEntry` gains `turnedAway?: TurnedAwayReason` for an `unsupported` file with a reason.

- `inspected` with a ready outcome that has `fields` sets `form` for that file, clears `answers` and sets `fieldsShown` to `fieldBatch`. Any other outcome for `form.fileId` clears all three. A new reading means a new form.
- `added` starts from `initialState`, so a new file clears them, as decision 13 asks. `removed` of `form.fileId` clears them. `reset` ("Start again", `pagehide`) clears them.
- `started`, `progressed`, `finished`, `failed` and `back-to-files` keep them, so Cancel (`back-to-files`), a failure, "Go back to your file" and the result keep the answers. "Go back to your file" reads again only a file still being read, which has no form yet, so it never clears answers.
- `answer-set { field, value }` takes effect only while listing with a form, for a whole-number field in range that is not `left`, and for a value of its kind: a string, a boolean, a choice number in range, or `null` for a drop-down whose `chosen` is null. Anything else leaves the state as it was.
- `fields-shown-more` adds `fieldBatch`.

The answers are not written anywhere else. Unlike a new password they are held in the reducer, as a text option's raw value is: 2b puts them beside `choices`, and they are shown in the fields.

### 8. Sending and refusing (`useToolRun`, `worker-core.ts`, `failures.ts`)

`jobOption()` in `useToolRun` returns `answersToSend(state.form, state.answers)` for a tool with form words, so the form keys travel where the page's items' keys travel today. A form tool has no items' option. The reserved keys stop a preset or option from replacing them. `useToolRun` gains `setAnswer(field, value)` and `showMoreFields()`.

`FailureKind` gains `answer-refused`. `failureKind` maps an error named `'AnswerRefused'` to it, `messages.ts` lists it, and `failureSentence` gives "An answer could not be used. Go back to your file and check the fields." The one-file failure screen already offers "Go back to your file".

### 9. The component: `src/components/FormFieldList/`

It has no hooks other than `memo`, and it takes plain props: the fields shown, the answers, each field's problem sentence, the words, the ids, and stable callbacks (`onAnswer(field, value)`, `onEnter(field)`, `onShowMore()`). `ToolWorkspace` imports it statically, as it imports the other option components.

- An `h2` with `tabIndex={-1}` holds the tool's `listHeading`. Under it, the tool's `charactersNote`, shown when a text box is listed. Then the shown fields, grouped by page under `h3` "Page N". A page that runs past a batch keeps one heading, because the groups are made from the shown slice.
- One row per field, `memo` with the default shallow check. `field` objects come from the state and stay the same between renders, and the callbacks are stable, so typing redraws one row.
- **Text:** label (with "(required)"), the problem sentence between label and field (as `TextField`), `<input type="text">` with `autoComplete="off"`, `spellCheck={false}`, `enterKeyHint="next"`, no `name` or `maxLength`. Under it, the hint `limitHint(maxLength)`, then the tool's `plainAscii` or `plainAsciiNoQuotes` for those rules. The `aria-describedby` is the problem, then the hint, then the "Also on" words. Enter (through `pressesButton`, so a word being composed is left alone) calls `onEnter`.
- **Check box:** `<input type="checkbox">` with `autoComplete="off"`, its label beside it, the row at least 2.75rem tall.
- **Radio:** `<fieldset>` with the label as `<legend>`, one native radio button per choice, each a 2.75rem row (the `ChoiceGroup` look, copied into this module on purpose), `autoComplete="off"` on each, the shared name `${id}-f${n}`, and the "Also on" words tied to the fieldset.
- **Drop-down:** `<select autoComplete="off">`, `width: 100%`, `min-height: 3rem`, the site's control edge (`var(--control)`), `var(--field)` background and corners of 4px. Its first item is the tool's `noChoice` (value `""`) only when `chosen` is null. Long choices are cut by the browser's own control, never widened past the column.
- **Left:** the label in bold and the tool's sentence for its reason under it, in `var(--muted)`, with the "Also on" words. No control. The label paragraph has `tabIndex={-1}` only so focus can be put there after "Show the next …".
- **Show more:** a secondary button under the list, `showMoreFieldsLabel`. After a press, focus moves to `firstAdded`'s control (a text field, a check box, the chosen or first radio button, the drop-down, or a left field's label), and the status line says `shownFieldsAnnouncement`.
- **Ids:** `${base}-f${n}` for each control (`-c${k}` for each radio button), `-error`, `-hint`, `-also` beside it. `nextTarget` turns into a `focus()` on that id, the show-more button or `${toolId}-main`.

`ToolWorkspace` draws the list while listing once the file is read (`optionsShown`). It sits after the 100 MB and 20,000-page notices and just before the actions, so those notices stay by the row and above the list, as 2b asks. The list's heading takes focus through the existing `readyKey` and `focusMovesToOptions` rule, with "has a form" in place of "has options". With no fields, focus goes to the no-fields notice's heading instead. The main button's `ready` also needs `formHold === null`. The tied sentence is the tool's `unchanged` or `nothingFillable`, or `needsChangeSentence` for an answer problem. When a field's problem first appears or changes, the status line says that field's sentence once, as text options do.

**No fields:** a `Notice` with the heading "<name> " followed by the tool's `noFields.heading`, its advice, and "Choose another file" (removes the file). The main button stays shown and waiting, with its `aria-describedby` on the notice heading. 2b says it "holds the main button", which is read here as the button being shown and waiting, not hidden as it is for a damaged file. **Turned away:** `unreadableNotice` takes the entry's `turnedAway` and gives the tool's `formFields.turnedAway[reason]` as the advice under `unsupportedHeading`.

### 10. The words (`src/tools/registry.ts`)

```ts
formFields?: {
  listHeading: string; charactersNote: string; plainAscii: string; plainAsciiNoQuotes: string;
  charactersAdvice: string; unchanged: string; nothingFillable: string; noChoice: string;
  reasons: Record<LeftReason, string>;
  noFields: { heading: string; advice: string };
  turnedAway: Record<TurnedAwayReason, string>;
};
```

The registry test (tool-registry delta): `formFields` if and only if the engine declares `'form-fields'` (in `engines-match-registry.test.ts`, beside `tooLarge` and `browserCannot`); with it, `unsupportedHeading`, one file (`multiple` false, `minFiles` 1), no `options`, and plain words. `answers`, `fieldCount` and `formKey` join the keys no option or preset may use, for every tool. The new character rules are refused for a text. Each check fails on a test entry made wrong on purpose.

### 11. What 2b left open, and how this change settles it

| # | Left open | Settled |
| --- | --- | --- |
| 1 | `characters` lists two rules; decision 4 needs printable ASCII without `'` and `` ` `` for some fonts | a third rule, `'plain-ascii-no-quotes'` (decision 4 here); `add-fill-pdf-form` task 0.2 updates 2b and 4, and its words gain `plainAsciiNoQuotes` |
| 2 | "at most 20, then 'and more'": the shape has no way to say there are more | `alsoOnMore: true`, allowed only with exactly 20 pages |
| 3 | empty labels and choice words | refused by the check; the engine already falls back to "Field N" for a label and must give a word for every choice (from `/Opt` or the state name) or leave the field `cannot-check`. `add-fill-pdf-form` decision 3 gains that line in task 0.2 |
| 4 | field numbers | counted from 0 in the order listed; `fieldCount` is the list's length |
| 5 | who enforces the shape | the worker before posting and the page on receipt; the worker's check covers every tool and turns a bad outcome into the engine's failure |
| 6 | the form key | 16 lowercase hex characters, `formKeyOf` shared in `form-answers.ts` so the engine computes it the same way at read and job time and tests can compute it |
| 7 | where the engine's answer check lives | `acceptedAnswers` in `form-answers.ts`, which also refuses an empty list; an answer equal to the file's value is accepted |
| 8 | "changed" for text | compared after `cleanText` on both sides; emptied counts as changed |
| 9 | tools of several files or with options | refused by the registry test: a form tool takes one file and has no options |
| 10 | "holds the main button" with no fields | shown and waiting, described by the notice; focus to the notice heading |
| 11 | where Enter goes after the last field shown | "Show the next … fields" while fields remain, else the main button |
| 12 | focus after "Show the next" when the first added field is left | its label paragraph (`tabIndex={-1}`) |
| 13 | where the turned-away advice sits | `formFields.turnedAway`, under `unsupportedHeading` |
| 14 | a new reading of the same file | replaces the form and clears the answers |
| 15 | when the character note shows | only when a text box is listed |

Fill a form's spec and design already agree with 9, 10, 11 and 14. Items 1, 2, 3 and 6 change words or shapes in `add-fill-pdf-form` and are carried by its task 0.2.

## Page weight and late loading

Nothing loads before a pick that did not before. The island before a pick is unchanged, apart from the hash in the workspace chunk's name. The workspace chunk, fetched by every tool page after a pick, grows by the component, its CSS Module, `form-fields.ts`, `form-answers.ts`, `form-limits.ts`, the state, the guard and the words type. That is estimated at 3 to 5 KB by gzip, about 0.2% on "most fetched after a pick" (2,085.2 KB). The tool worker file grows by the check (about 1 KB). If `marks.ts` or `form-limits.ts` splits out as a built file of its own, it is named in the pull request and in `check:worker`'s and `uniform-requests.spec.ts`'s expectations, since every tool page would fetch it. **Stop condition:** if the workspace chunk grows by more than 8 KB by gzip, or any page before a pick changes by more than its chunk names, stop and take it to the owner. No WebAssembly timing changes.

## Threats

| Threat | Handling |
| --- | --- |
| A hostile file's labels, values or choice words reaching the page | cleaned by the engine; checked again on both sides against `marks.ts`'s rule and the limits; shown only as React text, never as markup or an attribute other than `value` |
| A huge or deep outcome from an engine bug | counts and lengths read before strings; at most 2,000 fields, 20,000 choices, 1,000 characters a value; extra keys refused |
| An export word, object number or field name leaking to the page | not in the shape; extra keys refused |
| Answers forged around the page | `acceptedAnswers` against the engine's own reading, with `fieldCount` and `formKey`; `AnswerRefused` before writing |
| An answer in an error message | `AnswerRefused` has a fixed message; the worker sends only the kind |
| Answers outliving the visitor's intent | cleared on "Start again", remove, replace, a new reading and `pagehide`; never in storage, the address or the console; `autocomplete="off"`; no `name` or form, so no form state is saved or submitted |
| Answers reaching PDF.js's worker | only the run message carries options; a client test checks every other message |
| Option or preset keys replacing the form keys | reserved by the registry test for every tool |
| A label that changes text direction or hides text | the mark cleaning's set, refused on both sides |
| Hostile file name | unchanged paths: shown as text, never in a message from the page |

## Tests

- `tests/unit/form-answers.test.ts`: `answerProblem` (empty, named and unnamed refused letters, a line break, length by code point, a value of 1,000), `formKeyOf` (stable, changes with kind, limit, rule and choice count, not with label, value or page), `acceptedAnswers` (every forged case of the tool-engines delta, own keys only, `__proto__`, sparse arrays, typed arrays, an empty list), and `AnswerRefused`'s message. `characterRules` for both new rules (exact sizes 95 and 93; `'` and `` ` `` in one and not the other).
- `tests/unit/form-fields.test.ts`: `answerOf`, `isChanged` (text after cleaning, emptied, back to start, "No choice"), `fieldProblem` (an unchanged other-script value has none), `formHold` order, `answersToSend` (only changed, in order, cleaned), every word function at 1 and many, `nextTarget` (skips left fields; `'more'` and `'main'`), `firstAdded`, and that no sentence holds an answer.
- `tests/unit/messages.test.ts`: the form outcome accepted at every limit and refused one past it (the list in the tool-engines delta), extra keys, `undefined` optional keys, unknown kinds, rules and reasons, marks, empty words, `alsoOnMore` rules, the turned-away reasons, `answer-refused` in `failed`, and the existing cases unchanged.
- `tests/unit/worker-core.test.ts`: a test engine module declaring `'form-fields'` (well-formed: posted; malformed: `failed` engine; ready without fields: `failed`; a turned-away reason: posted), an undeclared engine giving fields or a turned-away reason (`failed`), a form engine with no reader (`failed`), and `AnswerRefused` mapped to `answer-refused` with nothing else on the message.
- `tests/unit/state.test.ts`: `form` set on a ready outcome with fields, cleared by another outcome for the same file; `answer-set` accepted and refused case by case; kept through `started`, `failed`, `back-to-files` and `finished`; cleared by `added`, `removed` and `reset`; `fields-shown-more`; `turnedAway` on an entry.
- `tests/unit/client.test.ts`: a form outcome passes through the real `ToolClient`; a run with `answersToSend` carries them once in `options`, and no thumbnail, close, prepare or inspect message holds a marked answer.
- `tests/unit/registry.test.ts` and `engines-match-registry.test.ts`: the tool-registry delta's checks, each with a failing test entry; every existing tool passes.
- `tests/unit/failures.test.ts`: the `answer-refused` sentence; a turned-away notice per reason.
- `tests/unit/options.test.ts`: `textSentence` unchanged after the refused-character sentence is shared.
- `tests/unit/components.test.tsx`: `FormFieldList` markup with a test entry (`renderToStaticMarkup`): the `h2` with `tabindex="-1"`, the `h3` per page with no repeat across a batch, each kind's markup, "No choice" only when nothing is chosen, `autocomplete="off"` on every input and select, no `name`, no form, no `maxlength`, `required` or `aria-required`, `spellcheck="false"` and `enterkeyhint="next"` on text fields, the `aria-describedby` order, "(required)" in the label, a left field with no control, a hostile label shown as text, and the show-more label; the row component is a `memo`.
- An Enter and focus test of `ToolWorkspace` needs a render harness the repo does not have. As for the earlier shared pieces, Fill a form's end-to-end test (its task 6.1) is the first browser test of the list, its keyboard path and its performance (its task 6.2).
- Every existing unit and end-to-end test passes unchanged. `check:worker`, `weigh`, `check:base`, `check:csp` and `check:seo` pass.

## Risks / Trade-offs

- [The page checks a large outcome on the main thread] → counts first, one regular-expression test per string; measured by Fill a form's performance test at CPU ×4, which stops that build if a task passes 100 ms.
- [Text inputs are controlled, so React may write the answer into the `value` attribute, as `TextField` does] → answers are not passwords; they are never stored and are cleared as above; Firefox and Chrome session restore are hand checks in Fill a form's issue #7 list.
- [A third character rule that 2b does not name] → recorded here and carried into `add-fill-pdf-form` by its task 0.2.
- [The worker's new check touches every tool] → no existing engine gives a bad outcome (task 2.2 runs every engine on every fixture through it); the change is from a silent hang to a sentence.
- [No browser test until Fill a form] → the precedent of every earlier shared piece; unit tests cover each rule and the markup.
- [Built before `marks.ts` exists] → task 0.1 stops the build until `add-fill-pdf-form` task 0.1 is merged.

## Migration Plan

None. No page uses it. Rollback is reverting the pull request; no tool depends on it until Fill a form.
