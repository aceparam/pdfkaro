# Design

## Context

- **The picture option** (`add-picture-option`, `CLAUDE.md` entry 16): one picture per option key, chosen with `PictureField`, sniffed on the page (`looksAccepted` on `sniffLength`, 1,024 bytes), held as a `File` in `useToolRun`'s `pictures` ref (never in state), read in the worker with `inspect-picture` → the engine's `inspectPicture(key, bytes, tools)` → `pictureOutcome(bytes, rule, fflate)` in `src/engines/picture.ts` (no pixel decoded; `pngDataFits` inflates the data in 1 KB pieces up to the size the header implies). State keeps `pictures[key] = { name, size, pixels?, status }`. Reads cut short are read again at most twice (`rereadPicture`), Cancel and "Go back to your file" read again what is still reading (`picturesToReread`), a read replaced by a new pick ends its worker once settled (`endReplacedRead`), each pick has a ticket, and the thumbnail pump starts nothing while a picture reads (`free` in `src/widget/thumbnails.ts`). The run message carries `pictures?: Record<string, Blob>` (at most 4), spread into the options before `passwords`. The engine checks again with `acceptedPicture` and throws `PictureRefused` (`picture-refused`). Over the notice sizes the page shows a notice, never a refusal (owner, 21 Nov 2026).
- **`pngDataFits` today has no work bound:** a PNG whose header claims a huge size over a long stream of packed zeros is inflated until the stream ends, which takes minutes (the reason for the owner's 6 Dec "Work budget, refuse").
- **The placement** (entries 52, 55, 56): places in `State.choices[key]`, each item's content (`{ kind, text? }`) in `State.choices[contentsKey]`, set together by `placement-set`; `withoutPlaces` clears both (by shape) on "Choose another file", a new reading (except a file asked for its password again after the result, `askedAgain`, `state.ts` around line 305) and removing the file; `reset` on "Start again" and `pagehide`; kept through Cancel, a failure, "Go back to your file" and the result. The lazy `PagePlacer` (loaded once through `src/hooks/load-once.ts`) keeps contents in step on add and remove and calls the workspace's `itemFields(index, focus)` slot for a kind with words. The engine checks with `acceptedPlacements` and `acceptedContents` in `src/engines/places.ts`, which is inlined in Edit PDF's engine.
- **Edit PDF** (entry 56) has five kinds, none holding a picture; its engine loads `qpdf` to read and `qpdf`, `pdflib` in the job.
- **Uniform requests** (entry 24): every pick loads the engine and its `loads.read` set before any file is read; a job loads `loads.job` in a fresh worker. A library a picture read or the job's picture check needs must be in those sets.
- **`ToolWorkspace.tsx`** is 1,312 lines and its chunk 36,223 B gzip; every tool fetches it after a pick.

## Goals / Non-Goals

**Goals:**
- One picture per placed item, picked, checked, held and read through the picture option's paths, kept and forgotten exactly with its item.
- A crafted picture over the work budget is turned away fast when first read, and never holds up other reads.
- The engine receives each item's picture matched to its content by index, checked again before the file is read.
- No change to any published page's behaviour, props or built engine files; as little added to the workspace chunk as the design allows.

**Non-Goals:**
- Drawing pictures into a PDF (Edit PDF's images change); a preview of a picture; drops or pastes for item pictures; one picture shared by several items as a feature; WebP, HEIC or TIFF item pictures; cropping or turning; the work budget for Sign PDF's picture option.

## Decisions

### 1. A kind holds words or a picture: words in the registry, rules in `option-values.ts`, limits in `item-limits.ts`

```ts
// src/tools/registry.ts (types only)
export type PlacementKind = {
  // … value, name, names, withArticle, option, text?, note? unchanged …
  /** Present exactly when the kind's rule holds a picture rule: the item's picture field's words. Never beside `text`. */
  picture?: {
    label: string;          // "Picture"
    pickLabel: string;      // "Choose a picture"
    againLabel: string;     // "Choose another picture"
    hint: string;           // "A JPG or PNG picture. One over 8 MB or 16 million pixels still works but makes the file large."
    acceptsName: string;    // "a JPG or PNG picture"
    largeAdvice?: string;   // the one-picture notice advice; left out, the shared words
  };
};
export type PlacementOption = {
  // … unchanged …
  /** With a kind that holds a picture, and only then: the key the items' pictures are sent under ("pictures"). */
  picturesKey?: string;
};

// src/widget/option-values.ts (types; no published line uses them, so the built file is unchanged)
export type PlacementKindRule = { text?: TextRule; picture?: PictureRule; initial?: { width: number; height: number } };
// PlacedContent is unchanged: { kind: string; text?: string } — the engine's contract.

// src/widget/held-content.ts (page only; types)
export type HeldContent = PlacedContent & { picture?: string };   // the page's token; never sent

// src/widget/item-limits.ts (new, no imports; read by messages.ts, the registry test, the page and item-pictures.ts)
export const maxPlacedItems = 1_000;                      // the most items any placement may hold (PlacementRule.maxItems' cap)
export const pictureWorkLimit = 512 * 1024 * 1024;        // unpacked picture data for one item picture
export const pictureJobWorkLimit = 2 * 1024 * 1024 * 1024; // for all of a job's item pictures (WebP and TIFF to PDF's job budget)
export const itemPicturesHoldLimit = 4 * 1024 * 1024 * 1024; // distinct item picture bytes the worker will read for one job
```

- The same split as every option kind, so the engine reads rules without the registry and the registry test checks the two sets match (tool-registry delta). `maxPlacedItems` is written once and used by the `isToWorker` guard and the registry test (architect 15).
- **`HeldContent`, not a wider `PlacedContent`** (architect 11): `PlacedContent` stays the engine's contract. The page's state, `PagePlacer`'s `contents` prop and `useToolRun` use `HeldContent` (a type-only import where needed); `optionsToSend` maps each `HeldContent` to a `PlacedContent` by building `{ kind }` or `{ kind, text }` afresh, so a token cannot reach the engine without a type error, and `acceptedContents` refuses a `picture` key anyway.
- `picturesKey` rather than bytes in the contents: the contents stay words and kinds, checked by `acceptedContents` unchanged (a picture kind's content goes as `{ kind }`, which it already takes).

### 2. A token per picked picture, in the item's page-side content

- At the moment of a pick (synchronously in `onPick`, before the first bytes are read), `useToolRun.pickItemPicture(key, index, file)` makes a fresh token `item-<n>` from a counter that only grows for the page's life (the hyphen means it can never equal an option key), holds `file.slice(0, file.size, file.type)` (a copy that carries no name, so no Blob the worker gets has one; the optional privacy suggestion, free here), and dispatches `item-picture-chosen { key, contentsKey, index, token, kind, name, size }`: the reducer writes `picture: token` into contents[index] (only when that entry exists, has no `text` and its kind is `kind`) and `itemPictures[token] = { key, kind, name, size, status: 'reading' }` in one action. Everything after is by token.
- **Why a token, not the index:** an item's index changes when an earlier item is removed; the token goes with the content, which the placer keeps in step, so a late answer lands on the right item or on none. Never sent, never shown, never a file name.
- **State:** `State.itemPictures: Readonly<Record<string, ItemPictureEntry>>`, `ItemPictureEntry = { key; kind; name; size; status: PictureStatus | 'over-budget' | 'over-job-budget'; pixels?; work?; shown?: { width; height }; minSide?: number; shaped?: true }` (`work`, `shown` and `minSide` are kept on an `over-job-budget` entry too, so it can become ready later). After every action that changes contents (`placement-set`, `added`, `inspected`, `removed`, `item-picture-chosen`) the reducer keeps only entries whose token is still named by the matching placement's contents (`prunedItemPictures`), and `reset` empties it. So item pictures are kept and cleared at exactly the moments the items are, `askedAgain` included (privacy 23: the `inspected` branch that keeps contents for a file asked for its password again keeps the tokens and entries; a `state.test.ts` case pins it, and the harness e2e runs it with `password.pdf` through "Go back to your file").
- **Token trust** (security 20): on `placement-set`, the reducer keeps a `picture` field on content *i* only if the content the placer was given at that place already held that token (matched by token among the current contents, which follow the places), and drops any other; and each token is kept at most once, at the first place that holds it, any later copy dropped (security C); `item-picture-read { token, outcome, minSide }` changes only an entry still `reading`; `itemPicturesToSend` takes only tokens matching `^item-\d+$` that are in `state.itemPictures`, `ready`, whose entry names this placement and the item's current kind. A unit test for each.
- **The held copies** live in `useToolRun`'s existing `pictures` map keyed by token beside option keys; in-flight and ticket maps are keyed the same way. A plain function `forgetItemFiles(held, itemPictures)` in `src/hooks/run-job.ts` (privacy 24) returns the tokens to forget (held item tokens absent from the state); `useToolRun` calls it in an effect on `state.itemPictures` and ends a read still in flight for one (`endReplacedRead`). It is tested in Node; `clear()` already empties the maps on "Start again" and `pagehide`.

### 3. Reading in the worker, and the work budget

- `inspect-picture` gains an optional `kind` (a lower-case word, checked with the key pattern). `EngineModule.inspectPicture` gains an optional fourth argument `kind`. `worker-core` passes it through; an engine without `inspectPicture` answers damaged.
- **`src/engines/item-pictures.ts`** (new, engines only; architect 16: it imports only types from `option-values.ts`, with the placement table passed in by the engine, and values only from `picture.ts` and `item-limits.ts`; a `check:worker` rule holds that it imports no value from `option-values.ts`):
  - `kindPictureRule(tool, key, kind, table)`: own keys only, as `placementRule`.
  - `pictureWork(bytes)`: for a PNG, the unpacked size its own header implies, read from the IHDR at its fixed place through `picture.ts`'s exported `pngDataSize`, plus its 1,024-byte margin. It applies `walkPng`'s header checks itself before computing anything (security B): the signature and an IHDR of length 13 first; width and height whole numbers from 1 to 2^31 − 1; colour type 0, 2, 3, 4 or 6 with a depth that type allows (1, 2, 4, 8, 16 for grey; 8 or 16 for RGB, grey with alpha and RGBA; 1, 2, 4, 8 for palette); interlace 0 or 1; and it returns `undefined` unless the result is a finite safe integer, so no `NaN` or unsafe number reaches a job's sum (unit cases: colour type 5, depth 3, interlace 2, a width of 0, a width past 2^31 − 1). It then walks the chunk headers (at most 100,000 chunks, as `picture.ts` caps them) summing the IDAT lengths, and **refuses as damaged a PNG whose IDAT data together is longer than any encoder would write for that size** (security A): more than `dataSize + dataSize / 8192 + 4096` bytes, where a stored deflate block costs 5 bytes per 65,535 and zlib's header and check 6. Refusing was chosen over counting the IDAT bytes into the work: counted work would still let a picture of tiny claimed size carry up to 512 MiB of packed data that unpacks to nothing (empty stored blocks, many tiny dynamic blocks), each read taking seconds; with the bound, inflating any picture handles at most about its claimed size plus 1/8192 of it plus 4 KiB of input, so inflate time follows the claimed size the budget already holds. Fixture `empty-blocks.png`: a 100 by 100 header over about 50 MB of empty stored blocks, refused as damaged in milliseconds (today it inflates all 50 MB for nothing); for a JPG, 0 (nothing is inflated: `jpegForPdf` walks segments in time linear in the file; a colour profile is already capped at 4 MiB by `maxProfileBytes`). Anything it cannot read gives `undefined`, and `pictureOutcome` then says damaged.
  - `itemPictureOutcome(bytes, rule, fflate)`: `pictureWork` first; over `pictureWorkLimit` → `{ kind: 'over-budget', work }` **before any data is inflated**; else `pictureOutcome`, and when ready, `work` and the shown size (`readPicture` then `shownSize`: `turn-6.jpg`, stored 100 by 160 with camera turn 6, shows 160 by 100).
  - `acceptedItemPictures(tool, key, contents, value, fflate, table)` (decision 7) sums every picture's `pictureWork` first and refuses past `pictureJobWorkLimit` or any one past `pictureWorkLimit`, before inflating anything.
- **The job's budget on the page:** after `item-picture-read` and after every action that changes the items (`placement-set`, `item-picture-chosen`, the pruning of `added`, `inspected`, `removed`), the reducer recounts the job's pictures of each placement in pick order (the token's number, which only grows): each entry that is ready or `over-job-budget` adds its `work` to a running sum; within `pictureJobWorkLimit` it is ready, past it `over-job-budget`. Since earlier picks are counted first, a ready picture never becomes refused; removing an item, or replacing a picture with a smaller one, sets a refused one back to ready once it fits (UX round 2). A picture made ready this way takes its box's shape then, as at a read (decision 5, using the `minSide` kept from its read), and the slot announces it once with the ordinary ready line ("Photo 2 on page 1: big.png, 380 MB.", with the reshape words when shaped), since its entry changes to ready. The engine counts again in the job.
- **Numbers, and how they will be measured** (owner 6 Dec; task 2.3): 512 MiB a picture and 2 GiB a job. The largest PNGs phones make are screenshots: an iPhone 15 Pro Max screenshot (1,290 by 2,796, RGBA) unpacks to about 14.4 MB and a Pixel 8 Pro one (1,344 by 2,992) to about 16.1 MB, so 512 MiB is about 32 times the largest; a 48-megapixel photo exported as PNG unpacks to about 146 MB (8-bit RGB), 293 MB (16-bit RGB) or 390 MB (16-bit RGBA), all inside; a 200-megapixel photo exported as an 8-bit PNG (about 599 MB) would be turned away, which is recorded. Task 2.3 makes PNGs at each of these sizes with `@napi-rs/canvas` (already a dev dependency for the fixtures) and records each one's work, and the time `pngDataFits` takes on a 512 MiB picture in Node and in Chromium at CPU ×4; the numbers stay unless a real-size picture is over half the per-picture budget, which stops the build to ask the owner.
- **The new outcome:** `PictureOutcome` gains `{ kind: 'over-budget'; work: number }` and optional `width`, `height`, `work` on ready (types only). Only item reads give them. `isFromWorker` accepts `over-budget` with `work` a safe integer above `pictureWorkLimit`, and on ready `width`, `height` and `work` only when each is a safe integer (`Number.isSafeInteger`), `width` and `height` from 1, their product a safe integer equal to `pixels` (security 19), and refuses `width` without `height`.
- **Words** (draft, text review): over one picture's budget, "<name> would take too much work to unpack (<size>, more than this tool's 512 MB for one picture). Save a smaller copy and choose it."; past the job's, "<name> cannot be used with the other pictures. Together they would take more than this tool's 2 GB to unpack. Choose a smaller picture, or remove another picture."
- **Sign PDF is left exposed, recorded for later** (owner B): the budget would be free only inside `pictureOutcome`, which changes `picture-*.js` (fetched by Sign PDF and Image to PDF) and adds a refusal to a published page, a behaviour change this shared piece should not carry. Sign PDF's picture option keeps today's unbounded inflate; recorded as left for later in the pull request and in `CLAUDE.md`'s entry, for a small change that moves `pictureWork` into `picture.ts` once this one is merged.
- **Uniform requests** (architect 10): `fflate` (needed by `pngDataFits`, at read and in the job's `acceptedItemPictures`) must be in **both** `loads.read` and `loads.job`; the registry test requires both for any engine whose placement has a picture kind. The harness tool declares `{ read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] }`.
- **Re-reads** reuse the option paths, generalised to a slot (an option key or a token): `readChosenPicture(slot, file)` asks with `{ key, kind }` from the entry for a token; `rereadPicture` and `picturesToReread` also cover `itemPictures` still reading; the thumbnail pump's `free` also waits while any item picture reads. A crafted picture over the budget answers in milliseconds, so it never holds the pump or the next read; a slow picture within the budget (at most 512 MiB inflated) holds them for a few seconds at most (measured in task 2.3).

### 4. The slot: a lazy `ItemPictureSlot`, so the workspace stays small

- **Chosen** (architect 12, 13): the field's markup, its sentences, the item notice and the status announcements live in a new lazy component, `src/components/ItemPictureSlot/`, loaded once through `load-once.ts` at the first pick on a tool whose placement has a picture kind (alongside the placer; so the request list is fixed per tool), never by any other tool. It imports React, the JSX runtime and `FilePicker` (already its own chunk, so no new shared file) and nothing from the workspace's chunk. Its styles are a plain `ItemPictureSlot.css` with an `ips-` prefix, linked when its code arrives, as the placer's are (a CSS Module from a lazy chunk would be linked before a pick on every page). Its markup copies `PictureField`'s (label, sentence, line, button, hint, `aria-describedby` order); a component test renders both with the same words and compares them, as the placer's three copies are checked. `PictureField` is unchanged, so Sign PDF's markup cannot move.
- **What stays in the workspace chunk:** the reducer actions and pruning, the holds (they decide the main button), `itemPicturesToSend`, `useToolRun`'s pick, hold and generalised reads, the big notice above the main button (it must be tied to the button before the slot loads), the lazy load and one render call per slot. Estimated +0.9 to +1.4 KB gzip; the stop rule is in task 6.3.
- **Alternative rejected:** the slot drawn by the workspace with `PictureField` and all sentences, effects and the reshape in `ToolWorkspace.tsx` (the first plan): simpler wiring, but every tool would carry it (estimate 1.0 to 1.6 KB) and the file would grow past 1,350 lines.
- The placer calls `itemFields(index, focus)` when the chosen item's kind has `text` **or `picture`** (registry words) and sets the add-focus flag for both. The workspace's `itemFields` returns the lazy slot's element for a picture kind (React key the token), with props: the kind's words, id `${placementId}-picture-${index}`, the entry, the item's held name ("photo 1 on page 2"), `focus`, `onPick → run.pickItemPicture(key, index, file)` and `onAnnounce`. Until the slot's code arrives the group shows "Getting ready"; if it cannot load, the same reload failure as the placer. **For the build** (UX round 2): if a photo item is added while the slot's code is still loading, the add-focus request is kept and carried out when the slot first draws its button, so focus never falls to `<body>`; a component test and an e2e case with the slot's chunk delayed by a route pin it.
- **Status sentences** (in the slot, said once per entry identity): the line or the problem sentence, prefixed by the item's name, "Photo 1 on page 1: wide.jpg, 49.9 KB."; when the read shaped the box, followed by " Its box now has the picture's shape. Width and height keep the picture's shape." (UX 3). Focus never moves for a read.
- **The item notice** (in the slot): a ready picture over its kind's notice sizes shows "<name> is <size>, with <pixels> pixels." and the kind's `largeAdvice` or the shared one-picture advice.

### 5. The box takes the picture's shape, as a fact of the state

- **Decided by the owner** (6 Dec 2026, "Take picture's shape"). The reshape happens in the reducer, so it needs no effect and no extra announcement timing: `item-picture-read { token, outcome, minSide }` with a ready outcome carrying `shown` sets the place of the item whose content holds the token to `pictureBox(place, shown, minSide)` (`src/widget/picture-box.ts`, pure, a few lines): the largest box of the picture's proportions inside the current box, about the same centre, in whole hundredths. When a side would fall below `minSide` the place is left as it was and the entry gets no `shaped`; otherwise the entry gets `shaped: true`. Inside the drawn box means inside the page, so no page size is needed.
- **Keeps its shape only while shaped** (UX 1): the workspace passes the placer `keepsShape: readonly boolean[]` aligned with the places (content holds a token whose entry is `ready` and `shaped`). `itemRule(rule, keepsShape)` in `placement.ts` gives the placement's rule with `keepShape: true` only then, for `resized`, `fieldRange` and `typedValue` on that item. Before a picture is read, while a new one is read (a new token, not shaped), and after a skipped reshape, the box resizes freely; choosing a picture fits inside whatever the visitor drew.
- **The page says so** (UX 3): while the chosen item keeps its shape, the placer shows "Width and height keep the picture's shape." in its group, before the place fields, with an id named in the width and height fields' `aria-describedby` (a placer sentence in `placement.ts`); the status sentence of decision 4 says it once.
- Examples (tool-page delta): from the 144 by 144 starting box, `wide.jpg` (4 to 3) gives 144 by 108, `tall.jpg` 108 by 144, `turn-6.jpg` (shown 160 by 100) 144 by 90; from 72 by 144, `wide.jpg` gives 72 by 54; `narrow.png` (2,000 by 10, a crafted fixture added to the picture fixture maker) would give 144 by 0.72, below the 12-point smallest side, so the box is left as it was.

### 6. No picture on the page

The picture is named by its file name and size, never drawn: "Look and feel" allows no image but page thumbnails of the visitor's own file; drawing it would need either a `blob:` address of the raw file (the browser decoding a hostile file for the page, and new revocation moments for the Privacy page) or a worker-drawn thumbnail (a library in the read set for every pick and a new drawing path). Sign PDF made the same choice. Owner question 4.

### 7. Sending the job, and the engine's check

- `optionsToSend` maps a picture kind's `HeldContent` to `{ kind }` (decision 1).
- `itemPicturesToSend(options, choices, itemPictures, held)` (`options.ts`): for the shown placement with `picturesKey`, an array as long as its contents, the held copy at each picture-kind item whose token passes the trust rule (decision 2), `null` elsewhere; `undefined` when hidden or with no picture kind. The hold (decision 8) means every picture item is ready when the job starts; if one is not, `start` sends nothing.
- The run message gains `itemPictures?: { key: string; files: (Blob | null)[] }`. `isToWorker` (security 19): `itemPictures` a plain object whose own keys are exactly `key` and `files`; `key` matching the key pattern; `files` with `Object.getPrototypeOf(files) === Array.prototype`, length from 1 to `maxPlacedItems`, `Object.keys(files).length === files.length` (no holes, no extra keys), each entry read by index a `Blob` or `null`. **Repeated Blobs** (security 18, architect 14, one rule): the same Blob may appear at several entries (the page never does this today; `add-edit-pdf-images` may let one picture serve several items); `worker-core` reads each distinct Blob once (a `Map<Blob, Uint8Array>` for that run). Before reading, `worker-core` counts the distinct non-null Blobs (at most `maxPlacedItems` by the guard) and sums their `size`; past `itemPicturesHoldLimit` (4 GiB) it fails with `memory` without reading any, and an allocation failure while reading (`RangeError`, `outOfMemory`) is the same `memory` failure. Unit tests: a fake Blob whose `arrayBuffer` throws a `RangeError` gives `memory`; 100 entries of 20 MB fake Blobs (2 GB, under the hold limit) whose reads fail for lack of memory give `memory`; 1,001 entries are refused by the guard; the same Blob at two entries is read once.
- One copy: a `Blob` crosses `postMessage` by reference; the page never reads it. The engine is called with `{ ...options, ...pictureBytes, [key]: list, passwords }`, passwords last.
- `acceptedItemPictures(tool, key, contents, value, fflate, table)`, after `acceptedContents`: a plain array (prototype `Array.prototype`) with `length === contents.length` read before any entry; each entry by index (a hole refused); at an item whose kind's rule has a picture, a `Uint8Array`, elsewhere exactly `null`; then the work of every picture summed from headers (decision 3), refusing past either budget; then each picture's outcome under its rule ready. Anything else is `undefined`, and the engine throws `PictureRefused` (fixed message) before it reads the file. Large pictures within the budget are taken.

### 8. Holding the main button

`itemWordsHold` becomes `itemHold`, walking items in the order added: after a word problem (unchanged), an item whose kind has a picture holds when its content names no token or its entry is missing (`{ kind: 'empty', sentence: "Choose a picture for photo 1 on page 2 first." }`), reading (`"The picture for photo 1 on page 2 is still being read."`), or refused, damaged, unsupported, over the budget or over the job's budget (`"Photo 1 on page 2: " + the item's sentence`). Missing and reading are said under the main button; a problem is shown in the item's group when it is chosen and under the button too, as item words' problems are. Names come from `heldItemName` (unchanged). An entry naming a kind with no picture rule holds with the placement's empty sentence.

### 9. Notices for large pictures

- In the item's group (decision 4) when its picture passes its kind's `noticeBytes` or `noticePixels`.
- One notice above the main button (`itemPicturesNotice` in `options.ts`), tied to it by `aria-describedby`, while any ready item picture is over its sizes or the ready item pictures together pass 100 MB, `SPEC.md`'s warning size:
  - one over: "<name> is <size>, with <pixels> pixels." and the one-picture advice "A picture this large makes the new file larger, and a phone may run out of memory. Save a smaller copy. You can still go ahead.";
  - several over (UX 2, 4): "<n> pictures are very large. The largest, <name> for <item> on page <p>, is <size>, with <pixels> pixels." and the plural advice "Pictures this large make the new file larger, and a phone may run out of memory. Save smaller copies. You can still go ahead.";
  - only the total: "The pictures add up to <size>." and the plural advice.
  Both advices are marked for the owner's text review. One notice, not one per item: with 100 items, 100 notices tied to the button would be read on every visit to it.
- **Tested end to end** (PM 8): two copies of `tall.jpg` padded with comment segments to about 55 MB each, written to the system's temporary folder by the test (as Image to PDF's 124 MB test does), chosen for two photo items; the unit tests cover every wording.

### 10. The harness

A fourth harness tool, `harness-placement-pictures`, on its own injected route, with kinds `box` (no text or picture) and `photo` (a picture: JPG and PNG, notice at 8 MB or 16 million pixels, starting size 144 × 144), `contentsKey: 'items'`, `picturesKey: 'pictures'`, and its line under the harness flag: `{ maxItems: 100, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false, kinds: { box: {}, photo: { picture: {…}, initial: { width: 144, height: 144 } } } }` (minSide 12, like the other harness lines; PM 6). The task named it the third; three exist, and a third kind in `harness-placement-kinds` would change that tool's tests. Its engine (`src/harness/engine.ts`) declares `loads = { read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] }`, calls `acceptedContents` and `acceptedItemPictures`, and reports for each photo item `picture jpeg 2000 1500` (type and shown size), never a name or a byte; its `inspectPicture` uses `kindPictureRule` and `itemPictureOutcome`. `check-harness.mjs`'s slugs and words gain the new tool.

### 11. Uniform requests, and the one exception

| Case | Fetches after the pick, before the job |
| --- | --- |
| No picture, a JPG, a PNG, a damaged, a wrong-type or an over-budget picture | The tool's read set, PDF.js's set, the placer and the slot, once each; reading a picture fetches nothing |
| A picture replaced, or its item removed, after its read has finished | The same |
| **A picture replaced, or its item removed, while its read is still running** | **The same, plus the read set fetched once more by a fresh reading worker**, at a moment that depends on how long the picture took to read (`endReplacedRead` ends the old worker once settled). The named exception (privacy 22), also true of Sign PDF's picture option today |

The uniformity test runs each case in a fresh browser context against `host-log.ts`'s stand-in host and compares files and counts; the exception's cases use a slow PNG within the budget (about 400 MiB of packed zeros, written to the temporary folder) and assert exactly one more fetch of each read-set file. Owner question 8.

### Draft words (for the owner's text review)

Shared, in `options.ts` (holds and the big notice) and in the slot's own module (its lines and announcements): "Choose a picture for <kind> <n> on page <p> first."; "The picture for <kind> <n> on page <p> is still being read."; "<Kind> <n> on page <p>: " before the item's sentences; " Its box now has the picture's shape. Width and height keep the picture's shape."; "Width and height keep the picture's shape." (placer); the two work-budget sentences (decision 3); the notice headings and both advices (decision 9). The picture field's own words are each tool's (the harness's are test words).

## Page weight and late loading

- **Measured before the plan (this branch at fa1041b, `npm run build`, gzip -9):** `ToolWorkspace-*.js` 36,223 B, `ToolWorkspace-*.css` 2,058 B, `PagePlacer-*.js` 7,112 B, `PagePlacer-*.css` 962 B, `option-values-*.js` 1,728 B, `tool.worker-*.js` 7,957 B, `picture-*.js` 4,102 B, `edit-pdf-*.js` 2,162 B, `sign-pdf-*.js` 2,986 B, `FilePicker-*.js` 2,223 B, `rolldown-runtime-*.js` 117 B; 68 files in `dist/_astro`; `npm run weigh`: `/merge-pdf` 79.7 KB, `/sign-pdf` 81.0 KB, `/edit-pdf` 80.9 KB, `/` 75.5 KB; most fetched after a pick 2,119.8 KB (54 files); `check:worker` and `build:harness` pass.
- **Measured on the build branch (e4ad99c, task 0.1, `npm run build` with `SITE_ORIGIN=http://localhost:4391`, gzip -9 / SHA-256 prefix):** `ToolWorkspace-*.js` 36,223 B (`c0adecd01463153d`), `ToolWorkspace-*.css` 2,058 B (`92b810b3e2d12877`), `PagePlacer-*.js` 7,112 B (`6969187a5e5b37ff`), `PagePlacer-*.css` 962 B (`8238049a34c6283d`), `tool.worker-*.js` 7,957 B (`7c0a2b95c1925788`), `option-values-*.js` 1,728 B (`27e6b8b2bc0c5e85`), `picture-*.js` 4,102 B (`9afe854aec868d61`), `edit-pdf-*.js` 2,162 B (`3247eeebb35a4076`), `sign-pdf-*.js` 2,986 B (`6a7859fdc64f0ad5`), `images-to-pdf-*.js` 647 B (`b0c26da4dc316be3`), `FilePicker-*.js` 2,223 B (`0b1f69d47105fce2`); 68 files in `dist/_astro`; `npm run weigh` passes (`/merge-pdf` 79.7 KB, `/sign-pdf` 81.0 KB, `/edit-pdf` 80.9 KB, `/` 75.5 KB; most fetched after a pick 2,119.8 KB, 54 files); `check:worker` passes (25 engines); `check:harness` passes (59 built scripts). Every published island's props and Sign PDF's `PictureField` markup (eight states) saved outside the tree for task 6.3. The same figures as before the plan.
- **Before a pick:** unchanged on every published page (types are types; the slot's stylesheet is linked only when its code arrives; no published island's props change). `npm run weigh` within 0.05 KB.
- **After a pick, every tool:** `ToolWorkspace-*.js` gains the state, holds, sending, `useToolRun`'s picking and the big notice (estimate +0.9 to +1.4 KB gzip; stop and ask the owner past +1.6 KB, task 6.3); `tool.worker-*.js` the guard, the dedupe and the hold check (about +0.2 KB); `option-values-*.js`, `picture-*.js`, `FilePicker-*.js` and every engine file unchanged (checked by hash).
- **The placer** (fetched after a pick by Edit PDF only): the slot condition, `keepsShape`, `itemRule` and the keep-shape sentence (about +0.2 to +0.4 KB).
- **The slot** (fetched only by placements with a picture kind; none published): about 1.5 to 2.5 KB JavaScript and 0.3 KB CSS.
- **WebAssembly:** unchanged; fetched at the pick as before.

## Threats

- **A hostile picture** (crafted header, data bomb, endless segments): never decoded on the page; the page reads its first 1,024 bytes only. In the worker its unpacking work is counted from its header before any data is inflated, and a picture over 512 MiB, or past 2 GiB with the job's other pictures, is refused at once (owner, 6 Dec 2026); packed data longer than any encoder would write for its claimed size (empty or tiny blocks that unpack to nothing) is refused as damaged before inflating, so inflate time follows the claimed size; within the budget it is read with `readPicture` and `pngDataFits` (bounded by its header plus 1 KB) as for the picture option, and again in the job before the file is read. A slow read for a forgotten item is ended (`endReplacedRead`). Sign PDF's picture option does not get the budget in this change (decision 3, left for later).
- **Many pictures:** at most `maxPlacedItems` entries, 100 in the harness and Edit PDF; each read once at pick and once in the job; the job worker holds each distinct picture's bytes once (no copy on the page, `Blob`s by reference); past 4 GiB of distinct bytes, or on an allocation failure, the job stops with the out-of-memory failure before or while reading. Ordinary large pictures are not refused for size; the notice says so above 100 MB together. What drawing them costs is `add-edit-pdf-images`' to bound.
- **A hostile file name:** shown as React text only; the held copy and every Blob sent carry no name; never sent, stored, logged or put in an address, a title or an error; the test engine's report holds no name.
- **A crafted message:** `isToWorker` checks the kind word, the key, the exact keys of `itemPictures`, the list's prototype, length and holes, and each entry; `isFromWorker` checks the new outcome fields as safe integers; the engine re-checks every picture, the work and the list's alignment with `acceptedItemPictures` and throws `PictureRefused`, whose message holds nothing of a picture.
- **A forged token:** the reducer keeps a token only where it already was; sending takes only well-formed, known, ready tokens of the same placement and kind (decision 2).
- **A malicious PDF:** unchanged; the pictures change nothing in how the PDF is read.
- **Leaks:** no `blob:` address for a picture; the copies live in a ref and the worker only, forgotten with their item, on "Start again" and on `pagehide`.

## Tests

- **Unit, `tests/unit/item-pictures.test.ts`:** `itemPictureOutcome` for every picture in `tests/fixtures/pictures/` (outcomes as the README's picture-option table; work; shown sizes, `turn-5.jpg` to `turn-8.jpg` swapped, `turn-6.jpg` 160 by 100); `pictureWork` (PNG header sizes against `pngDataSize`, JPG 0, a cut IHDR, colour type 5, depth 3, interlace 2, a zero and a too-wide width all `undefined`, IDAT lengths over the encoder bound damaged, `empty-blocks.png` refused in under 50 ms with no inflate); **the bomb, failing-first**: `bomb.png` (a PNG header claiming 65,535 by 65,535 pixels, 16-bit RGBA, over about 10 MB of packed zeros, made by the fixture maker), read by today's `pictureOutcome` with a 30 s timeout recording that it does not finish quickly, and by `itemPictureOutcome` answering `over-budget` in under 50 ms with an `Inflate` spy never called; `kindPictureRule` (own keys only); `acceptedItemPictures` for every case of the tool-engines delta, read order pinned with throwing getters, the length read before any entry, the job's work refused before any inflate (spy).
- **Unit, `options.test.ts`:** `itemHold` order (words, then pictures; the page named; each status), `itemPicturesToSend` (aligned, `null` for boxes, hidden placement, each token-trust case), `optionsToSend` building `PlacedContent` without the token, `itemPicturesNotice` (none, one, several naming the item, total over 100 MB; singular and plural advice), sentences.
- **Unit, `picture-box.test.ts`, `placement.test.ts`:** `pictureBox` (the delta's examples, centre, rounding, below `minSide` unchanged); `itemRule` keeps shape only with `keepsShape`; `resized` and `typedValue` with it.
- **Unit, `state.test.ts`:** both actions only while listing; `item-picture-read` only on `reading`; the reshape and `shaped` set or not; the job budget turning the last pick `over-job-budget`, keeping its `work`, and setting it back to ready (with its reshape) after another item is removed or its picture replaced by a smaller one, never turning an earlier pick refused; each token kept at most once after `placement-set` (a copied token at a later place dropped); pruning after every contents change; the token-trust cases on `placement-set`; every keep and clear moment, `pagehide` and `askedAgain` included; a refused pick keeps the token with no held copy.
- **Unit, `run-job.test.ts`:** `forgetItemFiles` after a removal, a re-pick, a new reading and an `askedAgain` reading.
- **Unit, `messages.test.ts`, `client.test.ts`, `worker-core.test.ts`:** the guard's new checks (each security 19 case, 1,001 entries, a non-Blob, extra keys); outcome fields (unsafe numbers, a product past safe, `width` alone, `over-budget` with small `work`); `kind` passed to `inspectPicture`; the bytes list under its key before `passwords`; one read per distinct Blob; the 4 GiB stop and the allocation failures giving `memory` (decision 7).
- **Unit, `registry.test.ts`, `engines-match-registry.test.ts`:** every check of the tool-registry delta with a failing case, including `fflate` missing from `read` and, separately, from `job`, and `maxItems` over `maxPlacedItems`.
- **Unit, `components.test.tsx`:** the slot's markup against `PictureField`'s for the same words; the placer's slot for a picture kind; the keep-shape sentence and its `aria-describedby`; the slot's styles all `ips-` prefixed.
- **Unit, privacy source test:** the slot's and `pickItemPicture`'s code never call `URL.createObjectURL`, read past `sniffLength`, or touch storage.
- **End to end, `tests/e2e/harness/placement-pictures.spec.ts`** (360px and 1280px; pointer and keyboard cases also in Firefox): every tool-page scenario, including the bomb not holding up photo 2's read or the preview, the job's budget with two large PNGs written to the temporary folder, `narrow.png`, the padded-copies total notice, and "Go back to your file" with `password.pdf`; the no-upload case with the shared page-script watcher (moved from `sign-pdf.spec.ts` into `tests/e2e/page-scripts.ts`: `watchPageScripts`, `pageRecords`, `expectNoPictureBlob`; Sign PDF's spec imports it unchanged in behaviour) and `Worker.prototype.postMessage` wrapped to read the run message (privacy 24, 25), with test pictures whose sizes no other Blob on the page has; the request-uniformity cases of decision 11.
- **End to end, `performance.spec.ts`:** 100 photo items, a picture each, CPU ×4, no own task over 100 ms.
- **Fixtures:** the harness engine on every PDF in `tests/fixtures/` with a box and a photo, and on `mixed.pdf` with each fixture picture; outcomes in the fixtures README.
- **Other tools:** every existing unit and end-to-end test passes unchanged; every published island's props byte for byte; the published engine files and `picture-*.js` by hash.

## Risks / Trade-offs

- **[Every tool pays something]** About 0.9 to 1.4 KB more after a pick, for the state, holds, sending and picking, which decide the main button and cannot load late without making the button wait on a fetch. → The rest (markup, sentences, notices in the group, announcements) is in the lazy slot chunk only placements with a picture kind fetch; task 6.3 stops and asks past 1.6 KB. A further split (the reducer actions in a lazily injected reducer) was judged not worth its complexity for under 1 KB.
- **[The box shrinks on repeated picks]** Each new picture fits inside the last box. → The handle and typed sizes make it larger again, keeping the shape.
- **[A box changes without the visitor moving it]** → Said once with the picture's line, and the group's sentence says the shape is kept.
- **[Reads wait behind one another]** A slow picture within the budget delays the next read and the preview by a few seconds. → Crafted pictures over the budget answer at once; a forgotten item's read is ended.
- **[Two reads of each picture]** At pick and in the job, as for Sign PDF; at most 2 GiB inflated in the job. → Measured in task 2.3.
- **[The request exception]** Replacing or removing during a read fetches the read set again, at a time that depends on the picture. → Named, recorded by the test, owner question 8, and a fact for Edit PDF's Privacy draft.
- **[Clearing by shape]** Contents are still cleared by shape (`add-placement-contents` Risks); item pictures follow the contents, so they inherit the same rule.
- **[Sign PDF without the budget]** → Left for later, named in the pull request and `CLAUDE.md`.

## As built

### Failing-first evidence

- **`bomb.png` with today's reader (task 2.1):** `pictureOutcome(bomb.png)` (the picture option's reader, `main`'s code, unchanged) took **23,733 ms** in Node on the build machine and answered `ready` (4,294,836,225 pixels), so the assertion "answers within 5 s" (30 s timeout) fails as the task expects; the zeros were not enlarged, since it fails. `itemPictureOutcome(bomb.png)` answers `over-budget` (work 34,358,756,359 bytes, `pngDataSize(65535, 65535, 6, 16, false) + 1024`) in under 50 ms with the `Inflate` spy never constructed.
- **`empty-blocks.png` with today's reader:** `pictureOutcome` took **547 ms** and answered `ready` (it inflated all 50 MB of empty blocks for nothing); `itemPictureOutcome` answers damaged in under 50 ms, nothing inflated.
- **Each check removed (tasks 1.2 and 2.2, not committed):** in `tests/unit/registry.test.ts` each of the 15 new checks (both-words-and-picture in the registry and in the rule, picture field and rule mismatch, picture words, pictures key missing or given, not a plain word, the worker's key, the items' keys, form keys, another option, the contents key, another placement, a preset, `maxItems` over `maxPlacedItems`) made its case fail when removed. In `src/engines/item-pictures.ts`, removing the encoder bound, the per-picture budget (alone and in the job), the job sum, the length check, the extra-key check, the box-must-be-null check, the photo-must-be-bytes check, the ready check, the plain-array check, the colour/depth check, the interlace check or the safe-number check each failed at least one case of `tests/unit/item-pictures.test.ts`. The hole check survives its removal: a hole is also caught by the extra-key count (`Object.keys(list).length !== length`) and by the entry check, so it is kept as written but cannot be shown alone.

### Measured: the work budget (task 2.3)

PNGs made in a scratch folder (not committed): the two phone screenshots with `@napi-rs/canvas` (8-bit RGBA, a gradient and bars), the others written by hand (rows of a photo-like pattern, filter None, deflated at level 1). `pictureWork` from the header; outcome and `pngDataFits` timed in Node on the build machine (one run each).

| Picture | File | `pictureWork` | Share of 512 MiB | Item outcome | `pngDataFits` |
| --- | --- | --- | --- | --- | --- |
| iPhone 15 Pro Max screenshot, 1,290 × 2,796 RGBA 8-bit | 649 KB | 14,431,180 | 2.7% | ready, 134 ms | 106 ms |
| Pixel 8 Pro screenshot, 1,344 × 2,992 RGBA 8-bit | 575 KB | 16,089,008 | 3.0% | ready, 98 ms | 95 ms |
| 48-megapixel export, 8,064 × 6,048 RGB 8-bit | 23.4 MB | 146,320,288 | 27.3% | ready, 2,305 ms | 2,475 ms |
| 48-megapixel export, RGB 16-bit | 37.6 MB | 292,633,504 | **54.5%** | ready, 5,031 ms | 4,595 ms |
| 48-megapixel export, RGBA 16-bit | 72.5 MB | 390,175,648 | **72.7%** | ready, 8,701 ms | 7,852 ms |
| 200-megapixel export, 16,320 × 12,240 RGB 8-bit | 61.4 MB | 599,283,664 | 111.6% | over-budget, 0 ms | not run |
| At the budget, 8,192 × 8,191 RGBA 16-bit | 99.7 MB | 536,814,591 | 100.0% | ready, 9,397 ms | 11,602 ms |

**The task's stop rule triggered.** Task 2.3 says to verify that no picture of a real phone size other than the 200-megapixel export is over half of `pictureWorkLimit` (268,435,456 bytes), else stop and ask the owner. The 48-megapixel exports saved as 16-bit PNGs (RGB 54.5%, RGBA 72.7%) are over half, as the design's own figures (293 MB and 390 MB) had predicted. Both are still ready, within the budget. The build stopped here, before task 2.4, to ask the owner (owner question 7) whether to keep 512 MiB a picture and 2 GiB a job, or raise them so a 16-bit 48-megapixel export sits under half (at least about 780 MB a picture). The Chromium CPU ×4 timing of a 512 MiB picture was not measured: it needs the harness tool, which is wired in tasks 2.4 to 5.1.

### Departures

1. **`bomb.png` and `narrow.png` are in `tests/fixtures/item-pictures/`, not `pictures/`** (task 2.1 named the picture section; `make.mjs` still makes them there, into their own folder). `tests/unit/picture.test.ts` and `tests/unit/sign-pdf.test.ts` read every file in `pictures/` under the picture option's rules: in `pictures/`, `bomb.png` would make each of them run today's unbounded inflate for about 24 s and record it as ready, and both tests would have to change, against the goal that every existing test passes unchanged. In their own folder, those tests are unchanged and pass.

## Owner decisions

- 21 Nov 2026: very large pictures get a notice, not a refusal.
- 22 Nov 2026: requests must not depend on the file.
- 30 Nov 2026: WebP and TIFF to PDF count decoding work and refuse when first read (the model for the work budget).
- 5 and 6 Dec 2026: Edit PDF with all five kinds, published before images, images after a shared per-item picture piece.
- 6 Dec 2026: "Take picture's shape" (decision 5) and "Work budget, refuse" (decision 3).

## Privacy draft facts for `add-edit-pdf-images`

- The page reads only the first 1,024 bytes of a chosen picture, to check it is a JPG or PNG.
- Only the tool worker reads the whole picture, when it is chosen and again in the job; never PDF.js's worker.
- It is not sent anywhere, not shown on the page and given no temporary address; it is named by its file name and size; the copy the page holds carries no file name.
- It is kept with its item through Cancel, a failure, "Go back to your file", the result, and a password asked again after the result; forgotten when its item is removed, a new picture is chosen for it, the file is replaced, removed or read again, on "Start again" and when the page is left.
- What the new file carries must match Edit PDF's engine; Sign PDF's steps (`jpegForPdf`, `pngForPdf`) copy no picture details (camera, date, place) — `add-edit-pdf-images` states and tests its own.
- A picture placed over text does not remove the text under it (as whiteout).
- The request exception (decision 11).
- The work budget: a picture that would take too much work to unpack is turned away when chosen.
- Starting a job tells GitHub that every chosen picture was within the work budgets (the per-picture and per-job budgets hold the main button); nothing of the pictures' contents, names or sizes. Beside the WebP and TIFF to PDF paragraph, or folded into the site-wide sentence of WebP and TIFF question 11 (privacy, stage 1 round 2).

## What `add-edit-pdf-images` will then do

It must not go live until the owner has answered question 8 (the request exception) or the waiting "Uniform requests" question (2), and its Privacy draft must say so (program manager, stage 1 round 2).

Add an "Image" kind to Edit PDF's placement with picture words (draft) and a rule, `picturesKey`, `inspectPicture` built on `item-pictures.ts`, and `fflate` in its read and job sets; that makes `/edit-pdf` fetch fflate, the picture code and the slot after every pick, which it must name with the uniform-request tests. Its engine calls `acceptedItemPictures` after `acceptedContents`, and draws each picture inside its box with Sign PDF's steps (`jpegForPdf`, `pngForPdf`, `orientedMatrix`), kept compressed, the same picture bytes written once (`sharedBytes`; the worker already reads a repeated Blob once), under the drawing step's size budget (`picture-too-large`, naming the item). It updates the page text, the hub words, the Privacy draft (the facts above) and the `check:worker` rule that `edit-pdf-*.js` imports no `picture-*.js`.

## Migration Plan

None. No published tool has a picture kind until `add-edit-pdf-images`.
