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
- **The shared mark cleaning** (`toMark`, `hasToMark`, `markUnnamed`) is in `src/widget/marks.ts`, moved there unchanged from PDF to text by `add-fill-pdf-form` task 0.1 (9d973a2). It replaces exactly: C0 controls except tab, LF and CR (U+0000–0008, 000B, 000C, 000E–001F), DEL and C1 (U+007F–009F), U+2028–202E, U+2066–2069, U+FFFE, U+FFFF and unpaired surrogates. It leaves tab, LF, CR and the direction marks LRM, RLM and ALM (U+200E, U+200F, U+061C) alone.
- **Owner decision, 2 Dec 2026** (`CLAUDE.md`, "Fill a form refuses straight quotes where qpdf would curl them"): "Refuse them there". `'plain-ascii-no-quotes'` stays, for boxes whose font has no base encoding or `/StandardEncoding`.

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
import type { FieldCharacterRule } from '../widget/form-limits';
type FieldBase = { label: string; page: number; alsoOn?: number[]; alsoOnMore?: true; required?: true };
export type FormField =
  | (FieldBase & { kind: 'text'; value: string; maxLength: number; characters: FieldCharacterRule })
  | (FieldBase & { kind: 'check'; checked: boolean })
  | (FieldBase & { kind: 'radio' | 'choice'; choices: string[]; chosen: number | null })
  | (FieldBase & { kind: 'left'; why: LeftReason });
