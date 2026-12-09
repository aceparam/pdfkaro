# Design

## Context

See proposal.md, "Why". Today:

- Sign PDF's `inspectPicture` (`src/engines/tools/sign-pdf.ts`) returns `pictureOutcome(bytes, rule, fflate)` from `src/engines/picture.ts`. For a PNG that runs `pngDataFits`, which inflates the whole image data in 1 KB pieces, keeping nothing, up to the size the header claims plus 1 KB. The header may claim up to 2^31 − 1 pixels a side, so the inflate is bounded only by the packed data's length and by what it unpacks to.
- In the job, `chosenSignature` calls `acceptedPicture`, which runs `pictureOutcome` again, then `pictureParts` hands the PNG (rebuilt from its IHDR, PLTE, tRNS, IDAT and IEND chunks by `pngForPdf`, so never animated) to pdf-lib's `PngEmbedder.for`.
- The page turns an `over-budget` answer for a picture option into `damaged` (`picture-read` in `src/widget/state.ts`), because only item pictures were counted.
- `pictureWork(bytes)` in `src/engines/item-pictures.ts` counts a picture's unpacked data from its header alone (signature, IHDR, sides, colour type and depth, compression, filter, interlace; chunk headers walked to IEND, at most 100,000; packed IDAT data at most its size + 1/8,192 + 4 KiB), in time linear in the number of chunks and with nothing inflated: the image data size (`pngDataSize`) plus 1,024. A JPG counts 0. `item-pictures.ts` is imported only by the harness engine in the published code, so no published page fetches it.
- `pictureOutcome` and `acceptedPicture` are called only by Sign PDF and `item-pictures.ts`. `picture.ts` is in `picture-*.js`, which Image to PDF, Sign PDF, WebP and TIFF to PDF, Compress PDF, Compress to a target size and Extract images all fetch after a pick.
- `scripts/check-worker.mjs` refuses the string `over-budget` in `picture-*.js`, `sign-pdf-*.js` and `images-to-pdf-*.js`, and the words "would take too much work to unpack" in the workspace's chunk.

### What pdf-lib holds for a PNG (verified)

`@cantoo/pdf-lib` 2.11.1, `cjs/utils/png.js`, the `PNG` constructor that `PngEmbedder.for` calls:

1. `UPNG.decode(buffer)` (`cjs/packages/upng/decode.js`): a copy of the packed IDAT data (`dd`, file-sized), then `fflate.unzlibSync`, which grows its output by doubling and returns the unpacked data, filtered in place (`filterZero`; an interlaced picture gets a second buffer of the same size from `readInterlace`). The result is kept as `upng.data`: **D bytes**, D the image data size from the header.
2. `UPNG.toRGBA8(upng)` (`rgba.js`, `decodeImage`): one new buffer of **4 × width × height** bytes, whatever the bit depth or colour type.
3. `splitAlphaChannel(frame)`: two new buffers, **3 × w × h** and **1 × w × h**.

At step 3 all of these are live: `upng` is still read afterwards (`upng.ctype`, `width`, `height`) and `frame` is the argument. So the honest peak is **D + 8 × w × h** bytes, not the larger of the two. After the constructor, `embedIntoContext` deflates the colour copy and the alpha copy while the 4 × w × h of them is still held (the deflated output is small for flat pictures, up to about 3 × w × h for noise), which stays under D + 8 × w × h.

Measured in Node 22.23 with the shipped pdf-lib alone (`PngEmbedder.for` then `embedIntoContext`, one process each, maxRSS against a 60 MB start; PNGs of zeros made beforehand):

| PNG | D (data) | D + 8·w·h | pdf-lib peak, above start |
| --- | --- | --- | --- |
| 6,600 × 6,700 RGBA 8-bit | 177 MB | 531 MB (just within) | 512 MB |
| 8,000 × 6,000 RGB 8-bit (48 MP) | 144 MB | 528 MB (within) | 506 MB |
| 4,700 × 4,700 RGBA 16-bit | 177 MB | 353 MB | 341 MB |
| 8,190 × 8,190 RGBA 16-bit | 537 MB | 1,073 MB (within the larger-of rule, over the sum) | 1,028 MB |

