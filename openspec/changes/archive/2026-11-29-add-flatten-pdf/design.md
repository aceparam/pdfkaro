# Design

## Context

See `proposal.md` for why. Flatten PDF is the fifth browser row of "Make smaller and fix". `SPEC.md` gives only its catalogue row; its scope is the owner's (CLAUDE.md: Owner decisions, 28 and 29 Nov 2026): forms and drawn comments flattened as printed, links kept, layers, attachments and transparency left; fields qpdf would draw wrongly turned away; comments with no drawing kept with their words and author; signature data removed, keeping only the look.

What is already in the repo and is reused:

- `plainCopy` (`plain.ts`): the input decrypted, with no object streams, so a qpdf JSON update reaches every object; page tools drop passwords (owner, 13 Nov 2026).
- `readPages(tools, plain, { objects: true })` (`pages.ts`): every page in order with its dictionary, and every object's dictionary without stream data, within the shared 64 MB JSON caps; `writePageUpdate` and `PlainSource` (the plain copy let go once qpdf holds it).
- `opening`, `entryText`, `passwordArgsFor`, `callWithArgumentFile` (`qpdf-json.ts`); `cappedWrite`, `oneFileLimit`, `OutputLimit`, `finished`, `qpdfFrom` (`qpdf.ts`); `readPdf` (`inspect.ts`).
- `characterRules['standard-font']` (`src/widget/option-values.ts`), already read by Watermark's and Sign PDF's engines (its own built file, `option-values-*.js`).
- The widget's `unsupported` outcome with a tool's `unsupportedAdvice`, and `noSmaller` words.

Not used: `content.ts` (no drawing instructions are read or edited), `rewrite`, `stamp.ts`, pdf-lib, PDF.js in the job.

## Goals / Non-Goals

**Goals:**

- Draw form fields and drawn comments into the page as a reader prints them, and remove them, with no new dependency (CLAUDE.md: Owner decisions, 28 Nov 2026).
- Never give a file that differs from what the visitor's reader showed in a way the visitor did not ask for: no `?` for letters, no visible password, no dead link, no lost attached file, no hidden layer drawn outside its layer.
- Leave nothing behind that holds what was removed: no field, widget, signature data, removed comment, popup or tag pointer, wherever it was pointed to from (owner, 29 Nov 2026).
- Bounded time and memory on hostile files, every walk linear, every bound counted before qpdf or an update is asked to do the work.

**Non-Goals:**

- Drawing fields qpdf cannot draw, layers, transparency (CLAUDE.md: Owner decisions, 28 Nov 2026); tagging drawn values (owner question 7); filling forms.
- Removing text under drawn marks: drawing a mark hides nothing, and the page says so.

## Measurements

Made on 28 Nov 2026 in a separate worktree with its own `npm ci`, in Node 22.23.4, with our qpdf build through `createQpdf`, rendering with poppler's `pdftoppm` and reading text with `pdftotext`. The crafted inputs were made with `@cantoo/pdf-lib` by scripts kept out of the repo; tasks 3.1 and 3.2 rebuild them as fixtures and unit tests. "print+gen" is `--flatten-annotations=print --generate-appearances`.

### qpdf on the shared fixtures

| Fixture | Before | qpdf print+gen | This plan |
| --- | --- | --- | --- |
| `form.pdf` | 2 fields with drawing | both drawn, form removed, "Sample text" searchable, check passes | new file |
| `tagged.pdf` | 2 fields with drawing, a note and a link with none, tags | fields drawn; note and link kept; the tag `/Form` still points (OBJR) to the removed widget, which keeps its field and the value `SECRET-TAGGED-VALUE` in the file; drawn values not tagged | new file; the pointer taken out, so the field leaves the file (decision 6) |
| `rich.pdf` | a link with no drawing | unchanged | no new file |
| `text.pdf`, `pages-500.pdf`, `scanned.pdf`, `mixed.pdf`, `images.pdf`, `grey-only.pdf`, `multilingual.pdf`, `chinese-unembedded.pdf`, every `compress-*.pdf` | no annotation or field | unchanged, check passes | no new file |
| `password.pdf` (with password), `restricted.pdf` | none | unchanged | no new file |
| `warning.pdf` | none | exit 3 (its known warnings) | no new file |
| `damaged-xref.pdf`, `damaged-cut.pdf` | | exit 2 | damaged notice with the Repair link |
| `not-a-pdf.pdf` | | exit 2 | refused as not a PDF |

### qpdf on crafted files

| File | What qpdf did | Problem | This plan |
| --- | --- | --- | --- |
| 11 annotations: highlight, square, stamp (drawn, print); square hidden; square invisible; square print-only (NoView); square with no print flag; note and free text with no drawing; link with no drawing; link with drawing | `all`: draws every one with a drawing except hidden and invisible, including the NoView one; `print`: also drops the one with no print flag; `screen`: draws the no-print one, drops NoView. Every annotation with a drawing is removed, drawn or not. Note, free text and link with no drawing kept | **link with a drawing flattened, so it no longer works** | set links aside (decision 4); `print` (decision 2) |
| fields with drawing (pdf-lib: text, accented text, several lines, drop-down, list, check box, radio) | all drawn exactly, form removed | none | drawn |
| the same with drawing removed, `/NeedAppearances` true, Helvetica in `/DR` | without `--generate-appearances`: **no field flattened** (exit 3, "document does not have updated appearance streams"); with it: drawn, list box drawn with its selection, drop-down drawn | none for these | drawn |
| `/NeedAppearances` true, values "Zażółć Ğ ő", Hindi, Telugu, Arabic, Chinese | exit 0, drawn as `Za?ó?? ? ?` and `??????` | **letters lost silently** | turned away (decision 3) |
| a field whose own drawing shows "APTEXT" and whose value is "VALTEXT" | `/NeedAppearances` true: redrawn from the value; absent: its own drawing kept | with `/NeedAppearances` true a good drawing (Hindi in an embedded font) is **replaced and lost** | decision 3 applies to every field qpdf would redraw |
| `/NeedAppearances` true: several lines, centred, right-aligned, comb, password, auto size, red, a long value | lines joined; centred and right-aligned drawn left; comb drawn plain; **password drawn in clear**; auto size and colour right; long value cut at the box (its whole text still in the drawing) | layout lost; **password shown** | turned away (decision 3); a long one-line value is drawn as readers draw it, cut at the box |
| `/NeedAppearances` true, `/DA` font missing from `/DR` (pdf-lib with drawing removed) | text drawn with no font, so **nothing shows**; check box and radio with no drawing: "unable to set the value", **left on the page as widgets after the form is removed** | values lost; stray widgets | turned away when on (decision 3); stray widgets removed (decision 6) |
| signature field with a drawing; empty one with none; `/SigFlags 3` | the drawn one drawn and removed; **the empty one left as a stray widget**; `/SigFlags` gone with the form | stray widget | removed (decision 6) |
| a note with an icon and a popup, a file-attachment annotation, a square in a layer that is off | note icon drawn and removed, **its popup left pointing to it, so its comment text stays in the file**; attachment icon drawn and **its attached file dropped**; **the square drawn with no layer, so it shows** | comment text kept; file lost; hidden shown | popups removed with their note, attachments set aside (decision 4); the layer carried onto a wrapper form (decision 5); measured with `/OC` on the drawing: hidden in poppler |
| a JSON update and `--flatten-annotations` in one call | the update is applied before flattening (a highlight hidden by the update was not drawn) | | one call for both (decision 7) |
| a page with optional content (`/OCProperties`) and no annotations | unchanged | | layers kept |