```

`InspectOutcome` gains `{ kind: 'ready'; pages: number; fields: FormField[]; formKey: string; pixels?: never; cost?: never }`, and the existing `ready` member gains `fields?: never; formKey?: never`, so the type itself keeps the two shapes apart. Its `unsupported` reason widens to `'browser' | TurnedAwayReason`. `DeclaredOutcome` gains `'form-fields'`. `FieldCharacterRule` is a type from `form-limits.ts` (decision 2), not from `option-values.ts`, so nothing on the worker's message path needs `option-values.ts`.

### 2. Limits written once: `src/widget/form-limits.ts`

`maxFields` 2,000; `fieldBatch` 200; `maxChoices` 500; `maxAllChoices` 20,000; `maxLabel` 200; `maxAnswer` 1,000; `maxAlsoOn` 20; `formKeyPattern` `/^[0-9a-f]{16}$/` (no `g` flag); `fieldCharacterRules = ['standard-font', 'plain-ascii', 'plain-ascii-no-quotes'] as const` and `type FieldCharacterRule = (typeof fieldCharacterRules)[number]`; `fieldTextRefused = /[\t\n\r]/` (no `g` flag, decision 3). A plain module with no imports, read by `messages.ts`, `types.ts` (type only), `option-values.ts`, `form-fields.ts`, `form-answers.ts` and (later) Fill a form's engine.

Lengths count code points, as `textProblem` does, but never by spreading a string into an array. `withinCodePoints(s, max)`, here, is the one length check: a UTF-16 length at most `max` is accepted at once; a length over `2 × max` is refused at once; only between the two is a plain `for` loop run over the string, counting the length less the high surrogates (unpaired surrogates are refused by the mark check anyway). `codePointLength(s)` is the same loop, for the too-long sentence.

### 3. The check, on both sides (`src/workers/messages.ts`, `worker-core.ts`)

`isOutcome` is exported as `isInspectOutcome` and accepts the form shape exactly:

- the outcome's keys exactly `kind`, `pages`, `fields`, `formKey`; `pages` a whole number, at least 1 when there are fields; `fields` a plain array of at most `maxFields`; `formKey` matching `formKeyPattern`;
- every array (`fields`, `alsoOn`, `choices`) is walked by index from 0 to `length − 1`, and each index must pass `Object.hasOwn`, so a sparse array (a hole) is refused; no `for…of`, `every` or `forEach`, which skip or hide holes;
- each field a plain object with exactly its kind's keys. Optional keys may be absent, never present as `undefined`: the existing `hasOnly` accepts a key whose value is `undefined`, so each optional key gets its own check (`!Object.hasOwn(o, k) || o[k] === true` for `required` and `alsoOnMore`, an array for `alsoOn`); `label` 1 to `maxLabel` code points; `page` from 1 to `pages`, and never less than the field before it;
- `alsoOn` 1 to `maxAlsoOn` whole numbers, strictly rising, each after `page` and at most `pages`; `alsoOnMore` only `true` and only with exactly `maxAlsoOn` pages; `required` only `true`;
- text: `maxLength` a whole number from 1 to `maxAnswer`; `value` a string of at most `maxLength` code points (it may be empty); `characters` one of the three rules;
- check: `checked` a boolean;
- radio and choice: `choices` a plain array of 1 to `maxChoices` strings, each 1 to `maxLabel` code points, the total over all fields at most `maxAllChoices`; `chosen` null or a whole number below `choices.length`;
- left: `why` one of the five reasons;
- every label, value and choice word free of what `marks.ts` replaces and, for forms only, of tab, LF and CR (which `marks.ts` leaves alone because PDF to text splits lines first), and within its code-point limit: `isCleanWithin(s, most)` in `form-limits.ts`, one loop over the UTF-16 units that makes nothing, counts code points as it goes and stops at the first refused character or once past `most` (a string over `2 × most` units is refused before it is read). The refused set is exactly `marks.ts`'s (C0 controls, DEL and C1, U+2028–202E, U+2066–2069, U+FFFE, U+FFFF, unpaired surrogates) plus tab, LF and CR; `hasRefusedCharacter(s)` is the same loop without a limit. Stage 2 replaced the first plan, `hasToMark.test(s) && markUnnamed(s) !== s` beside a `fieldTextRefused` regular expression: `hasToMark` matches every surrogate, so every string holding an emoji was copied by `markUnnamed`, and a hostile all-emoji form at the limits took 131–192 ms to check in Node (see "As built"). The guard keeps no regular-expression state, so the same outcome gets the same answer twice in a row (tested). Labels and choice words must not be empty; values may be. The direction marks LRM, RLM and ALM are accepted (they change no strong letter's order and cannot hide text), and a test pins that they pass, that each character in the replaced set above is refused, and that the loop agrees with `markUnnamed(s) !== s || /[\t\n\r]/.test(s)` on every UTF-16 unit and on every string of up to four pieces drawn from letters, paired and unpaired surrogates, controls and marks. `marks.ts` and its exports are unchanged, so PDF to text is byte for byte as before.

Every count is read before the strings, and a string's length is checked before it is scanned. The `unsupported` outcome accepts `reason` as `'browser'` or one of the three turned-away reasons. Reasons and rule names are checked with `isOneOf` against the plain lists `leftReasons`, `turnedAwayReasons` and `fieldCharacterRules` in `form-limits.ts`, from which `LeftReason` and `TurnedAwayReason` are derived (`types.ts` re-exports them), so each reason is written once; `state.ts` uses the same list.

**What the engine does with these characters** (carried into `add-fill-pdf-form` task 0.2): it turns tab, LF and CR in a label or choice word into a space before cleaning; a field whose current value holds LF or CR (a several-line value) is given as left (`cannot-fill-yet`, or `cannot-check` if the field is not a several-line kind), and so is one whose value holds a tab. The engine never gives a value with tab, LF or CR, and the guard refuses one if it did.

**Imports:** `messages.ts` gains only one run-time import, `form-limits.ts` (beside `format.ts`, which it imports today; the plan named `marks.ts` too, which the stage 2 loop no longer needs); it never imports `option-values.ts` or `form-answers.ts` at run time. `worker-core.ts` reaches the check only through `messages.ts`. Task 5.2 confirms the worker entry's static imports are unchanged apart from that one (or its contents inlined) and that `option-values-*.js` is fetched by the same tools as before.

**In the worker:** before posting `inspected`, `worker-core.ts` now calls `isInspectOutcome` and `declared` and throws (as the engine's failure) when either fails. This also covers the "no reader" path, which posts `ready` with 0 pages. `declared` gains: `ready` with `fields` if and only if the engine declares `'form-fields'`; a turned-away reason only with `'form-fields'`. Today the page drops a badly shaped message and leaves the row on "Getting ready". 2b's "anything else is the engine's failure" needs the worker to say so. This applies to every tool, but no existing engine gives such an outcome (task 2.2 runs every engine on every fixture through the check).

**Cost:** at the limits the outcome holds about 6.4 million characters (2,000 values of 1,000 and 20,000 choices of 200). The page checks it on the main thread with one regular-expression test per string. Fill a form's performance test (its task 6.2, a 2,000-field form at CPU ×4) measures it against the 100 ms rule.

### 4. Two more character rules (`src/widget/option-values.ts`)

`characterRules` becomes `Record<FieldCharacterRule, ReadonlySet<number>>`, keyed by the type from `form-limits.ts`. Both new sets are built from ranges, as `'standard-font'` is: `'plain-ascii'` from `passwordCharacters['printable-ascii']` (`range(from, to)`, U+0020 to U+007E, 95 characters), so printable ASCII is written once; `'plain-ascii-no-quotes'` from the ranges U+0020–0026, U+0028–005F and U+0061–007E (93). `TextRule.characters` stays `CharacterRule` (`'standard-font'`), so a tool's typed text cannot name the new rules, and `ruleAdvice` is unchanged. The registry test also refuses them for a text (tool-registry delta). Task 5.2 records `option-values-*.js`'s gzip size beside the last build's.

2b names `'plain-ascii'` only. `add-fill-pdf-form` decision 4 also needs printable ASCII "without `'` and `` ` `` when the base is none or `/StandardEncoding`" (qpdf draws them as ’ and ‘ there). One rule for both would either let qpdf change letters without a word, or refuse "O'Brien" in the 54 SF 2809 Arial fields where qpdf draws `'` as itself. So there is a third rule. `add-fill-pdf-form` task 0.2 updates decisions 2b and 4 to name it, and its words gain `plainAsciiNoQuotes`.

### 5. The answer rule shared with engines: `src/widget/form-answers.ts`

This is a plain module that imports `option-values.ts` and `form-limits.ts`.

