# Design

## Context

- **Depends on `add-placement-contents`** (to be merged first): a placement with kinds, a contents list sent under `contentsKey`, `acceptedContents`, the chosen item's text field and the kind-aware words. This change only declares Edit PDF's words and rules and writes its engine.
- **The drawing step.** `stampPages(tools, source, steps)` in `src/engines/stamp.ts` reads every page with `readPages`, draws one pdf-lib layer per chosen page (`only`) on a page sized as shown (`PagePlace.width`, `height`, upright, origin bottom-left), turns each layer into a form XObject and appends `[q, own streams, Q, draw]` to the page's `/Contents` through one capped qpdf JSON update; pages not chosen get no entry. Add page numbers, Watermark and Sign PDF use it (entries 11, 13, 17).
- **Where a box is.** `acceptedPlacements` (five keys, whole hundredths of a point, from the top-left of the page as shown), then `fitPlace(place, layer)` and `placeToLayer(place, layer)` in `src/engines/places.ts`, which give pdf-lib's points from the bottom-left (`add-page-placement` decision 2). PDF.js's viewport and `pageBox` agree on every fixture within one hundredth (its every-fixture test), so the box the visitor sees is the box drawn.
- **Text rules.** `characterRules['standard-font']` (217 Western European characters, `add-text-option`); Watermark draws Helvetica Bold through `doc.embedFont(lib.StandardFonts.HelveticaBold)` once per run, which writes a standard-font dictionary with no font file.
- **Annotations are drawn above page content** by every reader (ISO 32000-1, 12.5.1), so nothing in a page's content stream, a whiteout included, can cover a link, a field or a note.

## Goals / Non-Goals

**Goals:**
- Five kinds drawn exactly where they were placed, on every page shape, turn and unit, through the shared drawing step, with nothing else in the file changed.
- An honest page about what whiteout does not do.
- Requests that depend on the tool only.

**Non-Goals:**
- Images (`add-edit-pdf-images`, after a shared per-item picture change); colours, fonts, sizes, fills, line widths; several lines of text; diagonal lines and other shapes; removing or changing the PDF's own content; real redaction.

## Decisions

### 1. The split (see proposal.md, "How the work is split")

