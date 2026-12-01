# Design

## Context

See `proposal.md` for why. Fill a form is the first Phase 2 row of "Edit and sign". `SPEC.md` gives its catalogue row and puts "form filling" beside pdf-lib in the tech stack; its scope is the owner's (CLAUDE.md: Owner decisions, 1 Dec 2026): a plain list of ordinary inputs, text, ticks and choices filled, signature and script fields listed and left, the form kept, Western European letters only.

What is already in the repo and is reused:

- Flatten PDF's form reading (`add-flatten-pdf`, entry 35): `widgetSettingsReader` and `reachedFields` in `src/engines/fields.ts` (each widget's settings up its own `/Parent` chain, memoised, depth 32; which nodes `/Fields` reaches), written for Fill a form to import. Its doubt rules for fields qpdf redraws (`daFont`, the `/DA` grammar, the font and encoding check, `drawable`, `textOf`, the flag bits) and its one-call drawing measurement (`measureDrawings`) live in `src/engines/tools/flatten-pdf.ts`, which no other engine may import.
- `plainCopy` (`plain.ts`); `readPages(…, { objects: true })` with the trailer, `pageUpdateWriter` and `writePageUpdate` with `intermediate: true` and qpdf flags (`pages.ts`); `opening`, `entryText`, `callWithArgumentFile` (`qpdf-json.ts`); `cappedWrite`, `oneFileLimit`, `OutputLimit` (`qpdf.ts`); `readPdf` (`inspect.ts`).
- `characterRules['standard-font']`, `cleanText`, `textProblem`, `TextRefused` (`option-values.ts`), as Watermark and Sign PDF use them.
- The widget: one-file listing, the password field, the damaged notice with the Repair link, `unsupportedHeading` and `unsupportedAdvice`, the shared notices, Cancel and "Go back to your file".

What is not in the repo: any way for a file's own data (its fields) to reach the page as inputs, be answered and be sent back. Options today are fixed in the registry (`ToolOption`); an inspect outcome carries only counts (`InspectOutcome` in `types.ts`, guarded by `isOutcome` in `messages.ts`). That is the shared piece of decision 2.

## Goals / Non-Goals

**Goals:**

- Fill text boxes, check boxes, radio buttons and drop-downs so every reader shows the answer, keep the form working, and leave every field not changed, and everything else in the file, exactly as it was.
- Never give a file whose drawing differs from its value in a way the visitor did not see: no `?` for letters, no drop-down drawn with its stored word, no comb or centred field drawn as plain left text, no password drawn in clear.
- Bounded time and memory on hostile files; every walk linear; every bound counted before qpdf draws.
- The page shows only labels, page numbers, current values and choice words, all as text; nothing of the file or the answers leaves the browser.

**Non-Goals:**

