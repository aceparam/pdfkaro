# Design

## Context

- **The placement today** (`add-page-placement`, `CLAUDE.md` entry 52). `PlacementOption` holds words only (`key`, `label`, `hint`, `itemName`, `itemsName`, `addLabel`, `emptySentence`, `refusedSentence?`, `when?`; `src/tools/registry.ts` lines 212–232). Its rule is `optionPlacements[tool][key] = { maxItems, minSide, initial, keepShape }` (`src/widget/option-values.ts` lines 384–399), checked by `acceptedPlacements` (exactly five keys per item, whole hundredths) and fitted by `fitPlace`/`placeToLayer` in `src/engines/places.ts`. `State.choices[key]` holds `readonly Place[]`, set by `placement-set { key, places }` (`src/widget/state.ts` line 221) and cleared on "Choose another file", "Start again", remove, replace, a new reading and `pagehide`. `PagePlacer` (`src/components/PagePlacer/PagePlacer.tsx`) owns the shown page and the chosen index as view state and reports `onChange(places)` once per finished move, add or remove.
- **What it lacks for Edit PDF.** Every item is "box N"; there is no kind, no per-item text and nowhere to show a chosen item's own fields. Its design decision 10 planned to tie contents by index in a second list, and named the slot as a shared piece to build before Edit PDF.
- **Chunk rule.** The placer is its own lazy chunk and imports no code from the workspace's chunk (departure 3: an import there added a namespace helper to `rolldown-runtime-*.js`, +107 B before a pick on every page). So the placer cannot import `TextField`; the workspace must draw it.
- **Text rules.** `optionTexts`, `cleanText`, `textProblem`, `characterRules['standard-font']` and `TextRefused` are written once in `option-values.ts` (`add-text-option`); `TextField` draws one typed text with its sentence between the label and the field, and Enter acts as the main button (`pressesButton` in `src/widget/keys.ts`).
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

