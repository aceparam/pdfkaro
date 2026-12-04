# Design

## Context

See `proposal.md` for why. Fill a form (`add-fill-pdf-form`, archived 2 Dec 2026; `CLAUDE.md` entry 43) fills one PDF form in one qpdf flow: update 1 sets values and button states, gives each changed text or drop-down widget its own copy of its drawing and moves every other widget off its page's `/Annots` into `/PDFkaroAll` for one `--generate-appearances` call; a re-read and update 2 put `/Annots` back; a capped write and `--check`. The plan (`survey`, `finish` in `src/engines/tools/fill-pdf-form.ts`) judges each field once, at read time and again in the job, and the form key ties the two.

What is reused unchanged: `fieldFont` and `fontRule` (the font qpdf uses and the characters it may take), `daFont` and `daLimit`, `readDrawings` and its 32 MiB cap, `drawingTextPart` and `content.ts`' strict editor, `pageUpdateWriter`, `writePageUpdate`, `OutputLimit`, the set-aside, the second update, every bound of `add-fill-pdf-form` decision 8, the page and its field list (`add-form-fields`).

## Goals / Non-Goals

**Goals:**

- Fill centred, right-aligned, comb and several-line text boxes, so the drawn answer sits where a reader would put it, measured with the font the box uses.
- Leave every other field's value and drawing byte for byte, and every widget qpdf draws today (drop-downs of every alignment included) exactly as qpdf draws it.
- Leave a box as it is whenever its font cannot be measured for every character its rule allows, or its geometry or old drawing is in doubt.
- Bounded, linear work on hostile files, counted before anything is written.

**Non-Goals:**