- Drawing fields qpdf cannot draw (owner question A); filling on the page picture (owner, 1 Dec 2026); other scripts (issue #20); running scripts; signing; importing or exporting form data; tagging (the form's own tags are left as they are).

## Measurements

Made on 1 Dec 2026 in a separate worktree with its own `npm ci`, Node 22, our qpdf build (`@neslinesli93/qpdf-wasm` 0.3.1, qpdf 12.2.0) through `createQpdf`, a fresh qpdf for each call, rendering with poppler's `pdftoppm` and reading text with `pdftotext`. Crafted forms were made with `@cantoo/pdf-lib` by scripts kept out of the repo; tasks 3.1 and 3.2 rebuild them as fixtures and unit tests.

| Case | What qpdf did | This plan |
| --- | --- | --- |
| `--update-from-json` on `form.pdf` as it is (pdf-lib's object streams) | exit 0, update not applied, with no message | updates only ever go to `plainCopy`'s output, as every update in the repo does; a test pins it |
| `form.pdf` plain copy: `/V` of `name` set to "Hello Zoë €", `/NeedAppearances` true, `agree`'s `/V` `/Yes`, `--generate-appearances` | exit 0; the field's `/Tx BMC … EMC` part redrawn as `(Hello Zoë \200)` in Helvetica 18 (WinAnsi, exact), its border and background kept; `/NeedAppearances` removed; the check box's `/AS` set to `/Yes` from `/V`; the form kept; `--check` passes; poppler draws and finds the text | the drawing step (decision 5) |
| the same, `--generate-appearances` left out | values set, `/NeedAppearances` true, old drawing left (`Sample text`); poppler redraws, other readers may not | rejected: the drawing must be in the file |
| `/DA` font not in `/AcroForm /DR` but in the drawing's own `/Resources` (`form.pdf`) | drawn exactly with that font | the font is looked up in the drawing's resources, then `/DR` (decision 4) |
| drop-down with `/Opt [[IN India] [FR France] [PE Peru]]`, `/V` `FR` | draws "FR", where readers show "France" | a drop-down whose stored and shown words differ is left (decision 4) |
| list box, one choice (`/V` Cherry) | draws its rows with a grey highlight on Cherry inside `/Tx BMC`, while pdf-lib's own blue highlight on the first row (outside `/Tx BMC`) stays, and "Apple" is lost | list boxes left (owner question A) |
| list box, several choices (`/V` an array) | draws one row only | left (owner question A) |
| comb field (`/MaxLen 5`, "AB") | drawn as plain text at 32 pt, not in cells | left (owner question A) |
| centred field (`/Q 1`) | drawn left-aligned | left (owner question A) |
| **all of the above together, with every widget but `name`'s moved from `/Annots` to a private page key for the call, then put back** | only `name` redrawn; the comb, centred, list and drop-down drawings byte for byte as before; the private key's array comes back through qpdf's renumbering in order; `--check` passes | the set-aside step (decision 5) |
| 20 pages × 100 one-line text fields (2.3 MB), generate call | 1 changed: 0.26 s, 208 MB RSS; all 2,000 changed: 0.65 s, 218 MB (Node, whole process, qpdf load included) | well inside the 100 ms rule's job budget; timed again at the bounds in task 3.4 |

Flatten PDF's measurements of qpdf's field drawing also hold here, as it is the same code (`add-flatten-pdf` design, "Measurements" and "As built: stage 2"): letters outside a font's encoding become `?` with exit 0; several lines are joined; a password is drawn in clear; a widget reached through another field's `/Kids` but whose `/Parent` is a third field is drawn with the third's settings; a 100 KB `/DA` shared by 1,000 widgets took 39 s; qpdf reads each redrawn field's old drawing decoded (a 31 KB drawing unpacking to 32.5 MB took 8.8 s); from about 200 widget entries sharing one drawing qpdf's WebAssembly fails; drawing is about 0.11 ms a field, linear.

## Decisions

### 1. The approach: qpdf's own field drawing, with untouched fields set aside

**Chosen (A):** a JSON update on the plain copy sets each changed field's `/V` (and each changed button's `/AS`), sets `/NeedAppearances` true, removes `/XFA` when present, and moves every widget that qpdf must not redraw off its page's `/Annots` into a private key for the one call; `qpdf --generate-appearances` then redraws exactly the changed text and drop-down fields; a second update puts every page's `/Annots` back as it was and restores `/NeedAppearances` if the file had it; a final write and `--check`.

**Alternatives:**

- **(B) pdf-lib's form API on the visitor's file**, the library `SPEC.md` names for form filling. Rejected: pdf-lib would parse and rewrite the whole hostile file, outside the guards Repair PDF installs for its reader (entry 34); its form model reads fields from the `/Fields` tree, while readers and qpdf read each widget up its own `/Parent` (Flatten's P1 case), so it could draw one value and store another; it writes every object afresh (pdf-lib's per-page cost at large page counts, entry 37); and it brings no check comparable to `qpdf --check`. Owner question 1.
- **(C) Set values and `/NeedAppearances` only, with no drawing.** Rejected by measurement: the old drawing stays; Adobe Reader redraws but asks to save on closing; others may show the old answer.
- **(D) Our own drawings for the fields qpdf draws wrongly**: lay out text with pdf-lib's `layoutMultilineText`, `layoutCombedText` and `layoutSinglelineText` (exported from `@cantoo/pdf-lib`), measuring with Helvetica in a scratch pdf-lib document that never sees the visitor's file, and write a new `/Tx BMC … EMC` drawing (border and background from `/MK`, `/BS`) through the same update, as `stamp.ts` draws layers with pdf-lib and places them with qpdf. It would fill several-line, comb, centred and right-aligned text and list boxes. Not chosen for this change: about a third more engine work, the job set would add `pdflib`, and readers' own layouts differ in padding, line height and auto size, which needs its own hand checks. It is the way to answer owner question A, in this change if the owner asks, else in the next.
- **qpdf alone, every field redrawn** (Flatten's way): rejected by the measurement table; a single centred or comb field anywhere would turn the whole form away, or be drawn wrongly.

### 2. The shared pieces, and why they do not ride along

The list of a file's fields is data found when the file is read, unlike the registry's fixed options; the widget has nowhere to hold it, nothing to draw it and no message that can carry it. `SPEC.md` "Build phases" rule 3 and `openspec/config.yaml` ("a tool plus a new shared component … must be split") put that in its own change first, as `add-tool-options`, `add-text-option`, `add-option-conditions`, `add-drawing-option`, `add-picture-option` and `add-password-option` were. A later tool needs the same piece: Edit metadata (Phase 2) reads a file's title and author and lets the visitor change them. So:

**(a) Before the build, no change in behaviour** (task 0.1, its own pull request with stage 2 review, no OpenSpec change, as entries 27, 29, 33 and 36): move from `flatten-pdf.ts` into `fields.ts` the pure rules (`daFont`, the `/DA` grammar, the flag bits, the font and encoding check, `drawable`, `textOf`), and add to `widgetSettingsReader` an `actions` result (which of `/K`, `/F`, `/V`, `/C` any node of the chain or the widget has) beside `formatted`; move `measureDrawings` into `qpdf-json.ts` beside `rawBatches`. Flatten PDF byte-identical on every fixture. With two importers `fields.ts` will likely become its own built file, `fields-*.js`, which Flatten PDF's job then fetches too; named in that pull request and here (task 4.2).

**(b) `add-form-fields`, a shared change merged first.** To be proposed after this plan passes stage 1, so its contract matches what Fill a form needs. What this change relies on it to give (if that change settles any of it differently, this change is updated before the build):

- **The outcome:** an engine that declares a new outcome, `'form-fields'` (`DeclaredOutcome`), may return `{ kind: 'ready', pages, fields }`, where `fields` is a list of at most 2,000 descriptions, each one of:
  - `{ kind: 'text', label, page, alsoOn?, value, maxLength, required? }`, `maxLength` a whole number from 1 to 1,000;
  - `{ kind: 'check', label, page, alsoOn?, checked, required? }`;
  - `{ kind: 'radio', label, page, alsoOn?, choices: string[], chosen: number | null, required? }`;
  - `{ kind: 'choice', label, page, alsoOn?, choices: string[], chosen: number | null, required? }`;
  - `{ kind: 'left', label, page, alsoOn?, why: 'signature' | 'script' | 'read-only' | 'cannot-draw' }`.
  Labels and choice words are cleaned by the engine (decision 3), at most 200 characters each; at most 500 choices in a field and 20,000 in all; `page` and `alsoOn` whole numbers from 1 (`alsoOn` at most 20 pages, then "and more"). No export word, state name, object number or field name beyond the label crosses to the page.
- **The guard:** `isOutcome` in `messages.ts` accepts that shape exactly, with every count and length checked, for any tool; anything else is refused as the engine's failure.
- **The state:** the fields of the one listed file and the visitor's answers by field number, beside `choices`, never written to storage or the address; an answer counts as changed when it differs from the field's starting value; kept through Cancel, a failure and "Go back to your file"; cleared by "Start again", removing the file and replacing it.
- **The component:** a field list in `src/components/` (own folder), drawn after the file's row and before the main button: an `h3` per page ("Page 2"); a text field per text, with the field's limit as its hint ("Up to 9 characters.") and the shared refused-characters sentence and the tool's advice beside it; a check box with its label beside it; a radio group as a `fieldset` whose `legend` is the field's label; a native `select` per drop-down (no choice shown chosen when `chosen` is null); a left field as a line of text with its reason; "(required)" after a required label; "Also on page 3"; one note at the top for the character rule; every control and its label at least 44px tall; no `name`, no `form`, `autocomplete="off"`, `spellcheck="false"`; Enter in a text field does nothing; 200 fields at first and "Show the next 200 fields" (or fewer) after, as `PageGrid` shows pages in batches; focus to the first field once read.
- **Holding the main button:** while no answer differs from the file, the tool's sentence ("Change at least one field first."); while an answer has a problem, "Check the answers marked above." with each sentence beside its field; while every field is left, the tool's sentence ("None of these fields can be filled here.").
- **Sending:** the job's options carry `{ answers, fieldCount }`, `answers` only the changed fields as `[number, value]` pairs (a text as typed, `true`/`false`, a choice number), `fieldCount` the list's length.
- **Words:** `formFields` in `ToolWidgetWords` for the tool's sentences: `listHeading`, `charactersNote`, `charactersAdvice`, `unchanged`, `nothingFillable`, `showMore`, the four reasons, `noFields: { heading, advice }`.
- **Failures:** a new kind, `answer-refused` (`AnswerRefused` thrown by an engine before writing), with the shared sentence "An answer could not be used. Go back to your file and check the fields." and "Go back to your file".
- **A file with no fields:** a ready outcome with `fields: []` shows the tool's `noFields` notice with "Choose another file" and holds the main button.
- **Weight:** the field list's code is loaded with the workspace chunk only on pages whose words declare `formFields` (a dynamic import chosen by tool, never by a file), so no other page fetches more.

This change then adds only the tool: its engine, entry, words, text, fixtures and tests.

### 3. What is listed, in what order, and how it is named

From `readPages(plain, { objects: true })`: the catalog only through the trailer's `/Root`; `/AcroForm`; then every page in order and its `/Annots` entry by entry (each distinct array once, as Flatten classifies them), keeping `/Widget` entries.

- **A field** is the nearest node from the widget up its own `/Parent` chain that holds a text-string `/T`; a widget with no such node is its own field. Fields are keyed by that node's reference; a widget whose chain loops, passes depth 32 or is not reached from `/Fields` (`reachedFields`) makes its field `left` ("cannot-draw"), as qpdf would read it differently from a reader.
- **Order:** a field is listed at the first page and the first `/Annots` position where one of its widgets appears; `alsoOn` lists the other pages, in order.
- **Not listed:** push buttons (`/Ff` bit 17); a field all of whose widgets are hidden (`/F` bit 2) or no-view (bit 6); fields with no widget on any page.
- **Kind:** `/FT` and `/Ff` from `widgetSettingsReader`: `/Tx` text, `/Btn` check box or radio (bit 16), `/Ch` drop-down (bit 18, combo) or list box, `/Sig` signature; anything else `left` ("cannot-draw").
- **Label:** the field node's own `/TU` (not inherited), else its full name (each ancestor's `/T` joined with "." from the top), else "Field N" with its number in the list. Cleaned as PDF to text cleans text: NFC; control characters, U+202A–202E, U+2066–2069, U+2028 and U+2029 become "�"; whitespace runs become one space and both ends are trimmed; cut at 200 characters with "…"; a `b:` string from qpdf counts as no label. Labels are shown as text by React; they never reach an attribute other than a control's accessible text, a URL, a message or a log.
- **Radio choices:** for each widget of the group in list order, its state name (the key of its `/AP /N` other than `/Off`); the word shown is the group's `/Opt` entry at that widget's index when `/Opt` is an array of text strings of the same length as `/Kids`, else the state name with `#xx` escapes decoded and the slash dropped, cleaned like a label. Widgets that share one state name (radios in unison) are one choice. `chosen` is the choice whose state equals the group's `/V`, else null.
- **Drop-down choices:** each `/Opt` entry's shown word (a text string, or the second of a pair); `chosen` is the entry whose stored word equals `/V`, else null.

### 4. Which fields can be filled, and which are left

A field is `left` with the first reason that applies, judged once per field at read time and again, identically, in the job:

| Reason shown | When |
| --- | --- |
| signature | `/FT /Sig` (owner, 1 Dec 2026) |
| script | the widget or any node of its chain has `/AA` with `/K`, `/F`, `/V` or `/C`, or the field is in `/AcroForm /CO` (owner, 1 Dec 2026) |
| read-only | `/Ff` bit 1 |
| cannot-draw | for any kind: `/Ff` not a whole number from 0 to 2³² − 1; a looping, too-deep or unreached chain; more than 1,000 widget entries for the field |
| cannot-draw | text: several lines (bit 13), comb (bit 25), `/Q` 1 or 2, `/RV`, password (bit 14), file select (bit 21); a current `/V` that is not a text string or is `b:` |
| cannot-draw | drop-down: list box (bit 18 clear), several choices (bit 22); any `/Opt` entry a `b:` string, or a pair whose stored and shown words differ; more than 500 entries; an `/Opt` string over 200 characters |
| cannot-draw | text and drop-down: Flatten's `/DA` rule (at most 256 bytes; numbers, one `/Name size Tf`, at most one colour); its font found in the widget's own `/AP /N` `/Resources /Font`, else `/AcroForm /DR /Font` (the measured order), not `/Type1` or `/TrueType`, a `/Symbol` or `/ZapfDingbats` base font, or with an `/Encoding` other than `/WinAnsiEncoding` (Flatten's rule allows printable ASCII for the others; this tool needs the owner's whole Western European set, so it takes WinAnsi only); for a drop-down, any `/Opt` word outside `characterRules['standard-font']`; a widget's `/AP /N` that is not a stream, or uses a filter other than none or Flate, or a measured drawing (decision 7) larger than the 32 MiB text work alone; more than 50 entries sharing one drawing |
| cannot-draw | check box or radio: a widget with no `/AP /N` dictionary of states, or no state other than `/Off`; a check box widget with more than one on state |

A text field whose current value holds letters outside the rule is still fillable: it is listed with its value; left unchanged, it is set aside and kept as drawn; changed, the new answer must pass the rule. A field reached through `/Fields` but whose widget lists a different `/Parent` (P1) is judged by the chain qpdf follows, the widget's own.

### 5. The job, step by step, and the qpdf instances

1. `plainCopy(tools, file, password)` (two instances).
2. `readPages(tools, plain, { objects: true })` (one) and the form plan of decisions 3 and 4; the measurement of decision 7 (one, always started). `fieldCount` must equal the plan's list length, else the job fails as `engine` with a fixed sentence ("The form was read differently from before."). Every answer is checked (decision 6); any problem throws `AnswerRefused` before writing.
3. One fresh qpdf, through `writePageUpdate` with `intermediate: true`, qpdf flags `--generate-appearances`, `--object-streams=disable`, at the size budget of decision 8. The update:
   - `/AcroForm /NeedAppearances true`; `/XFA` deleted when present (owner question 4);
   - each changed text field's node: `/V` as a `u:` string (qpdf stores it as PDFDocEncoding or UTF-16); each changed drop-down's node: `/V` its stored word for the choice;
   - each changed check box's node: `/V` the widget's on state or `/Off`, and each of its widgets' `/AS` the same where the widget has that state, else `/Off`; each changed radio group's node: `/V` the chosen state, and each kid widget's `/AS` that state where it has it, else `/Off`;
   - on every page whose `/Annots` holds anything else (one pair per distinct `/Annots` array, as Flatten writes it): `/Annots` the entries that are widgets of changed text or drop-down fields, in their order; the private key `/PDFkaroAll` the whole original array; a page already holding that key has it replaced. Buttons are never left on `/Annots`, so qpdf never sets a state; their `/AS` is ours.
   - When nothing redrawable changed (only ticks), the call still runs with every `/Annots` emptied for it, so a job runs the same steps whatever was changed (decision 9).
4. `readPages` on the result (one).
5. One fresh qpdf, through `writePageUpdate`, `--object-streams=generate`, with `--check`: every page's `/Annots` set to its `/PDFkaroAll` array and the key deleted; `/NeedAppearances true` put back if the file had it (qpdf removed it).

Seven instances in every job. At read time `inspect` runs `readPdf` (one; a damaged file or one waiting for its password stops here), `plainCopy` (two), `readPages` (one) and the measurement (one): five for every file that can be read, four when the dictionaries pass `readPages`' caps (turned away as too large to check). Progress: "Reading the file" through steps 1, 2 and 4; step 3 writes 0 to 45%, step 5 50 to 90%, the check to 100%. Imports: `plain`, `pages`, `fields`, `qpdf`, `qpdf-json`, `inspect`, `src/widget/option-values`. Every thrown message is a fixed sentence; qpdf's printed text never enters an `Error`.

### 6. Answers

- **Text:** `cleanText`, then `textProblem` with `{ maxLength: min(/MaxLen, 1,000), characters: 'standard-font' }` (`/MaxLen` a whole number from 1, else 1,000); a line break counts as a refused character. Empty is allowed: it clears the field (`/V` an empty string).
- **Check box:** a boolean. **Radio, drop-down:** a whole number naming a listed choice.
- A pair naming a field out of range, a `left` field, a kind it is not, or a duplicate field number: `AnswerRefused`. Every check happens before step 3.

### 7. Measuring the drawings qpdf will read

qpdf reads each redrawn field's old drawing decoded. At read time, every fillable text and drop-down widget's `/AP /N` stream is measured in one qpdf call with `measureDrawings` (moved, decision 2), capped as Flatten caps it (the 32 MiB text work as base64, plus 1,024 bytes a drawing and 4 KiB); the call is made for every readable file, measuring nothing when there is nothing to measure, so the instance count does not follow the file. If the cap is passed, every fillable text and drop-down field is `left` ("cannot-draw"); one drawing alone over 32 MiB makes its field `left`. In the job the same call runs again on the same plain copy and the sum over the changed fields' widgets of their measured size, `/DA` length and value length must stay within 32 MiB, else `OutputLimit` before step 3.

### 8. Bounds and size budget

- **Whole file:** at most 100,000 `/Annots` entries read in all (counted on every page that lists them, repeats and non-dictionaries included); at most 2,000 fields listed; dictionaries within `readPages`' 64 MB caps. Past any: `unsupported`, with the tool's heading and advice.
- **One field:** 1,000 widget entries; 500 choices and 200 characters a choice; `/DA` 256 bytes; 50 entries over one shared drawing; its drawing within the text work. Past any: `left`.
- **All choices listed:** 20,000; past it, the fields whose choices pass it are `left`.
- **Job:** the redrawn text work of decision 7; widget entries left on `/Annots` for the call at most 1,000 a page and 100,000 in all (implied by the whole-file bound, checked again).
- **Trees:** `/Parent` chains and `/Fields` as `fields.ts` walks them; one pass over pages and arrays.
- **Size budget** of each write: `oneFileLimit(plain) + 2 KiB × redrawn widget entries + 64 B × pages with a set-aside pair`, each update written through `pageUpdateWriter` and counted piece by piece, so an update past it stops with `OutputLimit` before qpdf runs.

### 9. Passwords, restrictions, signatures, tags, XFA

- **Passwords and restrictions:** the plain copy drops both, as for the page tools (owner, 13 Nov 2026); a restriction on filling in forms is not followed (owner question 3), as PDF to text does not follow no-copying, and the page asks visitors to fill only forms they may change.
- **Signed files:** signature fields are `left`; the file is written afresh, so a digital signature stops being valid; `/Perms` and `/DSS` are left as they are. The page says so.
- **Tags:** untouched. A filled value is drawn inside the field's existing `/Tx` marked content, as the field's old value was.
- **XFA:** with widgets on pages, `/XFA` is removed (owner question 4) and a fixed result note says so; with none, `unsupported`.
- **`/NeedAppearances`:** restored as the file had it; readers that honour it redraw every field from its value, which now holds the answer.

### 10. Uniform requests

`loads = { read: ['qpdf'], job: ['qpdf'] }`, PDF.js through the draw set for the thumbnail. At read time the instance count tells only damaged or waiting for a password (one to three) and too large to check (four) from every other file (five); it does not follow the fields, their kinds or how many can be filled, as the measurement call always runs. Every job starts seven instances. Starting a job tells GitHub that the file was ready with a field to fill and that the visitor changed one (the main button waits otherwise). Named in the pull request, the Privacy draft (decision 13) and owner question 11.

### 11. The registry entry (words drafts for the owner's review)

After `sign-pdf`, group `edit`, `runsIn: 'browser'`, phase 2, `accepts: ['application/pdf']`, related `sign-pdf`, `flatten-pdf`, `merge-pdf`, `compress-pdf`, `protect-pdf`. Page: slug `fill-pdf-form`, name "Fill a form", summary "Type into a PDF form's fields, tick its boxes and pick its choices.", title "Fill in a PDF form in your browser - PDFkaro" (44 characters), description "Fill in a PDF form: type answers, tick boxes and pick choices, and keep the form working. The file stays on your device and is not uploaded." (under 155), heading "Fill in a PDF form", sentence "Type into the fields of a PDF form, tick its boxes and pick its choices. Your file stays on your device."

Widget: the shared one-file picker words; `actionLabel` "Fill in and download"; `writingLabel` "Writing the filled-in form"; `doneHeading` "Your filled-in form is ready"; `failedHeading` "The form was not filled in."; `tooFewFiles` "Choose a PDF form to fill in."; `outputSuffix` `filled`; one file; `resultPages: 'input'`; `memoryAdvice` "Try on a computer."; `items: 'files'`, no item controls, one output;

- `unsupportedHeading` "cannot be filled in by this tool."; `unsupportedAdvice` "It may be a form made with Adobe's XFA alone, which this tool cannot read, have more than 2,000 fields, or be too large to check. Open it in Adobe Acrobat Reader to fill it in.";
- `formFields`: `listHeading` "Fields in this form"; `charactersNote` "Typed answers can use letters from English and other Western European languages, numbers and common marks."; `charactersAdvice` "Other letters cannot be typed here yet."; `unchanged` "Change at least one field first."; `nothingFillable` "None of these fields can be filled here."; reasons "A signature field. Left as it is.", "This field runs a script. Left as it is.", "This field is set not to be changed. Left as it is.", "This field cannot be filled here yet. Left as it is."; `noFields` heading "has no form fields to fill." and advice "This tool fills in the fields a form already has. It cannot add new ones."; `showMore` "Show the next {n} fields".
- `resultNotes`: "The form still works: you can change these answers later in your PDF reader. Fields that run scripts, signature fields and fields this tool cannot fill yet are left as they were." and "If the form was also made with Adobe's XFA, that part was removed so every reader shows your answers. A digital signature in the file is no longer valid. The new file has no password and no restrictions, even if the file you chose had them."

Hub (`edit`): description "Add page numbers, a watermark or a signature to a PDF, or fill in a form, in your browser. The file stays on your device and is not uploaded." (141 characters); sentence "Tools that add page numbers, a watermark or a signature to a PDF, or fill in its form." (`claimsDevice` stays true.)

### 12. Page text (`src/content/tools/fill-pdf-form.md`)

250 to 500 words, marked as a draft: three how-to steps; "Which fields can I fill in?" (text boxes on one line, check boxes, radio buttons, drop-downs); "Why can some fields not be filled?" (signature and script fields, fields set not to be changed, fields of several lines, letter boxes, centred text, list boxes, password fields: left as they are, and what to try: Adobe Acrobat Reader); "Can I change the answers later?" (yes, the form still works); "Can I type in Hindi or other scripts?" (not yet, issue #20, in plain words: "later"); "Can I fill in the form on the page itself?" (not yet; the list shows each field by its name and page); "What happens to a signed form?"; "What about forms made with XFA?"; the password and restrictions sentence, and to fill only forms the visitor may change. "fields", "answers", "tick" throughout.

### 13. The Privacy page draft

A Fill a form paragraph, marked as a draft: the form's field names, tooltips, current values and choice words are read in the page's worker and shown on the page, and are not sent anywhere; typed answers stay in the page and in the worker that writes the file, sent by message only; they are kept through Cancel and a failure and forgotten on "Start again", when the file is removed or replaced and when the page is left; the browser's form memory is turned off for these fields; the answers become the new file's field values and drawing, and anyone with the file can read them; a form's XFA part is removed. And beside the uniform-requests paragraphs: on Fill a form the number of requests for qpdf can tell GitHub whether a picked file was damaged, waiting for a password or too large to check, not how many fields it has; starting a job tells it the file had a field to fill and that one was changed. Guarded in `privacy-page.test.ts`.

### 14. Fixtures (`make.mjs`, section 21)

- `fill-kinds.pdf`: two pages (the second turned 90°), with `SECRET-` markers in names, tooltips and values: one-line text fields (one with a tooltip, one under a parent `address`, one with `/MaxLen 9`, one required, one with no name and no tooltip, one holding a Hindi value in an embedded font, one on both pages); a check box; a radio group with `/Opt` words and one without; a drop-down; a drop-down with differing stored and shown words; a list box; several-line, comb, centred, right-aligned, password and rich-text fields; a read-only field; a field with a keystroke script; a signed signature field; a push button; a hidden field; a link, a note, a bookmark and an attachment.
- `fill-xfa.pdf`: ordinary fields with an `/XFA` stream holding `SECRET-XFA`.

The XFA-only form, 2,001 fields, 100,001 entries, P1 and P2, deep and looping chains, a shared drawing at 50 and 51, a drawing bomb and the `/DA` cases are made in memory by `tests/unit/fill-helpers.ts`.

## Effect on page weight and on when WebAssembly is fetched

The page is a tool page like the others, about 80 KB by gzip before a file is picked (weighed in task 9.2). No WebAssembly or engine is fetched before a pick; after it, the same read set as every qpdf tool, and the field list's code with the workspace chunk (decision 2b). The job fetches `fill-pdf-form-*.js` with shared chunks already built (`pages-*.js`, `option-values-*.js`, `fields-*.js`).

## Threats considered

| Threat | Handling |
| --- | --- |
| Settings reached through a widget's own `/Parent`, orphan widgets | each widget judged up its own chain; unreached, looping or too deep makes the field `left` (decision 4); tests P1, P2 |
| Letters replaced silently by qpdf | answers held to the shared set; WinAnsi fonts only; drop-down words checked; tests search the output text |
| A drawing that differs from the value (combs, alignment, lists, stored words) | `left` (decision 4); untouched fields set aside so qpdf never redraws them (decision 5) |
| Password fields drawn in clear | `left` |
| Hostile `/DA` | strict grammar, 256 bytes |
| Decode bombs in old drawings | measured in one capped call; the job's sum within 32 MiB (decision 7) |
| Many widget entries, shared drawings, huge choice lists | bounds counted before qpdf (decision 8) |
| Hostile labels and choice words (length, controls, direction changes, markup) | cleaned, cut at 200, shown as text only (decision 3) |
| Answers forged around the page | every answer checked again in the engine, by field number against the job's own plan; `fieldCount` must match (decisions 5, 6) |
| Our private key planted | replaced in the first update, deleted in the second |
| Updates silently not applied | updates only on the plain copy; a test pins that a value set is a value read back |
| Oversized output or updates | `pageUpdateWriter` and `cappedWrite` (decision 8) |
| Oversized file | no limit; the shared 100 MB and 20,000-page notices |
| Hostile file name, field text or answers in messages | fixed sentences only; never in a path, an `Error` or a log; unit test |
| Document and field scripts | never run; script fields left as they are |

## Tests

- `tests/unit/fields.test.ts` (added to): field identity (nearest `/T`), full names, `actions`, the WinAnsi-only font rule with the drawing's resources first.
- `tests/unit/fill-pdf-form.test.ts`: the plan on every row of decision 4 and every bound of decision 8 at its edge and one past it (100,000 and 100,001 entries; 2,000 and 2,001 fields; 500 and 501 choices; 1,000 and 1,001 entries for one field; 50 and 51 sharing a drawing; 20,000 choices in all); labels (tooltip, full name, "Field N", 5,000 characters with controls and direction marks); radio words with and without `/Opt`, radios in unison; the engine on `form.pdf` (text and tick, value read back by qpdf JSON and text extraction, form kept, `--check`), `fill-kinds.pdf` (each fillable kind filled; every untouched field's dictionary and drawing byte for byte; `/Annots` order kept on both pages; the Hindi value kept as drawn when unchanged; the field on two pages drawn on both; no `?` in the output text), `fill-xfa.pdf` (`/XFA` gone, `SECRET-XFA` absent), `tagged.pdf` and `rich.pdf` (one field filled; tags, links, bookmarks, attachment, notes kept), a form with `/NeedAppearances` true (restored), a protected form (no password after); answers refused (out of range, a `left` field, wrong kind, a refused character, too long, a line break, a duplicate); `fieldCount` mismatch; a drawing bomb (fields `left` at read, the job's sum refused); a planted `/PDFkaroAll`; an update on the unplain file not applied (pinning why every update uses the plain copy); seven instances in every job and five at read for every readable file, counted; no thrown message holding a field name, label, value, answer, password or file name.
- The multilingual file: no fields; `chinese-unembedded.pdf`: no fields.
- `engine-loads` shard: `fill-pdf-form` asks for `qpdf` only, reading and in the job, over every fixture.
- `tests/e2e/fill-pdf-form.spec.ts` at 360 and 1280: every state of the spec; a filled download read back; the no-upload test; `uniform-requests.spec.ts`; `performance.spec.ts` with a 2,000-field form at CPU ×4 (first 200 fields drawn, "Show the next 200 fields", typing in a field, the job).

## Risks / Trade-offs

- [Common field kinds are left as they are (several lines, combs, centred text, list boxes)] → named on the page and in a result note; owner question A; alternative D ready to plan.
- [qpdf's drawing of a filled value differs from a reader's in padding or auto size] → measured exact for one-line WinAnsi text inside the field's own border; hand checks in issue #7 (Chrome, Firefox, Adobe Reader, Preview).
- [Readers that honour `/NeedAppearances` redraw every field] → restored only when the file had it, so the file behaves as before.
- [A long form on a slow phone] → 200 fields at a time; the performance test.
- [A label in a script the system font cannot show] → shown as the browser can; nothing is drawn from it.
- [Removing XFA changes how Adobe Reader shows a hybrid form] → owner question 4; a result note.
- [Seven qpdf instances in a job] → each about a rewrite; measured in task 3.4.

## Migration Plan

None: a new page. Rollback is removing the registry entry. The task 0.1 move and `add-form-fields` each roll back on their own.

## Open Questions

None that change the specs or the tasks once the owner answers question A. (If the owner chooses to draw the left text kinds and list boxes in this change, decision 1's alternative D moves into this change, the job set adds `pdflib`, and tasks 2.2 to 2.4 gain the drawing step; the plan is updated before the build.)

## Left for later

- Drawing several-line, comb, centred and right-aligned text and list boxes (alternative D), unless the owner asks for it now.
- Filling on top of the page picture (owner, 1 Dec 2026).
- Other scripts in answers (issue #20).
- Typing one's own words into an editable drop-down; a field with no listed choice chosen being cleared.
- Next steps after the result, and carrying the file into Flatten PDF or Sign PDF.
