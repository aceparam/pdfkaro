# Proposal

## Why

Edit PDF, the next Phase 2 "Edit and sign" row after Fill a form, puts five kinds of item on a page (owner, 5 Dec 2026, "All five"): text, rectangles and lines, highlights and whiteout, and later images. The shared placement of `add-page-placement` (`CLAUDE.md` entry 52) places boxes only: every item is the same "box", with five numbers and nothing else. It cannot say which kind an item is, hold what an item says (the words of a text), or show the chosen item's own fields beside its place. Its own design (decision 10, "How Edit PDF will tie content to items") names this missing piece, "a slot the tool fills for the chosen item", and leaves it to "the first task of Edit PDF's change, or a small shared change before it". `SPEC.md` "Build phases" rule 3 says a shared component a tool needs comes in its own pull request first, as the drawing pad, the picture field, the form list and the placement itself did. This is that change. It also settles the word fix carried forward from `add-page-placement` ("item words carrying their own article, such as 'an image'").

## What Changes

- **Kinds of item.** A placement may declare a list of kinds in the registry, each by its words only: a value, its name for one and for several ("text", "texts"; "rectangle", "rectangles"), its name with its article ("a text", "an image"), when the kind holds words the words of its text field, and optionally a fixed note shown with every item of that kind (Edit PDF's whiteout warning, owner 6 Dec 2026). Each kind's rule is written once in `src/widget/option-values.ts`, inside the placement's line: whether it holds a text and that text's limit and character rule (the existing text rules), and optionally its own starting size. A placement with no kinds works exactly as today.
- **Choosing what to add.** With kinds, the add row gains a labelled native drop-down ("What to add") before the add button, the first kind chosen, and the add row moves up, before the chosen item's group, so a second item can be added on a phone without scrolling past the first one's fields. The add button adds an item of the chosen kind; when that kind holds words, focus goes to its text field. The drop-down is view state, never sent.
- **What each item holds, sent beside its place.** The items' contents are a second list, as long as the places, item *i* holding the content of place *i* (`add-page-placement` decision 10), sent to the engine under a key the placement declares (`contentsKey`). Each content is the item's kind and, when its kind holds words, its text. The five-key place contract and `acceptedPlacements` are unchanged. The placement checks move from `option-values.ts`, which every tool fetches after a pick, into `src/engines/places.ts`, which only engines with a placement import (stage 1, architect: +22 B for every tool once Edit PDF ships, against +357 B), and a new engine-side check written there, `acceptedContents`, takes the list only when it is a plain array exactly as long as the places, each entry a plain object with exactly the keys its kind allows, the kind declared, and the text one the text field would take, cleaned; else the engine refuses with the existing `placement-refused` failure.
- **The chosen item's own fields.** When the chosen item's kind has a note, it is shown under the item's legend and read with its box. When the kind holds words, its text field is shown next, before the four place fields. The workspace draws the field (the placer imports no workspace code, `add-page-placement` departure 3), through a slot the placer leaves for it. Enter in it takes the value and never starts the job.
- **Words for each item.** With kinds, each item is named by its kind and its number among items of that kind: the box "Text 2 on page 3, 20 mm from the left, …", the legend "Text 2 on page 3", the remove button "Remove text 2", the status sentences. Each box also shows that short name ("Text 2") as small visible text inside its top-left corner, in the boxes' two fixed colours, so items can be told apart without a screen reader, but only when the box as drawn is larger than the label; a thin box shows none. The count line uses the placement's own generic words ("items").
- **The contents key is checked like an option key:** never `passwords`, a key the page's items send, a preset, another option or a form key.
- **Item words carry their own article.** A placement gains `itemWithArticle` ("a box"), and each kind its own, so "This page is too small to place an image on." reads right with no a/an rule in code (carried forward from `add-page-placement`).
- **The main button waits for each item's words.** While an item whose kind holds words has none, or holds a character its rule refuses or too many, the main button waits with a sentence naming the first such item and its page ("Type the words for text 2 on page 3 first.", "Text 2 on page 3: Some characters cannot be used."), as for a placement with nothing placed.
- **Kept and cleared with the places.** Contents are kept and cleared at exactly the moments places are: kept through Cancel, a failure and "Go back to your file"; cleared by "Choose another file", "Start again", removing or replacing the file, a new reading and leaving the page. Removing an item removes its content.
- **Tested in the harness.** A third harness tool, `harness-placement-kinds`, with two kinds (one holding a short text), only in the harness build, tested end to end at 360px and 1280px (the `quality-gates` rule for a shared piece with no published page). Its test engine lists each item's kind and place, and the length of its text, never the text itself.

### Scope

- **Shared code only:** the registry type, `src/widget/option-values.ts`, `src/widget/placement.ts`, `src/widget/options.ts`, `src/widget/state.ts`, `src/components/PagePlacer/`, `ToolWorkspace`, `TextField` (an Enter setting), the harness and their tests.
- **Out of scope:** Edit PDF itself (`add-edit-pdf`, the next change), drawing anything into a PDF, colours, sizes or any choice per item other than its kind and its text, a picture per item (left to Edit PDF's images change, which plans its own shared piece if needed), showing an item's content inside its box on the preview (only its short name is shown), turning items, undo, and moving Sign PDF onto placement.

### `SPEC.md` sections

- "Scope notes for specific tools": Edit PDF ("adds text, images, shapes, highlights and whiteout on top of a page").
- "Build phases", rule 3: a shared component in its own pull request first. Edit PDF is a Phase 2 "Edit and sign" tool, fifth in that group's catalogue order, after Fill a form.
- "Tool page anatomy", parts 4 and 5; "Details that apply everywhere".
- "Rules for the code", 1 to 4.
- "What we are building", rule 5, "Works on a phone"; "Look and feel" and the 4 Dec 2026 Tool workspace look; "Banned patterns".
- "Privacy, limits and security", browser tools.
- "Definition of done": keyboard alone and screen reader, contrast, never blocking the page for more than 100 ms (judged on our own code, owner 30 Nov 2026).

## Where files are processed, and new requests

No file is processed by this change beyond what `add-page-placement` already does. No request is added: the kinds, the drop-down and the slot are in the placer's chunk and the workspace's chunk, which a placement tool already fetches at the pick, whatever the file holds. Contents are words and kind names in the page's memory, sent only to the tool's fresh worker with the job; never stored, logged, put in the address or title, or sent in any request. No published tool has a placement, so no Privacy page words are needed here; `add-edit-pdf` adds them.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026).**
- **Drag-and-place details (5 Dec 2026):** several items, one moved at a time, each tool setting its most; no snapping; millimetres; arrow steps; tap to move. Unchanged here.
- **Fonts for other scripts later (21 Nov 2026):** an item's text takes the text rules already written (Western European characters for the standard fonts, issue #20).

### Owner decisions of 6 Dec 2026 (answered at stage 1)

- **"Publish now, images later":** Edit PDF ships without images; nothing here is needed for pictures.
- **"Add the sentence":** a fixed sentence under each whiteout item whenever it is chosen, read with its box, besides the hint, result note, FAQ and Privacy wording; hence a kind's optional `note`.
- **"No choice for now":** no colours, so no per-item choice beyond kind and text.

### Owner questions still waiting, touched here

1. **Waiting main buttons** (waiting): a placement with kinds also waits while an item's words are missing or refused. Default: keep it so, as for the other waiting buttons.
2. **Shared pieces in tool pull requests** (waiting): this change follows `SPEC.md` and comes first, on its own.

No question blocks the build.

### The agent's own choices, named in the pull request

The checks in `places.ts`; the workspace's own copy of the item-name rule, tested against the placer's; the chosen index reported to the workspace and kept in component state; the add row before the chosen item's group with kinds only; focus to a new item's text field; the short name only when it fits; hold sentences naming the page; a native drop-down for the kind (not one add button per kind, which would stack five 44 px buttons on a phone, and not radios, which would take five lines); numbering items within their kind ("Text 2", "Whiteout 1"), not across kinds; the short name shown inside each box; the item's text field first in its group; contents tied to places by index (as `add-page-placement` decision 10 planned) rather than widening the five-key place; one failure kind, `placement-refused`, for a refused place or content; the test engine reporting text lengths, never texts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`: new requirements "Kinds of item in a placement", "Words an item holds", "The main button waits for an item's words" and "Item contents the engine refuses".
- `tool-registry`: a new requirement, "Kinds of item are declared in the registry".
- `tool-engines`: a new requirement, "Item contents are checked by the engine".
- `privacy`: a new requirement, "Item contents stay in the browser".

## Impact

- **Changed code:** `src/tools/registry.ts` (`PlacementKind` with its optional `note`, `PlacementOption.kinds`, `contentsKey`, `itemWithArticle`; types only), `src/widget/option-values.ts` (`PlacementRule.kinds`, `PlacedContent`; `acceptedPlacements`, `placeLimits`, `layerHundredths` and `PlacementRefused` moved out), `src/engines/places.ts` (the moved checks and `acceptedContents`), `scripts/check-worker.mjs` (no placement check in `option-values-*.js`; no placer sentence in the workspace's chunk), `src/widget/placement.ts` (kind-aware words, `itemNumber`, the short box name), `src/widget/options.ts` (holding and sending contents), `src/widget/state.ts` (`placement-set` carries contents; kept and cleared with places), `src/components/PagePlacer/` (the drop-down, the slot, the short name, contents kept in step with places on add and remove), `src/components/ToolWorkspace/` (fills the slot with a `TextField`), `src/components/TextField/` (Enter takes the value when asked), `src/harness/` (a third harness tool and its engine report), `astro.config.mjs` (its injected route), and the registry, options, state, placement, component, harness engine and harness end-to-end tests.
- **Other tools:** no change in behaviour; the existing harness tools behave as before; every published page's props are byte-identical.
- **Page weight:** before a pick unchanged on every published page; after a pick every tool's workspace chunk grows by an estimated 0.4 to 0.7 KB (state and holding rules, the item-name copy), `option-values-*.js` does not grow, and the placer's chunk, fetched by no published tool yet, by about 0.8 to 1.2 KB (design.md, "Page weight").
- **No new dependency.**