The sum matches what is measured. fflate's doubling growth did not show in maxRSS (new buffers are zero-filled and their untouched pages are not resident); a browser may commit them (Risks).

### Which chunks set what pdf-lib allocates (verified)

Read in `@cantoo/pdf-lib` 2.11.1, `cjs/packages/upng/decode.js`, `rgba.js` and `filter.js` (stage 1 round 2, security):

- **IHDR, every time it appears.** `decode` walks every chunk until the first IEND and calls `readIHDR` for each chunk typed `IHDR`, whatever its stated length, overwriting `width`, `height`, `depth`, `ctype` and `interlace`: the last one wins. Every size pdf-lib allocates by follows from those fields (`filterZero`'s `h × bpl`, `readInterlace`, `toRGBA8`'s `4 × w × h`, then the split copies). Our counters read only the IHDR at offset 8 (`pictureWork`, and `walkPng` in `picture.ts`), and `pngForPdf` keeps every IHDR chunk before the first IEND. So a PNG with IHDR 1 × 1, then IHDR 30,000 × 30,000 at 1 bit, is charged about 1 KB, passes `pngDataFits` (judged by the first IHDR) and then makes pdf-lib ask for about 3.6 GB for its RGBA copy alone (about 7.3 GB in all). Closed by decision 8.
- **PLTE and tRNS, repeated:** the last one wins too, but they are copied at their own length (bounded by the file), and every buffer is sized by width, height and depth; a short or long palette changes values read, not sizes allocated. Not counted.
- **IDAT after IEND, or a second IEND:** never reach pdf-lib: `walkPng` stops at the first IEND, `pngForPdf` copies only chunks up to it, and `decode` stops at IEND. `pictureWork` also stops counting at the first IEND.
- **acTL, fcTL, fdAT (frames) and CgBI (raw deflate):** would change what `decode` makes, but `pngForPdf` keeps only IHDR, PLTE, tRNS, IDAT and IEND, so none reaches pdf-lib. hIST (sized by PLTE) is dropped the same way.
- `decode`'s copy of the packed data (`dd`) is sized by the file, and inflating stays bounded by `pngDataFits` once the IHDR it judges by is the only one.

So IHDR is the only chunk a crafted PNG can repeat to change pdf-lib's allocations.

## The threat, measured

Node 22.23, `main` at 6c5783e, Sign PDF's own `inspectPicture` and `run` with the unit tests' tools (qpdf WebAssembly, fflate, the shipped pdf-lib), one forked process per case, peak from `process.resourceUsage().maxRSS`; the PNGs read from disk so making them is not counted; the PDF is `text.pdf`, last page, bottom right.

| Picture | File | Data (D) | Charge (D + 8·w·h) | Read (`inspectPicture`) today | Job (`run`) today |
| --- | --- | --- | --- | --- | --- |
| `bomb.png` (`tests/fixtures/item-pictures/`) | 10.5 MB | 34.4 GB | 68.7 GB | 24.3 s, 190 MB, answered ready (4.29 billion pixels) | killed by the system out of memory at 13.9 GB, about a minute after it started |
| 20,000 × 20,000 RGBA zeros | 1.6 MB | 1.6 GB | 4.8 GB | 3.9 s, 175 MB, ready | a file, after 32.7 s at a 4.76 GB peak |
| 12,000 × 12,000 RGBA zeros | 0.56 MB | 576 MB | 1.73 GB | 1.6 s, 173 MB, ready | a file, after 12.1 s at 1.82 GB |
| 11,000 × 12,000 RGBA zeros | 0.51 MB | 528 MB | 1.58 GB | 1.4 s, 175 MB, ready | a file, after 10.9 s at 1.69 GB |
| 30,000 × 30,000 1-bit grey zeros | 109 KB | 113 MB (within by data alone) | 7.31 GB | not measured (inflates 113 MB) | not measured: pdf-lib asks for about 7.3 GB |

