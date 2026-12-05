# Proposal

## Why

The owner chose on 5 Dec 2026 ("Edit PDF: drag-and-place first, all five kinds") to build a way to place an item on a page preview before Edit PDF, so that Edit PDF can add text, images, rectangles and lines, highlights and whiteout where the visitor wants them, and Sign PDF can later drop its six fixed edge places (its 21 Nov 2026 "drag placement comes later"). Nothing in the widget can do this today: options are a choice, a text, a drawing pad, a picture or a new password, and pages are shown only as 52 by 68 thumbnails. `SPEC.md` "Build phases" rule 3 says a shared component a tool needs comes in its own pull request first, as the drawing pad, the picture field and the form list did.

## What Changes

- **A sixth kind of option, a placement,** declared in the registry by its words only: a key, a visible label, a hint, the name of one item and of several ("box" and "boxes" in the test entry; "signature", "text box" later), the words of its add button, the sentence tied to the main button while nothing is placed, and, if the tool wants its own, the sentence for a placement its engine refuses. It may name a condition (`add-option-conditions`). Unlike a drawing it can be used by keyboard and screen reader alone, so it may be a tool's first option.
- **What a placement is, written once** in `src/widget/option-values.ts`: a list of items, each a page number and a box (left, top, width, height) in whole hundredths of a point on the page as shown, upright, measured from its top-left corner. "As shown" is the page after its crop box, its `/Rotate` and its user unit, by the rule `pageBox` in `src/engines/pages.ts` already uses and PDF.js's viewport already follows, so the box the visitor sees is the box the engine draws in. Each tool's most items, smallest side, starting size and whether a box keeps its shape are written there too, by tool and key. The page, the registry test and the engine all read it there; the engine checks every number before it reads the file, and again against each page's real size once it has (`fitPlace` and `placeToLayer`, which only engines use, sit in their own `src/engines/places.ts`, so they are not fetched by every page and `pages-*.js` stays as it is).
- **A larger preview of one page,** drawn by PDF.js in the tool worker through the same kept document and the same bounded `render` as thumbnails (so the thumbnail cap of entry 48 applies), at the preview's own width times the screen's pixel density, at most 2,048 pixels a side and 4 million pixels. PDF.js's own canvas budget for it is four times the preview's pixels, not the 16 million pixels a converted picture may have. It comes back as a PNG with the page's size in points, under the same time limit as a thumbnail (a drawing that runs too long ends the reading worker, and that page is not asked for again for that file), one drawing at a time, which the worker itself enforces. A page PDF.js refuses to draw shows a blank paper box of the right shape with a visible sentence in it; the item can still be placed by typing.
- **Choosing the page** on a file of any length: "Page 3 of 500" with a typed page number and "Previous page" and "Next page" buttons, never a list of every page.
- **Placing an item, four ways, each enough on its own:**
  - drag the box with a mouse, a pen or one finger, and drag its one corner handle to change its size;
  - tap or click on the page to move the chosen box there (a way with no dragging, for WCAG 2.5.7);
  - with the box focused, the arrow keys move it 1 mm and Shift with an arrow 10 mm;
  - type its distance from the left and top edges, and its width and height, in millimetres.
