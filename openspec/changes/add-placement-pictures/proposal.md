# Proposal

## Why

Edit PDF's fifth kind, images, is the last of the owner's "All five" (5 Dec 2026). The owner chose on 6 Dec 2026 to publish `/edit-pdf` first and add images "in their own pull requests (a shared per-item picture piece, then `add-edit-pdf-images`)". `add-edit-pdf`'s proposal ("How the work is split", item 3) names the gap: "an image item needs a picture of its own for each item, while the shared picture option holds one picture beside the file (`add-picture-option`). A picture per placed item, held by index beside the files and read in the worker by Image to PDF's reader, is a shared piece". `SPEC.md` "Build phases" rule 3 puts a shared piece in its own pull request first, tested in the harness build (`quality-gates`, "A shared piece with no published page is tested in a harness"). This is that change. No published page changes behaviour.

## What Changes

- **A kind may hold a picture.** A placement kind (`add-placement-contents`) may declare picture words in the registry (`picture`: label, the two button words, hint, what a wrong pick is not, optional large-picture advice); its rule in `src/widget/option-values.ts`, inside the placement's line, gains `picture`, a `PictureRule` (types and notice sizes, as `optionPictures` has). A kind holds words or a picture, never both. A placement with a picture kind declares the key the pictures go under (`picturesKey`), checked as an option key is.
- **Choosing a picture for an item.** When the chosen item's kind holds a picture, its group shows the existing `PictureField` (label, sentence, line naming the picture, "Choose a picture" button, hint) in the placer's slot, drawn by the workspace, after the legend and before the place fields. Adding an item of such a kind moves focus to its button. The first bytes are sniffed as for a picture option (JPG or PNG, by content); a wrong pick leaves the item with no picture and says so.
- **Held beside the files, never in state.** The picture's `File` is held in `useToolRun`'s picture map under a page-local token that names the item's slot (never the file name). The token is written into the item's content on the page only (`{ kind, picture }`), so it moves with the item when another item is removed; the state holds only the name, size, status and, once read, the picture's shown size, by token. Nothing reads the picture on the page beyond its first bytes; no address is made for it; no thumbnail or preview of it is drawn.
- **Read in the worker by Image to PDF's reader.** The existing `inspect-picture` message gains the item's kind; the engine's `inspectPicture` reads it under the kind's rule with `pictureOutcome` (`src/engines/picture.ts`, unchanged) and gives its shown size after the camera turn, from a new engine-side file, `src/engines/item-pictures.ts`. Reads cut short are read again, at most twice, and Cancel and "Go back to your file" read again pictures still being read, as for a picture option.
- **The box takes the picture's shape.** Once an item's picture is read, its box becomes the largest box of the picture's proportions inside the box as it was, about the same centre (unchanged when a side would fall below the smallest side), and the handle and the typed sizes keep that shape from then on (a kind holding a picture keeps its box's shape). The status region says so once.
- **The main button waits for each item's picture,** with a sentence naming the item and its page ("Choose a picture for photo 1 on page 2 first.", "The picture for photo 1 on page 2 is still being read.", "Photo 1 on page 2: broken.png is damaged and cannot be read. Choose another picture.").
- **Large pictures get a notice, never a refusal** (owner, 21 Nov 2026): in the item's group when it is chosen, and one notice above the main button, tied to it, when any item's picture passes its kind's notice sizes or the pictures together pass 100 MB (`SPEC.md`'s 100 MB warning).
- **Sent with the job, one copy.** The run message gains `itemPictures: { key, files }`, the held `File`s in item order (`null` for an item whose kind holds no picture), passed by reference; the worker reads each into bytes once and gives the engine a list under `picturesKey`, item *i*'s picture at *i*. The tokens are never sent: an item's content goes as `{ kind }`, which `acceptedContents` already takes. A new engine-side check, `acceptedItemPictures`, takes the list only when it is a plain array as long as the contents, with ready picture bytes exactly at the items whose kind holds a picture and `null` elsewhere; else the engine throws `PictureRefused` before it reads the file.
- **Kept and forgotten with the items.** An item's picture is kept and forgotten exactly when its place is: kept through Cancel, a failure, "Go back to your file" and the result; forgotten on removing its item, "Choose another file", replacing or removing the file, a new reading, "Start again" and leaving the page; a new pick for the item forgets the old one.
- **Requests do not depend on the pictures.** A tool with a picture kind loads `fflate` in its read set, so every pick fetches the same files whether no picture, a JPG, a PNG, a damaged or a wrong-type picture is chosen, and reading pictures fetches nothing.
- **Tested in the harness.** A fourth harness tool, `harness-placement-pictures` (a plain kind and a picture kind), only in the harness build, end to end at 360px and 1280px, with the no-upload test (picture names and a marker in the picture bytes as secrets), a request-uniformity test, and a CPU ×4 timing test. Its test engine reports each item's picture type and shown size, never its name or bytes.

### Scope

- **Shared code only:** the registry type, `src/widget/option-values.ts` (types only), `src/engines/item-pictures.ts` (new), `src/engines/types.ts`, `src/workers/messages.ts`, `src/workers/worker-core.ts`, `src/workers/client.ts`, `src/hooks/useToolRun.ts`, `src/hooks/run-job.ts`, `src/widget/state.ts`, `src/widget/options.ts`, `src/widget/thumbnails.ts`, `src/widget/placement.ts`, `src/components/PagePlacer/`, `src/components/PictureField/` (words as a prop), `ToolWorkspace`, the harness, `scripts/check-worker.mjs`, `scripts/check-harness.mjs`, `astro.config.mjs` and their tests.
- **Out of scope:** Edit PDF's image kind and drawing pictures into a PDF (`add-edit-pdf-images`, next); showing a picture inside its box or anywhere on the page; cropping, turning or recolouring a picture; drops and pastes for item pictures (they stay the tool's own files); reusing one picked picture for several items; other picture types (WebP, HEIC); Sign PDF moving onto placement.