Three pull requests: `add-placement-contents` (shared, harness only), `add-edit-pdf` (this, four of the owner's five kinds), `add-edit-pdf-images`. Why images last: each other kind is a few pdf-lib drawing calls over a box and needs no data but its words, while an image needs one picture per item, and the only picture option holds one picture beside the file (`State.pictures`, `PictureField`, `inspect-picture`). Per-item pictures change the page's file holding, the reading worker's picture reads (re-reads after Cancel, tokens per attempt, `add-picture-option`), the size budget's `sharedBytes` (several pictures) and the no-upload checks, which is a shared piece by `SPEC.md` "Build phases" rule 3, best planned once this page has shipped. Alternatives: one pull request for all five with the per-item picture riding along (rejected: rule 3, and a review of a shared file-holding change hidden inside a tool); images first (rejected: images alone would publish a page that cannot whiteout, the most asked-for kind, and still need the shared piece first). Owner question 1 asks whether to publish before images.

### 2. Registry entry and rules

```ts
// src/tools/registry.ts, after fill-pdf-form
{
  id: 'edit-pdf', group: 'edit', runsIn: 'browser', phase: 2, accepts: ['application/pdf'],
  related: ['sign-pdf', 'fill-pdf-form', 'watermark-pdf', 'add-page-numbers-to-pdf', 'flatten-pdf', 'compress-pdf'],
  pages: [{ slug: 'edit-pdf', name: 'Edit PDF', summary: 'Add text, boxes, lines, highlights or whiteout to a PDF.',
            title: 'Edit a PDF in your browser - PDFkaro', heading: 'Edit a PDF',
            description: 'Add text, boxes, lines, highlights and whiteout to the pages of a PDF. The file stays on your device and is not uploaded.',
            sentence: "Add text, boxes, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device." }],
  widget: { pickerLabel: 'Choose a PDF file', actionLabel: 'Edit and download', writingLabel: 'Writing the edited file',
            doneHeading: 'Your edited file is ready', failedHeading: 'The changes were not made.',
            tooFewFiles: 'Choose a PDF file to edit.', outputSuffix: 'edited', minFiles: 1, multiple: false,
            resultPages: 'input', memoryAdvice: 'Try on a computer, or with fewer items.', items: 'files',
            itemControls: false, outputs: 'one', options: [placement] },
}
// placement: key 'places', contentsKey 'items', label 'What to add to the pages', kindLabel 'What to add',
// itemName 'item', itemsName 'items', itemWithArticle 'an item', addLabel 'Add to this page',
// emptySentence 'Add something to a page first.', and the kinds below.

// src/widget/option-values.ts, optionPlacements
'edit-pdf': { places: { maxItems: 100, minSide: 6, initial: { width: 144, height: 24 }, keepShape: false, kinds: {
  text: { text: { maxLength: 200, characters: 'standard-font' } },
  rectangle: { initial: { width: 144, height: 72 } },
  line: { initial: { width: 144, height: 12 } },
  highlight: { initial: { width: 144, height: 16 } },
  whiteout: {},
} } }
```

- **Kinds** in the drop-down's order: Text ("text", "texts", "a text"; field "Words"), Rectangle, Line, Highlight, Whiteout ("whiteout", "whiteouts", "a whiteout"). Text first because it is the commonest edit and the first kind's field shows at once.
- **Limits** (agent's choice, owner question 10): 100 items keeps the placer's own work small on a slow phone (its 100-item timing test) and is far above an ordinary edit; 200 characters keeps one line readable on A4 (about 3 pt at full width at 200 characters, a hint to make several boxes); 6 points is the thinnest box a finger can still grab by its handle's 44 px target and the thinnest useful line box. The starting sizes give each kind a shape that suits it (a 2 by 1 rectangle, a thin line, a highlight one line of 12 pt text tall).
- **The hint** (draft): "Choose what to add and press Add to this page. Drag it into place, or tap the page to move the chosen item there. With a keyboard, press Tab to reach an item and use the arrow keys, or type where it goes in millimetres. Whiteout hides what is under it from view but does not remove it from the file."
- **Text field hint** (draft): "Up to 200 characters, on one line. Use letters from English and other Western European languages, numbers and common marks. The words are made as large as fits the box."

### 3. The engine: `src/engines/tools/edit-pdf.ts`

- `loads = { read: ['qpdf'], job: ['qpdf', 'pdflib'] }`, as Watermark; `inspect = inspectPdf`; thumbnails by PDF.js (required of a placement tool).
- **Before reading the file:** `places = acceptedPlacements('edit-pdf', 'places', options.places)`, then `items = acceptedContents('edit-pdf', 'places', options.items, places.length)`; either `undefined` throws `PlacementRefused`. Nothing typed goes into an error or a progress message.
- **Read:** `plainCopy(tools, file, passwordFrom(options))` gives `{ plain, pages }`; any `place.page > pages` throws `PlacementRefused` before `stampPages` (the page cannot do this, so only a crafted message reaches it).
- **Group by page:** a `Map<pageIndex, index[]>`, at most 100 entries; `only: (index) => byPage.has(index)`.
- **`prepare(doc, lib)`:** `doc.embedFont(lib.StandardFonts.Helvetica)` once per run of up to 2,000 chosen pages (no font file goes into the output).
- **`draw(page, area, index, font, lib)`:** for the page's items in kind order (whiteout, highlight, rectangle, line, text), then order added: `box = placeToLayer(fitPlace(place, area), area)` (a place that does not fit throws `PlacementRefused` before anything is written; drawing happens before the update is appended), then:
  - **whiteout:** `/Artifact BMC`, `drawRectangle({ x, y, width, height, color: rgb(1, 1, 1), borderWidth: 0 })`, `EMC`.
  - **highlight:** `/Artifact BMC`, `drawRectangle({ …, color: rgb(1, 0.92, 0.23), blendMode: BlendMode.Multiply, borderWidth: 0 })`, `EMC`. Multiply keeps black text black and turns white yellow, in every reader that supports blend modes (all four the Definition of done names). Alternative: 40% opacity yellow (rejected: greys the text under it). Alternative: a `/Highlight` annotation (rejected for now, owner question 7: needs `/QuadPoints`, an appearance stream, a page `/Annots` edit outside `stampPages` (shared `/Annots` arrays, `add-grayscale-pdf`'s lessons), and Flatten's and Fill's interplay; a drawn highlight behaves like every other kind).
  - **rectangle:** `/Artifact BMC`, `drawRectangle({ x: x + 0.75, y: y + 0.75, width: width − 1.5, height: height − 1.5, borderColor: rgb(0, 0, 0), borderWidth: 1.5 })` with no fill, so the whole stroke lies inside the box, `EMC`.
  - **line:** `/Artifact BMC`, along the longer side (width ≥ height: across at `y + height / 2`; else up and down at `x + width / 2`), from edge to edge of the box, `thickness: 1.5`, black, butt caps (pdf-lib's default), `EMC`.
  - **text:** `size = min(height / 1.156, width / font.widthOfTextAtSize(text, 1))`, where 1.156 is Helvetica's full height from its FontBBox (−225 to 931 thousandths), so no glyph, accents included, reaches outside the box; baseline `y + (height − 1.156 × size) / 2 + 0.225 × size`; `drawText(text, { x, y: baseline, size, font, color: rgb(0, 0, 0) })`. Not marked, not tagged (as Sign PDF's signature, owner question 9). The text was checked against the standard-font rule, so pdf-lib never draws "?" for a character. Numbers rounded to a thousandth of a point, as Watermark does.
- **Progress:** "Reading the file"; `onPage` as "Page N of M" over chosen pages, `writesAfter: true`; writing from 75% to 95%, then 100% after the check, as Watermark.
- **Why a fixed kind order** (owner question 8): a visitor who adds text and then a whiteout over it expects to see the text; with the order added the whiteout would hide it. Kind order makes the result independent of the order of adds, and is said in the questions below the tool.
- **What the file keeps:** everything `stampPages` keeps (page content untouched in place, `/Resources` and `/Contents` only), passwords and restrictions dropped by `plainCopy`, no saved versions.

### 4. No per-item choices in the first version

No colour, size, font, fill or line width (owner questions 3 to 6). Each would be a choice per item, which `add-placement-contents` deliberately does not offer (only a kind and a text). Offering them needs choices inside the chosen item's group, a further shared piece; the plainer page ships first. A text's size follows its box, so a visitor makes text larger by dragging the handle, which the preview shows.

### 5. Whiteout is not redaction

- **Where it is said:** the placement's hint (read with the group by screen readers, shown before any job), a result note, a question below the tool ("Does whiteout remove the text under it?"), the Privacy draft. No link to Redact, which is not published (as Sign PDF links no unpublished tool).
- **What is said:** whiteout hides what is under it from view; the text and pictures under it stay in the file; some programs can still find, copy or read aloud that text; links, form fields and notes are drawn above the page, so a whiteout does not cover them and a link under it still works. Crop PDF's words are the model (`src/pages/privacy.astro` line 48).
- **Tested:** the covered text read back by PDF.js; the page's own content streams byte for byte; the link on `rich.pdf` unchanged.

### 6. Privacy draft (carried forward from `add-page-placement`)

Draft sentences added to `src/pages/privacy.astro` (still `written: false`, `noindex`), each tied to code and a test in `tests/unit/privacy-page.test.ts`:
- Edit PDF asks where to put each item and the words of each text; they are used only by the page and the job's fresh tool worker; kept through Cancel, a failed job and "Go back to your file"; forgotten on "Choose another file", "Start again", removing or replacing the file, the file being read again, and leaving the page (the code's moments, `add-page-placement` decision 7, `add-placement-contents` decision 3).
- The larger picture of a page is drawn by the workers from the copy they keep open, shown through a temporary in-browser address forgotten when the page changes, the file goes or the page is left.
- "In tools that show every page of one file, the workers keep the file open…" (line 99) is widened to "In tools that show every page of one file, or one page large to place things on it, …", so the next sentence, "In the other tools, the workers keep nothing open…", stays true.
- Edit PDF joins the short list of tools that take typed text (line 134), by its registry name.
- A whiteout does not remove what it covers (as decision 5).

### 7. Hub words

The "Edit and sign" hub's `description` and `sentence` (`src/tools/registry.ts` lines 508–512) gain adding text and shapes, as drafts for the owner (entry 22, "a tool joining a group with a hub updates that group's words in its own change"): "Add page numbers, a watermark, a signature, text or shapes to a PDF, or fill in a form, in your browser. The file stays on your device and is not uploaded." (description, under 155 characters) and "Tools that add page numbers, a watermark, a signature, text or shapes to a PDF, or fill in its form." `claimsDevice` stays true: every tool in the group runs in the browser.

## Page weight and late loading

Base: `CLAUDE.md` entry 52 and `add-placement-contents`'s measured figures (recorded at task 0.1).

- **Before a pick:** `/edit-pdf` is a tool page whose island props carry the placement's words and five kinds (about 0.5 KB gzip), so about 80 to 81 KB (heaviest today `/sign-pdf` 80.6 KB), under the 100 KB budget; every other page unchanged within 0.05 KB, except the "Edit and sign" hub and the home page, which gain the new link and words (about 0.1 KB).
- **After a pick on `/edit-pdf`:** PDF.js's set, qpdf's read set, and the placer's code and styles (about 7 to 8 KB with `add-placement-contents`).
- **After a pick on every tool:** `option-values-*.js` (fetched by every tool, `ToolWorkspace` imports it statically) gains `acceptedPlacements`, `acceptedContents`, `layerHundredths` and `PlacementRefused`, which a published engine now imports (the bundler kept them in the workspace's chunk only while no published engine read them, `add-page-placement` departure 9): estimate +0.4 to +0.6 KB. Measured and named at task 2.4; if the bundler instead copies them into the engine's chunk, no other tool grows.
- **The job:** a fresh worker loads qpdf, pdf-lib and the engine; `edit-pdf-*.js` estimated 1.5 to 2.5 KB gzip, importing `stamp-*.js` (already its own built file) and `places.ts` (inlined while it has one published importer). No new built file is expected besides the engine; `check:worker` names it.
- **WebAssembly:** fetched at the pick for qpdf's read, as every PDF tool; nothing changes.

## Threats

- **A malicious PDF:** read by qpdf (`plainCopy`, `readPages`) and drawn by PDF.js for thumbnails and the preview within the thumbnail cap (entry 48); the engine draws only its own layer and changes `/Resources` and `/Contents` through the capped update (`sizeLimit`); a page whose content leaves an open `q` or a stray `Q` is wrapped as the stamp tools wrap it (the known exposure to an extra `Q`, entry 28, applies here as to Watermark).
- **A crafted job message:** places and contents checked by the shared checks before the file is read (sizes before contents, exact keys, safe integers, text lengths before cleaning); a page past the file's count and a place past a page's edge refused; at most 100 items, so the drawing loop is bounded.
- **An oversized file:** no fixed limit; the shared notices; 120,000 pages and 100 MB tested; only chosen pages are drawn, so a job's drawing work is bounded by 100 pages.
- **A hostile file name:** shown only as text by the shared row; not used by the engine.
- **Leaks:** the typed words are in the page's memory and the job message only; never in an error, progress message, box name, the address, storage or the console; the no-upload test uses them as secrets.
- **A visitor misled about whiteout:** decision 5.

## Tests

- **Unit, `tests/unit/edit-pdf.test.ts`** (Node, real qpdf and pdf-lib): every scenario of "What each kind draws", checked by reading the output's page content with the content reader and drawing it with PDF.js at 288 ppi (ink corners within one pixel of each box on `mixed.pdf`'s four pages; the yellow and white pixels; black text pixels kept under a highlight); text read back by PDF.js; the text size rule (the box's width and full height); kind order; untouched pages byte for byte against `plainCopy`; tags (`/Artifact` around shapes, text outside it); `rich.pdf`, `form.pdf`, `fill-kinds.pdf`, `tagged.pdf` kept; `password.pdf` and `restricted.pdf` without password or restrictions; a shared content stream kept; the crafted messages of "Places and words are checked by the engine" (refused before `plainCopy` is called, by spy); `qpdf --check` on every output; output-limit on a crafted file as the stamp tools test it.
- **Every fixture:** one item of each kind on page 1 and a text on the last page, on every file in `tests/fixtures/`, with the outcome recorded in `tests/fixtures/README.md` (an output, or the damaged, password or not-a-PDF message); the page-stream check (`pageStreams` in `stamp-helpers.ts`) in the loop, as for Protect, Add page numbers and Watermark; `multilingual.pdf` added to `tests/unit/multilingual.test.ts`'s tools that give a PDF; `engine-loads` shards include the new engine.
- **Large files:** the 120,000-page file with a text on its last page, and the generated 100 MB file with a whiteout on page 1, time and peak memory recorded in Node and Chromium against the shared ceilings.
- **End to end, `tests/e2e/edit-pdf.spec.ts`** (phone and desktop): every scenario above that a browser shows: page, one file, reading, kinds, typing and holds, a job with every kind, result name and notes, Cancel and "Go back to your file" keeping items and words, "Start again", password, damaged with the Repair link, a wrong-kind pick, the large-file notices (desktop), keyboard-only and screen reader names; the download checked with qpdf and its pages drawn. These are the first published browser tests of the placement and its kinds.
- **No upload,** in the same spec, as "Nothing is uploaded" says, with the shared `watch`, `headersRead`, `violations` and `expectNothingStored`.
- **Uniform requests:** `/edit-pdf` added to `tests/e2e/uniform-requests.spec.ts` with the ordinary, damaged, protected and wrong-kind picks, and two jobs with different items; file lists in `tests/e2e/tool-files.ts`.
- **Performance:** in the `performance` project at CPU ×4: dragging a box for two seconds and typing 200 characters on a page with 100 items, no own task over 100 ms.
- **Content Security Policy:** the shared fixture fails on any violation; the page passes `check:csp`.
- **Screenshots** (`.github/pr-screenshots/add-edit-pdf/`, 360px and 1280px): `edit-empty`, `edit-read` (placement shown, "Text" chosen), `edit-text` (a text with words, chosen), `edit-several` (whiteout, text, highlight and line on one page), `edit-hold` (the main button waiting for words), `edit-working`, `edit-result` (with the notes), `edit-password`, `edit-damaged`, `edit-failed`, `edit-dark`, `edit-200-percent`, and the downloaded file's page drawn.

## Risks / Trade-offs

- **[A visitor uses whiteout to hide private text and shares the file]** → Said before the job, in the result, below the tool and on the Privacy draft; owner question 2 asks whether that is enough. Real removal waits for the Redact tool.
- **[A link or field under a whiteout still shows and works]** → Said on the page; drawing over annotations would mean editing or flattening them, out of scope.
- **[Text size follows the box, so a long text can come out small]** → The hint says so; the visitor drags the handle to make the box wider; owner question 4 asks about a smallest size.
- **[The preview shows only outlines, not the drawn result]** → Each box shows its short name; the result is checked in the download; drawing a live preview of each kind is a later shared change if the owner asks.
- **[Blend modes in a reader that ignores them]** → Every reader the Definition of done names supports Multiply; a reader that ignores it shows an opaque yellow box over text, a hand check in issue #7.
- **[Images missing from the first page]** → Owner question 1; the page says so; `add-edit-pdf-images` is next.
- **[`option-values-*.js` grows for every tool]** → Measured and named; owner question 14.

## Migration Plan

None: a new page. Rollback is removing the registry entry.

## Hand checks for issue #7

The output of each kind in Chrome, Firefox, Adobe Reader and macOS Preview, and printed (the highlight's multiply, the whiteout over a scan, text size); a link and a form field under a whiteout in each reader; dragging and the handle on Android Chrome and iOS Safari; keyboard alone in Firefox, Safari and Edge; VoiceOver, NVDA and TalkBack reading the kinds, the hint and the boxes; `multilingual.pdf` edited and read by a reader of each script; a tagged file read by a screen reader after editing.