- List boxes (owner question 1); centred and right-aligned drop-downs (filled today, drawn by qpdf at the left; redrawing them changes shipped output for fields the owner did not name); typing line breaks and `/MK` borders for boxes with no drawing (decision 11); a warning beside a field for answers wider than their box (owner question 2); kerning, character or word spacing; right-to-left text (issue #20 for other scripts).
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
- A set-aside widget given a new `/V` and `/NeedAppearances true` keeps its drawing byte for byte through `--generate-appearances` (measured on `fill-kinds.pdf`'s centred field): qpdf never touches a drawing this design writes. Not yet measured: a field with one widget set aside and a sibling widget left on `/Annots` for qpdf to redraw (decision 1); task 3.1 measures that qpdf redraws the sibling and leaves the set-aside widget byte for byte, and the build stops and this design is updated if it does not.

### The prototype against poppler

A scratch prototype of decision 4 drew all 170 hard boxes of the five forms (the 167 plus three that also run scripts) with sample answers ("Zoë 42", "12,345.67", digits to `/MaxLen`, an 82-character address). The same values with no drawing and `/NeedAppearances true` were drawn by poppler itself. `pdftotext -bbox` on both: all 238 words matched; horizontal offset median 0 to 1.0 pt, at most 1.0 pt (right-aligned: our 1 pt inset against poppler's 2); baseline median 0, at most 2.8 pt (second and later lines of several-line boxes, where poppler's line pitch differs). Several-line wrapping broke at the same word in most boxes, one word earlier in a few (our 2 pt side padding). Rendered at 110 ppi, the W-9's centred, comb and several-line boxes look the same in both (`bd/out/fw9-cmp.png` in the scratch folder, for the pull request).

### PDF.js's rules, read from `pdfjs-dist` 6.5.438 (`_getAppearance`, `_getCombAppearance`, `_getMultilineAppearance`, `_splitLine`)

Side padding 2 pt, vertical 1 pt; automatic size `min(h / 1.35, w / textWidth)`, and for several lines the largest size at which the wrapped lines fit; comb cells `w / MaxLen`, each glyph centred in its cell, `/Q` moving the start by whole cells; wrapping greedy at spaces, a word longer than a line broken at the glyph; widths from the font, no kerning. Decision 4 follows these where qpdf has no rule, and qpdf where it has one, so boxes on one form line up.

### Cost

The width table for the 12 Latin standard fonts (8 tables of 224 codes; Courier is 600 throughout): 7.3 KB as written, 1.1 KB by gzip. Layout at the text-work bound (decision 7): 5,347 widgets of 1,000-character several-line answers at automatic size, each sized by halving and wrapped, 0.14 s in Node, 6.8 MB of drawing.

## Decisions

### 1. Who draws what (owner: "qpdf" and "Ship now, draw next", 1 Dec 2026)

qpdf keeps drawing every widget it draws today. The engine draws per widget: each changed widget of the four kinds (decision 2) gets `/AP << /N new >>`, a stream the engine wrote, and is not added to the redrawn set, so it is set aside off `/Annots` for qpdf's call like an untouched widget (measured: kept byte for byte) and put back by update 2. Update 1 sets the field's `/V` once. Any other widget of the same field (a left-aligned one-line widget beside a centred one) is drawn by qpdf exactly as it would be today: it stays in the redrawn set and gets its own copy, as now. Every job still runs the same five qpdf steps, so the instance counts and the request set do not change. Whether qpdf leaves the set-aside widget alone while redrawing its sibling is measured in task 3.1 before the engine work is wired in.

**Alternatives considered:**

- **pdf-lib measuring on a scratch document** (the archived design's recorded path): not needed. The real forms carry their own `/Widths`, and the standard fonts need a 1.1 KB table, where loading pdf-lib would fetch about 243 KB at the main button and add a library to this tool's job set.
- **The engine draws every widget of a field once any widget is one of the four kinds** (this design's stage 1 draft): rejected; a left-aligned sibling would then be drawn by the engine, not qpdf, changing shipped output, and decision 4 would need qpdf's left-aligned rule as well.
- **The engine draws every changed text box:** rejected; it would change the 90 boxes qpdf draws well today, against "leave alone what it was not asked to change".
- **qpdf draws, then its output is moved into place:** rejected; qpdf's comb and several-line output is not one line that can be moved, and metrics are needed anyway.
- **Only `/NeedAppearances`:** rejected in the archived design (old drawing stays; readers differ).

### 2. Which boxes are drawn, and which are left

A widget of a text field is drawn by the engine when the field is several-line (`/Ff` bit 13) or comb (bit 25), or the widget's `/Q` (its own, else the field's) is 1 or 2. Drop-downs are not drawn by the engine, whatever their `/Q`: qpdf draws them as today. Every reason of `add-fill-pdf-form` decision 4 still applies first, in its order, except that these kinds no longer stop at "cannot fill yet". Then, judged once per field at read time and again in the job, over the widgets the engine would draw (any doubt about one leaves the whole field):

| Left with | When |
| --- | --- |
| cannot-fill-yet | a list box (unchanged) |
| cannot-check | a several-line field whose current value holds LF or CR: the page's field takes one line, so filling it would lose the break. It is a doubt about this value, not a kind the tool cannot fill, so it takes the existing "This field cannot be filled here." and its several-line siblings without a break are filled |
| cannot-check | the font (found as qpdf finds it, `fieldFont`) has no width for some character its rule allows (decision 3) |
| cannot-check | a comb field with no `/MaxLen`, or one that is not a whole number from 1 to `maxAnswer` (a comb that is also several-line is drawn as several-line, as PDF.js does) |
| cannot-check | `/DA` size other than 0 or from above 0 to 1,000 |
| cannot-check | a widget with no drawing whose `/Rect` is not four finite numbers giving a width and height above 0 and at most 14,400 (ISO 32000's largest page), or whose `/MK /R` is present and not 0 |
| cannot-check | a widget with a drawing whose `/BBox` is not four such numbers (its `/Matrix` may be anything: the layout is in the drawing's own space) |
| cannot-check | a drawing with one `/Tx BMC … EMC` part: the part does not hold `q`/`Q` and `BT`/`ET` balanced inside it, something outside it can show text or a picture, or the bytes before it leave a text object open (a `BT` with no `ET`), so the engine's `BT` would sit inside another |
| cannot-check | a drawing with no `/Tx` part: it holds marked content or anything that can show text or a picture, or its `q`/`Q` or `BT`/`ET` are not balanced (decision 5 wraps it in `q … Q`) |

The drawing checks run in `finish` on the bytes `readDrawings` already reads, as the `/Tx` check does now. `finish` reads `q`, `Q`, `BT` and `ET` among the operators it already reads, in the same linear pass. Widgets of one field drawn by the engine are each placed by their own `/Q`.

### 3. Measuring (`fontWidths` in `src/engines/text-box.ts`)

- **Codes.** Each character of an answer becomes one byte: for `'standard-font'` (a `/WinAnsiEncoding` font) its WinAnsi code (U+0020–U+007E and U+00A0–U+00FF as themselves, U+00AD excluded by the rule, the 27 others at 0x80–0x9F), from one table written once in `text-box.ts` and checked against `characterRules['standard-font']` and pdf-lib's WinAnsi encoding by a test (a shared table exported from `option-values.ts` is left for later, when a second engine needs codes; the test holding the two equal stays); for the plain-ASCII rules, the ASCII code (`fontRule` already guarantees codes 32–126 keep their standard glyphs).
- **Widths.** `/Widths`, when present: an array (resolved once) of at most 256 − `/FirstChar` numbers, `/FirstChar` a whole number from 0 to 255, each width finite from 0 to 10,000; a code outside it takes `/FontDescriptor /MissingWidth` when that is such a number. With no `/Widths`, a `/BaseFont` exactly one of the 12 Latin standard names takes the generated table (decision 8). Anything else, or a character of the field's rule with no width, leaves the field (`cannot-check`), checked once per font object at read time (at most 217 lookups).
- Widths are thousandths of the text size (Type 1 and TrueType only, by `fontRule`). No kerning, `Tc`, `Tw` or `Tz`, as PDF.js and qpdf draw form text.

### 4. Layout (`src/engines/text-box.ts`, pure)

All numbers in the drawing's own space, from its `/BBox` corner (0, 0 for a new drawing), `w` × `h`; `s` the size; `tw` the answer's width at `s`.

- **One line** (centred or right-aligned text): baseline `(h − 1.2·s) / 2 + 0.2·s` (qpdf's); left edge `(w − tw) / 2` centred, `w − 1 − tw` right-aligned (qpdf's 1 pt inset, mirrored). When `tw > w − 2` the text starts at 1 pt and the box cuts its end, as qpdf's left-aligned boxes cut theirs.
- **Comb:** `MaxLen` cells of `w / MaxLen`; character `i` centred in cell `start + i`, `start` 0, `floor((MaxLen − n) / 2)` for `/Q 1`, `MaxLen − n` for `/Q 2`; baseline as one line. Answers are at most `MaxLen` characters (the field's limit already says so).
- **Several lines:** room `w − 4` (2 pt each side, as PDF.js and Acrobat pad); greedy wrapping at U+0020 only, a word wider than the room broken before the character that would pass it, spaces at a line's end dropped; every line takes at least one character, whatever its width, so a room of 0 or less, or glyphs all wider than the room even at 4 pt, gives one character a line and a pass makes at most as many lines as the answer has characters; line pitch `1.2·s` (qpdf's row height); first baseline `h − 2 − 0.8·s`; each line placed in `[2, w − 2]` by its `/Q`; lines whose top falls below the box are not written.
- **Automatic size (`/DA` size 0):** one line, `min(11, (h − 2) / 1.2, (w − 2) / tw₁)` with `tw₁` the width at 1 pt; comb, `min(11, (h − 2) / 1.2, cell / widest glyph)`; several lines, the largest of 11, 10.5, …, 4 at which `lines × 1.2·s ≤ h − 4`, found by halving the 15 sizes (at most four wrapping passes, then one to draw). A width of 0 at 1 pt (an answer, or a comb's widest glyph, whose characters all have width 0) sets no width limit, so the size comes from the height alone and `0 / 0` is never formed; a zero or negative room gives 4 pt. All floored to 0.01 and never below 4. 11 is qpdf's own automatic size, so a box the engine draws matches its neighbours qpdf draws in an ordinary box; smaller boxes are shrunk instead of overflowing.
- **What is written:** `/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts <the /DA colour operator and its numbers as given, or 0 g when /DA has none> /Name s Tf 1 0 0 1 x y Tm (…) Tj … ET Q EMC`, one `Tm` per line or cell; an empty answer writes `/Tx BMC EMC`. The text state is set in full inside the `BT`, so render mode, character and word spacing, scaling and rise set earlier in the old drawing (text state survives `BT`/`ET` and is saved by `q` only as part of the graphics state) cannot change how the answer is drawn. The `/DA` is read only after `daFont` accepts it, and rebuilt from its tokens with the new size; nothing else of it is copied. Numbers with at most three decimals, never in exponent form; every input is finite and bounded by decision 2, and the number writer throws a fixed sentence on any number that is not finite, so `NaN` or `Infinity` can never be written.
- **Escaping:** each code byte written as itself when it is 0x20–0x7E and not `(`, `)` or `\`; those three with a backslash; any other byte as a three-digit octal escape. No line break, no raw byte above 0x7E. The answer's characters are already held to the field's rule by `acceptedAnswers`; any character the code table does not hold throws a fixed sentence (a test proves it cannot be reached).

### 5. The old drawing (owner: "Keep the form"; `add-fill-pdf-form` threat "an old value left beside the new one")

- **No drawing:** a new form XObject, `/BBox [0 0 w h]` from `/Rect`, `/Resources << /Font << /Name font >> >>` with the font value as `fieldFont` found it (a reference stays a reference).
- **One `/Tx` part:** a copy of the decoded drawing (as for qpdf's boxes today) edited with `content.ts`' editor: every command inside the part removed, the engine's instructions added before its `EMC`, every byte outside the part kept. The inside must hold balanced `q`/`Q` and `BT`/`ET` (checked in `finish`), so removing it cannot unbalance what is outside.
- **No `/Tx` part, nothing that shows text or a picture** (the three IRS comb boxes: a border and cell lines): the old drawing, with `q`/`Q` and `BT`/`ET` balanced (decision 2), is kept byte for byte inside a new `q … Q`, and the engine's part follows it, as Acrobat appends it. Exactly `q` and LF are written before the old bytes and LF, `Q` and LF after them (stage 1 round 2, security), so an old drawing that ends inside a `%` comment with no line end, or on an operator with no whitespace after it, cannot swallow or glue onto the `Q`; tests build both and read the result back with `content.ts`' tokenizer, the answer present. So a clip, colour or matrix the old drawing leaves set cannot reach the answer. Only for the drawn kinds; qpdf's boxes keep today's rule (qpdf appends after the old drawing too, but their rule is not changed here; left for later).
- **Resources:** when the font is found only in `/AcroForm /DR`, the drawn widget needs resources holding it. One new indirect `/Resources` object is written per pair (the source resources, the font), holding the source's keys and a `/Font` dictionary of its own fonts and that one, and every drawn widget with the same pair points to it; so 1,000 widgets over one resources dictionary of 1,000,000 font keys write those keys once, not 10⁹ times. The source resources are keyed by their own object id when `/Resources` is a reference, and by the object id of the drawing stream holding them when `/Resources` is direct, so widgets sharing one drawing with direct resources still get one copy (stage 1 round 2, architect); the 1,000 × 1,000,000 test builds that case. A font given as a direct dictionary in `/DR` is written once as its own indirect object and referred to. The keys a new resources object copies are counted against the text work and the size budget before it is built. A new drawing (no old one) gets `/Resources << /Font << /Name ref >> >>` the same way.
- Down and rollover drawings are dropped, as for every changed box today.

### 6. The job

Unchanged steps and order (`add-fill-pdf-form` decision 5). In `changesFor`, a drawn field's widgets get their new stream in `changes.streams` and `/AP << /N id >>`, and are not added to `redrawn`. The page key, the restore, the button states, `/NeedAppearances` and `/XFA` are as now. Progress, instance counts (5 / 7 / 4) and the failure sentences are unchanged.

### 7. Bounds and size budget

- **Text work** (`limits.textWork`, 32 MiB, unchanged): the engine's drawing and qpdf's redraw share this one count; for each drawn widget, its old drawing's decoded size when it is edited, its `/DA`, its answer, the characters of each wrapping pass, and the bytes the engine writes, added as they are made; past the limit the job throws `OutputLimit` before anything is written. Each new resources object's copied keys count too (decision 5), once per pair. Answers are at most `maxAnswer` (1,000) characters and every line holds at least one, so a widget's lines and cells are at most 1,000; widgets stay within 1,000 entries a field and 100,000 in all.
- **Size budget** (`budgetFor`): gains the drawn streams' bytes as base64, 2 KiB a drawn widget, and the new resources objects' bytes as written, as it already counts copies and redrawn widgets.
- **Read time:** decision 2's checks are per widget and per font object (memoised by reference), linear in what `readPages` and `readDrawings` already hold.

### 8. The width table (`src/engines/standard-widths.ts`)

Generated by `scripts/standard-widths.mjs` from `@cantoo/pdf-lib/standard-fonts` (the package's public export; no deep path into `src/packages/`), already a dependency. Nothing under `src/` may import `@cantoo/pdf-lib/standard-fonts` (it would ship every metric file into a built chunk): a `check:worker` rule refuses it; only `scripts/standard-widths.mjs` and tests read it (stage 1 round 2, architect). The table holds for Helvetica, Helvetica-Bold, -Oblique, -BoldOblique, Times-Roman, -Bold, -Italic, -BoldItalic, one row of widths for WinAnsi codes 32 to 255 (0 where WinAnsi has no character); the four Courier names map to 600. `tests/unit/standard-widths.test.ts` builds the table again from the same public export in memory and requires it equal, so it cannot drift; it requires the header to hold every distinct `Notice` of those 8 fonts, and reads Adobe's paragraph from `src/packages/standard-fonts/font_metrics/MustRead.html` in the installed package (a deep path, in the test only) and requires the header to hold it verbatim. No other source is used: PDF.js's own copy of the same metrics (Apache 2.0) holds the same numbers but by glyph name.

**Licence.** The numbers are Adobe's Core 14 AFM metrics, which pdf-lib carries under Adobe's own terms, not pdf-lib's MIT (`font_metrics/MustRead.html` in the package): they "may be used, copied, and distributed for any purpose and without charge, with or without modification, provided that all copyright notices are retained; that the AFM files are not distributed without this file; that all modifications … are prominently noted in the modified file(s); and that this paragraph is not modified". So the generated file's header carries each distinct copyright notice of the fonts whose widths it holds, as the metrics give them (`Font.load(name).Notice` for the 4 Helvetica and 4 Times names; Courier's only if its widths were read from the metrics, which they are not: the table writes 600 and the test checks the metrics agree), Adobe's paragraph verbatim, and a line saying the file was derived from the 12 Latin AFM files by keeping only the advance widths of WinAnsi codes 32 to 255, by which script, from which pdf-lib version. No AFM file is shipped or committed. `LICENSES.md` gains one line: the width table, "Adobe Core 14 AFM licence (permissive, keep notices, note changes)", read from `@cantoo/pdf-lib`, inlined into `fill-pdf-form-*.js`.

### 9. Where the code lives, and Flatten PDF later

`src/engines/text-box.ts` imports only types from `fields.ts`, `qpdf-json.ts` and `form-limits.ts`, and `standard-widths.ts`; no qpdf, no tokenizer (the `/Tx` editing and the balanced-inside check stay in `fill-pdf-form.ts`, beside `drawingTextPart`, as `add-fill-pdf-form` decision 7 placed the tokenizer). With one importer both files are inlined into `fill-pdf-form-*.js`, and the list of built files does not change. `check:worker` gains three rules: no engine but Fill a form imports `text-box.ts` until a change names a second; only `text-box.ts` imports `standard-widths.ts`; and no file under `src/` imports `@cantoo/pdf-lib/standard-fonts` (stage 1 round 2, architect). The build check confirms both stay inside `fill-pdf-form-*.js`.

When Flatten PDF draws these kinds (its own change, after `fix-flatten-font-lookup` so both find the same font), that change must not only import `text-box.ts`: it also moves the `/Tx` part's editing and the drawing checks of decision 2 (one part with balanced insides, nothing open before it, the appended case) out of `fill-pdf-form.ts` into a shared engine file, since no file under `src/engines/tools/` may import another. Both shared files then become their own built files, named there.

### 10. Page text (drafts for the owner)

`src/content/tools/fill-pdf-form.md`, drafts marked for the owner:

- "Which fields can I fill in?": "Text boxes, check boxes, radio buttons and drop-down lists." No list of kinds ("letter boxes", "centred") on the page; those words stay in the spec and tests. Then: "In a box of several lines, type your answer on one line; it is split into lines to fit the box." The sentence on names and page order stays.
- "Why can some fields not be filled?": names only what is still left: signature fields, fields that run a script, fields the form does not allow you to change, list boxes, password fields and some fields this tool cannot fill correctly; "You can fill them in a PDF reader afterwards." The sentence "This tool cannot yet draw these the way your PDF reader shows them." goes.
- New "What if my answer is longer than its box?": "The whole answer is saved in the field. The box on the page shows only what fits, and only that part is printed. Some boxes make the text smaller first. Check the new file before you print or send it." It makes no claim about what a reader shows when the field is clicked (readers differ; a hand check in issue #7 records what each does).

Within 250 to 500 words; banned-pattern check. The text lands near 490 of the 500 words; if the new question takes it over 500, existing sentences are trimmed, never the new question (stage 1 round 2, UX). Result notes, registry words, hub words and the Privacy draft are unchanged (nothing new leaves the page or the worker). The comment above `id: 'fill-pdf-form'` in `src/tools/registry.ts`, which says these four kinds are "listed and left for now", is brought up to date; it is the only line there that changes.

### 11. Choices the agent made (open to the owner)

- **A several-line box is typed on one line** and split into lines to fit. A text area would change the shared field list (`add-form-fields`) and its Enter key, which moves to the next control in every field. The page says so (decision 10). Typing line breaks is left for later.
- **No border or background from `/MK`** for a box with no drawing of its own, as qpdf does for every other box; none of the 167 real hard boxes needs one.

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
| Wrapping that never ends (room 0 or less, every glyph wider than the room at 4 pt) | every line takes at least one character, so lines ≤ characters; tests for both |
| Resources copied per widget (1,000 widgets × 1,000,000 font keys ≈ 10⁹ entries) | one indirect resources object per (source, font) pair, a direct `/DR` font written once, copied keys counted before building; a test at 1,000 × 1,000,000 finishing in linear time |
| `NaN` or `Infinity` in a drawing (`0 / 0` at automatic size) | a width of 0 at 1 pt sets no width limit; the number writer throws a fixed sentence on any non-finite number; the random bounded-input test covers these edges |
| Text state or an open text object or clip left by the old drawing | full text state set inside the engine's `BT`; bytes before a `/Tx` part must leave no text object open; an appended part follows the old drawing wrapped in `q … Q`, whose `q`/`Q` and `BT`/`ET` must balance; else left |
| A shared drawing edited in place | each drawn widget gets its own new stream, as copies are made today; the two-fields-one-drawing test extended to a centred pair |
| Wrong glyphs from an embedded font | accepted risk as in `add-fill-pdf-form` (O1b): a whole embedded font draws the author's glyphs; subset fonts are left |
| Oversized output | `budgetFor`, `pageUpdateWriter`, `cappedWrite` |
| File data in messages | fixed sentences only; the existing no-message test covers the new paths |

## Tests (written failing first)

- `tests/unit/text-box.test.ts` (new): codes for all 217 and 95/93 characters; widths from `/Widths`, `/MissingWidth`, the table and the refusals; each layout's numbers against hand-worked values (one line centred and right, too wide, comb with each `/Q`, several lines with a long word, a line of spaces, automatic size for each kind at its edges, 4 pt floor, a one-line box exactly 2 pt wide with zero widths, a comb whose glyphs all have width 0); wrapping with room 0 or less and with every glyph wider than the room (one character a line, lines ≤ characters, finishes); the text state written in full inside `BT`, and `0 g` when `/DA` has no colour; the number writer refusing `NaN` and `Infinity` with its fixed sentence; escaping; written bytes parse with `content.ts`' tokenizer as one `/Tx` part; no exponent, `NaN` or `Infinity` in any number for random bounded inputs, including widths of 0, boxes 2 pt wide and rooms of 0 or less.
- `tests/unit/standard-widths.test.ts` (new): the table equals the metrics read through `@cantoo/pdf-lib/standard-fonts`; Courier 600; the file's header holds Adobe's paragraph verbatim (read from the package's `MustRead.html`) and every distinct `Notice` of the 8 fonts read.
- `tests/unit/fill-pdf-form.test.ts` (added to): every row of decision 2 at its edge; `fill-kinds.pdf`'s `lines`, `comb`, `centred` and `right` now filled and read back (value, drawing outside the `/Tx` part byte for byte, `Old` gone, PDF.js text extraction finds the answer, its x and y within 0.01 pt of decision 4's numbers); the list box still left; crafted forms for a `/Widths` font, `/MissingWidth`, an unmeasurable font, comb without `/MaxLen`, comb and several-line together, `/MK /R 90` with no drawing, a drawing of lines only (appended inside `q` LF … LF `Q` LF, its bytes kept), a lines-only drawing ending in a `%` comment with no line end and one ending on an operator with no whitespace after it (each read back by `content.ts`' tokenizer with the answer present), a lines-only drawing with an unbalanced `q` (left), an unbalanced inside (left), bytes before the `/Tx` part leaving a `BT` open (left), an old drawing setting `3 Tr 5 Tc` before its part (answer drawn with none of it), a centred drop-down (still drawn by qpdf, as on `main`), a several-line value holding a line break (`cannot-check`, another several-line field without a break filled), one field with a centred widget and a left-aligned one (the centred drawn by the engine, the left redrawn by qpdf as on `main`, neither touched by the other), a `/DR`-only font over 1,000 drawn widgets whose resources hold 1,000,000 font keys (one resources object, time linear), automatic size; every untouched field byte for byte; the drawn box kept byte for byte through qpdf's call; text work at the bound and one past; instance counts 5 / 7 / 4.
- `tests/e2e/fill-pdf-form.spec.ts` (added to): at 360 and 1280, `fill-kinds.pdf`'s four boxes are text fields, filled, downloaded and read back; the no-upload test and `uniform-requests.spec.ts` for `/fill-pdf-form` pass unchanged.
- Screenshots for the pull request: the page at 360 and 1280, light and dark, with the four boxes listed as fields; at 360, light and dark, `fill-kinds.pdf` read showing the several-line box holding a line break with its reason, and a comb box with a too-long answer refused beside it. Comparison images, each labelled "PDFkaro's drawing" or "poppler's own drawing": the filled boxes of `fill-kinds.pdf` and of the five real forms, PDFkaro's drawn by PDF.js (the site's PDF to PNG in Chromium) and by poppler, beside poppler drawing the same values itself; at least one form with a right-aligned box (SF 2809 or `fill-kinds.pdf`).

## Risks / Trade-offs

- [Readers that redraw fields on their own (Acrobat when a box is clicked, any reader for a file with `/NeedAppearances`) place text a little differently] → measured within 1 pt across and 2.8 pt down against poppler; hand checks in Acrobat, Preview, Chrome and Firefox (issue #7).
- [A several-line answer wraps at a different word in some readers] → recorded; the value is the same.
- [Boxes with automatic size are drawn at most 11 pt, where Acrobat and PDF.js fill a tall one-line box with larger text] → chosen to match qpdf's 11 pt on the same form; hand check.
- [Answers wider than their box are cut in the drawing and in print] → as for qpdf's boxes today; the FAQ says so and asks to check the file; owner question 2 (a result sentence when an answer was actually cut).
- [No border from `/MK` for a box with no drawing] → as qpdf; none of the 167 real hard boxes has one; decision 11.
- [Centred and right-aligned drop-downs stay drawn at the left by qpdf] → unchanged from `main`; left for later.

## As built

Built on `claude/box-drawing-plan` rebased on c5dac24 (PR #56's merge 2591677 an ancestor; `fix-flatten-full-names` archived; "Yes, build it now" in `CLAUDE.md`). Measured on 2 Dec 2026, Node 22, our qpdf build, poppler 24.02, Playwright's Chromium.

### Task 3.1's gate

A field with one centred widget and one left-aligned widget, the centred one set aside with its own `/AP` stream and the left one on `/Annots` for `--generate-appearances`: the set-aside stream came back with the same decoded bytes and dictionary, and qpdf's drawing of the left widget was byte for byte the drawing `main` gives when neither widget is centred. Decision 1 stands; the case is now a unit test.

### The five real forms (scratch folder, never committed)

| Form | Text boxes | Fillable on `main` | Fillable now | Hard boxes filled (kinds) | Still left |
| --- | --- | --- | --- | --- | --- |
| f1040 | 131 | 34 | 131 | 97 (21 centred, 63 right, 12 comb, 1 several-line) | none |
| f8822 | 22 | 15 | 22 | 7 centred | none |
| fw4 | 43 | 4 | 43 | 39 (4 centred, 34 right, 1 several-line) | none |
| fw9 | 15 | 4 | 15 | 11 (5 centred, 5 comb, 1 several-line) | none |
| SF 2809 | 59 | 33 | 46 | 13 (8 centred, 5 several-line) | 13 run scripts |
| **All** | **270** | **90** | **257** | **167** | **13** |

The three IRS comb boxes whose drawing is only a border and cell lines are filled by the appended case (decision 5). Every hard box filled with the planning samples ("Zoë 42", "12,345.67", digits to `/MaxLen`, an 82-character address; "Zoe" where the box takes plain letters) and compared with poppler drawing the same values itself (the same output with those widgets' `/AP` removed and `/NeedAppearances` set), `pdftotext -bbox` on both: 335 words; 326 on the same line in both, across at most 1.00 pt at round 1 (median 0, our right inset 1 pt against poppler's 2), at most 0.83 pt after stage 2's two-border-width inset (the right-aligned W-4 boxes now 0.00), down at most 2.80 pt (later lines of several-line boxes); 9 words in three SF 2809 several-line boxes wrap one word earlier than poppler ("Somewhere"), from our 2 pt side padding, as the prototype found. Within the stop lines (2 pt across, 3 pt down). PDF.js's text positions (our output flattened by qpdf, so its page text extraction sees the drawn boxes) against poppler reading the same output: 191 words that start a run, across at most 0.001 pt. Comparison images (PDFkaro's drawing by PDF.js through the site's PDF to PNG in Chromium, and by poppler, beside poppler's own drawing) are in the scratch folder for the pull request; `fill-kinds.pdf`'s is committed under `.github/pr-screenshots/fill-pdf-form-boxes/`.

### Cost (task 3.2), each job in its own process, the read in another

| Job | Time | Node maxRSS |
| --- | --- | --- |
| 110 MB form, left box, `main`'s engine (3 runs) | 1.94–2.19 s | 1.144–1.145 GB |
| 110 MB form, the same box centred, this engine (3 runs) | 2.04–2.12 s | 1.141–1.145 GB |
| 3,000 several-line boxes at size 0, 999-character answers | 2.02 s, gives the file | 0.215 GB |
| 5,000 such boxes | 0.83 s, stops (`OutputLimit`) | 0.170 GB |
| 40,000 such boxes | 4.12 s, stops (`OutputLimit`) | 0.291 GB |
| 1,000 boxes over one drawing whose direct resources hold 1,000,000 fonts (unit test: the page's read, the job's, and the job) | 44.2 s alone, gives the file with one resources object of 1,000,001 fonts | 0.99 GB process group |

The 110 MB peak is unchanged (stop line: +20 MB). In Chromium, through the built page at 1280 px, three runs each: the 110 MB form 2.9–3.0 s with the centred box changed and 2.9–3.0 s with the left box; 3,000 boxes 1.9 s; 40,000 boxes stop with "The form was not filled in." in 2.9–3.0 s.

Most of that test's time is qpdf parsing the 16 MB dictionary in each of its instances (five at read, seven in the job), which follows the file; its limit is 120 s. Most fetched after a pick, over all tool pages: 2,108.0 KB (2,102.2 KB before).

### Every fixture (task 4.1)

`main`'s engine (a scratch copy) against this one on all 33 fixtures: every read outcome the same except `fill-kinds.pdf`'s (its four boxes now fillable, so its form key changes); every job output the same bytes apart from the trailer `/ID` (qpdf puts the time in it), including two `fill-kinds.pdf` jobs that leave the four boxes alone.

### Built files

The same 64 built files; once chunk hashes are masked, every one but `fill-pdf-form-*.js` is byte for byte as on c5dac24 (`content-*.js` and `fields-*.js` included; some chunk names change with the graph, not their bytes). `fill-pdf-form-*.js`: 6,740 → 12,512 B gzip at round 1 (+5,772: the width table 1,110 B, Adobe's notices kept in the shipped file 711 B, the rest the engine's new code), 12,736 B after the stage 2 fixes (+5,996). The design's "about 3 KB" counted the table and layout only. Pages before a pick: unchanged apart from `/fill-pdf-form`'s new words (80.3 KB). Most fetched after a pick 2,108.3 KB.

### Departures from the plan

1. **The /Tx part is replaced through marks.** `content.ts`' editor writes only whole tokens between spaces, never a string, so it cannot write the answer itself. `replacePart` uses it to remove every command inside the part and to write a mark after `/Tx BMC` and before its `EMC`; the bytes between the marks (whitespace and comments only by then) are replaced with the answer's drawing. A drawing that already holds the marks' bytes (`/PDFkaroTx`) anywhere is left (`cannot-check`). Comments inside the part go with it.
2. **The 73 operators are written in the engine**, held equal to `content.ts`' `operandCounts` by a test: importing `operandCounts` changed how `content-*.js` (shared with Grayscale and Repair) was minified.
3. **Direct resources are always shared:** a drawn widget whose drawing has direct `/Resources` points to one new resources object per (drawing stream, font) pair, even when the font is in those resources, so 1,000 widgets over one drawing never copy its resources 1,000 times. A `/Resources` reference that holds the font is kept as it is.
4. **`/Q` other than 0, 1 or 2** (any widget of a text field) now leaves the field as `cannot-check`, where `main` said `cannot-fill-yet` for any non-zero `/Q`.
5. **`BX`/`EX`** in a drawn box's old drawing leave the field (doubt).
6. **A several-line line wider than the room** (one glyph) starts at 2 pt whatever its `/Q`.
7. **A new resources or font object counts what it writes:** `copyCost`, one bounded walk over the copy (each key and string its length + 3, each reference 12, each number its digits + 1, each array or dictionary 2), stopping once past the room left, spent before the object reaches the writer, and the same figure (+64) added to the size budget, so the budget can grow only by what the text work allowed. At round 1 this was 32 per key, which let a shared `/Font` dictionary holding a large value be copied for every box uncounted (stage 2, security: 1.66 MB file, 16.7 s, 2.38 GB, qpdf exit 2).
8. **The width table's header is a legal comment** (`/*! … */`), which the build keeps, so the shipped engine file carries Adobe's notices and paragraph too; `check:worker` requires them there. Without it the minifier dropped them.
9. **The several-line line-break rule needed no new code:** a current value holding LF or CR was already refused by the shared value check, so such a box is left with "This field cannot be filled here.", as decision 2 asks.
11. **The right edge (stage 2, UX).** A one-line answer ends two border widths from the right (`/BS /W`, else `/Border`'s third number, a border under 1 pt counted as 1, a width that is not a number from 0 to 100 counted as 1), so 2 pt by default, and an answer wider than the room starts at that inset; the automatic size's width limit uses the same room. At round 1 the inset was qpdf's 1 pt, which put a right-aligned answer against a 1 pt frame.
12. **Corners within ±14,400 (stage 2, code and security, one bound).** A `/Rect` or `/BBox` with any coordinate outside ±14,400 leaves the box (`cannot-check`); at round 1 only the width and height were held, and a `/BBox` at 1e16 was listed fillable and then failed the whole job in the number writer, whose sentence now reads "A drawing held a number it cannot write."
13. **Marked content beside the part is doubt, in both drawing checks (stage 2, privacy and security).** In this tool's check and in qpdf's (`drawingTextPart`), the only marked content allowed is the one `/Tx BMC … EMC`, at the top level: any other `BMC`, any `BDC` (which can carry `/ActualText` holding the old value, or name a `/Properties` resource), an `EMC` with operands and a `BMC` without exactly one name leave the field. This changes shipped behaviour for fields qpdf draws whose drawing has other marked content (none in the fixtures or the five real forms; the counts and every fixture job are unchanged). A `/Q` other than 0, 1 or 2 leaving the field as `cannot-check` (departure 4) is chosen for the same reason, any doubt, and changes that field's words from "cannot fill this kind of field yet" to "cannot be filled here".
14. **`fontPlace` returns the dictionary it found** and a test holds it equal to `fieldFont` over 108 crafted cases (where the font is, whether a reference, a non-dictionary, a missing key, indirect resources and `/DR`); `DrawnWidget` carries that dictionary, so no cast is needed.
15. **`budgetFor` takes the drawn count and added bytes as required fields.**
10. The new keyboard e2e test sits in the same describe block as the existing keyboard test. `uniform-requests.spec.ts` gained one input (`boxes`: `fill-kinds.pdf` with the centred, letter and several-line boxes typed) with the same request set.

### Stage 2 round 1, re-measured

The five real forms: still 257 of 270 text boxes fillable; against poppler across at most 0.83 pt, down at most 2.80 pt, the same nine words wrapping one word earlier; every fixture read and job as before (only `fill-kinds.pdf`'s read differs from `main`). Comparison images regenerated (`fill-kinds-boxes-compare.png` committed; the real forms' in the scratch folder).

## Migration Plan

None: rebuild and redeploy. Rollback is reverting the pull request; filled files already downloaded stay valid PDFs either way.

## Open Questions

None that change the plan. The build may start now by the owner's "Yes, build it now" (2 Dec 2026). The owner questions in `proposal.md` all have defaults this design builds to.

## Left for later

- `fontPlace` in `fill-pdf-form.ts` repeats `fieldFont`'s lookup (held equal by a test); `fix-flatten-font-lookup` must change both, or give `fieldFont` a way to say where it found the font and delete `fontPlace`.
- Found at stage 2, not changed: the same many-boxes shape with `/Q 0` (qpdf draws each box) already peaks about 2.0 GB and exits 2 on the shipped path (5.1 s on the 1.66 MB file), for `fix-field-drawing-reads`.

- List boxes (owner question 1); centred and right-aligned drop-downs (drawn by qpdf at the left, as on `main`); typing line breaks in several-line boxes (decision 11); a sentence when an answer was cut (owner question 2).
- Flatten PDF drawing these kinds (after `fix-flatten-font-lookup`), moving the `/Tx` editing and the drawing checks into a shared engine file beside `text-box.ts` (decision 9).
- One shared WinAnsi code-to-character table exported from `option-values.ts`, when a second engine needs codes; until then `text-box.ts` holds its own, and the test holding it equal to `characterRules['standard-font']` stays.
- qpdf's one-line boxes at automatic size (11 pt, never shrunk) could use decision 4's size; and their drawing rule could accept a drawing with no `/Tx` part that shows nothing (decision 5). Both change shipped output, so they are not done here.

- From the stage 2 round 2 code review (suggestions, not taken before merge): `insetOf` does not resolve an indirect `/BS` or `/W` (falls back to `/Border` or 2 pt, the safe direction, cosmetic only); `resourcesFor`'s `fromDr` branch makes one shallow copy of the source and font dictionaries before `copyCost` counts it (bounded: only a few copies happen before `OutputLimit`).
- From stage 2 security: many drawings sharing one large `/Font` dictionary make qpdf's own drawing call peak at about 1.75 GB in Node on a 1.6 MB crafted form (shipped path, `/Q 0`); the box drawing adds about 5%. For `fix-field-drawing-reads` or a separate lower budget for copied resource values.
