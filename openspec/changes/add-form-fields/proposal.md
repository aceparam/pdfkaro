# Proposal

## Why

Fill a form (`add-fill-pdf-form`, passed stage 1 at 60901d1) needs something no tool has had: a list of inputs that comes from the visitor's file, not from the registry. Every option so far (`add-tool-options` to `add-password-option`) is fixed per tool. A form's fields are found when the file is read: the worker has no message that can carry them, the widget has nowhere to hold them or their answers, and nothing draws them. `SPEC.md` "Build phases" rule 3 says a new shared piece gets its own pull request first, as the option pieces did before Sign PDF and Protect. `add-fill-pdf-form` design decision 2b sets the contract this change builds. This change takes 2b as given and does not re-decide it. Where 2b leaves a detail open, this change decides it and names it (design, "What 2b left open").

Fill a form is in Phase 2 under "Edit and sign", after Sign PDF. The owner decided on 23 Nov 2026 that Phase 2 starts before the Phase 1 gate. This change is not a tool: no published page uses it when it merges, and Fill a form's end-to-end test is its first browser test, as with the earlier shared pieces.

## What Changes

- **Limits, written once,** in a new plain module `src/widget/form-limits.ts` with no imports, read by the worker's message check, the page and (later) the engine: at most 2,000 fields, 200 shown at a time, 500 choices in one field and 20,000 in all, 200 characters in a label or a choice, 1,000 characters in an answer, and 20 "also on" pages. It also holds the three character rule names (`fieldCharacterRules`, `FieldCharacterRule`) and one length check that counts code points without building an array, so the worker's message check never needs `option-values.ts`.
- **A new reading outcome.** An engine that declares `'form-fields'` gives, for a file that opens, its page count, a list of field descriptions and a short form key. Each field is a text box (label, page, current value, its limit and character rule), a check box, a radio group or a drop-down (choices and the one chosen, or none), or a field left as it is with its reason (signature, script, read-only, cannot fill yet, cannot check). It may also say that the field is required, and on which other pages it appears. Nothing else crosses to the page: no export word, state name, object number or field name beyond the label.
- **A strict check on both sides.** The page accepts the outcome only in exactly that shape: every count, length and number within the limits, every array walked by index with holes refused, no optional key present as `undefined`, and every label, value and choice word free of the characters the shared mark cleaning replaces (`src/widget/marks.ts`, through `hasToMark` only, never the global `toMark`) and, for forms, of tab, line feed and carriage return. Direction marks (LRM, RLM, ALM) are accepted. The worker now runs the same check before it posts any reading outcome, so a badly shaped outcome shows as the engine's failure instead of being dropped. An engine that does not declare `'form-fields'` cannot give fields, and one that does must give them every time.
- **Turned-away files each get their own words.** An engine that declares `'form-fields'` may turn a file away for one of three reasons: a form made with XFA alone, too many fields, or too large to check. The page shows the tool's own advice for each reason, under the tool's `unsupportedHeading`.
- **A second and third character rule** beside `'standard-font'`. `'plain-ascii'` (printable ASCII, built from the password rule's range) is named in 2b. `'plain-ascii-no-quotes'` is the same without `'` and `` ` ``, for the fonts that `add-fill-pdf-form` decision 4 says qpdf draws them curly in; the owner chose "Refuse them there" on 2 Dec 2026 (`CLAUDE.md`). These rules are for form answers only: a tool's typed text keeps `'standard-font'`. Curly quote marks and long dashes typed into these boxes (as phones type them), and apostrophes in the no-quotes boxes, get a fixed sentence naming them in words.
- **The state holds the fields and the answers.** The listed file's fields, its form key, how many fields are shown, and the answers by field number all sit beside `choices`, and are never written to storage or the address. The answers are kept through Cancel, a failure, "Go back to your file" and after the result. They are cleared by "Start again", by removing or replacing the file, and by a new reading of it. They are gone when the page is left.
- **A new component, `FormFieldList`,** in its own folder, imported statically by `ToolWorkspace`. Its rules are plain functions in `src/widget/form-fields.ts`, tested in Node.
  - The list sits after the file's row and its large-file notices, above the main button. It opens with the heading "Fields in this form" (an `h2` that takes focus once the file is read), then a character note, then a heading for each page (`h3`).
  - A text box is a one-line field with its label, its limit as a hint, its character sentence where the rule is a plain one, and any problem beside it. A check box has its label beside it. A radio group is a fieldset with the field's label as its legend. A drop-down is a native `select`, as wide as the column and at least 44px tall, with "No choice" first when nothing is chosen.
  - A field left as it is shows as secondary text with its reason, not as a control. Each control is tied, through `aria-describedby`, to the words for the other pages it appears on. "(required)" is part of the label text only. Rows are memoised, so typing in one field draws only that row again.
  - No text field, check box or drop-down has a `name`; each radio group's buttons share only a page-local name made from the widget id and the field number, and each radio's value is its choice number. No control sits in a form. Every control has `autocomplete="off"`, and text fields have `spellcheck="false"` and `enterkeyhint="next"`. Text fields are uncontrolled, as `NewPasswordField` is, so React never writes a value or an answer into a `value` attribute. Enter in a text field moves to the next control and never starts the job, except while a word is being composed.
  - The character note shows only when a standard-font text box is listed. A field's problem is said once when it first appears or moves to another field or kind, not for each further character.
  - 200 fields are shown at first. "Show the next 200 fields" adds more and moves focus to the first field it added.
- **Holding the main button,** with a sentence tied to it. While every field is left as it is: the tool's "None of these fields can be filled here." While an answer has a problem: "“Email address” on page 2 needs a change.", naming the first such field and its page. While nothing is changed: the tool's "Change at least one field first."
- **Sending.** The job's options carry `{ answers, fieldCount, formKey }`, with `answers` holding only the changed fields as `[number, value]` pairs. The registry test reserves `answers`, `fieldCount` and `formKey`, so no option or preset of any tool may use them. A shared rule (`acceptedAnswers` in a new `src/widget/form-answers.ts`) lets an engine check the answers again against its own reading, and `AnswerRefused` lets it refuse them before it writes anything.
- **A new failure kind, `answer-refused`:** "An answer could not be used. Go back to your file and check the fields."
- **A file with no fields.** A ready outcome with no fields shows the tool's no-fields notice, with "Choose another file", and holds the main button.
- **The words.** A `formFields` words type in the registry holds the tool's own sentences: the list heading, the character note, the plain-letter sentences, the character advice, the two hold sentences, "No choice", one sentence for each reason a field is left, the no-fields notice and the turned-away advice for each reason. The shared sentences (the limit hint, "Also on page 3", "(required)", the batch button, the problem sentences and the failure) are drafts for the owner's text review, as Fill a form's words are.
- **Tests:** unit tests for the limits, the outcome check on both sides, the worker with a test engine that declares `'form-fields'`, the state, the rules, the answer check, the registry checks, and the component's markup with a test entry. No end-to-end test, screenshot or page text: no page shows a form until Fill a form.

### Scope

- **Shared code only:** `src/engines/types.ts`, `src/widget/form-limits.ts`, `form-answers.ts` and `form-fields.ts` (new), `option-values.ts` (the two rules), `options.ts` (the refused-character sentence, shared with no change in behaviour), `state.ts` and `failures.ts`, `src/workers/messages.ts` and `worker-core.ts`, `useToolRun`, `ToolWorkspace`, `src/tools/registry.ts` (the words type) and the new `src/components/FormFieldList/`, with their tests. No tool, page or engine of a tool changes.
- **Depends on:** `add-fill-pdf-form` task 0.1, which moves PDF to text's mark cleaning into `src/widget/marks.ts` (built at 9d973a2 on `claude/fervent-curie-3if62o`, not yet merged). This change's check imports it, so this change is built after that pull request merges (task 0.1 here confirms it).
- **Out of scope:**
  - any engine that reads a form, any registry entry or page for Fill a form;
  - filling on the page picture, typing one's own words into an editable drop-down, or clearing a radio group;
  - a list box with several choices, several-line text, or the other kinds `add-fill-pdf-form` leaves as they are;
  - saving, importing or exporting answers;
  - letters of other scripts (issue #20);
  - forms in a tool that takes several files, or a form tool with registry options.

### `SPEC.md` sections

- "Tool page anatomy", parts 4 ("only the options this tool needs") and 5 (the main button), and "States every tool handles" (engine loading, unsupported, failed).
- "What we are building", rule 4 (honest about limits) and rule 5 (works on a phone).
- "Rules for the code", 1 to 4: one registry; the engine is pure and checks what it is sent; the file is read in the worker; nothing loads before a pick.
- "Look and feel": one column, controls at least 44px, the control edge, corners of 4px.
- "Build phases": Phase 2 (the owner's decision of 23 Nov 2026), and rule 3 (the shared piece first).
- "Privacy, limits and security", "Browser tools".
- "Definition of done", "Each tool": keyboard alone, screen reader, and never blocking the page for more than 100 ms.

## Where files are processed, and new requests

Nothing here reads a file. The fields reach the page from the tool worker by message, and the answers go back to the tool worker with the job, never to PDF.js's worker. No request is added, no built file is fetched that was not before (task 5.2 confirms it), and nothing is written to browser storage, the address, the title or the console. The workspace chunk, which every tool page fetches after a pick, grows by the list's code (estimated at 3 to 5 KB by gzip, measured in task 5.2). Before a pick, every tool and hub page grows by about 0.2 KB by gzip, the list's stylesheet in the workspace stylesheet Astro links there (`/merge-pdf` 79.2 → 79.4 KB), which the owner accepted on 2 Dec 2026 ("Accept 0.2 KB"); nothing else before a pick changes apart from file names.

## Owner decisions and questions

**Decided by the owner and relied on** (`CLAUDE.md`, "Owner decisions", 1 Dec 2026): "A plain list"; "Text, ticks, choices"; "Keep the form"; "Western European only"; "English characters only" (the plain-letter rules); "List, leave for now" (the `cannot-fill-yet` reason). Phase 2 before the Phase 1 gate (23 Nov 2026).

**Touched, not changed:** "Waiting main buttons" (this change gives Fill a form a waiting button, as 2b says; Fill a form's question 3 names it); "Shared pieces in tool pull requests" (this change splits the piece out, as the rule asks); fonts for other scripts (issue #20); the 100 ms rule judged on our own code (30 Nov 2026). No open decision in `SPEC.md` needs more than its assumed default.

**No new owner question.** The shared words are drafts for the owner's text review, together with Fill a form's (its question 5). The agent's choices are named in the pull request (design, "What 2b left open"): the third character rule, `alsoOnMore`, non-empty words, field numbers counted from 0, the worker-side check for every tool, a form tool taking one file with no registry options, the main button shown and held for a file with no fields, where Enter goes after the last field shown, the radio names, refusing tab, line feed and carriage return in a form's words while accepting direction marks, the quote-mark sentences, and uncontrolled text fields.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`: new requirements "Form fields are listed once the file is read", "Each form field is an ordinary control", "Long forms are shown in batches", "Keyboard and screen reader in a form list", "Form answers are kept and cleared", "The main button waits for a form's answers", "A file with no form fields", "A form tool turns a file away for a named reason" and "An answer the engine refuses".
- `tool-engines`: new requirements "A form's fields reach the page in one shape", "Both sides check a reading outcome" and "Answers are checked again by the engine".
- `tool-registry`: new requirements "Form words are declared in the registry", "A form tool takes one file and no other inputs" and "The form keys are reserved".
- `privacy`: new requirements "Form answers stay in the browser" and "Sentences about an answer hold nothing of it".

## Impact

- **New code:** `src/widget/form-limits.ts`, `src/widget/form-answers.ts`, `src/widget/form-fields.ts`, `src/components/FormFieldList/` (component and CSS Module); `tests/unit/form-fields.test.ts`, `tests/unit/form-answers.test.ts` (with the `form-limits.ts` cases).
- **Changed code:** `src/engines/types.ts` (the field types, the outcome, `'form-fields'`, the turned-away reasons); `src/widget/option-values.ts` (`characterRules` keyed by `FieldCharacterRule` from `form-limits.ts`, two sets built from ranges); `src/widget/options.ts` (the refused-character sentence exported, unchanged); `src/widget/state.ts` (`form`, `answers`, `fieldsShown`, two actions, the turned-away reason on a file, `answer-refused`); `src/widget/failures.ts`; `src/workers/messages.ts` (`isInspectOutcome` exported, the form shape, the reasons, the failure kind); `src/workers/worker-core.ts` (the check before posting, `declared`, `AnswerRefused`); `src/hooks/useToolRun.ts` (`setAnswer`, `showMoreFields`, the job's form options); `src/components/ToolWorkspace/ToolWorkspace.tsx`; `src/tools/registry.ts` (`FormFieldsWords`); the registry, engines-match-registry, messages, worker-core, client, state, options, failures and component tests.
- **Other tools:** no change in behaviour. A reading outcome of the wrong shape, which no engine gives today, now shows the engine's failure instead of leaving the row on "Getting ready". Every existing test passes unchanged.
- **Before this change:** `add-fill-pdf-form` task 0.1 (`marks.ts`). **After it:** `add-fill-pdf-form` task 0.2 checks this change against decision 2b and updates that change where this one settled a detail.
