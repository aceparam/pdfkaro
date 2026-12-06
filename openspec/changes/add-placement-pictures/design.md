# Design

## Context

- **The picture option** (`add-picture-option`, `CLAUDE.md` entry 16): one picture per option key, chosen with `PictureField`, sniffed on the page (`looksAccepted` on `sniffLength` bytes), held as a `File` in `useToolRun`'s `pictures` ref (never in state), read in the worker with `inspect-picture` → the engine's `inspectPicture(key, bytes, tools)` → `pictureOutcome(bytes, rule, fflate)` in `src/engines/picture.ts` (no pixel decoded; `pngDataFits` inflates under the header's size). State keeps `pictures[key] = { name, size, pixels?, status }`. Reads cut short are read again at most twice (`rereadPicture`), Cancel and "Go back to your file" read again what is still reading (`picturesToReread`), a read replaced by a new pick ends its worker once settled (`endReplacedRead`), each pick has a ticket, and the thumbnail pump starts nothing while a picture reads (`free` in `src/widget/thumbnails.ts`). The run message carries `pictures?: Record<string, Blob>` (at most 4, `maxPictures`), and the worker spreads their bytes into the options before `passwords`. The engine checks again with `acceptedPicture` and throws `PictureRefused` (`picture-refused`). Over the rule's notice sizes the page shows a notice, never a refusal (owner, 21 Nov 2026).
- **The placement** (`add-page-placement`, entry 52; `add-placement-contents`, entry 55): places in `State.choices[key]`, each item's content (`{ kind, text? }`) in `State.choices[contentsKey]`, set together by `placement-set`; `withoutPlaces` clears both (by shape) on "Choose another file", a new reading and removing the file; `reset` on "Start again" and `pagehide`; kept through Cancel, a failure, "Go back to your file" and the result (entry 56). The lazy `PagePlacer` keeps contents in step on add and remove and calls the workspace's `itemFields(index, focus)` slot for a kind with words. `heldItemName` in `options.ts` names "Label 2 on page 3" for holds. The engine checks with `acceptedPlacements` and `acceptedContents` in `src/engines/places.ts`; places.ts is inlined in Edit PDF's engine file.
- **Edit PDF** (entry 56) is published with five kinds and none holds a picture. Its engine's read set is `['qpdf']`.
- **Uniform requests** (entry 24): every pick loads the engine and its `loads.read` set before any file is read; a library a picture read needs must be in the read set, so the request list never depends on the pictures.

## Goals / Non-Goals

**Goals:**
- One picture per placed item, picked, checked, held and read through the picture option's paths, kept and forgotten exactly with its item.
- The engine receives each item's picture matched to its content by index, checked again before the file is read.
- No change to any published page's behaviour, props or built engine files.

**Non-Goals:**
- Drawing pictures into a PDF (Edit PDF's images change); a preview of a picture; drops or pastes for item pictures; one picture shared by several items; WebP, HEIC or TIFF item pictures; cropping or turning a picture.

## Decisions

### 1. A kind holds words or a picture: words in the registry, rules in `option-values.ts`

```ts
// src/tools/registry.ts (types only)
export type PlacementKind = {
  // … value, name, names, withArticle, option, text?, note? unchanged …
  /**
   * Present exactly when the kind's rule holds a picture rule: the words of the item's picture field, as a picture
   * option's (add-picture-option). Never beside `text`.
   */
  picture?: {
    label: string;          // "Picture"
    pickLabel: string;      // "Choose a picture"
    againLabel: string;     // "Choose another picture"
    hint: string;           // "A JPG or PNG picture. One over 8 MB or 16 million pixels still works but makes the file large."
    acceptsName: string;    // "a JPG or PNG picture"
    largeAdvice?: string;   // the notice's advice; left out, the shared words
  };
};
export type PlacementOption = {
  // … unchanged …
  /** With a kind that holds a picture, and only then: the key the items' pictures are sent under ("pictures"). */
  picturesKey?: string;
};

// src/widget/option-values.ts (types only; no published line uses them, so the built file is unchanged)
export type PlacementKindRule = { text?: TextRule; picture?: PictureRule; initial?: { width: number; height: number } };
export type PlacedContent = { kind: string; text?: string; picture?: string };   // `picture`: the page's token, never sent
```

- The same split as every option kind, so the engine reads rules without the registry and the registry test checks the two sets match (tool-registry delta).
- **A kind holding a picture always keeps its box's shape** (decision 5). No new setting: `itemRule(rule, kind)` in `placement.ts` gives the placement's rule with `keepShape: true` for such a kind, used by `resized`, `fieldRange` and `typedValue` for the chosen item only. Alternative: a `keepShape` per kind (rejected: no kind but a picture kind needs it; one fewer knob to check).
- `picturesKey` rather than putting bytes in the contents: the contents stay words and kinds, checked by `acceptedContents` unchanged (a picture kind's content is sent as `{ kind }`, which it already takes), and the bytes travel as `Blob`s beside the files, as option pictures do.

### 2. A token per picked picture, in the item's content on the page only

- At the moment of a pick (synchronously in `onPick`, before the first bytes are read), `useToolRun.pickItemPicture(key, index, file)` makes a fresh token `item-<n>` from a counter that only grows for the page's life (the hyphen means it can never equal an option key, which is a plain word), and dispatches `item-picture-chosen { key, contentsKey, index, token, name, size, status: 'reading' }`: the reducer writes `picture: token` into contents[index] (only when that entry exists and has no `text`) and `itemPictures[token] = { name, size, status }` in one action, so the two can never be seen apart. Everything after is by token: the first-bytes check, the read, the answer.
- **Why a token, not the index:** an item's index changes when an earlier item is removed, and a pick or a read can take a moment; the token goes with the content, which the placer already keeps in step on add and remove, so a late answer lands on the right item or on none. The token is never sent (decision 7), never shown and never a file name.
- **State:** `State.itemPictures: Readonly<Record<string, ItemPictureEntry>>` by token, `ItemPictureEntry = PictureEntry & { shown?: { width: number; height: number } }`. After every action that changes the contents (`placement-set`, `added`, `inspected`, `removed`, `item-picture-chosen`) the reducer keeps only entries whose token is still named by some placement's contents (`prunedItemPictures`), and `reset` empties it; so item pictures are kept and cleared at exactly the moments the items are (tool-page delta), with no moment of their own to forget. `item-picture-read { token, outcome }` changes only an entry still `reading`, as `picture-read` does. `State.pictures` (option pictures) is unchanged.
- **The `File`s** are held in `useToolRun`'s existing `pictures` map, keyed by token beside option keys, with the existing in-flight and ticket maps keyed the same way; a side map `itemSlots: Map<token, { key, kind }>` says which placement and kind a token reads under. An effect on `state.itemPictures` forgets every held item `File` whose token is no longer in it (and `endReplacedRead` ends a read still in flight for one), and `clear()` already empties the maps on "Start again" and `pagehide`. A wrong-type pick keeps the token with status `refused` and holds no `File`, so its sentence names the file and the item has no picture, as for an option.
- Alternatives: an array of pictures by index beside the contents (rejected: every add and remove in the placer would have to splice a third list it does not own, and a late read answer would land on the wrong item); a picture field per item always shown (rejected: 100 buttons).

### 3. Reading in the worker

- `inspect-picture` gains an optional `kind` (a plain lower-case word, checked by `isToWorker` with the key pattern). `EngineModule.inspectPicture` gains an optional fourth argument `kind`. `worker-core` passes it through; an engine without `inspectPicture` still answers damaged.
- **`src/engines/item-pictures.ts`** (new, engines only): `kindPictureRule(tool, key, kind, table)` (own keys only, as `placementRule`), `itemPictureOutcome(bytes, rule, fflate)` = `pictureOutcome` and, when ready, the shown size from `readPicture` and `shownSize` (the camera turn applied: `turn-6.jpg` 104 by 65), and `acceptedItemPictures` (decision 7). It imports `picture.ts` and `option-values.ts` types; `picture.ts` is unchanged, so `picture-*.js`, which Sign PDF and Image to PDF fetch, stays byte for byte and their answers carry no new field.
- **Not in `places.ts`:** `places.ts` is inlined in Edit PDF's engine, and an import of `picture.ts` from it would make `/edit-pdf` fetch `picture-*.js` after every pick before it draws any picture. A `check:worker` rule holds that `places.ts` imports neither `picture.ts` nor `item-pictures.ts`, and that `edit-pdf-*.js` imports no `picture-*.js` (until `add-edit-pdf-images` changes it on purpose and says so).
- `PictureOutcome`'s ready kind gains optional `width` and `height` (types only). `isFromWorker` accepts them when both are whole numbers from 1 and `width × height === pixels` (the turn swaps the sides, never the count), and refuses one without the other.
- **Uniform requests:** `fflate` (needed by `pngDataFits`) must be in the tool's read set; the registry test requires it of any engine whose placement has a picture kind, as it requires `inspectPicture`. So every pick fetches qpdf, fflate, the engine (with `picture.ts` and `item-pictures.ts` inside or beside it), PDF.js's set and the placer, whatever pictures follow; reading a picture fetches nothing more (privacy delta).
- **Re-reads** reuse the option paths, generalised to a slot (an option key or a token): `readChosenPicture(slot, file)` asks with `{ key, kind }` from `itemSlots` for a token; `rereadPicture` and `picturesToReread` also cover `itemPictures` still reading; the thumbnail pump's `free` also waits while any item picture reads, so a preview asked meanwhile waits for it (a read is well under a second for ordinary pictures; a hostile PNG is bounded by `pngDataFits`).
- Reads are one at a time in the one reading worker, in the order picked. A new pick for an item whose earlier read is still running ends that worker once settled, as `endReplacedRead` does; a pick for another item waits behind it.

### 4. The slot: `PictureField` with its words passed in

- `PictureField`'s `option: PictureOption` prop becomes `words: Pick<PictureOption, 'label' | 'pickLabel' | 'againLabel' | 'hint'>` (a rename; Sign PDF passes its option, so its markup is byte for byte the same, checked by the component test against a saved copy). It gains an optional `focus` flag (focus its input once, in an effect, as `ItemWordsField` does), so it can take focus after an add.
- The placer calls `itemFields(index, focus)` when the chosen item's kind has `text` **or `picture`** (registry words, so the placer reads no rule), and sets the add-focus flag for both. The workspace's slot draws `PictureField` with the kind's words, id `${placementId}-picture-${index}`, React key the token (so a removal never moves one item's field state to another), `picked`, `chosen` (`pictureLine`) and `error` (`pictureSentence` with the kind's `acceptsName`), and `onPick → run.pickItemPicture(key, index, file)`. Under the hint, a ready picture over its kind's notice sizes shows the existing `pictureNotice` heading and advice as two plain paragraphs.
- **Status sentences,** said once per entry (a `Record<token, entry>` ref, as `pictureSaid`): the line or the problem sentence, prefixed by the item's name, "Photo 1 on page 1: wide.jpg, 49.9 KB." (with " Its box now has the picture's shape." when decision 5 changed the box). Focus never moves for a read.
- Drops and pastes stay the tool's own files, as for the picture option.

### 5. The box takes the picture's shape

- When an item's entry becomes ready with `shown`, and its token has not been shaped yet (a `Set<token>` ref; a new pick is a new token), the workspace sets the item's place to `pictureBox(place, shown, minSide)` (`options.ts`, pure, no sentence, so `placement.ts` stays out of the workspace chunk): the largest box of the picture's proportions inside the current box, about the same centre, in whole hundredths; when a side would fall below the smallest side, or nothing changes, the place is left as it is. Inside the old box means inside the page, so no page size is needed on the workspace side.
- From then on the handle and typed sizes keep the shape (decision 1, `itemRule`); the kind's starting size is square in the harness so either way round fits.
- Why: the page never shows the picture (decision 6), so the box's outline is the only way to see where the picture will sit; a box of the picture's shape means the outline is the picture. Alternatives: leave the box as drawn and let the engine fit the picture inside it, centred (owner question 5; simpler, but the outline then over-states the picture by up to half); grow the box to the picture's shape (rejected: needs the page size on the workspace side and can push past the page). Trade-off: picking pictures of different shapes again and again only shrinks the box (Risks).

### 6. No picture on the page

The picture is named by its file name and size, never drawn: "Look and feel" allows no image but page thumbnails of the visitor's own file; drawing it would need either a `blob:` address of the raw file (the browser decoding a hostile file on the page, and new revocation moments for the Privacy page) or a worker-drawn thumbnail (a library in the read set for every pick, `pictureThumbnail`, and a new drawing path). Sign PDF made the same choice. Owner question 6.

### 7. Sending the job, and the engine's check

- `optionsToSend` sends a picture kind's content as `{ kind }` (the token is dropped), so `acceptedContents` is unchanged and a page bug sending `picture` is refused by it.
- `itemPicturesToSend(options, choices, itemPictures, held)` (in `options.ts`): for the shown placement with `picturesKey`, an array as long as its contents, the held `File` at each picture-kind item whose entry is ready, `null` elsewhere; `undefined` when the placement is hidden or has no picture kind. The hold (decision 8) means every picture item is ready when the job starts; if one is not, `start` sends nothing and the job does not begin.
- The run message gains `itemPictures?: { key: string; files: (Blob | null)[] }`; `isToWorker` checks the key against the key pattern, the list as a plain array of 1 to 1,000 entries (the most items any placement may hold) each a `Blob` or `null`, and nothing else. `runJob` and `ToolClient.run` pass it through. **One copy:** a `Blob` crosses `postMessage` by reference; the page never reads it. `worker-core` reads each into a `Uint8Array` once and calls the engine with `{ ...options, ...pictureBytes, [key]: list, passwords }` (passwords last; the registry test keeps the key apart from every other).
- `acceptedItemPictures(tool, key, contents, value, fflate, table)`, after `acceptedContents`: a plain array (prototype `Array.prototype`) with `length === contents.length` read before any entry; each entry by index (a hole refused); at an item whose kind's rule has a picture, a `Uint8Array` whose `itemPictureOutcome` under that rule is ready; elsewhere exactly `null`. Anything else is `undefined`, and the engine throws `PictureRefused` (fixed message) before it reads the file; the page says the shared "The picture could not be used. Choose another picture.", and "Go back to your file" keeps everything (tool-page delta). Large pictures are taken.

### 8. Holding the main button

`itemWordsHold` becomes `itemHold`, walking items in the order added: after a word problem (unchanged), an item whose kind has a picture holds when its content names no token or its entry is missing (`{ kind: 'empty', sentence: "Choose a picture for photo 1 on page 2 first." }`), reading (`"The picture for photo 1 on page 2 is still being read."`), or refused, damaged or unsupported (`"Photo 1 on page 2: " + pictureSentence`). Missing and reading are said under the main button; a problem is shown by the item's picture field when it is chosen and under the button too, as item words' problems are. Names come from `heldItemName` (unchanged). An entry naming a kind with no picture rule holds with the placement's empty sentence, so nothing unchecked is sent.

### 9. Notices for large pictures

- In the item's group (decision 4), when its picture passes its kind's `noticeBytes` or `noticePixels`.
- One notice above the main button, tied to it by `aria-describedby` like the picture option's (`itemPicturesNotice(options, choices, itemPictures, table)` in `options.ts`), while any ready item picture is over its sizes ("3 pictures are very large. The largest, photo.jpg, is 24.6 MB, with 48 million pixels.") or the ready item pictures together pass 100 MB, `SPEC.md`'s warning size ("The pictures add up to 412 MB."), followed by the kind's `largeAdvice` or the shared "A picture this large makes the new file larger, and a phone may run out of memory. Save smaller copies. You can still go ahead." Never a refusal (owner, 21 Nov 2026; owner question 7). One notice, not one per item: with 100 items, 100 notices tied to the button would be read on every visit to it.

### 10. The harness

A fourth harness tool, `harness-placement-pictures`, on its own injected route (as the other three), with kinds `box` (no text or picture) and `photo` (a picture: JPG and PNG, notice at 8 MB or 16 million pixels, starting size 144 × 144), `contentsKey: 'items'`, `picturesKey: 'pictures'`, `maxItems: 100`, `loads.read: ['qpdf', 'fflate']`. The task named it the third; three already exist, and adding a third kind to `harness-placement-kinds` would change that tool's drop-down and its tests. Its engine (`src/harness/engine.ts`) calls `acceptedContents` and `acceptedItemPictures` and reports, for each photo item, `picture jpeg 2000 1500` (type and shown size), never a name or a byte; its `inspectPicture` uses `kindPictureRule` and `itemPictureOutcome`. `check-harness.mjs`'s slugs and words gain the new tool; the bundle guard's positive control lists it.

### Draft words (for the owner's text review)

Shared, in `options.ts`: "Choose a picture for <kind> <n> on page <p> first."; "The picture for <kind> <n> on page <p> is still being read."; "<Kind> <n> on page <p>: " before the existing picture sentences; " Its box now has the picture's shape."; "<n> pictures are very large. The largest, <name>, is <size>, with <pixels> pixels." (one picture: "<name> is <size>, with <pixels> pixels."); "The pictures add up to <size>."; "A picture this large makes the new file larger, and a phone may run out of memory. Save smaller copies. You can still go ahead." The picture field's own words are each tool's (the harness's are test words).

## Page weight and late loading

- **Measured before the plan (this branch at fa1041b, `npm run build`, gzip -9):** `ToolWorkspace-*.js` 36,223 B, `ToolWorkspace-*.css` 2,058 B, `PagePlacer-*.js` 7,112 B, `PagePlacer-*.css` 962 B, `option-values-*.js` 1,728 B, `tool.worker-*.js` 7,957 B, `picture-*.js` 4,102 B, `edit-pdf-*.js` 2,162 B, `sign-pdf-*.js` 2,986 B, `FilePicker-*.js` 2,223 B, `rolldown-runtime-*.js` 117 B; 68 files in `dist/_astro`; `npm run weigh`: `/merge-pdf` 79.7 KB, `/sign-pdf` 81.0 KB, `/edit-pdf` 80.9 KB, `/` 75.5 KB; most fetched after a pick 2,119.8 KB (54 files); `check:worker` and `build:harness` pass. Task 0.1 measures again on the build branch and saves every published island's props.
- **Before a pick:** unchanged on every published page (types are types; `PictureField`'s styles are already in the workspace stylesheet; no published island's props change). `npm run weigh` within 0.05 KB.
- **After a pick, every tool:** `ToolWorkspace-*.js` gains the state actions and pruning, the holds, the sending, the slot, the status and reshape effects and the generalised re-reads (estimate +1.0 to +1.6 KB gzip; owner question 4); `tool.worker-*.js` the message guard and the bytes list (about +0.1 KB); `option-values-*.js`, `picture-*.js`, `FilePicker-*.js` and every engine file unchanged (checked by hash).
- **The placer** (fetched after a pick by Edit PDF only): the slot condition, the add focus for picture kinds and `itemRule` (about +0.2 to +0.4 KB).
- **WebAssembly:** unchanged; fetched at the pick as before.

## Threats

- **A hostile picture** (crafted header, data bomb, endless segments): never decoded on the page; the page reads `sniffLength` bytes only; the worker reads it with `readPicture` and `pngDataFits` (bounded, capped), as for the picture option, and again in the job before the file is read. A slow read for one item is ended when its item or picture is forgotten (`endReplacedRead`).
- **Many pictures:** at most `maxItems` (1,000 at the most by the rule; 100 in the harness and in Edit PDF), each read once at pick and once in the job; the job worker holds their bytes once (no copy on the page, `Blob`s by reference). Not refused for size (owner, 21 Nov 2026); the notice says so above 100 MB together. What drawing them costs is `add-edit-pdf-images`' to bound (its size budget's `sharedBytes`).
- **A hostile file name:** shown as React text only; never sent, stored, logged or put in an address, a title or an error; the test engine's report holds no name.
- **A crafted message:** `isToWorker` checks the kind word, the key, the list's shape and length and each entry; the engine re-checks every picture and the list's alignment with `acceptedItemPictures` and throws `PictureRefused`, whose message holds nothing of a picture.
- **A malicious PDF:** unchanged; the pictures change nothing in how the PDF is read.
- **Leaks:** no `blob:` address for a picture; the `File`s live in a ref and the worker only, forgotten with their item, on "Start again" and on `pagehide` (privacy delta, source test).

## Tests

- **Unit, `tests/unit/item-pictures.test.ts`:** `itemPictureOutcome` for every picture in `tests/fixtures/pictures/` (outcomes as the README's picture-option table; shown sizes, `turn-5.jpg` to `turn-8.jpg` swapped); `kindPictureRule` (own keys only: `__proto__`, `toString`, a text kind, an unknown kind); `acceptedItemPictures` for every case of the tool-engines delta, read order pinned with throwing getters, the length read before any entry.
- **Unit, `options.test.ts`:** `itemHold` order (words, then pictures; first in order added; the page named), `itemPicturesToSend` (aligned, `null` for boxes, hidden placement), `optionsToSend` dropping the token, `pictureBox` (both turns, centred, inside the old box, a side under the smallest left as it was, rounding), `itemPicturesNotice` (none, one over, several, total over 100 MB), sentences.
- **Unit, `state.test.ts`:** both actions only while listing; `item-picture-read` only on `reading`; pruning after every contents change; every keep and clear moment of the tool-page delta, `pagehide` included; a refused pick keeps the token with no `File`.
- **Unit, `placement.test.ts`:** `itemRule` keeps shape for a picture kind only; `resized` and `typedValue` with it.
- **Unit, `messages.test.ts`, `client.test.ts`, `worker-core.test.ts`:** the guard's new fields (a bad kind, a list over 1,000, a hole, a non-Blob, an extra key; outcome `width`/`height` alone or not matching `pixels`); `kind` passed to `inspectPicture`; the bytes list under its key before `passwords`; `PictureRefused` from the list check.
- **Unit, `registry.test.ts`, `engines-match-registry.test.ts`:** every check of the tool-registry delta, each with a failing case; the four harness entries run through them.
- **Unit, `components.test.tsx`:** Sign PDF's `PictureField` markup byte for byte against a saved copy; the slot's field with focus; the placer's slot drawn for a picture kind.
- **Unit, privacy source test:** the slot and `pickItemPicture`'s code never call `URL.createObjectURL`, read past `sniffLength`, or touch storage.
- **End to end, `tests/e2e/harness/placement-pictures.spec.ts`** (360px and 1280px; pointer and keyboard cases also in Firefox): every tool-page scenario; the no-upload case (marked names, a marker in a JPG comment segment and a PNG text chunk, the report checked); the request-uniformity case; `pagehide`.
- **End to end, `tests/e2e/harness/performance.spec.ts`:** 100 photo items, a picture chosen for each, CPU ×4, no own task over 100 ms.
- **Fixtures:** the harness engine on every PDF in `tests/fixtures/` with a box and a photo, and on `mixed.pdf` with each fixture picture; outcomes in the fixtures README.
- **Other tools:** every existing unit and end-to-end test passes unchanged; every published island's props byte for byte; Edit PDF's, Sign PDF's and Image to PDF's built engine files and `picture-*.js` by hash.

## Risks / Trade-offs

- **[The box shrinks on repeated picks]** Each new picture's box fits inside the last. → The handle and typed sizes make it larger again, keeping the shape; owner question 5 offers the free box instead.
- **[A box changes without the visitor moving it]** → Said once in the status region with the picture's line; the box's name gives its new size.
- **[Every tool pays for item pictures]** About 1.0 to 1.6 KB more after a pick on every tool. → Owner question 4; the alternative (the slot's wiring in the placer's lazy chunk) would split the picture holder across two chunks and move `useToolRun` code, a larger change for about 1 KB.
- **[Reads wait behind one another]** A slow picture read for one item delays the next. → Reads are bounded; a forgotten item's read is ended.
- **[Two reads of each picture]** At pick and in the job, as for Sign PDF; with 100 large PNGs the job's checks take a few seconds. → Recorded in the timing test; bounded by `pngDataFits`.
- **[The token is in the contents on the page]** A page bug could send it. → `optionsToSend` drops it, `acceptedContents` refuses it, and a unit test pins both.
- **[Clearing by shape]** Contents are still cleared by their shape (`add-placement-contents` Risks); item pictures follow the contents, so they inherit the same rule.

## Owner decisions

- 21 Nov 2026: very large pictures get a notice, not a refusal.
- 22 Nov 2026: requests must not depend on the file.
- 5 and 6 Dec 2026: Edit PDF with all five kinds, published before images, images after a shared per-item picture piece.

## What `add-edit-pdf-images` will then do

Add an "Image" kind to Edit PDF's placement with picture words (draft, for the owner's text review) and a rule (JPG and PNG, notice sizes), `picturesKey`, `inspectPicture` built on `item-pictures.ts`, and `fflate` in its read set; that makes `/edit-pdf` fetch fflate and the picture code after every pick, which it must name with the uniform-request tests. Its engine calls `acceptedItemPictures` after `acceptedContents`, and draws each picture inside its box with Sign PDF's steps (`jpegForPdf`, `pngForPdf`, `orientedMatrix`), kept compressed, the same picture bytes written once (`sharedBytes`), under the drawing step's size budget (`picture-too-large`, naming the item). It updates the page text (removing "a picture cannot be added yet"), the hub words and the Privacy draft (pictures stay in the browser, held with their items), and the `check:worker` rule that `edit-pdf-*.js` imports no `picture-*.js`.

## Migration Plan

None. No published tool has a picture kind until `add-edit-pdf-images`.
