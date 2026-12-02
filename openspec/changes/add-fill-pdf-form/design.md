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
- **The rows.** `FormFieldList` draws `drawn` rows of the `shown` batch. `ToolWorkspace` starts each batch with 25 rows and adds 25 a frame. "Show the next … fields" appears only once the batch is drawn. Focus moves to the first added field once it exists, and the status line says "Showing N of M fields" once the batch is complete. `fieldBatch` stays 200.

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
| cannot-check | `/Ff` not a whole number from 0 to 2³² − 1; a looping, too-deep or unreached chain; more than 1,000 widget entries for the field; Flatten's `/DA` rule fails (256 bytes; numbers, one `/Name size Tf`, at most one colour) | default (question 1) |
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
- `formFields`: `listHeading` "Fields in this form"; `charactersNote` "Typed answers can use letters from English and other Western European languages, numbers and common marks."; `plainAscii` "This field takes English letters, numbers and common marks only."; `plainAsciiNoQuotes` "This field takes English letters, numbers and common marks only, but not apostrophes or the ` mark."; `charactersAdvice` "Other letters cannot be typed here yet."; `unchanged` "Change at least one field first."; `nothingFillable` "None of these fields can be filled here."; reasons: signature "A signature field. Left as it is. You can sign it in a PDF reader afterwards."; script "This field runs a script. Left as it is. You can fill it in a PDF reader afterwards."; read-only "The form does not allow changes to this field."; cannot-fill-yet "This tool cannot fill this kind of field yet. Left as it is. You can fill it in a PDF reader afterwards."; cannot-check "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards."; `noFields` heading "has no form fields to fill." and advice "This tool fills in the fields a form already has. It cannot add new ones."; `noChoice` "No choice". The shared sentences are `add-form-fields`' own ("This answer has 10 characters. Use 9 or fewer.", the quote-mark sentences, "“Email address” on page 2 needs a change.").
- `resultNotes`: "The form still works: you can change these answers later in your PDF reader. Fields this tool did not fill are left as they were." and "If the form was also made with Adobe's XFA, that part was removed so every reader shows your answers. A digital signature in the file is no longer valid. The new file has no password and no restrictions, even if the file you chose had them."

Hub (`edit`): description "Add page numbers, a watermark or a signature to a PDF, or fill in a form, in your browser. The file stays on your device and is not uploaded." (141 characters); sentence "Tools that add page numbers, a watermark or a signature to a PDF, or fill in its form." (`claimsDevice` stays true.)

### 12. Page text (`src/content/tools/fill-pdf-form.md`)

250 to 500 words, marked as a draft: three how-to steps; "Which fields can I fill in?"; "Why can some fields not be filled?" (signature and script fields, fields the form does not allow changes to, fields of several lines, letter boxes, centred or right-aligned text, list boxes, password fields: left as they are, and what to try: a PDF reader afterwards); "Can I change the answers later?" (yes); "Are my answers sent anywhere?" (no: they stay in the page and are not sent anywhere; the browser may offer to remember them); "Can I type in Hindi or other scripts?" (not yet); "Can I fill in the form on the page itself?" (not yet); "What happens to a signed form?"; "What about forms made with XFA?"; "Can the form still send my answers?" (a form with a submit button or scripts can still send its answers when opened in a reader that runs them); the password and restrictions sentence, and to fill only forms the visitor may change.

### 13. The Privacy page draft

The "In short" list gains form answers beside passwords and typed text. A Fill a form paragraph, marked as a draft, each sentence tied to code and a test (`privacy-page.test.ts`):

- the form's field names, tooltips, current values and choice words are read in the tool's worker and shown on the page as text; they are not sent anywhere;
- typed answers are used only by the page and the job's fresh tool worker, by message, never PDF.js's worker; they are kept through Cancel, a failure, "Go back to your file" and after the result, and forgotten on "Start again", when the file is removed, replaced or read again, and when the page is left (the page does not claim they are wiped at the exact moment it is left); the site does not store them;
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

