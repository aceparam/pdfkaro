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
  /** Names the placement's group: "Where to put the text". */
  label: string;
  /** Between the label and the page row, as TextField puts its sentence: how to place, and the keyboard way. */
  hint: string;
  /** One item, lower case, in a box's name, the remove button and sentences: "box", "text box", "signature". */
  itemName: string;
  /** Several items, lower case, for the count line: "boxes", "text boxes", "signatures". */
  itemsName: string;
  /** The add button: "Add a box on this page". */
  addLabel: string;
  /** Tied to the main button while nothing is placed: "Add a box first." */
  emptySentence: string;
  /** When the engine refuses the placement. Left out: "Where the <itemName> goes could not be used. Go back to your file and place it again." */
  refusedSentence?: string;
  when?: OptionCondition;
};
```

Alternatives: a working-area mode like `formFields` (rejected: Sign PDF's later use is one more option beside its choices, and options already carry keep, reset, hold and send); an option per item (rejected: the count changes as the visitor adds). The remove button is not a registry word: it is built from `itemName` and the chosen item's number ("Remove box 2"), so its visible text and its name both say which item it removes (WCAG 2.5.3, and `design/README.md`: each Remove button names what it removes). The shared words that are the same for every tool are written once in `src/widget/placement.ts` as drafts for the owner, as `failures.ts` holds shared sentences; they are listed in "Draft words" below.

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
// No published tool. The harness's line is a literal written here inside
// `import.meta.env.PDFKARO_HARNESS ? { 'harness-placement': { places: { … } } } : {}` (no import of src/harness/),
// so a production build folds it to {} and drops it. Vitest defines the flag as true
// (vitest.config.ts, decision 9), so unit tests see the harness line.
export const optionPlacements: PlacementTable = { ... };
export function placementRule(tool, key, table = optionPlacements): PlacementRule | undefined;
/** The layer's side in hundredths, as both the page and the engine count it: floor(side × 100 + 1e-6). */
export function layerHundredths(side: number): Hundredths;
/** For an engine, before it reads the file: the list when it is one under the tool's rule; else undefined. */
export function acceptedPlacements(tool, key, value, table = optionPlacements): readonly Place[] | undefined;
export class PlacementRefused extends Error { override name = 'PlacementRefused'; }   // fixed message, never a value or a size

// src/engines/pages.ts, beside layerMatrix (engines only, so not in option-values-*.js, which every page fetches):
/** Once the engine has the page's `PagePlace`: the place held inside it; throws PlacementRefused when it does not fit. */
export function fitPlace(place: Place, layer: { width: number; height: number }): Place;
/** The box in pdf-lib's layer units: points from the bottom-left, as `stampPages`' `draw` receives its page. */
export function placeToLayer(place: Place, layer: { width: number; height: number }): { x: number; y: number; width: number; height: number };
```

- **Points on the page as shown, upright.** It is exactly the layer `stampPages` already draws on (`PagePlace.width`, `height`), and exactly PDF.js's viewport at scale 1, so the page needs no `/Rotate`, crop box or user-unit arithmetic of its own: it scales the viewport size to the preview. The engine maps to its own coordinates through the existing `layerMatrix`. Alternatives: fractions of the page (rejected: a 15 mm signature would change size between an A4 and an A3 page, and typed millimetres need points anyway); the page's own unturned user space (rejected: every caller would redo the turn and unit, and a box typed "from the top" would mean another edge on a turned page); preview pixels (rejected: depend on the screen).
- **Top-left origin, y down,** as a visitor reads "from the left, from the top" and as the screen counts; `placeToLayer` is the one place that flips it (`y = H − (top + height) / 100`).
- **Whole hundredths of a point.** The check is integer-only (`Number.isSafeInteger`), so NaN, Infinity, fractions and text fall out at once, and a typed "25 mm" (7,086.6 hundredths, stored 7,087) shows back as "25.0 mm". Whole points were rejected: they would show "25.1 mm" after typing 25.
- **`acceptedPlacements`** (security): `Array.isArray(value)` with `Object.getPrototypeOf(value) === Array.prototype`, length 1 to `maxItems`, before any item; each item read by index (a hole is refused), a plain object (`Object.getPrototypeOf(item) === Object.prototype`) whose `Object.keys` are exactly the five, checked before any number; then each value `Number.isSafeInteger` and `>= 0`, `page >= 1`, `page <= 1,000,000`, every other value `<= 10,000,000,000` (the 10⁸-point `largestSide` of `pages.ts`), `width`, `height >= minSide × 100`, and `left + width`, `top + height <= 10,000,000,000`. Anything else is `undefined`. Own keys only for the table, as `acceptedValue`.
- **`fitPlace`** (once the engine has `PagePlace` from `readPages`): with `W = layerHundredths(width)`, `H = layerHundredths(height)`, refuse when `left + width > W + 1` or `top + height > H + 1` (one hundredth allows for PDF.js and qpdf reaching the same double by different steps), else hold the box inside `W × H`. A page beyond the file's count is refused by the engine before `fitPlace`. Both refusals throw `PlacementRefused`, whose message is fixed text that never holds a page size or a value sent (privacy).
- **The page counts the same way:** `src/widget/placement.ts` clamps every move and size to `layerHundredths` of the viewport's sides, so a box flush with an edge passes `fitPlace` unchanged.

### 3. The pointer, keyboard and typing rules (`src/widget/placement.ts`)

Plain functions, tested in Node; the component holds wiring only.

