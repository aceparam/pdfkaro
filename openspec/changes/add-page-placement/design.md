# Design

## Context

- **Options today.** `ToolOption = ChoiceOption | TextOption | DrawingOption | PictureOption | NewPasswordOption` (`src/tools/registry.ts`), each with an optional `when`. Each kind's limits are written once in `src/widget/option-values.ts` by tool id and key (`optionValues`, `optionTexts`, `optionDrawings`, `optionPictures`, `optionPasswords`) with an engine-side check (`acceptedValue`, `acceptedText`, `acceptedDrawing`, …) that reads only own keys and checks sizes before contents. `src/widget/options.ts` decides what is shown, held and sent (`shownOptions`, `optionsHold`, `optionsToSend`, `jobOptions`); `State.choices` holds `string | Drawing` by key (`src/widget/state.ts`), kept through Cancel, a failure and "Choose another file", cleared by "Start again" and removing the last file. The run message's `options` is a plain object the worker checks only for being one (`isToWorker`) and hands to the engine.
- **The drawing pad** (`add-drawing-option`) set the pattern this change follows: pointer rules as plain functions (`src/widget/drawing.ts`: `padPoint`, `extendLine`, `withLine`), the stroke in progress in a ref with one dispatch when it ends, `touch-action: none`, one primary pointer with capture, and a component that holds only wiring (`src/components/DrawingPad/`).
- **Where a page is shown.** `pageBox` in `src/engines/pages.ts` reads `/Rotate`, `/MediaBox`, `/CropBox` and `/UserUnit` by PDF.js's rules and gives `PagePlace`: `turn`, the shown `box` in the page's own units, `unit`, and the layer's `width` and `height` in points, upright. `stampPages` (`src/engines/stamp.ts`) draws on a pdf-lib page of exactly that size and places it through `layerMatrix(place)`, so every drawing tool already works in "points on the page as shown, upright, origin bottom-left". PDF.js 6.5.438's `getViewport({ scale: 1 })` multiplies by `userUnit` and swaps sides for 90 and 270, so its `width` and `height` are the same two numbers.
- **Thumbnails.** The page asks for one at a time (`src/widget/thumbnails.ts`: `want`, `next`, `started`, `finished`), with `{ type: 'thumbnail', page, box, documentKey }` (`src/workers/messages.ts`, box sides 16 to 400); the worker draws through one kept `OpenDocument` (`src/engines/thumbnail.ts`, `render(page, box)`), bounded by the PDF.js guard of `add-thumbnail-cap`, and answers PNG bytes or `null`; `useToolRun` shows them through `blob:` addresses it revokes (`forgetThumbnails`). The thumbnail box is 104 by 136.
- **Uniform requests.** Every PDF tool page fetches PDF.js's set after every pick, whatever the file (`add-uniform-requests`); a chunk fetched only when options show would depend on the file, since a damaged file never shows them.
- **Content Security Policy.** `img-src 'self' blob:`, no inline style in built HTML (`check:csp`). The workspace renders only on the client, after a pick, so a React `style` prop (set through the CSSOM, as `ProgressBar` does) is never in served HTML.
- **No published tool uses a placement** until `add-edit-pdf`; the drawing pad, the picture field and the form list were all merged that way, but this component's risk is in pointer, keyboard and layout behaviour that unit tests cannot reach (there is no DOM render harness, `add-tool-options`).

## Goals / Non-Goals

**Goals:**
- One rule for where a box is, written once, that the page shows and the engine draws identically on every page shape, turn and unit.
- Four ways to place, each enough alone: drag, tap, arrow keys, typing; usable with one thumb at 360px, by keyboard alone and with a screen reader.
- A preview sharp enough to place by on a phone, drawn within the thumbnail cap, never blocking the page.
- A check in the engine that no message, however crafted, can turn into an absurd box.
- Browser tests of the whole path before Edit PDF, with nothing of the harness in the published site.

**Non-Goals:**
- What an item holds or how it is drawn into the PDF (Edit PDF, Sign PDF); turning items; snapping; zoom inside the preview; undo; a page chooser built on `PageGrid`; moving Sign PDF onto placement.

## Decisions

### 1. A sixth option kind