- **A field drawing that unpacks to 1 GiB costs every PDF tool page about 2 GB in Chromium,** from PDF.js drawing it for the thumbnail (measured on Merge PDF and Flatten PDF in task 3.4). Fill a form adds about 1 GB from qpdf (proposal O1d). Needs its own shared change: a cap on what PDF.js may unpack for a thumbnail.

- **Flatten PDF has the same exposure** (stage 1 security, reproduced: one ordinary field and a 512 KB `/T` over 2,000 non-widget kids took 80 s and 2.2 GB, then qpdf exit 2). Its plan needs `fullNameWork` with the depth and loop turn-away; its own change straight after this tool, and a follow-up line for `CLAUDE.md`. Flatten PDF is not changed here.

- **The next change, straight after this one** (owner, 1 Dec 2026, "Ship now, draw next"): drawing several-line, comb, centred and right-aligned text and list boxes. It must show that pdf-lib only measures text on a scratch document that never sees the visitor's file, while qpdf places the result through the update, or ask the owner.
- `fix-flatten-font-lookup`: Flatten PDF onto the shared font lookup, its own OpenSpec change after this tool and the drawing change.
- Filling on top of the page picture (owner).
- Other scripts in answers (issue #20).
- Typing one's own words into an editable drop-down; clearing a radio group.
- Next steps after the result, and carrying the file into Flatten PDF or Sign PDF.

## As built (tasks 0.2 to 3.4; stopped at task 2.4's stop rule)

Built on `add-form-fields` as built (b04ae8f, PR #54). Tasks 0.2, 1.1, 2.1 to 2.3, 3.1 to 3.3 and the page text and Privacy draft (5.2) are written and their unit tests pass; the end-to-end, performance and uniform-requests tests (6.1, 6.2, 7.1, 7.2) are written but **not yet run**, as the build stopped at task 2.4 (below).

### Departures from the decisions above

- **The `/Tx` check is stricter about inline pictures** (decision 4): the strict tokenizer handles `BI … EI` itself and tells the editor nothing, so the engine refuses any drawing holding `BI` as a word of its own anywhere, inside the `/Tx` part or not, and inside a string (any doubt counts). No change to `content.ts`.
- **Past 100,000 `/Annots` entries the reason is `too-large-to-check`** (decision 8 names no reason). Its advice now names no cause (proposal O1e).
- **Labels cut to 400 units end with "…"** even when the cleaned label is shorter than 200 characters, so a name cut before cleaning always shows it was cut (`nameText` keeps 402 units for this).
- **A drop-down with `/I`** (selected indices) is left as "cannot-check", like several choices; none on the real forms.
- **Radio buttons must each have exactly one on state** (decision 4 names this for check boxes only), and every widget's `/AS` must agree with the field's `/V` (as Flatten PDF checks), so the page never shows a state a reader does not.
- **The shared 60 MB string test** in `fill-pdf-form.test.ts` uses one 4 MB name shared by 2,000 fields, to keep the unit run inside the container's memory; the 60 MB case is measured below.
- **`fields.ts`** gains `actions` and `maxLen` in `widgetSettingsReader` (Flatten PDF reads neither; its tests pass unchanged, and `fields.test.ts`'s one exact-shape expectation gains the two keys), and more `flag` bits.

### Measured (Node, `maxRSS`, read and job in separate processes, our qpdf build)

| File | Read | Job (one answer unless said) | Peak |
| --- | --- | --- | --- |
| `form.pdf` | 0.05 s, 2 fields | 0.08 s | 0.13 GB |
| `fill-kinds.pdf` | 0.08 s, 33 fields | 0.19 s | 0.13 GB |
| f1040 / f8822 / fw4 / fw9 | 0.26 / 0.09 / 0.26 / 0.15 s | 0.54 / 0.20 / 0.65 / 0.29 s | ≤ 0.17 GB |
| SF 2809 (1.8 MB) | 0.63 s, 97 fields | 1.55 s | 0.22 GB |
| 2,000 fields with drawings | 0.80 s | 1.47 s; all 2,000 answered 1.59 s | 0.20 GB |
| 110 MB file (no fields) | 0.93 s | refused (no answer possible) | 1.04 GB |
| `pdfkaro-many-pages.pdf` (no fields) | 14.1 s | refused | 0.68 GB |
| 100,000 entries (100 pages sharing 1,000) | 0.15 s | 0.36 s | 0.16 GB |
| one widget listed 1,000 times | 0.05 s | 0.10 s | 0.13 GB |
| 5 fields × 40 widgets over one drawing | 0.08 s | 0.15 s; all 5 answered 0.21 s | 0.14 GB |
| a drawing unpacking to 1 GiB | 2.19 s (left) | 1.71 s | **1.12 GB read, 1.25 GB job** |
| one 60 MB name shared by 2,000 fields (63 MB) | 13.9 s | **qpdf exit 2 after 66 s** | **1.98 GB** |
| one 2 MB name shared by 2,000 fields (2.5 MB) | 0.79 s | **qpdf exit 2 after 81 s** | **2.16 GB** |
| one 6 MB name, 2,000 fields / 60 MB name, 200 fields | 1.65 / 12.7 s | qpdf exit 2 after 74 / 63 s | 2.14 / 1.97 GB |

The 110 MB file holds no fields, so no job could be measured on it; its read peaks at 1.04 GB, under the 1.19 GB ceiling. The Chromium measurements were not made.

The real-form survey is reproduced exactly: 34, 15, 4, 4 and 33 text fields filled; every button; the same left groups.

### Stop (task 2.4): qpdf's work follows the fields' full names, not the file

`qpdf --generate-appearances` works out every field's fully qualified name from `/Fields`, however few fields are on `/Annots` for the call. A file whose fields share one long ancestor name makes that work names × fields: 2,000 fields under one 2 MB name (a 2.5 MB file) take qpdf 81 s and 2.16 GB in Node, and it then fails (exit 2), so the visitor waits over a minute for the shared "could not write" failure. No bound in decision 8 counts this. The fix this plan would need, for the owner and the reviewers:

- **A new bound, counted at read time:** the sum of every field node's full-name length over the `/Fields` tree (as qpdf builds them), turned away as `too-large-to-check` past a limit such as 1 MiB, with a test at the edge. It would also be the reason `fullNameReader` exists for labels, and costs nothing for ordinary forms (the IRS names are about 40 characters).

The drawing bomb is a second, smaller exposure, shared with Flatten PDF's measuring call and every writer's `qpdf --check` (CLAUDE.md entry 34): qpdf decodes the whole stream in its own memory before the JSON cap refuses it, so the job peaks at 1.25 GB in Node, over the 1.19 GB ceiling. Reading raw data and inflating it ourselves would need `fflate` in this tool's `loads` (a change to decision 10).

### The full-name bound (task 2.5, after task 2.4's stop)

Built as decision 8 now says: `fullNameWork` in `fields.ts` counts, in the plan (`survey`), every node `reachedFields` gives and every widget on a page, each once, adding the length of the full name qpdf builds for it up its own `/Parent` chain (prefix lengths memoised per node, at most 32 steps), and stops past `limits.fullNames`, 1 MiB. Past it the file is `unsupported` with `too-large-to-check`. The job's plan runs the same count. The tests were written first and failed (both outcomes `ready`). The edge is tested at 18 units and one under. 2,000 fields under a 2 MB name are turned away at read. The shared-string label test now shares one 4 MB indirect tooltip over 2,000 fields, which the bound rightly does not count.

Which shared strings drive qpdf's drawing call (Node, a parent over 1,999 widgets plus one ordinary field, one answer):

| Long string on the parent | Job before the bound |
| --- | --- |
| `/T`, 2 MB | qpdf exit 2 after 82 s, 2.17 GB |
| `/TU`, 2 MB | 1.69 s, 0.22 GB |
| `/V`, 2 MB | 1.79 s, 0.20 GB |
| `/DA`, 2 MB | 1.77 s, 0.22 GB |

Only the names grow this way, so only they get the new bound.

Measured with the bound (Node, `maxRSS`):

| File | Outcome | Time | Peak |
| --- | --- | --- | --- |
| f1040 / f8822 / fw4 / fw9 / SF 2809 | full names 10,779 / 906 / 1,929 / 1,208 / 1,648 units (239 / 27 / 54 / 27 / 144 nodes), at most about 1% of the bound | unchanged | unchanged |
| 515-unit parent name over 1,999 widgets (just under 1 MiB) | ready; job with one answer 0.69 s | read 0.25 s | 0.18 GB |
| 530-unit parent name over 1,999 widgets (just over) | turned away, too-large-to-check | read 0.26 s | 0.15 GB |
| 2 MB name over 1,999 widgets (2.4 MB) | turned away | read 0.68 s | 0.16 GB |
| 6 MB name (6.6 MB) | turned away | read 1.57 s | 0.22 GB |
| 60 MB name (63 MB) | turned away | read 13.5 s (13.9 s before the bound: qpdf reading and parsing a 63 MB file, which follows its size; the count itself adds next to nothing) | 0.90 GB |

The `too-large-to-check` advice is now one sentence for every cause: "This form is too large for this tool to check. Open it in a PDF reader to fill it in." (proposal O1e). The drawing bomb's 1.25 GB job peak is proposal O1d. Neither is changed further here.

### Stage 1 on the bound (task 2.6)

Security showed two ways past the first count; both are reproduced and closed, with tests written first that failed (both outcomes `ready`):

- **A `/Kids` tree deeper than 32 below `/Fields`:** `reachedFields` stopped there without saying so, while qpdf walks and names every level. A 0.6 MB file (one ordinary field and a 33-deep chain over a 512 KB `/T` with 2,000 kids that are not widgets) read `ready`, then the job ran 67 s at 2.1 GB and failed. Now `reachedFieldsOf` reports `cut` when a non-empty `/Kids` list lies past the limit, and the survey turns the file away. The reproduction is turned away at read in 0.23 s (five qpdf instances, no drawing call).
- **A `/Parent` chain longer than 32, or a loop:** the count added only what it climbed. 2,000 fields under a 20,000-node chain of 9-byte names (1.7 MB) counted about 640,000 units, read `ready`, and qpdf then ran for more than 8 minutes. Now a climb that meets a node it already climbed, or reaches 32 steps, gives Infinity, so the file is turned away. The reproduction is turned away at read in 0.91 s; a loop entered from two points is turned away too.

What changes for a field: decision 4's "a looping or too-deep chain" used to leave that one field as "cannot-check". It now turns the whole file away, as qpdf would name the whole chain. A widget not reached from `/Fields` is still left on its own (tested).

Deepest `/Parent` chain, counting the node itself: f1040 6, f8822 3, fw4 4, fw9 4, SF 2809 2. Among the fixtures, `fill-kinds.pdf`, `form.pdf`, `tagged.pdf` and both Flatten files reach 2 and `fill-xfa.pdf` 1, so none comes near 32 or is cut. Full names in the fixtures: at most 263 units (`fill-kinds.pdf`).

`limits.nameWork` is now `limits.fullNames` (Flatten PDF's `nameWork` counts resource names). The 2 MB test times the count alone (under 100 ms; it stops at the bound), while the spec gives the measured read times, which follow the file's size.

### Browser runs and the stop at task 6.2 (2 Dec 2026)

Built and checked on a build with `SITE_ORIGIN=http://localhost:4392`; checks run on that build:
- `npm run weigh` passes once two new built files are named in `scripts/page-weight.mjs`: `fields-*.js` (3,842 B gzip; Flatten PDF and Fill a form) and `marks-*.js` (209 B; PDF to text, Flatten PDF and Fill a form, since `fields.ts` now imports `marks.ts`).
- Page sizes: `/fill-pdf-form` 80.2 KB, `/flatten-pdf` and `/pdf-to-text` 80.0 KB, `/merge-pdf` 79.4 KB, the hub 4.5 KB.
- Most fetched after a pick: 2,100.2 KB (50 files). `fill-pdf-form-*.js` is 6,697 B; it reuses `content-*.js` (7,161 B); the workspace chunk is 31,092 B.
- `check:worker`, `check:csp`, `check:seo` and `check:base` pass.

End-to-end runs:
- `fill-pdf-form.spec.ts`: 32 passed at 360 and 1280 px.
- `uniform-requests.spec.ts` for `/fill-pdf-form`: passes.

**Task 6.2 (performance, CPU ×4, Chromium) fails**, five runs in five. Long tasks attributed by step, two runs:

| Step | Long tasks (ms) |
| --- | --- |
| Reading a 2,000-field form | 83, 113 |
| "Show the next 200 fields" | 121, 82 |
| Typing; answers at the limit, one past and twice past | none |
| A 1 MB answer set by its setter, then one input event (our code alone) | 67 |
| The same 1 MB entered by Playwright's `fill` (the browser's text insertion) | 1,070 and 394; 1,202 and 428 |
| The job | none |
| Reading the emoji form at the check's limits | 265 and 61; 202 and 69 |

The browser's own insertion is not counted, by the owner's "Our code only" (30 Nov 2026). Our code passes 100 ms in three places: reading the form at the check's limits (about 0.2 s, as `add-form-fields` predicted at CPU ×4), reading 2,000 fields, and drawing a batch of 200 rows. `add-form-fields`' risks say this test "stops that build if a task passes 100 ms", so the build stops here, for the owner and reviewers.

What could answer it (none built):
- check the outcome and prepare the form in slices across tasks;
- draw rows in smaller batches, or over several frames;
- lower `fieldBatch`;
- the owner accepts the measured times.

The paste step in the test should set the value by its setter, as above, so only our code is timed.

### Page work in slices, as built (task 6.3)

Built as "Page work in slices" says, plus three things the traces showed. Each is a shared change riding along with this tool, named in the pull request:

- **A form's fields reach the page in parts.** A Chromium trace at CPU ×4 showed the browser taking 93–108 ms to unpack the emoji form's outcome (about 16 MB of words) when the page first read the message. That is the browser's own work, but it lands in one task. The worker now posts a form's fields in `form-fields` messages of at most `fieldsPerMessage` (50), then `inspected` with an empty list and the number of parts. The client puts them back in order, refuses a count that does not match or more parts than `maxFields` can need (the engine's failure), and then runs the full check in slices. The worker's own one-pass check is unchanged.
- **The slices start after one pause** (`runInSlices`), so the message's own task ends before any step runs.
- **`isChanged` counts a trimmed answer longer than 8 units a character of the limit as changed without composing it.** The same reasoning as `answerProblem`'s, tested with a megabyte padded with spaces. Composing a pasted megabyte on every check cost 81–109 ms per change.
- **`number` in `format.ts` uses one `Intl.NumberFormat('en-GB')`.** `toLocaleString` built a new formatter on each call, about 51 ms per read of a 2,000-field form in a profile. The output is the same (tested against `toLocaleString` on every kind of number).
- **Rows are drawn 10 a frame**, not 25. Layout of 25 rows of 1,000-emoji answers took 80–134 ms per frame in the trace.

Results:
- **Performance tests (CPU ×4, Chromium):** both pass five runs in five, with the paste and the return to a short answer set by the field's setter with one input event. Playwright's `fill` of the megabyte measured 1,070–1,202 ms and then 394–428 ms of the browser's own text insertion, which the owner's "Our code only" (30 Nov 2026) leaves out.
- **End-to-end:** `fill-pdf-form.spec.ts` 32/32, and uniform-requests for `/fill-pdf-form` passes.
- **Unit tests:** components 96, state 53, form-fields 19, format 23, listing 10, client 38, messages 45, worker-core 74, fill-pdf-form 29, fields 14.

### Chromium measurements (task 3.4)

Read time, and the browser's peak memory over its baseline after the page loaded (every Chromium process, sampled every 100 ms), against a preview on port 4392. The job's peak is over the baseline after the read, so it excludes the workers kept from the read.

| File | Read | Job (one change) |
| --- | --- | --- |
| `form.pdf` | 0.9 s, +0.08 GB | 0.3 s |
| `fill-kinds.pdf` | 0.9 s, +0.09 GB | 0.4 s |
| 2,000 fields | 1.7 s, +0.15 GB | 1.4 s |
| f1040 | 0.9 s, +0.10 GB | 0.9 s |
| SF 2809 | 1.1 s, +0.11 GB | 1.4 s, +0.05 GB |
| 110 MB form (`form.pdf`'s page added to the 110 MB file by qpdf, scratch only) | 1.8 s, +1.03 GB | 2.9 s, +0.05 GB; longest page task 83 ms |
| the form at the outcome check's limits, all emoji (52.9 MB) | 5.8 s, +0.66 GB | 11.5 s, +0.11 GB |
| 60 MB shared name | turned away, 6.7 s, +1.30 GB | — |
| a drawing unpacking to 1 GiB (1 MB file) | stopped by the 3.5 GB watchdog | — |

In Node the 110 MB form reads in 0.93 s at 1.04 GB and its job takes 1.92 s at 1.14 GB, under the 1.19 GB ceiling, so task 3.4's stop rule is not met.

The drawing bomb was picked on three pages, measuring the browser's peak over 40 s: Merge PDF +2.08 GB, Flatten PDF +2.08 GB, Fill a form +3.09 GB. The 2.08 GB comes from PDF.js drawing the widget's 1 GiB drawing for the thumbnail, a shared exposure on every PDF tool page. Fill a form adds about 1 GB more from qpdf unpacking the same drawing in `readDrawings`. That is proposal O1d (default: accept for now); the PDF.js thumbnail exposure is under "Left for later".

### Checks on the final build (task 9.2)

On a build with `SITE_ORIGIN=http://localhost:4392`:
- `weigh`, `check:worker`, `check:csp`, `check:seo` and `check:base` pass. `/fill-pdf-form` 80.2 KB; most fetched after a pick 2,100.2 KB.
- Lint, the type check and `openspec validate --strict` pass.
- `npm audit`: the same 11 development-only findings recorded in `add-form-fields` (2 critical, 9 high; `--omit=dev` finds 0).

Unit files, each alone with two workers, after the stage 1 and slicing changes:

| File | Tests |
| --- | --- |
| registry | 139 |
| engines-match-registry | 7 |
| privacy-page | 36 |
| content | 298 |
| crop-pdf | 62 |
| extract-images-fixtures | 17 |
| grayscale-pdf | 120 |
| pdf-to-images | 77 |
| pdf-to-text | 77 |
| resize-pdf | 106 |
| add-page-numbers | 15 |
| sign-pdf | 47 |
| watermark-pdf | 24 |
| flatten-pdf | 27 |
| flatten-stage2 | 23 |
| engine-loads a, b, c, d | 7 each |
| components | 96 |
| state | 53 |
| form-fields | 19 |
| format | 23 |
| listing | 10 |
| client | 38 |
| messages | 45 |
| worker-core | 74 |
| fill-pdf-form | 29 |
| fields | 14 |

End-to-end, on port 4392:
- **This tool:** 32/32.
- **A sample of the specs whose forbidden lists or shared components changed:** merge-pdf, flatten-pdf, sign-pdf, protect-pdf and fill-pdf-form, 230 passed. The 4 that failed are Sign PDF's two no-upload tests at both widths, which name port 4321 (`page.goto` and a worker-address pattern), an artefact of the required port.
- **Left for CI:** the rest of the end-to-end suite, including the other forbidden-list specs and the full uniform-requests and Firefox runs.
