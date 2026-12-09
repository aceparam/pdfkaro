# Design

## Context

See proposal.md, "Why". Today:

- Sign PDF's `inspectPicture` (`src/engines/tools/sign-pdf.ts`) returns `pictureOutcome(bytes, rule, fflate)` from `src/engines/picture.ts`. For a PNG that runs `pngDataFits`, which inflates the whole image data in 1 KB pieces, keeping nothing, up to the size the header claims plus 1 KB. The header may claim up to 2^31 − 1 pixels a side, so the inflate is bounded only by the packed data's length and by what it unpacks to.
- In the job, `chosenSignature` calls `acceptedPicture`, which runs `pictureOutcome` again, then `pictureParts` hands the PNG to pdf-lib's `PngEmbedder`, which decodes every pixel into memory and splits out the alpha channel.
- The page turns an `over-budget` answer for a picture option into `damaged` (`picture-read` in `src/widget/state.ts`), because only item pictures were counted.
- `pictureWork(bytes)` in `src/engines/item-pictures.ts` counts a picture's unpacking work from its header alone (signature, IHDR, sides, colour type and depth, compression, filter, interlace; chunk headers walked to IEND, at most 100,000; packed IDAT data at most its size + 1/8,192 + 4 KiB), in time linear in the number of chunks and with nothing inflated. A JPG counts 0. `item-pictures.ts` is imported only by the harness engine in the published code, so no published page fetches it.
- `pictureOutcome` and `acceptedPicture` are called only by Sign PDF and `item-pictures.ts`. `picture.ts` is in `picture-*.js`, which Image to PDF, Sign PDF, WebP and TIFF to PDF, Compress PDF, Compress to a target size and Extract images all fetch after a pick.
- `scripts/check-worker.mjs` refuses the string `over-budget` in `picture-*.js`, `sign-pdf-*.js` and `images-to-pdf-*.js`, and the words "would take too much work to unpack" in the workspace's chunk.

## The threat, measured

Node 22.23, `main` at 6c5783e, Sign PDF's own `inspectPicture` and `run` with the unit tests' tools (qpdf WebAssembly, fflate, the shipped pdf-lib), one forked process per case, peak from `process.resourceUsage().maxRSS`; the PNGs read from disk so making them is not counted; the PDF is `text.pdf`, last page, bottom right.

| Picture | File | Claimed picture data | Read (`inspectPicture`) | Job (`run`) |
| --- | --- | --- | --- | --- |
| `bomb.png` (`tests/fixtures/item-pictures/`) | 10.5 MB | 34.4 GB | 24.3 s, 190 MB, answered ready (4.29 billion pixels) | killed by the system out of memory at 13.9 GB, about a minute after it started |
| 20,000 × 20,000 RGBA zeros | 1.6 MB | 1.6 GB | 3.9 s, 175 MB, ready | a file, after 32.7 s at a 4.76 GB peak |
| 12,000 × 12,000 RGBA zeros | 0.56 MB | 576 MB (just over the budget) | 1.6 s, 173 MB, ready | a file, after 12.1 s at 1.82 GB |
| 11,000 × 12,000 RGBA zeros | 0.51 MB | 528 MB (just within) | 1.4 s, 175 MB, ready | a file, after 10.9 s at 1.69 GB |

The read is slow but small: it keeps nothing. The job is where memory goes, because pdf-lib decodes every pixel; a phone tab is ended by the browser far below these peaks, with no message. With the budget, the first three are refused when read, before anything is inflated (item pictures measured `bomb.png` at under 50 ms); the fourth still signs, as every picture within the budget does (see "Risks").

## Goals / Non-Goals

**Goals:** count Sign PDF's picture before anything is inflated, at read and in the job, with exactly the item pictures' rules and number; say so on the page; leave every other tool's built files as they are.

**Non-Goals:** a smaller budget for Sign PDF; limiting the memory a picture within the budget takes in the job; changing `pictureOutcome`, `pngDataFits` or Image to PDF's and WebP and TIFF to PDF's readers.

## Decisions

### 1. The counter moves into its own file, `src/engines/picture-work.ts`, not into `picture.ts`

`pictureWork` and its private constants move unchanged into `src/engines/picture-work.ts`, with one helper beside it:

```ts
export function workProblem(bytes: Uint8Array): { kind: 'damaged' } | { kind: 'over-budget'; work: number } | undefined
```

`undefined` means within the budget; a header `pictureWork` cannot count is damaged; past `pictureWorkLimit` is over the budget. It imports values only from `src/widget/item-limits.ts` (no imports) and `pngDataSize` from `picture.ts`. `item-pictures.ts` imports `pictureWork` and `workProblem` from it (`itemPictureOutcome` uses `workProblem`; `acceptedItemPictures` keeps its job-total loop on `pictureWork`), so its behaviour is unchanged and its tests change only in import lines.

- **Alternative: into `picture.ts`, as entry 57's note suggested.** It could share `picture.ts`'s `u32`, signature and depth table, saving perhaps 150 B of code, but `picture-*.js` is shared by six tools (eleven pages) that never run it: each would fetch about 0.3 to 0.4 KB more after a pick for Sign PDF's sake. A file of its own is inlined into `sign-pdf-*.js` while Sign PDF is its only published importer, so only Sign PDF pays. When `add-edit-pdf-images` makes `item-pictures.ts` a second published importer, `picture-work.ts` will split into a `picture-work-*.js` of its own, one more request on Sign PDF and Edit PDF; that change must name it.
- **Alternative: count inside `pictureOutcome`.** Shortest at the call sites (Sign PDF would change no line), but it is the same byte cost as above on every `picture-*.js` fetcher, and it would change the picture option's reader that the archived `add-picture-option` and `add-placement-pictures` record as unchanged.
- A duplicated header walk remains (`pictureWork` and `walkPng` both check the header). Folding them would change `picture-*.js` for every picture tool; not worth it in a fix. Named under "Risks".

### 2. Read: `over-budget` comes back as the item pictures' outcome

Sign PDF's `inspectPicture` becomes: rule check (unchanged), then `workProblem(bytes)`; a problem is returned as it is; else `pictureOutcome` as today. The `over-budget` outcome already exists in `PictureOutcome` and the worker's message guard already accepts it (`work` a safe whole number past `pictureWorkLimit`), so `src/engines/types.ts`, `src/workers/messages.ts`, `worker-core.ts` and `client.ts` do not change. `fflate` is still asked for on every read, before counting, so the files fetched stay the same for every picture (`add-uniform-requests`).

### 3. Job: count before `acceptedPicture`, refuse as `picture-refused`

In `chosenSignature`, for `source: 'picture'`: when `options.picture` is bytes, `workProblem` runs first; any problem throws `PictureRefused` before `acceptedPicture` and before `plainCopy`. Non-bytes still go to `acceptedPicture`, which refuses them as today.

- `picture-refused` fits: the engine refuses the picture it was sent, and the page's sentence for it ("The picture could not be used. Choose another picture.") is right, and its "Go back to your file" keeps the picture named. Only a crafted message reaches it, as the page holds the main button.
- Not `over-budget` (the failure kind): its sentence speaks of "these files" and converting fewer at a time (WebP and TIFF to PDF's job budget). Not `picture-too-large`: that names the picture's file size against the new file's size budget, a different cause.

### 4. Page: a status of its own, words from the registry

- `PictureStatus` gains `'over-budget'`; `picture-read` keeps an `over-budget` answer as that status (no `work` kept: the sentence does not name it, decision 5). `HoldKind` gains it. Everything that treats a non-ready, non-reading picture (holds, `picturePicked`, re-reads, Cancel, "Choose another file", "Start again") already works on any other status.
- `pictureSentence` gains `case 'over-budget': return \`${entry.name} ${option.overBudgetSentence}\``. `PictureOption` gains a required `overBudgetSentence` (the registry test refuses an empty one), so the words are in Sign PDF's page props, not in the workspace's chunk: the `check-worker` rule keeping "would take too much work to unpack" out of the workspace's chunk stays as it is, and other tools fetch only the few bytes of the new case.
- Sign PDF's words (draft, for the owner's page text review): `overBudgetSentence: "would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a smaller copy."` It follows the item pictures' sentence, with Sign PDF's own advice (`tooLargeAdvice`).

### 5. The sentence does not name the claimed work