The read is slow but small: it keeps nothing. The job is where memory goes, because pdf-lib decodes every pixel to 8 bytes; a phone tab is ended by the browser far below these peaks, with no message. With this change every row is refused when read, before anything is inflated (item pictures measured `bomb.png` at under 50 ms). The last row is the one a data-only count (item pictures' rule) would have let through.

## Goals / Non-Goals

**Goals:** count Sign PDF's picture before anything is inflated, at read and in the job, as pdf-lib will hold it, against the item pictures' 512 MiB; say so on the page; leave every other tool's behaviour and built files as they are.

**Non-Goals:** a smaller budget for Sign PDF; changing Edit PDF's item pictures' charge (their data-only gap is named for `add-edit-pdf-images`; they only gain decision 8's second-IHDR refusal); changing `pictureOutcome`, `pngDataFits` or Image to PDF's and WebP and TIFF to PDF's readers.

## Decisions

### 1. The counters move into their own file, `src/engines/picture-work.ts`, not into `picture.ts`

`pictureWork` and its private constants move unchanged into `src/engines/picture-work.ts`, with two helpers beside it:

```ts
/** pdf-lib's work for a picture: a JPG 0; a PNG pictureWork(bytes) + 8 × width × height; undefined as pictureWork, or when the sum is not a safe whole number. */
export function pdfLibWork(bytes: Uint8Array): number | undefined
/** A counted work judged against pictureWorkLimit: undefined within it. */
export function workProblem(work: number | undefined): { kind: 'damaged' } | { kind: 'over-budget'; work: number } | undefined
```

`picture-work.ts` imports values only from `src/widget/item-limits.ts` (no imports) and `pngDataSize` from `picture.ts`; no value import from `zlib.ts`, `fflate` or `option-values.ts` (decision 6).

- **Where the pixel charge lives.** `pdfLibWork` sits beside `pictureWork` because it describes pdf-lib, not Sign PDF, and Edit PDF's item pictures will be drawn by pdf-lib too. In this change only Sign PDF calls it. `item-pictures.ts` keeps `pictureWork` for `itemPictureOutcome` (through `workProblem(pictureWork(bytes))`) and for `acceptedItemPictures`' job total, so its charge is unchanged and its tests change only in import lines, apart from decision 8's second-IHDR case.
- **Must-fix for `add-edit-pdf-images`:** item pictures charge their data only, so a 1-bit 30,000 × 30,000 PNG (113 MB of data) is ready for an item today and would ask pdf-lib for about 7.3 GB once Edit PDF draws pictures. That change must move `itemPictureOutcome` and the 2 GiB job total onto `pdfLibWork` before `/edit-pdf` takes pictures, and name the owner's per-picture and job numbers against the new charge. It is not done here because no published page draws item pictures, and changing their measured percentages (the owner's 6 Dec "Keep 512 MB / 2 GB") belongs with that change's own owner questions.
- **Alternative: into `picture.ts`, as entry 57's note suggested.** It could share `picture.ts`'s `u32`, signature and depth table, saving perhaps 150 B of code, but `picture-*.js` is shared by six tools (eleven pages) that never run it: each would fetch about 0.3 to 0.4 KB more after a pick for Sign PDF's sake. A file of its own is inlined into `sign-pdf-*.js` while Sign PDF is its only published importer, so only Sign PDF pays. When `add-edit-pdf-images` makes `item-pictures.ts` a second published importer, `picture-work.ts` will split into a `picture-work-*.js` of its own, one more request on Sign PDF and Edit PDF; that change must name it and add a `loadedLater` entry.
- **The harness build.** In `dist-harness/`, `picture-work.ts` already has two importers (Sign PDF's engine, and the harness engine through `item-pictures.ts`), so the bundler may give it a file of its own there. That is accepted: `check:harness` reads only the published `dist/` (its allowed-script list comes from `scripts/built-files.mjs`), and the harness bundle guard (`scripts/harness-guard.mjs`) refuses harness modules in published bundles, not extra chunks in the harness build. The harness e2e tests compare requests between picks of the same tool, which a split file does not change (fetched at every pick, whatever the picture). Task 4.3 records what the harness build does.
- **Alternative: count inside `pictureOutcome`.** Shortest at the call sites, but it is the same byte cost as above on every `picture-*.js` fetcher, and it would change the picture option's reader that the archived `add-picture-option` and `add-placement-pictures` record as unchanged.
- A duplicated header walk remains (`pictureWork` and `walkPng` both check the header). Folding them would change `picture-*.js` for every picture tool; not worth it in a fix. Named under "Risks".

### 2. The charge: unpacked data plus 8 bytes a pixel, the sum

The owner's 8 Dec decision said "the larger of its unpacked data and 8 bytes a pixel". pdf-lib holds the unpacked data and the 8 bytes a pixel at the same time ("What pdf-lib holds", verified in the source and measured), so the larger understates the peak by up to half: at its edge a 16-bit RGBA 8,190 × 8,190 PNG passes and takes 1,028 MB in pdf-lib alone. Told this, the owner chose on 9 Dec 2026 ("Count the sum") to charge `pictureWork(bytes) + 8 × w × h` against 512 MiB; this change charges that. It lowers where PNGs are turned away: from about 44.7 million pixels for 8-bit RGBA (12 bytes a pixel), 48.8 million for 8-bit RGB (11), 59.6 million for 8-bit grey (9), 66 million at 1 bit (about 8.1), 33.5 million for 16-bit RGBA (16), against about 67 million for every kind under the larger. A 48 MP 8-bit RGB PNG (8,000 × 6,000, charge 528,007,024) still signs; a 48 MP PNG with transparency does not. The owner was shown these figures (owner question 2, answered).

- fflate's doubling growth while unzipping could hold up to about 3 × D for a moment; it is not charged, because it did not show in Node (untouched pages are not resident) and adding it would turn away 16-bit pictures far below the owner's number. Named under "Risks".
- A JPG counts 0, as for item pictures: `JpegEmbedder` copies the data and never decodes it.

### 3. Read: `over-budget` comes back as the item pictures' outcome

Sign PDF's `inspectPicture` becomes: rule check (unchanged), then `workProblem(pdfLibWork(bytes))`; a problem is returned as it is; else `pictureOutcome` as today. The `over-budget` outcome already exists in `PictureOutcome` and the worker's message guard already accepts it (`work` a safe whole number past `pictureWorkLimit`; the sum for `bomb.png`, 68,717,446,159, is safe), so `src/engines/types.ts`, `src/workers/messages.ts`, `worker-core.ts` and `client.ts` do not change. `fflate` is still asked for on every read, before counting, so the files fetched stay the same for every picture (`add-uniform-requests`).

### 4. Job: count before `acceptedPicture`, refuse as `picture-refused`

In `chosenSignature`, for `source: 'picture'`: when `options.picture` is bytes, `workProblem(pdfLibWork(bytes))` runs first; any problem throws `PictureRefused` before `acceptedPicture`, before `pictureParts` (so `PngEmbedder.for` is never reached) and before `plainCopy`. Non-bytes still go to `acceptedPicture`, which refuses them as today.

- `picture-refused` fits: the engine refuses the picture it was sent, and the page's sentence for it ("The picture could not be used. Choose another picture.") is right, and its "Go back to your file" keeps the picture named. Only a crafted message reaches it, as the page holds the main button.
- Not `over-budget` (the failure kind): its sentence speaks of "these files" and converting fewer at a time (WebP and TIFF to PDF's job budget). Not `picture-too-large`: that names the picture's file size against the new file's size budget, a different cause.

### 5. Page: a status of its own, words from the registry, the file's size

- `PictureStatus` gains `'over-budget'`; `picture-read` keeps an `over-budget` answer as that status (no `work` kept). `HoldKind` gains it. Everything that treats a non-ready, non-reading picture (holds, `picturePicked`, re-reads, Cancel, "Choose another file", "Start again") already works on any other status.
- `pictureSentence` gains `case 'over-budget': return \`${entry.name} (${formatSize(entry.size)}) ${option.overBudgetSentence}\``. The file's size comes from `PictureEntry.size`, which the field already shows, through `format.ts`'s `formatSize`, already in the workspace chunk; this answers `SPEC.md` "Too large" ("the limit, the file's size, and what to try"). The work claimed is not named: for a crafted file it is meaningless (68.7 GB for `bomb.png`), and it would need the work in state.
- `PictureOption` gains a required `overBudgetSentence` (the registry test refuses an empty one and ties its "512 MB" to `pictureWorkLimit`, decision 7), so the words are in Sign PDF's page props, not in the workspace's chunk: the `check-worker` rule keeping "would take too much work to unpack" out of the workspace's chunk stays. The registry key shares its name with `failures.ts`'s `overBudgetSentence` constant (the failure kind's words); they never meet in one file, and the registry field's comment says which is which.
- Sign PDF's words (draft, for the owner's page text review): `overBudgetSentence: "would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels."` It follows the item pictures' sentence, with Sign PDF's own advice. "Unpack" is kept to match Edit PDF's words (owner question 1).
- Sign PDF's picture hint (draft): "A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large. A very large PNG may be turned away. A picture with a see-through background works best." "Still works" goes, as a picture over 16 million pixels may now be refused; the threshold is not given as a number because it depends on the PNG's kind (owner question 3).

### 6. `check-worker.mjs`

- Drop `sign-pdf-*.js` from the files that must not hold `over-budget`, and add the positive check that it does; `picture-*.js` and `images-to-pdf-*.js` keep that rule.
- New: a marker unique to `pictureWork`, its packed-data bound as minified (`/8192)+4096`, confirmed in task 4.2 to be in no built file on `main`), must be found in `sign-pdf-*.js` and in no other published built file, `picture-*.js`, `images-to-pdf-*.js` and the worker included; this proves the moved code stays out of the shared files, independently of the `over-budget` string.
- New: only `sign-pdf` and `item-pictures.ts` import `picture-work.ts` (`importersOf`, as for `picture-pages.ts`), and `picture.ts` never imports it.
- New: `picture-work.ts` makes no value import from `zlib`, `fflate` or `option-values` (type imports allowed), so it never pulls those into Sign PDF's or a later importer's chunk graph. The rule on `item-pictures.ts` importing only types from `option-values.ts` stays.

### 7. Registry test

A registry test reads the "N MB" in every picture option's `overBudgetSentence` and requires N × 1,048,576 to equal `pictureWorkLimit`, so the words cannot drift from the number; it fails when either is changed alone.

### 8. A second IHDR is damaged

After the move (decision 1), `pictureWork` in `picture-work.ts` refuses any chunk typed `IHDR` after the first, whatever its length, as damaged (`undefined`), in its existing chunk-header walk up to the first IEND: one comparison per chunk, nothing read beyond the chunk headers it already reads. An IHDR after the first IEND is not looked at, as nothing after it reaches pdf-lib. Since `pdfLibWork` builds on `pictureWork`, Sign PDF's read answers `damaged` and its job throws `PictureRefused` before `acceptedPicture`, `pngForPdf` or `PngEmbedder.for`.

- **It also closes the hole for item pictures**, which share `pictureWork` (`itemPictureOutcome` and `acceptedItemPictures`): today a two-IHDR PNG is charged by its first IHDR there too. Item pictures are harness-only (no published page draws them), so no published behaviour changes beyond Sign PDF's; `item-pictures.test.ts` gains the same two-IHDR case.
- **Alternative: make `pngForPdf` keep only the first IHDR.** That would protect every pdf-lib caller, but `picture.ts` is in `picture-*.js`, fetched by six tools (eleven pages) after a pick: the change adds code bytes past this design's 20 B stop for that file and changes Image to PDF's and WebP and TIFF to PDF's engines' behaviour, out of scope here (Non-Goals). `picture.ts` is left alone.
- **What stays open:** Image to PDF and WebP and TIFF to PDF hand PNGs to pdf-lib through `pngDataFits` and `pngForPdf` (`picture-pages.ts`), which judge by the first IHDR. They have no work budget (owner, 21 Nov 2026, notice not refusal), so an honest very large PNG already reaches pdf-lib there; a two-IHDR PNG additionally gets no large-picture notice. Named for a later change to `picture.ts` (refuse a second IHDR in `walkPng`), with its own weight figures for the six tools.

## Page weight and WebAssembly

No WebAssembly change: qpdf is fetched when the PDF is picked, as today; the picture read uses fflate only. No new published built file. Estimates, to be measured in task 5.1 against `main`:

| File | Who fetches it | Change |
| --- | --- | --- |
| `sign-pdf-*.js` | Sign PDF, at the pick and the job | +0.5 to 0.7 KB gzip (`pictureWork`, `pdfLibWork`, `workProblem`, two calls) |
| `ToolWorkspace-*.js` | every tool, after a pick | under +0.1 KB (one case, one status, the size phrase) |
| `/sign-pdf` page | before a pick | about +0.1 KB gzip (the sentence in props; the hint changes length by a few bytes) |
| `tool.worker-*.js` | every tool, after a pick | `pictureWorkLimit` lives here today (through `messages.ts`); the engine's import may add one export name (a few bytes) and so change the worker's name hash, which renames every file that imports it in name only |
| `picture-*.js` | six picture-reading tools | at most one added export name for `pngDataSize` (a few bytes), which `picture-work.ts` imports |
| `images-to-pdf-*.js`, `webp-tiff-to-pdf-*.js`, the compress and Extract images engines | | unchanged apart from import names |

A stop: if the workspace chunk grows by more than 0.2 KB, `picture-*.js` or `tool.worker-*.js` by more than 20 B, or any other file changes beyond import and export names, stop and say why before going on.

## Threats considered

- **A crafted PNG (data bomb, lying header):** counted from its header before anything is inflated, at read and in the job; over 512 MiB of data plus 8 bytes a pixel refused; packed data longer than any encoder writes is damaged; a header PNG does not allow is damaged. Every read is bounds-checked and the chunk walk capped at 100,000.
- **A low-depth PNG with many pixels** (1-bit, few bits a pixel, small data): charged 8 bytes a pixel, so refused at read and in the job before `PngEmbedder.for`; a 1-bit 30,000 × 30,000 PNG of zeros (109 KB) is charged 7.31 GB.
- **A PNG with a second IHDR** (charged by the first, decoded by pdf-lib at the last): damaged at read and refused in the job before pdf-lib (decision 8); the same for item pictures. Image to PDF and WebP and TIFF to PDF keep the gap (decision 8, named).
- **A crafted JPG:** counts 0. pdf-lib copies JPG data into the file as it is and never decodes it; `jpegForPdf` walks segments in time linear in the file (65,536 segments at most). Unchanged.
- **A crafted run message** (a picture the page would have refused): the engine counts again and throws `PictureRefused` before reading the PDF or reaching pdf-lib.
- **A malicious PDF, an oversized PDF, a hostile file name:** unchanged; the name is shown as React text in the sentence, never run.
- **No upload:** nothing new leaves the page; the no-upload test adds `bomb.png`.

## Risks / Trade-offs

- **A picture within the budget still takes memory in the job:** pdf-lib's decode at the bound measured about 512 MB above its start in Node; with the read, qpdf and the drawing step a whole job is estimated at about 0.7 GB in Node, under the 1.19 GB ceiling earlier changes judged against (task 2.6 measures it). On a phone that can still end a tab with no message. → The existing notice over 8 MB or 16 million pixels warns; the owner chose the sum (owner question 2).
- **fflate's growth while unzipping** could commit up to about 3 × D for a moment in a browser that does not leave zero pages untouched; not charged (decision 2). → Task 2.6 records Chromium's peak for the 6,600 × 6,700 RGBA PNG at the bound.
- **Two shapes within the budget whose memory differs from the zero-filled PNGs measured above.** A 16-bit RGBA PNG at the limit (about 5,790 × 5,790, data about 268 MB): fflate's doubling growth while unzipping may hold 2 to 3 times the data for a moment. An incompressible RGBA PNG at the limit (about 44.7 million pixels, a file of about 179 MB): the file, `pngForPdf`'s copy and UPNG's copy of the packed data (`dd`) are each file-sized beside pdf-lib's own part (about 0.9 GB in all); this grows with the file's size, which the visitor sent, so it is not an amplification path. → Measured in Node under "As built".
- **PNGs turned away below the 67 million pixels first quoted to the owner** (decision 2). → The owner chose the sum on 9 Dec 2026 with these figures (owner question 2).
- **Image to PDF and WebP and TIFF to PDF still let a second IHDR reach pdf-lib, without the large-picture notice** (decision 8). → Named for a later `picture.ts` change; those tools already let an honest very large PNG reach pdf-lib.
- **Two header walks** (`pictureWork` and `walkPng`) could disagree on a crafted header. → `pictureWork` is the stricter of the two on every field it checks (the item pictures' tests pin it); a picture both accept is read by `pictureOutcome` exactly as today; a unit test checks that every picture fixture and the crafted headers give the same outcome as before or a refusal, never a new `ready`.
- **A picture near the budget is read slowly** (`pngDataFits` inflates its data, at most about 177 MB now for a picture within the sum). → Faster than before; named.
- **The split of `picture-work.ts` once Edit PDF draws pictures, and item pictures' data-only charge.** → Named in decision 1 for `add-edit-pdf-images`, as a must-fix.

## Owner questions (defaults used)

The same list as proposal.md, "Owner questions".

1. **The sentence:** "bomb.png (10.0 MB) would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels." It names the file's size, not the work claimed. "Unpack" may be unfamiliar to some visitors; it is kept to match Edit PDF's item-picture sentence. Default: as drafted.
2. **The charge is the sum, not the larger:** answered by the owner on 9 Dec 2026 ("Count the sum"). pdf-lib holds the unpacked data and 8 bytes a pixel at once, so the change charges the sum against 512 MiB (decision 2). PNGs are turned away from about 34 to 66 million pixels by kind instead of about 67 million: a 48 MP 8-bit PNG without transparency still signs, a 48 MP PNG with transparency does not, and `huge.png` (256 MP) is refused either way. Within the budget pdf-lib's decode peaks about 0.5 GB above its start (a job about 0.7 GB, estimated); under the larger-of rule a 16-bit 8,190 × 8,190 PNG would pass at 1,028 MB for pdf-lib alone, so a job could pass the 1.19 GB Node ceiling, as `main` already does today for any large PNG. Settled: the sum.
3. **The hint:** drop "still works", and add "A very large PNG may be turned away."? Default: as drafted.
4. **Large signature pictures at job time** (existing question): the `picture-too-large` stop is unchanged. Default: keep.
5. **Item pictures, question 8** ("Sign PDF's picture budget with the launch security fixes or after?"): answered by the 7 Dec decision; this change is it.

## Open Questions

None that change the specs, the approach or the tasks.

## As built

### Failing first (tasks 2.1 and 2.4, on the code before the change)

- `bomb.png`: read answered `ready` (4,294,836,225 pixels) after about 24 s; the test timed out at 30 s with the job still inflating (`PngEmbedder.for` was a refusing stand-in, so nothing was decoded).
- 12,000 × 12,000 RGBA zeros: read `ready` (144,000,000 pixels). 1-bit 30,000 × 30,000 zeros: read `ready` (900,000,000 pixels).
- Two IHDRs (1 × 1, then 30,000 × 30,000 at 1 bit): `pictureWork` charged 1,026 bytes and Sign PDF's read answered `ready`, 1 pixel; the item-picture test failed the same way with the check removed.
- Each check removed by hand afterwards fails its tests: the second-IHDR line (Sign PDF and item-picture tests), the pixel term in `pdfLibWork` (10 tests), the read's count in `inspectPicture` and the job's count in `chosenSignature` (4 tests each).
- Registry: Sign PDF's `overBudgetSentence` emptied, its "512" changed alone, or `pictureWorkLimit` changed alone, each fails (8, 8 and 11 tests).

### Outcomes (task 2.5)

Every PDF fixture loop in `sign-pdf.test.ts` passes unchanged (58 tests). Pictures read for Sign PDF, against `main` (e18200e): of 39 pictures in `tests/fixtures/pictures/` only `huge.png` changed, `ready` 256,000,000 pixels → `over-budget` 2,304,017,024; every other one gives exactly its old outcome (the table is in the test). In `tests/fixtures/item-pictures/`, `bomb.png` changed, `ready` 4,294,836,225 pixels → `over-budget` 68,717,446,159 (the threat this change closes); `narrow.png` unchanged (`ready`, 20,000).

### Memory and time (task 2.6)

Node 22.23, one forked Vitest process per case, Sign PDF's `inspectPicture` then whole `run` on `text.pdf`, two runs each: 6,600 × 6,700 RGBA zeros (charge 530,647,724) 3.9–4.0 s, maxRSS 0.69–0.70 GB (from 0.10 GB at start); 8,000 × 6,000 RGB zeros (528,007,024) 3.5 s, 0.65–0.66 GB. Under the 1.19 GB ceiling. Chromium through the page (preview build, sum of Chromium processes' RSS polled every 50 ms during the job): RGBA +600 and +606 MB in 5.4 s; RGB +470 and +356 MB in 4.4 s. Every threat picture is refused at read in under 50 ms in Node with no inflater made, and by the job in under 1 s before qpdf or pdf-lib (tests).

Stage 2 follow-up, the two shapes named under Risks (Node, same method, one forked process each, two runs for the first): a 16-bit RGBA 5,790 × 5,790 PNG of zeros (charge 536,392,414, just within; 262 KB file) reads ready in 0.7 s and signs in 4.7–4.8 s at 0.69 GB maxRSS (from 0.10 GB), no higher than the 8-bit shapes; an incompressible RGBA 6,680 × 6,690 PNG (charge 536,278,114, a 179 MB file of random rows in stored blocks) reads ready in 3.1 s, and the job ends after 15.7 s with `PictureTooLarge` on `text.pdf` (its packed picture alone passes the small file's size budget) at 1.01 GB maxRSS (0.44 GB after the file was read into the process), under the 1.19 GB ceiling. Found on the way, not changed: a PNG written with one stored block per row (5 bytes a row) can go past `pictureWork`'s packed-data bound (size + 1/8,192 + 4 KiB) and be called damaged; the bound is item pictures' unchanged rule, and ordinary encoders do not write such files.

### Build (tasks 4.2, 4.3, 5.1)

- The marker `/8192)+4096` was in no built file of `main`'s build; it is now only in `sign-pdf-*.js`. `check:worker` fails as planned when `picture.ts` imports `picture-work.ts`, when `picture-work.ts` imports a value from `option-values`, when the count is removed from Sign PDF's engine (rebuilt), and when `pictureWork` is copied into `picture.ts` and used (rebuilt).
- Harness build: `picture-work.ts` became a file of its own, `picture-work-[hash].js` (two importers there), as decision 1 expected.
- Gzip -9, against `main`'s build: `sign-pdf-*.js` 2,987 → 3,538 B (+551); `ToolWorkspace-*.js` 39,570 → 39,590 B (+20); `picture-*.js` 4,102 → 4,106 B (+4, one export name); `tool.worker-*.js` 8,732 → 8,745 B (+13, one added export name, 16 → 17); `/sign-pdf` HTML 6,303 → 6,390 B; `weigh`: `/sign-pdf` 81.1 → 81.2 KB (heaviest page), most fetched after a pick 2,128.6 → 2,129.1 KB, 70 built files as before. Every other built file differs only in import and export names (checked by normalising hashes and reading each difference). Within the design's stop.

### Departures

- Task 2.4's `photo.jpg` is made in the test (6,000 × 4,000 JPG at quality 92, over 8 MB); there is no such fixture.
- No test mapped an option picture's `over-budget` answer to `damaged` before (task 4.1); the state test's loop over problem outcomes was extended with `over-budget` instead.
- Task 6.1 (review panel, stage 2) is left to the caller.

### Checks (task 5.5)

Lint and type check (0 errors) pass; all 131 unit files pass run one at a time with `--maxWorkers=2` (4,304 tests); build, `weigh`, `check:worker`, `check:base`, `check:csp`, `check:seo`, `check:harness` (after `build:harness`) and `openspec validate --all --strict` (35 passed) pass. Full e2e (`E2E_PORT=4393`, `HARNESS_PORT=4395`): 1,635 passed, 2 skipped, 2 failed, 21 not run. The two failures are `site.spec.ts` "canonical tags" at both widths, which compares the canonical (`http://localhost:4321/`, the default `SITE_ORIGIN`) with the address served (port 4393, as this environment does not allow 4321). Rebuilt with `SITE_ORIGIN=http://localhost:4393`, both pass. The 21 not run are the performance project, held back by that dependency failure; run alone (`--project=performance --no-deps`) all 21 pass. The harness specs, `placement-pictures.spec.ts` included, pass.