- `screenScale(previewWidth, layerWidth)`: CSS pixels per hundredth.
- `dragged(start: Place, dx, dy, scale, layer)`: the place moved by a pointer delta, rounded and held inside.
- `resized(start, dx, dy, scale, layer, rule)`: the bottom-right corner moved, each side at least `minSide`, never past an edge, the shape kept when `keepShape` (the smaller of the two asked scales wins).
- `tappedAt(place, x, y, scale, layer)`: the middle moved to a tap, held inside.
- `stepped(place, key, shift, layer)`: arrow keys; 1 mm is 283 hundredths (2.8346 points, rounded), 10 mm 2,835; returns `{ place, edge }` so the sentence can say "At the left edge.".
- `added(page, layer, rule, lastOnPage?)`: a new item of the starting size in the middle of the page, cut to the page when the page is smaller; when an item was already added on that page, 10 mm (2,835 hundredths) down and right of the last one added there, held inside the page, so a second box never lands exactly on the first (where holding it inside brings it back onto the last one, it goes 10 mm up and left instead).
- `stackOrder(items, chosen)`: the order boxes are painted, smallest area on top and the chosen box above all, so a small box inside a larger one (a text box on a whiteout) can still be reached by finger. Only the painting order changes, through the CSSOM's `z-index`; the DOM and Tab order stay page order, then the order added.
- `typedMm(text)`: a number with `.` or `,`, at most one decimal place kept; `mmOf(hundredths)` and `hundredthsOf(mm)`; `fieldRange(field, place, layer, rule)`: the range that fits, for the field's sentence.
- `placeWords(option, index, place, pages?)`: "Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall", and the status sentences; `countLine(option, onPage, inAll)` with `itemName` or `itemsName` by number.
- `isTap(start, end, ms)`: a pointer that moved less than 8 CSS pixels and was down less than 500 ms is a tap. A touch that lands while the page is still scrolling (a scroll event within the last 100 ms) is never a tap, since it only stops the scroll.
- `handleTarget(corner, frame)`: where the handle's 44 by 44 target sits: centred on the box's bottom-right corner, moved inward so it lies wholly inside the frame when the corner is within 22 px of the frame's right or bottom edge (decision 4, "Targets").
- `previewBox(cssWidth, cssMaxHeight, dpr, layer)`: the preview's CSS size and the asked pixel box, each side at most 2,048 and the product at most 4,000,000, at least 16 (decision 5).

### 4. The component: `src/components/PagePlacer/`

```tsx
<div className={styles.placement} role="group" aria-labelledby={labelId}>
  <p id={labelId} className={styles.label}>{option.label}</p>
  <p id={hintId} className="note">{option.hint}</p>      {/* between the label and the page row, as TextField */}
  <div className={styles.pages}>         {/* Previous · "Page [ 3 ] of 500" · Next */}
    <button type="button" className="button-secondary" aria-disabled={first}>Previous page</button>
    <label htmlFor={pageId}>Page</label>
    <input id={pageId} inputMode="numeric" enterKeyHint="go" autoComplete="off" aria-describedby={`${ofId} ${pageErrorId}`} />
    <span id={ofId}>of 500</span>
    <button type="button" className="button-secondary" aria-disabled={last}>Next page</button>
  </div>
  <div ref={frameRef} className={styles.frame}>   {/* the page and its boxes; no role of its own */}
    {previewUrl
      ? <img src={previewUrl} alt="Page 3 of 500" draggable={false} />
      : <p className={styles.waiting}>Getting page 3 ready</p>}   {/* visible text inside the blank paper box */}
    {itemsOnPage.map((item) => (
      <button type="button" className={styles.box} aria-label={placeWords(…)} aria-describedby={hintId} … />
    ))}
    <span className={styles.handle} aria-hidden="true" />   {/* only on the chosen box */}
  </div>
  <p className="note">{countLine}</p>     {/* "1 box on this page, 3 boxes in all." */}
  <fieldset>                              {/* the chosen item only, when it is on the shown page */}
    <legend>Box 2 on page 3</legend>
    left · top · width · height, in mm
  </fieldset>
  <div className="actions">
    <button>{option.addLabel}</button>
    <button>Remove box 2</button>          {/* only while an item on the shown page is chosen */}
  </div>
</div>
```