// src/widget/option-values.ts
export type PlacementKindRule = { text?: TextRule; initial?: { width: number; height: number } };
export type PlacementRule = { maxItems; minSide; initial; keepShape; kinds?: Readonly<Record<string, PlacementKindRule>> };
export type PlacedContent = { kind: string; text?: string };
export function acceptedContents(tool, key, value, count, table = optionPlacements): readonly PlacedContent[] | undefined;
```

- Words in the registry and rules in the plain module, as every other option kind (`add-tool-options`), so the engine reads rules without the registry, and the registry test checks the two sets match.
- `contentsKey` rather than widening `Place`: the five-key contract and `acceptedPlacements` stay byte for byte as built and tested (decision 10 of `add-page-placement`). Alternatives: a sixth key `kind` on each place (rejected: every placement check and its tests change, and a text would then ride on a geometry record); one option per kind, each its own placement (rejected: one preview per placement, five previews of the same page).
- `itemWithArticle` is required on every placement (the harness words gain "a box"); no a/an rule in code.

### 2. `acceptedContents` (security)

Called by an engine after `acceptedPlacements`, with the accepted count. `Array.isArray(value)` and `Object.getPrototypeOf(value) === Array.prototype`; `length === count` before any entry is read; each entry by index (a hole is refused), `Object.getPrototypeOf(entry) === Object.prototype`, `Object.keys(entry)` exactly `['kind']` or `['kind', 'text']` in either order; `kind` a string that is an own key of the rule's `kinds`; `text` present exactly when that kind has a text rule, a string whose length is checked against `8 × maxLength` UTF-16 units before `cleanText` runs (the form rule of `add-form-fields`), then `cleanText(text) === text` and `textProblem(text, rule) === null`. Anything else is `undefined`, and the engine throws the existing `PlacementRefused` (fixed message). A placement without kinds never calls it. Own keys only, as `acceptedValue`.

### 3. State: contents beside places, in one action

- `State.choices[contentsKey]` holds `readonly PlacedContent[]`. The action becomes `placement-set { key, places, contents? }`, setting both keys at once, so the two lists can never be seen out of step. A light shape check in the reducer (equal lengths, entries plain objects); the engine checks fully.
- The keep and clear moments of a placement apply to its contents key too: the reducer's existing placement clean-up (`withoutPlaces`, which drops every non-empty list of objects) already removes them, since contents are a list of objects; `looksLikePlaces` is renamed or widened only in its comment, and `State.choices`' value type gains `readonly PlacedContent[]`. A unit test pins each moment for both keys.
- `optionsToSend` sends `contents` under `contentsKey` exactly when the placement is shown and has kinds; a hidden placement sends neither.

### 4. The placer keeps the two lists in step

- `PagePlacer` gains props `contents: readonly PlacedContent[]`, `onChange(places, contents)` and `itemFields?: (index: number) => ReactNode`. Add appends a place and `{ kind }` (with `text: ''` when the kind holds words); remove splices both at the index; a move changes places only. The placer never reads or changes `text`.
- `itemNumber(contents, index)`: the item's number among items of its kind, counting in the order added; recomputed after a remove, so "Box 3" becomes "Box 2" (stable enough: the legend, box name and short name all follow).
- **The drop-down** is a native `<select>` labelled `kindLabel`, before the add button, in view state (starts on the first kind; kept across adds and page changes; reset when the placer mounts afresh). Native, so it is keyboard and screen-reader ready and 44 px tall by the site's control style. Alternatives: one add button per kind (rejected: five stacked 44 px buttons on a phone before any box); radios (rejected: five lines, and the choice is not an option of the job). Focus once the file is read goes to the drop-down when there are kinds, else to the add button as before.
- **The slot.** In the chosen item's fieldset, after the legend and before the four place fields, the placer calls `itemFields(index)` when the item's kind has a text. The workspace returns a `TextField` (its words from the kind's `text`, its rule from the kind's rule) whose `onType` dispatches `placement-set` with the new contents. A render prop crosses the chunk boundary as a value, so the placer imports nothing from the workspace's chunk.
- **Enter.** `TextField` gains `enter: 'button' | 'value'` (default `'button'`, so every published text field is unchanged); with `'value'` it sets `enterkeyhint="done"` and Enter takes the value only. Composition is still left alone (`pressesButton`).
- **Names.** With kinds, `boxName`, `legendFor`, `removeLabel`, `removedSentence`, `edgeSentence` and the status sentences use `kind.name` and `itemNumber` ("Text 2 on page 3, …"); `countLine` keeps `itemName`/`itemsName` ("item", "items"); `tooSmallSentence` uses the chosen kind's `withArticle`, else `itemWithArticle`.
- **The short name inside each box** ("Text 2"): a `span` inside the box, `aria-hidden` (the box's name already says it), 12 px at the box's top-left with 2 px padding, `--place-dark` text on a `--place-light` ground (the two fixed tokens, at least 4.5 to 1 against each other, held by the palette test), clipped by the box (`overflow: hidden` on an inner wrapper, so the focus ring drawn by `::after` is not clipped). Shown with kinds only, so the harness's existing screenshots do not change.
- **Starting size.** `added` takes the chosen kind's `initial` when its rule gives one, else the placement's.

### 5. Holding the main button

`optionsHold` checks, after "nothing placed" and a refused typed place field: the first item in the order added whose kind has a text and whose text is empty (`{ kind: 'empty', sentence: "Type the words for label 1 first." }`) or has a `textProblem` (`"Label 1: " + the existing text sentence`). The sentence points at that item's text field's error id when that item is chosen, else at the main button's own hold sentence only. Sentences are fixed words around the kind's name and number; they never quote the text.

### 6. The harness

A third harness tool, `harness-placement-kinds`, on its own injected route (as `harness-placement-shape`, `add-page-placement` departure 4): kinds `box` (no text, starting size 72 × 72) and `label` (a text of at most 20 standard-font characters), `contentsKey: 'items'`, `kindLabel: 'What to add'`, item words "item", "items", "an item", `maxItems: 5`. Its line in `optionPlacements` sits under the existing harness flag. The harness engine (`src/harness/engine.ts`) calls `acceptedContents` when the tool has kinds and reports each item as `kind, page, x, y, width, height, characters: N`, never the words (privacy). `check-harness.mjs`'s sentinel and word lists gain the new tool's slug and test words.

### Draft words (for the owner's text review)

Written once in `src/widget/placement.ts`: "What to add" is each tool's `kindLabel`; the shared ones are "Type the words for <kind> <n> first.", "<Kind> <n>: " before the existing text sentence, and the kind-aware forms of the existing sentences ("Text 2 on page 3, 20 mm from the left, …", "Remove text 2", "Text 2 removed.").

## Page weight and late loading

Measured base: `CLAUDE.md` entry 52 (`ToolWorkspace-*.js` 35,140 B, `PagePlacer-*.js` 6,211 B, `PagePlacer-*.css` 816 B; most after a pick 2,115.4 KB).

- **Before a pick:** unchanged on every published page; the new types are types; no published island's props change; the placer's styles stay in its own stylesheet. `npm run weigh` within 0.05 KB of `main`.
- **After a pick, every tool:** `ToolWorkspace-*.js` gains the contents in `placement-set`, sending, holding and the slot's `TextField` wiring (estimate +0.4 to +0.7 KB gzip); `option-values-*.js` is unchanged unless `acceptedContents` is pulled in by a published engine (none here; the bundler kept `acceptedPlacements` out of it, departure 9); `TextField`'s `enter` setting is a few bytes.
- **The placer (fetched by no published tool yet):** +0.8 to +1.2 KB JavaScript, about +0.1 KB CSS.
- **WebAssembly:** unchanged.

## Threats

- **Crafted contents** from a script on the page: the list's length is tied to the accepted places before any entry is read, keys are exact, texts are length-checked before cleaning, no value is allocated by or looped over beyond `maxItems` (at most 1,000) entries of at most `maxLength` characters. Refusal is a fixed error.
- **Leaks:** words are in the page's memory and the job message only; not in a box's accessible name, the address, the title, storage or the console; the harness report holds lengths only; the no-upload test uses typed words as secrets.
- **Hostile file names:** not shown by the placer.

## Tests

- **Unit, `tests/unit/options.test.ts`:** `acceptedContents` with every case of the tool-engines scenario, including a getter on `length` and on an entry that throws (read order), and a 1 MB text refused by length before `cleanText` is called (spy); `optionsHold` order (nothing placed, refused place field, first empty item, first refused item); `optionsToSend` with and without kinds, hidden.
- **Unit, `tests/unit/state.test.ts`:** `placement-set` with contents; both keys kept and cleared at each moment; lengths out of step refused by the light check.
- **Unit, `tests/unit/placement.test.ts`:** `itemNumber` after removals; every kind-aware sentence; `tooSmallSentence` with "an image"; `added` with a kind's starting size.
- **Unit, `tests/unit/registry.test.ts`:** every check of the tool-registry scenario, each with a failing case; the third harness entry imported directly.
- **Component, `tests/unit/components.test.tsx`:** the drop-down's label and order, the slot's position in the fieldset, the short name `aria-hidden`, `TextField` with `enter: 'value'` (`enterkeyhint="done"`); the palette test for the short name's colours.
- **Harness engine, `tests/unit/harness-engine.test.ts`:** a report with kinds and lengths and no words.
- **End to end, `tests/e2e/harness/placement-kinds.spec.ts`** (harness phone, desktop and Firefox projects): every scenario of the tool-page delta, including focus to the drop-down once read, Enter in a label's field not starting the job, removal renumbering, the hold sentences read with the main button, Cancel and "Go back to your file" keeping words, "Choose another file" clearing them, 200% text and dark mode; the no-upload case of the privacy delta with typed words as secrets. **Timing,** in `harness-performance`: 100 items placed, 200 characters typed into one label at CPU ×4, no own task over 100 ms.
- **The existing harness specs** run unchanged.
- **Screenshots** (harness page, 360px and 1280px): `kinds-empty` (the drop-down and add button), `kinds-two` (a box and a label, the label chosen with its field), `kinds-hold` (the main button waiting for a label's words), `kinds-dark`, `kinds-200-percent`; and `merge-pdf`, `sign-pdf` unchanged.

## Risks / Trade-offs

- **[Renumbering after a remove]** "Box 3" becomes "Box 2", which a screen reader user may not expect. → The status region says which was removed; every name follows at once; numbering stays within kind, so other kinds keep their numbers.
- **[The short name covers part of the page under a small box]** → 12 px, clipped by the box; the page under it is still shown around it, and the typed fields give exact places.
- **[A render prop across the chunk boundary re-renders the slot often]** → The slot is drawn only for the chosen item; typing dispatches once per keystroke, as every text option does; the timing test covers 100 items.

## Migration Plan

None. No published tool uses a placement until `add-edit-pdf`.