### `SPEC.md` sections

- "Scope notes for specific tools": Edit PDF ("adds text, images, shapes, highlights and whiteout on top of a page"). Edit PDF is the fifth Phase 2 "Edit and sign" row, after Fill a form; this is the shared piece its images need, before `add-edit-pdf-images`.
- "Build phases", rule 3: a shared component in its own pull request first.
- "Tool page anatomy", parts 4 and 5; "States every tool handles" (engine loading, damaged, too large as a notice, failed).
- "Rules for the code", 1 to 4.
- "Privacy, limits and security": browser tools ("No request that leaves the page carries file contents, file names or passwords"; "There is no fixed size limit. Above 100 MB the page warns").
- "Look and feel" (images: none but page thumbnails of the visitor's file), the 4 Dec 2026 Tool workspace look, "Banned patterns".
- "Definition of done": keyboard alone and screen reader, never blocking the page for more than 100 ms (our own code, owner 30 Nov 2026), the no-upload test.

## Where files are processed, and new requests

Pictures are read only in the tool worker, as Sign PDF's picture is; the page reads only each picture's first bytes (to turn away a wrong type), as for every file. No request is added to any published page: no published tool has a picture kind, so every published page's props and built files stay as they are (`option-values-*.js`, `edit-pdf-*.js` and `picture-*.js` byte for byte). After a pick, every tool fetches a slightly larger workspace chunk (the state, holds, sending and slot wiring; design "Page weight"). In the harness tool, which files are fetched after a pick never depends on what pictures are chosen.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026).**
- **Edit PDF: published before images (6 Dec 2026, "Publish now, images later"):** a shared per-item picture piece, then `add-edit-pdf-images`.
- **Very large signature pictures get a notice, not a refusal (21 Nov 2026):** applied to each item's picture.
- **Requests must not depend on the file (22 Nov 2026):** applied to the pictures.
- **The 100 ms rule is judged on our own code (30 Nov 2026).**

### Owner questions still waiting, touched here (defaults used)

1. **Waiting main buttons:** a placement with a picture kind also waits for each item's picture. Default: keep it so.
2. **Shared pieces in tool pull requests:** this change follows `SPEC.md` and comes first, on its own.
3. **Very large PNGs / large signature pictures at job time:** item pictures get notices, never a refusal. Default: as for the picture option.

### New questions for the owner (defaults used; none blocks the build)

4. **Page weight:** every tool fetches an estimated 1.0 to 1.6 KB more after a pick (the workspace chunk), on top of drag-and-place's 3.0 KB and item kinds' 981 B. Accept? Default yes.
5. **The box takes the picture's shape** once the picture is read, and keeps it on resize. The other way: a free box with the picture fitted inside it, centred, keeping its proportions (it could then not fill the box the visitor drew). Default: take the picture's shape.
6. **No picture shown on the page:** each item's picture is named by its file name and size, never drawn in its box, as Sign PDF's picture is. Default: keep it so.
7. **A notice when the pictures together pass 100 MB,** never a refusal. Default yes.
8. **Pictures kept after the result,** so "Go back to your file" keeps each item with its picture, as it keeps the items and their words (entry 56). Default yes.

The agent's view: none of these needs an answer before the build; question 5 is the one worth asking first, since `add-edit-pdf-images` publishes whichever behaviour is chosen.

### The agent's own choices, named in the pull request

A page-local token per picked picture in the item's content, never sent; the state keyed by token, pruned whenever contents change; reusing `PictureField` with its words passed in (Sign PDF's markup unchanged); one notice above the main button rather than one per item; the reshape inside the old box (never larger); a kind holding a picture always keeping its shape (no new setting); the item checks in a new engine file, not `places.ts`, so Edit PDF's engine does not fetch picture code until it draws pictures; `PictureRefused` (`picture-refused`) for a refused item picture; a fourth harness tool rather than a third kind in `harness-placement-kinds` (whose tests would change); the shown size added to item reads only, so Sign PDF's and Image to PDF's files and messages stay as they are.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`: new requirements "A picture for each placed item", "The main button waits for each item's picture", "Large item pictures get a notice" and "An item's picture the engine refuses".
- `tool-registry`: a new requirement, "Pictures for placed items are declared in the registry".
- `tool-engines`: a new requirement, "Placed items' pictures are read and checked in the worker".
- `privacy`: new requirements "Placed items' pictures stay in the browser" and "A placement tool's requests do not depend on its pictures".

## Impact

- **Changed code:** listed under Scope; `src/engines/item-pictures.ts` is new and imported by the harness engine only.
- **Other tools:** no change in behaviour; Sign PDF's picture field markup, messages and outputs unchanged; every published page's props byte-identical; the existing harness tools behave as before.
- **Page weight:** before a pick unchanged on every published page; after a pick every tool's workspace chunk grows (estimate +1.0 to +1.6 KB gzip), the placer's chunk (fetched by no published tool but Edit PDF) by about +0.2 to +0.4 KB, the tool worker by about +0.1 KB; `option-values-*.js`, `picture-*.js` and every engine file unchanged.
- **No new dependency.**