- **Roles.** The whole placement is a `role="group"` named by its label, so "Where to put the text" is heard on entering it. The frame is a plain `div` holding the page's picture and the boxes as siblings. The picture is an `img` whose `alt` is "Page 3 of 500": it is a picture of the visitor's page. While there is no picture, no `img` is rendered: the blank paper box shows the sentence ("Getting page 3 ready", or a refusal of decision 5) as visible text inside it. "Getting page 3 ready" is visible text only and is not announced, so quick Next presses queue one announcement each ("Page 4 of 500.", below), not two; a refusal is read once by the status region; so a sighted visitor never sees an empty box or a broken-picture icon. The frame is not `role="img"` itself, because a picture role hides its children and the boxes must be reachable. Each box is a real `<button>` whose name says its item, page and place, described by the hint, which names the arrow keys, Shift and the typed fields. The handle is `aria-hidden` with no Tab stop: the typed width and height are its keyboard and screen-reader way. Previous and Next use `aria-disabled`, never `disabled`, so focus stays (`design/README.md`). "of 500" is tied to the page field by `aria-describedby`, so the field is heard with its total.
- **Choosing an item** is pressing or focusing its box; DOM order is page order then the order added. Only the shown page's boxes are in the frame. The typed fields sit in a `fieldset` whose legend names the chosen item ("Box 2 on page 3"). When no item on the shown page is chosen, the fieldset and the remove button are not rendered (not shown as unavailable: there is nothing for them to act on).
- **Focus.** Once the file is read, focus moves to the add button, as every other option kind moves focus to its first control (the add button is the placement's first working control on an empty placement). After Add, focus moves to the new box, so the arrow keys work at once; its name already says where it is, so the status region says nothing more. After removing an item, focus moves to the next box on the page in DOM order, else the previous one, else the add button, and the status region says "Box 2 removed." After Previous, Next or a typed page, focus stays where it was and the status region says "Page 4 of 500." once.
- **Changing page and the chosen item.** On another page, the chosen item becomes the first item added on that page, or none, so the fields never show an item that is not on screen.
- **Keyboard.** On a focused box the arrow keys call `stepped` and `preventDefault` (no scroll); the new place is held in a ref and painted by the CSSOM, the widget told once, and the status region speaks 500 ms after the last key (`placeWords`). The status region is the one place a keyboard move is said: while the box holds focus its `aria-label` is not changed, so NVDA and JAWS do not also read a changed name; it is brought up to date when the box loses focus, and after a pointer move or a typed value at once. Screen readers in browse mode keep their own arrows; their way is the typed fields, which are ordinary labelled inputs (`inputMode="decimal"`, `autoComplete="off"`, `enterKeyHint="done"`, no `name`), checked on Enter and on leaving the field, a refusal said by a sentence tied with `aria-describedby`, the value kept as typed. Enter in these fields and in the page field only takes the value; it never runs the job (unlike `TextField`).
- **A typed value that does not fit holds the main button.** While any typed field holds a value that was refused, the box keeps its last good place and `PagePlacer` reports the field's sentence to the widget through `onHold(sentence | null)`; `useToolRun` keeps it in the one `held` object `optionsHold` already takes (as a refused text or a password does), so the main button waits with that sentence tied to it (`holdErrorId`). So the place sent is always the place shown. Fixing the value, or changing the chosen item or page (which puts the fields back to the item's place), clears it. Alternative: put the old value back when the field loses focus (rejected: the refusal's sentence would vanish with the value the visitor needs to fix).
- **Pointer.** On a box or the handle, only a primary pointer (and for a mouse the main button) starts a drag, with `setPointerCapture`; moves are coalesced to one per animation frame and painted by `transform` on the box element through a ref; `pointerup` calls `onChange` once with the final place; `pointercancel`, lost capture, or a second pointer down anywhere in the frame puts the box back to where the drag began. A pointer on the frame outside every box that ends as a tap (`isTap`) moves the chosen box (`tappedAt`); with no box chosen it does nothing (owner, 5 Dec 2026). There is no undo: a stray tap moves the chosen box, and the visitor drags, types or taps it back (accepted for now, named in the pull request). No render per move, as the drawing pad.
- **Touch.** The box and the handle have `touch-action: pinch-zoom` (one finger is ours, two are the browser's zoom); the frame and image keep the default, so a swipe on the page scrolls it and a pinch zooms it. `user-select: none`, `-webkit-user-select: none`, `-webkit-touch-callout: none` on the frame; the context menu is prevented on boxes only. Safari's support for `pinch-zoom` is a hand check (Risks).
- **Targets.** The handle's visible square is 12 px at the box's bottom-right corner, its target a 44 by 44 px area centred on that corner, so half of it lies outside the box; where it overlaps the box, the handle wins. When the corner is within 22 px of the frame's right or bottom edge, the target moves inward (`handleTarget`) so it lies wholly inside the frame and is never cut below 44 px. A box under 44 px on screen keeps its own target as drawn (WCAG 2.5.8 counts the spacing), and the tap and typed ways remain. Every other control the placer adds (the page field, the four typed fields, Previous, Next, Add and Remove) is at least 44 px tall.
- **The frame never overflows.** The page picture sits inside the frame with an 8 px gutter of the box's background on every side (wider than the focus ring's full reach of 7 px, below), so a box flush with a page edge, its outer line, its focus ring and its handle target all stay inside the frame; the frame has `overflow: clip` as a backstop (nothing it holds is meant to reach it), so nothing scrolls sideways at 360px, where the tool box runs to the screen's edges (entry 47).
- **Look,** in `PagePlacer.module.css`: the frame the column's width and the page's shape (`aspect-ratio` from the viewport, set by the CSSOM), at most `75svh` tall (narrower when that binds; the drawing pad's 60% is for a short screen, while a placement must leave room above and below a large box to scroll past it), a 1px `var(--line)` edge, the blank paper `var(--paper)` until the picture comes. **The box's colours do not follow dark mode,** because the page under a box stays paper in every mode: two new site tokens set once in `:root` and never redefined for dark mode, as `--paper` is, `--place-dark: #16181d` and `--place-light: #fff`. Each box has a `2px solid var(--place-dark)` border and, outside it, a 1px `var(--place-light)` line drawn by the box's `::before` (not `outline`, so the focus ring never replaces it): two lines, not one colour, so at least one shows against a white or a black page. The chosen box has a 3px border and its handle (a `--place-dark` square with a `--place-light` edge). Focus on a box or the handle is a two-colour ring drawn by `::after`, starting 3 px outside the box's edge: 2px `--place-dark` inside 2px `--place-light`, so its full reach is 7 px beyond the box's edge, inside the 8 px gutter at every width, 360 px included; the site's `:focus-visible` outline (`var(--link)`, about 2 to 1 on white paper in dark mode) is turned off on boxes only, where this ring takes its place. 4px corners; no fill, shadow, hover lift, `transition` or animation on the box or the handle, so the box follows the pointer directly. Fields stack one per line under 30rem and at 200% text; the page row wraps. The box's position and painting order are set by the CSSOM (client only), never a `style` attribute in served HTML. `tests/unit/palette.test.ts` holds the two tokens: each line against a white page and a black page, at least one of the two at 3 to 1 or more, in both modes; and that neither token is redefined for dark mode.
- **Not a picture of the page beyond the preview:** the component never reads the image back (`getImageData`, `toDataURL`, `toBlob`) and writes nothing to storage; a unit test reads its source.

### 5. The preview: a new worker message

- **`{ type: 'preview', requestId, toolId, file, password?, page, box, documentKey }`**, checked like `thumbnail` but with `previewLimits = { min: 16, max: 2048, pixels: 4_000_000 }`; the answer `{ type: 'preview', requestId, image: Uint8Array | null, points: { width, height } | null }`, `points` finite and from 1 to 10⁸, checked by the page. The worker draws through the same kept document, so the thumbnail cap's bounds and `PageTooLarge` apply unchanged; `points` comes from `getViewport({ scale: 1 })` (a new `size(page)` on `OpenDocument`, no drawing), read before drawing, so a page past the bounds still has a size and can take items by typing. A page whose `getPage` fails answers `points: null`. The image bytes' buffer is handed over in the reply's transfer list, as the thumbnail reply already does, since a preview PNG can be several MB.
- **Through the kept document.** `worker-core.ts` works through `KeptDocument`; it gains an optional `size(page)` (optional because `picture-thumbnail`'s `openPicture` has none: a picture tool cannot have a placement, which the registry test enforces), and the wrapper in `tool.worker.ts` that builds `{ render, close }` from `openDocument` passes `size` and the new preview drawing through.
- **Its own canvas budget.** `render` passes `maxPixels: maxImagePixels` (16 MP) to `drawPage`, whose budget is four times that, which suits a converted picture. The preview instead draws through a new `preview(page, box)` on `OpenDocument` that calls the same `drawPage` with `maxPixels: previewLimits.pixels`, so PDF.js's scratch canvases for transparency groups and soft masks stop at 4 × 4 MP, not 4 × 16 MP, on a drawing the visitor never asked for by pressing a button.
- **One drawing at a time, enforced by the worker.** The canvas budget (`budget.limitTo`, then `forgetAll()` in `paint`'s `finally`) and the kept-document swap are shared state; today they hold only because the page asks for one thumbnail at a time (`worker-core.ts`'s comment). `worker-core` now puts `thumbnail` and `preview` on one promise chain over the kept document, so a second request waits for the first to finish, whatever the page sends, and a new `documentKey` closes the old document only after the drawing in progress settles. On the page, `src/widget/thumbnails.ts` keeps its one slot taken until the running request answers or its worker is ended, even when that answer will be dropped as stale.
- **A time limit, as for thumbnails.** The thumbnail cap bounds what a drawing reads, not how long it paints, and a preview paints up to about 80 times a thumbnail's pixels. So `client.ts` sends the preview through the same path as `thumbnail()`: it waits for the set, and past `thumbnailLimitMs` (10 s) drops the request by message, then ends the reading worker as it does for a thumbnail. That document and page are then marked as failed in the page's memory, so a resize or a change of pixel density never asks for them again in a loop; the blank box shows "This page could not be shown. You can still place the box by typing where it goes." and typing still works (the size, read before drawing, is kept).
- **Why PDF.js at a larger box, not the 104 × 136 thumbnail:** at 360px and a pixel density of 3 an A4 preview is 984 pixels wide; a thumbnail enlarged nine times cannot be placed against. pdf-lib draws nothing; a second renderer would be a new dependency.
- **Caps.** 2,048 a side covers the 44rem text column and the wide tool box (about 700 CSS px) at density 2 and a phone at density 3; 4,000,000 pixels is a 16 MB canvas, the same as `measurePixels`' 4 million already used for Crop, with PDF.js's scratch canvases held to four times that.
- **Queue.** `src/widget/thumbnails.ts` gains a preview slot: `next` returns the preview before any thumbnail, still one drawing at a time, still never while a file or picture is being read. Only the latest asked page is kept: a newer page replaces a waiting one; a running one is never doubled, and its slot stays taken until it answers or its worker ends; an answer whose request id is not the latest is dropped and its bytes never made into an address. Asked again only when the preview's CSS width changes by more than a quarter or the pixel density changes (`ResizeObserver`, `matchMedia` on `resolution`), and never for a page marked as failed.
- **Addresses.** `useToolRun` keeps one preview address, revoked when replaced, and inside its `clear` beside the thumbnail revokes (`forgetThumbnails`), so it is revoked when the file is forgotten, on "Start again", on `pagehide` (`clear('all')`, so a page kept in the back-forward cache holds no picture of the visitor's page) and on unmount.

### 6. Choosing the page

"Page [3] of 500" with Previous and Next, starting on page 1. A typed number is taken on Enter or on leaving the field; outside 1 to N it is refused with a sentence tied to the field. Alternatives: a `<select>` (rejected: 120,000 options on the largest file, `CLAUDE.md` entry 26); choosing from `PageGrid` (rejected for the shared piece: not every placement tool lists pages; Edit PDF may add "Place on this page" under its thumbnails in its own change, calling the same `setPage`).

### 7. State, holding and sending

- `State.choices` widens to `Record<string, string | Drawing | readonly Place[]>`. A new action `placement-set { key, places }` acts only while listing, after a light shape check (the engine checks fully). `chosenValue`, `typedText` and `drawnLines` read only their own shapes, so a list of places is never taken for them; `placedItems(option, choices)` reads it (one frozen empty list otherwise).
- **Keep and reset.** Kept through Cancel, a failure and "Go back to your file"; cleared by "Start again", removing the file, replacing it, a new reading of it, and `pagehide` (`clear('all')`, as for every other option and the file), because places name its pages (unlike other options, which survive "Choose another file"). A placement tool takes one file, so "replace" is "Choose another file".
- `optionsHold` gives `{ kind: 'empty', sentence: emptySentence }` for a shown placement with no item, and the field's sentence while `held` carries a refused typed value for that placement (decision 4); `optionsToSend` sends the list as it is. The page and the chosen item index are view state in `PagePlacer`, never sent.
- `FailureKind` gains `placement-refused`; `worker-core` maps an error named `PlacementRefused`; `messages.ts` accepts it; `failureSentence` gives the option's `refusedSentence` or the shared sentence built from its `itemName` ("Where the box goes could not be used. Go back to your file and place it again."), fixed text that never holds a page size or a value sent.

### 8. Loading and uniform requests

`PagePlacer` and `placement.ts` are a lazy chunk with their own CSS, imported by `ToolWorkspace` on mount (the first pick) when the tool's options hold a placement, whatever the file holds, so the fetch depends on the tool only. No library is added and nothing about WebAssembly changes. The registry test requires a placement tool to take one PDF and draw thumbnails with PDF.js, so PDF.js's set is already loaded after every pick there.

- **Loaded once, never again on a later render.** If the import were started in an effect and `React.lazy` also called `import()`, a failed first fetch would be tried again only when the placer is drawn, which happens only for a file that reads: a request difference on a network failure that would tell GitHub the file was readable. So `src/hooks/load-once.ts` holds one promise per page load, started at the first mount, which the lazy component wraps; it never calls the import function again. A rejection is shown as the existing `engine-load` failure, whatever the file holds. A unit test (plain function, in Node) checks the import function is called exactly once across mounts and renders, and once after a rejection.
- **Page weight check.** `scripts/page-weight.mjs` fails on any built script or stylesheet no page reaches statically unless named in `loadedLater`, so the placer's JS chunk and its CSS are named there, with their reason (fetched at the first pick on a tool with a placement, whatever the file). `check:worker` confirms the placer chunk imports nothing from `src/engines/`.

### 9. The harness

- **The flag.** `astro.config.mjs` always defines `import.meta.env.PDFKARO_HARNESS` through Vite's `define`, as a constant: `JSON.stringify(process.env.PDFKARO_HARNESS === '1')`, so a production build sees a literal `false` and Rollup folds every branch on it. The architect measured this with the worktree's Vite: with `false`, no chunk is emitted for a dead `import()` and its sentinel string is absent.
- **No flag in the registry or any published page file.** `src/tools/registry.ts` keeps type-only imports (its lines 5–7), because `scripts/check-seo.mjs` imports it straight into Node, where `import.meta.env` is `undefined` (and `import.meta.env?.X` is not replaced by `define`, so it would never switch on). So the harness tool never joins `tools`. Instead, in harness mode only, an Astro integration in `astro.config.mjs` calls `injectRoute` for `/harness-placement`, served by `src/harness/page.astro`, which renders `ToolShell` and `ToolWidget` with the harness tool object exactly as `[slug].astro` does. `registry.ts`, `[slug].astro`, `index.astro`, the hub route and the sitemap are untouched, and no published page file carries the flag.
- **The harness tool's type.** `src/harness/tools.ts` declares it with `satisfies` against the registry's `Tool` type with `slug` replaced by the literal `'harness-placement'`, so `CatalogueSlug` is not widened; `page.astro` passes the island the same props `[slug].astro` builds. If a component prop is typed by `CatalogueSlug`, task 6.1 names it and the harness page builds that prop from the harness object without widening the catalogue type (a cast in the harness page only, never in shipped code). `tests/unit/registry.test.ts` imports `src/harness/tools.ts` directly and runs its entry through the same placement checks as a test entry, so its shape is checked though Vitest runs with the flag unset.
- **The tool.** Group "Edit and sign", phase 2, one PDF, words marked as test words, a placement with `maxItems: 5`, `minSide: 12`, `initial: 144 × 48`, and a `keepShape` second page variant through a preset. `optionPlacements` gains its line as a literal under the flag (decision 2), with no import of `src/harness/`. **Under Vitest** the flag would be unset, so the harness line would be missing and the registry test of the harness entry and `harness-engine.test.ts` would fail; so `vitest.config.ts` defines `import.meta.env.PDFKARO_HARNESS` as `'true'` (option (a) of the architect's round 2; option (b), exporting the rule from `src/harness/tools.ts` and passing it through `table`, was the alternative). That the production build folds the line away is proven by the build guard and `check:harness`, not by Vitest. `tool.worker.ts` adds `src/harness/engine.ts` to its engine table by a dynamic `import()` under the flag. The engine loads qpdf (`loads`, declared as every engine does, so `src/workers/libraries.ts` does not change), reads pages with `readPages`, checks with `acceptedPlacements`, `fitPlace` and `placeToLayer`, and gives `report.txt` listing each item in layer points (`outputExtension: 'txt'`). The engine lint block (no DOM, no network, no page) is extended to `src/harness/engine.ts`, which also runs under Node in `harness-engine.test.ts`.
- **Builds and servers.** `npm run build:harness` builds into `dist-harness/` with `SITE_ORIGIN` unset. CI runs `npm run build` and `npm run build:harness` one after the other, never side by side, since two Astro builds share `node_modules/.vite` and a build beside a running server already breaks e2e (entry 25). Playwright gains a second web server serving `dist-harness/` on port 4392, and three projects matching `tests/e2e/harness/`: `harness-phone` (360 × 740, touch), `harness-desktop` (1280 × 800) and `harness-performance` (360 × 740, CPU ×4, matching only `tests/e2e/harness/performance.spec.ts`, as the main `performance` project matches only `performance.spec.ts` against `dist/`). All three run in Chromium; the pointer and keyboard cases also run in a `harness-firefox` project (1280 × 800), as `csp.spec.ts` already runs in Firefox. WebKit is not run (owner, 22 Nov 2026); Safari and iOS Safari are hand checks in issue #7. `dist-harness/` is added to `.gitignore`.
- **Nothing in production, three ways.**
  1. **The build fails** if a harness module reaches its output: a small Vite plugin in `astro.config.mjs`, active when the flag is false, fails in `generateBundle` if any emitted chunk's modules (rendered length above 0) or facade module lies under `src/harness/`. It is `generateBundle`, not `load` or `resolveId`, because Rollup may load a module behind a dead branch before tree-shaking; what matters is what is emitted. **It is added to both `vite.plugins` and `worker.plugins`** (as a function, as the PDF.js guard is split today), because the harness engine is reached through the tool worker's bundle (`?worker&url`), which `vite.plugins` does not see. **Positive control:** on `npm run build:harness` the same plugin runs in report-only mode and must list `src/harness/engine.ts` in a worker chunk and the harness page's code in a page chunk; if it finds either missing, the harness build fails, so a bundler change that stops filling `chunk.modules` cannot let the guard pass silently.
  2. **A sentinel scan:** every `src/harness/` module exports one sentinel string; `scripts/check-harness.mjs` fails if any file under `dist/` holds it, the harness slug, the test words or the test engine's sentences, if the sitemap lists the harness, or if any built JS file is outside the allowed list (so a harness chunk with no tell-tale words is still caught). That list is derived, never kept by hand: the files `scripts/page-weight.mjs` finds by static reach from the built pages plus its `loadedLater` names, and the engine files the worker's engine glob (`src/engines/tools/`) yields, as `check:worker` already resolves them. The sentinel scan stays as the backstop to the guard. It runs after `npm run build` in CI, in `check:base`, and in `pages.yml` between its build and the upload, so the files that go public are the ones checked.
  3. **Task 1.1's diff** of the published island props.
  Alternative: defer every browser test to Edit PDF, as the drawing pad did (rejected: the pointer, keyboard and phone behaviour is the whole of this change, and Edit PDF's pull requests will be large already). The separate-worker-entry fallback named before is likely unneeded after the architect's measurement, and is kept only as the fix if the build guard ever fails.

### 10. How Edit PDF will tie content to items

`acceptedPlacements` takes items of exactly five keys, and what an item holds is out of scope. Edit PDF's five kinds each need content per item (kind, text, picture, colour). Edit PDF will tie them by index: its own second option (for example `contents`), a list as long as the placement's, item *i* holding the content of place *i*, checked by its engine against `places.length` after both are accepted. The placement's order is stable (the order added; removing an item removes its index), and `PagePlacer` reports removals by index so a tool can drop the matching content. Showing a chosen item's own content fields (its text, its colour) next to the typed place fields needs one addition to `PagePlacer`: a slot the tool fills for the chosen item. That slot is not built here, since no tool would use it yet; it is the first task of Edit PDF's change, or a small shared change before it, named there. The five-key contract of this change stays as it is.

### Draft words (for the owner's text review)

Written once in `src/widget/placement.ts`, marked as drafts as `failures.ts` marks its sentences. `<item>` is the option's `itemName`, `<items>` its `itemsName`, capitalised at the start of a sentence.

- Page row: "Previous page", "Next page", "Page" (field label), "of 500".
- Page field refused: "Use a page number from 1 to 500."
- Typed fields: "From the left edge (mm)", "From the top edge (mm)", "Width (mm)", "Height (mm)".
- Typed field refused: "Use a number from 0 to 160.0." (the range that fits, one decimal); not a number: "Use a number, such as 25 or 25.5."
- Box name: "Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall".
- Fieldset legend: "Box 2 on page 3".
- Remove button: "Remove box 2".
- Count line: "No boxes placed yet." / "1 box on this page, 3 boxes in all." / "No boxes on this page, 3 boxes in all."
- At the most: "You can place up to 5 boxes." (tied to the add button, which is marked as unavailable).
- Status after a move: the box name; at an edge, followed by "At the left edge." (or right, top, bottom).
- Status after removing: "Box 2 removed."; after a page change: "Page 4 of 500."
- Preview: "Getting page 3 ready"; past PDF.js's bounds or the time limit: "This page could not be shown. You can still place the box by typing where it goes."; size unreadable: "This page cannot be read, so nothing can be placed on it. Choose another page."
- Refused by the engine (default): "Where the box goes could not be used. Go back to your file and place it again."

The hint and the add and empty sentences are each tool's own registry words; the harness's are test words.

## Page weight and late loading

Measured on `c8f34f1` (`npm run build`, `npm run weigh`, gzip -9): `/merge-pdf` 79.7 KB, the heaviest `/sign-pdf` 81.0 KB, `/` 75.4 KB; `ToolWorkspace-*.js` 32,612 B and `ToolWorkspace-*.css` 2,058 B; `tool.worker-*.js` 7,502 B; at most 2,105.5 KB fetched after a pick (51 files).

- **Before a pick, every published page: unchanged (0 KB).** No published tool has a placement, so every island's props are byte-identical; `PlacementOption` is a type; the placer's code and CSS are their own lazy chunk; the shared words live in `placement.ts`, inside that chunk; `ToolWorkspace-*.css`, which every tool and hub page links before a pick, gains nothing. The one change every page fetches before a pick is `site.css`'s two new tokens (`--place-dark`, `--place-light`: a few bytes gzip, inside the tolerance below). `npm run weigh` must show every page within 0.05 KB of `main` (rounding); the heaviest stays `/sign-pdf` at 81.0 KB of the 100 KB budget.
- **After a pick, every tool:** the workspace chunk gains the lazy import, the once-only loader, the state and option rules and the preview queue (estimate +0.6 to +0.9 KB gzip on 32,612 B); `option-values-*.js`, which `ToolWorkspace` imports statically and so every tool fetches after a pick, gains `acceptedPlacements`, `placementRule`, `layerHundredths` and `PlacementRefused` (estimate +0.3 to +0.4 KB; `fitPlace` and `placeToLayer` sit in `src/engines/pages.ts` instead, so the engine-only geometry ships only in `pages-*.js` to page tools, about +0.1 KB); the tool worker gains the `preview` message, the drawing chain and the preview's time limit path (estimate +0.3 KB on 7,502 B); `thumbnail-*.js` gains `size` and `preview` (about +0.1 KB). The most fetched after a pick rises by about 1.5 KB to about 2,107 KB, named in the pull request.
- **For Edit PDF later:** its island props gain the placement's words (about 0.2 KB), so its page would sit near 81 KB before a pick, about 19 KB under the budget; after a pick it fetches the placer chunk (estimate 4.5 to 6 KB gzip JavaScript and 0.6 KB CSS).
- **WebAssembly:** unchanged. The preview uses PDF.js, already in every PDF page's draw set; the harness engine loads qpdf as every page tool does.

## Threats

- **A crafted placement message** (from a script on the page or a broken page): sizes and keys checked before numbers, whole safe integers only, bounded counts and values, own keys only; the engine re-checks against each page's real size after reading. No message can make an engine loop over a huge list, allocate by a value, or draw outside a page.
- **A crafted preview request:** sides and pixels checked in `isToWorker`; the worker's existing guard and the preview's own canvas budget (4 × 4 MP) bound the drawing; the worker's one drawing chain keeps two drawings from sharing the budget or the kept document, whatever the page sends.
- **A hostile PDF:** the preview is a thumbnail drawn larger; the thumbnail cap (entry 48) bounds unpacking, pictures, reading units and field names for each drawing. A page past them gives no picture and the job is not held up. A page that stays inside the reading units but paints for a long time (many full-page fills, the known operator-list weight limit) is stopped by the preview's 10 s time limit, which ends the reading worker, and that page is not asked for again for that file; so pressing Next always gets past it. An absurd page size (10⁸ points) gives a preview scaled by `previewBox`, and boxes clamp to `layerHundredths`, within safe integers.
- **A 120,000-page file:** nothing lists every page; one preview at a time.
- **Hostile file names:** not shown by the placer.
- **Leaks:** places are numbers; previews are `blob:` addresses revoked on replace, forget and `pagehide`; nothing to storage, the address, the title or the console; the harness spec judges every request after the pick with the shared no-upload rules.
- **The harness reaching production:** the build guard in `generateBundle`, the sentinel scan of `dist/` in CI, `check:base` and `pages.yml` before upload, and the island-props diff.

## Tests

- **Unit, `tests/unit/placement.test.ts`:** every function of decision 3, including rounding (25 mm round trip), edges on each side, `keepShape`, smallest side, a page smaller than the starting size, a tap at a corner, `stepped` with and without Shift at each edge, `typedMm` ("25", "25,5", "25.55" → 25.6, "", "1e3", "-1", "abc"), `previewBox` at 360px/density 3 and 1280px/density 2 and an absurd page shape, `placeWords` and `countLine` (one and several), `added` (a second and third box offset 10 mm from the last on the page, a box offset back inside at the bottom-right corner, never exactly on the last), `stackOrder` (a small box above a large one, the chosen box above all), `isTap` (a touch during a scroll is not a tap) and `handleTarget` (a corner flush with the frame's right and bottom edges keeps a whole 44 px target inside the frame). **`tests/unit/load-once.test.ts`:** the import function called once across several mounts and renders, and not again after a rejection.
- **Unit, `tests/unit/options.test.ts`:** `acceptedPlacements` with a test table: a good list; not an array; a typed array; a subclass of Array; empty; one too many (refused before any item is read, by a getter that throws); a hole; an item with a sixth key, a missing key, a prototype other than `Object.prototype`, `__proto__` as an own key; 1.5, -1, `NaN`, `Infinity`, `'5'`, `null`, `10n`; page 0; a side below `minSide`; 10,000,000,001; `fitPlace` flush, one hundredth over (taken and held), two over (refused); `placeToLayer` on a known layer; `optionsHold` and `optionsToSend` shown and hidden.
- **Unit, `tests/unit/preview.test.ts`:** the `preview` message guard (sides, pixels, extra keys) both ways; `OpenDocument.size` and `render` at preview size on `@napi-rs/canvas` for pages turned 0/90/180/270, a crop box, a user unit of 2; a page past the thumbnail cap answering `image: null` with `points`; **every fixture**: each page's viewport size against `readPages`' `PagePlace` within one hundredth (the tool-engines scenario), and page 1 of each drawn at preview size or answered `null` without throwing; the harness engine placing a 10 mm box on each turned page and the drawn ink's corner checked by PDF.js at 10 mm within one pixel at 288 ppi; **the preview's limits:** a fake worker that never answers a preview is dropped by message then ended at the limit, and the page is not asked for again after a resize or a density change; a slow many-fill page at preview size; a page of nested soft-mask groups at preview size stopping at the 4 × 4 MP budget; and **one drawing at a time:** a fake document counting drawings in progress never sees more than 1 while previews, thumbnails and five quick Next presses are mixed, and a new `documentKey` never closes the document under a running drawing.
- **State, failures, messages, registry, thumbnails queue:** `placement-set` only while listing; kept and cleared per decision 7; a refused typed value in `held` holding the main button with its sentence; `PlacementRefused` → `placement-refused` → the sentence built from `itemName`, with no number in it; the registry checks of the tool-registry requirement, each with a failing case, and the harness entry (imported directly) passing them; the preview slot first, latest page only, the slot kept while a stale request runs.
- **Palette,** `tests/unit/palette.test.ts`: `--place-dark` and `--place-light` against a white and a black page in both modes, at least one at 3 to 1, and neither redefined for dark mode.
- **Component,** `tests/unit/components.test.tsx`: markup with `renderToStaticMarkup` (the group and its label, labels, ids, `aria-describedby` on the page field naming "of N", `aria-disabled`, the handle `aria-hidden`, the legend, "Remove box 2", no `img` while there is no picture and the sentence as text, no `name`, `autocomplete="off"`); CSS holding `touch-action: pinch-zoom` on box and handle only, no `transition`, `animation`, `box-shadow` or hover rule on box or handle, and at least 44 px on every control; source without `getImageData`, `toDataURL`, `toBlob`, `localStorage`, `sessionStorage`.
- **End to end, `tests/e2e/harness/placement.spec.ts`,** phone (360 × 740, touch) and desktop (1280 × 800, mouse), and its pointer and keyboard cases also in `harness-firefox`: pick `text.pdf`; focus on the add button once read; add, focus on the new box; a second add lands 10 mm from the first, both reachable by touch; a small box on a large one reachable by touch; drag by mouse and by touch with the scroll position unchanged; a swipe outside boxes scrolls; a touch that stops a scroll does not move the box; a second touch point puts the box back; tap to place, and a tap with no box chosen doing nothing; the handle, `keepShape` variant; a box flush with the bottom-right corner at 360px, its handle target whole and no sideways scroll; arrows and Shift, the page not scrolling, the status sentence after 500 ms, the box's name not changed while focused; typed fields with a point and a comma, out of range holding the main button with the field's sentence, and Enter never running the job; Previous, Next and a typed page on `pages-500.pdf`, "Page 4 of 500." in the status region, the chosen item following the page, and quickly pressing Next five times; several items to the most, remove by its named button, focus after removing, the last removed; `mixed.pdf`'s turned and mixed-size pages: a box at 10 mm, then the job, and the report's layer points checked; Cancel and "Go back to your file" keep items, "Start again" clears; the waiting sentence shown as visible text in the blank box; 200% text and dark mode over a white page with no sideways scroll. **Large files** (tagged `@desktop`, generated as the other tools' large-file tests do): the 120,000-page file from `tests/fixtures/make-many-pages.mjs`, typing page 120,000 and page 60,000, each previewed, Previous and Next, a box placed on page 120,000 and sent to the harness engine; and the file over 100 MB from `make-large.mjs`, its page 1 previewed and a box placed and sent.
- **No upload and uniform requests (harness spec):** after the pick, every request is judged by the shared `watch`, `headersRead`, `violations` and `expectNothingStored` from `tests/e2e/no-upload.ts`: only `GET`s, no body, no query, no header set by a script, no cookie, no storage, and only files from an exact list of harness-build files for the pick and job phases, with the file's name and a word from `text.pdf`'s page text as the secrets. `builtFiles` (`no-upload.ts`) and `assets` (`tool-files.ts`) gain a root folder setting, so the harness spec lists files from `dist-harness/_astro`; the list is never widened. Picking `text.pdf`, `damaged-xref.pdf`, `password.pdf` (then its password) and `not-a-pdf.pdf` in turn fetches the placer's chunk and CSS before the read, and the same set of site files, by the judging rules in `tests/e2e/request-record.ts`; a placer chunk refused once at the first pick is not fetched again by later picks or renders. The old preview's `blob:` address no longer loads after Next, after removing the file, and after `pagehide`.
- **Timing, `tests/e2e/harness/performance.spec.ts`** in the `harness-performance` project: the 100 ms long-task check while dragging for two seconds at CPU ×4 (own tasks only, owner 30 Nov 2026), with one widget update at the end.
- **Screenshots for the pull request** (harness page, `openspec/changes/add-page-placement/screenshots/`), each at 360px and 1280px: `placement-empty` (file read, nothing placed, the button's sentence), `placement-one` (one box chosen with its handle and fields), `placement-two-added` (two boxes right after the second Add), `placement-several` (three boxes, one chosen), `placement-dragging` (mid-drag), `placement-corner` (a box flush with the bottom-right corner, its handle and focus ring inside the frame), `placement-field-error` (an out-of-range typed value, the main button held), `placement-waiting` (the blank box with its visible sentence), `placement-page-refused` (the page past PDF.js's bounds), `placement-long-file` (page 250 of 500), `placement-dark` (dark mode over a white page, a box chosen and focused), `placement-200-percent`. Also `merge-pdf` and `sign-pdf` at both widths, unchanged, to show published pages untouched.

## Risks / Trade-offs

- **[Safari and `touch-action: pinch-zoom`]** If iOS Safari ignores it, a finger on a box may scroll the page. → Hand check in issue #7; fallback `touch-action: none` on box and handle only (a pinch that starts on a box then does not zoom), named in the pull request.
- **[Screen readers and arrow keys]** In browse mode arrows read the page instead of moving the box. → The typed fields are the screen-reader way and the hint says so; the box's name gives its place. Hand checks with VoiceOver, NVDA and TalkBack, including that a keyboard move is read once (the status region) and not twice.
- **[A stray tap]** There is no undo, so a stray tap moves the chosen box. → Accepted for now; a touch that stops a scroll is not a tap; the box is dragged, typed or tapped back.
- **[Small boxes on a phone]** A 15 mm box is about 23 CSS px wide on an A4 page at 360px. → The handle's 44 px target sits outside the corner; tap-to-place and typing need no small target; browser pinch zoom enlarges the page.
- **[PDF.js and qpdf disagree on a page's size]** on a crafted or broken file. → Both follow PDF.js's rules (`pageBox`); one hundredth of tolerance; any larger difference is refused with a sentence, never drawn in the wrong place; the every-fixture test.
- **[The dead harness branch survives in production]** → Measured low by the architect with the flag defined as a constant; the build guard fails at `generateBundle` if it happens, and the sentinel scan checks `dist/` in CI and before the preview upload; fallback to a separate worker entry for the harness build.
- **[CI time]** Four more Playwright projects, a second build and two large-file cases. → The builds run one after the other; the harness specs are two files; measured in the pull request.
- **[The preview's cost on a slow phone]** Drawing a 4 MP page can take seconds. → One at a time, the latest page only, the blank box and "Getting page 3 ready" meanwhile, typing works before it arrives.

## Migration Plan

None. No published tool uses a placement until Edit PDF.

## Owner decisions

**Drag-and-place details (5 Dec 2026),** answered on this plan, each the plan's default, and built as written above:
1. several items per page, one moved at a time, each tool setting its own most (`maxItems`; Sign PDF would set 1);
2. one bottom-right corner handle with a 44 px target, plus typed width and height;
3. millimetres everywhere, one decimal shown, Letter pages included;
4. no snapping: boxes are only kept inside the page;
5. arrow keys move 1 mm, or 10 mm with Shift;
6. a tap or click moves the chosen box's middle there, and does nothing when no box is chosen.

Each is a constant or one branch in `placement.ts`. The questions still waiting that this change touches (waiting main buttons, shared pieces in their own pull request) are listed in proposal.md as default-keep questions for the pull request; none blocks the build.

## Carried forward to Edit PDF (the Privacy page)

No Privacy page words are needed in this change: no published tool has a placement, and "The pictures of your pages are drawn by the workers too" covers the larger preview. Edit PDF's change (and later Sign PDF's move onto placement) must cover, for the owner's review:
- where items are placed is a list of page numbers and positions, used only by the page and sent only to the tool's fresh worker with the job;
- it is kept through Cancel, a failed job and "Go back to your file"; unlike other choices, it is forgotten on "Choose another file", as well as on "Start again", removing or replacing the file, the file being read again, and leaving the page;
- the larger picture of a page is drawn by the workers from the copy they keep open, shown through a temporary in-browser address forgotten when the page changes, the file goes or the page is left;
- the sentence "In the other tools, the workers keep nothing open between one picture and the next." becomes untrue for a placement tool that does not show every page (it keeps the document open for its preview): either Edit PDF counts among "tools that show every page", or that sentence is widened.

## Departures during the build

Recorded for stage 2. Each keeps a promise the plan made where its stated way could not.
1. **`fitPlace` and `placeToLayer` are in `src/engines/places.ts`, not `pages.ts`.** Put in `pages.ts`, they made `pages-*.js` import `option-values-*.js`. Crop PDF and Grayscale PDF would then fetch one more file after a pick, and their no-upload tests failed. `pages-*.js` is now byte for byte the same size as on `main` (2,330 B). A `check:worker` rule keeps `pages.ts` from importing `option-values` or `places`.
2. **The placer's styles are a plain stylesheet (`PagePlacer.css`, `pp-` class prefix), not a CSS Module.** Astro links every CSS Module an island can reach, lazy ones included, on every tool and hub page before a pick (+0.9 KB on each). The stylesheet is imported with `?url` and linked by the workspace once, with the placer's code, through `load-once`. A failed link fails the same way as failed code.
3. **The placer imports no code from the workspace's chunk.** When it did, the bundler added a namespace helper to `rolldown-runtime-*.js`, which every page with an island loads before a pick (+107 B), and moved the picker's file check out of the picker's chunk. So the placer has its own copies of the layer rounding (`layerSide`) and the Enter rule (`entersValue`), each checked against the original by a unit test. The field-error id comes in as a prop.
4. **The keep-shape variant is a second harness tool, `harness-placement-shape`, on its own injected route,** not a preset. A rule is looked up by tool and key, so a preset could not choose it.
5. **The flag is read as `typeof import.meta.env !== 'undefined' && import.meta.env.PDFKARO_HARNESS`.** The end-to-end tests import the engines, and so `option-values.ts`, in plain Node, where `import.meta.env` is undefined. The production build still folds the expression away: the guard and `check:harness` pass, and `dist/` holds no harness word.
6. **The copy of the picker's styles fetched after a pick is now named `preload-helper.[hash].css`.** It has the same hash and the same bytes as before (`FilePicker.BzIpXEkf.css`). The workspace's own dynamic import puts the bundler's preload helper into the picker's chunk, which renames it. `sharedFiles` in `tests/e2e/tool-files.ts` and `loadedLater` accept either name.
7. **`loadedLater` and the page reach moved into `scripts/built-files.mjs`,** so `page-weight.mjs` and `check-harness.mjs` share one list (task 6.2's derived allowlist).
8. **The end-to-end port can be changed** (`E2E_PORT`, default 4321). Doing so needed one line fixed in `sign-pdf.spec.ts`: two places hard-coded `localhost:4321` (CLAUDE.md "left for later").
