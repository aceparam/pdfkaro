# Design

## Context

See `proposal.md` for why. Fill a form (`add-fill-pdf-form`, archived 2 Dec 2026; `CLAUDE.md` entry 43) fills one PDF form in one qpdf flow: update 1 sets values and button states, gives each changed text or drop-down widget its own copy of its drawing and moves every other widget off its page's `/Annots` into `/PDFkaroAll` for one `--generate-appearances` call; a re-read and update 2 put `/Annots` back; a capped write and `--check`. The plan (`survey`, `finish` in `src/engines/tools/fill-pdf-form.ts`) judges each field once, at read time and again in the job, and the form key ties the two.

What is reused unchanged: `fieldFont` and `fontRule` (the font qpdf uses and the characters it may take), `daFont` and `daLimit`, `readDrawings` and its 32 MiB cap, `drawingTextPart` and `content.ts`' strict editor, `pageUpdateWriter`, `writePageUpdate`, `OutputLimit`, the set-aside, the second update, every bound of `add-fill-pdf-form` decision 8, the page and its field list (`add-form-fields`).

## Goals / Non-Goals

**Goals:**

- Fill centred, right-aligned, comb and several-line text boxes, and centred or right-aligned drop-downs, so the drawn answer sits where a reader would put it, measured with the font the box uses.
- Leave every other field's value and drawing byte for byte, and every box qpdf draws today exactly as qpdf draws it.
- Leave a box as it is whenever its font cannot be measured for every character its rule allows, or its geometry or old drawing is in doubt.
- Bounded, linear work on hostile files, counted before anything is written.

**Non-Goals:**