### Time and memory (Node, one qpdf call, `--object-streams=generate`)

| File | Plain rewrite | print+gen |
| --- | --- | --- |
| `pages-500.pdf` | 58 ms | 50 ms |
| `compress-json-bomb.pdf` (5,000 strings of 14,000 characters) | 4.9 s | 3.9 s |
| 120,000 pages (`make-many-pages.mjs`, 16.6 MB) | 3.1 s, 266 MB | 3.0 s, 272 MB |
| 110 MB attachment file (`make-large.mjs`) | 0.29 s, 655 MB | 0.29 s, 986 MB |
| 2,000 pages × 100 annotations sharing one drawing (5.8 MB) | 3.5 s | 7.3 s |
| one page of N annotations with a drawing | | N = 5,000: 4.2 s; 10,000: 17.5 s |
| one page of N fields, `/NeedAppearances` | | N = 2,500: 1.2 s; 5,000: 5.1 s; 10,000: 22.6 s; 20,000: 99 s |
| one page of N fields with drawing | | N = 10,000: 21.7 s; 20,000: 95 s |
| 20,000 fields, 100 a page | | 2.6 s |
| 100,000 fields, 1,000 a page (`/NeedAppearances`) | gen only 11.4 s | 25.8 s, 618 MB, 26.5 MB out |
| one page of 10,000 fields, gen only | | 1.1 s |

Flattening costs about what a rewrite costs, except that time grows with the square of the `/Annots` entries on one page (about 1.9 × 10⁻⁷ s × N² a page), whatever their kind; drawing fields is linear (about 0.11 ms a field). Generated drawings make the output larger (100,000 fields: 26.5 MB from a file of about 8.6 MB).

### Measured by the stage 1 security review (29 Nov 2026, Node)

| Case | Result |
| --- | --- |
| a widget in field A's `/Kids` whose `/Parent` is B, a password field with a value | qpdf draws it, reading B: the value in clear |
| `/Fields []` and an orphan text widget, a password field with a value | qpdf draws it |
| one drawn square listed 5,000 times on one page (30 KB) | 4.7 s; 10,000 times: 20.3 s (entries count, not distinct annotations) |
| a list box with 100,000 `/Opt` entries shared by 1,000 widgets (1 MB) | 66 s |
| a 100 KB `/DA` shared by 1,000 widgets | 39 s and 100 MB of output, which compresses, so the size cap does not stop it |
| a long value shared by 100,000 widgets | about 3.2 GB of drawing |
| 500,000 links in one list shared by 120,000 pages | 6 × 10¹⁰ steps for a set-aside written page by page |

Each is answered in decisions 3, 4 and 8, with a test.

## Decisions

### 1. The approach: qpdf's flattening, with our steps before and after

**Chosen (A):** one qpdf call does the flattening and field drawing (`--flatten-annotations=print --generate-appearances`), after a JSON update in the same call that sets aside what must be kept and puts layers on wrappers; a second update cleans up, with the final write and check. Every problem in "Measurements" is answered by a step of ours or by turning the file away. No finding of the stage 1 review makes this route unworkable: each is a check we can make from dictionaries before qpdf runs, or a clean-up after it.

**Alternatives:**

- **(B) Our own flattening** through `readPages` and a page update appended to `/Contents` (as `stamp.ts` places its layers): linear time, could tag drawn values (owner question 7). But it must reproduce the appearance-placing algorithm (`/Rect`, `/BBox`, `/Matrix`, `/AS`, NoRotate, NoZoom) that qpdf already does, and field drawing would still be qpdf's or pdf-lib's. Kept as the way to answer question 7 later, in its own change.
- **(C) pdf-lib's `form.flatten()`**: pdf-lib would read visitors' files outside Repair's guards, flattens fields only, and has the same Western European limit.
- **qpdf alone**: rejected by every problem in the crafted-files table.

### 2. As printed

`--flatten-annotations=print` (CLAUDE.md: Owner decisions, 28 Nov 2026, "as printed"): what prints is drawn, what does not print is removed; a mark set to print but not to show on screen (NoView) is drawn and becomes visible on screen, and the page says so.

### 3. The plan, and widgets that cannot be drawn

The plan is one pure function over `readPages(…, { objects: true })`'s pages, objects and trailer, used at read time (`inspect`) and in the job. The widget part is its own self-contained pure function in `src/engines/fields.ts` (`readWidgets(pages, resolve, acroForm)`), with no qpdf or tool knowledge, so Fill a form can reuse it (CLAUDE.md: Owner decisions, 28 Nov 2026, "Turn it away").