- **Words, not colour alone:** each box is a button whose name says the item, its page and where it is ("Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall"); after a move by keyboard or pointer the status region says the new place once, and is the one place a keyboard move is said; a box has a two-line edge (white outside, near-black inside, fixed colours that do not follow dark mode, since the page under it stays paper) so it shows on any page, and the chosen one also shows its handle and a thicker line; its focus ring is drawn in the same two fixed colours.
- **Phone use:** the box and its handle take one finger for themselves (`touch-action: pinch-zoom`), so dragging never scrolls the page while two fingers still zoom it; the rest of the preview keeps the browser's own touch, so the page scrolls past it. One pointer at a time; a second finger during a drag puts the box back where the drag began. The handle's target is 44 by 44 CSS pixels, outside the box's corner, moved inward when that corner is near the frame's edge so it is never cut off, so a small box can still be dragged by its middle. Every other control is at least 44 px tall. Nothing scrolls sideways at 360px or with text at 200%.
- **Several items** up to the tool's most, one moved at a time (owner, 5 Dec 2026): an add button puts a new box in the middle of the shown page, or 10 mm down and right of the last one added there so it never covers it, and moves focus to it; a remove button, named for the chosen item ("Remove box 2"), takes it away; smaller boxes sit above larger ones and the chosen box above all, so each can be reached by finger; and a line says how many are on this page and in all.
- **The job's input.** A placement starts empty, and the main button waits while nothing is placed, with the tool's sentence tied to it; it also waits while a typed field holds a value that does not fit, with that field's sentence, so the place sent is always the place shown. Items are kept through Cancel, a failure and "Go back to your file"; cleared by "Start again", removing or replacing the file and a new reading, since they belong to that file's pages. They live in the page's memory and go to the tool worker with the job.
- **A placement the engine refuses** (which the page should never send) fails with a new failure kind and a fixed sentence built from the item's name, "Where the box goes could not be used. Go back to your file and place it again.", or the tool's own words; it never holds page sizes or values sent.
- **A test harness for browser tests.** No page publishes a placement until Edit PDF, so the whole path (pick, preview drawn in the worker, pointer, keyboard, typing, the job, layout and timing) is tested in two harness tools, `harness-placement` and `harness-placement-shape` (a box that keeps its shape), that exist only in a separate test build (`npm run build:harness`, `PDFKARO_HARNESS=1`, into `dist-harness/`). Their pages are added by an Astro integration only in that build (`injectRoute`), so `src/tools/registry.ts`, the tool route, the home page, the hubs and the sitemap stay untouched. Their test engine draws nothing: it gives back a text file listing each item as the engine read and fitted it, so the end-to-end test checks the engine received exactly what was placed. The published `dist/` never holds the harness tools, page, engine or words: the build itself fails if a harness module reaches its output, and a check of `dist/` fails too, in CI and before the preview is uploaded.

### Scope

