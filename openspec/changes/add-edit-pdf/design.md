# Design

## Context

- **Depends on `add-placement-contents`** (to be merged first): a placement with kinds, a contents list sent under `contentsKey`, a kind's fixed `note`, the checks `acceptedPlacements` and `acceptedContents` in `src/engines/places.ts`, the chosen item's text field and the kind-aware words. This change only declares Edit PDF's words and rules and writes its engine.
- **The drawing step.** `stampPages(tools, source, steps)` in `src/engines/stamp.ts` reads every page with `readPages`, draws one pdf-lib layer per chosen page (`only`) on a page sized as shown (`PagePlace.width`, `height`, upright, origin bottom-left), turns each layer into a form XObject and appends `[q, own streams, Q, draw]` to the page's `/Contents` through one capped qpdf JSON update; pages not chosen get no entry. Add page numbers, Watermark and Sign PDF use it (entries 11, 13, 17).
- **Where a box is.** `acceptedPlacements` (five keys, whole hundredths of a point, from the top-left of the page as shown), then `fitPlace(place, layer)` and `placeToLayer(place, layer)` in `src/engines/places.ts`, which give pdf-lib's points from the bottom-left (`add-page-placement` decision 2). PDF.js's viewport and `pageBox` agree on every fixture within one hundredth (its every-fixture test), so the box the visitor sees is the box drawn.
- **Text rules.** `characterRules['standard-font']` (217 Western European characters, `add-text-option`); Watermark draws Helvetica Bold through `doc.embedFont(lib.StandardFonts.HelveticaBold)` once per run, which writes a standard-font dictionary with no font file.
- **Stored page thumbnails.** `stampPages` writes only `/Resources` and `/Contents` on a page, and `plainCopy` keeps `/Thumb`; only Grayscale PDF and Resize pages remove it today (`grayscale-pdf.ts`, `resize-pdf.ts`). `grey-only.pdf` has a `/Thumb` on page 2 (`tests/fixtures/make.mjs` section 17).
- **The size budget.** `stampPages` sizes its update and output by `sizeLimit(plainBytes, total)` (`pages.ts`), 2 KB for every page of the file, and copies each chosen page's effective `/Resources` and resolved `/XObject` inline (`pages.ts` lines 310–318).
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

