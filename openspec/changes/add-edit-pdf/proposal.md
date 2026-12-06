# Proposal

## Why

Edit PDF (`/edit-pdf`) is the next Phase 2 row in catalogue order: fifth under "Edit and sign", after Fill a form (`CLAUDE.md` entry 43). `SPEC.md` "Scope notes" says it "adds text, images, shapes, highlights and whiteout on top of a page. Rewriting the existing text of a PDF in place is out of scope." The owner chose on 5 Dec 2026 to build drag-and-place first and then "All five" kinds (text, images, rectangles and lines, highlights and whiteout), "possibly over two or three pull requests". Drag-and-place is merged (`add-page-placement`, entry 52), and the per-item kinds and words it lacked come in `add-placement-contents`, the shared change this one builds on.

## How the work is split, and why

Four pull requests after drag-and-place (`add-page-placement`, merged), each one tool or one shared piece, as `SPEC.md` "Build phases" rules 1 and 3 ask. The owner said "possibly over two or three pull requests" on 5 Dec 2026; rule 3 makes the two shared pieces their own pull requests, so it takes four; the owner's answer of 6 Dec 2026 ("Publish now, images later") names the last two as their own pull requests (a shared per-item picture piece, then `add-edit-pdf-images`):

1. **`add-placement-contents`** (shared, first, harness only): kinds of item, the words an item holds and a kind's fixed note, in the placement. Needed by every kind; it has no published page.
2. **`add-edit-pdf`** (this change): the published page, with **text, rectangles, lines, highlights and whiteout**, four of the owner's five kinds (rectangles and lines counted as one). Each is drawn with pdf-lib through the existing `stampPages` step, with nothing chosen per item but its place and, for text, its words.
3. **A shared per-item picture piece** (later): an image item needs a picture of its own for each item, while the shared picture option holds one picture beside the file (`add-picture-option`). A picture per placed item, held by index beside the files and read in the worker by Image to PDF's reader, is a shared piece, so it comes in its own pull request.
4. **`add-edit-pdf-images`** (later): images, reusing that piece and Sign PDF's picture steps (`jpegForPdf`, `pngForPdf`, `orientedMatrix`, `sharedBytes`).

The owner chose on 6 Dec 2026 to publish `/edit-pdf` after pull request 2 ("Publish now, images later"); until pull request 4 ships, the page says a picture cannot be added yet.

## What Changes

