# Proposal

## Why

Edit PDF's fifth kind, images, is the last of the owner's "All five" (5 Dec 2026). The owner chose on 6 Dec 2026 to publish `/edit-pdf` first and add images "in their own pull requests (a shared per-item picture piece, then `add-edit-pdf-images`)". `add-edit-pdf`'s proposal ("How the work is split", item 3) names the gap: "an image item needs a picture of its own for each item, while the shared picture option holds one picture beside the file (`add-picture-option`). A picture per placed item, held by index beside the files and read in the worker by Image to PDF's reader, is a shared piece". `SPEC.md` "Build phases" rule 3 puts a shared piece in its own pull request first, tested in the harness build (`quality-gates`, "A shared piece with no published page is tested in a harness"). This is that change. No published page changes behaviour.

## What Changes

- **A kind may hold a picture.** A placement kind (`add-placement-contents`) may declare picture words in the registry (`picture`: label, the two button words, hint, what a wrong pick is not, optional large-picture advice); its rule in `src/widget/option-values.ts`, inside the placement's line, gains `picture`, a `PictureRule` (types and notice sizes, as `optionPictures` has). A kind holds words or a picture, never both. A placement with a picture kind declares the key the pictures go under (`picturesKey`), checked as an option key is.
- **Choosing a picture for an item.** When the chosen item's kind holds a picture, its group shows a picture field (label, sentence, line naming the picture, "Choose a picture" button, hint) in the placer's slot, after the legend and before the place fields. The field, its sentences, its notice and the box reshape live in a new lazy component, `ItemPictureSlot`, loaded once at the pick with the placer, so tools without a placement pay almost nothing (design decision 4). Adding an item of such a kind moves focus to its button. The first bytes are sniffed as for a picture option (JPG or PNG, by content); a wrong pick leaves the item with no picture and says so.
- **Held beside the files, never in state.** The picture is held in `useToolRun`'s picture map as a nameless copy of the picked file (`file.slice()`), under a page-local token that names the item's slot. The token sits in the item's content on the page only (a page-side `HeldContent`, never the engine's `PlacedContent`), so it moves with the item when another item is removed; the state holds only the name, size, status, unpacking work and, once read, the picture's shown size, by token. Nothing reads the picture on the page beyond its first 1,024 bytes; no address is made for it; no thumbnail or preview of it is drawn.
- **Read in the worker by Image to PDF's reader, within a work budget.** `inspect-picture` gains the item's kind; the engine's `inspectPicture` reads it under the kind's rule with `pictureOutcome` (`src/engines/picture.ts`, unchanged) and gives its shown size after the camera turn, from a new engine-side file, `src/engines/item-pictures.ts`. Before any data is unpacked, a PNG's unpacking work is counted from its header: over 512 MiB for one picture, or past 2 GiB for all of a job's item pictures, the picture is turned away when first read, with a sentence (owner, 6 Dec 2026, "Work budget, refuse"); a picture refused for the job's budget becomes ready by itself once another item is removed or a smaller picture chosen and the pictures fit. A PNG whose packed data is longer than any encoder would write for its size, or whose header is not one PNG allows, is damaged. Ordinary large photos still get only a notice. Reads cut short are read again, at most twice, and Cancel and "Go back to your file" read again pictures still being read, as for a picture option.
- **The box takes the picture's shape** (owner, 6 Dec 2026, "Take picture's shape"). Once an item's picture is read, its box becomes the largest box of the picture's proportions inside what the visitor drew, about the same centre, and from then on the handle and the typed sizes keep that shape. The page says so: once in the status region and in a sentence beside the width and height fields. Before a picture is read, or when the reshape is skipped (a side would fall below the smallest side), the box resizes freely.
- **The main button waits for each item's picture,** with a sentence naming the item and its page ("Choose a picture for photo 1 on page 2 first.", "The picture for photo 1 on page 2 is still being read.", "Photo 1 on page 2: broken.png is damaged and cannot be read. Choose another picture.").
- **Large pictures get a notice** (owner, 21 Nov 2026): in the item's group when it is chosen, and one notice above the main button, tied to it, naming the largest picture and its item, when any item's picture passes its kind's notice sizes or the item pictures together pass 100 MB (`SPEC.md`'s 100 MB warning). Only the work budget refuses.
- **Sent with the job, one read each.** The run message gains `itemPictures: { key, files }`, the held copies in item order (`null` for an item whose kind holds no picture), passed by reference; the worker reads each distinct copy into bytes once and gives the engine a list under `picturesKey`, item *i*'s picture at *i*. Before reading, the worker adds up the distinct copies' sizes; past 4 GiB it stops with the out-of-memory failure, and an allocation failure while reading gives the same. The tokens are never sent: an item's content goes as `{ kind }`, which `acceptedContents` already takes. A new engine-side check, `acceptedItemPictures`, counts the job's work from the headers, then takes the list only when it is a plain array as long as the contents, with ready picture bytes exactly at the items whose kind holds a picture and `null` elsewhere; else the engine throws `PictureRefused` before it reads the file.
- **Kept and forgotten with the items.** An item's picture is kept and forgotten exactly when its place is: kept through Cancel, a failure, "Go back to your file", the result, and a file read again after the result because its password was asked again; forgotten on removing its item, "Choose another file", replacing or removing the file, any other new reading, "Start again" and leaving the page; a new pick for the item forgets the old one.
- **Requests do not depend on the pictures, with one named exception.** A tool with a picture kind loads `fflate` in its read set and its job set, so every pick fetches the same files whether no picture, a JPG, a PNG, a damaged, a wrong-type or an over-budget picture is chosen, and reading a picture fetches nothing. The exception: replacing a picture, or removing its item, while its read is still running ends the reading worker, and a fresh one fetches the read set again, at a moment that depends on how long the picture takes to read. It is recorded by the uniformity test and named for `add-edit-pdf-images`' Privacy draft.
- **Tested in the harness.** A fourth harness tool, `harness-placement-pictures` (a plain kind and a picture kind), only in the harness build, end to end at 360px and 1280px, with the no-upload test (picture names and a marker in the picture bytes as secrets, no `blob:` address for a picture, run messages checked), a request-uniformity test, a crafted PNG bomb refused fast, and a CPU ×4 timing test. Its test engine reports each item's picture type and shown size, never its name or bytes.

