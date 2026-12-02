# Design

## Context

See `proposal.md` for why. Fill a form is the first Phase 2 row of "Edit and sign". Its scope is the owner's (CLAUDE.md: Owner decisions, 1 Dec 2026, two entries): a plain list of ordinary inputs; text, ticks and choices filled; signature and script fields listed and left; the form kept; Western European letters only; several-line, comb, centred or right-aligned text and list boxes listed and left for now; qpdf as the library, only changed fields redrawn.

What is already in the repo and is reused:

- Flatten PDF's form reading (`add-flatten-pdf`, entry 35): `widgetSettingsReader` and `reachedFields` in `src/engines/fields.ts`. Its doubt rules for fields qpdf redraws (`daFont`, the `/DA` grammar, the font and encoding check, `drawable`, `textOf`, the flag bits), its `resolverFor` and its one-call drawing measurement (`measureDrawings`) live in `src/engines/tools/flatten-pdf.ts`, which no other engine may import.
- PDF to text's mark cleaning (`toMark`, `hasToMark`, `markUnnamed` in `src/engines/tools/pdf-to-text.ts`): control characters, direction controls, separators and unpaired surrogates to U+FFFD.
- `plainCopy` (`plain.ts`); `readPages(…, { objects: true })` with the trailer, `pageUpdateWriter` and `writePageUpdate` with `intermediate: true` and qpdf flags (`pages.ts`); the strict tokenizer of `content.ts`; `opening`, `entryText`, `callWithArgumentFile` (`qpdf-json.ts`); `cappedWrite`, `oneFileLimit`, `OutputLimit` (`qpdf.ts`); `readPdf` (`inspect.ts`).
- `characterRules['standard-font']`, `cleanText`, `textProblem` (`option-values.ts`).
- The widget: one-file listing, the password field, the damaged notice with the Repair link, `unsupportedHeading`, the shared notices, Cancel and "Go back to your file", `pageBatch` and `showMoreLabel` (`format.ts`), `pressesButton` (`keys.ts`).

What is not in the repo: any way for a file's own data (its fields) to reach the page as inputs, be answered and be sent back. That is the shared piece of decision 2.

## Goals / Non-Goals

**Goals:**

- Fill one-line text boxes, check boxes, radio buttons and drop-downs so every reader shows the answer, keep the form working, and leave every field not changed, and everything else in the file, exactly as it was.
- Never give a file whose drawing differs from its value in a way the visitor did not see: no `?` for letters, no stored word for a shown word, no old value left beside the new one, no answer shown in another field.
- Fill most ordinary fields on real forms that qpdf can draw (measured on five real forms).
- Bounded time and memory on hostile files; every walk linear; every bound counted before qpdf draws.
- Nothing of the file or the answers leaves the browser; the page shows file text only as text.

**Non-Goals:**