- **Catalog:** found only through the trailer's `/Root` (never by scanning for `/Type /Catalog`), before and after flattening; `/AcroForm`, `/StructTreeRoot`, `/Perms` and `/DSS` are read from it.
- **Entries per page:** each page's `/Annots` resolved (array or reference) and read entry by entry. Every entry counts: repeats of one annotation, popups and entries that are not dictionaries. An entry is either set aside (decision 4) or left for the flattening call; the two are counted against their bounds (decision 8) as they are read, and reading stops as soon as one is passed.
- **Kinds:** flattened (`Widget`, `Highlight`, `Underline`, `Squiggly`, `StrikeOut`, `Caret`, `Text`, `FreeText`, `Line`, `Square`, `Circle`, `Polygon`, `PolyLine`, `Ink`, `Stamp`, `Watermark`) or set aside (everything else, including `Link`, `FileAttachment`, `Redact`, `Sound`, `Movie`, `Screen`, `RichMedia`, `3D` and unknown names). A non-widget of a flattened kind with no `/AP /N` is left on `/Annots` (qpdf keeps it, measured) and keeps its words and author (owner, 29 Nov 2026); it does not count as something to flatten. `Popup` entries follow their parent.
- **Something to flatten:** a widget on any page, or a non-widget of a flattened kind with a drawing. Otherwise the job gives no file.
- **Which widgets qpdf draws itself:** qpdf draws every text and choice widget on every page's `/Annots`, reading its settings up the widget's own `/Parent` chain (measured by the security review), when `/AcroForm /NeedAppearances` is true. When it is not, and a text or choice widget with a value has no `/AP /N`, the first update sets `/NeedAppearances` true and every text and choice widget counts as drawn by qpdf.
- **The widget walk:** for each widget in every page's `/Annots`, its `/FT`, `/Ff`, `/V`, `/DA`, `/Q`, `/Opt`, `/MaxLen`, `/RV` and `/AA` are taken widget first, then up `/Parent` (visited set; depth 32), then `/AcroForm` for `/DA` and `/Q`; each node's result is memoised, so shared parents are read once. A widget not reachable from `/AcroForm /Fields` (found by an iterative walk of `/Fields` and `/Kids`, each node once, depth 32), or with a looping or too-deep chain, is doubt.
- **Doubt for a widget qpdf will draw:**
  - a password field (`/Ff` bit 14), with a value or not;
  - `/Ff` not a whole number from 0 to 2³² − 1;
  - several lines (bit 13), comb (bit 25), `/Q` 1 or 2, `/RV`, or a format action (`/AA /F`);
  - a `/DA` over 256 bytes, or not exactly: numbers, one `/Name size Tf`, and at most one colour (`g`, `rg` or `k` with their numbers); anything else (`gs`, `Do`, `cm`, a second `Tf`, inline pictures, other operators) is doubt;
  - its font missing from `/AcroForm /DR /Font`, not `/Type1` or `/TrueType`, a `/Symbol` or `/ZapfDingbats` base font, or with an `/Encoding` other than absent, `/WinAnsiEncoding`, `/MacRomanEncoding` or `/StandardEncoding`, or with `/Differences`;
  - in the value or any `/Opt` entry (export and display strings, for drop-downs and list boxes alike): a character outside `characterRules['standard-font']`, or, for any font but `/WinAnsiEncoding`, outside printable ASCII (qpdf's tables for the others are checked in task 2.2, which may widen this only where exact);
  - text not decoded exactly as qpdf decodes it: a string qpdf's JSON gives as `b:` bytes, broken UTF-16 (an odd byte count after the mark, or unpaired surrogates);
  - a value or `/Opt` string over 32,767 characters.
- **Buttons:** a check box or radio widget whose state (`/AS`, else `/V` up the chain) is not `/Off` and is not a key of `/AP /N` is doubt; one that is off with no drawing is removed in the clean-up with nothing lost.
- **XFA:** `/AcroForm /XFA` with no widget on any page is doubt; a form with both is flattened from its widgets, and `/XFA` goes with the form.

Any doubt or bound turns the file away (`unsupported`) at read time, and the job runs the same plan on the plain copy and throws before writing. Conservative by design: any widget the plan cannot be sure of turns the whole file away.

### 4. Setting aside what is kept

qpdf flattens every annotation with a drawing on `/Annots` and has no switch to spare a kind. In the same call's JSON update each page with set-aside entries gets a private key, `/PDFkaroKept`, holding them in order, and `/Annots` holds only the rest; qpdf never reads the private key, so it writes those objects unchanged. The clean-up update puts them back at the end of `/Annots` and deletes the key. A page that already has that key has it deleted first. Pages sharing one `/Annots` array share one set-aside array and one rest array (one pair per distinct array, not per page), so a shared list is written once; the size of each update is estimated from the counts before it is built (decision 9).

### 5. Layers

An annotation with `/OC` always gets a small new form XObject (a wrapper), never a change to its own drawing stream, which may be shared: identity `/Matrix`, a `/BBox` equal to the original `/BBox` taken through the original `/Matrix` (so qpdf places it as it would have placed the original), content `/Fx Do` naming the original in its `/Resources`, and `/OC` set to the annotation's (or an optional-content membership dictionary `/AllOn` of both when the original has its own). The annotation's `/AP /N` (or the chosen state's entry) points at it. No stream data is read or copied; each wrapper is a few hundred bytes, counted against the size budget. Measured: `/OC` on the drawn form keeps it hidden in poppler; task 2.2 checks the wrapper draws pixel for pixel like the original and stays hidden in PDF.js; Acrobat, Chrome, Firefox and Preview are hand checks (issue #7), and the page makes no promise beyond "drawn in its layer".

### 6. Clean-up after flattening

qpdf renumbers objects, so the flattened file is read again (`readPages(…, { objects: true })`, with the trailer). Then one update:

- set-aside entries go back (decision 4);
- any `Widget` left on a page is removed from `/Annots`; any `Popup` whose `/Parent` is not a kept annotation is removed;
- `/AcroForm`, `/Perms` and `/DSS` are removed from the catalog (trailer `/Root`) by us, whatever qpdf did;
- every object in the re-read that has `/FT`, is a `/Widget`, has `/Type /Sig` or `/ByteRange`, is a removed annotation (it has `/Type /Annot` or an annotation `/Subtype` from the lists of decision 3, flattened, set-aside or `Popup`, never any other `/Subtype`: qpdf reuses `/Subtype /Form` drawing streams as the page's drawn objects; and it is on no page's `/Annots` and not set aside), or is a popup whose parent is not kept, is replaced by `null`; a kept set-aside annotation, and a popup with a kept parent, are never matched (one linear pass over the object map, any depth of reference), so a kept link's submit, reset or hide action, a reply's `/IRT` or `/RT`, a bookmark's action, `/OpenAction`, `/AA` or a tag that still points to one finds null, and the field names, values, signature data and drawn comments' words leave the file;
- in the structure tree (from trailer `/Root /StructTreeRoot`), each `/OBJR` kid whose `/Obj` is nulled is removed, by an iterative walk with a visited set; past depth 64 the walk stops, which is safe because the objects themselves are already null; an element left with no kids keeps its place but loses `/Alt`, `/ActualText` and `/E` (they described what was removed);
- `/ParentTree` entries are left; they point only to elements.

The update and the final write are one call through `writePageUpdate` (decision 7).

### 7. The engine (`src/engines/tools/flatten-pdf.ts`), memory, progress and qpdf instances

1. `plainCopy(tools, file, password)` (two instances); the input is not held after.
2. `readPages(tools, plain, { objects: true })` (one instance; the plain copy goes to qpdf through `PlainSource` and is let go once qpdf holds it); `plan`; doubt or bound → throw; nothing to flatten → `[]`.
3. One fresh qpdf: the first update (set-aside, wrappers, `/NeedAppearances` when decision 3 sets it, a planted private key deleted) and `--flatten-annotations=print --generate-appearances --object-streams=disable`, through `writePageUpdate` with its new options (extra qpdf options, the object-stream mode and whether to run `--check`; ride-along, byte-identical for today's callers, tested in `pages.test.ts`) at the budget of decision 9. This in-between write skips `--check`; the final write in step 5 always runs it. The first object map is let go before the second read.
4. `readPages` again on the flattened file (one instance).
5. One fresh qpdf: the clean-up update and the final write with `--object-streams=generate`, through `writePageUpdate`, which runs `--check`.

Six instances for a file with something to flatten, three with nothing (plain copy and read). (Superseded: seven and four, and five at read time for every file that can be read; see "As built: stage 2, round 3" 1.) At read time, `inspect` runs `readPdf` (one instance; a damaged file or one waiting for its password stops here), then `plainCopy` and `readPages` (three more), and `plan`: about four instances for a file that can be judged. Both counts are named under uniform requests (owner question 10). Task 3.4 measures read-time time-to-ready and peak memory on the 110 MB and 120,000-page files in Node and Chromium; if material, `inspect` judges the input in one instance with its password (`readPages` taking password arguments) instead of a plain copy, recorded here.

Progress: "Reading the file" through steps 1, 2 and 4; step 3's write fills 0 to 45%, step 5's 50 to 90%, the check moves it to 100%. `loads: { read: ['qpdf'], job: ['qpdf'] }`. Imports: `plain`, `pages`, `fields`, `qpdf`, `qpdf-json`, `inspect`, `src/widget/option-values`. Every thrown message is a fixed sentence holding nothing of the file; qpdf's printed text never goes into an `Error`.

### 8. Bounds

- **Flattening call:** at most 1,000 `/Annots` entries left on one page and 100,000 in all, every entry counted (repeats, popups, non-dictionaries). Inside the bounds the worst measured case is 100 pages of 1,000 fields, 25.8 s in Node.
- **Set aside:** at most 100,000 entries in all, counted per page as read (a shared list counts on every page that lists it); with one set-aside array per distinct `/Annots` array, the update holds each list once.
- **Field text work:** the sum over widgets qpdf will draw of `/DA` length + value length + number of `/Opt` entries × their mean length at most 32 MiB; `/Opt` entries summed over widgets at most 1,000,000; each `/DA` at most 256 bytes (decision 3). Checked at read time and again before writing.
- Dictionaries within `readPages`' caps (64 MB of JSON); over them the file is turned away at read time and the job fails as `engine`.
- Trees: `/Fields` and `/Parent` chains each node once, depth 32, memoised; structure tree each node once, depth 64; null pass once over the object map.

### 9. Size budget

For each write, `oneFileLimit(plain) + 2 KiB × (widgets qpdf draws) + 1 KiB × (flattened entries) + 512 B × (wrappers)`. Before building an update, its size is estimated from the counts (set-aside arrays, wrappers, `/Annots` rewrites, nulls); past the budget the job stops with `OutputLimit` (`output-limit`, the shared sentence) before the update is built. The field-text bound (decision 8) stops drawings that compress well before they are made.

### 10. The registry entry (words drafts for the owner's review)

After `repair-pdf`, group `smaller`, `runsIn: 'browser'`, phase 2, `accepts: ['application/pdf']`, related `compress-pdf`, `merge-pdf`, `sign-pdf`, `protect-pdf`, `repair-pdf`. Page: slug `flatten-pdf`, name "Flatten PDF", summary "Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited.", title "Flatten a PDF in your browser - PDFkaro", description "Make form fields and comments part of the page, so they can no longer be filled in or edited. The file stays on your device and is not uploaded." (under 155), heading "Flatten a PDF", sentence "Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited. Your file stays on your device."

Widget: the shared picker words; `actionLabel` "Flatten and download"; `writingLabel` "Writing the flattened file"; `doneHeading` "Your flattened file is ready"; `failedHeading` "The file was not flattened."; `tooFewFiles` "Choose a PDF file to flatten."; `outputSuffix` `flattened`; one file; `resultPages: 'input'`; `memoryAdvice` "Try on a computer."; `items: 'files'`, no item controls, one output;

- `unsupportedHeading` (decision 11): "cannot be flattened by this tool.";
- `unsupportedAdvice`: "It may have fields that cannot be drawn the way your PDF reader shows them yet. For example, fields with letters outside Western European ones, fields of several lines, centred text, or password fields. A page may also have too many comments, or the file may be too large to check. Open it in your PDF reader and print it to a new PDF instead.";
- `noSmaller`: heading "There is nothing to flatten in this file.", advice "No new file was made. It has no form fields, and no comments with a drawing of their own. This tool does not flatten links, bookmarks or attached files.";
- `resultNotes`: "Form fields and comments that have their own drawing are now part of the page, as they look when printed. The words written in those comments, other than what is drawn on the page, are not kept. Comments with no drawing of their own keep their words. Text under a drawn mark, such as a black box, and the hidden part of a long field value can still be found and copied. Redaction marks not yet applied are kept as marks, and nothing under them is removed." and "Links, attached files, bookmarks and the document's details are kept. In a file with accessibility tags, a screen reader may not read the drawn field values. A digital signature is removed; only its look is kept. The new file has no password and no restrictions, even if the file you chose had them."

Hub (`smaller`): description "Make a PDF smaller, grey, repaired or flattened, in your browser. The file stays on your device and is not uploaded." (116 characters); sentence "Tools that make a PDF file smaller, small enough for an upload limit or grey, repair a damaged one, or flatten its forms and comments." (`claimsDevice` stays true.)

### 11. Riding along: `unsupportedHeading`

The shared notice heading for `unsupported` is "<name> is saved in a way this tool cannot read.", not true of a file this tool reads but will not flatten. An optional word `unsupportedHeading` in `ToolWidgetWords` (`src/tools/registry.ts`), used by `unreadableNotice` in `failures.ts` when set; every other tool unchanged, tested. Named in the pull request.

### 12. Page text (`src/content/tools/flatten-pdf.md`)

250 to 500 words, marked as a draft: three how-to steps; "What does flattening do?" (drawn as printed, removed, searchable; print-only marks become visible on screen); "What is left as it is?" (links, attached files, layers, bookmarks, comments with no drawing with their words); "What happens to comments?" (drawn comments lose the words written in them, other than what is drawn on the page, so a free text comment's words stay visible and searchable; comments with no drawing keep theirs); "Does it hide what is under a black box?" (no: text under drawn marks, and the hidden part of a long field value, can still be found and copied; use Redact when it ships); "Why can my form not be flattened?" (the reasons in plain words, fonts for other scripts later, print to a new PDF from the reader as the thing to try); "Will it still work with a screen reader?"; "Is a signed form still signed?" (the signature is removed, only its look kept); the password sentence. "comments" throughout, "notes" only for sticky notes.

### 13. The Privacy page draft

A Flatten paragraph, marked as a draft, modelled on Crop PDF's: drawn values and marks become searchable page content, including the hidden part of a long field value; text under drawn marks stays and can be found and copied; comments with no drawing stay with their words and author; content in hidden layers stays; scripts, details, attachments, links and bookmarks stay; earlier saved versions inside the file are dropped. And beside the uniform-requests paragraphs: on Flatten PDF the number of requests for qpdf can tell GitHub whether a picked file was damaged or waiting for a password, and whether a job's file had anything to flatten; starting a job tells it the file was not turned away; nothing of the file is sent. Guarded in `privacy-page.test.ts`.

### 14. Fixtures (`make.mjs`, section 19)

- `flatten-kinds.pdf`: two pages (the second turned 90°) with `SECRET-` markers: the 11 annotations of the crafted table; a drawn note with a popup and a reply with no drawing (`/IRT`); a note with no drawing; a file-attachment annotation (`SECRET-ATTACHED`); a drawn square in a layer that is off; a link with its own drawing; a link with a hide action naming a field and one with a submit action naming fields; a drawn black square and an unapplied redaction mark over `SECRET-UNDER`; a text field with a long value whose end the box hides; a check box; a signed signature field with a drawing, signer name, reason and certificate bytes, `/Perms /DocMDP` and `/DSS`; an empty signature field; tags pointing at a field, the drawn note (with `/Alt`, `/ActualText`, `/E`) and the link.
- `flatten-cannot-draw.pdf`: `/NeedAppearances` true, Helvetica in `/DR`, fields named and valued with Hindi, Telugu, Arabic and Chinese and `SECRET-` markers.

Each other doubt and bound case (P1, P2, the repeats, shared lists, `/Opt` and `/DA` cases, 70-deep tags) is made in memory by `tests/unit/flatten-helpers.ts`.

## Effect on page weight and on when WebAssembly is fetched

The page is a tool page like the others, about 79 KB by gzip before a file is picked, unchanged by this tool except its words (weighed in task 9.2). No WebAssembly or engine is fetched before a pick; after it, the same read set as every qpdf tool. The job fetches `flatten-pdf-*.js` and shared chunks already built (`pages-*.js`, `option-values-*.js`); `fields.ts` is inlined into the engine's chunk unless a second importer appears; no new shared built file is expected (task 4.2).

## Threats considered

| Threat | Handling |
| --- | --- |
| Settings reached through a widget's own `/Parent`, or orphan widgets | every widget on every page judged up its own chain; unreachable from `/Fields`, looping or too deep is doubt (decision 3); tests P1, P2 |
| Password fields drawn in clear | every password field qpdf would draw is doubt, value or not |
| Letters replaced silently; undecodable text | doubt (decision 3); tests search the output for `?` where a value was |
| Hostile `/DA` (graphics state, pictures, a second font) | strict grammar, 256 bytes (decision 3) |
| Repeated `/Annots` entries; shared lists across pages | counted entry by entry, set-aside included, stopping at the bound (decisions 3, 4, 8) |
| Field text work (shared list boxes, long `/DA`, long values) | 32 MiB and 1,000,000-entry bounds before any drawing (decision 8) |
| Deep or looping trees | iterative walks, visited sets, depth limits, memoised `/Parent` results |
| Huge dictionaries | `readPages`' 64 MB caps |
| A hidden layer drawn outside it | wrappers carry `/OC` (decision 5) |
| Removed data kept through other references (actions, replies, bookmarks, tags, signature data) | catalog keys removed and every such object nulled (decision 6); tests |
| Our private key planted | deleted in the first update (decision 4) |
| Oversized output or updates | estimated before building; `cappedWrite` through `writePageUpdate` (decision 9) |
| Oversized file | no limit; the shared 100 MB and 20,000-page notices |
| Hostile file name or field text in messages | never passed to qpdf paths or into any message; fixed sentences only; unit test |
| Fonts and drawings inside appearances | not decoded by us; qpdf copies them; `qpdf --check` |
| Document scripts | left as they are; not run by this site |

## Tests

- `tests/unit/fields.test.ts`: the widget walk on its own: inheritance widget first, up `/Parent`, then `/AcroForm`; P1 and P2; unreachable, looping and 33-deep chains; memoised shared parents (a 20,000-widget form under one parent finishes linearly); `/Ff` edge values; each `/DA` grammar case; `b:` and broken UTF-16 strings; `/Opt` export and display strings checked.
- `tests/unit/flatten-pdf.test.ts`: `plan` on every case of decision 3 and 8 (bounds at 1,000 and 1,001 entries a page, 100,000 and 100,001 in all and set aside, repeats, popups and non-dictionaries counted, the 5,000-repeat square refused at read in under a second, 120,000 pages sharing 500 links refused before any update, the `/Opt`, `/DA` and text-work bounds); the engine on `form.pdf`, `tagged.pdf` (`SECRET-NOTE` present), `flatten-kinds.pdf` (drawn where expected by PDF.js pixels; kept kinds still annotations with their own drawing; the layered square hidden in PDF.js with `/OC` on its wrapper; no stray widget or popup; no tag pointer to a nulled object; emptied tag without `/Alt`, `/ActualText`, `/E`; no `/AcroForm`, `/Perms`, `/DSS`, `/ByteRange`; every drawn form object a page refers to still a stream; an attachment annotation's popup kept; `SECRET-UNDER` still found by text extraction; every other `SECRET-` marker absent unless expected to stay); `flatten-cannot-draw.pdf` and every in-memory doubt case refused by `inspect` and by `run`; every other fixture giving `[]` or its shared failure; output passes `qpdf --check` with no password or restrictions; size budget refused before an update on a crafted file; a planted `/PDFkaroKept` removed; no thrown message holds a field name or value, comment, password or file name (as `resize-pdf.test.ts` does).
- `tests/unit/pages.test.ts`: the trailer from `readPages`; `writePageUpdate`'s new options, and byte-identical output for today's callers.
- The multilingual file: `[]`, and a copy with a drawn highlight added flattened with every page's text unchanged.
- `engine-loads` shard: `flatten-pdf` asks for `qpdf` only, reading and in the job, over every fixture.
- `tests/e2e/flatten-pdf.spec.ts` at 360 and 1280: every state of the spec; the no-upload test with `qz7form.pdf`, `qz7away.pdf` and `qz7plain.pdf`; `uniform-requests.spec.ts` with a damaged and a password pick; `performance.spec.ts`.

## Risks / Trade-offs

- [The doubt rule turns away forms a reader would flatten well, now including every password field] → conservative by design (owner, 28 Nov 2026); the page names printing to a new PDF as the thing to try.
- [qpdf's drawing of a field differs from a reader's in details (no border or background from `/MK`, padding)] → measured: values in place, no border. Named in the hand checks; the owner's text review may add a sentence.
- [Drawn values are untagged] → owner question 7; alternative B later.
- [`/OC` on a form XObject: poppler and, by test, PDF.js honour it; other readers unchecked] → hand checks (issue #7); no promise on the page beyond "drawn in its layer".
- [Text under drawn marks stays] → said on the page, in a result note and in the Privacy draft; Redact is its own tool.
- [Nulling objects others still point to] → readers treat null as absent; `qpdf --check` passes on the null references (task 2.2 checks with a kept link's submit action and a reply's `/IRT`).
- [Six qpdf instances in a job, four at read time] → each costs about a rewrite; task 3.4 measures and may move `inspect` to one instance.

## As built (29 Nov 2026)

Built as decided, with these departures and findings, each tested:

1. **Field names in actions.** Nulling field objects (decision 6) does not reach a field named by a string: a kept link's hide action (`/T`) and a submit, reset or import action's `/Fields` list of names. The clean-up now also removes `/T` and `/Fields` from every action of those four kinds, in one walk over every kept value (each nested value once). Found by `flatten-kinds.pdf`; tested there and with a bookmark's reset action.
2. **Text qpdf cannot decode.** qpdf's JSON gives a string it cannot read as text as `b:` bytes, and decodes broken UTF-16 (an odd byte, an unpaired surrogate) as it draws it, dropping what it cannot read. The plan reads values only from qpdf's JSON, so it judges exactly what qpdf draws: `b:` strings are doubt; broken UTF-16 is not, as qpdf's drawing is its own decoding.
3. **qpdf's other character tables, measured** (task 2.2): with no `/Encoding` or `/StandardEncoding`, qpdf draws `'` and `` ` `` as ’ and ‘ and every letter outside ASCII as `?`; with `/MacRomanEncoding`, accents draw but € becomes `?`. The rule is kept: the shared set for `/WinAnsiEncoding` (exact on every character tried), printable ASCII without `'` and `` ` `` for the others. Not widened for MacRoman, as its table was not checked character by character.
4. **Layers.** A wrapper always carries `/OC` (decision 5). When the drawing already has an `/OC` of its own that differs, an `/OCMD` with `/AllOn` of both is written only when both are optional-content groups; otherwise the file is turned away. A widget in a layer is turned away when qpdf would draw fields again (its new drawing would lose the wrapper). PDF.js keeps the layered square hidden (tested); other readers are hand checks.
5. **Update size.** Each update is written to qpdf's memory in pieces, each counted against the budget before it goes in (`updateWriter`), so an update past the budget stops with `OutputLimit` before qpdf runs, without a separate estimate.
6. **The in-between write skips `--check`** (`writePageUpdate`'s new `check: false`); the final write runs it. On the field-heavy file the final check takes 6.2 s of a 65.7 s job.
7. **Memory.** Each qpdf now lives only inside its step (`flattenStep`, `cleanUpStep`), so its memory is let go before the next is made: the 110 MB form's Node peak went from 1.22–1.55 GB to 1.21–1.23 GB over three runs each. Both that file and the field-heavy worst case inside the bounds (100 pages of 1,000 fields: 1.32 GB) pass the Node ceiling of 1.19 GB (the runner's own 0.23 GB included); in Chromium they peak 0.92 and 0.71 GB over the baseline, under its 1.36 GB ceiling. New owner question 11. These figures are superseded: measured the shared way, nothing is over a ceiling (see "As built: stage 2" 12).
8. **Time.** The field-heavy worst case takes 65.7 s in Node and 40.7 s in Chromium (owner question 5). Reading the 120,000-page file takes 15.3 s in Node and 8.9 s in Chromium before the main button; not changed to judge the input in one instance with its password, as `readPages` reads only a plain copy and taking passwords would be a shared change (estimated saving: the plain copy's share, about a third). Left for later.
9. **Uniform requests.** No real file is read as ready and then fails in the job, as the read runs the job's own plan, so `/flatten-pdf` has no failing-job row (spec scenario updated); the failure paths are covered by the end-to-end test's stand-in engine.
10. **A file whose dictionaries pass the 64 MB cap** (`compress-json-bomb.pdf`) is turned away after about 14 s with the tool's one sentence, which names fields and comments though the cause is the file's size (owner question 6).
11. **Fixtures.** `flatten-kinds.pdf`'s drawings carry their own `/Resources`, as real ones do; without them Grayscale PDF (which leaves a stream with no resources of its own, as its page says) left them in colour. The new fixtures are added to every tool's fixture lists with their observed outcomes; Protect's test compares a signature field's value as a reference rather than by its object number, which qpdf renumbers.
12. **The timing test** picks its 4.9 MB file from disk: handing Playwright the bytes decodes them inside the page in one long task (474 ms) of Playwright's own. Five runs in five passed.
13. **Built files and weight:** `flatten-pdf-*.js` 15,566 bytes (6,125 by gzip); `fields.ts` inlined into it; no new shared file. `/flatten-pdf` weighs 79.0 KB; at most 2,056.9 KB is fetched after a pick on any page (was 2,050.9 KB).
14. **The row of a turned-away file.** The screenshots showed the file's row still saying the shared "Saved in a way this tool cannot read" under the tool's own heading. The `unsupportedHeading` rider now also gives the row its words ("Cannot be flattened by this tool"), in `ToolWorkspace`; every other tool unchanged. Tested in the end-to-end test; `uniform-requests.spec.ts` now also takes those words as a pick's outcome (its full run failed on `/flatten-pdf` until it did).
15. **Stop condition (task 2.4):** not reached. Every problem in the measurement tables and every hostile case of the threats table is answered, with every fixture, the multilingual file and the 20,000- and 120,000-page files passing; no bound was loosened.

## As built: stage 2 review (29 Nov 2026)

Each fix below was written as a failing test first (`tests/unit/flatten-stage2.test.ts`), shown failing against the engine before it.

1. **Resource names (security 1).** qpdf names each drawn form by scanning every name in the page's resources, and copies a shared `/XObject` dictionary onto each flattened page. The plan counts the names of each resources dictionary once (keys of every sub-dictionary) and, for every page with entries left for flattening, adds the names to a sum held to 1,000,000 (`resourceNames`) and entries × names to a sum held to 20,000,000 (`nameWork`), before the first update. At the bounds, in Node: one page of 1,000 squares and 20,000 names 7.9 s; 50 pages sharing 20,000 names 13.7 s from 276 KB; 50 pages each with 20,000 names of its own 23.6 s from 13.7 MB. One past each is turned away.
2. **Radio groups (security 2).** When fields are drawn, qpdf walks a button's whole group each time it sets that button's state. Each widget entry adds its parent's `/Kids` length to a sum held to 20,000,000 (`radioWork`). At the bound (1,000 entries of a group of 20,000): 7.2 s from 127 KB.
3. **Field drawings qpdf replaces (security 3).** When fields are drawn, qpdf reads each redrawn text or choice field's existing drawing, decoded. Its most unpacked size (`/Length` unfiltered, `/Length` × 1,032 for a lone Flate) counts into the 32 MiB text work; any other filter left by the plain copy, a drawing that is not a stream, or one with no number for its length turns the file away. A drawing just under the bound (31,663 bytes unpacking to 32.5 MB): 8.8 s. The plain copy unpacks ASCII and LZW filters and packs them as Flate, so those reach the rule as Flate.
4. **Out of memory at read time.** Both catches in `makeInspect` let an out-of-memory error through (as Remove a password and Sign PDF do).
5. **Turned-away words.** The heading is "<name> cannot be flattened by this tool.", the row "Cannot be flattened by this tool", and the advice names fields it cannot draw yet, too many comments on a page, or a file too large to check, so the words are true for every reason a file is turned away, including `compress-json-bomb.pdf` (one sentence family, the owner's "turn it away"). The job's own sentence matches.
6. **Redaction marks.** A result note, the page's answer and the Privacy draft say that redaction marks not yet applied are kept as marks and nothing under them is removed.
7. **Long arrays (security 4).** The action walk pushes array items one by one; a kept object with an array of 200,000 items no longer overflows the stack.
8. **A check box's shown state (security 5).** When fields are drawn, qpdf sets each button's `/AS` from its field's `/V`. A button whose `/V` (up the chain) would choose another state than its `/AS` turns the file away.
9. **Tags (privacy 2).** A pointer (`/OBJR`) stays only when its target is a kept annotation or a stream; a field node with no `/Type` and no `/S` that holds a string `/T` or a `/TU` (a parent field's name and tooltip) is nulled (round 2: only a text-string `/T` with `/Kids`, `/Parent` or `/TU` counts, so thread beads with no `/Type` stay; tested); any tag that lost a pointer loses `/Alt`, `/ActualText` and `/E`, even when it keeps other kids, so the result note's "the words … are not kept" holds. A tag's own descriptions of what it still holds may be lost with them (named here, not on the page).
10. **Progress.** The re-read before the last write shows as writing (45 to 50); the line no longer goes back to "Reading the file" during a job.
11. **Shared update writer.** `pageUpdateWriter(qpdf, max, limit)` is exported from `pages.ts` and used by Flatten PDF; the in-between write's option is named `intermediate: true` (it skips `--check`; the engine's last write always runs it).
12. **Memory, measured again the shared way** (Node's `process.resourceUsage().maxRSS` for the whole test process, the read and the job each in a process of its own, the file read from disk, qpdf loaded first on `text.pdf`): the field-heavy worst case (100 pages of 1,000 fields) read 7.9 s at 610 MB, job 48.6 s at 870 MB; the 110 MB form read 0.8 s at 979 MB, job 1.8 s at 1,182–1,185 MB over three runs, just under the 1.19 GB ceiling. The earlier 1.32 and 1.22 GB came from running the read and the job in one process while holding the input (As built 7); owner question 11 is reworded accordingly.
13. **Layers, tested in every branch:** an `/OCMD /AllOn` of the annotation's and the drawing's own layers (hidden when either is off, shown when both are on, in PDF.js); a state dictionary picked by `/AS`; a layer value that is not a plain group (turned away); a widget in a layer while fields are drawn (turned away). A hand check is added for an annotation whose own layer is on and whose drawing's layer is off.
14. **Weight after the fixes:** `flatten-pdf-*.js` 16,906 bytes (6,510 by gzip); `pages-*.js` 5,043 bytes; `/flatten-pdf` still 79.0 KB; at most 2,057.5 KB is fetched after a pick.
15. **Smaller fixes:** a choice field's `/V` array items are resolved before the plan decides to ask qpdf to draw fields; the first update checks the trailer's `/Root` is a reference; an engine test for a shared `/Annots` list with kept entries.

## As built: stage 2, round 2 (29 Nov 2026)

Each written as a failing test first (`tests/unit/flatten-stage2.test.ts`).

1. **Thread beads.** The field-node rule (stage 2, 9) counted a node with a reference for `/T`, so a thread bead with no `/Type` (whose `/T` points to its thread) was nulled and the thread cut. A field node now needs a text-string `/T` and one of `/Kids`, `/Parent` or `/TU`; a file with a drawn square, a kept link and such a bead keeps its thread whole.
2. **`/AcroForm /DR`.** qpdf copies `/DR` into the drawing of every widget it flattens, whether or not it draws the field. For each flattened page, widget entries × the names in `/DR` (each sub-dictionary's keys, counted once) is added to the 20,000,000 name work. At the bound in Node: one push button listed 1,000 times with 20,000 fonts in `/DR`, 8.7 s from 276 KB; the same list shared by 5 pages with 4,000 fonts, 7.6 s from 58 KB. One past each is turned away.
3. **Field drawings measured, not guessed (supersedes stage 2, 3).** Counting every redrawn field's Flate drawing at `/Length` × 1,032 turned away ordinary forms (600 one-line fields with ~90-byte drawings passed the 32 MiB text work on the guess alone). The plan still guesses first; when the guess passes the text work, it asks for those drawings to be measured (`measure`), and `measureDrawings` has qpdf decode them, 200 a batch on a fresh qpdf, into a JSON file in its memory capped at what the remaining budget takes as base64, so a bomb stops at the cap; the real decoded sizes then go into the plan made again. A drawing qpdf cannot decode, or a batch that cannot be measured, turns the file away. Read time with the measurement (Node): 600 ordinary fields 0.37 s, 1,000 fields 0.53 s; a drawing unpacking to the bound 0.79 s (job 9.6 s); one byte past 0.74 s, turned away; the 100 MB bomb 0.71 s, turned away before qpdf flattens anything. The measurement batches add qpdf instances that follow the file, as the other differences named under owner question 10. (Superseded by "As built: stage 2, round 3" 1: one call on one qpdf, started for every file.)
4. **Buttons qpdf would set to another state.** When fields are drawn, a check box (not radio) counts as on for any `/V` but `/Off`, showing its first state other than `/Off` in qpdf's order, and is turned away when its `/AS` differs; a radio group is set once per widget in page order, so widgets of one group must agree on `/V`, and each widget's `/AS` must be the state that one `/V` chooses.

## As built: stage 2, round 3 (29 Nov 2026)

Each written as a failing test first (`tests/unit/flatten-stage2.test.ts`, "round 3").

1. **Field drawings measured in one call, on one qpdf started for every file.** Round 2's measurement started a fresh qpdf for each 200 drawings, and each read the whole plain copy, so its time grew with the drawings times the file, and it ran at read time and again in the job. `measureDrawings` now names every drawing in one qpdf call (`--json-object` for each, through an argument file), the JSON file capped at the text work as base64 plus 1,024 bytes a drawing and 4 KiB; the drawings are distinct references from widget entries the plan already counted, so at most the 100,000 entries in all. `judgeFile` starts that qpdf for every file, measuring or not, flattened, with nothing to flatten or turned away, so the instance count does not follow the file's fields or comments: five at read time for every file that can be read (`readPdf`, `plainCopy`'s two, `readPages`, the judging), seven in a job with something to flatten and four with nothing (counted in Node). Before the fix, the 100,000-entry test (80,000 fields, the most the shared 64 MB reading caps let through, and 20,000 entries listed again) had not finished judging after 600 s; 20 pages of 1,000 ordinary redrawn fields read in 108 s and flattened in 119 s; the security review's 20,000 drawings beside 50 MB of padding took minutes. After, in Node: the 100,000-entry file judged in one instance, its test 16.3 s in all with building and reading the file; 20,000 drawings 1.6 s to judge with or without the padding; 5,000, 10,000 and 20,000 ordinary redrawn fields read in 1.0, 2.3 and 4.7 s and flattened in 3.0, 6.3 and 12.9 s, doubling with the file. Most of the 12.9 s job is qpdf's own flattening of 1,000 entries a page (about 0.5 s a page, the rate of the design's 100-page worst case), the accepted bound, so "a few seconds" for 20 pages is not reached; the test holds 20,000 fields to under seven times the 5,000-field times (linear is four, a square sixteen) and to 15 s read, 45 s read and job. Owner question 10 and the Privacy draft now say the count does not depend on how many fields or comments a file has, and name a file too large to check (the shared reading caps, already a read-time difference before this round).
2. **One drawing redrawn for many fields.** With `/NeedAppearances`, qpdf replaces a redrawn field's drawing once for each widget entry, and from about 200 entries sharing one drawing its WebAssembly fails at job time. A new bound, `sharedDrawing`: more than 50 widget entries (counted on every page that lists them) whose fields qpdf redraws over one drawing turn the file away before the job, with the tool's notice. 50 sharing one drawing still flatten; 51 are turned away; 200 are turned away at read time in 4 ms. No test-set file comes near it.

## Migration Plan

None: a new page. Rollback is removing the registry entry.

## Open Questions

None. (The one on qpdf's MacRoman and Standard tables was answered by measurement: "As built" 3.)

## Left for later

- The widget walk (`fields.ts`) is written for reuse by Fill a form, which should import it rather than copy it.
- `readPages` taking a password, so `inspect` judges the input in one qpdf instance instead of a plain copy (As built, 8).
- A read-time sentence naming why a file is turned away, including a file too large to judge (As built, 10; owner question 6).
- Stamp, Resize pages and Grayscale PDF keep their own update writers; they can move onto `pageUpdateWriter` (stage 2, 11).
- `reachedFields` stops at depth 32 of the `/Fields` tree, so a widget deeper than that is turned away as not reached even when qpdf would draw it the same way; only crafted forms are that deep.
- Naming the reason a file is turned away, and "nothing to flatten" before the main button (a shared hold piece, owner question 6).
- Tagging drawn values (alternative B, owner question 7).