### Scope

- **Shared code only:** the registry type; `src/widget/option-values.ts` (types, and a harness line under the flag); `src/widget/item-limits.ts` (new, no imports: the item cap and the work budget); `src/engines/item-pictures.ts` (new); `src/engines/types.ts`; `src/workers/messages.ts`, `worker-core.ts`, `client.ts`; `src/hooks/useToolRun.ts`, `run-job.ts`; `src/widget/state.ts`, `options.ts`, `thumbnails.ts`, `placement.ts`, a new `src/widget/picture-box.ts`; `src/components/PagePlacer/`; a new lazy `src/components/ItemPictureSlot/`; `ToolWorkspace` (the lazy load, one render call and the big notice); the harness; the picture fixture maker (`narrow.png`); `scripts/check-worker.mjs`, `scripts/check-harness.mjs`, `astro.config.mjs`; a shared e2e helper moved out of `sign-pdf.spec.ts`; and their tests.
- **Out of scope:** Edit PDF's image kind and drawing pictures into a PDF (`add-edit-pdf-images`, paused until after the launch items by the owner's 6 Dec 2026 "Launch items first"); showing a picture inside its box or anywhere on the page; cropping, turning or recolouring a picture; drops and pastes for item pictures (they stay the tool's own files); a way to reuse one picked picture for several items; other picture types (WebP, HEIC); the work budget for Sign PDF's picture option (left for later, design decision 3); Sign PDF moving onto placement.

### `SPEC.md` sections

- "Scope notes for specific tools": Edit PDF ("adds text, images, shapes, highlights and whiteout on top of a page"). Edit PDF is the fifth Phase 2 "Edit and sign" row, after Fill a form; this is the shared piece its images need, before `add-edit-pdf-images`.
- "Build phases", rule 3: a shared component in its own pull request first.
- "Tool page anatomy", parts 4 and 5; "States every tool handles" (engine loading, damaged, too large, failed).
- "Rules for the code", 1 to 4.
- "Privacy, limits and security": browser tools ("No request that leaves the page carries file contents, file names or passwords"; "There is no fixed size limit. Above 100 MB the page warns"). The work budget is a limit on unpacking work against crafted pictures, not on file size, as the owner's 30 Nov 2026 WebP and TIFF limits are.
- "Look and feel" (images: none but page thumbnails of the visitor's file), the 4 Dec 2026 Tool workspace look, "Banned patterns".
- "Definition of done": keyboard alone and screen reader, never blocking the page for more than 100 ms (our own code, owner 30 Nov 2026), the no-upload test.

## Where files are processed, and new requests

Pictures are read only in the tool worker, as Sign PDF's picture is; the page reads only each picture's first 1,024 bytes (to turn away a wrong type), as for every file. No request is added to any published page: no published tool has a picture kind, so every published page's props and built engine files stay as they are (`option-values-*.js`, `edit-pdf-*.js`, `sign-pdf-*.js`, `images-to-pdf-*.js` and `picture-*.js` byte for byte). After a pick, every tool fetches a slightly larger workspace chunk; a placement tool with a picture kind also fetches the slot's chunk and stylesheet at the pick, whatever the file holds (design "Page weight"). In the harness tool, which files are fetched never depends on what pictures are chosen, apart from the named exception above. **As built:** no published page fetches anything new before a pick, and no published tool has a picture kind; after a pick every tool fetches a workspace chunk 2,564 B larger (accepted by the owner as 2.2 KB, then 2.5 KB after the stage 2 fixes, 6 Dec 2026), and because the qpdf wrapper's chunk imports a helper from the worker's, the changed worker renames every shared engine chunk and the engines importing them: `sign-pdf-*.js` and `edit-pdf-*.js` change hash but are byte-identical to `main`'s apart from those imported file names (design.md, departure 9); `option-values-*.js`, `picture-*.js`, `images-to-pdf-*.js` and `FilePicker-*.js` keep theirs.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Edit PDF: drag-and-place first, all five kinds (5 Dec 2026).**
- **Edit PDF: published before images (6 Dec 2026, "Publish now, images later"):** a shared per-item picture piece, then `add-edit-pdf-images`.
- **Item pictures take the picture's shape and have a work budget (6 Dec 2026, "Take picture's shape", "Work budget, refuse").**
- **Page weight (6 Dec 2026, "Accept 2.2 KB", then 2.5 KB):** asked when the built workspace chunk passed the 1.6 KB stop (38,437 B, +2,214 B), the owner accepted every tool fetching about 2.2 KB more after a pick; asked again after the stage 2 fixes (+2,531 B), 2.5 KB.
- **The work budget's numbers (6 Dec 2026, "Keep 512 MB / 2 GB"):** asked at task 2.3 with the measured figures (16-bit 48-megapixel exports at 54.5% and 72.7% of the per-picture budget, still ready), the owner kept 512 MiB of unpacked data for one picture and 2 GiB for a job.
- **Very large signature pictures get a notice, not a refusal (21 Nov 2026):** applied to each item's picture, with the work budget as the one exception for crafted pictures.
- **WebP and TIFF to PDF limits (30 Nov 2026):** the model for counting work before decoding and refusing when first read.
- **Requests must not depend on the file (22 Nov 2026):** applied to the pictures.
- **The 100 ms rule is judged on our own code (30 Nov 2026).**

### Owner questions still waiting, touched here (defaults used)

1. **Waiting main buttons:** a placement with a picture kind also waits for each item's picture. Default: keep it so.
2. **Shared pieces in tool pull requests:** this change follows `SPEC.md` and comes first, on its own.

### New questions for the owner (defaults used; none blocks the build)

4. **No picture shown on the page:** each item's picture is named by its file name and size, never drawn in its box, as Sign PDF's picture is. Default: keep it so.
5. **A notice when item pictures together pass 100 MB,** never a refusal for size. Default yes.
6. **Pictures kept after the result,** so "Go back to your file" keeps each item with its picture, as it keeps the items and their words (entry 56). Default yes.
8. **The one request exception** (a fresh read set fetched when a picture or its item is replaced or removed while the picture is still read). Accept and say so in Edit PDF's Privacy draft? Default yes.
9. **The 4 GiB stop:** item pictures adding up to more than 4 GiB stop the job with the out-of-memory sentence before any is read (a browser cannot hold them). Default yes.

### The agent's own choices, named in the pull request

A page-local token per picked picture in the item's page-side content, never sent; the state keyed by token, pruned whenever contents change; the reshape done in the reducer when a read arrives, so "keeps its shape" is a fact of the state; a lazy `ItemPictureSlot` chunk with its own copy of the picture field's markup and its own `ips-` stylesheet, tested against `PictureField`; one notice above the main button rather than one per item; the reshape inside the drawn box (never larger); the item checks in a new engine file, not `places.ts`, so Edit PDF's engine does not fetch picture code until it draws pictures; `PictureRefused` (`picture-refused`) for a refused item picture; a fourth harness tool rather than a third kind in `harness-placement-kinds` (whose tests would change); the shown size and work added to item reads only, so Sign PDF's and Image to PDF's files and messages stay as they are; the held copy without the file's name.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`: new requirements "A picture for each placed item", "An item's box takes its picture's shape", "The main button waits for each item's picture", "Large item pictures get a notice", "Item pictures have a work budget" and "An item's picture the engine refuses".
- `tool-registry`: a new requirement, "Pictures for placed items are declared in the registry".
- `tool-engines`: new requirements "Placed items' pictures are read and checked in the worker" and "Placed items' pictures are counted before they are unpacked".
- `privacy`: new requirements "Placed items' pictures stay in the browser" and "A placement tool's requests do not depend on its pictures".

## Impact

- **Changed code:** listed under Scope; `src/engines/item-pictures.ts` is imported by the harness engine only.
- **Other tools:** no change in behaviour; Sign PDF's picture field, messages and outputs unchanged; every published page's props byte-identical; the existing harness tools behave as before.
- **Page weight (as built):** before a pick unchanged on every published page; after a pick every tool's workspace chunk grows 2,214 B gzip at task 6.3 (the plan's estimate was +0.9 to +1.4 KB with a stop at 1.6 KB, and the owner accepted 2.2 KB on 6 Dec 2026), then 2,564 B (38,787 B) after the stage 2 fixes, which the owner also accepted ("2.5 KB", 6 Dec 2026); the placer's chunk (fetched after a pick by Edit PDF only) by 255 B, the tool worker by 259 B; the slot's chunk (1,842 B, and 281 B of styles) is fetched only by placements with a picture kind (none published); `option-values-*.js`, `picture-*.js`, `images-to-pdf-*.js` and `FilePicker-*.js` byte-identical, `sign-pdf-*.js` and `edit-pdf-*.js` renamed only (departure 9). Most fetched after a pick 2,124.7 KB (56 files).
- **No new dependency.**