- List boxes; typing line breaks; a warning for answers wider than their box; `/MK` borders for boxes with no drawing; kerning, character or word spacing; right-to-left text (owner questions 1 to 3 and 5; issue #20 for other scripts).
- Flatten PDF (a later change, after `fix-flatten-font-lookup`).
- Any change to `fields.ts`, so Flatten PDF's `fields-*.js` stays byte for byte.

## Measurements

Made on 2 Dec 2026 in a separate worktree of `claude/fervent-curie-3if62o` (348e711) with its own `npm ci`, Node 22, our qpdf build (`@neslinesli93/qpdf-wasm` 0.3.1, qpdf 12.2.0), poppler 24.02 (`pdftotext`, `pdftoppm`). Real forms in a scratch folder, never committed; scripts kept out of the repo (the tasks rebuild what the tests need).

### qpdf's own drawing of a one-line box

| Box | `/DA` size | What qpdf wrote |
| --- | --- | --- |
| 200 × 22 | 0 | `/Helv 11 Tf … 1 6.6 Td (…) Tj` |
| 100 × 11 | 0 | `/Helv 11 Tf … 1 1.1 Td`: 11 pt in an 11 pt box, a 49-character answer past the right edge, not shrunk |
| 200 × 60 | 0 | `/Helv 11 Tf … 1 25.6 Td` |
| 100 × 11 | 9 | `/Helv 9 Tf … 1 1.9 Td` |
| IRS 1040 box, 161 × 10.999 | 9 | `1 1.8995 Td` |

So qpdf's automatic size is a fixed 11 pt, its inset 1 pt, and its baseline `(h − 1.2·s) / 2 + 0.2·s`: a line of 1.2·s centred in the box with the baseline 0.2·s above its foot. It never measures text (its source says so for `/Q`).

### The five real forms

- Every one of the 167 hard text boxes: `/DA` size 8 or 9 (no automatic size); fonts `HelveticaLTStd-Bold` (Type 1, `/WinAnsiEncoding`, not embedded, in `/DR`), `Arial` and `TimesNewRoman` (TrueType, embedded whole, Mac Roman base dictionary), each with `/Widths` from `/FirstChar 0`; no `/MK /R`; no drawing except three IRS 1040 comb boxes (72 × 12, `/MaxLen 5` and 6) whose drawing is a border and the cell lines, with no `/Tx` part and no text.
- Lifting the "cannot fill yet" rule for the four kinds in the engine (scratch, reverted): 254 of 270 text boxes are fillable (90 today); the 3 left are those comb boxes (no `/Tx` part); 13 run scripts.
- A set-aside widget given a new `/V` and `/NeedAppearances true` keeps its drawing byte for byte through `--generate-appearances` (measured on `fill-kinds.pdf`'s centred field): qpdf never touches a drawing this design writes.

### The prototype against poppler

A scratch prototype of decision 4 drew all 170 hard boxes of the five forms (the 167 plus three that also run scripts) with sample answers ("Zoë 42", "12,345.67", digits to `/MaxLen`, an 82-character address). The same values with no drawing and `/NeedAppearances true` were drawn by poppler itself. `pdftotext -bbox` on both: all 238 words matched; horizontal offset median 0 to 1.0 pt, at most 1.0 pt (right-aligned: our 1 pt inset against poppler's 2); baseline median 0, at most 2.8 pt (second and later lines of several-line boxes, where poppler's line pitch differs). Several-line wrapping broke at the same word in most boxes, one word earlier in a few (our 2 pt side padding). Rendered at 110 ppi, the W-9's centred, comb and several-line boxes look the same in both (`bd/out/fw9-cmp.png` in the scratch folder, for the pull request).

### PDF.js's rules, read from `pdfjs-dist` 6.5.438 (`_getAppearance`, `_getCombAppearance`, `_getMultilineAppearance`, `_splitLine`)

Side padding 2 pt, vertical 1 pt; automatic size `min(h / 1.35, w / textWidth)`, and for several lines the largest size at which the wrapped lines fit; comb cells `w / MaxLen`, each glyph centred in its cell, `/Q` moving the start by whole cells; wrapping greedy at spaces, a word longer than a line broken at the glyph; widths from the font, no kerning. Decision 4 follows these where qpdf has no rule, and qpdf where it has one, so boxes on one form line up.

### Cost

The width table for the 12 Latin standard fonts (8 tables of 224 codes; Courier is 600 throughout): 7.3 KB as written, 1.1 KB by gzip. Layout at the text-work bound (decision 7): 5,347 widgets of 1,000-character several-line answers at automatic size, each sized by halving and wrapped, 0.14 s in Node, 6.8 MB of drawing.

## Decisions

### 1. Who draws what (owner: "qpdf" and "Ship now, draw next", 1 Dec 2026)

qpdf keeps drawing every box it draws today. The engine draws a changed field itself when any of its widgets is one of the four kinds (decision 2): update 1 sets the field's `/V` and gives each of its widgets `/AP << /N new >>`, a stream the engine wrote, and the field is not added to the redrawn set, so its widgets are set aside off `/Annots` for qpdf's call like untouched ones (measured: kept byte for byte) and put back by update 2. Every job still runs the same five qpdf steps, so the instance counts and the request set do not change.

**Alternatives considered:**

- **pdf-lib measuring on a scratch document** (the archived design's recorded path): not needed. The real forms carry their own `/Widths`, and the standard fonts need a 1.1 KB table, where loading pdf-lib would fetch about 243 KB at the main button and add a library to this tool's job set.
- **The engine draws every changed text box:** rejected; it would change the 90 boxes qpdf draws well today, against "leave alone what it was not asked to change".
- **qpdf draws, then its output is moved into place:** rejected; qpdf's comb and several-line output is not one line that can be moved, and metrics are needed anyway.
- **Only `/NeedAppearances`:** rejected in the archived design (old drawing stays; readers differ).

### 2. Which boxes are drawn, and which are left

A text field is drawn by the engine when any widget is several-line (bit 13), comb (bit 25) or has `/Q` 1 or 2; a drop-down (combo) when any widget has `/Q` 1 or 2. Every reason of `add-fill-pdf-form` decision 4 still applies first, in its order, except that these kinds no longer stop at "cannot fill yet". Then, judged once per field at read time and again in the job:

| Left with | When |
| --- | --- |
| cannot-fill-yet | a list box (unchanged); a several-line field whose current value holds LF or CR (the page's field takes one line) |
| cannot-check | the font (found as qpdf finds it, `fieldFont`) has no width for some character its rule allows (decision 3) |
| cannot-check | a comb field with no `/MaxLen`, or one that is not a whole number from 1 to `maxAnswer` (a comb that is also several-line is drawn as several-line, as PDF.js does) |
| cannot-check | `/DA` size other than 0 or from above 0 to 1,000 |
| cannot-check | a widget with no drawing whose `/Rect` is not four finite numbers giving a width and height above 0 and at most 14,400 (ISO 32000's largest page), or whose `/MK /R` is present and not 0 |
| cannot-check | a widget with a drawing whose `/BBox` is not four such numbers (its `/Matrix` may be anything: the layout is in the drawing's own space) |
| cannot-check | a drawing that does not hold exactly one `/Tx BMC … EMC` with `q`/`Q` and `BT`/`ET` balanced inside it and nothing outside that can show text or a picture, unless it holds no `/Tx` part, no marked content and nothing that can show text or a picture (decision 5) |

The drawing checks run in `finish` on the bytes `readDrawings` already reads, as the `/Tx` check does now. Several-line, comb, centred and right-aligned widgets of one field are each drawn by their own `/Q`.

### 3. Measuring (`fontWidths` in `src/engines/text-box.ts`)

- **Codes.** Each character of an answer becomes one byte: for `'standard-font'` (a `/WinAnsiEncoding` font) its WinAnsi code (U+0020–U+007E and U+00A0–U+00FF as themselves, U+00AD excluded by the rule, the 27 others at 0x80–0x9F), from one table written once in `text-box.ts` and checked against `characterRules['standard-font']` and pdf-lib's WinAnsi encoding by a test; for the plain-ASCII rules, the ASCII code (`fontRule` already guarantees codes 32–126 keep their standard glyphs).
- **Widths.** `/Widths`, when present: an array (resolved once) of at most 256 − `/FirstChar` numbers, `/FirstChar` a whole number from 0 to 255, each width finite from 0 to 10,000; a code outside it takes `/FontDescriptor /MissingWidth` when that is such a number. With no `/Widths`, a `/BaseFont` exactly one of the 12 Latin standard names takes the generated table (decision 8). Anything else, or a character of the field's rule with no width, leaves the field (`cannot-check`), checked once per font object at read time (at most 217 lookups).
- Widths are thousandths of the text size (Type 1 and TrueType only, by `fontRule`). No kerning, `Tc`, `Tw` or `Tz`, as PDF.js and qpdf draw form text.

### 4. Layout (`src/engines/text-box.ts`, pure)

All numbers in the drawing's own space, from its `/BBox` corner (0, 0 for a new drawing), `w` × `h`; `s` the size; `tw` the answer's width at `s`.

- **One line** (centred or right-aligned text, and such drop-downs, which draw the stored word): baseline `(h − 1.2·s) / 2 + 0.2·s` (qpdf's); left edge `(w − tw) / 2` centred, `w − 1 − tw` right-aligned (qpdf's 1 pt inset, mirrored). When `tw > w − 2` the text starts at 1 pt and the box cuts its end, as qpdf's left-aligned boxes cut theirs.
- **Comb:** `MaxLen` cells of `w / MaxLen`; character `i` centred in cell `start + i`, `start` 0, `floor((MaxLen − n) / 2)` for `/Q 1`, `MaxLen − n` for `/Q 2`; baseline as one line. Answers are at most `MaxLen` characters (the field's limit already says so).
- **Several lines:** room `w − 4` (2 pt each side, as PDF.js and Acrobat pad); greedy wrapping at U+0020 only, a word wider than the room broken before the character that would pass it, spaces at a line's end dropped; line pitch `1.2·s` (qpdf's row height); first baseline `h − 2 − 0.8·s`; each line placed in `[2, w − 2]` by its `/Q`; lines whose top falls below the box are not written.
- **Automatic size (`/DA` size 0):** one line, `min(11, (h − 2) / 1.2, (w − 2) / tw₁)` with `tw₁` the width at 1 pt; comb, `min(11, (h − 2) / 1.2, cell / widest glyph)`; several lines, the largest of 11, 10.5, …, 4 at which `lines × 1.2·s ≤ h − 4`, found by halving the 15 sizes (at most four wrapping passes, then one to draw). All floored to 0.01 and never below 4. 11 is qpdf's own automatic size, so a box the engine draws matches its neighbours qpdf draws in an ordinary box; smaller boxes are shrunk instead of overflowing.
- **What is written:** `/Tx BMC q BT /Name s Tf <the /DA colour operator and its numbers as given> 1 0 0 1 x y Tm (…) Tj … ET Q EMC`, one `Tm` per line or cell; an empty answer writes `/Tx BMC EMC`. The `/DA` is read only after `daFont` accepts it, and rebuilt from its tokens with the new size; nothing else of it is copied. Numbers with at most three decimals, never in exponent form; every input is finite and bounded by decision 2, so every number written is.
- **Escaping:** each code byte written as itself when it is 0x20–0x7E and not `(`, `)` or `\`; those three with a backslash; any other byte as a three-digit octal escape. No line break, no raw byte above 0x7E. The answer's characters are already held to the field's rule by `acceptedAnswers`; any character the code table does not hold throws a fixed sentence (a test proves it cannot be reached).

### 5. The old drawing (owner: "Keep the form"; `add-fill-pdf-form` threat "an old value left beside the new one")

- **No drawing:** a new form XObject, `/BBox [0 0 w h]` from `/Rect`, `/Resources << /Font << /Name font >> >>` with the font value as `fieldFont` found it (a reference stays a reference).
- **One `/Tx` part:** a copy of the decoded drawing (as for qpdf's boxes today) edited with `content.ts`' editor: every command inside the part removed, the engine's instructions added before its `EMC`, every byte outside the part kept. The inside must hold balanced `q`/`Q` and `BT`/`ET` (checked in `finish`), so removing it cannot unbalance what is outside.
- **No `/Tx` part, nothing that shows text or a picture** (the three IRS comb boxes: a border and cell lines): the engine's part is appended at the end, as Acrobat appends it. Only for the drawn kinds; qpdf's boxes keep today's rule (qpdf appends after the old drawing too, but their rule is not changed here; left for later).
- **Resources:** when the font is found only in `/AcroForm /DR`, the copy's `/Resources` becomes a direct dictionary with its own keys and a `/Font` dictionary holding its own fonts and that one, every addition counted against the size budget.
- Down and rollover drawings are dropped, as for every changed box today.

### 6. The job

Unchanged steps and order (`add-fill-pdf-form` decision 5). In `changesFor`, a drawn field's widgets get their new stream in `changes.streams` and `/AP << /N id >>`, and are not added to `redrawn`. The page key, the restore, the button states, `/NeedAppearances` and `/XFA` are as now. Progress, instance counts (5 / 7 / 4) and the failure sentences are unchanged.

### 7. Bounds and size budget

- **Text work** (`limits.textWork`, 32 MiB, unchanged): for each drawn widget, its old drawing's decoded size when it is edited, its `/DA`, its answer, the characters of each wrapping pass, and the bytes the engine writes, added as they are made; past the limit the job throws `OutputLimit` before anything is written. Answers are at most `maxAnswer` (1,000) characters, so a widget's lines and cells are at most 1,000; widgets stay within 1,000 entries a field and 100,000 in all.
- **Size budget** (`budgetFor`): gains the drawn streams' bytes as base64 and 2 KiB a drawn widget, as it already counts copies and redrawn widgets.
- **Read time:** decision 2's checks are per widget and per font object (memoised by reference), linear in what `readPages` and `readDrawings` already hold.

### 8. The width table (`src/engines/standard-widths.ts`)

Generated by `scripts/standard-widths.mjs` from `@cantoo/pdf-lib`'s `standard-fonts` (already a dependency; its data are Adobe's Core 14 AFM metrics): for Helvetica, Helvetica-Bold, -Oblique, -BoldOblique, Times-Roman, -Bold, -Italic, -BoldItalic, one row of widths for WinAnsi codes 32 to 255 (0 where WinAnsi has no character); the four Courier names map to 600. The file keeps Adobe's copyright notice and says it was derived and how. `tests/unit/standard-widths.test.ts` builds the table again from pdf-lib in memory and requires it equal, so it cannot drift. `LICENSES.md` gains one line. No other source is used: PDF.js's own copy of the same metrics (Apache 2.0) holds the same numbers but by glyph name.

### 9. Where the code lives, and Flatten PDF later

`src/engines/text-box.ts` imports only types from `fields.ts`, `qpdf-json.ts` and `form-limits.ts`, and `standard-widths.ts`; no qpdf, no tokenizer (the `/Tx` editing stays in `fill-pdf-form.ts`, beside `drawingTextPart`, as `add-fill-pdf-form` decision 7 placed the tokenizer). With one importer both files are inlined into `fill-pdf-form-*.js`; `check:worker` gains a rule that no engine but Fill a form imports `text-box.ts` until a change names a second. When Flatten PDF draws these kinds (its own change, after `fix-flatten-font-lookup` so both find the same font), `text-box.ts` becomes its own built file, named there.

### 10. Page text (drafts for the owner)

`src/content/tools/fill-pdf-form.md`: "Which fields can I fill in?" now names boxes of several lines, letter boxes and centred or right-aligned text; "Why can some fields not be filled?" keeps list boxes and drops those four; a new "What if my answer is longer than its box?": "The whole answer is saved in the field, and a PDF reader shows it all when you click into the field. The box on the page shows as much as fits; in boxes that size their own text, the text is made smaller first." Within 250 to 500 words; banned-pattern check. Result notes, registry entry, hub words and the Privacy draft are unchanged (nothing new leaves the page or the worker).

## Effect on page weight and on when WebAssembly is fetched

No change before a pick. After it, the same built files; `fill-pdf-form-*.js` grows by about 3 KB by gzip (table 1.1 KB plus layout), measured in task 2.6 and named in the pull request. WebAssembly is fetched after a pick, as now.

## Threats considered

| Threat | Handling |
| --- | --- |
| Hostile `/Widths` (NaN, negative, huge, too long), `/FirstChar`, `/MissingWidth` | each checked; any doubt leaves the field; tests |
| Hostile `/Rect`, `/BBox`, `/MK /R`, size | finite, above 0, at most 14,400 (size at most 1,000), `/R` absent or 0; else left |
| An answer that writes drawing instructions (`) Tj`, `\`, bytes above 0x7E) | every character encoded to one code byte and escaped (decision 4); a test with `(`, `)`, `\`, `€`, `ÿ` reads the string back from the stream |
| A hostile `/DA` | `daFont`'s grammar first, then rebuilt from its tokens; nothing else copied |
| The old value left beside the new one | one `/Tx` part with balanced insides, or no part and nothing that shows text or a picture; else left; test that `Old` and `SECRET-` strings are gone from the drawn box |
| Many widgets, long answers, comb cells, wrapping passes | counted in the text work before writing; bounded passes; test at the bound and one past it |
| A shared drawing edited in place | each drawn widget gets its own new stream, as copies are made today; the two-fields-one-drawing test extended to a centred pair |
| Wrong glyphs from an embedded font | accepted risk as in `add-fill-pdf-form` (O1b): a whole embedded font draws the author's glyphs; subset fonts are left |
| Oversized output | `budgetFor`, `pageUpdateWriter`, `cappedWrite` |
| File data in messages | fixed sentences only; the existing no-message test covers the new paths |

## Tests (written failing first)

- `tests/unit/text-box.test.ts` (new): codes for all 217 and 95/93 characters; widths from `/Widths`, `/MissingWidth`, the table and the refusals; each layout's numbers against hand-worked values (one line centred and right, too wide, comb with each `/Q`, several lines with a long word, a line of spaces, automatic size for each kind at its edges, 4 pt floor); escaping; written bytes parse with `content.ts`' tokenizer as one `/Tx` part; no exponent or NaN in any number for random bounded inputs.
- `tests/unit/standard-widths.test.ts` (new): the table equals pdf-lib's metrics; Courier 600.
- `tests/unit/fill-pdf-form.test.ts` (added to): every row of decision 2 at its edge; `fill-kinds.pdf`'s `lines`, `comb`, `centred` and `right` now filled and read back (value, drawing outside the `/Tx` part byte for byte, `Old` gone, PDF.js text extraction finds the answer, its x and y within 0.01 pt of decision 4's numbers); the list box still left; crafted forms for a `/Widths` font, `/MissingWidth`, an unmeasurable font, comb without `/MaxLen`, comb and several-line together, `/MK /R 90` with no drawing, a drawing of lines only (appended), an unbalanced inside (left), a centred drop-down, a several-line value holding a line break, one field with widgets of different `/Q`, automatic size; every untouched field byte for byte; the drawn box kept byte for byte through qpdf's call; text work at the bound and one past; instance counts 5 / 7 / 4.
- `tests/e2e/fill-pdf-form.spec.ts` (added to): at 360 and 1280, `fill-kinds.pdf`'s four boxes are text fields, filled, downloaded and read back; the no-upload test and `uniform-requests.spec.ts` for `/fill-pdf-form` pass unchanged.
- Screenshots for the pull request: the page at 360 and 1280 with the four boxes listed as fields; the filled boxes of `fill-kinds.pdf` and of the five real forms drawn by PDF.js (through the site's PDF to PNG in Chromium) and by poppler, side by side with poppler's own drawing.

## Risks / Trade-offs

- [Readers that redraw fields on their own (Acrobat when a box is clicked, any reader for a file with `/NeedAppearances`) place text a little differently] → measured within 1 pt across and 2.8 pt down against poppler; hand checks in Acrobat, Preview, Chrome and Firefox (issue #7).
- [A several-line answer wraps at a different word in some readers] → recorded; the value is the same.
- [Boxes with automatic size are drawn at most 11 pt, where Acrobat and PDF.js fill a tall one-line box with larger text] → chosen to match qpdf's 11 pt on the same form; hand check.
- [Answers wider than their box are cut in the drawing] → as for qpdf's boxes today; owner question 3; the FAQ says so.
- [No border from `/MK` for a box with no drawing] → as qpdf; none of the 167 real hard boxes has one; owner question 5.

## Migration Plan

None: rebuild and redeploy. Rollback is reverting the pull request; filled files already downloaded stay valid PDFs either way.

## Open Questions

None that change the plan. The owner questions in `proposal.md` all have defaults this design builds to.

## Left for later

- List boxes (owner question 1); typing line breaks in several-line boxes; a warning for answers wider than their box.
- Flatten PDF drawing these kinds with `text-box.ts` (after `fix-flatten-font-lookup`).
- qpdf's one-line boxes at automatic size (11 pt, never shrunk) could use decision 4's size; and their drawing rule could accept a drawing with no `/Tx` part that shows nothing (decision 5). Both change shipped output, so they are not done here.
