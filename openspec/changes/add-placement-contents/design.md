# Design

## Context

- **The placement today** (`add-page-placement`, `CLAUDE.md` entry 52). `PlacementOption` holds words only (`key`, `label`, `hint`, `itemName`, `itemsName`, `addLabel`, `emptySentence`, `refusedSentence?`, `when?`; `src/tools/registry.ts` lines 212–232). Its rule is `optionPlacements[tool][key] = { maxItems, minSide, initial, keepShape }` (`src/widget/option-values.ts` lines 384–399), checked by `acceptedPlacements` (exactly five keys per item, whole hundredths, today in `option-values.ts`) and fitted by `fitPlace`/`placeToLayer` in `src/engines/places.ts`. `State.choices[key]` holds `readonly Place[]`, set by `placement-set { key, places }` (`src/widget/state.ts` line 221) and cleared on "Choose another file", "Start again", remove, replace, a new reading and `pagehide`. `PagePlacer` (`src/components/PagePlacer/PagePlacer.tsx`) owns the shown page and the chosen index as view state and reports `onChange(places)` once per finished move, add or remove.
- **What it lacks for Edit PDF.** Every item is "box N"; there is no kind, no per-item text and nowhere to show a chosen item's own fields. Its design decision 10 planned to tie contents by index in a second list, and named the slot as a shared piece to build before Edit PDF.
- **Chunk rule.** The placer is its own lazy chunk and imports no code from the workspace's chunk (departure 3: an import there added a namespace helper to `rolldown-runtime-*.js`, +107 B before a pick on every page). So the placer cannot import `TextField`; the workspace must draw it.
- **Text rules.** `optionTexts`, `cleanText`, `textProblem`, `characterRules['standard-font']` and `TextRefused` are written once in `option-values.ts` (`add-text-option`); `TextField` draws one typed text with its sentence between the label and the field, and Enter acts as the main button (`pressesButton` in `src/widget/keys.ts`).
- **Where the bundler puts engine checks.** Every export of `option-values.ts` that a published engine imports lands in `option-values-*.js`, which every tool fetches after a pick (`acceptedPassword` and `acceptedText` sit there today). The architect measured at stage 1 that leaving `acceptedPlacements` and `acceptedContents` there would cost every tool about +357 B after a pick once Edit PDF imports them, against +22 B with the checks in `places.ts` (only Edit PDF's rule line remains shared).
- **A carried-forward word fix.** `tooSmallSentence` writes "a <item>" (`src/widget/placement.ts` line 374), wrong for "image" (`add-page-placement`, "Carried forward to Edit PDF (words)").

## Goals / Non-Goals

**Goals:**
- A placement can hold items of several kinds, each with its kind's words and, when the kind asks, a text, chosen and shown for the chosen item only.
- One rule per kind, written once, checked again by the engine before it reads the file.
- No change for a placement without kinds; no change on any published page.

**Non-Goals:**
- Any choice per item but kind and text (colours, sizes, fonts): not needed by Edit PDF's first version (see `add-edit-pdf` design decision 4).
- A picture per item (Edit PDF's images change).
- Drawing an item's content on the preview.

## Decisions

### 1. Kinds are words in the registry, rules in `option-values.ts`

```ts
// src/tools/registry.ts (types only)
export type PlacementKind = {
  /** The value sent in each content: 'text', 'whiteout'. Lower case, unique in the placement. */
  value: string;
  /** One item of this kind, lower case: "text", "whiteout". Its number is added: "Text 2". */
  name: string;
  /** Several: "texts". */
  names: string;
  /** With its article: "a text", "an image". */
  withArticle: string;
  /** The drop-down's words for this kind: "Text". */
  option: string;
  /** Present exactly when the kind's rule holds a text: the field's label and hint. */
  text?: { label: string; hint: string };
  /**
   * A fixed sentence shown in the chosen item's group, under its legend, whenever an item of this kind is chosen, and
   * tied to its box with `aria-describedby` (owner, 6 Dec 2026, "Add the sentence": Edit PDF's whiteout warning).
   * Words only; never a pop-up, never announced by the status region.
   */
  note?: string;
};
export type PlacementOption = {
  // … unchanged fields …
  /** "a box": a sentence that names one item uses it (tooSmallSentence). */
  itemWithArticle: string;
  /** The kinds the visitor chooses from, in the drop-down's order. Left out: one plain kind, as before. */
  kinds?: readonly PlacementKind[];
  /** With kinds: the key the contents are sent under ("items"). */
  contentsKey?: string;
  /** With kinds: the drop-down's label, "What to add". */
  kindLabel?: string;
};

// src/widget/option-values.ts (read by the page and by engines; stays here)
export type PlacementKindRule = { text?: TextRule; initial?: { width: number; height: number } };
export type PlacementRule = { maxItems; minSide; initial; keepShape; kinds?: Readonly<Record<string, PlacementKindRule>> };
export type PlacedContent = { kind: string; text?: string };   // a type only

// src/engines/places.ts (engines only; moved here from option-values.ts, stage 1 architect finding 1)
export const placeLimits = { page: 1_000_000, value: 10_000_000_000 } as const;
export function layerHundredths(side: number): Hundredths;
export function acceptedPlacements(tool, key, value, table = optionPlacements): readonly Place[] | undefined;   // unchanged in behaviour
export function acceptedContents(tool, key, value, count, table = optionPlacements): readonly PlacedContent[] | undefined;
export class PlacementRefused extends Error { override name = 'PlacementRefused'; }
```

- Words in the registry and rules in the plain module, as every other option kind (`add-tool-options`), so the engine reads rules without the registry, and the registry test checks the two sets match.
- `contentsKey` rather than widening `Place`: the five-key contract and `acceptedPlacements` stay byte for byte as built and tested (decision 10 of `add-page-placement`). Alternatives: a sixth key `kind` on each place (rejected: every placement check and its tests change, and a text would then ride on a geometry record); one option per kind, each its own placement (rejected: one preview per placement, five previews of the same page).
- **The checks live in `src/engines/places.ts`** (stage 1, architect finding 1): `acceptedPlacements`, `placeLimits`, `layerHundredths` and `PlacementRefused` move there from `option-values.ts` unchanged in behaviour, and `acceptedContents` is written there. `places.ts` imports `placementRule`, `optionPlacements`, `cleanText` and `textProblem` from `option-values.ts`, which are already in the shared file. No page code uses the moved names (the placer has its own `layerSide`, whose test now compares it with `places.ts`; the worker knows `PlacementRefused` by its name only). The harness engine, `options.test.ts`, `messages.test.ts`, `preview.test.ts` and `placement.test.ts` import them from `places.ts`. A new `check:worker` rule fails if `option-values-*.js` holds a placement check (the fixed sentence "The placement was refused." or `acceptedContents`' own fixed words), so a later engine import cannot move them back unnoticed.
- `itemWithArticle` is required on every placement (the harness words gain "a box"); no a/an rule in code.

### 2. `acceptedContents` (security)

Called by an engine after `acceptedPlacements`, with the accepted count. `Array.isArray(value)` and `Object.getPrototypeOf(value) === Array.prototype`; `length === count` before any entry is read; each entry by index (a hole is refused), `Object.getPrototypeOf(entry) === Object.prototype`, `Object.keys(entry)` exactly `['kind']` or `['kind', 'text']` in either order; `kind` a string that is an own key of the rule's `kinds`; `text` present exactly when that kind has a text rule, a string whose length is checked against `8 × maxLength` UTF-16 units before `cleanText` runs (the form rule of `add-form-fields`), then `cleanText(text) === text` and `textProblem(text, rule) === null`. Anything else is `undefined`, and the engine throws `PlacementRefused` (fixed message, now in `places.ts`). A placement without kinds never calls it. Own keys only, as `acceptedValue`.

### 3. State: contents beside places, in one action

- `State.choices[contentsKey]` holds `readonly PlacedContent[]`. The action becomes `placement-set { key, places, contents? }`, setting both keys at once, so the two lists can never be seen out of step. A light shape check in the reducer (equal lengths, entries plain objects); the engine checks fully.
- The keep and clear moments of a placement apply to its contents key too: the reducer's existing placement clean-up (`withoutPlaces`, which drops every non-empty list of objects) already removes them, since contents are a list of objects; `looksLikePlaces` is renamed or widened only in its comment, and `State.choices`' value type gains `readonly PlacedContent[]`. A unit test pins each moment for both keys, `pagehide` (`clear('all')`) included. They are cleared by their shape (a non-empty list of objects), not by their key: see Risks.
- `optionsToSend` sends `contents` under `contentsKey` exactly when the placement is shown and has kinds; a hidden placement sends neither.

### 4. The placer keeps the two lists in step

- `PagePlacer` gains props `contents: readonly PlacedContent[]`, `onChange(places, contents)`, `onChoose(index: number | null)` and `itemFields?: (index: number, focus: boolean) => ReactNode`. Add appends a place and `{ kind }` (with `text: ''` when the kind holds words); remove splices both at the index; a move changes places only. The placer never reads or changes `text`.
- `itemNumber(contents, index)`: the item's number among items of its kind, counting in the order added; recomputed after a remove, so "Box 3" becomes "Box 2" (stable enough: the legend, box name and short name all follow).
- **The drop-down** is a native `<select>` labelled `kindLabel`, before the add button (the add row's place is below), in view state (starts on the first kind; kept across adds and page changes; reset when the placer mounts afresh). Native, so it is keyboard and screen-reader ready and 44 px tall by the site's control style. Alternatives: one add button per kind (rejected: five stacked 44 px buttons on a phone before any box); radios (rejected: five lines, and the choice is not an option of the job). Focus once the file is read goes to the drop-down when there are kinds, else to the add button as before.
- **The chosen index reaches the workspace** (stage 1, architect finding 3): the placer reports it through `onChoose(index | null)` whenever it changes (a press, focus, add, remove, a page change); the workspace keeps it in component state (`useState`), never in the reducer, and uses it only to point a hold sentence at the chosen item's field (decision 5) and to fill the slot.
- **The add row comes before the chosen item's group when there are kinds** (stage 1, UX E5, decided here rather than left to a screenshot): with kinds, the order under the preview is the count line, the add row (drop-down and add button), then the chosen item's fieldset (legend, note, text field, the four place fields, and the remove button last in the fieldset). On a phone the five fields of a text item take about 700 CSS px, and adding a second item would otherwise mean scrolling past them. A placement without kinds keeps today's order, so the existing harness specs and screenshots are unchanged.
- **The note.** When the chosen item's kind has a `note`, it is a paragraph under the legend, before the text field, with an id named in the box's `aria-describedby` (with the hint), so a screen reader hears it with the box; it shows whenever such an item is chosen, also after a page change or "Go back to your file". It is never put in the status region.
- **The slot.** In the chosen item's fieldset, after the legend and the note and before the four place fields, the placer calls `itemFields(index, focus)` when the item's kind has a text. The workspace returns a `TextField` (its words from the kind's `text`, its rule from the kind's rule) whose `onType` dispatches `placement-set` with the new contents. A render prop crosses the chunk boundary as a value, so the placer imports nothing from the workspace's chunk. `TextField` already sets `autocomplete="off"` and `spellcheck="false"` (so Chrome's enhanced spell check never sends the words to Google); the component test asserts both on the slot's field with `enter: 'value'`.
- **Focus after adding** (stage 1, UX A3): when the added kind holds words, the placer calls `itemFields(index, true)` once, and the workspace's `TextField` takes focus through its `focusRef` in an effect, so the visitor lands in the Words field, scrolled into view below the preview; the box is one Shift+Tab away. A kind without words keeps focus on the new box, as today.
- **Enter.** `TextField` gains `enter: 'button' | 'value'` (default `'button'`, so every published text field is unchanged); with `'value'` it sets `enterkeyhint="done"` and Enter takes the value only. Composition is still left alone (`pressesButton`).
- **Names.** With kinds, `boxName`, `legendFor`, `removeLabel`, `removedSentence`, `edgeSentence` and the status sentences use `kind.name` and `itemNumber` ("Text 2 on page 3, …"); `countLine` keeps `itemName`/`itemsName` ("item", "items"); `tooSmallSentence` uses the chosen kind's `withArticle`, else `itemWithArticle`.
- **The short name inside each box** ("Text 2"): a `span` inside the box, `aria-hidden` (the box's name already says it), 12 px at the box's top-left with 2 px padding, `--place-dark` text on a `--place-light` ground (the two fixed tokens, at least 4.5 to 1 against each other, held by the palette test). **Shown only when the box as drawn is wider and taller than the label with its padding** (stage 1, UX A1: at 360px an A4 page is about 0.55 px a point, so a 12 pt line box is about 7 px tall and a label would cover it or be cut through its letters). The placer measures the label once per mount (its width per name from one hidden measuring span, its height fixed by the CSS) and compares with each box's drawn size on every layout; a box too small shows no label, and the legend, the remove button and the box's name still name it. Shown with kinds only, so the harness's existing screenshots do not change.
- **Starting size.** `added` takes the chosen kind's `initial` when its rule gives one, else the placement's.

### 5. Holding the main button

`optionsHold` checks, after "nothing placed" and a refused typed place field: the first item in the order added whose kind has a text and whose text is empty (`{ kind: 'empty', sentence: "Type the words for label 1 on page 3 first." }`) or has a `textProblem` (`"Label 1 on page 3: " + the existing text sentence`). The page is named (stage 1, UX A2), because with up to 100 items over many pages the preview shows one page at a time; the words match the legend's "Label 1 on page 3". The sentence points at that item's text field's error id when that item is the chosen one (`onChoose`, decision 4), else at the main button's own hold sentence only. Sentences are fixed words around the kind's name, number and page; they never quote the text.

**Where the item names come from on the workspace side** (stage 1, architect finding 2). `options.ts` is in the workspace's chunk and `placement.ts` in the placer's; neither may import the other (departure 3 of `add-page-placement`: sharing a module between them put a helper in `rolldown-runtime-*.js`, +107 B before a pick on every page). So `options.ts` keeps its own small copy, `heldItemName(kinds, contents, index, page)` (the kind's name, capitalised, its number within its kind, and "on page N"), and `tests/unit/placement.test.ts` checks it against the placer's `itemNumber` and `legendFor` over every kind, removal order and page in a seeded set, as departure 3's three copies are checked. Alternative: the workspace computes every name and passes them to the placer as a prop (rejected: the placer would then need the workspace's names for its own sentences on every move). Guards: `check:worker`'s existing rule that the placer imports only React, the JSX runtime and the runtime chunk, plus a new rule that `ToolWorkspace-*.js` holds none of `placement.ts`'s own sentences (for example "From the left edge (mm)"), so the copy cannot be replaced by an import unnoticed.

### 6. The harness

A third harness tool, `harness-placement-kinds`, on its own injected route (as `harness-placement-shape`, `add-page-placement` departure 4): kinds `box` (no text, starting size 72 × 72, a test note) and `label` (a text of at most 20 standard-font characters), `contentsKey: 'items'`, `kindLabel: 'What to add'`, item words "item", "items", "an item", `maxItems: 5`. Its line in `optionPlacements` sits under the existing harness flag. The harness engine (`src/harness/engine.ts`) calls `acceptedContents` when the tool has kinds and reports each item as `kind, page, x, y, width, height, characters: N`, never the words (privacy). `check-harness.mjs`'s sentinel and word lists gain the new tool's slug and test words.

### Draft words (for the owner's text review)

Written once in `src/widget/placement.ts` (and the hold sentences' copy in `options.ts`): "What to add" is each tool's `kindLabel`, and a kind's `note` is each tool's own; the shared ones are "Type the words for <kind> <n> on page <p> first.", "<Kind> <n> on page <p>: " before the existing text sentence, and the kind-aware forms of the existing sentences ("Text 2 on page 3, 20 mm from the left, …", "Remove text 2", "Text 2 removed.").

## Page weight and late loading

Measured base: `CLAUDE.md` entry 52 (`ToolWorkspace-*.js` 35,140 B, `PagePlacer-*.js` 6,211 B, `PagePlacer-*.css` 816 B; most after a pick 2,115.4 KB).

- **Before a pick:** unchanged on every published page; the new types are types; no published island's props change; the placer's styles stay in its own stylesheet. `npm run weigh` within 0.05 KB of `main`.
- **After a pick, every tool:** `ToolWorkspace-*.js` gains the contents in `placement-set`, sending, holding and the slot's `TextField` wiring (estimate +0.4 to +0.7 KB gzip); `option-values-*.js` is unchanged here, and stays so once Edit PDF imports the checks, since they now live in `places.ts` (the architect measured +22 B for Edit PDF's own rule line, against +357 B had they stayed; the new `check:worker` rule holds it); `TextField`'s `enter` setting is a few bytes.
- **The placer (fetched by no published tool yet):** +0.8 to +1.2 KB JavaScript, about +0.1 KB CSS.
- **WebAssembly:** unchanged.
- **Measured before the build (task 0.1, the plan branch at 609505f, which holds `main`'s code; `npm run build`, gzip -9):** `ToolWorkspace-*.js` 35,140 B, `ToolWorkspace-*.css` 2,058 B, `PagePlacer-*.js` 6,211 B, `PagePlacer-*.css` 816 B, `option-values-*.js` 1,602 B, `tool.worker-*.js` 7,939 B, `rolldown-runtime-*.js` 117 B; `npm run weigh`: `/merge-pdf` 79.7 KB, `/sign-pdf` 81.0 KB, `/` 75.4 KB, most fetched after a pick 2,115.4 KB (53 files); `check:worker` and `check:harness` pass (58 built scripts reached or named). Every published island's props (33 islands) saved for task 6.3.

- **Measured after the build (task 6.2, `npm run build`, gzip -9):** `ToolWorkspace-*.js` 35,140 → 36,121 B (+981 B after the stage 2 fixes, +1,039 B before them; departure 1), `ToolWorkspace-*.css` 2,058 B unchanged, `PagePlacer-*.js` 6,211 → 7,112 B (+901 B), `PagePlacer-*.css` 816 → 962 B (+146 B), `option-values-*.js` 1,602 B, the same file and hash (`option-values-DhvaCB2e.js`), `tool.worker-*.js` 7,939 B, the same file and hash, `rolldown-runtime-*.js` 117 B unchanged; no built file added or removed. Before a pick: every tool page's HTML 1 to 2 B lighter (the workspace chunk's new hash in its links), every other page byte for byte the same; `npm run weigh` gzip column unchanged on every page (`/merge-pdf` 79.7 KB, `/sign-pdf` 81.0 KB, `/` 75.4 KB); every published island's 33 props byte-identical to task 0.1's. Most fetched after a pick 2,115.4 → 2,117.4 KB (53 files; +2.0 KB, of which 1.0 KB is the placer's two files, fetched by no published tool).

## Departures during the build

Recorded for stage 2.

1. **After a pick every tool fetches 981 B more (1,039 B before the stage 2 fixes), not the planned 0.4 to 0.7 KB.** `ToolWorkspace-*.js` holds the contents in `placement-set` and its light check (`state.ts`), `placedContents`, `heldItemName`, the item-words hold and sending (`options.ts`), the words slot and `ItemWordsField` with its once-said sentence (`ToolWorkspace.tsx`), and the widened `setPlacement` (`useToolRun.ts`). `option-values-*.js` and the worker are unchanged, as planned. The extra is the owner's to accept (stage 2 question).
2. **The third harness tool takes 100 items, not 5.** The timing check (task 5.4) types into one label with 100 items placed, which a most of 5 cannot hold. Its other tests do not depend on the most; the at-the-most case stays tested on `harness-placement`.
3. **`playwright.config.ts` changed:** the three harness projects' `testMatch` now also takes `harness/placement-kinds.spec.ts` (tasks 5.2 and 5.3 name the spec but not the config line).
4. **Test fixtures gained `itemWithArticle`.** Being required, it was added to the placement literals in `components`, `failures`, `options` and `registry` tests, and `placement.test.ts`'s two `tooSmallSentence` calls pass `{ itemWithArticle: 'a box' }`; no assertion changed. Task 2.1's moves changed import lines only.
5. **A hold kind of its own.** Refused item words hold the main button with the new `HoldKind` `'item-words'`, said under the button (`holdsUnderButton`). Missing words use the existing `'empty'`. `textSentence` takes `Pick<TextOption, 'emptySentence' | 'charactersAdvice'>` (a type widening only). As built first, the button's description also named the chosen item's field sentence; stage 2 (UX 1) found the button then read the problem twice, so it names only the sentence under it, and decision 5's "points at that item's text field's error id when that item is the chosen one" is dropped. The placer's `onChoose` now only lets the workspace forget its once-said sentence (departure 13); no chosen index is kept in workspace state, and `OptionHold` carries no item index (stage 2 round 2, code review: nothing read it).
6. **Contents out of step with the places, or naming an undeclared kind, hold with the placement's empty sentence** ("Add an item first."), so nothing unchecked is sent; the placer never makes such a list, so a visitor never sees it.
7. **Read order is tested with a Proxy.** An array's `length` cannot be a getter; the options test wraps a list in a recording Proxy (which passes `Array.isArray` and the prototype check) and checks the length is read before any entry, and no entry with the wrong length.
8. **The short name's `aria-hidden` is checked in the browser, not the component test.** A static render has no layout, so no name is measured and none drawn; the component test checks the one hidden measuring copy, and `placement-kinds.spec.ts` checks the drawn name is `aria-hidden` and not in the box's name. The measuring step sets state in a layout effect, with one `eslint-disable` line and its reason (a drawn size can only be read after layout).
9. **The registry check for a kind's text also holds its hint to the rule** (ends with the rule's own words, and any "N characters" is the limit), as for a text option; the spec's list is otherwise as written.
10. **Two placer styles beyond the short name:** `.pp-kind` (the drop-down as wide as the place fields) and `.pp-fields .field` (the words field spaced as the place fields under the legend, instead of the text option's 1.5rem gap), both `pp-` prefixed.
11. **The engine's refusal is shown in the browser by a stand-in for a crafted page:** the end-to-end test wraps `Worker.prototype.postMessage` before the page loads and changes the job message's words to refused ones, leaving the page's own; the harness has no result "Go back to your file", so keeping words is tested after Cancel and after a failure.
12. **Choosing an item clears the words field's one focus** (`choose` in the placer), so choosing a label again later never moves focus into its field; `focus` is true only on the renders between adding it and the next choice.

13. **Stage 2 fixes.** The stray `base-sizes.txt` at the repository root removed. `acceptedContents` and `acceptedPlacements` take exactly their keys as enumerable own keys (a hidden `kind` or `page` beside another key is refused; the place check had the gap on `main`, crafted direct calls only, since structured clone drops hidden keys). The registry test refuses two placements sharing a contents key. A refused-words sentence is remembered by item count, index and kind, and forgotten whenever the placer reports a change of its chosen item, so it is said again after an add, a removal, choosing another item or "Start again". With kinds, the count line and a kind's note have the place fields' 0.75rem gap below (`.pp-count`, `.pp-kindNote`). The no-upload test also checks the title and the workers' consoles.

### Left for later

- A second say-once path for item words (`itemWordsSaid`) beside the workspace's `holdKey` rule (architect, stage 2, low): fold them into one when Edit PDF's own holds arrive.

## Threats

- **Crafted contents** from a script on the page: the list's length is tied to the accepted places before any entry is read, keys are exact, texts are length-checked before cleaning, no value is allocated by or looped over beyond `maxItems` (at most 1,000) entries of at most `maxLength` characters. Refusal is a fixed error.
- **Leaks:** words are in the page's memory and the job message only; not in a box's accessible name, the address, the title, storage or the console; the harness report holds lengths only; the no-upload test uses typed words as secrets.
- **Hostile file names:** not shown by the placer.
- **A contents key that collides with another key of the job** (stage 1, security): `contentsKey` goes through the same checks as an option key, so the registry test refuses `passwords` (the key the worker sends) and every key the page's items send (`cuts`, `pages`, `turns`, `order`), as well as presets, other options and form keys; otherwise a future placement's contents could be overwritten by, or mixed with, the input file's passwords in the job message.

## Tests

- **Unit, `tests/unit/options.test.ts`:** `acceptedContents` with every case of the tool-engines scenario, including a getter on `length` and on an entry that throws (read order), and a 1 MB text refused by length before `cleanText` is called (spy), imported from `places.ts`; `optionsHold` order (nothing placed, refused place field, first empty item, first refused item); `optionsToSend` with and without kinds, hidden.
- **Unit, `tests/unit/state.test.ts`:** `placement-set` with contents; both keys kept and cleared at each moment, `pagehide` included; a list of objects under an unrelated key cleared with them (pinning the shape rule named in Risks); lengths out of step refused by the light check.
- **Unit, `tests/unit/placement.test.ts`:** `itemNumber` after removals; every kind-aware sentence; `heldItemName` in `options.ts` against `itemNumber` and `legendFor` over a seeded set; `layerSide` against `places.ts`'s `layerHundredths`; the short name's fit rule (shown, not shown at each side); `tooSmallSentence` with "an image"; `added` with a kind's starting size.
- **Unit, `tests/unit/registry.test.ts`:** every check of the tool-registry scenario, each with a failing case, including a contents key of `passwords` and of each key the items send; the third harness entry imported directly.
- **Component, `tests/unit/components.test.tsx`:** the drop-down's label and order, the slot's position in the fieldset, the short name `aria-hidden`, the note's id in the box's `aria-describedby`, the add row before the fieldset only with kinds, `TextField` with `enter: 'value'` (`enterkeyhint="done"`, still `autocomplete="off"` and `spellcheck="false"`); the palette test for the short name's colours.
- **Harness engine, `tests/unit/harness-engine.test.ts`:** a report with kinds and lengths and no words.
- **End to end, `tests/e2e/harness/placement-kinds.spec.ts`** (harness phone, desktop and Firefox projects): every scenario of the tool-page delta, including focus to the drop-down once read, focus to a label's text field after adding it, the note shown and read with a box, the short name absent on a thin box, Enter in a label's field not starting the job, removal renumbering, the hold sentences read with the main button, Cancel and "Go back to your file" keeping words, "Choose another file" clearing them, no item restored after `pagehide` (dispatched as the existing harness test does), 200% text and dark mode; the no-upload case of the privacy delta with typed words as secrets. **Timing,** in `harness-performance`: 100 items placed, 200 characters typed into one label at CPU ×4, no own task over 100 ms.
- **The existing harness specs** run unchanged.
- **Screenshots** (harness page, 360px and 1280px): `kinds-empty` (the drop-down and add button), `kinds-two` (a box and a label, the label chosen with its field and focus in it), `kinds-note` (a box chosen with its note), `kinds-thin` (360px only: a thin box with no short name), `kinds-hold` (the main button waiting for a label's words), `kinds-dark`, `kinds-200-percent`; and `merge-pdf`, `sign-pdf` unchanged.

## Risks / Trade-offs

- **[Renumbering after a remove]** "Box 3" becomes "Box 2", which a screen reader user may not expect. → The status region says which was removed; every name follows at once; numbering stays within kind, so other kinds keep their numbers.
- **[The short name covers part of the page under a box]** → 12 px, shown only when the box is larger than it; the page under it is still shown around it, and the typed fields give exact places.
- **[Contents are cleared by their shape, not their key]** (stage 1, architect finding 4). `withoutPlaces` drops every non-empty list of plain objects at the placement moments, so contents go with places without naming their key. A later option holding a list of objects (the per-item picture piece planned for Edit PDF's images) would be cleared at those moments without anyone deciding it. → Accepted for now and pinned by a state test; clearing by declared keys comes with the per-item picture change, which must decide it.
- **[A copy of the item-name rule on each side of the chunk boundary]** → Tested against each other over a seeded set; `check:worker` keeps the placer's imports and the workspace's chunk free of each other's code.
- **[A render prop across the chunk boundary re-renders the slot often]** → The slot is drawn only for the chosen item; typing dispatches once per keystroke, as every text option does; the timing test covers 100 items.

## Owner decisions

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026)** and **Drag-and-place details (5 Dec 2026)**: built on, unchanged.
- **Edit PDF published before images (6 Dec 2026, "Publish now, images later").** `/edit-pdf` ships with text, rectangles, lines, highlights and whiteout; images follow in their own pull requests (a shared per-item picture piece, then `add-edit-pdf-images`). This change needs no picture per item.
- **The whiteout sentence (6 Dec 2026).** Asked first, the owner chose "Hint, note, FAQ"; asked again with the reviewers' reasons, "Add the sentence": besides the hint, the result note, the FAQ and the Privacy wording, Edit PDF shows one fixed sentence under each whiteout item whenever it is chosen, read with its box, not a pop-up. That is why a kind may carry a `note` (decision 1); Edit PDF's words are in its own change.
- **No colour choice for now (6 Dec 2026, "No choice for now").** So no choice per item other than its kind and text is built here (Non-Goals).

## Migration Plan

None. No published tool uses a placement until `add-edit-pdf`.
