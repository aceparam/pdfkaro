# Proposal

## Why

The owner chose on 5 Dec 2026 ("Edit PDF: drag-and-place first, all five kinds") to build a way to place an item on a page preview before Edit PDF, so that Edit PDF can add text, images, rectangles and lines, highlights and whiteout where the visitor wants them, and Sign PDF can later drop its six fixed edge places (its 21 Nov 2026 "drag placement comes later"). Nothing in the widget can do this today: options are a choice, a text, a drawing pad, a picture or a new password, and pages are shown only as 52 by 68 thumbnails. `SPEC.md` "Build phases" rule 3 says a shared component a tool needs comes in its own pull request first, as the drawing pad, the picture field and the form list did.

## What Changes

- **A sixth kind of option, a placement,** declared in the registry by its words only: a key, a visible label, a hint, the name of one item ("box" in the test entry; "signature", "text" later), the words of its add and remove buttons, the sentence tied to the main button while nothing is placed, and, if the tool wants its own, the sentence for a placement its engine refuses. It may name a condition (`add-option-conditions`). Unlike a drawing it can be used by keyboard and screen reader alone, so it may be a tool's first option.
- **What a placement is, written once** in `src/widget/option-values.ts`: a list of items, each a page number and a box (left, top, width, height) in whole hundredths of a point on the page as shown, upright, measured from its top-left corner. "As shown" is the page after its crop box, its `/Rotate` and its user unit, by the rule `pageBox` in `src/engines/pages.ts` already uses and PDF.js's viewport already follows, so the box the visitor sees is the box the engine draws in. Each tool's most items, smallest side, starting size and whether a box keeps its shape are written there too, by tool and key. The page, the registry test and the engine all read it there; the engine checks every number before it reads the file, and again against each page's real size once it has.
- **A larger preview of one page,** drawn by PDF.js in the tool worker through the same kept document and the same bounded `render` as thumbnails (so the thumbnail cap of entry 48 applies), at the preview's own width times the screen's pixel density, at most 2,048 pixels a side and 4 million pixels. It comes back as a PNG with the page's size in points. A page PDF.js refuses to draw shows a blank paper box of the right shape and a sentence; the item can still be placed by typing.
- **Choosing the page** on a file of any length: "Page 3 of 500" with a typed page number and "Previous page" and "Next page" buttons, never a list of every page.
- **Placing an item, four ways, each enough on its own:**
  - drag the box with a mouse, a pen or one finger, and drag its one corner handle to change its size;
  - tap or click on the page to move the chosen box there (a way with no dragging, for WCAG 2.5.7);
  - with the box focused, the arrow keys move it 1 mm and Shift with an arrow 10 mm;
  - type its distance from the left and top edges, and its width and height, in millimetres.
- **Words, not colour alone:** each box is a button whose name says the item, its page and where it is ("Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 by 15 mm"); after a move by keyboard or pointer the status region says the new place once; a box has a two-line edge (light outside, dark inside) so it shows on any page, and the chosen one also shows its handle and a thicker line.
- **Phone use:** the box and its handle take one finger for themselves (`touch-action: pinch-zoom`), so dragging never scrolls the page while two fingers still zoom it; the rest of the preview keeps the browser's own touch, so the page scrolls past it. One pointer at a time; a second finger during a drag puts the box back where the drag began. The handle's target is 44 by 44 CSS pixels, outside the box's corner, so a small box can still be dragged by its middle. Nothing scrolls sideways at 360px or with text at 200%.
- **Several items** up to the tool's most, one moved at a time (the recommended default, an owner question below): an add button puts a new box in the middle of the shown page, a remove button takes away the chosen one, and a line says how many are on this page and in all.
- **The job's input.** A placement starts empty, and the main button waits while nothing is placed, with the tool's sentence tied to it. Items are kept through Cancel, a failure and "Go back to your file"; cleared by "Start again", removing or replacing the file and a new reading, since they belong to that file's pages. They live in the page's memory and go to the tool worker with the job.
- **A placement the engine refuses** (which the page should never send) fails with a new failure kind: "Where the item goes could not be used. Go back to your file and place it again.", or the tool's own words.
- **A test harness for browser tests.** No page publishes a placement until Edit PDF, so the whole path (pick, preview drawn in the worker, pointer, keyboard, typing, the job, layout and timing) is tested in a harness tool, `harness-placement`, that exists only in a separate test build (`npm run build:harness`, `PDFKARO_HARNESS=1`, into `dist-harness/`). Its test engine draws nothing: it gives back a text file listing each item as the engine read and fitted it, so the end-to-end test checks the engine received exactly what was placed. The published `dist/` never holds the harness tool, page, engine or words, and a check fails if it does.

### Scope