```ts
/**
 * Items placed on the pages of the tool's one PDF, each a box on one page. It is the job's input: it starts empty,
 * and the main button waits until an item is placed. Its limits are written once, in src/widget/option-values.ts
 * (`optionPlacements`); the registry holds only its words. It works by keyboard and screen reader, so it may be first.
 */
export type PlacementOption = {
  kind: 'placement';
  /** The key the engine receives: `places`. No page preset of the tool uses it. */
  key: string;
  /** Above the preview, naming it: "Where to put the text". */
  label: string;
  /** Under the preview: how to place, and the keyboard way. */
  hint: string;
  /** One item, in a box's name and in sentences: "box", "text box", "signature". */
  itemName: string;
  /** The add button: "Add a box on this page". */
  addLabel: string;
  /** The remove button, for the chosen item: "Remove this box". */
  removeLabel: string;
  /** Tied to the main button while nothing is placed: "Add a box first." */
  emptySentence: string;
  /** When the engine refuses the placement. Left out: "Where the item goes could not be used. Go back to your file and place it again." */
  refusedSentence?: string;
  when?: OptionCondition;
};
```

Alternatives: a working-area mode like `formFields` (rejected: Sign PDF's later use is one more option beside its choices, and options already carry keep, reset, hold and send); an option per item (rejected: the count changes as the visitor adds). The shared words that are the same for every tool (field labels, "Page 3 of 12", the move sentences) are written once in `src/widget/placement.ts` as drafts for the owner, as `failures.ts` holds shared sentences.

### 2. Where a box is: one rule, written once (`src/widget/option-values.ts`)

```ts
/** A whole number of hundredths of a point. */
export type Hundredths = number;
/** One placed item: its page (from 1) and its box on that page as shown, upright, from the top-left corner. */
export type Place = { page: number; left: Hundredths; top: Hundredths; width: Hundredths; height: Hundredths };
export type PlacementRule = {
  maxItems: number;           // 1 to 1,000
  minSide: number;            // points, 1 to 144
  initial: { width: number; height: number }; // points, each at least minSide
  keepShape: boolean;         // the handle keeps width:height (a signature picture)
};
export const optionPlacements: PlacementTable = {}; // no published tool; the harness adds its line only under the flag
export function placementRule(tool, key, table = optionPlacements): PlacementRule | undefined;
/** The layer's side in hundredths, as both the page and the engine count it: floor(side × 100 + 1e-6). */
export function layerHundredths(side: number): Hundredths;
/** For an engine, before it reads the file: the list when it is one under the tool's rule; else undefined. */
export function acceptedPlacements(tool, key, value, table = optionPlacements): readonly Place[] | undefined;
/** For an engine, once it has the page's `PagePlace`: the place held inside it, or undefined when it does not fit. */
export function fitPlace(place: Place, layer: { width: number; height: number }): Place | undefined;
/** The box in pdf-lib's layer units: points from the bottom-left, as `stampPages`' `draw` receives its page. */
export function placeToLayer(place: Place, layer: { width: number; height: number }): { x: number; y: number; width: number; height: number };
export class PlacementRefused extends Error { override name = 'PlacementRefused'; }
```

- **Points on the page as shown, upright.** It is exactly the layer `stampPages` already draws on (`PagePlace.width`, `height`), and exactly PDF.js's viewport at scale 1, so the page needs no `/Rotate`, crop box or user-unit arithmetic of its own: it scales the viewport size to the preview. The engine maps to its own coordinates through the existing `layerMatrix`. Alternatives: fractions of the page (rejected: a 15 mm signature would change size between an A4 and an A3 page, and typed millimetres need points anyway); the page's own unturned user space (rejected: every caller would redo the turn and unit, and a box typed "from the top" would mean another edge on a turned page); preview pixels (rejected: depend on the screen).
- **Top-left origin, y down,** as a visitor reads "from the left, from the top" and as the screen counts; `placeToLayer` is the one place that flips it (`y = H − (top + height) / 100`).
- **Whole hundredths of a point.** The check is integer-only (`Number.isSafeInteger`), so NaN, Infinity, fractions and text fall out at once, and a typed "25 mm" (7,086.6 hundredths, stored 7,087) shows back as "25.0 mm". Whole points were rejected: they would show "25.1 mm" after typing 25.
- **`acceptedPlacements`** (security): `Array.isArray(value)` with `Object.getPrototypeOf(value) === Array.prototype`, length 1 to `maxItems`, before any item; each item read by index (a hole is refused), a plain object (`Object.getPrototypeOf(item) === Object.prototype`) whose `Object.keys` are exactly the five, checked before any number; then each value `Number.isSafeInteger` and `>= 0`, `page >= 1`, `page <= 1,000,000`, every other value `<= 10,000,000,000` (the 10⁸-point `largestSide` of `pages.ts`), `width`, `height >= minSide × 100`, and `left + width`, `top + height <= 10,000,000,000`. Anything else is `undefined`. Own keys only for the table, as `acceptedValue`.
- **`fitPlace`** (once the engine has `PagePlace` from `readPages`): with `W = layerHundredths(width)`, `H = layerHundredths(height)`, refuse when `left + width > W + 1` or `top + height > H + 1` (one hundredth allows for PDF.js and qpdf reaching the same double by different steps), else hold the box inside `W × H`. A page beyond the file's count is refused by the engine before `fitPlace`. Both refusals throw `PlacementRefused`.
- **The page counts the same way:** `src/widget/placement.ts` clamps every move and size to `layerHundredths` of the viewport's sides, so a box flush with an edge passes `fitPlace` unchanged.

### 3. The pointer, keyboard and typing rules (`src/widget/placement.ts`)

Plain functions, tested in Node; the component holds wiring only.

- `screenScale(previewWidth, layerWidth)`: CSS pixels per hundredth.
- `dragged(start: Place, dx, dy, scale, layer)`: the place moved by a pointer delta, rounded and held inside.
- `resized(start, dx, dy, scale, layer, rule)`: the bottom-right corner moved, each side at least `minSide`, never past an edge, the shape kept when `keepShape` (the smaller of the two asked scales wins).
- `tappedAt(place, x, y, scale, layer)`: the middle moved to a tap, held inside.
- `stepped(place, key, shift, layer)`: arrow keys; 1 mm is 283 hundredths (2.8346 points, rounded), 10 mm 2,835; returns `{ place, edge }` so the sentence can say "At the left edge.".
- `centred(page, layer, rule)`: a new item of the starting size in the middle, cut to the page when the page is smaller.
- `typedMm(text)`: a number with `.` or `,`, at most one decimal place kept; `mmOf(hundredths)` and `hundredthsOf(mm)`; `fieldRange(field, place, layer, rule)`: the range that fits, for the field's sentence.
- `placeWords(option, index, place, pages?)`: "Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 by 15 mm", and the status sentences.
- `isTap(start, end, ms)`: a pointer that moved less than 8 CSS pixels and was down less than 500 ms is a tap.
- `previewBox(cssWidth, cssMaxHeight, dpr, layer)`: the preview's CSS size and the asked pixel box, each side at most 2,048 and the product at most 4,000,000, at least 16 (decision 5).

### 4. The component: `src/components/PagePlacer/`

```tsx
<div className={styles.placement}>
  <p id={labelId} className={styles.label}>{option.label}</p>
  <div className={styles.pages}>         {/* Previous · "Page [ 3 ] of 500" · Next */}
    <button type="button" className="button-secondary" aria-disabled={first}>Previous page</button>
    <label htmlFor={pageId}>Page</label> <input id={pageId} inputMode="numeric" enterKeyHint="go" autoComplete="off" /> <span>of 500</span>
    <button type="button" className="button-secondary" aria-disabled={last}>Next page</button>
  </div>
  <div ref={frameRef} className={styles.frame}>   {/* the page and its boxes; no role of its own */}
    <img src={previewUrl} alt="Page 3 of 500" draggable={false} />
    {itemsOnPage.map((item) => (
      <button type="button" className={styles.box} aria-label={placeWords(…)} aria-describedby={hintId} … />
    ))}
    <span className={styles.handle} aria-hidden="true" />   {/* only on the chosen box */}
  </div>
  <p id={hintId} className="note">{option.hint}</p>
  <p className="note">{countLine}</p>     {/* "1 box on this page, 3 in all." */}
  <fieldset> left · top · width · height, in mm </fieldset>   {/* the chosen item only */}
  <div className="actions"><button>{option.addLabel}</button> <button>{option.removeLabel}</button></div>
</div>
```

- **Roles.** The frame is a plain `div` holding the page's picture and the boxes as siblings. The picture is an `img` whose `alt` is "Page 3 of 500" (with "Getting page 3 ready" or the refusal sentence while there is no picture): it is a picture of the visitor's page. The frame is not `role="img"` itself, because a picture role hides its children and the boxes must be reachable. Each box is a real `<button>` whose name says its item, page and place, described by the hint, which names the arrow keys, Shift and the typed fields. The handle is `aria-hidden` with no Tab stop: the typed width and height are its keyboard and screen-reader way. Previous and Next use `aria-disabled`, never `disabled`, so focus stays (`design/README.md`).
- **Choosing an item** is pressing or focusing its box; DOM order is page order then the order added. Only the shown page's boxes are in the frame.
- **Keyboard.** On a focused box the arrow keys call `stepped` and `preventDefault` (no scroll); the new place is held in a ref and painted by the CSSOM, the widget told once, and the status region speaks 500 ms after the last key (`placeWords`). Screen readers in browse mode keep their own arrows; their way is the typed fields, which are ordinary labelled inputs (`inputMode="decimal"`, `autoComplete="off"`, `enterKeyHint="done"`, no `name`), checked on Enter and on leaving the field, a refusal said by a sentence tied with `aria-describedby`, the value kept as typed.
- **Pointer.** On a box or the handle, only a primary pointer (and for a mouse the main button) starts a drag, with `setPointerCapture`; moves are coalesced to one per animation frame and painted by `transform` on the box element through a ref; `pointerup` calls `onChange` once with the final place; `pointercancel`, lost capture, or a second pointer down anywhere in the frame puts the box back to where the drag began. A pointer on the frame outside every box that ends as a tap (`isTap`) moves the chosen box (`tappedAt`). No render per move, as the drawing pad.
- **Touch.** The box and the handle have `touch-action: pinch-zoom` (one finger is ours, two are the browser's zoom); the frame and image keep the default, so a swipe on the page scrolls it and a pinch zooms it. `user-select: none`, `-webkit-user-select: none`, `-webkit-touch-callout: none` on the frame; the context menu is prevented on boxes only. Safari's support for `pinch-zoom` is a hand check (Risks).
- **Targets.** The handle's visible square is 12 px at the box's bottom-right corner, its target a 44 by 44 px area centred on that corner, so half of it lies outside the box; where it overlaps the box, the handle wins. A box under 44 px on screen keeps its own target as drawn (WCAG 2.5.8 counts the spacing), and the tap and typed ways remain.
- **Look,** in `PagePlacer.module.css` with the site's tokens: the frame the column's width and the page's shape (`aspect-ratio` from the viewport, set by the CSSOM), at most `75svh` tall (narrower when that binds), a 1px `var(--line)` edge, the blank paper `var(--paper)` until the picture comes; each box `outline: 1px solid #fff` outside a `2px solid var(--text)` border so it shows on any page, light or dark (two lines, not one colour); the chosen box a 3px border and its handle; focus with the site's focus ring; 4px corners; no fill, shadow or motion. Fields stack one per line under 30rem and at 200% text; the page row wraps; nothing scrolls sideways at 360px. The box's position is set by the CSSOM (client only), never a `style` attribute in served HTML.
- **Not a picture of the page beyond the preview:** the component never reads the image back (`getImageData`, `toDataURL`, `toBlob`) and writes nothing to storage; a unit test reads its source.

### 5. The preview: a new worker message

- **`{ type: 'preview', requestId, toolId, file, password?, page, box, documentKey }`**, checked like `thumbnail` but with `previewLimits = { min: 16, max: 2048, pixels: 4_000_000 }`; the answer `{ type: 'preview', requestId, image: Uint8Array | null, points: { width, height } | null }`, `points` finite and from 1 to 10⁸, checked by the page. The worker draws through the same kept `OpenDocument` with `render(page, box)`, so the thumbnail cap's bounds and `PageTooLarge` apply unchanged; `points` comes from `getViewport({ scale: 1 })` (a new `size(page)` on `OpenDocument`, no drawing), read before drawing, so a page past the bounds still has a size and can take items by typing. A page whose `getPage` fails answers `points: null`.
- **Why PDF.js at a larger box, not the 104 × 136 thumbnail:** at 360px and a pixel density of 3 an A4 preview is 984 pixels wide; a thumbnail enlarged nine times cannot be placed against. pdf-lib draws nothing; a second renderer would be a new dependency.
- **Caps.** 2,048 a side covers the 44rem text column and the wide tool box (about 700 CSS px) at density 2 and a phone at density 3; 4,000,000 pixels is a 16 MB canvas, under `measurePixels`' 4 million already used for Crop, and well inside the canvas budget (`canvasBudgetPages × maxImagePixels`).
- **Queue.** `src/widget/thumbnails.ts` gains a preview slot: `next` returns the preview before any thumbnail, still one drawing at a time, still never while a file or picture is being read. Only the latest asked page is kept: a newer page replaces a waiting one, and an answer whose request id is not the latest is dropped and its bytes never made into an address. Asked again only when the preview's CSS width changes by more than a quarter or the pixel density changes (`ResizeObserver`, `matchMedia` on `resolution`).
- **Addresses.** `useToolRun` keeps one preview address, revoked when replaced, when the file is forgotten, on "Start again" and on unmount, as `forgetThumbnails` does.

### 6. Choosing the page

"Page [3] of 500" with Previous and Next, starting on page 1. A typed number is taken on Enter or on leaving the field; outside 1 to N it is refused with a sentence tied to the field. Alternatives: a `<select>` (rejected: 120,000 options on the largest file, `CLAUDE.md` entry 26); choosing from `PageGrid` (rejected for the shared piece: not every placement tool lists pages; Edit PDF may add "Place on this page" under its thumbnails in its own change, calling the same `setPage`).

### 7. State, holding and sending

- `State.choices` widens to `Record<string, string | Drawing | readonly Place[]>`. A new action `placement-set { key, places }` acts only while listing, after a light shape check (the engine checks fully). `chosenValue`, `typedText` and `drawnLines` read only their own shapes, so a list of places is never taken for them; `placedItems(option, choices)` reads it (one frozen empty list otherwise).
- **Keep and reset.** Kept through Cancel, a failure and "Go back to your file"; cleared by "Start again", removing the file, replacing it, and a new reading of it, because places name its pages (unlike other options, which survive "Choose another file"). A placement tool takes one file, so "replace" is "Choose another file".
- `optionsHold` gives `{ kind: 'empty', sentence: emptySentence }` for a shown placement with no item; `optionsToSend` sends the list as it is. The page and the chosen item index are view state in `PagePlacer`, never sent.
- `FailureKind` gains `placement-refused`; `worker-core` maps an error named `PlacementRefused`; `messages.ts` accepts it; `failureSentence` gives the option's `refusedSentence` or the shared sentence.

### 8. Loading and uniform requests

`PagePlacer` and `placement.ts` are a lazy chunk with their own CSS, imported by `ToolWorkspace` on mount (the first pick) when the tool's options hold a placement, whatever the file holds, so the fetch depends on the tool only. No library is added and nothing about WebAssembly changes. The registry test requires a placement tool to take one PDF and draw thumbnails with PDF.js, so PDF.js's set is already loaded after every pick there.

### 9. The harness

- `PDFKARO_HARNESS=1` sets `import.meta.env.PDFKARO_HARNESS` through Vite's `define`. Under it only: `src/harness/tools.ts` adds a `harness-placement` tool (group "Edit and sign", phase 2, one PDF, words marked as test words, a placement with `maxItems: 5`, `minSide: 12`, `initial: 144 × 48`, and a `keepShape` second page variant through a preset); `optionPlacements` gains its line; `tool.worker.ts` adds `src/harness/engine.ts` to its engine table. The engine loads qpdf, reads pages with `readPages`, checks with `acceptedPlacements`, `fitPlace` and `placeToLayer`, and gives `report.txt` listing each item in layer points (`outputExtension: 'txt'`).
- `npm run build:harness` builds into `dist-harness/` with `SITE_ORIGIN` unset; Playwright gains a `harness` web server on port 4392 and `harness-phone` and `harness-desktop` projects matching `tests/e2e/harness/`.
- **Nothing in production:** with the flag unset the branches are constant-false and dropped; `scripts/check-harness.mjs` (run after `npm run build`, in CI and in `check:base`) fails if any file under `dist/` holds `harness`, the test words or the test engine's sentences, or if the sitemap lists it. Alternative: defer every browser test to Edit PDF, as the drawing pad did (rejected: the pointer, keyboard and phone behaviour is the whole of this change, and Edit PDF's pull requests will be large already). If Rollup keeps the dead `import()`, the fallback is a second worker entry used only by the harness build (Risks).

## Page weight and late loading

Measured on `c8f34f1` (`npm run build`, `npm run weigh`, gzip -9): `/merge-pdf` 79.7 KB, the heaviest `/sign-pdf` 81.0 KB, `/` 75.4 KB; `ToolWorkspace-*.js` 32,612 B and `ToolWorkspace-*.css` 2,058 B; `tool.worker-*.js` 7,502 B; at most 2,105.5 KB fetched after a pick (51 files).

- **Before a pick, every published page: unchanged (0 KB).** No published tool has a placement, so every island's props are byte-identical; `PlacementOption` is a type; the placer's code and CSS are their own lazy chunk; the shared words live in `placement.ts`, inside that chunk; `ToolWorkspace-*.css`, which every tool and hub page links before a pick, gains nothing. `npm run weigh` must show every page within 0.05 KB of `main` (rounding); the heaviest stays `/sign-pdf` at 81.0 KB of the 100 KB budget.
- **After a pick, every tool:** the workspace chunk gains the lazy import, the state and option rules and the preview queue (estimate +0.6 to +0.9 KB gzip on 32,612 B), and the tool worker the `preview` message (estimate +0.2 KB on 7,502 B). The most fetched after a pick rises by about 1 KB to about 2,106.5 KB, named in the pull request.
- **For Edit PDF later:** its island props gain the placement's words (about 0.2 KB), so its page would sit near 81 KB before a pick, about 19 KB under the budget; after a pick it fetches the placer chunk (estimate 4.5 to 6 KB gzip JavaScript and 0.6 KB CSS).
- **WebAssembly:** unchanged. The preview uses PDF.js, already in every PDF page's draw set; the harness engine loads qpdf as every page tool does.

## Threats

- **A crafted placement message** (from a script on the page or a broken page): sizes and keys checked before numbers, whole safe integers only, bounded counts and values, own keys only; the engine re-checks against each page's real size after reading. No message can make an engine loop over a huge list, allocate by a value, or draw outside a page.
- **A crafted preview request:** sides and pixels checked in `isToWorker`; the worker's existing guard and canvas budget bound the drawing.
- **A hostile PDF:** the preview is a thumbnail drawn larger; the thumbnail cap (entry 48) bounds unpacking, pictures, reading units and field names for each drawing. A page past them gives no picture and the job is not held up. An absurd page size (10⁸ points) gives a preview scaled by `previewBox`, and boxes clamp to `layerHundredths`, within safe integers.
- **A 120,000-page file:** nothing lists every page; one preview at a time.
- **Hostile file names:** not shown by the placer.
- **Leaks:** places are numbers; previews are `blob:` addresses revoked on replace and forget; nothing to storage, the address, the title or the console; the no-request test in the harness.
- **The harness reaching production:** `check-harness.mjs` on every build.

## Tests

- **Unit, `tests/unit/placement.test.ts`:** every function of decision 3, including rounding (25 mm round trip), edges on each side, `keepShape`, smallest side, a page smaller than the starting size, a tap at a corner, `stepped` with and without Shift at each edge, `typedMm` ("25", "25,5", "25.55" → 25.6, "", "1e3", "-1", "abc"), `previewBox` at 360px/density 3 and 1280px/density 2 and an absurd page shape, and `placeWords`.
- **Unit, `tests/unit/options.test.ts`:** `acceptedPlacements` with a test table: a good list; not an array; a typed array; a subclass of Array; empty; one too many (refused before any item is read, by a getter that throws); a hole; an item with a sixth key, a missing key, a prototype other than `Object.prototype`, `__proto__` as an own key; 1.5, -1, `NaN`, `Infinity`, `'5'`, `null`, `10n`; page 0; a side below `minSide`; 10,000,000,001; `fitPlace` flush, one hundredth over (taken and held), two over (refused); `placeToLayer` on a known layer; `optionsHold` and `optionsToSend` shown and hidden.
- **Unit, `tests/unit/preview.test.ts`:** the `preview` message guard (sides, pixels, extra keys) both ways; `OpenDocument.size` and `render` at preview size on `@napi-rs/canvas` for pages turned 0/90/180/270, a crop box, a user unit of 2; a page past the thumbnail cap answering `image: null` with `points`; **every fixture**: each page's viewport size against `readPages`' `PagePlace` within one hundredth (the tool-engines scenario), and page 1 of each drawn at preview size or answered `null` without throwing; the harness engine placing a 10 mm box on each turned page and the drawn ink's corner checked by PDF.js at 10 mm within one pixel at 288 ppi.
- **State, failures, messages, registry, thumbnails queue:** `placement-set` only while listing; kept and cleared per decision 7; `PlacementRefused` → `placement-refused` → sentence; the registry checks of the tool-registry requirement, each with a failing case; the preview slot first, latest page only.
- **Component,** `tests/unit/components.test.tsx`: markup with `renderToStaticMarkup` (labels, ids, `aria-describedby`, `aria-disabled`, the handle `aria-hidden`, no `name`, `autocomplete="off"`); CSS holding `touch-action: pinch-zoom` on box and handle only; source without `getImageData`, `toDataURL`, `toBlob`, `localStorage`, `sessionStorage`.
- **End to end, `tests/e2e/harness/placement.spec.ts`,** phone (360 × 740, touch) and desktop (1280 × 800, mouse): pick `text.pdf`; add; drag by mouse and by touch with the scroll position unchanged; a swipe outside boxes scrolls; a second touch point puts the box back; tap to place; the handle, `keepShape` variant; arrows and Shift, the page not scrolling, the status sentence after 500 ms; typed fields with a point and a comma, and out of range; Previous, Next and a typed page on `pages-500.pdf`, and quickly pressing Next five times; several items to the most, remove, the last removed; `mixed.pdf`'s turned and mixed-size pages: a box at 10 mm, then the job, and the report's layer points checked; Cancel and "Go back to your file" keep items, "Start again" clears; `damaged-xref.pdf`, `password.pdf` (then its password) and `not-a-pdf.pdf` each fetching the placer chunk before the read; no request after load, nothing stored; the old preview address refused after Next; 200% text and dark mode with no sideways scroll; the 100 ms long-task check while dragging for two seconds at CPU ×4 (own tasks only, owner 30 Nov 2026), in the `performance` project.
- **Screenshots for the pull request** (harness page, `openspec/changes/add-page-placement/screenshots/`), each at 360px and 1280px: `placement-empty` (file read, nothing placed, the button's sentence), `placement-one` (one box chosen with its handle and fields), `placement-several` (three boxes, one chosen), `placement-dragging` (mid-drag), `placement-field-error` (an out-of-range typed value), `placement-page-refused` (the page past PDF.js's bounds), `placement-long-file` (page 250 of 500), `placement-dark`, `placement-200-percent`. Also `merge-pdf` and `sign-pdf` at both widths, unchanged, to show published pages untouched.

## Risks / Trade-offs

- **[Safari and `touch-action: pinch-zoom`]** If iOS Safari ignores it, a finger on a box may scroll the page. → Hand check in issue #7; fallback `touch-action: none` on box and handle only (a pinch that starts on a box then does not zoom), named in the pull request.
- **[Screen readers and arrow keys]** In browse mode arrows read the page instead of moving the box. → The typed fields are the screen-reader way and the hint says so; the box's name gives its place. Hand checks with VoiceOver, NVDA and TalkBack.
- **[Small boxes on a phone]** A 15 mm box is about 23 CSS px wide on an A4 page at 360px. → The handle's 44 px target sits outside the corner; tap-to-place and typing need no small target; browser pinch zoom enlarges the page.
- **[PDF.js and qpdf disagree on a page's size]** on a crafted or broken file. → Both follow PDF.js's rules (`pageBox`); one hundredth of tolerance; any larger difference is refused with a sentence, never drawn in the wrong place; the every-fixture test.
- **[The dead harness branch survives in production]** → `check-harness.mjs` fails the build; fallback to a separate worker entry for the harness build.
- **[CI time]** Two more Playwright projects and a second build. → The harness spec is one file; measured in the pull request.
- **[The preview's cost on a slow phone]** Drawing a 4 MP page can take seconds. → One at a time, the latest page only, the blank box and "Getting page 3 ready" meanwhile, typing works before it arrives.

## Migration Plan

None. No published tool uses a placement until Edit PDF.

## Owner questions

Listed in proposal.md with the defaults this design uses: several items (1), one corner handle plus typed size (2), no snapping (3), millimetres (4), 1 mm and 10 mm steps (5), tap to place the chosen box (6). Each is a constant or one branch in `placement.ts`, so changing a default does not change the specs' shape or the tasks.