- Drawing several-line, comb, centred or right-aligned text and list boxes: the owner's "list, leave for now"; the next change.
- Filling on the page picture (owner); other scripts (issue #20); running scripts; signing; importing or exporting form data; changing tags.
- Changing Flatten PDF's behaviour: its font lookup differs from the measured order (decision 4); that is its own OpenSpec change, `fix-flatten-font-lookup`, after this tool and the drawing change.

## Measurements

Made on 1 Dec 2026 in a separate worktree with its own `npm ci`, Node 22, our qpdf build (`@neslinesli93/qpdf-wasm` 0.3.1, qpdf 12.2.0) through `createQpdf`, a fresh qpdf for each call, rendering with poppler's `pdftoppm` and reading text with `pdftotext`. Crafted forms were made with `@cantoo/pdf-lib`; real forms were fetched into a scratch folder and never committed. Scripts are kept out of the repo; tasks 3.1 and 3.2 rebuild the crafted cases as fixtures and unit tests.

### qpdf on crafted forms

| Case | What qpdf did | This plan |
| --- | --- | --- |
| `--update-from-json` on `form.pdf` as it is (pdf-lib's object streams) | exit 0, update not applied, no message | updates only on `plainCopy`'s output, as every update in the repo; a test pins it |
| `form.pdf` plain copy: `/V` "Hello Zoë €", `/NeedAppearances` true, `--generate-appearances` | the field's `/Tx BMC … EMC` part redrawn as `(Hello Zoë \200)` (WinAnsi, exact), border and background kept; `/NeedAppearances` removed; form kept; `--check` passes | the drawing step (decision 5) |
| the same without `--generate-appearances` | values set, old drawing left | rejected |
| `/DA` font not in `/DR` but in the drawing's own `/Resources` | drawn with that font | font looked up in the drawing's resources, then `/DR` (decision 4) |
| drop-down `/Opt [[IN India] [FR France] …]`, `/V` `FR` | draws "FR" | left (O1c, default) |
| list box, one or several choices | new highlight drawn while the old one stays, a row lost; several choices: one row | left (owner) |
| comb; centred (`/Q 1`) | plain text at 32 pt; left-aligned | left (owner) |
| every widget but the changed one moved off `/Annots` to a private page key for the call, then put back | only the changed field redrawn; the others byte for byte; the private array comes back in order through renumbering; `--check` passes | set-aside (decision 5) |
| a set-aside check box whose `/V` is `/Yes` and `/AS` `/Off` | `/AS` left `/Off` | buttons always set aside; a test pins it, and update 2 puts each set-aside button's `/AS` back as read if it ever differs |
| **(security, reproduced)** a changed field's widget sharing its `/AP /N` stream with a set-aside field | qpdf edits the shared stream in place, so the other field shows the answer | each changed widget gets its own copy of its drawing in update 1 (decision 5); measured: with the copy, only the copy holds the answer |
| **(privacy, reproduced by the reviewer)** a drawing with no `/Tx BMC` | qpdf appends the new text after the old drawing, so the old value stays drawn | left unless every widget's drawing is absent or holds exactly one `/Tx BMC … EMC` and shows no text outside it (decision 4) |
| **(privacy, reproduced by the reviewer)** a `/V` on the widget or a node below the field | that `/V` wins in qpdf | left (decision 4); none on the real forms |
| **(security, reproduced: `sec-test/repeat.mjs`)** one changed widget listed many times on `/Annots` | qpdf redraws its one drawing once per listing, stacking text on the single copy; at 300 and 1,000 listings its WebAssembly fails ("null function or function signature mismatch") | each changed widget listed once across the whole file for the call (decision 5); a test with one widget listed 300 times |
| 20 pages × 100 one-line text fields, generate call | 1 changed: 0.26 s, 208 MB RSS; 2,000 changed: 0.65 s, 218 MB | timed again at the bounds in task 3.4 |

### qpdf and the rules on five real forms

IRS Form 1040, W-9, W-4 and 8822 (Adobe forms, also made with XFA) and US OPM SF 2809 (ordinary fields only). Counts are fields; "no drawing" counts text widgets with no `/AP /N`.

| Form | Text fields | No drawing | Filled by these rules | Left: centred or right | Left: comb | Left: several lines | Left: script | Left: drawing with no single `/Tx` part | Buttons (all filled) | Signature | XFA |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| f1040 (2 pages) | 131 | 128 | 34 | 84 | 12 | 1 | 0 | 3 | 76 | 0 | yes |
| f8822 | 22 | 22 | 15 | 7 | 0 | 0 | 0 | 0 | 3 | 0 | yes |
| fw4 | 43 | 43 | 4 | 38 | 0 | 1 | 0 | 0 | 5 | 0 | yes |
| fw9 | 15 | 15 | 4 | 5 | 5 | 1 | 0 | 0 | 8 | 0 | yes |
| SF 2809 (18 pages) | 59 | 55 | 33 | 11 | 0 | 5 | 13 | 4 | 36 | 2 | no |
| **All** | **361** | **263** | **90** | **145** | **17** | **8** | **13** | **7** | **128** | **2** | 4 of 5 |

(Reasons overlap; "filled" counts fields with no reason.) What else the five forms hold, against the reviewers' questions:

- **Fonts.** IRS: every text field uses `/HelveticaLTStd-Bold`, a Type 1 font with `/WinAnsiEncoding`, not embedded, in `/DR` (211 fields). SF 2809: `/Arial` (54) and `/TimesNewRoman` (5), TrueType, embedded whole (no subset prefix; 774 KB and 836 KB), with an encoding dictionary: `/BaseEncoding /MacRomanEncoding`, `/Differences [65 /A 219 /Euro]`. No subset font, no Symbol or ZapfDingbats in a text field.
- **qpdf's drawing in them.** IRS field with no drawing, "Zoë Smith €5": qpdf made a drawing with the `/DR` font, `(Zoë Smith \2005)`, blue as the `/DA` asks; poppler draws it and finds the text. SF 2809 Arial field, "Zoë café €5": drawn `(Zo? caf? ?5)`; every printable ASCII character drawn as its own byte, which reads the same in Mac Roman.
- **Drop-downs:** none on the five forms. **`/V` below the field:** none. **Drawings shared across fields:** none. **`/NeedAppearances`:** absent on all five.
- **qpdf's warnings:** on the IRS and OPM forms the generate call exits 3 with "ignoring attempt to set a checkbox field to a value whose type is not name" for set-aside buttons with no value; the file is written and unchanged there (exit 3 counts as finished).

So the measured safe ground is: no drawing (qpdf makes one) or exactly one `/Tx` part with no other text; a font in the drawing's resources or `/DR`, Type 1 or TrueType, not embedded or embedded whole; WinAnsi for the Western European set, other simple encodings for plain ASCII. Centred and right-aligned fields are the largest group left (145 of 361), which the next change answers. The owner, shown these figures, chose "Ship now, draw next", "English characters only" and "Remove the XFA part" (`CLAUDE.md: Owner decisions, 1 Dec 2026`).

Flatten PDF's measurements of qpdf's field drawing hold here too (`add-flatten-pdf` design): a widget reached through another field's `/Kids` whose `/Parent` is a third is drawn with the third's settings; a 100 KB `/DA` shared by 1,000 widgets took 39 s; qpdf reads each redrawn field's old drawing decoded (a 31 KB drawing unpacking to 32.5 MB took 8.8 s); from about 200 entries redrawn over one drawing qpdf's WebAssembly fails; drawing is about 0.11 ms a field, linear.

## Decisions

### 1. The approach: qpdf's own field drawing, with untouched fields set aside (owner, 1 Dec 2026)

A JSON update on the plain copy sets each changed field's value and each changed button's state, gives each changed text or drop-down widget its own copy of its drawing, sets `/NeedAppearances` true, removes `/XFA` when present, and moves every other widget off its page's `/Annots` into a private key for one call; `qpdf --generate-appearances` then redraws exactly the changed fields; a second update puts every page's `/Annots` back and restores `/NeedAppearances` if the file had it; a final write and `--check`.

**Alternatives considered:**

- **(B) pdf-lib's form API on the visitor's file**, the library `SPEC.md` names. Not chosen (owner, 1 Dec 2026, "qpdf"): pdf-lib would parse and rewrite the whole hostile file outside the guards Repair PDF installs for its reader; its form model reads fields from `/Fields`, while readers and qpdf read each widget up its own `/Parent`; it writes every object afresh.
- **(C) Values and `/NeedAppearances` only, no drawing.** Rejected by measurement: the old drawing stays.
- **(D) Our own drawings** for several-line, comb, centred and right-aligned text and list boxes: the owner placed these in the next change. Recorded there: pdf-lib may only measure text, on a scratch document that never sees the visitor's file, while qpdf places the result through the same update, as `stamp.ts` draws (or the owner is asked again).
- **qpdf alone, every field redrawn** (Flatten's way): rejected by the measurement table.

### 2. The shared pieces, and why they do not ride along

The list of a file's fields is data found when the file is read, unlike the registry's fixed options; the widget has nowhere to hold it, nothing to draw it and no message that can carry it. `SPEC.md` "Build phases" rule 3 and `openspec/config.yaml` put that in its own change first, as the option pieces before Sign PDF and Protect were.

**(a) Before the build: a pure move** (task 0.1, its own pull request with stage 2 review, no OpenSpec change, as entries 27, 29, 33 and 36):

- from `flatten-pdf.ts` into `fields.ts`: `daFont`, the `/DA` grammar, the flag bits, the font and encoding check, `drawable`, `textOf`, `resolverFor`, and `measureDrawings` (which takes the `tools` it calls qpdf through, as now, so no qpdf code enters `qpdf-json.ts` or `plain-*.js`);
- from `pdf-to-text.ts` into `src/widget/marks.ts`: `toMark`, `hasToMark`, `markUnnamed`, so the engine, the worker message guard and the page share one rule.

The pull request is titled for both tools (Flatten PDF and PDF to text), and both are checked byte-identical on every fixture; their tests change only in import lines. `fields.ts` imports no tokenizer. With two importers each, `fields.ts` (`fields-*.js`, then fetched by Flatten PDF's job) and possibly `marks.ts` (`marks-*.js`, fetched by PDF to text) become built files of their own; whichever appear are named in that pull request.

**(b) `add-form-fields`, a shared change merged first,** proposed after this plan passes stage 1. What this change relies on it to give (if it settles anything differently, this change is updated before the build):

- **Limits, written once** in `src/widget/form-limits.ts`, read by engines, the worker guard and the page: `maxFields` 2,000; `fieldBatch` 200; `maxChoices` 500 a field and `maxAllChoices` 20,000; `maxLabel` 200 characters; `maxAnswer` 1,000 characters; `maxAlsoOn` 20 pages.
- **The outcome:** an engine that declares `'form-fields'` (`DeclaredOutcome`) may return `{ kind: 'ready', pages, fields, formKey }`. `fields` is at most `maxFields` descriptions, each one of:
  - `{ kind: 'text', label, page, alsoOn?, value, maxLength, characters, required? }`, `maxLength` 1 to `maxAnswer`, `value.length ≤ maxLength`, `characters` `'standard-font'` or `'plain-ascii'` (a second rule in `characterRules`: printable ASCII);
  - `{ kind: 'check', label, page, alsoOn?, checked, required? }`;
  - `{ kind: 'radio' | 'choice', label, page, alsoOn?, choices: string[], chosen: number | null, required? }`;
  - `{ kind: 'left', label, page, alsoOn?, why: 'signature' | 'script' | 'read-only' | 'cannot-fill-yet' | 'cannot-check' }`.
  `formKey` is a short hex digest the engine computes from the kinds, limits, characters and choice counts in order; the page sends it back with the job. No export word, state name, object number or name beyond the label crosses to the page.
- **The guard:** `isOutcome` accepts that shape exactly for any tool: every count, length and number checked against `form-limits.ts`, and every label, value and choice word free of what `marks.ts` replaces; anything else is the engine's failure.
- **Reason-specific turned-away words:** `{ kind: 'unsupported', reason: 'xfa-only' | 'too-many-fields' | 'too-large-to-check' }` for an engine that declares `'form-fields'`, each with its own advice in the tool's words.
- **The state:** the listed file's fields and the answers by field number, beside `choices`, never written to storage or the address; an answer counts as changed when it differs from the field's starting value (a choice left on "No choice" is unchanged); kept through Cancel, a failure, "Go back to your file" and after the result; cleared by "Start again", removing the file and replacing it, and gone when the page is left.
- **The component,** in its own folder, imported statically by `ToolWorkspace` as the other option components are; its rules (changed, holds, sentences, batches, next control) are plain functions in `src/widget/form-fields.ts`, tested in Node:
  - after the file's row (the 100 MB and 20,000-page notices stay by the row, above the list), an `h2` "Fields in this form" with `tabindex="-1"`, which takes focus once the file is read; the character note under it; an `h3` per page;
  - rows memoised, so typing in one field draws only that row;
  - a text field with its label, its limit as a hint ("Up to 9 characters."), its `characters` sentence when it is `'plain-ascii'`, and the problem sentence beside it ("Some characters cannot be used. Other letters cannot be typed here yet."; "This answer is 10 characters long. It can be up to 9.");
  - a check box with its label beside it; a radio group as a `fieldset` with the field's label as its `legend`; a native `select` 100% wide up to the column, with the site's control edge, at least 44px tall and corners of at most 4px, and an empty first option "No choice" when `chosen` is null; a 200-character choice wraps or truncates without sideways scroll at 360px;
  - a left field as text with its reason, styled as secondary text, not a control; "Also on page 3" tied by `aria-describedby`; "(required)" in the label text only, no `required` or `aria-required`;
  - no `name`, no `form`, `autocomplete="off"` on every control (text, check box, radio, select), `spellcheck="false"`; text fields `enterkeyhint="next"`, and Enter moves to the next control (the main button after the last), except while a word is being composed (`pressesButton`);
  - `fieldBatch` fields at first, then a button "Show the next {n} fields" with `n` the number it will add (`showMoreLabel`'s pattern), after which focus moves to the first field it added.
- **Holding the main button:** while no answer is changed, the tool's sentence ("Change at least one field first."); while an answer has a problem, a sentence naming the first such field and its page ("“Email address” on page 2 needs a change."); while every field is left, "None of these fields can be filled here."
- **Sending:** the job's options carry `{ answers, fieldCount, formKey }`, `answers` only the changed fields as `[number, value]` pairs. The registry test reserves `answers`, `fieldCount` and `formKey` as keys no option or preset may use.
- **Failures:** `answer-refused` (`AnswerRefused` thrown before writing), "An answer could not be used. Go back to your file and check the fields."
- **A file with no fields:** a ready outcome with `fields: []` shows the tool's `noFields` notice with "Choose another file" and holds the main button.
- **Weight:** the workspace chunk every tool page fetches after a pick grows by the component's code; measured and named in that change and here (task 4.2).

**As built in `add-form-fields`** (task 0.2; its design decision 11, "What 2b left open", and "As built"). This change builds on it as built; where it differs from the list above, it wins:

- **A third character rule** (its item 1): `characters` is one of `'standard-font'`, `'plain-ascii'` and `'plain-ascii-no-quotes'` (printable ASCII without `'` and `` ` ``), from `fieldCharacterRules` in `form-limits.ts`, by the owner's "Refuse them there" (`CLAUDE.md: Owner decisions, 2 Dec 2026`). The words gain `plainAsciiNoQuotes`, which names apostrophes and the backtick in words.
- **"And more"** (item 2): `alsoOnMore: true`, allowed only with exactly `maxAlsoOn` pages in `alsoOn`.
- **No empty words** (item 3): the guard refuses an empty label or choice word. A label falls back to "Field N"; the engine gives a word for every choice (from `/Opt` or the state name) or leaves the field `cannot-check` (decision 3).
- **The form key** (item 6): 16 lowercase hex characters, `formKeyOf` in `src/widget/form-answers.ts`, which the engine imports and computes the same way at read time and in the job.
- **The engine's second check:** `acceptedAnswers(fields, formKey, sent)` and `AnswerRefused` in `src/widget/form-answers.ts`, imported by the engine (decision 6). `acceptedAnswers` also checks `fieldCount` and `formKey` and refuses an empty list.
- **Radio names** (item 16): each radio group's buttons share a page-local name `${toolId}-form-f${n}`, with the choice number as value; no other control has a name.
- **Tab, LF and CR** (item 17): refused by the guard in every label, value and choice word. The engine turns them into spaces in labels and choice words before cleaning; a field whose current value holds LF or CR is left (`cannot-fill-yet` for a several-line field, else `cannot-check`), and so is one whose value holds a tab (decision 4).
- **Quote marks and long dashes** (item 18): typed into a plain-letter box, a fixed sentence names them in words (`marksOnly`) instead of the character advice.
- **Words of the shared sentences:** too long reads "This answer has 10 characters. Use 9 or fewer."; the turned-away advice is `formFields.turnedAway[reason]` under `unsupportedHeading`; the no-fields notice keeps the main button shown and waiting, described by the notice, with focus on its heading.
- **Text fields are uncontrolled**, so no answer is written into an HTML `value` attribute; the answers are held in the reducer (`state.answers`).

**Page work in slices (task 6.2's stop, 2 Dec 2026; shared changes riding along, named in the pull request).** Measured at CPU ×4, the page's own work on a form passes 100 ms: about 0.2 s for the outcome check and form preparation at the check's limits (all emoji), up to 113 ms for a 2,000-field read, and up to 121 ms to draw a batch of 200 rows. The 100 ms rule stands (coordinator, 2 Dec 2026), so the page spreads that work across tasks. Strictness is unchanged:

- **The outcome check.** `isFormReady` in `messages.ts` becomes a list of steps, one field each. The worker still runs it in one pass (it is off the page). On the page, `isFromWorker` checks a form outcome's shape only: its keys, its key and a fields array of at most `maxFields` with no hole. The client then runs the full steps in slices of about `sliceMs` (8 ms; `runInSlices` with the `Pace` of `src/widget/listing.ts`) before it answers the read. A form refused by the full check rejects the read as the engine's failure, where it used to be dropped silently.
- **The form.** `prepareForm`'s per-field work (each text's cleaned starting value) runs the same way, in `useToolRun` before the reading is dispatched. The reducer takes the prepared form with the action, and still prepares one itself when none is given (tests).
- **The rows.** `FormFieldList` draws `drawn` rows of the `shown` batch. A small memoised wrapper in `ToolWorkspace.tsx`, `PacedFormFields`, draws each frame's rows by time (the coordinator's decision, stage 2): as many as about 8 ms of the page's own work allows, measured on the frame before (React's render and commit and the layout, which the layout effect reads once), at least one, at most 50. A new form starts with one row. Fixed counts (25, 10, 5) were tried first; see below. "Show the next … fields" appears only once the batch is drawn. Focus moves to the first added field once it exists, and the status line says "Showing N of M fields" once the batch is complete. `fieldBatch` stays 200.

These touch shared files (`messages.ts`, `client.ts`, `listing.ts`, `form-fields.ts`, `state.ts`, `useToolRun.ts`, `FormFieldList`, `ToolWorkspace`) and ride along with this tool.

### 3. What is listed, in what order, and how it is named

From `readPages(plain, { objects: true })`: the catalog only through the trailer's `/Root`; `/AcroForm`; every page in order and its `/Annots` entry by entry, each distinct array once, keeping `/Widget` entries.

- **A field** is the nearest node from the widget up its own `/Parent` chain that holds a text-string `/T`; a widget with no such node is its own field. Fields are keyed by that node's reference.
- **Order:** at the first page and `/Annots` position where one of its widgets appears; `alsoOn` the other pages in order (at most 20, then "and more").
- **Not listed:** push buttons (`/Ff` bit 17); a field all of whose widgets are hidden (`/F` bit 2) or no-view (bit 6); fields with no widget on any page.
- **Kind:** `/FT` and `/Ff` from `widgetSettingsReader`: `/Tx` text, `/Btn` check box or radio (bit 16), `/Ch` drop-down (bit 18) or list box, `/Sig` signature; anything else `left` ("cannot-check").
- **Label:** the field node's own `/TU`, else its full name (each ancestor's `/T` from the top, joined with "."), else "Field N". Each `/T`, `/TU` and state name is cut to its first 400 UTF-16 units before anything else is done with it, and each ancestor's cut name prefix is memoised, so a long shared string is never copied whole; then tab, LF and CR to spaces, NFC, `marks.ts`' replacement, whitespace runs to one space, trim, cut to 200 characters with "…". A `b:` string, or one empty after cleaning, counts as none.
- **Radio choices:** for each widget of the group in list order, its on-state name; the word shown is the group's `/Opt` entry at that widget's index when `/Opt` is an array of text strings as long as `/Kids`, else the state name with `#xx` escapes decoded and the slash dropped, cleaned like a label. Widgets sharing one state name are one choice. A choice whose word is empty after cleaning leaves the field `cannot-check` (the guard refuses empty words; `add-form-fields` item 3). `chosen` is the choice whose state equals the field's `/V`, else null.
- **Drop-down choices:** each `/Opt` entry's shown word, cleaned as a label is; one empty after cleaning leaves the field `cannot-check`; `chosen` the entry whose stored word equals `/V`, else null.

### 4. Which fields can be filled, and which are left

A field is `left` with the first reason that applies, judged once per field at read time and again, identically, in the job. The page shows each reason with its next step (decision 11).

| Reason | When | Decided by |
| --- | --- | --- |
| signature | `/FT /Sig` | owner, 1 Dec 2026 |
| script | the widget or any node of its chain has `/AA` with `/K`, `/F`, `/V` or `/C`, or the field is in `/AcroForm /CO` | owner, 1 Dec 2026 |
| cannot-fill-yet | text: several lines (bit 13), comb (bit 25), `/Q` 1 or 2; drop-down: a list box (bit 18 clear) | owner, 1 Dec 2026, "list, leave for now" |
| read-only | `/Ff` bit 1 | default (question 1) |
| cannot-check | text: password (bit 14), file select (bit 21), `/RV`; a current `/V` that is not a text string, is `b:`, is longer than the field's limit (checked by length before any copy), or holds a tab or a character `marks.ts` would replace; a value holding LF or CR in a field that is not several-line (in a several-line field the owner's `cannot-fill-yet` comes first) | default (question 1) |
| cannot-check | any widget's `/AP /N` present but not one stream with no filter or Flate, or whose decoded drawing (decision 7) does not hold exactly one `/Tx BMC … EMC`, or holds outside it anything that can show text or a picture (`Tj`, `TJ`, `'`, `"`, any `Do`, or an inline picture `BI … EI`), read with `content.ts`' strict tokenizer in the engine's own file, any doubt counting; the drawings too large to read | default (question 1) |
| cannot-check | a `/V` on the widget or on any node between the widget and the field | default (question 1) |
| cannot-check | `/Ff` not a whole number from 0 to 2³² − 1; a widget not reached from `/Fields`; more than 1,000 widget entries for the field; Flatten's `/DA` rule fails (256 bytes; numbers, one `/Name size Tf`, at most one colour). A looping or too-deep chain turns the whole file away instead (decision 8, task 2.6) | default (question 1) |
| cannot-check | the font, found in the widget's own `/AP /N` `/Resources /Font`, else `/AcroForm /DR /Font` (the measured order): missing; not `/Type1` or `/TrueType`; `/Symbol` or `/ZapfDingbats`; embedded as a subset (a `/BaseFont` or `/FontName` with a six-letter prefix and "+"); an encoding dictionary whose `/Differences` give any code from 32 to 126 a glyph other than its standard one | O1b (default: a font embedded whole is accepted) |
| cannot-check | a drop-down: several choices (bit 22); any `/Opt` entry `b:`, longer than 200 characters, or outside the field's character rule; more than 500 entries; a pair whose stored and shown words differ | O1c (default) for the pair; default for the rest |
| cannot-check | check box or radio: a widget with no `/AP /N` dictionary of states, or no state other than `/Off`; a check box widget with more than one on state | default (question 1) |

**Characters:** a text or drop-down field whose font has `/WinAnsiEncoding` takes `'standard-font'`; any other simple encoding that passes the rule above (none, `/StandardEncoding`, `/MacRomanEncoding`, or a dictionary on either) takes `'plain-ascii'`, printable ASCII, by the owner's "English characters only" (`CLAUDE.md: Owner decisions, 1 Dec 2026`); when the base is none or `/StandardEncoding` (qpdf draws `'` and `` ` `` as ’ and ‘ there, measured by Flatten) it takes `'plain-ascii-no-quotes'`, printable ASCII without those two marks, by the owner's "Refuse them there" (`CLAUDE.md: Owner decisions, 2 Dec 2026`; `add-form-fields` item 1). A drop-down's choice words are checked against the same rule.

**One shared font lookup.** The lookup above, in the measured order, is a new function in `fields.ts` (task 2.1). Flatten PDF looks only in `/DR`; moving it onto the shared lookup changes its behaviour, so it is its own OpenSpec change, `fix-flatten-font-lookup`, not task 0.1; it comes after this tool and after the owner's "straight after" drawing change.

A text field whose current value holds letters outside its rule is still fillable: listed with its value; unchanged, set aside and kept as drawn; changed, the new answer must pass the rule.

### 5. The job, step by step, what is let go, and the qpdf instances

1. `plainCopy(tools, file, password)` (two instances); the input is not held after.
2. `readPages(tools, plain, { objects: true })` (one; the plain copy goes to qpdf through `PlainSource`); the drawings call of decision 7 (one, always started, with the list empty when there is nothing to read); the plan of decisions 3 and 4. `fieldCount` and `formKey` must equal the plan's, else the job fails as `engine` with a fixed sentence ("The form was read differently from before."). Every answer is checked (decision 6); any problem throws `AnswerRefused`. The text-work sum (decision 7) must fit, else `OutputLimit`.
3. One fresh qpdf, through `writePageUpdate` with `intermediate: true` and flags `--generate-appearances`, `--object-streams=disable`, at the budget of decision 8. The update:
   - `/AcroForm /NeedAppearances true`; `/XFA` deleted when present (owner, "Remove the XFA part");
   - each changed text field's node: `/V` as a `u:` string; each changed drop-down's node: `/V` its stored word for the choice;
   - each changed text or drop-down widget: `/AP /N` pointing to a new stream, a copy of its decoded drawing from step 2 with its dictionary (no `/Filter`, `/DecodeParms` or `/Length`), or no `/AP` when it had none, so qpdf never edits a drawing another box uses;
   - each changed check box's node: `/V` the widget's on state or `/Off`, each of its widgets' `/AS` the same where the widget has it, else `/Off`; each changed radio group's node: `/V` the chosen state, each kid widget's `/AS` that state where it has it, else `/Off`;
   - every page holding `/PDFkaroAll` has it deleted; every page whose `/Annots` holds anything but first listings of changed text and drop-down widgets gets, for this call, a new direct `/Annots` array of the changed text and drop-down widgets first listed there (in page order, then position, across the whole file; later listings of the same widget, on any page or the same one, are left off), and `/PDFkaroAll` its original `/Annots` value as it was (a reference stays a reference, so pages that shared one array share it again). Each changed widget is therefore redrawn once, on its own copy, and every page listing it shows the answer once `/Annots` is put back. Buttons are never left on `/Annots`, so qpdf never sets a state.
   - With nothing to redraw (only ticks), the call still runs with those `/Annots` emptied, so every job runs the same steps.
   The plain copy, the first read and the drawings' data are let go once the update is written into qpdf's memory.
4. `readPages` on the result (one).
5. One fresh qpdf, through `writePageUpdate`, `--object-streams=generate`, with `--check`: on the pages recorded in step 3 only, `/Annots` set to `/PDFkaroAll` and the key deleted; each set-aside button widget's `/AS` put back as read where it differs (matched by page and position in `/PDFkaroAll`); `/NeedAppearances true` put back if the file had it. The second read is let go once the update is written.

Each qpdf lives only inside its step. Seven instances in every job that writes; four in a job refused at step 2. At read time `inspect` runs `readPdf` (one; a damaged file or one waiting for its password stops here), `plainCopy` (two), `readPages` (one) and the drawings call (one, always started, also when `readPages` passes its caps or the plan turns the file away or finds no fields): five for every file qpdf opens. Progress: "Reading the file" through steps 1, 2 and 4; step 3 writes 0 to 45%, step 5 50 to 90%, the check to 100%. Imports: `plain`, `pages`, `fields`, `content` (only here: the `/Tx` check of decision 7 lives in this file), `qpdf`, `qpdf-json`, `inspect`, `src/widget/option-values`, `src/widget/form-limits`, `src/widget/marks`. Every thrown message is a fixed sentence; qpdf's printed text never enters an `Error`.

### 6. Answers

- **The check:** `acceptedAnswers(fields, formKey, sent)` from `src/widget/form-answers.ts` against the engine's own plan (as built in `add-form-fields`); `undefined` throws `AnswerRefused` from the same file.
- **Text:** `answerProblem` with `{ maxLength: min(/MaxLen, maxAnswer), characters }` (`/MaxLen` a whole number from 1, else `maxAnswer`): cleaned, then each character against the field's rule; a line break counts as a refused character. Empty is allowed: it clears the field.
- **Check box:** a boolean. **Radio, drop-down:** a whole number naming a listed choice.
- A pair naming a field out of range, a `left` field, a kind it is not, or a field twice: `AnswerRefused`.

### 7. Reading the drawings qpdf will edit

A new `readDrawings` in `fields.ts`, beside the moved `measureDrawings`, names every fillable text and drop-down widget's `/AP /N` stream in one qpdf call, decoded, into a JSON file capped as Flatten caps its measurement (32 MiB of text work as base64, plus 1,024 bytes a drawing and 4 KiB), and gives each drawing's decoded bytes and size. The `/Tx` check of decision 4 runs on those bytes in `src/engines/tools/fill-pdf-form.ts` with `content.ts`' tokenizer, so `fields.ts` imports no tokenizer and Flatten PDF's job fetches no `content-*.js`; if the cap is passed, every fillable text and drop-down field with a drawing is `left` ("cannot-check"). In the job the same call runs on the same plain copy; the copies of decision 5 are made from it. **Text work** is counted per widget redrawn (each changed widget once, decision 5), at read time and in the job: its drawing's decoded size, its `/DA` and its value; the sum must stay within 32 MiB. Listings stay bounded by the 1,000 entries a field.

### 8. Bounds and size budget

- **Full names (task 2.4's stop, 2 Dec 2026):** qpdf's drawing call works out the fully qualified name of every field it knows, from `/Fields` and from each widget on a page, whether or not the field is on `/Annots` for the call, so its time and memory follow the names' lengths times the fields (measured: 2,000 fields under one 2 MB parent name, a 2.5 MB file, took qpdf 82 s and 2.17 GB, then it failed). The read counts what qpdf will build: every node reached from `/Fields` (`reachedFields`) and every widget on a page, each once, each adding the length in UTF-16 units of its full name as qpdf climbs its own `/Parent` chain (each ancestor's `/T`, joined with "."; prefix lengths memoised per node, at most `fieldDepthLimit` steps, a loop counted up to the limit). Past `limits.fullNames`, 1 MiB (set by measurement, "As built"; renamed from `nameWork`, which Flatten PDF uses for resource names), the file is `unsupported` with `too-large-to-check`, before any qpdf drawing call; the job's plan runs the same count. The other strings a field shares down its tree were measured the same way and do not grow so: a 2 MB `/TU`, `/V` or `/DA` on a parent of 1,999 widgets leaves the job at 1.7 to 1.8 s (`/DA` and `/V` are bounded for fillable fields anyway). A genuine form whose full names pass 1 MiB (about 23,000 fields of IRS-length names, already past the 2,000-field limit) now hears "too large to check" rather than "more than 2,000 fields"; named in the pull request.
- **Whole file:** at most 100,000 `/Annots` entries read (counted on every page that lists them, repeats and non-dictionaries included); at most `maxFields` fields listed; dictionaries within `readPages`' 64 MB caps. Past any: `unsupported` with its reason.
- **One field:** 1,000 widget entries; `maxChoices` and 200 characters a choice; `/DA` 256 bytes; its current value within its limit. Past any: `left`.
- **All choices listed:** `maxAllChoices`; past it, the fields whose choices pass it are `left`.
- **Job:** the text work of decision 7; each changed widget listed once for the call, so entries left on `/Annots` are at most the changed widgets, within 1,000 a page and 100,000 in all.
- **Trees:** `/Parent` chains and `/Fields` as `fields.ts` walks them; full-name prefixes memoised per ancestor.
- **Size budget** of each write: `oneFileLimit(plain) + the copied drawings' bytes + 2 KiB × redrawn entries + 64 B × pages with a set-aside pair`, each update written through `pageUpdateWriter` and counted piece by piece.

### 9. Passwords, restrictions, signatures, tags, XFA, scripts

- **Passwords and restrictions:** dropped by the plain copy, as for the page tools; a restriction on filling in forms is not followed (question 2).
- **Signed files:** signature fields `left`; the file is written afresh, so a digital signature stops being valid; `/Perms` and `/DSS` stay; earlier saved versions inside the file are not kept.
- **Tags:** untouched; a value is drawn inside the field's `/Tx` marked content.
- **XFA:** with widgets on pages, `/XFA` and the XFA data copy of the old answers it holds are removed; with none, `unsupported` (`xfa-only`); by the owner's "Remove the XFA part" (`CLAUDE.md: Owner decisions, 1 Dec 2026`).
- **Scripts and submit buttons:** kept (question 12); a reader that runs them may send the form's answers where the form says.

### 10. Uniform requests

`loads = { read: ['qpdf'], job: ['qpdf'] }`; PDF.js through the draw set; the engine chunk brings `fields-*.js` and `content-*.js` in both steps, whatever the file; Flatten PDF's job gains `fields-*.js` only. At read time the instance count tells only damaged or waiting for a password (one to three) from every other file (five), as the drawings call always runs before the plan can turn a file away. Every job that writes starts seven; a job refused before writing four (only a page out of step with its file, or a file past the text work, reaches that). Starting a job tells GitHub the file was ready with a field to fill and that the visitor changed one. Named in the pull request, the Privacy draft and question 9.

### 11. The registry entry (words drafts for the owner's review)

After `sign-pdf`, group `edit`, `runsIn: 'browser'`, phase 2, `accepts: ['application/pdf']`, related `sign-pdf`, `flatten-pdf`, `merge-pdf`, `compress-pdf`, `protect-pdf`. Page: slug `fill-pdf-form`, name "Fill a form", summary "Type into a PDF form's fields, tick its boxes and pick its choices.", title "Fill in a PDF form in your browser - PDFkaro" (44 characters), description "Fill in a PDF form: type answers, tick boxes and pick choices, and keep the form working. The file stays on your device and is not uploaded." (under 155), heading "Fill in a PDF form", sentence "Type into the fields of a PDF form, tick its boxes and pick its choices. Your file stays on your device."

Widget: the shared one-file picker words; `actionLabel` "Fill in and download"; `writingLabel` "Writing the filled-in form"; `doneHeading` "Your filled-in form is ready"; `failedHeading` "The form was not filled in."; `tooFewFiles` "Choose a PDF form to fill in."; `outputSuffix` `filled`; one file; `resultPages: 'input'`; `memoryAdvice` "Try on a computer."; `items: 'files'`, no item controls, one output;

- `unsupportedHeading` "cannot be filled in by this tool."; advice by reason, as `formFields.turnedAway` (as built in `add-form-fields`): `xfa-only` "It is a form made with Adobe's XFA alone, which this tool cannot read. Open it in Adobe Acrobat Reader to fill it in."; `too-many-fields` "It has more than 2,000 fields, more than this tool can list. Open it in a PDF reader to fill it in."; `too-large-to-check` "This form is too large for this tool to check. Open it in a PDF reader to fill it in.";
- `formFields`: `listHeading` "Fields in this form"; `charactersNote` "Typed answers can use letters from English and other Western European languages, numbers and common marks."; `plainAscii` "This field takes English letters, numbers and common marks only."; `plainAsciiNoQuotes` "This field takes English letters, numbers and common marks only, but not apostrophes or the backtick (`)."; `charactersAdvice` "Other letters cannot be typed here yet."; `unchanged` "Change at least one field first."; `nothingFillable` "None of these fields can be filled here."; reasons: signature "A signature field. Left as it is. You can sign it in a PDF reader afterwards."; script "This field runs a script. Left as it is. You can fill it in a PDF reader afterwards."; read-only "The form does not allow changes to this field."; cannot-fill-yet "This tool cannot fill this kind of field yet. Left as it is. You can fill it in a PDF reader afterwards."; cannot-check "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards."; `noFields` heading "has no form fields to fill." and advice "This tool fills in the fields a form already has. It cannot add new ones."; `noChoice` "No choice". The shared sentences are `add-form-fields`' own ("This answer has 10 characters. Use 9 or fewer.", the quote-mark sentences, "“Email address” on page 2 needs a change.").
- `resultNotes`: "The form still works: you can change these answers later in your PDF reader. Fields this tool did not fill are left as they were." and "If the form was also made with Adobe's XFA, that part was removed so every reader shows your answers. A digital signature in the file is no longer valid. The new file has no password and no restrictions, even if the file you chose had them."

Hub (`edit`): description "Add page numbers, a watermark or a signature to a PDF, or fill in a form, in your browser. The file stays on your device and is not uploaded." (141 characters); sentence "Tools that add page numbers, a watermark or a signature to a PDF, or fill in its form." (`claimsDevice` stays true.)

### 12. Page text (`src/content/tools/fill-pdf-form.md`)

250 to 500 words, marked as a draft: three how-to steps; "Which fields can I fill in?"; "Why can some fields not be filled?" (signature and script fields, fields the form does not allow changes to, fields of several lines, letter boxes, centred or right-aligned text, list boxes, password fields: left as they are, and what to try: a PDF reader afterwards); "Can I change the answers later?" (yes); "Are my answers sent anywhere?" (no: they stay in the page and are not sent anywhere; the browser may offer to remember them); "Can I type in Hindi or other scripts?" (not yet); "Can I fill in the form on the page itself?" (not yet); "What happens to a signed form?"; "What about forms made with XFA?"; "Can the form still send my answers?" (a form with a submit button or scripts can still send its answers when opened in a reader that runs them); the password and restrictions sentence, and to fill only forms the visitor may change.

### 13. The Privacy page draft

The "In short" list gains form answers beside passwords and typed text. A Fill a form paragraph, marked as a draft, each sentence tied to code and a test (`privacy-page.test.ts`):

- the form's field names, tooltips, current values and choice words are read in the tool's worker and shown on the page as text; they are not sent anywhere;
- typed answers are used only by the page and the job's fresh tool worker, by message, never PDF.js's worker; they are kept through Cancel, a failure, "Go back to your file" and after the result, and forgotten on "Start again", when the file is removed, replaced or read again as a different form, and when the page is left (the page does not claim they are wiped at the exact moment it is left); the site does not store them;
- the page shows the file's own field names, tooltips and current values; a sentence about a refused answer may name up to three of its characters, on the page only;
- the page asks the browser not to remember or suggest answers, but some browsers may still offer saved details, which may be copied to the browser account;
- the new file holds every answer as a field value and drawing, and every other field's value as it was, including fields that are hidden; it has no password and no restrictions; a form's XFA part, with its copy of the old answers, is removed; earlier saved versions inside the file are not kept; signature data stays;
- scripts and submit buttons stay, and a reader that runs them can send the form's answers where the form says;
- beside the uniform-requests paragraphs: on Fill a form the number of requests for qpdf can tell GitHub whether a picked file was damaged or waiting for a password, not how many fields it has; starting a job tells it the file had a field to fill and that one was changed.

### 14. Fixtures (`make.mjs`, section 21)

- `fill-kinds.pdf`: two pages (the second turned 90°), with `SECRET-` markers in names, tooltips, values and old drawings: one-line text fields (with a tooltip; under a parent `address`; `/MaxLen 9`; required; with no name or tooltip; holding a Hindi value in an embedded whole font; on both pages; with no drawing, `/DR` Helvetica WinAnsi; with a font of a Mac Roman base dictionary, taking plain ASCII); two fields sharing one drawing; a field whose drawing has no `/Tx BMC` and shows `SECRET-OLD`; a field whose widget holds its own `/V` `SECRET-WIDGET`; a check box; a radio group with `/Opt` words and one without; a drop-down; a drop-down with differing stored and shown words; a list box; several-line, comb, centred, right-aligned, password and rich-text fields; a field with a subset font; a read-only field; a field with a keystroke script; a signed signature field; a push button with a submit action; a hidden field holding `SECRET-HIDDEN`; a link, a note, a bookmark and an attachment.
- `fill-xfa.pdf`: ordinary fields with an `/XFA` stream holding `SECRET-XFA`.

The XFA-only form, 2,001 fields, 100,001 entries, P1 and P2, deep and looping chains, five fields of forty entries over one drawing, a drawing bomb, a shared 60 MB indirect string used by 2,000 fields, and the `/DA` cases are made in memory by `tests/unit/fill-helpers.ts`.

## Effect on page weight and on when WebAssembly is fetched

The page is a tool page like the others, about 80 KB by gzip before a file is picked (weighed in task 9.2). No WebAssembly or engine is fetched before a pick; after it, the same read set as every qpdf tool, with the workspace chunk grown by the field list (measured in `add-form-fields` and task 4.2). The job fetches `fill-pdf-form-*.js` with shared chunks already built (`pages-*.js`, `option-values-*.js`, `content-*.js`, `fields-*.js`).

## Threats considered

| Threat | Handling |
| --- | --- |
| Settings reached through a widget's own `/Parent`, orphan widgets | judged up the widget's own chain; unreached, looping or too deep is `left`; tests P1, P2 |
| A `/V` below the field winning in qpdf | `left` (decision 4) |
| A shared drawing edited in place, showing the answer in another field; qpdf's crash on many entries over one drawing | each changed widget drawn on its own copy and listed once on the drawing call; text work counted per widget redrawn; tests: two fields sharing a drawing, five fields of forty entries over one drawing |
| An old value left beside the new one | `left` unless no drawing or exactly one `/Tx` part with no text outside; test `SECRET-OLD` absent |
| Letters replaced silently by qpdf | answers held to the field's character rule; WinAnsi for the Western European set, plain ASCII otherwise; subset fonts left; tests search the output text |
| Password fields drawn in clear | `left` |
| Hostile `/DA` | strict grammar, 256 bytes |
| Decode bombs in old drawings | read in one capped call; the job's sum within 32 MiB |
| Long or shared strings (values, names, tooltips) | values checked by length before copy; names cut to 400 units before joining or normalising, ancestors memoised; the guard checks lengths; test: a shared 60 MB string used by 2,000 fields |
| Many widget entries, huge choice lists | bounds counted before qpdf (decision 8) |
| Long field names shared by many fields (qpdf names every field in its drawing call: names × fields) | the full-name work counted at read time and in the job, 1 MiB; a `/Kids` tree deeper than 32 below `/Fields`, or a `/Parent` climb that loops or reaches 32 steps, counts as past it; past it the file is turned away (`too-large-to-check`); tests at the edge, on 2,000 fields under a 2 MB name, on a 33-deep `/Kids` chain, on a 20,000-node `/Parent` chain and on a loop entered from two points |
| Hostile labels and choice words | cleaned with `marks.ts`, cut, shown as text only; checked again by the guard |
| A changed widget listed many times on `/Annots` (qpdf stacks drawings and crashes from about 300) | listed once across the file for the call; test with one widget listed 300 times |
| A font embedded whole draws with the form author's glyphs, which may not look like the letters asked for | accepted risk (O1b, default); subset fonts left; `/Differences` that remap 32–126 left |
| Answers forged around the page | checked again in the engine by field number against its own plan; `fieldCount` and `formKey` must match |
| Our private key planted | deleted from every page in update 1; only recorded pages restored |
| Updates silently not applied | updates only on the plain copy; a test pins it |
| Oversized output or updates | `pageUpdateWriter` and `cappedWrite` |
| Oversized file | no limit; the shared 100 MB and 20,000-page notices; task 3.4 stops the build if the 110 MB peak passes a ceiling |
| Hostile file name, field text or answers in messages | fixed sentences only; never in a path, an `Error` or a log; unit test |
| Document and field scripts | never run; script fields left; scripts kept and said |

## Tests

- `tests/unit/fields.test.ts` (added to): field identity, full names with cut prefixes, `actions`, the measured font lookup, the character rule by encoding, `readDrawings`; and the `/Tx` check on drawings (one part, none, two; text, any `Do` or an inline picture outside; doubt), these in `fill-pdf-form.test.ts`, as the check lives in the engine.
- `tests/unit/fill-pdf-form.test.ts`: every row of decision 4 and every bound of decision 8 at its edge and one past it (the full-name work too, failing first); labels (tooltip, full name, "Field N", 5,000 characters with controls and direction marks, a shared 60 MB string); radio words; the engine on `form.pdf`, `fill-kinds.pdf` (each fillable kind filled and read back; every untouched field's dictionary and drawing byte for byte; the two fields sharing a drawing: only the changed one shows the answer; `SECRET-OLD` and `SECRET-WIDGET` fields left and unchanged; `/Annots` order kept; set-aside buttons' `/AS` kept; the field on two pages drawn on both; the plain-ASCII field; no `?` in the output text; `SECRET-HIDDEN` kept as a value), `fill-xfa.pdf` (`/XFA` and `SECRET-XFA` gone), `tagged.pdf`, `rich.pdf`, a form with `/NeedAppearances` (restored), a protected form (no password after), an output with no earlier saved version; answers refused; `fieldCount` and `formKey` mismatches; the drawing bomb; five fields of forty entries over one drawing; one widget listed 300 times on one page and across pages (no crash, every listing shows the answer once); a planted `/PDFkaroAll` on a recorded and an unrecorded page; the unplain-file update pinned; instances counted: seven in every writing job, four in a refused one, five at read for a ready form, no fields, an XFA-only form, 2,001 fields, 100,001 entries and a file past the reading caps; no thrown message holding a field name, label, value, answer, password or file name.
- The multilingual file and `chinese-unembedded.pdf`: no fields.
- `engine-loads` shard: `fill-pdf-form` asks for `qpdf` only.
- `tests/e2e/fill-pdf-form.spec.ts` at 360 and 1280: every state of the spec; a filled download read back; the no-upload test; leaving the page by `pagehide` and Back, as `protect-pdf.spec.ts` does, with no answer kept; `uniform-requests.spec.ts` including an XFA-only form and a 2,001-field form; `performance.spec.ts` with a 2,000-field form at CPU ×4, typing at the length limits, a 1 MB paste and an all-emoji form at the guard's limits (carried from `add-form-fields`).

## Risks / Trade-offs

- [The largest group of real fields, centred or right-aligned (145 of 361), is left] → the owner's "list, leave for now"; named on the page; the next change draws them.
- [Fields with a Mac Roman or other font take only plain ASCII] → the owner's "English characters only"; a sentence beside the field.
- [qpdf's drawing of a filled value differs from a reader's in padding or auto size; a field with no drawing gets no border from `/MK`] → measured on the real forms, where borders are part of the page; hand checks in issue #7.
- [Readers that honour `/NeedAppearances` redraw every field] → restored only when the file had it.
- [Removing XFA changes how Adobe Reader shows a hybrid form] → the owner's "Remove the XFA part"; a result note and the page say so.
- [A long form on a slow phone] → 200 fields at a time, memoised rows; the performance test.
- [Seven qpdf instances in a job] → measured in task 3.4.

## Migration Plan

None: a new page. Rollback is removing the registry entry. The task 0.1 move and `add-form-fields` each roll back on their own.

## Open Questions

None. The owner's answers of 1 Dec 2026 settle the library, the hard kinds, plain-ASCII fonts and XFA; O1b and O1c go ahead on their defaults.

## Left for later

In the owner's order of 2 Dec 2026 ("Fix both first"; `CLAUDE.md`), straight after this tool:

1. **Flatten PDF's full-name bound.** Flatten PDF has the same exposure (stage 1 security, reproduced: one ordinary field and a 512 KB `/T` over 2,000 non-widget kids took 80 s and 2.2 GB, then qpdf exit 2). Its plan needs `fullNameWork` with the depth and loop turn-away, as its own change; a follow-up line for `CLAUDE.md`. Flatten PDF is not changed here.
2. **A shared cap on what PDF.js unpacks for a thumbnail.** A field drawing that unpacks to 1 GiB costs every PDF tool page about 2 GB in Chromium, from PDF.js drawing it for the thumbnail (measured on Merge PDF and Flatten PDF in task 3.4). Beside it: unpack accepted field drawings from their raw data ourselves (`rawBatches` and `inflateLimited`, held to the text work) instead of qpdf's inline JSON, for Fill a form's `readDrawings` and Flatten PDF's `measureDrawings`. That removes the roughly 1 GB qpdf adds (proposal O1d).
3. **The box drawing:** several-line, comb, centred and right-aligned text and list boxes (owner, 1 Dec 2026, "Ship now, draw next"). It must show that pdf-lib only measures text on a scratch document that never sees the visitor's file, while qpdf places the result through the update, or ask the owner.
4. `fix-flatten-font-lookup`: Flatten PDF onto the shared font lookup, its own OpenSpec change, after the box drawing.

Also left:
- **Focus after a file is turned away or found damaged falls to the page body** on Fill a form, as on Flatten PDF and Compress PDF; a small shared change should move it to the notice's heading (stage 2, UX).
- Filling on top of the page picture (owner).
- Other scripts in answers (issue #20).
- Typing one's own words into an editable drop-down; clearing a radio group.
- Next steps after the result, and carrying the file into Flatten PDF or Sign PDF.
- Four private copies of a base64 writer now, with Fill a form's own in `fill-pdf-form.ts`; one shared helper later.

### Notes for the pull request

- Flatten PDF now fetches one more built file, `marks-*.js` (209 B), with `fields-*.js`, because `fields.ts` imports `marks.ts` for labels.
- A genuine form whose full names pass 1 MiB (about 23,000 fields of IRS-length names) hears "This form is too large for this tool to check." rather than "more than 2,000 fields".
- On Fill a form, the number of requests during a job can tell GitHub whether the file was turned away before the new file was written: four qpdf instances in a job refused before writing, seven in one that writes (tested). Nothing of the file or the answers is sent. Said on the Privacy draft.
- **"Go back to your file" after the result** (stage 2 UX; agent's choice). Fill a form's result has the same secondary control as after a failure. It returns to the list with the answers kept, which makes true what the design, proposal question 8 and the Privacy draft say. An input file's own password is forgotten when a job gives a file (entry 21 of `CLAUDE.md`), so a protected form asks for it again. A re-read that gives the same form (same file, form key and field count) keeps the answers; the Privacy draft now says answers are forgotten when the file is "read again as a different form". Sign PDF's open question "Redoing a signature" is the sibling.
- **The no-fields notice no longer has its own "Choose another file"**; the one on the file's row remains (stage 2 UX).

### Stage 2, round 1 fixes, as built

- **Held parts let go.** The client clears the form parts it holds when a read ends any way: `detach`, and a new `settle` used wherever a request is answered. Tested by parts arriving, then `end()`, then nothing kept and a later read untouched.
- **Name depth through the memo.** `fullNameWork`, `fieldIdentityReader` and `fullNameReader` keep each node's depth beside its value. A memoised depth plus the climb past `fieldDepthLimit` gives Infinity, or an unreadable chain. Each node counts its name's length plus its depth, so empty names count. Tested: a 33-node chain listed top-down with `/T ()` is turned away at read. The edge test's total is now 23 units (4 + 1 for the parent, 7 + 2 for each kid).
- **Indirect names.** `/T` is resolved in all three readers. A text or binary `/T` is a name to all three, as to qpdf; a binary one still gives no label text. Tested: an indirect 2 MB name over 2,000 fields is turned away, and a parent named indirectly over two unnamed boxes is one field, filled in both boxes.
- **Down and rollover drawings.** A changed box's `/AP` keeps only its new `/N`; readers draw `/N` for both states then. Tested: `SECRET-OLDV` is gone from the file. No real form's text boxes are affected.
- **The first read let go.** Only each page's own `/Annots` list is kept for the second update; the read, its objects and the drawings are released before the result is read again. At round 1 this was not wholly true: `first`, its resolver (which keeps the whole objects map) and `plan` stayed in scope until the job returned (code review, round 2). Steps 1 to 3 now run in their own function, `firstStage`, which gives back only the drawn file, the `/Annots` lists, the buttons' states, `/NeedAppearances` and the size limit. The 110 MB form's job peak in Node (job alone, the read in its own process, three runs each) is the same before and after: 1.141–1.145 GB before, 1.142–1.145 GB after. Its first read holds few objects, so the job's peak is not set while the result is read again.
- **One drain.** `drainSteps` in `src/widget/steps.ts` (no imports) runs `prepareForm`, the worker's form check and the tests; `runAtOnce` is gone. `check:worker`'s summary names the rule that `fields.ts` never imports `content.ts`.
- **Words.** `plainAsciiNoQuotes` now ends "…but not apostrophes or the backtick (`)." On the Privacy draft: "the tool's fresh worker"; "read again as a different form"; and the request sentence for a job turned away before writing, tied to the "qpdf instances" unit test.
- **Rows are drawn 5 a frame,** down from 10 (since replaced by rows paced by time, below). The emoji form at the limits failed 1 run in 10 at 10 rows (a 109 ms layout task). At 5 rows it failed 1 in 20 (101 ms).

### Rows paced by time (after stage 2, round 1)

No flaky test may be merged (coordinator), so rows are drawn by time rather than by a fixed count. `rowsForFrame(cost, last)` gives `floor(8 ms / cost)` rows, clamped to between 1 and 50 and to at most twice the frame before. `rowCostOf(ms, added, previous)` is the cost per row measured on the frame before, never below half the cost before: from the rows' request in `requestAnimationFrame`, through React's commit, to the layout the layout effect reads once with `document.body.offsetHeight`. A new form starts with 1 row, and its first paced frame draws one row too: `firstRowCost` is the whole 8 ms budget (it was an assumed 2 ms a row at first; see "The thin margin" below). Both functions are plain and unit-tested. Heavy rows (inputs holding 1,000 emoji, about 10 ms each at CPU ×4) drop to one a frame; ordinary rows go up to 50. Focus moves when the first added field exists, and the status line speaks when the batch is complete, as before. The rows are set inside the `requestAnimationFrame` callback with `flushSync`, so React renders them in that frame and the time measured is the rows' work, not a wait for React's next task; and the pacing lives in `PacedFormFields`, so each frame renders only it and the list, not the whole workspace. Without these two (first try), React's wait and the workspace's own render were counted as row cost, rows fell to one a frame from the second batch on, and the second batch of the 2,000-field form took about 3.2 s at CPU ×4, so its 5-second wait failed 3 runs in 20. With them, the first batch takes about 0.4 s and the second about 0.3 s (12 to 21 rows a frame). Both Fill a form performance tests then passed 20 runs in 20 each at CPU ×4 (2 Dec 2026): the longest task of the page's own code was at most 98 ms on the 2,000-field form (median about 63 ms; one run at 95 and one at 98, so the margin under 100 ms is thin) and at most 89 ms on the emoji form at the limits (median about 66 ms).

### The thin margin (after stage 2, round 1)

At 98 ms on the 2,000-field form the margin under 100 ms was thin, so the long tasks were placed with the page's own long-task timings, page marks at each step, CPU profiles and Chromium traces at CPU ×4 (2 Dec 2026), and each cause dealt with:

- **The tool's code arriving after a pick (63 to 95 ms).** Almost all of it was the module's own first lines: `format.ts` made one `Intl.NumberFormat('en-GB')` there, and the browser's first number formatter loads its locale data (43 to 87 ms alone at CPU ×4). `number` now groups whole numbers itself, with no Intl; a fraction or a number past 2^53 goes to one formatter made on first use. The text is the same as `toLocaleString('en-GB')` for every value tested, `-0`, NaN and infinity included. This reaches every tool page.
- **The pasted megabyte (65 to 94 ms).** The answer was counted (`codePointLength`, one pass over a million units) several times for one input event: its row, the main button's hold and the sentence said (43 to 57 ms). At first the last long text was remembered in `form-limits.ts`'s own variables, but that held an answer past "Start again", removing the file and leaving the page (privacy, architect and code review, round 2). Now the count is made once where the answer is typed (`longAnswerLength`, in the workspace's answer handler) and kept beside the answer in the widget state (`answerLengths`, cleared with `answers` on every path that clears them). `fieldProblem`, `formHold` and each row take it from there, and no counting file holds a module-level variable (tested). The browser's own `value` setter (15 to 21 ms) stays.
- **Pressing the main button (66 to 91 ms).** Cancel used to take focus in the same task as the working step's commit. With a long form's rows just hidden, that focus laid the page out at once (33 to 36 ms). Cancel now takes focus once the browser has drawn the working step (a frame, then a task), and not at all if the step has moved on. This reaches every tool page.
- **The emoji form's first rows (58 to 101 ms).** The first paced frame drew four rows at the assumed 2 ms a row, and four rows of 1,000 emoji took 48 to 66 ms of layout. Also, one frame measured cheap (2 ms where its neighbours took 6 to 14) let twice as many heavy rows into the next frame. Now: the first paced frame draws one row (`firstRowCost` is the whole budget); a frame never draws more than twice the rows of the frame before; and a measured cost never falls below half the cost before (`rowCostOf(ms, added, previous)`). A new form starts again from one row. The 2,000-field form's ordinary rows still reach 10 to 30 a frame within a few frames, and its second batch still takes under a second.
- **A form's fields sent in parts of 50 (40 to 47 ms to unpack, plus a 17 ms clean-up).** This was on the emoji form at the page check's limits. Parts are now 10 fields (`fieldsPerMessage`), so at most 200 messages for 2,000 fields; the client's and the message check's bound still follow `fieldMessages(maxFields)`.

After round 2's changes (the count kept in the state, focus after going back, `firstStage`), both tests passed 20 runs in 20 again. The longest task was at most 99 ms on the 2,000-field form, in one run; the other 19 were at most 80 ms, and 10 had no task over 50 ms. On the emoji form it was at most 60 ms. In 16 more runs placed by phase, the only tasks over 60 ms were the main button's click (62 and 74 ms): 30 to 31 ms of script, the click handler, React's render and effects and Playwright's own hit test, and 32 to 43 ms of the browser's own native work in the same task. The one 99 ms run was not placed.

To keep a clear margin, the main button's press was then made shorter on every tool: `start` ends the reading worker and shows the working step in the press's own task, then waits one task (`browserPace.pause`) before it builds the job's options, starts the job's fresh worker and sends the files. If Cancel, "Start again" or leaving comes in between, the job's turn is no longer current and no worker starts. The fresh worker still loads the tool's whole job set before the engine sees a file, so the requests are unchanged (uniform-requests for `/fill-pdf-form`, and the end-to-end tests of Merge, Split, Compress, Protect and Rotate, which use the main button and Cancel, pass). Both performance tests then passed 20 runs in 20. The longest task was at most 72 ms on the 2,000-field form (median about 26 ms, 10 runs with no task over 50 ms) and at most 74 ms on the emoji form (16 runs with none over 50 ms). No run passed 80 ms.

At round 1, both performance tests passed 20 runs in 20 each. The longest task was at most 79 ms on the 2,000-field form, with 16 of 20 runs having no task over 50 ms, so the median is under 50. On the emoji form it was at most 53 ms, with 17 of 20 under 50.

The tasks still over 50 ms are Playwright's own input tasks (a click, or `fill` with 1,000 to 2,000 letters). In these, Chromium runs a rendering update inside the input task: style, layout, pre-paint and paint of the change, 30 to 60 ms of them. Our own script in those tasks measured 20 to 41 ms in the traces: the click handler and React's render and effects, or the input handler. Under tracing, which slows every task, a few such tasks reached 80 to 99 ms; their script part was the same.