The item pictures' sentence names it ("(34.4 GB, more than…)"). For a picture option it would need the work in state and a size phrase built in the workspace's chunk. For a crafted file the figure is meaningless, and for an honest one just over the budget the limit and the advice say what to do. Owner question 1.

### 6. `check-worker.mjs`

- Drop `sign-pdf-*.js` from the files that must not hold `over-budget`, and add the positive check that it does (so the read-time budget is found in the built engine); `picture-*.js` and `images-to-pdf-*.js` keep the rule, proving decision 1.
- New: only `sign-pdf` and `item-pictures.ts` import `picture-work.ts` (`importersOf`, as for `picture-pages.ts`), and `picture.ts` never imports it.
- The rule on `item-pictures.ts` importing only types from `option-values.ts` stays, and applies to `picture-work.ts` too.

## Page weight and WebAssembly

No WebAssembly change: qpdf is fetched when the PDF is picked, as today; the picture read uses fflate only. No new built file. Estimates, to be measured in task 5.1 against `main`:

| File | Who fetches it | Change |
| --- | --- | --- |
| `sign-pdf-*.js` | Sign PDF, at the pick and the job | +0.4 to 0.6 KB gzip (`pictureWork`, `workProblem`, two calls) |
| `ToolWorkspace-*.js` | every tool, after a pick | under +0.1 KB (one case, one status) |
| `/sign-pdf` page | before a pick | about +0.1 KB gzip (the sentence in props) |
| `picture-*.js` | six picture-reading tools | at most one added export name for `pngDataSize` (a few bytes), which `picture-work.ts` imports |
| `images-to-pdf-*.js`, `webp-tiff-to-pdf-*.js`, the compress and Extract images engines, the worker | | unchanged apart from import names |

A stop: if the workspace chunk grows by more than 0.2 KB, `picture-*.js` by more than 20 B, or any other file changes beyond import names, stop and say why before going on.

## Threats considered

- **A crafted PNG (data bomb, lying header):** counted from its header before anything is inflated, at read and in the job; over 512 MiB refused; packed data longer than any encoder writes is damaged; a header PNG does not allow is damaged. Every read is bounds-checked and the chunk walk capped at 100,000.
- **A crafted JPG:** counts 0. pdf-lib copies JPG data into the file as it is and never decodes it; `jpegForPdf` walks segments in time linear in the file (65,536 segments at most). Unchanged.
- **A crafted run message** (a picture the page would have refused): the engine counts again and throws `PictureRefused` before reading the PDF.
- **A malicious PDF, an oversized PDF, a hostile file name:** unchanged; the name is shown as React text in the sentence, never run.
- **No upload:** nothing new leaves the page; the no-upload test adds `bomb.png`.

## Risks / Trade-offs

- **A picture within the budget still takes much memory in the job** (528 MB of picture data: 1.69 GB peak in Node; Chromium likely similar) and can end a phone's tab with no message. → The existing notice over 8 MB or 16 million pixels already warns; the budget is the owner's 7 Dec number, the same as item pictures. Recorded, owner question 2.
- **Two header walks** (`pictureWork` and `walkPng`) could disagree on a crafted header. → `pictureWork` is the stricter of the two on every field it checks (the item pictures' tests pin it); a picture both accept is read by `pictureOutcome` exactly as today; a unit test checks every picture fixture and the crafted headers give the same outcome as before or a refusal, never a new `ready`.
- **A picture at the budget is read slowly** (`pngDataFits` inflates up to 512 MiB: about 25 s in Chromium for item pictures). The Sign PDF page has one picture, so only that read waits; thumbnails wait too, as today. → Unchanged; named.
- **The split of `picture-work.ts` once Edit PDF draws pictures.** → Named in decision 1 for `add-edit-pdf-images`.

## Owner questions (defaults used)

1. **The sentence:** "bomb.png would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a smaller copy." Keep these words, without the claimed size (decision 5)? Default: as drafted.
2. **Memory within the budget:** a signature picture just within 512 MiB of picture data peaks at about 1.7 GB in a Node job. Keep the 7 Dec number for Sign PDF as for item pictures? Default: keep.
3. **Large signature pictures at job time** (existing question): the `picture-too-large` stop is unchanged. Default: keep.

## Open Questions

None that change the specs, the approach or the tasks.