- `type Answer = string | boolean | number | null`.
- `answerProblem(raw, field)`: trimmed, empty means no problem (it clears the field); a trimmed answer longer than 8 UTF-16 units per character of `field.maxLength` is too long at once, its length the code points pasted, before it is composed or scanned (one code point is at most two units, and composing joins at most four code points into one, so no such answer can fit; stage 2, so a pasted megabyte costs one count per keystroke, not a composition, a scan and a set of every letter). Otherwise `cleanText`, then refused characters under the field's rule (each once, in typed order; a line break is refused like any other character), found by a plain loop over code points with no array of the whole text, stopping once four are found and one is not a typing mark (no sentence names more than three); then length against `field.maxLength` by `withinCodePoints`, with `codePointLength` only when it fails. So a very long paste in another script is told it is too long before it is told its letters cannot be used. The problem is `{ kind: 'characters', refused, marksOnly }` or `{ kind: 'too-long', length }`, where `marksOnly` is `'curly'`, `'apostrophes'`, `'both'` or absent (decision 6).
- `formKeyOf(fields)`: 16 lowercase hex characters, a 64-bit FNV-1a over a fixed text of each field in order, written with delimiters so no two lists give the same text: each field as `kind:maxLength:characters;` for text, `kind:choiceCount;` for radio and choice, `kind;` otherwise, and the field count first followed by `|`. These are 2b's inputs. Labels, values and pages are not part of it, so it holds nothing a visitor typed.
- `acceptedAnswers(fields, formKey, sent)`: the cleaned answers when `sent` is a plain object whose `fieldCount` equals `fields.length` and whose `formKey` equals `formKey`, and whose `answers` is a plain array of 1 to `fields.length` plain two-item arrays, each `[index, value]` with a whole-number index in range, named once, not `left`, and a value of the field's kind (text: a string of at most `2 × maxLength` UTF-16 units, refused by that length before anything else, since the page sends cleaned answers, and with no `answerProblem`, returned cleaned; check: boolean; radio and choice: a whole number below the choice count). Otherwise `undefined`. Sizes are read before values; only own keys count.
- `class AnswerRefused extends Error` (name `'AnswerRefused'`, message "The answers were refused.").

**Why a new file, not `option-values.ts`:** `option-values-*.js` is a built file shared by six engines. Form code there would grow what each of them fetches once Fill a form uses it. `form-answers.ts` will have one engine importer, so it is inlined into Fill a form's engine file. The page reads it too. 2b does not name this file. It holds only what both sides need.

### 6. The page's rules: `src/widget/form-fields.ts`

These are plain functions tested in Node. They import `form-answers.ts`, `form-limits.ts`, `format.ts` and `options.ts` (for the refused-character sentence, decision 9).