- **Shared code only:** the registry type, `src/widget/option-values.ts`, a new `src/widget/placement.ts`, `src/widget/options.ts`, `src/widget/state.ts`, `src/widget/failures.ts`, `src/widget/thumbnails.ts` (the preview's turn in the queue), the worker's `preview` message (`src/workers/messages.ts`, `worker-core.ts`, `client.ts`), `ToolWorkspace`, `useToolRun`, a new `src/components/PagePlacer/`, and their tests; and a harness tool that only the test build holds.
- **Out of scope:** any tool, page, engine or page text; drawing anything into a PDF (Edit PDF's and Sign PDF's changes); what an item holds (text, picture, colour); turning an item; snapping to edges, the centre or other items; zooming inside the preview; choosing the page from `PageGrid`; moving Sign PDF onto placement (its own change and owner question).

### `SPEC.md` sections

- "Scope notes for specific tools": Edit PDF ("adds text, images, shapes, highlights and whiteout on top of a page") and Sign PDF.
- "Tool page anatomy", parts 4 and 5, and "Details that apply everywhere" (drag with a keyboard way, as for reordering).
- "Rules for the code", 1 to 4 (one registry, engines check what they are sent, the worker draws, late loading).
- "Build phases", rule 3. Edit PDF is a Phase 2 "Edit and sign" tool, after Fill a form in catalogue order; this change comes before it.
- "What we are building", rule 5, "Works on a phone".
- "Look and feel", and the 4 Dec 2026 Tool workspace look; "Banned patterns".
- "Privacy, limits and security": browser tools, the Content Security Policy.
- "Definition of done": keyboard alone and screen reader, contrast, never blocking the page for more than 100 ms (judged on our own code, owner 30 Nov 2026).
- "SEO": a tool page under 100 KB before a file is chosen.

## Where files are processed, and new requests

No file is processed by this change except the page preview, which PDF.js draws in the tool worker from the copy it already holds for thumbnails. No request is added: the preview uses PDF.js and its helper data, which every PDF tool page already fetches after every pick (`add-uniform-requests`), and the placer's own code is fetched at the first pick on any tool whose options hold a placement, whatever the file holds, so which site files are fetched still does not depend on the file. Placements are numbers in the page's memory; previews are PNG bytes shown through a `blob:` address that is revoked when replaced or forgotten. Neither is written to storage, the address, the title or the console.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched. These owner questions are, each with the default this change uses:

1. **One item or several per page** (new). Default: several, up to each tool's most (`maxItems`), one moved at a time; Sign PDF would set 1. Edit PDF's "All five" needs a text box and a whiteout on the same page.
2. **Resize handles or a typed size only** (new). Default: one handle, at the box's bottom-right corner, with a 44 px target, plus typed width and height. Four or eight handles do not fit a small box on a phone.
3. **Snapping** (new). Default: none. Boxes are only kept inside the page; nothing jumps to an edge, the centre or another box.
4. **Units for the typed fields** (new). Default: millimetres on every page, one decimal shown, Letter pages included; inches or points would follow the page's paper.
5. **Keyboard steps** (new). Default: 1 mm, and 10 mm with Shift.
6. **Tap to place** (new). Default: a tap or click on the page moves the chosen box's middle there; with no box chosen it does nothing (it never adds one).
7. **Waiting main buttons** (waiting): touched in kind; a placement holds the main button while nothing is placed, as a drawing does.
8. **Shared pieces in tool pull requests** (waiting): this change follows `SPEC.md` and comes first, on its own.
9. **Sign PDF's fixed places** (21 Nov 2026): unchanged here. Moving Sign PDF onto placement is its own change, with its own question.

The agent's own choices, named in the pull request: hundredths of a point from the top-left of the page as shown; a two-line box edge; the preview's caps; the page field with Previous and Next; a harness build for browser tests; `PagePlacer` in its own folder, loaded at pick time; the `placement-refused` failure. No open decision needs more than its assumed default.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`: new requirements "A placement a tool needs", "A larger page preview" and "A placement the engine refuses".
- `tool-registry`: a new requirement, "Placements are declared in the registry".
- `tool-engines`: a new requirement, "Placements are read on the page as shown".
- `privacy`: a new requirement, "Placements and page previews stay in the browser".
- `quality-gates`: a new requirement, "A shared piece with no published page is tested in a harness".

## Impact

- **New code:** `src/components/PagePlacer/` (component and CSS Module), `src/widget/placement.ts`, the harness (`src/harness/`: the test tool's registry entry and words, its engine `src/harness/engine.ts`, outside the `src/engines/tools/` folder the worker globs, both reached only when `import.meta.env.PDFKARO_HARNESS` is set, so a production build drops them), `tests/unit/placement.test.ts`, `tests/unit/preview.test.ts`, `tests/e2e/harness/placement.spec.ts`, `scripts/check-harness.mjs`.
- **Changed code:** `src/tools/registry.ts` (`PlacementOption`), `src/widget/option-values.ts` (`Place`, `PlacementRule`, `optionPlacements`, `placementRule`, `acceptedPlacements`, `fitPlace`, `layerHundredths`, `placeToLayer`, `PlacementRefused`), `src/widget/options.ts`, `src/widget/state.ts` (`placement-set`, `choices` may hold placements, the `placement-refused` kind), `src/widget/failures.ts`, `src/widget/thumbnails.ts`, `src/workers/messages.ts`, `worker-core.ts`, `client.ts`, `ToolWorkspace`, `useToolRun` (`setPlacement`, `askPreview`), `astro.config.mjs` (harness integration), `playwright.config.ts` (a `harness` project), `package.json` (`build:harness`), `src/workers/tool.worker.ts` (the harness engine only under the flag) and `src/workers/libraries.ts`, and the registry, options, state, failures, messages, worker and component tests.
- **Other tools:** no change in behaviour; their tests must pass unchanged.
- **Page weight:** no published page changes before a pick (see design.md, "Page weight").
- **No new dependency.**