Four pull requests after drag-and-place: `add-placement-contents` (shared, harness only), `add-edit-pdf` (this, four of the owner's five kinds), a shared per-item picture piece, then `add-edit-pdf-images`. Why images last: each other kind is a few pdf-lib drawing calls over a box and needs no data but its words, while an image needs one picture per item, and the only picture option holds one picture beside the file (`State.pictures`, `PictureField`, `inspect-picture`). Per-item pictures change the page's file holding, the reading worker's picture reads (re-reads after Cancel, tokens per attempt, `add-picture-option`), the size budget's `sharedBytes` (several pictures) and the no-upload checks, which is a shared piece by `SPEC.md` "Build phases" rule 3, best planned once this page has shipped. Alternatives: one pull request for all five with the per-item picture riding along (rejected: rule 3, and a review of a shared file-holding change hidden inside a tool); images first (rejected: images alone would publish a page that cannot whiteout, the most asked-for kind, and still need the shared piece first). The owner chose on 6 Dec 2026 to publish before images ("Publish now, images later").

### 2. Registry entry and rules

```ts
// src/tools/registry.ts, after fill-pdf-form
{
  id: 'edit-pdf', group: 'edit', runsIn: 'browser', phase: 2, accepts: ['application/pdf'],
  related: ['sign-pdf', 'fill-pdf-form', 'watermark-pdf', 'add-page-numbers-to-pdf', 'flatten-pdf', 'compress-pdf'],
  pages: [{ slug: 'edit-pdf', name: 'Edit PDF', summary: 'Add text, rectangles, lines, highlights or whiteout to a PDF.',
            title: 'Edit a PDF in your browser - PDFkaro', heading: 'Edit a PDF',
            description: 'Add text, rectangles, lines, highlights and whiteout to the pages of a PDF. The file stays on your device and is not uploaded.',
            sentence: "Add text, rectangles, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device." }],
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

- **Kinds** in the drop-down's order: Text ("text", "texts", "a text"; field "Words"), Rectangle, Line, Highlight, Whiteout ("whiteout", "whiteouts", "a whiteout"; its `note` below). Text first because it is the commonest edit and the first kind's field shows at once. The page's sentence, summary, description and hub words say "rectangles" (stage 1, UX E3), keeping "box" for a placed outline as the placer's own words use it.
- **The whiteout note** (owner, 6 Dec 2026, "Add the sentence"; draft): "Whiteout only hides what is under it. The words stay in the file and can still be found or copied. Do not use it to hide private details." Shown under every whiteout item's legend whenever it is chosen, and named in its box's `aria-describedby` (`add-placement-contents` decision 4), so it sits next to the item it is about, every time, without a pop-up.
- **Limits** (agent's choice, owner question 10): 100 items keeps the placer's own work small on a slow phone (its 100-item timing test) and is far above an ordinary edit; 200 characters keeps one line readable on A4 (about 3 pt at full width at 200 characters, a hint to make several boxes); 6 points is the thinnest box a finger can still grab by its handle's 44 px target and the thinnest useful line box. The starting sizes give each kind a shape that suits it (a 2 by 1 rectangle, a thin line, a highlight one line of 12 pt text tall).
- **The hint** (draft): "Choose what to add and press Add to this page. Drag it into place, or tap the page to move the chosen item there. With a keyboard, press Tab to reach an item and use the arrow keys, or type where it goes in millimetres. Whiteout hides what is under it from view but does not remove it from the file."
- **Text field hint** (draft, stage 1 UX E4): "Up to 200 characters, on one line. Use letters from English and other Western European languages, numbers and common marks. The words fill the box's height unless they are too long for its width. To make them larger, make the box wider or use fewer words."

### 3. The engine: `src/engines/tools/edit-pdf.ts`

- `loads = { read: ['qpdf'], job: ['qpdf', 'pdflib'] }`, as Watermark; `inspect = inspectPdf`; thumbnails by PDF.js (required of a placement tool).
- **Before reading the file:** `places = acceptedPlacements('edit-pdf', 'places', options.places)`, then `items = acceptedContents('edit-pdf', 'places', options.items, places.length)`, both imported from `src/engines/places.ts` (never from `option-values.ts`, so `option-values-*.js` does not grow for every tool; `check:worker` holds it); either `undefined` throws `PlacementRefused`. Nothing typed goes into an error or a progress message.
- **Read:** `plainCopy(tools, file, passwordFrom(options))` gives `{ plain, pages }`; any `place.page > pages` throws `PlacementRefused` before `stampPages` (the page cannot do this, so only a crafted message reaches it).
- **Group by page:** a `Map<pageIndex, index[]>`, at most 100 entries; `only: (index) => byPage.has(index)`, `budget: 'chosen'` and `leave: ['/Thumb']` (decision 8).
- **`prepare(doc, lib)`:** `doc.embedFont(lib.StandardFonts.Helvetica)` once per run of up to 2,000 chosen pages (no font file goes into the output).
- **`draw(page, area, index, font, lib)`:** for the page's items in kind order (whiteout, highlight, rectangle, line, text), then order added: `box = placeToLayer(fitPlace(place, area), area)` (a place that does not fit throws `PlacementRefused` before anything is written; drawing happens before the update is appended), then:
  - **whiteout:** `/Artifact BMC`, `drawRectangle({ x, y, width, height, color: rgb(1, 1, 1), borderWidth: 0 })`, `EMC`.
  - **highlight:** `/Artifact BMC`, `drawRectangle({ …, color: rgb(1, 0.92, 0.23), blendMode: BlendMode.Multiply, borderWidth: 0 })`, `EMC`. Multiply keeps black text black and turns white yellow, in every reader that supports blend modes (all four the Definition of done names). Alternative: 40% opacity yellow (rejected: greys the text under it). Alternative: a `/Highlight` annotation (rejected by the owner's 6 Dec 2026 "Drawn into the page": needs `/QuadPoints`, an appearance stream, a page `/Annots` edit outside `stampPages` (shared `/Annots` arrays, `add-grayscale-pdf`'s lessons), and Flatten's and Fill's interplay; a drawn highlight behaves like every other kind).
  - **rectangle:** `/Artifact BMC`, `drawRectangle({ x: x + 0.75, y: y + 0.75, width: width − 1.5, height: height − 1.5, borderColor: rgb(0, 0, 0), borderWidth: 1.5 })` with no fill, so the whole stroke lies inside the box, `EMC`.
  - **line:** `/Artifact BMC`, along the longer side (width ≥ height: across at `y + height / 2`; else up and down at `x + width / 2`), from edge to edge of the box, `thickness: 1.5`, black, butt caps (pdf-lib's default), `EMC`.
  - **text:** `size = min(height / 1.156, width / font.widthOfTextAtSize(text, 1))`, where 1.156 is Helvetica's full height from its FontBBox (−225 to 931 thousandths), so no glyph, accents included, reaches outside the box; baseline `y + (height − 1.156 × size) / 2 + 0.225 × size`; `drawText(text, { x, y: baseline, size, font, color: rgb(0, 0, 0) })`. Not marked, not tagged (as Sign PDF's signature, owner question 9). The text was checked against the standard-font rule, so pdf-lib never draws "?" for a character. Numbers rounded to a thousandth of a point, as Watermark does.
- **Progress:** "Reading the file"; `onPage` as "Page N of M" over chosen pages, `writesAfter: true`; writing from 75% to 95%, then 100% after the check, as Watermark.
- **Why a fixed kind order** (owner question 8): a visitor who adds text and then a whiteout over it expects to see the text; with the order added the whiteout would hide it. Kind order makes the result independent of the order of adds, and is said in the questions below the tool.
- **What the file keeps:** everything `stampPages` keeps (page content untouched in place; on each page drawn on, `/Resources` and `/Contents` changed and `/Thumb` removed), passwords and restrictions dropped by `plainCopy`, no saved versions.

### 4. No per-item choices in the first version

No colour (owner, 6 Dec 2026, "No choice for now"), size, font, fill or line width (owner questions 4 to 6). Each would be a choice per item, which `add-placement-contents` deliberately does not offer (only a kind and a text). Offering them needs choices inside the chosen item's group, a further shared piece; the plainer page ships first. A text's size follows its box, so a visitor makes text larger by dragging the handle, which the preview shows.

### 5. Whiteout is not redaction

- **Where it is said, and which facts each place carries** (owner, 6 Dec 2026, "Add the sentence"; stage 1 round 2): before any job, the placement's hint (read with the group) says a whiteout does not remove what is under it, and the whiteout note under every whiteout item whenever it is chosen (the owner's fixed sentence, read with its box, decision 2) says the words stay in the file and can still be found or copied; neither is lengthened. The **first** result note, the question below the tool ("Does whiteout remove the text under it?", in the served HTML before any job) and the Privacy draft carry the full list below. No link to Redact, which is not published (as Sign PDF links no unpublished tool).
- **What is said, in plain words** (stage 1, privacy finding 2 and UX E1; wording for the owner's review): what is under a whiteout stays in the new file, and anyone who has the file can get it back (as Crop PDF's sentence says, `src/pages/privacy.astro` line 48); ordinary PDF readers can find, select and copy the covered text, and screen readers read it aloud, descriptions in tags included; links, form fields with their values, and notes are drawn above the page, so a whiteout does not cover them, and they still show and work. That stored page thumbnails are removed from pages with items (decision 8) is said in the third result note, in "What does not stay the same?" and on the Privacy draft, not with the whiteout facts (stage 2, UX suggestion 1). Not "some programs": the change's own test shows PDF.js reads the covered words back.
- **Tested:** the covered text read back by PDF.js; the page's own content streams byte for byte; the link on `rich.pdf` unchanged; `/Thumb` gone from `grey-only.pdf`'s page 2 when it has an item, kept on a page without one, and its picture object gone from the output unless another page still points to it; the question's answer checked in the served page for links, form fields with their values and notes; `privacy-page.test.ts` guards the "anyone who has the file" sentence, the links, fields and notes sentence, the stored-thumbnails sentence and "Start again" among the preview address's moments (as task 4.3).

### 6. Privacy draft (carried forward from `add-page-placement`)

Draft sentences added to `src/pages/privacy.astro` (still `written: false`, `noindex`), each tied to code and a test in `tests/unit/privacy-page.test.ts`:
- Edit PDF asks where to put each item and the words of each text; they are used only by the page and the job's fresh tool worker; kept through Cancel, a failed job and "Go back to your file"; forgotten on "Choose another file", "Start again", removing or replacing the file, the file being read again, and leaving the page (the code's moments, `add-page-placement` decision 7, `add-placement-contents` decision 3).
- The larger picture of a page is drawn by the workers from the copy they keep open, shown through a temporary in-browser address forgotten when the page changes, the file goes, "Start again" is pressed or the page is left. Each moment is checked in `tests/e2e/edit-pdf.spec.ts` in its own context with `bypassCSP` (as Merge's address test does): the old address stops loading after Next page, removing the file, replacing it, "Start again" alone (with no new pick), and `pagehide` (stage 1, privacy finding 3); the claim comment in `privacy.astro` names that test.
- "In tools that show every page of one file, the workers keep the file open…" (line 99) is widened to "In tools that show every page of one file, or one page large to place things on it, …", so the next sentence, "In the other tools, the workers keep nothing open…", stays true.
- Edit PDF joins the short list of tools that take typed text (line 134), by its registry name.
- A whiteout does not remove what it covers, with the plain facts of decision 5, and stored page thumbnails are removed from pages with items.
- Optionally, "or where you place things" in the "In short" list of what is not uploaded (privacy note).

### 7. Hub words

The "Edit and sign" hub's `description` and `sentence` (`src/tools/registry.ts` lines 508–512) gain adding text and rectangles, as drafts for the owner (entry 22, "a tool joining a group with a hub updates that group's words in its own change"): "Add page numbers, a watermark, a signature, text or rectangles to a PDF, or fill in a form, in your browser. The file stays on your device and is not uploaded." (description, under 155 characters, counted at task 1.2) and "Tools that add page numbers, a watermark, a signature, text or rectangles to a PDF, or fill in its form." `claimsDevice` stays true: every tool in the group runs in the browser.

### 8. Two optional settings in the shared drawing step

- **`leave?: readonly LeavableKey[]`** on `StampSteps`: page keys removed from each chosen page's dictionary in the same capped update (Edit PDF passes `['/Thumb']`; stage 1, privacy finding 1). The allowed list is held in `stamp.ts`, `leavableKeys = ['/Thumb'] as const` with `LeavableKey` its type, and is also checked at call time, so any other key (`/Resources`, `/Contents`, `/Parent`, `/Type`, `/Annots` …) is refused before anything is written (stage 1 round 2, architect and security). A later key joins the list in the change that needs it. The header comment in `stamp.ts` ("Per page, only /Resources and /Contents change") gains "and, when a tool asks, `/Thumb` is removed". Pages not chosen keep every key, so a page with no item stays as in the plain copy. Alternative: remove `/Thumb` on every page (rejected: a page with no item would change for no reason, and it would differ from the other stamp tools).
- **`budget?: 'all' | 'chosen'`** (default `'all'`): with `'chosen'`, the update and output limit is `sizeLimit(plainBytes, chosen.length)` instead of `sizeLimit(plainBytes, total)` (stage 1, security). Edit PDF is the first tool to draw on up to 100 pages of a long file; with `'all'`, a crafted file of about 120,000 tiny pages sharing one `/XObject` dictionary of a few MB would let 100 inline copies reach a 200 to 330 MB update, enough for qpdf's WebAssembly to run out of memory instead of giving the `output-limit` sentence. Alternatives: change the default for every `only` user (rejected: it would tighten Sign PDF's limit on long files, a change to a published tool's behaviour, named as a possible later change); a pre-check in Edit PDF's engine (rejected: the estimate is built inside `stampPages` after `readPages`). A crafted-file test beside the existing output-limit test: such a file with items on 10 and on 100 pages stops with `output-limit` before qpdf parses the update.
- Add page numbers, Watermark and Sign PDF pass neither, so their outputs stay byte for byte (tested on every fixture, trailer `/ID` aside with `Date.now` fixed).

### 9. "Go back to your file" after the result

`Result`'s optional `onBack` (entry 43, Fill a form) is offered after the result (stage 1, UX E2), keeping every item and its words (the placement keeps them through "Go back to your file", `add-page-placement` decision 7): the preview shows outlines only, so the drawn text is first seen in the download, and fixing its size or place should not mean placing everything again. A protected file asks for its password again, as on Fill a form (`password-again`), since the file's password is forgotten when a job gives a file.

### 10. What is not done here

Next steps after the result ("Tool page anatomy" part 6) stay a Phase 1 open item for every tool (`CLAUDE.md` "Where the project stands"); Edit PDF does not pass "Definition of done" until they are built (stage 1, PM finding 6).

## Page weight and late loading

Base: `CLAUDE.md` entry 52 and `add-placement-contents`'s measured figures (recorded at task 0.1).

- **Before a pick:** `/edit-pdf` is a tool page whose island props carry the placement's words and five kinds (about 0.5 KB gzip), so about 80 to 81 KB (heaviest today `/sign-pdf` 80.6 KB), under the 100 KB budget; every other page unchanged within 0.05 KB, except the "Edit and sign" hub and the home page, which gain the new link and words (about 0.1 KB).
- **After a pick on `/edit-pdf`:** PDF.js's set, qpdf's read set, and the placer's code and styles (about 7 to 8 KB with `add-placement-contents`).
- **After a pick:** planned as +22 B in `option-values-*.js`; as built (departure 3) every tool fetches +107 B in the workspace chunk, the nine engines that import `option-values-*.js` +126 B more, and the stamp tools +116 B in `stamp-*.js`. Measured and named at task 3.1.
- **The job:** a fresh worker loads qpdf, pdf-lib and the engine; `edit-pdf-*.js` estimated 1.5 to 2.5 KB gzip, importing `stamp-*.js` (already its own built file) and `places.ts` (inlined while it has one published importer). No new built file is expected besides the engine; `check:worker` names it.
- **WebAssembly:** fetched at the pick for qpdf's read, as every PDF tool; nothing changes.
- **Measured before the build (task 0.2, the build branch at b8f2bdf, which holds `main`'s code; `npm run build`, gzip -9 by the `gzip` tool):** `option-values-*.js` 1,602 B, `ToolWorkspace-*.js` 36,115 B, `ToolWorkspace-*.css` 2,058 B, `tool.worker-*.js` 7,939 B, `stamp-*.js` 2,456 B, `PagePlacer-*.js` 7,112 B, `PagePlacer-*.css` 962 B; `npm run weigh`: `/merge-pdf` 79.7 KB, `/sign-pdf` 81.0 KB (heaviest), `/` 75.4 KB, `/edit-and-sign` 4.9 KB, `/privacy` 7.0 KB, most fetched after a pick 2,117.3 KB (53 files); `check:worker` passes (24 engines).
- **Measured after the stage 2 fixes (same method):** `edit-pdf-*.js` 2,162 B; `option-values-*.js` 1,728 B (+126 B, fetched by the nine engines that import it); `ToolWorkspace-*.js` 36,223 B (+108 B, every tool); `stamp-*.js` 2,570 B (+114 B, the stamp tools); `tool.worker-*.js` 7,957 B (+18 B, chunk names). `npm run weigh`: `/edit-pdf` 80.9 KB, `/` 75.5 KB, `/privacy` 7.3 KB, `/merge-pdf` 79.7 KB; most fetched after a pick 2,119.8 KB (54 files). `check:worker`, `check:csp`, `check:seo` and `check:harness` pass.
- **Measured after the build, before stage 2 (task 3.1 and 7.2, same method):** `edit-pdf-*.js` 2,126 B (places.ts inlined, no new shared file); `option-values-*.js` 1,602 → 1,728 B (+126 B, departure 3); `ToolWorkspace-*.js` 36,115 → 36,222 B (+107 B, departure 3); `stamp-*.js` 2,456 → 2,572 B (+116 B, `leave` and `budget`); `tool.worker-*.js` 7,939 → 7,961 B (+22 B, a chunk name); `PagePlacer-*` unchanged. `npm run weigh`: `/edit-pdf` 80.9 KB; `/` 75.4 → 75.5 KB; `/privacy` 7.0 → 7.2 KB; `/edit-and-sign` 4.9 KB; every other page within 0.1 KB (gzip column unchanged; brotli ±0.1). Built HTML of every other page byte for byte the same apart from the workspace and widget chunks' new names; only `/edit-and-sign`, `/` and `/privacy` change in words. Most fetched after a pick 2,117.3 → 2,119.7 KB (54 files). One built file added (`edit-pdf-*.js`).

## As built: measurements

- **Large files (task 2.4):** in Node under the test runner, each case in a process of its own, peak the process's highest resident memory; in Chromium, the built page through Playwright at 1280 px, from the main button to the result, the resident memory of every browser process summed every 0.2 s, over its level just before the press.

| File | Items | Node: time, peak | Chromium: time, peak over baseline |
| --- | --- | --- | --- |
| 120,000 pages (`make-many-pages.mjs`, 16.6 MB; out 1.1 MB) | a text on page 120,000 | 15.8 s, 0.62 GB | 11.4 s, +0.33 GB |
| `make-large.mjs`'s file (110.1 MB) | a whiteout on page 1 | 1.4 s, 1.15 GB | 1.8 s, +1.24 GB |

  Both under the shared ceilings (1.19 GB in Node, 1.36 GB in Chromium) and the time budgets. The 120,000-page job in the browser e2e test (desktop) took 14 s from pick to result with placing and typing on the last page and no own task over 100 ms.
- **CPU ×4 (task 5.2):** 100 items on one page, a two-second drag and 200 characters typed: no own task over 100 ms, 6 runs in 6.
- **Add page numbers, Watermark and Sign PDF byte for byte (task 2.0):** run on all 33 fixtures (Sign PDF on the last page and on every page) before and after the change, `Date.now` fixed, the trailer `/ID` blanked: 132 results (116 files, 16 identical failures) identical.
- **Failing-first (tasks 2.0, 2.2, 4.3):** the `leave` and `budget` tests run against `main`'s `stamp.ts`: 11 of 12 `leave` tests and the unknown-budget test failed, and the 50-page `'chosen'` budget test failed ("expected Error to be an instance of OutputLimit"; the draw was reached). The engine tests failed to load before the engine existed. Mutations of the engine, each reverted: without the page-count check, "an item on page 4 of a three-page file" fails; with items sorted by the order added only, the kind-order and whiteout-under-text tests fail; without `leave`, the `grey-only.pdf` thumbnail test fails; without `budget: 'chosen'`, the crafted 4,000-page test fails. The Privacy guards, run against `main`'s page, fail 5 of their tests.

## As built: stage 2 fixes

- Spec deltas brought to what was built and tested (the crafted budget file, the item-and-page words, replacing rather than removing the file), and a tool-page delta for "Go back to your file" on a placement tool's result.
- The Privacy draft names the exception in what forgets the items (a protected file's password typed again after the result keeps them, `askedAgain` in `src/widget/state.ts`) and that the preview's address is kept through a job and while the password is asked again (`tests/e2e/edit-pdf.spec.ts` checks the same address after going back from a protected file's result).
- A committed guard (`tests/unit/stamp.test.ts`, "the settings left out"): `stampPages` with `leave` and `budget` left out gives the same bytes as with `leave: []` and `budget: 'all'`, on four fixtures, every page and some, `Date.now` fixed and the trailer `/ID` blanked. It compares the step directly, since the three tools do not pass the settings; with `leave` defaulting to `['/Thumb']` it fails on `grey-only.pdf`.
- The engine narrows each item's kind once into a typed list (no `!` or casts).
- Page text: stored thumbnails moved to "What does not stay the same?" and the third result note; a question on which way a line goes; "choose another file in its place" in the upload answer (495 words).
- **One arrow press, 0.998 mm, not a bug.** A press moves a box 283 hundredths of a point (`steps.small = Math.round(perMm)`, 283.46 rounded to the whole hundredth the place contract counts in), 0.998 mm. On `text.pdf` (595 points wide) the first box starts at 22,550 hundredths, 79.552 mm, shown "79.6"; one press gives 22,833, 80.5496 mm, shown "80.5". The shown 0.9 is the rounding of both ends to one decimal, and ten presses move 9.98 mm. Nothing changed.

## As built: departures

1. **The crafted budget file is 4,000 pages, not about 120,000** (tasks 2.0, 2.2; spec scenario "A crafted file of many pages sharing one large dictionary"). `readPages` lists a shared `/XObject` dictionary once per page (the gap already left for later in `CLAUDE.md` entry 32): 12,000 pages sharing a 100,000-name dictionary took 296 s to read in Node, so the 120,000-page shape would take hours before any budget is checked, in every stamp tool. The tests use 4,000 pages and a 6,000-name dictionary (about 0.45 MB of JSON): 50 copies pass the budget of every page (about 26.6 MB) and not that of the 50 pages drawn on (about 18.5 MB), and 100 copies pass neither; with no setting the 50-page job reaches drawing. The budget itself is as designed. **Finding for review:** the plan's threat (a crafted file of very many pages sharing a large dictionary) is still slow to read on every page tool; bounding `readPages`' per-page listing is a shared follow-up.
2. **The hub description drops "in your browser"** (task 1.2): the planned words are 159 characters, over the 155 limit; "Add page numbers, a watermark, a signature, text or rectangles to a PDF, or fill in a form. The file stays on your device and is not uploaded." is 143.
3. **After a pick, more than the planned 22 B** (task 3.1). Every tool fetches 107 B more in `ToolWorkspace-*.js`: the workspace holds its own copy of the placement rule table, now with Edit PDF's line, and offers "Go back to your file" after a placement tool's result. `option-values-*.js` is fetched only by the engines that import it (Add page numbers, Compress to a target size, Flatten PDF and Fill a form through `fields-*.js`, Fill a form, Protect with a password, Resize pages, Sign PDF, Watermark, and Edit PDF); it grows 126 B, because Edit PDF's rule line and `placementRule` move into it once an engine reads the rules through `places.ts` (before, no engine imported them, so the bundler left them out). The stamp tools' `stamp-*.js` grows 116 B (`leave`, `budget`), and `/edit-pdf` also fetches the placer (about 8 KB with its styles). The 126 B could be avoided by moving `optionPlacements` and `placementRule` into a file of their own, left for when Sign PDF adopts the placement. For the owner with question 14.
4. **The text field's hint is reordered** (decision 2): the registry test wants a text hint to end with its character rule's words, so the sentences about box size come before "Use letters from English and other Western European languages, numbers and common marks." Same words.
5. **"Go back to your file" after the result** is offered for every tool with a placement (`formWords || hasPlacement` in `ToolWorkspace.tsx`), the harness tools included; now in Impact and in a tool-page delta ("A placement tool's result offers the way back to its items"). When Sign PDF adopts the placement, its change must name this rule, since it would settle the waiting owner question "Redoing a signature".
6. **No "remove the file" moment on `/edit-pdf`** (task 5.1a, decision 6): the tool lists its one file with no Remove button (`itemControls: false`, as decision 2 sets), so the file goes only by replacing it, "Start again" or leaving. The preview-address test covers Next page, replace, "Start again" with no new pick and `pagehide`; removal stays covered by the harness's `placement.spec.ts`. Edit PDF's Privacy sentences say "when you choose another file in its place" instead of "remove or replace".
7. **The words naming an item and its page** (spec scenarios "A text with no words" and "Letters the standard font cannot draw"): the shared piece says "Type the words for text 1 on page 1 first." and "Text 1 on page 1: Some characters cannot be used." (add-placement-contents); the spec delta's shorter forms are not what the page says. The e2e test checks the shared words.
8. **The lying page-tree file** (Threats) needed a fourth page on the root to show the gap: with only two inner nodes PDF.js could not find its last page by counts and fell back to walking the tree, agreeing with qpdf. With "four" on the root, PDF.js shows "three" as page 2 (and "four" as page 3) while qpdf draws an item placed on page 2 on "two"; the test records it.
9. **Uniform requests:** `tool-files.ts` adds the placer's two files to the pick list of every tool with a placement (read from the registry), without their imports, which came with the page.

## Threats

- **A malicious PDF:** read by qpdf (`plainCopy`, `readPages`) and drawn by PDF.js for thumbnails and the preview within the thumbnail cap (entry 48); the engine draws only its own layer and changes `/Resources` and `/Contents` (and removes `/Thumb`) through the capped update, sized by the pages drawn on (`budget: 'chosen'`, decision 8), so a crafted file of many tiny pages sharing one huge `/XObject` dictionary stops with `output-limit` instead of driving qpdf out of memory; a page whose content leaves an open `q` or a stray `Q` is wrapped as the stamp tools wrap it (the known exposure to an extra `Q`, entry 28, applies here as to Watermark).
- **A crafted job message:** places and contents checked by the shared checks before the file is read (sizes before contents, exact keys, safe integers, text lengths before cleaning); a page past the file's count and a place past a page's edge refused; at most 100 items, so the drawing loop is bounded.
- **An oversized file:** no fixed limit; the shared notices; 120,000 pages and 100 MB tested; only chosen pages are drawn, so a job's drawing work is bounded by 100 pages.
- **A hostile file name:** shown only as text by the shared row; not used by the engine.
- **Leaks:** the typed words are in the page's memory and the job message only; never in an error, progress message, box name, the address, storage or the console; the no-upload test uses them as secrets.
- **A visitor misled about whiteout:** decisions 2, 5 and 8.
- **Preview and written pages can differ in a crafted page tree** (stage 1, security). PDF.js finds page N by skipping subtrees by each `/Pages` node's `/Count`; qpdf walks `/Kids` and ignores `/Count`. A file whose inner counts lie but whose root count is right can show qpdf's page 3 as "page 2", so an item lands on another page than the one previewed, and the page-count check passes. The same gap exists today in Delete, Extract and Sign PDF; it matters more here because whiteout hides things. This change names it and adds a test with such a crafted file that records the behaviour (which page PDF.js previews, which page qpdf draws on). Not chosen now: sending each item's previewed page size and refusing on a mismatch (a change to the five-key place contract), or comparing PDF.js's page order with qpdf's at read time; either is a shared follow-up for every page tool, listed under "Left for later" in the pull request. As built: on the test's crafted file (four pages, inner counts 1 and 2 for 2 and 1, a fourth page on the root), PDF.js shows the pages as "one", "three", "four", "four", so the page drawn on can be one the preview never shows: an item placed on the preview of page 2 is drawn on qpdf's page 2, "two", and the new file keeps the bad counts, so PDF.js still shows "three" there afterwards. A shared fix (check each `/Pages` node's `/Count` against the pages found at read time, and refuse the file as damaged with the Repair link, or rewrite the counts) is left for later.
- **A crafted file of very many pages sharing one large dictionary:** the size budget stops it before any layer is drawn, but `readPages` lists the shared `/XObject` dictionary once per page before the budget is checked, so reading takes hours at about 120,000 pages (12,000 pages with a 100,000-name dictionary took 296 s); a gap shared by every page tool, left for later (departure 1).

## Left for later

- A shared check of each `/Pages` node's `/Count` against the pages found at read time (refuse as damaged, or rewrite the counts), so a preview and the page written on cannot differ (Threats).
- A bound on `readPages`' per-page listing of a shared `/XObject` dictionary, for every page tool (Threats, departure 1).
- A shared `asArtifact` helper for the drawing tools (Edit PDF's, and Watermark's and Add page numbers' marked-content wrapping).
- `optionPlacements` and `placementRule` in a file of their own, so engines that import `option-values-*.js` do not fetch the placement rules (departure 3), when Sign PDF adopts the placement.
- Budgeting every `only` user by its chosen pages; next steps after the result.

## Tests

- **Unit, `tests/unit/edit-pdf.test.ts`** (Node, real qpdf and pdf-lib): every scenario of "What each kind draws", checked by reading the output's page content with the content reader and drawing it with PDF.js at 288 ppi (ink corners within one pixel of each box on `mixed.pdf`'s four pages; the yellow and white pixels; black text pixels kept under a highlight); text read back by PDF.js; the text size rule (the box's width and full height); kind order; untouched pages byte for byte against `plainCopy`; tags (`/Artifact` around shapes, text outside it); `rich.pdf`, `form.pdf`, `fill-kinds.pdf`, `tagged.pdf` kept; `password.pdf` and `restricted.pdf` without password or restrictions; a shared content stream kept; the crafted messages of "Places and words are checked by the engine" (refused before `plainCopy` is called, by spy); `qpdf --check` on every output; output-limit on a crafted file as the stamp tools test it; **the budget:** a crafted file of 4,000 pages sharing one 6,000-name `/XObject` dictionary (departure 1: about 120,000 pages could not be read in a test's time), with items on 50 pages stopping with `output-limit` under `'chosen'` and reaching the drawing under `'all'` (failing-first), and items on 100 pages stopping under both; **thumbnails:** `/Thumb` removed from `grey-only.pdf`'s page 2 when it has an item and kept when it has none, and its picture object gone from the output unless another page still points to it; `leave` refusing every key but `/Thumb` (`/Resources`, `/Contents`, `/Parent`, `/Type`, `/Annots`); **the crafted `/Count` file** with its recorded behaviour; Add page numbers, Watermark and Sign PDF byte for byte on every fixture with the two new settings in `stamp.ts` (trailer `/ID` aside, `Date.now` fixed).
- **Every fixture:** one item of each kind on page 1 and a text on the last page, on every file in `tests/fixtures/`, with the outcome recorded in `tests/fixtures/README.md` (an output, or the damaged, password or not-a-PDF message); the page-stream check (`pageStreams` in `stamp-helpers.ts`) in the loop, as for Protect, Add page numbers and Watermark; `multilingual.pdf` added to `tests/unit/multilingual.test.ts`'s tools that give a PDF; `engine-loads` shards include the new engine.
- **Large files:** the 120,000-page file with a text on its last page, and the generated 100 MB file with a whiteout on page 1, time and peak memory recorded in Node and Chromium against the shared ceilings.
- **End to end, `tests/e2e/edit-pdf.spec.ts`** (phone and desktop): every scenario above that a browser shows: page, one file, reading, kinds, typing and holds, a job with every kind, result name and notes (the whiteout note first), the whiteout item's note shown when chosen and read with its box, Cancel and "Go back to your file" keeping items and words, "Go back to your file" from the result keeping every item and its words (a protected file asking its password again), "Start again", password, damaged with the Repair link, a wrong-kind pick, the large-file notices (desktop), keyboard-only and screen reader names; the download checked with qpdf and its pages drawn. These are the first published browser tests of the placement and its kinds.
- **Preview addresses,** in the same spec, in its own context with `bypassCSP`: the old preview's `blob:` address stops loading after Next page, removing the file, replacing it, "Start again" with no new pick, and `pagehide` (decision 6).
- **No upload,** in the same spec, as "Nothing is uploaded" says, with the shared `watch`, `headersRead`, `violations` and `expectNothingStored`.
- **Uniform requests:** `/edit-pdf` added to `tests/e2e/uniform-requests.spec.ts` with the ordinary, damaged, protected and wrong-kind picks, and two jobs with different items; file lists in `tests/e2e/tool-files.ts`.
- **Performance:** in the `performance` project at CPU ×4: dragging a box for two seconds and typing 200 characters on a page with 100 items, no own task over 100 ms.
- **Content Security Policy:** the shared fixture fails on any violation; the page passes `check:csp`.
- **Screenshots** (`.github/pr-screenshots/add-edit-pdf/`, 360px and 1280px): `edit-empty`, `edit-read` (placement shown, "Text" chosen), `edit-text` (a text with words, chosen), `edit-several` (whiteout, text, highlight and line on one page), `edit-hold` (the main button waiting for words), `edit-whiteout` (a whiteout chosen with its note), `edit-working`, `edit-result` (with the notes, the whiteout note first, and "Go back to your file"), `edit-password`, `edit-damaged`, `edit-failed`, `edit-dark`, `edit-200-percent`, and the downloaded file's page drawn.

## Risks / Trade-offs

- **[A visitor uses whiteout to hide private text and shares the file]** → Said in the hint, in the note under every whiteout item whenever it is chosen (owner, 6 Dec 2026), in the first result note, below the tool and on the Privacy draft, in plain facts; stored thumbnails removed. Real removal waits for the Redact tool.
- **[A link or field under a whiteout still shows and works]** → Said on the page; drawing over annotations would mean editing or flattening them, out of scope.
- **[Text size follows the box, so a long text can come out small]** → The hint says so; the visitor drags the handle to make the box wider; owner question 4 asks about a smallest size.
- **[The preview shows only outlines, not the drawn result]** → Each box shows its short name; the result is checked in the download; drawing a live preview of each kind is a later shared change if the owner asks.
- **[Blend modes in a reader that ignores them]** → Every reader the Definition of done names supports Multiply; a reader that ignores it shows an opaque yellow box over text, a hand check in issue #7.
- **[Images missing from the first page]** → The owner's 6 Dec 2026 choice; the page says so; the per-item picture piece and `add-edit-pdf-images` follow.
- **[Preview and written pages differ in a crafted page tree]** (stage 1, security) → see Threats.

## Owner decisions

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026)** and **Drag-and-place details (5 Dec 2026)**.
- **"Publish now, images later" (6 Dec 2026).** `/edit-pdf` is published with text, rectangles, lines, highlights and whiteout, and the page says a picture cannot be added yet. Images follow in their own pull requests: a shared per-item picture piece, then `add-edit-pdf-images`. Task 0.1's gate is now `add-placement-contents` merged only; the PM's stage 1 finding 2 is settled by this answer.
- **"Add the sentence" (6 Dec 2026).** Asked first, the owner chose "Hint, note, FAQ"; re-asked with the reviewers' reasons, "Add the sentence": keep the hint, the result note, the FAQ and the Privacy wording, and also show one fixed sentence under each whiteout item whenever it is chosen, read with its box (`aria-describedby`), not a pop-up (decision 2; the `note` comes from `add-placement-contents`).
- **"No choice for now" (6 Dec 2026).** No colours.
- **"Drawn into the page" (6 Dec 2026).** Highlights are drawn, not added as comments.
- Question 4 (one line of text) was not asked at stage 1; it keeps its default and goes in the pull request with questions 5, 6 and 8 to 15 (proposal.md).

## Migration Plan

None: a new page. Rollback is removing the registry entry.

## Hand checks for issue #7

The output of each kind in Chrome, Firefox, Adobe Reader and macOS Preview, and printed (the highlight's multiply, the whiteout over a scan, text size); a link and a form field under a whiteout in each reader; dragging and the handle on Android Chrome and iOS Safari; keyboard alone in Firefox, Safari and Edge; VoiceOver, NVDA and TalkBack reading the kinds, the hint and the boxes; `multilingual.pdf` edited and read by a reader of each script; a tagged file read by a screen reader after editing.