- `prepareForm(fileId, fields, formKey)`: run once, by the reducer, when a form arrives. It returns the form the state holds (`PreparedForm`): the file's id, the fields, the key, `starts` (each text field's cleaned starting value, `cleanText(value)`, worked out once here and never again), `fillable` (whether any field is not `left`, one cached flag) and `hasStandardText` (whether a `'standard-font'` text box is listed, for the character note).
- `answerOf(form, n, answers)`: the answer held for field `n`, else its starting value (`value`, `checked` or `chosen`).
- `isChanged(form, n, answer)`: text, when `cleanText(answer) !== form.starts[n]` (an emptied field is changed); check, when it differs from `checked`; radio and choice, when it differs from `chosen` (back on "No choice" is unchanged).
- `fieldProblem(form, n, answers)`: a problem only for a changed text answer, so a current value in another script never holds the button.
- `formHold(form, answers)`: `null` | `{ kind: 'no-fields' }` | `{ kind: 'nothing-fillable' }` | `{ kind: 'answer', field }` | `{ kind: 'unchanged' }`, in that order. It reads `fields.length` and the cached `fillable`, then walks **only the held answers** (the own keys of `answers`, sorted as numbers), never the whole field list: the first held answer with a problem is named, and `unchanged` holds when no held answer is changed. Its cost grows with what the visitor typed, not with the form.
- `answersToSend(form, answers)`: `{ answers, fieldCount, formKey }`, with only changed fields among the held answers, in field order, texts cleaned. `{}` when there is no form.
- `problemSentence(problem, field, words)` (the field's `maxLength` and `characters` for the too-long and marks sentences): for refused characters, the shared refused-character sentence (named letters, or "Some characters cannot be used.") followed by the tool's `charactersAdvice`; except when `marksOnly` is set (below); for too long, `tooLongSentence`.
- **Quote marks and dashes** (UX): phones and word processors type ‘ ’ “ ” – — in place of `'` `"` `-`. In the two plain rules, when every refused character is one of ‘ ’ “ ” – — (and, for `'plain-ascii-no-quotes'`, `'` and `` ` ``), `answerProblem` sets `marksOnly` and the sentence names them in words, with no "Other letters…" advice: `'curly'` (only ‘ ’ “ ” – —, for `'plain-ascii'`) "Curly quote marks and long dashes cannot be used. Type straight ones.", and for no-quotes (only “ ” – —) "Curly quote marks and long dashes cannot be used. Type straight double quotes and short dashes.", the same ending in the `'both'` case, so it never reads as asking for a straight apostrophe; `'apostrophes'` (no-quotes, only `'` `` ` `` ‘ ’) "Apostrophes cannot be used in this field."; `'both'` (no-quotes, from both sets) both sentences, apostrophes first. Fixed words, never the characters themselves. In `'standard-font'` these marks are taken, so the case does not arise.
- Words, all drafts: `limitHint(n)` "Up to 9 characters." / "Up to 1 character."; `alsoOnWords(pages, more)` "Also on page 3" / "Also on pages 3 and 5" / "Also on pages 3, 5, 7 and more"; `requiredLabel(label, required)` adds " (required)"; `needsChangeSentence(label, page)` "“Email address” on page 2 needs a change."; `tooLongSentence(length, max)` "This answer has 10 characters. Use 9 or fewer." (the shape of a text option's sentence); `curlyMarksSentence`, `apostrophesSentence`; `showMoreFieldsLabel(shown, total)` "Show the next 200 fields" / "Show the next field"; `shownFieldsAnnouncement(shown, total)` "Showing 400 of 2,000 fields".
- `announceKey(n, problem)`: `${n}:${problem.kind}` or `null`. The status line says a field's sentence only when this key changes (a problem first appears, moves to another field, or changes kind), not on each character typed past the limit or each new refused letter.
- `fieldToSay(said, form, n, problem)` (stage 2): the decision as a plain function, remembering the key with the form it was said on (`SaidField`). A key from another form counts as none, so a file replaced in place, or read again, which keeps the workspace mounted, says its first problem even on the same field and kind; with no problem, a key remembered for that field is forgotten.
- `nextTarget(fields, shown, index)`: the next field after `index` among those shown that is not `left`. When there is none, `'more'` while fields remain unshown, else `'main'`.
- `firstAdded(fields, from)`: the field that takes focus after "Show the next …": the first one added, whatever its kind.

### 7. The state (`src/widget/state.ts`)

`State` gains `form: { fileId: string; fields: readonly FormField[]; formKey: string; starts: readonly (string | null)[]; fillable: boolean; hasStandardText: boolean } | null` (built by `prepareForm`), `answers: Readonly<Record<string, Answer>>` (field number as an own key) and `fieldsShown: number` (`fieldBatch`). `FileEntry` gains `turnedAway?: TurnedAwayReason` for an `unsupported` file with a reason.

- `inspected` with a ready outcome that has `fields` sets `form` for that file through `prepareForm`, clears `answers` and sets `fieldsShown` to `fieldBatch`. Any other outcome for `form.fileId` clears all three. A new reading means a new form.
- `added` starts from `initialState`, so a new file clears them, as decision 13 asks. `removed` of `form.fileId` clears them. `reset` ("Start again", `pagehide`) clears them.
- `started`, `progressed`, `finished`, `failed` and `back-to-files` keep them, so Cancel (`back-to-files`), a failure, "Go back to your file" and the result keep the answers. "Go back to your file" reads again only a file still being read, which has no form yet, so it never clears answers.
- `answer-set { field, value }` takes effect only while listing with a form, for a whole-number field in range that is not `left`, and for a value of its kind: a string, a boolean, a choice number in range, or `null` for a drop-down whose `chosen` is null. Anything else leaves the state as it was.
- `fields-shown-more` adds `fieldBatch`.

The answers are not written anywhere else. Unlike a new password they are held in the reducer, as a text option's raw value is: 2b puts them beside `choices`. They are not written into the HTML, though: text fields are uncontrolled (decision 9).

### 8. Sending and refusing (`useToolRun`, `worker-core.ts`, `failures.ts`)

`jobOption()` in `useToolRun` returns `answersToSend(state.form, state.answers)` for a tool with form words, so the form keys travel where the page's items' keys travel today. A form tool has no items' option. The reserved keys stop a preset or option from replacing them. `useToolRun` gains `setAnswer(field, value)` and `showMoreFields()`.

`FailureKind` gains `answer-refused`. `failureKind` maps an error named `'AnswerRefused'` to it, `messages.ts` lists it, and `failureSentence` gives "An answer could not be used. Go back to your file and check the fields." The one-file failure screen already offers "Go back to your file".

### 9. The component: `src/components/FormFieldList/`

It has no hooks other than `memo` and callback refs, and it takes plain props: the `PreparedForm`, how many fields are shown, the answers, the words, the id base (`${toolId}-form`, so ids and radio names are `${toolId}-form-f${n}`), the heading's ref, and stable callbacks (`onAnswer(field, value)`, `onEnter(field)`, `onShowMore()`). `ToolWorkspace` imports it statically, as it imports the other option components.

- An `h2` with `tabIndex={-1}` holds the tool's `listHeading`. Under it, the tool's `charactersNote`, shown only when a `'standard-font'` text box is listed (`hasStandardText`); plain-letter boxes carry their own sentence. Then the shown fields, grouped by page under `h3` "Page N", with a line (`var(--line)`) and 1rem above each page's group after the first, so a page heading is not read as one more field label (stage 2, UX). The list heading is 1.1875rem, as Notice's and Result's. A page that runs past a batch keeps one heading, because the groups are made from the shown slice.
- It works out each shown text field's problem (`fieldProblem`) and sentence (`problemSentence`) itself as it builds the rows, rather than taking them as props. One row per field, `memo` with the default shallow check. `field` objects come from the state and stay the same between renders, and the callbacks are stable, so typing redraws one row.
- **Names:** no text field, check box or drop-down has a `name`. Each radio group's buttons share only a page-local name made from the id base and the field number, `${base}-f${n}` (`${toolId}-form-f${n}`) (so the browser groups them for the arrow keys and one Tab stop), and each radio's `value` is its choice number. No control sits in a form, so no name is ever submitted or used by form restore. Carried to `add-fill-pdf-form` task 0.2.
- **Uncontrolled text fields** (agent's choice, privacy and stage 1): a controlled `<input>` makes React write the answer into the HTML `value` attribute, where it sits in the markup and in what session restore and extensions read. So text fields are uncontrolled, as `NewPasswordField` is: no `value` or `defaultValue` prop; a callback ref (`heldValue`, the same function, moved by stage 2 from `NewPasswordField` into `src/components/held-value.ts` for both) writes `answerOf(field, answers)` into the `value` *property* when it differs from what the field shows, so the file's current value appears, and the visitor's answer comes back after Cancel or "Go back to your file" if the row was drawn again; `onChange` sends `onAnswer(n, value)`. This breaks no requirement: rows stay memoised (a row's props change only when its own answer, problem or words change, and the ref runs on that row's render only); Enter is a key handler and does not read the value prop; the held sentence and the problem come from the reducer's answers, which `onChange` keeps up to date. Check boxes, radio buttons and the drop-down stay controlled (`checked`, `value` of a choice number): they hold no typed text. The markup test checks that no text input has a `value` attribute. Named in the pull request.
- **Text:** label (with "(required)"), the problem sentence between label and field (as `TextField`), `<input type="text">` with `autoComplete="off"`, `spellCheck={false}`, `enterKeyHint="next"`, no `name`, `value` or `maxLength`. Under it, the hint `limitHint(maxLength)`, then the tool's `plainAscii` or `plainAsciiNoQuotes` for those rules. The `aria-describedby` is the problem, then the hint, then the "Also on" words. Enter (through `pressesButton`, so a word being composed is left alone) calls `onEnter`.
- **Check box:** `<input type="checkbox">` with `autoComplete="off"`, its label beside it, the row at least 2.75rem tall.
- **Radio:** `<fieldset>` with the label as `<legend>`, one native radio button per choice, each a 2.75rem row (the `ChoiceGroup` look, copied into this module on purpose: a shared radio stylesheet would change `ChoiceGroup`'s files, which this change otherwise leaves alone; the copy carries a comment naming `ChoiceGroup.module.css`), `autoComplete="off"` on each, the shared page-local name `${base}-f${n}`, `value` the choice number, and the "Also on" words tied to the fieldset.
- **Drop-down:** `<select autoComplete="off">`, `width: 100%`, `min-height: 3rem`, the site's control edge (`var(--control)`), `var(--field)` background and corners of 4px. Its first item is the tool's `noChoice` (value `""`) only when `chosen` is null. Long choices are cut by the browser's own control, never widened past the column.
- **Left:** the label in bold and the tool's sentence for its reason under it, in `var(--muted)`, with the "Also on" words. No control. The label paragraph has `tabIndex={-1}` only so focus can be put there after "Show the next …".
- **Show more:** a secondary button under the list, `showMoreFieldsLabel`. After a press, focus moves to `firstAdded`'s control (a text field, a check box, the chosen or first radio button, the drop-down, or a left field's label), and the status line says `shownFieldsAnnouncement`.
- **Ids:** `${base}-f${n}` for each control (`-c${k}` for each radio button), `-error`, `-hint`, `-also` beside it. `nextTarget` turns into a `focus()` on that id, the show-more button or `${toolId}-main`.

`ToolWorkspace` draws the list while listing once the file is read (`optionsShown`), and keeps it, inside the hidden list block, while a job runs: the form stays set while `working`, so the rows stay mounted, hidden and held by `KeptAsWas` (design decision 17 of `add-heic-webp-tiff-to-pdf`) and are not unmounted in the main button's task or drawn again after Cancel (stage 2; as first built the form was dropped outside listing, so the wrapper never held). It sits after the 100 MB and 20,000-page notices and just before the actions, so those notices stay by the row and above the list, as 2b asks. The list's heading takes focus through the existing `readyKey` and `focusMovesToOptions` rule, with "has a form" in place of "has options". With no fields, focus goes to the no-fields notice's heading instead. The main button's `ready` also needs `formHold === null`. The tied sentence is the tool's `unchanged` or `nothingFillable`, or `needsChangeSentence` for an answer problem; it carries `overflow-wrap: anywhere`, as a long label can be one unbroken word. When `announceKey` changes, the status line says that field's sentence once.

**No fields:** a `Notice` (which gains an optional `headingId`, so the main button's `aria-describedby` can point at its heading) with the heading "<name> " followed by the tool's `noFields.heading`, its advice, and "Choose another file" (removes the file). The main button stays shown and waiting, with its `aria-describedby` on the notice heading. 2b says it "holds the main button", which is read here as the button being shown and waiting, not hidden as it is for a damaged file. **Turned away:** `unreadableNotice` takes the entry's `turnedAway` and gives the tool's `formFields.turnedAway[reason]` as the advice under `unsupportedHeading`.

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

The registry test (tool-registry delta): `formFields` if and only if the engine declares `'form-fields'` (in `engines-match-registry.test.ts`, beside `tooLarge` and `browserCannot`); with it, `unsupportedHeading`, one file (`multiple` false, `minFiles` 1), no `options`, `items: 'files'`, `itemControls: false`, no `itemToggle` and no `itemTurns` (so no item option competes with the form keys), plain words, and a `plainAsciiNoQuotes` that names the refused marks in words (it must contain "apostrophe"; for example "…, but not apostrophes or the ` mark."). `answers`, `fieldCount` and `formKey` join the keys no option or preset may use, for every tool. The new character rules are refused for a text. Each check fails on a test entry made wrong on purpose (one per rule: two files, an option, `items: 'pages'`, `itemControls: true`, an `itemToggle`, `itemTurns`, a missing reason, no heading).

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
| 15 | when the character note shows | only when a `'standard-font'` text box is listed |
| 16 | radio names | each radio group's buttons share a page-local name `${base}-f${n}`; no other control has a name; value is the choice number |
| 17 | tab, LF, CR and direction marks in the file's words | tab, LF and CR refused for forms by `isCleanWithin` (stage 2; first planned as `fieldTextRefused`); LRM, RLM, ALM accepted; the engine turns them into spaces in labels and choices and leaves a field whose value holds them |
| 18 | curly quotes and long dashes typed into plain-letter boxes | a fixed sentence naming them in words (`marksOnly`) |
| 19 | controlled or uncontrolled text fields | uncontrolled, so no answer is written into a `value` attribute |

Fill a form's spec and design already agree with 9, 10, 11 and 14. Items 1, 2, 3, 6, 16, 17 and 18 change words, shapes or the engine in `add-fill-pdf-form` and are carried by its task 0.2, with the apostrophe question the owner answered on 2 Dec 2026 ("Refuse them there"). Task 0.2 also adds a pasted megabyte to Fill a form's task 6.2 performance test (stage 2, "As built").

## Page weight and late loading

Nothing loads before a pick that did not before. The island's script before a pick is unchanged, apart from the hash in the workspace chunk's name; the workspace stylesheet, which Astro links before a pick, grows by about 0.2 KB (the list's CSS Module), which the owner accepted on 2 Dec 2026 ("Accept 0.2 KB", below). The workspace chunk, fetched by every tool page after a pick, grows by the component, its CSS Module, `form-fields.ts`, `form-answers.ts`, `form-limits.ts`, the state, the guard and the words type. That is estimated at 3 to 5 KB by gzip, about 0.2% on "most fetched after a pick" (2,085.2 KB). The tool worker file grows by the check (about 1 KB). Task 5.2 records every built file that appears **or disappears**: `marks.ts` is today in `marks-*.js` or inlined into PDF to text's and Flatten PDF's engines, and once the worker entry imports it, it may move into `tool.worker` and an old file vanish; `form-limits.ts` may split out because `option-values.ts` imports it too. Each change is named in the pull request and in `check:worker`'s and `uniform-requests.spec.ts`'s expectations, since every tool page's fetches change with it. **Stop condition:** if the workspace chunk grows by more than 8 KB by gzip, or any page before a pick changes by more than its chunk names, stop and take it to the owner. No WebAssembly timing changes.

## Threats

| Threat | Handling |
| --- | --- |
| A hostile file's labels, values or choice words reaching the page | cleaned by the engine; checked again on both sides against `marks.ts`'s rule, tab/LF/CR and the limits; shown only as React text, never as markup or any attribute (a text value is written to the field's property by a ref) |
| A leftover `lastIndex` on the global `toMark` letting a mark through | only `hasToMark` and `markUnnamed` are used; a test runs the guard twice in a row on the same marked string |
| Sparse arrays hiding a bad item | every array walked by index with `Object.hasOwn`; hole cases tested |
| A long text costing time before it is refused | length checked by UTF-16 length first, a loop only between the limit and twice it; `formHold` walks only held answers |
| A huge or deep outcome from an engine bug | counts and lengths read before strings; at most 2,000 fields, 20,000 choices, 1,000 characters a value; extra keys refused |
| An export word, object number or field name leaking to the page | not in the shape; extra keys refused |
| Answers forged around the page | `acceptedAnswers` against the engine's own reading, with `fieldCount` and `formKey`; `AnswerRefused` before writing |
| An answer in an error message | `AnswerRefused` has a fixed message; the worker sends only the kind |
| Answers outliving the visitor's intent | cleared on "Start again", remove, replace, a new reading and `pagehide`; never in storage, the address, the console or a `value` attribute; `autocomplete="off"`; no form, and no name but each radio group's page-local one, so no form state is submitted |
| An answer in a sentence | a problem sentence, shown or read out, names at most three refused characters and the answer's length, never the answer or a word of it; the failure sentence holds nothing of it |
| Answers reaching PDF.js's worker | only the run message carries options; a client test checks every other message |
| Option or preset keys replacing the form keys | reserved by the registry test for every tool |
| A label that changes text direction or hides text | the mark cleaning's set, refused on both sides |
| Hostile file name | unchanged paths: shown as text, never in a message from the page |

## Tests

- `tests/unit/form-limits.test.ts` (or in `form-answers.test.ts`): `withinCodePoints` at the limit, one past, at twice the limit and one past, with astral letters on each side of the edges; `fieldCharacterRules` equals `characterRules`' keys.
- `tests/unit/form-answers.test.ts`: `answerProblem` (empty, named and unnamed refused letters, a line break, length by code point, a value of 1,000; `marksOnly` for each rule: ’ alone, “–” alone, `'` and `` ` `` in no-quotes, a mix, and a mark with a letter, which is not `marksOnly`; the same answer twice in a row gives the same problem), `formKeyOf` (stable, changes with kind, limit, rule, choice count and field count, not with label, value or page; two lists whose undelimited text would match give different keys), `acceptedAnswers` (every forged case of the tool-engines delta, own keys only, `__proto__`, sparse arrays, typed arrays, an empty list), and `AnswerRefused`'s message. `characterRules` for both new rules (exact sizes 95 and 93; `'` and `` ` `` in one and not the other; `'plain-ascii'` equal to the password range).
- `tests/unit/form-fields.test.ts`: `prepareForm` (`starts`, `fillable`, `hasStandardText`), `answerOf`, `isChanged` (text after cleaning, emptied, back to start, "No choice"), `fieldProblem` (an unchanged other-script value has none), `formHold` order and that it reads only held answers (a 2,000-field form with one answer: a spy on the fields' getters sees no read past the held one), `answersToSend` (only changed, in order, cleaned), `problemSentence` for each `marksOnly` case and never with the character advice there, `announceKey` (same key for 10 and 11 characters past a limit; a new key on a new field or kind), every word function at 1 and many, `nextTarget` (skips left fields; `'more'` and `'main'`), `firstAdded`, and that no sentence holds an answer or a word of it, only up to three refused characters and a length.
- `tests/unit/messages.test.ts`: the form outcome accepted at every limit and refused one past it (the list in the tool-engines delta), extra keys, `undefined` optional keys (`required: undefined`, `alsoOn: undefined`, `alsoOnMore: undefined`, each refused), holes in `fields`, `alsoOn` and `choices` (`[a, , b]` and `Array(3)`), unknown kinds, rules and reasons, every character `marks.ts` replaces (one per range) refused, tab, LF and CR refused, LRM, RLM and ALM accepted, the same marked outcome refused twice in a row, empty words, `alsoOnMore` rules, the turned-away reasons, `answer-refused` in `failed`, and the existing cases unchanged.
- `tests/unit/worker-core.test.ts`: a test engine module declaring `'form-fields'` (well-formed: posted; malformed: `failed` engine; ready without fields: `failed`; a turned-away reason: posted), an undeclared engine giving fields or a turned-away reason (`failed`), a form engine with no reader (`failed`), and `AnswerRefused` mapped to `answer-refused` with nothing else on the message.
- `tests/unit/state.test.ts`: `form` set on a ready outcome with fields, cleared by another outcome for the same file; `answer-set` accepted and refused case by case; kept through `started`, `failed`, `back-to-files` and `finished`; cleared by `added`, `removed` and `reset`; `fields-shown-more`; `turnedAway` on an entry.
- `tests/unit/client.test.ts`: a form outcome passes through the real `ToolClient`; a run with `answersToSend` carries them once in `options`, and no thumbnail, close, prepare or inspect message holds a marked answer.
- `tests/unit/registry.test.ts` and `engines-match-registry.test.ts`: the tool-registry delta's checks, each with a failing test entry; every existing tool passes.
- `tests/unit/failures.test.ts`: the `answer-refused` sentence; a turned-away notice per reason.
- `tests/unit/options.test.ts`: `textSentence` unchanged after the refused-character sentence is shared.
- `tests/unit/components.test.tsx`: `FormFieldList` markup with a test entry (`renderToStaticMarkup`): the `h2` with `tabindex="-1"`, the `h3` per page with no repeat across a batch, each kind's markup, "No choice" only when nothing is chosen, `autocomplete="off"` on every input and select, every radio's `name` matching `^<base>-f\d+$` and its `value` its choice number, no `name` on any other control, no form, no `value` attribute on any text input (with a held answer and a current value given), no `maxlength`, the character note only with a `'standard-font'` text box, `required` or `aria-required`, `spellcheck="false"` and `enterkeyhint="next"` on text fields, the `aria-describedby` order, "(required)" in the label, a left field with no control, a hostile label shown as text, and the show-more label; the row component is a `memo`.
- An Enter and focus test of `ToolWorkspace` needs a render harness the repo does not have. As for the earlier shared pieces, Fill a form's end-to-end test (its task 6.1) is the first browser test of the list, its keyboard path and its performance (its task 6.2).
- Every existing unit and end-to-end test passes unchanged. `check:worker`, `weigh`, `check:base`, `check:csp` and `check:seo` pass.

## As built (task 5.2)

Measured by gzip (level 9) against a build of the base, 6e5c54b, in the same tree (the figures after stage 2 are under "After stage 2" below):

- **Workspace chunk** (`ToolWorkspace-*.js`, fetched after every pick): 26,375 → 31,013 B, **+4,638 B** (under the 8 KB stop).
- **Workspace stylesheet** (`ToolWorkspace-*.css`): 1,813 → 2,010 B, **+197 B**. Astro links this stylesheet from every tool and hub page before a pick (as it already did for every option component's CSS Module), so `FormFieldList.module.css` adds about 0.2 KB to each page before a pick: `npm run weigh` shows +0.1 to +0.2 KB on every tool page (for example `/compress-pdf` 79.7 → 79.9 KB; `/merge-pdf` was recorded here as 79.7 → 79.9 in error: it is 79.2 → 79.4, see below) and on the hub pages (4.3 → 4.5 KB). Nothing else on a page before a pick changes apart from chunk names. **This meets the design's stop condition ("any page before a pick changes by more than its chunk names"), so it is taken to the owner** before task 5.2 is ticked; the alternatives are to accept it, or to fold the list's few rules into existing global classes (which also loads before a pick).
- **Tool worker entry** (`tool.worker-*.js`): 5,864 → 7,277 B, **+1,413 B** (the outcome check, `form-limits.ts` and `marks.ts`, inlined). It still has no static import; engines import from it as before.
- **`option-values-*.js`**: 1,531 → 1,586 B, +55 B (the two plain-letter sets). Imported by the same seven engine files as before (add-page-numbers, compress-to-target, flatten-pdf, protect-pdf, resize-pdf, sign-pdf, watermark-pdf).
- **Files appearing or disappearing:** none. `marks.ts` was inlined into `pdf-to-text-*.js` (2,618 → 2,510 B) and now sits in the worker entry, which PDF to text and Flatten PDF already imported; `form-limits.ts` is inlined into the worker entry (option-values.ts imports only its type). So `check:worker`'s and `uniform-requests.spec.ts`'s expectations need no change.
- **Most fetched after a pick:** 2,085.3 → 2,091.1 KB (47 files, unchanged count).

### After stage 2

Measured by gzip (level 9) and `npm run weigh` on three builds in separate trees: the base `main` at 4bd29a7, the branch before the stage 2 fixes (893d861), and the fixes.

- **`/merge-pdf`**: 79.2 (base) → 79.4 KB (893d861 and after the fixes). **`/compress-pdf`**: 79.7 → 79.9 KB. Hub pages 4.4 → 4.6 KB. The architect's 79.4 KB at 2367e91 is right; the 79.7 → 79.9 recorded above for `/merge-pdf` was `/compress-pdf`'s.
- **Workspace chunk**: 26,251 (base) → 30,934 (893d861) → 30,963 B. **Workspace stylesheet**: 1,843 → 2,039 → 2,058 B (the page separator). **Tool worker entry**: 5,926 → 7,297 → 7,203 B: the guard no longer imports `marks.ts`, which goes back inline into `pdf-to-text-*.js` (2,628 → 2,525 → 2,629 B; identical to the base's apart from imported file names). **`ToolWidget`**: 1,669 → 1,672 → 1,671 B.
- **Files appearing or disappearing:** none; the same 104 built files apart from hashes. `check:worker` passes unchanged. **Most fetched after a pick:** 2,085.3 (base) → 2,091.1 (893d861) → 2,091.2 KB (47 files).
- **The guard on a hostile form at the limits** (1,960 text fields with a 200-code-point label and a 1,000-code-point value, 20 later pages each, and 40 radio groups of 500 200-code-point choices; Node, three runs each, the first warming up): all emoji 182, 146, 146 ms before, 95, 56, 56 ms after; the same form in plain `a` 59, 28, 13 ms before (16–40 ms after); in a BMP letter (U+4E2D) 24–49 ms after. The emoji form holds twice the UTF-16 units of the others, so it now costs about what its length does; before, every string with an emoji was tested, copied by `markUnnamed` and counted again. At CPU ×4 that is about 0.2 s rather than 0.5–0.7 s. `messages.test.ts` guards it: the emoji form must check in under 4 × the BMP form's time + 20 ms (best of five); the old guard failed it (135 ms against 83).
- **A pasted megabyte:** `answerProblem` answers 1,000,000 letters, a million Devanagari letters or 500,000 astral characters as too long with one count each (20 of each in well under a second, tested), and `acceptedAnswers` refuses a 1 MB value by its length.

### Departures from the decisions above, as built

- `prepareForm(fileId, fields, formKey)` takes the file's id, which the form carries (decision 6).
- `answerOf(form, n, answers)` and `problemSentence(problem, field, words)` take the form and field (decision 6).
- `FormFieldList` takes the `PreparedForm` and works out each shown text field's problem and sentence itself, not as props (decision 9).
- The radio name and id base is `${toolId}-form` (decision 9).
- `Notice` gained an optional `headingId`, for the no-fields notice (decision 9).
- `heldValue` moved from `NewPasswordField` into `src/components/held-value.ts`, used by both, with no visible change (stage 2).
- The guard's character check is `isCleanWithin` in `form-limits.ts`, one loop with no regular expression; `fieldTextRefused` is gone and `messages.ts` no longer imports `marks.ts` (decision 3, stage 2).
- `leftReasons` and `turnedAwayReasons` are `as const` lists in `form-limits.ts`, with `isOneOf` and the one shared `isPlainRecord` (used by the guard and `acceptedAnswers`); `types.ts` takes the reason types from there (decisions 1 and 3, stage 2).
- `answerProblem` refuses a paste past 8 units per character of the limit by its length first, and stops collecting refused characters at four once one is not a typing mark; `acceptedAnswers` refuses a text over `2 × maxLength` units first (decision 5, stage 2).
- `fieldToSay` with `SaidField` remembers the said key with its form, so a new form's first problem is said (decision 6, stage 2).
- The form is kept while a job runs, so `KeptAsWas` holds the hidden list (decision 9, stage 2).
- Each page's group after the first has a line above it, and the list heading is 1.1875rem (decision 9, stage 2, UX).
- `.tooFew`, the main button's tied sentence on every tool, gained `overflow-wrap: anywhere` (decision 9; no page changes how it looks unless a sentence holds one unbroken word wider than the column).

**Carried to `add-fill-pdf-form` task 0.2** (stage 2, also listed under decision 11): its task 6.2 performance test also pastes a megabyte into a text box and requires every task under 100 ms at CPU ×4.

## Risks / Trade-offs

- [The page checks a large outcome on the main thread] → counts first, one allocation-free loop per string (stage 2); measured by Fill a form's performance test at CPU ×4, which stops that build if a task passes 100 ms.
- [Uncontrolled text fields need the ref to put a held answer back when a row is drawn again] → the `NewPasswordField` pattern, already tested; the markup test checks no `value` attribute; Firefox and Chrome session restore stay hand checks in Fill a form's issue #7 list.
- [A third character rule that 2b does not name] → recorded here and carried into `add-fill-pdf-form` by its task 0.2.
- [The worker's new check touches every tool] → no existing engine gives a bad outcome (task 2.2 runs every engine on every fixture through it); the change is from a silent hang to a sentence.
- [No browser test until Fill a form] → the precedent of every earlier shared piece; unit tests cover each rule and the markup.
- [Built before `marks.ts` exists] → task 0.1 stops the build until `add-fill-pdf-form` task 0.1 is merged.

## Migration Plan

None. No page uses it. Rollback is reverting the pull request; no tool depends on it until Fill a form.

**Owner's answer (2 Dec 2026):** shown the 0.2 KB that `FormFieldList.module.css` adds before a pick to every tool and hub page (through `ToolWorkspace-*.css`, as every earlier option component's CSS already does; `/merge-pdf` 79.2 → 79.4 KB; the owner was shown 79.7 → 79.9, which were `/compress-pdf`'s figures, the same 0.2 KB), the owner chose "Accept 0.2 KB". Task 5.2 is done on that answer.