- **A new tool, Edit PDF,** in the registry: group "Edit and sign", after Fill a form, phase 2, browser, one PDF in, `report-edited.pdf` out. Heading "Edit a PDF", title "Edit a PDF in your browser - PDFkaro".
- **One option, a placement with five kinds** (`add-placement-contents`): "Text", "Rectangle", "Line", "Highlight", "Whiteout" in the drop-down, text first and chosen; the page's sentence, summary, description and hub words say "rectangles", leaving "box" for a placed outline. Items are placed on a large preview of any page by drag, tap, arrow keys or typed millimetres (`add-page-placement`). A text item holds its words, typed in its own field. The main button waits until an item is placed and every text has words.
- **What each kind draws,** above the page's own content, through `stampPages` (one layer per chosen page; pages with no item are not touched):
  - **Text:** the words in black Helvetica, a standard font not put inside the file, on one line, as large as fits the box, left-aligned and centred up and down; Western European characters only (issue #20), at most 200 characters.
  - **Rectangle:** a black outline 1.5 points wide, inside the box, not filled.
  - **Line:** a black line 1.5 points wide through the middle of the box, along its longer side.
  - **Highlight:** the box filled with yellow, multiplied with what is under it so text under it stays readable.
  - **Whiteout:** the box filled with white, covering what is under it from view.
  - Drawn in a fixed order on each page, whiteouts first, then highlights, rectangles and lines, then text, so a text placed on a whiteout always shows. Rectangles, lines, highlights and whiteouts are marked as decoration (artifacts); text is page content, not tagged, as Sign PDF's signature is.
- **Whiteout is not redaction, and the page says so** (owner, 6 Dec 2026, "Add the sentence"): in the placement's hint; in one fixed sentence shown under every whiteout item whenever it is chosen and read with its box ("Whiteout only hides what is under it. The words stay in the file and can still be found or copied. Do not use it to hide private details."); in the first result note; in the questions below the tool; and in the Privacy draft. The hint and the item's sentence say it is not removed and can still be found or copied; the first result note, the questions and the Privacy draft give the full facts, in plain words: what is under a whiteout stays in the new file and anyone who has the file can get it back; ordinary PDF readers can find, select and copy the covered text, and screen readers read it; links, form fields with their values, and notes are drawn above the page, so a whiteout does not cover them and they still show and work.
- **Stored page thumbnails removed** from every page Edit PDF draws on, in the same capped update, so a reader's thumbnail sidebar cannot show what a whiteout covers (stage 1, privacy).
- **The new file** keeps every page and everything on it (text, links, form fields and values, notes, bookmarks, attachments, details, tags); has no password and no restrictions; keeps no earlier saved version, so a digital signature stops being valid, as the page says.
- **Bounds:** at most 100 items in all, at most 200 characters a text, a smallest side of 6 points (about 2 mm), all checked by the engine before it reads the file. The size budget of `stampPages` is sized by the pages drawn on, not every page of the file (stage 1, security), through a new optional setting Sign PDF does not use.
- **"Go back to your file" on the result** (`Result`'s `onBack`, as Fill a form), keeping every item and its words, because the preview shows outlines only and the visitor sees the drawn text first in the download.
- **Page text** below the tool (250 to 500 words, marked as a draft), the "Edit and sign" hub's words naming the new tool (drafts), and the Privacy draft's new sentences, including those carried forward from `add-page-placement`.

### Scope

- **In:** the registry entry, `src/engines/tools/edit-pdf.ts`, two optional settings in the shared drawing step `stampPages` (`leave`, keys removed from each page drawn on; `budget: 'chosen'`), its tests, the page text, the hub words, the Privacy draft sentences, the end-to-end, no-upload and uniform-request tests.
- **Out:** images (pull requests 3 and 4); next steps after the result, which stay a Phase 1 open item for every tool, so Edit PDF does not pass "Definition of done" until they are built; choosing a colour, a font, a size, a line width or a fill; text on several lines; diagonal lines, circles, arrows or free drawing; editing or removing the PDF's own text or pictures (out of scope by `SPEC.md`); real redaction (the separate Phase 2 Redact tool); changing an item after the job (a new job from the original file is needed); moving Sign PDF onto the placement.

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

In the visitor's browser only, in the tool worker. No request is added beyond the fixed sets: after every pick, Edit PDF fetches its engine's read set (qpdf), PDF.js's set and the placer's code and styles, whatever the file holds; every job runs in a fresh worker that loads qpdf, pdf-lib and the engine, whatever was placed. `option-values-*.js`, which every tool fetches after a pick, grows only by Edit PDF's own rule line (about 22 B, measured by the architect), since the checks the engine reads live in `src/engines/places.ts` (`add-placement-contents`). The file, its name, its password, the places and the typed words never leave the page and its workers.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026),** "possibly over two or three pull requests".
- **Drag-and-place details (5 Dec 2026).**
- **Answered on this plan (6 Dec 2026):**
  - **"Publish now, images later"** (was question 1): `/edit-pdf` is published with text, rectangles, lines, highlights and whiteout, saying a picture cannot be added yet; images follow in their own pull requests.
  - **"Add the sentence"** (was question 2; first "Hint, note, FAQ", then re-asked with the reviewers' reasons): keep the hint, the result note, the FAQ and the Privacy wording, and also show one fixed sentence under each whiteout item whenever it is chosen, read with its box, not a pop-up.
  - **"No choice for now"** (was question 3): no colour choice.
  - **"Drawn into the page"** (was question 7): highlights are drawn, not added as comments.
- **Fonts for other scripts later (21 Nov 2026):** text takes the standard font's Western European characters only, as Watermark and Sign PDF.
- **Page tools drop passwords and restrictions (13 Nov 2026),** read as covering Edit PDF, which works on pages as Watermark and Sign PDF do (question 12 below asks the owner to confirm).
- **Requests must not depend on the file (22 Nov 2026).**

### Owner questions for the pull request (each with the default this change uses; numbers kept from the stage 1 plan)

4. **Text.** Helvetica, one line, left-aligned, filling the box's height unless too long for its width, with no smallest size, at most 200 characters? (Not asked at stage 1.) *Default: as written.*
5. **Lines.** Through the middle of the box, along its longer side, so only across or up and down; no diagonal lines yet? *Default: as written.*
6. **Rectangles.** A 1.5-point outline, not filled? *Default: as written.*
8. **Drawing order fixed by kind** (whiteout, highlight, rectangle and line, text), not the order added? *Default: by kind.*
9. **Tagging.** Added text not tagged; shapes, highlights and whiteouts marked as decoration, so a screen reader skips them (and still reads text under a whiteout)? Joins the waiting "Tagging the signature" question. *Default: as written.*
10. **Bounds.** 100 items in all, 200 characters a text, smallest side 6 points? *Default: as written.*
11. **Names and words.** "Edit PDF", "Edit a PDF", "Edit and download", `report-edited.pdf`, the kind names (including "Whiteout", where visitors in India may say "whitener"), the whiteout sentence, the hub words and the result notes (drafts for the owner's text review). *Default: as drafted, "Whiteout" as `SPEC.md` says.* Also for the text review: the hint's "Whiteout hides what is under it from view" is broad, since links, form fields and notes over the page still show; a narrower wording (for example "covers the page's own text and pictures") could replace it without lengthening the hint.
12. **Passwords and restrictions dropped,** as for the other page tools? *Default: dropped.*
13. **Links, fields and notes above a whiteout** keep working and showing; the page says so. *Default: keep and say so.*
14. **Page weight.** As built (design.md, departure 3): after a pick every tool fetches 107 B more (the workspace chunk holds Edit PDF's rule line and offers "Go back to your file" after a placement tool's result); the engines that import `option-values-*.js` (Add page numbers, Compress to a target size, Flatten PDF and Fill a form through `fields-*.js`, Fill a form, Protect with a password, Resize pages, Sign PDF, Watermark, and Edit PDF itself) fetch 126 B more in it, once an engine reads the placement rules through `places.ts`; the stamp tools' `stamp-*.js` is 116 B larger; and `/edit-pdf` also fetches the placer (about 8 KB with its styles). The 126 B could be avoided by moving `optionPlacements` and `placementRule` into a file of their own, left for when Sign PDF adopts the placement. *Default: accept.*
15. **Stored page thumbnails** are removed from every page Edit PDF draws on (a reader could otherwise show the uncovered page in its sidebar), and the page says so. *Default: remove.*

### Owner questions still waiting, touched here

- **Waiting main buttons:** Edit PDF's waits until an item is placed and every text has words. *Default: keep.*
- **Signed files:** the page says a digital signature stops being valid. *Default: saying so is enough for now.*
- **Shared pieces in tool pull requests:** `add-placement-contents` comes first on its own; two small optional settings ride along in the shared `stampPages` step (`leave` and `budget: 'chosen'`), as `only` and `sharedBytes` rode along with Sign PDF, with no change for the tools already using it.
- **Next steps after the result** (a Phase 1 open item for every tool): not built here; Edit PDF does not pass "Definition of done" until they are.

## Capabilities

### New Capabilities

- `edit-pdf`: what the Edit PDF tool at `/edit-pdf` does, its states, words and limits.

### Modified Capabilities

- `tool-engines`: a new requirement, "A drawing tool may remove page keys and budget by the pages it draws on" (the two optional `stampPages` settings). The rest of the shared behaviour Edit PDF uses is specified by `add-page-placement` and `add-placement-contents`.

## Impact

- **New code:** `src/engines/tools/edit-pdf.ts`, `src/content/tools/edit-pdf.md`, `tests/unit/edit-pdf.test.ts`, `tests/e2e/edit-pdf.spec.ts`.
- **Changed code:** `src/tools/registry.ts` (the entry; the "Edit and sign" hub's words), `src/widget/option-values.ts` (Edit PDF's placement line and its kinds' rules), `src/pages/privacy.astro` (draft sentences), `tests/unit/privacy-page.test.ts`, `tests/e2e/uniform-requests.spec.ts` and `tests/e2e/tool-files.ts` (the new page), `tests/e2e/no-upload` lists, `tests/unit/multilingual.test.ts` and the stamp tools' fixture loop (the new tool), `src/engines/stamp.ts` (`leave`, `budget`), `tests/unit/stamp*.test.ts`, `scripts/check-worker.mjs` (the engine's chunk and imports), `tests/fixtures/README.md`, `src/components/ToolWorkspace/ToolWorkspace.tsx` ("Go back to your file" on a placement tool's result, design departure 5).
- **Dependencies:** none new. `@cantoo/pdf-lib`, qpdf and PDF.js are already shipped and listed in `LICENSES.md`.
- **Page weight:** `/edit-pdf` about 80 to 81 KB before a pick (under the 100 KB budget); other pages unchanged before a pick.
