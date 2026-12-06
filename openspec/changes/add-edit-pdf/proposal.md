# Proposal

## Why

Edit PDF (`/edit-pdf`) is the next Phase 2 row in catalogue order: fifth under "Edit and sign", after Fill a form (`CLAUDE.md` entry 43). `SPEC.md` "Scope notes" says it "adds text, images, shapes, highlights and whiteout on top of a page. Rewriting the existing text of a PDF in place is out of scope." The owner chose on 5 Dec 2026 to build drag-and-place first and then "All five" kinds (text, images, rectangles and lines, highlights and whiteout), "possibly over two or three pull requests". Drag-and-place is merged (`add-page-placement`, entry 52), and the per-item kinds and words it lacked come in `add-placement-contents`, the shared change this one builds on.

## How the work is split, and why

Three pull requests, each one tool or one shared piece, as `SPEC.md` "Build phases" rules 1 and 3 ask:

1. **`add-placement-contents`** (shared, first, harness only): kinds of item and the words an item holds, in the placement. Needed by every kind; it has no published page.
2. **`add-edit-pdf`** (this change): the published page, with **text, rectangles, lines, highlights and whiteout**, four of the owner's five kinds (rectangles and lines counted as one). Each is drawn with pdf-lib through the existing `stampPages` step, with nothing chosen per item but its place and, for text, its words, so no further shared piece is needed.
3. **`add-edit-pdf-images`** (later, planned after this one is merged): images. An image item needs a picture of its own for each item, while the shared picture option holds one picture beside the file (`add-picture-option`). That is a new shared piece (a picture per placed item, held by index beside the files, read in the worker by Image to PDF's reader) and so, under rule 3, its own pull request first, then the images change reusing Sign PDF's picture steps (`jpegForPdf`, `pngForPdf`, `orientedMatrix`, `sharedBytes`). Keeping it out of this change keeps this one reviewable and lets the four kinds that need no picture reach visitors first.

This split changes what a visitor gets on the first published page: until change 3 ships, Edit PDF cannot add a picture, and the page says so. That is a product decision, so it is the owner's first question below, with a recommended default.

## What Changes

- **A new tool, Edit PDF,** in the registry: group "Edit and sign", after Fill a form, phase 2, browser, one PDF in, `report-edited.pdf` out. Heading "Edit a PDF", title "Edit a PDF in your browser - PDFkaro".
- **One option, a placement with five kinds** (`add-placement-contents`): "Text", "Rectangle", "Line", "Highlight", "Whiteout", text first and chosen. Items are placed on a large preview of any page by drag, tap, arrow keys or typed millimetres (`add-page-placement`). A text item holds its words, typed in its own field. The main button waits until an item is placed and every text has words.
- **What each kind draws,** above the page's own content, through `stampPages` (one layer per chosen page; pages with no item are not touched):
  - **Text:** the words in black Helvetica, a standard font not put inside the file, on one line, as large as fits the box, left-aligned and centred up and down; Western European characters only (issue #20), at most 200 characters.
  - **Rectangle:** a black outline 1.5 points wide, inside the box, not filled.
  - **Line:** a black line 1.5 points wide through the middle of the box, along its longer side.
  - **Highlight:** the box filled with yellow, multiplied with what is under it so text under it stays readable.
  - **Whiteout:** the box filled with white, covering what is under it from view.
  - Drawn in a fixed order on each page, whiteouts first, then highlights, rectangles and lines, then text, so a text placed on a whiteout always shows. Rectangles, lines, highlights and whiteouts are marked as decoration (artifacts); text is page content, not tagged, as Sign PDF's signature is.
- **Whiteout is not redaction, and the page says so** before the job (in the placement's hint), in a result note, in the questions below the tool and in the Privacy draft: the text and pictures under a whiteout stay in the file, and some programs can still find, copy or read aloud the text; links, form fields and notes are drawn above the page, so a whiteout does not cover them and a link under it still works.
- **The new file** keeps every page and everything on it (text, links, form fields and values, notes, bookmarks, attachments, details, tags); has no password and no restrictions; keeps no earlier saved version, so a digital signature stops being valid, as the page says.
- **Bounds:** at most 100 items in all, at most 200 characters a text, a smallest side of 6 points (about 2 mm), all checked by the engine before it reads the file; the existing size budget of `stampPages` holds the output.
- **Page text** below the tool (250 to 500 words, marked as a draft), the "Edit and sign" hub's words naming the new tool (drafts), and the Privacy draft's new sentences, including those carried forward from `add-page-placement`.

### Scope

- **In:** the registry entry, `src/engines/tools/edit-pdf.ts`, its tests, the page text, the hub words, the Privacy draft sentences, the end-to-end, no-upload and uniform-request tests.
- **Out:** images (change 3); choosing a colour, a font, a size, a line width or a fill; text on several lines; diagonal lines, circles, arrows or free drawing; editing or removing the PDF's own text or pictures (out of scope by `SPEC.md`); real redaction (the separate Phase 2 Redact tool); changing an item after the job (a new job from the original file is needed); moving Sign PDF onto the placement.

### `SPEC.md` sections

- "Tool catalogue", Edit and sign: Edit PDF, `/edit-pdf`, Browser, Phase 2; "Scope notes for specific tools", Edit PDF.
- "Tool page anatomy" and "States every tool handles": every state; "Details that apply everywhere" (output name).
- "Rules for the code", 1 to 4; "Architecture and tech stack": `@cantoo/pdf-lib` for drawing on pages.
- "Privacy, limits and security", browser tools and whole site.
- "Look and feel", the 4 Dec 2026 Tool workspace look, "How the words should read", "Banned patterns".
- "SEO", every tool page; the hub page for "Edit and sign".
- "Definition of done", each tool.
- "Build phases": Phase 2, catalogue order, rule 3.

## Where files are processed, and new requests

In the visitor's browser only, in the tool worker. No request is added beyond the fixed sets: after every pick, Edit PDF fetches its engine's read set (qpdf), PDF.js's set and the placer's code and styles, whatever the file holds; every job runs in a fresh worker that loads qpdf, pdf-lib and the engine, whatever was placed. `option-values-*.js`, which every tool fetches after a pick, grows by the placement and contents checks a published engine now reads (named in design.md, "Page weight"). The file, its name, its password, the places and the typed words never leave the page and its workers.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026),** "possibly over two or three pull requests".
- **Drag-and-place details (5 Dec 2026).**
- **Fonts for other scripts later (21 Nov 2026):** text takes the standard font's Western European characters only, as Watermark and Sign PDF.
- **Page tools drop passwords and restrictions (13 Nov 2026),** read as covering Edit PDF, which works on pages as Watermark and Sign PDF do (question 12 below asks the owner to confirm).
- **Requests must not depend on the file (22 Nov 2026).**

### Owner questions (each with the default this change uses)

1. **The first published page without images.** Publish Edit PDF with text, rectangles, lines, highlights and whiteout, and add images in the next change, the page saying "Adding a picture is not possible yet."? Or keep the page unpublished until images are built? *Default: publish the four kinds now.*
2. **Whiteout wording.** The placement's hint says "Whiteout hides what is under it from view but does not remove it from the file."; a result note, a question below the tool and the Privacy draft say more. Enough, or a stronger notice (for example a sentence shown each time a whiteout is added)? *Default: as written.*
3. **Colours.** Text, rectangles and lines black; highlights yellow; whiteouts white; no colour choice in the first version? Or offer black, blue and red? *Default: no choice.*
4. **Text.** Helvetica, one line, left-aligned, as large as fits the box with no smallest size (a long text in a narrow box comes out small), at most 200 characters? *Default: as written.*
5. **Lines.** Through the middle of the box, along its longer side, so only across or up and down; no diagonal lines yet? *Default: as written.*
6. **Rectangles.** A 1.5-point outline, not filled? *Default: as written.*
7. **Highlights drawn into the page,** not added as comments (annotations) a reader lists and lets the visitor delete? *Default: drawn.*
8. **Drawing order fixed by kind** (whiteout, highlight, rectangle and line, text), not the order added? *Default: by kind.*
9. **Tagging.** Added text not tagged; shapes, highlights and whiteouts marked as decoration, so a screen reader skips them (and still reads text under a whiteout)? Joins the waiting "Tagging the signature" question. *Default: as written.*
10. **Bounds.** 100 items in all, 200 characters a text, smallest side 6 points? *Default: as written.*
11. **Names and words.** "Edit PDF", "Edit a PDF", "Edit and download", `report-edited.pdf`, the hub words, the result notes (drafts for the owner's text review). *Default: as drafted.*
12. **Passwords and restrictions dropped,** as for the other page tools? *Default: dropped.*
13. **Links, fields and notes above a whiteout** keep working and showing; the page says so. *Default: keep and say so.*
14. **Page weight.** Every tool fetches about 0.4 to 0.6 KB more after a pick (the placement checks join `option-values-*.js`), and Edit PDF fetches the placer (about 7 to 8 KB with its styles). *Default: accept.*

### Owner questions still waiting, touched here

- **Waiting main buttons:** Edit PDF's waits until an item is placed and every text has words. *Default: keep.*
- **Signed files:** the page says a digital signature stops being valid. *Default: saying so is enough for now.*
- **Shared pieces in tool pull requests:** this change rides along no shared piece; `add-placement-contents` comes first on its own.

## Capabilities

### New Capabilities

- `edit-pdf`: what the Edit PDF tool at `/edit-pdf` does, its states, words and limits.

### Modified Capabilities

None. The shared behaviour it uses is specified by `add-page-placement` and `add-placement-contents`.

## Impact

- **New code:** `src/engines/tools/edit-pdf.ts`, `src/content/tools/edit-pdf.md`, `tests/unit/edit-pdf.test.ts`, `tests/e2e/edit-pdf.spec.ts`.
- **Changed code:** `src/tools/registry.ts` (the entry; the "Edit and sign" hub's words), `src/widget/option-values.ts` (Edit PDF's placement line and its kinds' rules), `src/pages/privacy.astro` (draft sentences), `tests/unit/privacy-page.test.ts`, `tests/e2e/uniform-requests.spec.ts` and `tests/e2e/tool-files.ts` (the new page), `tests/e2e/no-upload` lists, `tests/unit/multilingual.test.ts` and the stamp tools' fixture loop (the new tool), `scripts/check-worker.mjs` (the engine's chunk and imports), `tests/fixtures/README.md`.
- **Dependencies:** none new. `@cantoo/pdf-lib`, qpdf and PDF.js are already shipped and listed in `LICENSES.md`.
- **Page weight:** `/edit-pdf` about 80 to 81 KB before a pick (under the 100 KB budget); other pages unchanged before a pick.