- **Shared code only:** the registry type, `src/widget/option-values.ts`, a new `src/widget/placement.ts`, `src/widget/options.ts`, `src/widget/state.ts`, `src/widget/failures.ts`, `src/widget/thumbnails.ts` (the preview's turn in the queue), the worker's `preview` message (`src/workers/messages.ts`, `worker-core.ts`, `client.ts`), `ToolWorkspace`, `useToolRun`, a new `src/components/PagePlacer/`, and their tests; and a harness tool that only the test build holds.
- **Out of scope:** any tool, page, engine or page text; drawing anything into a PDF (Edit PDF's and Sign PDF's changes); what an item holds (text, picture, colour), though design decision 10 records how Edit PDF will tie it to items; turning an item; snapping to edges, the centre or other items (owner, 5 Dec 2026: none); zooming inside the preview; undo; choosing the page from `PageGrid`; moving Sign PDF onto placement (its own change and owner question; its six fixed places of 21 Nov 2026 are unchanged here).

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

No file is processed by this change except the page preview, which PDF.js draws in the tool worker from the copy it already holds for thumbnails. No request is added: the preview uses PDF.js and its helper data, which every PDF tool page already fetches after every pick (`add-uniform-requests`), and the placer's own code is fetched once, at the first pick on any tool whose options hold a placement, whatever the file holds, and never fetched again by a later render if that first fetch fails (it fails as the existing `engine-load` failure for every file alike), so which site files are fetched still does not depend on the file. Placements are numbers in the page's memory; previews are PNG bytes shown through a `blob:` address that is revoked when replaced, when the file is forgotten and when the page is left. Neither is written to storage, the address, the title or the console. No Privacy page words are needed in this change, since no published tool has a placement; design.md "Carried forward" lists what Edit PDF's change must add.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026):** drag with a mouse or finger, a keyboard way with arrow keys, and a typed position.
- **Drag-and-place details (5 Dec 2026),** answered on this plan, each the plan's default:
  1. **Several items per page,** one moved at a time, each tool setting its own most (`maxItems`; Sign PDF would set 1).
  2. **One corner handle** at the box's bottom-right, with a 44 px target, plus typed width and height.
  3. **Millimetres everywhere,** one decimal shown, Letter pages included (so a visitor used to inches types millimetres).
  4. **No snapping:** boxes are only kept inside the page; nothing jumps to an edge, the centre or another box.
  5. **Arrow keys** move 1 mm, or 10 mm with Shift.
  6. **A tap** or click on the page moves the chosen box's middle there, and does nothing when no box is chosen (it never adds one).

### Owner questions still waiting, touched here

1. **Waiting main buttons** (waiting): this change adds one more kind of waiting main button. A placement holds the main button while nothing is placed, as a drawing does, and while a typed field holds a value that does not fit. Default: keep it so, as for the other waiting buttons.
2. **Shared pieces in tool pull requests** (waiting): this change follows `SPEC.md` and comes first, on its own.

No question blocks the build: both are default-keep questions for the pull request.

### The agent's own choices, named in the pull request

Hundredths of a point from the top-left of the page as shown; a two-line box edge in two fixed colours that do not follow dark mode (two new site tokens, held by the palette test against a white and a black page); the preview's caps, its time limit and its own canvas budget; the page field with Previous and Next; a new box 10 mm down and right of the last one added on its page, smaller boxes above larger ones; focus to the add button once the file is read and to the new box after Add; the main button held while a typed field holds a value that does not fit; the preview at most three quarters of the window's height (`75svh`; the drawing pad uses 60% of a short screen, but a placement must leave room to scroll past a large box); a tap moves the chosen box with no undo, accepted for now, and a tap that only stops a scroll does not count; a harness build for browser tests, its route injected only there; `PagePlacer` in its own folder, loaded once at pick time; the `placement-refused` failure. No open decision needs more than its assumed default.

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

- **New code:** `src/components/PagePlacer/` (component and a plain stylesheet, `PagePlacer.css`, every class prefixed `pp-`), `src/engines/places.ts` (`fitPlace`, `placeToLayer`), `src/widget/placement.ts`, `src/hooks/load-once.ts` (the placer's one import per page load), the harness (`src/harness/`: the two test tools' entries and words `tools.ts`, its page `page.astro`, its engine `engine.ts`, outside the `src/engines/tools/` folder the worker globs, each exporting one sentinel string; the page is reached only through the harness build's injected route, the engine only when `import.meta.env.PDFKARO_HARNESS` is true, so a production build drops them), `tests/unit/placement.test.ts`, `tests/unit/preview.test.ts`, `tests/unit/harness-engine.test.ts`, `tests/e2e/harness/placement.spec.ts`, `tests/e2e/harness/performance.spec.ts`, `scripts/check-harness.mjs`, `scripts/built-files.mjs` (which built files a page reaches and which load after a pick, written once for `page-weight.mjs` and `check-harness.mjs`), `scripts/harness-guard.mjs` (the build's guard plugin and its report).
- **Changed code:** `src/tools/registry.ts` (`PlacementOption`, a type only; no flag and no harness entry), `src/widget/option-values.ts` (`Hundredths`, `Place`, `PlacementRule`, `optionPlacements`, `placementRule`, `acceptedPlacements`, `layerHundredths`, `PlacementRefused`), `src/engines/thumbnail.ts` (`size(page)`, a `preview` drawing with its own canvas budget), `src/widget/options.ts`, `src/widget/state.ts` (`placement-set`, `choices` may hold placements, the `placement-refused` kind), `src/widget/failures.ts`, `src/widget/thumbnails.ts`, `src/workers/messages.ts`, `worker-core.ts` (`KeptDocument.size`, one drawing chain), `client.ts` (the preview's time limit), `tool.worker.ts` (the kept-document wrapper passes `size`; the harness engine only under the flag), `ToolWorkspace`, `useToolRun` (`setPlacement`, `askPreview`, the preview address revoked in `clear`), `src/styles/site.css` (two fixed placement tokens), `src/env.d.ts` (the flag's type), `tsconfig.json` (`dist-harness` excluded), `astro.config.mjs` (the flag always defined as a constant; the harness integration; a guard plugin on both the page and the worker bundles; a fixed name for the picker's chunk), `vitest.config.ts` (the flag defined as true for unit tests), `eslint.config.*` (the engine rules also on `src/harness/engine.ts`), `scripts/page-weight.mjs` (reads `loadedLater` and the page reach from `built-files.mjs`, which names the placer chunk and its CSS), `scripts/check-base.mjs`, `scripts/check-worker.mjs` (the placer chunk imports no engine), `playwright.config.ts` (the `harness-phone`, `harness-desktop`, `harness-performance` and `harness-firefox` projects, a second web server, and `E2E_PORT` and `HARNESS_PORT` to choose their ports), `tests/e2e/sign-pdf.spec.ts` (two hard-coded `localhost:4321` addresses follow `E2E_PORT`), `package.json` (`build:harness`, `check:harness`), `.github/workflows/ci.yml` and `pages.yml` (`check:harness`), `.gitignore` (`dist-harness/`), `tests/e2e/no-upload.ts` and `tests/e2e/tool-files.ts` (a root folder setting), and the registry, palette, options, state, failures, messages, worker and component tests.
- **Other tools:** no change in behaviour; their tests must pass unchanged.
- **Page weight:** no published page changes before a pick beyond rounding; after a pick every tool fetches about 3.0 KB more (design.md, "Page weight" and departure 9).
- **No new dependency.**
