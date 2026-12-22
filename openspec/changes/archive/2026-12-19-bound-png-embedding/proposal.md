# Proposal

## Why

`bound-fflate-packing` (CLAUDE.md entry 70) left one packer of visitors' data unbounded, and it still blocks launch: **pdf-lib's PNG embedding.** Every PNG that becomes part of a PDF goes through `@cantoo/pdf-lib` 2.11.1:

1. `PngEmbedder.for` decodes it with UPNG (fflate `unzlibSync`, unfilter, `toRGBA8`). Every PNG becomes 8-bit RGB, plus an alpha channel when any pixel is see-through.
2. `embedIntoContext` packs both with `context.flateStream`, which is fflate `zlibSync` at its default level 6, at once and with no bound of ours.

The callers:

| Caller | Tool | Published | Bound today |
| --- | --- | --- | --- |
| `addPicturePage` (`picture-pages.ts:77-79`, `doc.embedPng`) | Image to PDF (`/jpg-to-pdf`, `/png-to-pdf`, `/image-to-pdf`) | yes | none: no work budget, only the 50 MP notice |
| the same, for JPG and PNG inputs | WebP and TIFF to PDF | held | none: its 2 GiB work budget charges WebP and TIFF only |
| `pictureParts` (`sign-pdf.ts:252-254`, `PngEmbedder.for` then `embedIntoContext`) | Sign PDF | yes | `pdfLibWork` ≤ 512 MiB a picture (entry 60), counting memory, not packing time |
| item pictures (`item-pictures.ts`) | the harness only; Edit PDF's pictures later | no | reading only: nothing is embedded yet |

### Measured in Node 22, this machine

Each row is one PNG, all 8-bit unless named. "Out" is what pdf-lib packs: RGB plus alpha.

| PNG (pixels) | File | Out | pdf-lib decode | pdf-lib pack (level 6) | Level 1, same data |
| --- | --- | --- | --- | --- | --- |
| RGB, identical rows of random 0 and 255 (6,000²) | 120 KB | 103 MiB | 0.88 s | 20.5 s (199 ms/MiB) | 2.1 s (20 ms/MiB) |
| RGBA, identical rows of random 0 and 255 (6,000²) | 153 KB | 137 MiB | 0.90 s | 27.4 s (199 ms/MiB) | 2.8 s (20.5) |
| grey, identical rows of random 0 and 255 (6,000²) | 48 KB | 103 MiB | 0.57 s | 8.7 s (84) | 1.5 s (14) |
| 1-bit palette with `tRNS`, random (4,000²) | 1.9 MB | 61 MiB | 0.19 s | 6.9 s (113) | 0.95 s (15.5) |
| grey zeros (6,000², like `huge.png`) | 34 KB | 103 MiB | 0.58 s | 0.57 s (5.5) | 0.72 s (7) |
| photo-like RGB (4,000 × 3,000) | 32 MB | 34 MiB | 0.57 s | 0.96 s (28) | 0.95 s (28) |
| flat screenshot-like RGBA, opaque (2,560 × 1,440) | 36 KB | 10.5 MiB | 0.13 s | 0.11 s | 0.10 s |

The whole Image to PDF job on `main` (`run` in Vitest, one picture each):

- RGB rows file (120 KB): 19.9 s.
- RGBA rows file (153 KB): 25.5 s.
- The zeros file of the same size: 1.5 s.

So two such pictures, about 270 KB in all, pass 45 s. This matches entry 70's 261 KB file at 14.5 s.

Three more findings shape the fix:

- **Level 1 does not fit ordinary screenshots.** Packing a flat RGBA screenshot's colour at level 1 gives 246 KB against level 6's 33 KB. A PNG row filter before level 1 does not close the gap: Sub gives 196 KB, Up 271 KB, Paeth 369 KB. For photos and scans the levels are within a few percent of each other.
- **Plain PNGs need no packing at all.** A PNG without alpha or `tRNS`, not interlaced, at 8 bits or fewer is already a valid PDF image stream: its IDAT data is zlib, and its row filters are PDF's PNG predictors (`/Predictor 15`). Passing those bytes through costs only the checks: about 2.5 to 7 ms per MiB through the browser's strict decompressor, against pdf-lib's 0.3 to 21 s.
- **A bound on level alone does not bound time.** Decoding and level-1 packing still run at about 27 to 45 ms per MiB of output. A PNG can unpack about 1,000 times its packed size, and 32 times more again at 1 bit with `tRNS`. So a job also needs a bound on how much it decodes and packs, as `bound-fflate-packing` gave every other tool.

This keeps `SPEC.md` "Definition of done, Each tool" ("Progress is visible and Cancel works") true on crafted pictures, as the two packing changes did. That a small crafted file must not make a job run for minutes is the agent's reading of entry 68's blocker, not words in `SPEC.md`. It is a shared fix, not a tool, so it has no catalogue position.

## What Changes

- **One shared step turns a PNG into a PDF image** (`src/engines/png-image.ts`, re-exported by `picture.ts`, so it is built into `picture-*.js`). No engine calls `embedPng`. Only this step calls `PngEmbedder`. Two paths:
  - **Passed through.** A PNG that is not interlaced, has colour type 0, 2 or 3, a depth of 8 or less and no `tRNS` keeps its own IDAT data, byte for byte, as `/FlateDecode` with `/DecodeParms << /Predictor 15 … >>`. Grey stays `/DeviceGray`. A palette becomes `/Indexed`, padded to 2^depth entries so a pixel past the palette draws black, as pdf-lib draws it today. It qualifies only when:
    - the browser's own strict decompressor (the existing `inflateStream` key, which fetches nothing) unpacks the data to exactly the size its header gives;
    - every row starts with a filter type from 0 to 4;
    - the stream's Adler-32 equals its last four bytes;
    - its zlib header is plain: deflate, a window of 32 KB or less, no preset dictionary.

    Any doubt sends the PNG to the decode path. Nothing is decoded or packed on this path.
  - **Decoded.** Alpha, `tRNS`, interlacing, 16 bits, or any doubt: pdf-lib's own decoder, as today, so every pixel is as today. Packing:
    - by pdf-lib's own level-6 packing, unchanged, while the job's **pdf-lib packing budget** (16 MiB of colour and alpha a job, whole pictures only) holds the whole picture, so ordinary jobs give the same bytes as today;
    - past it, by our `ZlibWriter` at level 1, into the same dictionaries pdf-lib writes.
- **A job-wide picture work budget, counted from headers before anything is inflated or decoded,** in Image to PDF, Sign PDF and WebP and TIFF to PDF, from one shared header description:
  - Units: 3 a byte of a PNG's packed image data (its IDAT bytes, which this change calls its charged bytes), plus a quarter of its unpacked size, plus, on the decode path, 3 bytes a pixel, or 4 when it can hold alpha; plus a colour profile's most inflated size.
  - Limit: 640 MiB + 48 × min(charged, 8 MiB) + 4 × charged, the charged bytes being the job's PNGs' IDAT bytes only: JPG data and chunks the step drops earn nothing. Set at stage 1, rounds 1 and 2, from measurements (design decision 4) so the slowest crafted jobs stay under a fixed part of about 30 s in Node while their PNG data is 8 MiB or less (the fixed-part shapes measured on the built code at 24.3 s or less), growing by at most about 0.11 s a MB of PNG data past that (27 ns a net unit; Build decision 15), and the ordinary sets convert with at least 15% to spare. Refusing an ordinary set is a hard stop rule.
  - At reading, only a PNG of 64 MiB or less unpacked is inflated. A larger damaged PNG is found when the main button is pressed: the job stops with the existing `file-damaged` failure, which names the file and keeps the list.
  - **At reading**, a file whose own units pass the limit for it alone is refused before anything is inflated, with "<name> would take this tool past what it can convert in one go. Save a copy with fewer pixels, and add the copy." Today such a header bomb holds "Getting ready" about 2.3 s a MB.
  - **In the job**, past it, Image to PDF's job stops at once with the existing over-budget sentence ("These files would take this tool past what it can convert in one go. Convert fewer files at a time."), or the one-file words when one file is listed.
  - Sign PDF's one picture stays within it under its existing 512 MiB `pdfLibWork` bound, so its words do not change.
  - WebP and TIFF to PDF (held) also charges its JPG and PNG inputs against its existing 2 GiB budget when read.
- **The data check stops at the stream's end.** `pngDataFits` becomes one pass (`pngDataRead`) that pushes 16 KiB pieces and stops when the final block has ended, also giving how many bytes follow the stream, which the passed-through path needs. On `main` it kept pushing what followed, and fflate copies its held input on every push after the end, so a tiny PNG with 32 MiB of junk after its stream held reading for over a minute in Image to PDF and WebP and TIFF to PDF (Sign PDF's packed-data bound refuses such a file first).
- **PNG chunk order is checked** in `walkPng`, for every tool. A second IHDR, a second PLTE, a second tRNS, a PLTE or tRNS after the first IDAT, or IDAT chunks that are not consecutive make a PNG damaged, so pdf-lib, which takes the last of each, and the passed-through path, which takes the first, never disagree. Sign PDF already refuses a second IHDR (entry 60).
- **Colour profiles are packed at level 1** by our own writer, for PNGs and JPGs, and counted in the units. Today `addPicturePage` packs each with pdf-lib's `flateStream` at level 6, outside every budget.
- **Every new PDF object is built from pdf-lib values**, never joined text: the palette's lookup and the image data as raw streams.
- **Guards:**
  - a scanner test: no `embedPng` anywhere under `src/engines/` or `src/workers/`, `PngEmbedder` only in `png-image.ts`, no `flateStream(` in `picture-pages.ts` or `png-image.ts`, and pdf-lib imported as types only in `png-image.ts`;
  - a capture test: no job hands pdf-lib's packer, or `flateStream`, more than 16 MiB, and no passed-through PNG reaches `PngEmbedder.for`;
  - `check:worker`: `png-image.ts` is imported only by `picture.ts`, there is no `png-image-*.js`, its sentence is in `picture-*.js`, and `picture-*.js` imports only `zlib-*.js`.
- **Timed tests** on crafted PNGs in Image to PDF, Sign PDF and WebP and TIFF to PDF, failing first against `main`, judged against a same-run reference, under a ceiling that grows with the job's PNG data (30 s plus 0.11 s for each MB past 8 MiB, Build decision 15), and a timed reading test on a header bomb.
- **Two page answers change** on `/png-to-pdf`: "Why is the PDF bigger than my PNG files?" (it says every pixel is stored in full colour, untrue for plain PNGs) and "Is there a limit on size?" (it says there is no fixed limit, untrue past the work budget). Draft words are for the owner's text review (issue #7).
- **Registry words for Image to PDF:** `tooLarge` words for a file past its work budget (row, sentence and advice). The `tooLarge` type's page, pixel and shared-budget words become optional.
- **Outputs change** for passed-through PNGs (same pixels, the PNG's own bytes, usually smaller), for decoded PNGs past the pdf-lib packing budget (level 1, larger), and for every output with a colour profile (its profile stream packed at level 1). Every changed fixture output is recorded with its size.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `images-to-pdf`: plain PNGs are passed through, packing is bounded, and a job's picture work is bounded, a lone file at reading too. A large damaged PNG is found when the job starts. Only decoded PNGs in a sound chunk order reach pdf-lib's decoder. Very large pictures still get the notice, but a file or job past the work budget is refused.
- `sign-pdf`: the signature PNG goes in through the same bounded step.
- `webp-tiff-to-pdf`: JPG and PNG inputs go in through the same step and are charged against the work budget, before any inflate. Very large JPGs and PNGs can now be refused by it.
- `tool-engines`: PNG pictures and colour profiles reach a PDF only through the shared bounded step, under a guard.

## Impact

- **Code:**
  - New: `src/engines/png-image.ts`.
  - `src/engines/picture.ts`: re-exports, `walkPng`'s chunk-order checks, `pngHeader(file)` and `pngDataRead`.
  - `src/engines/picture-work.ts`: `pdfLibWork` takes the header (a type import only).
  - `src/engines/picture-pages.ts`: `addPicturePage`'s PNG branch and profile packing.
  - `src/engines/tools/images-to-pdf.ts` (reading check, `outcomes`), `sign-pdf.ts` and `webp-tiff-to-pdf.ts` (its private `OverBudget` and `FileDamaged` removed).
  - `src/tools/registry.ts`: Image to PDF's `tooLarge` words; the `tooLarge` type's optional members.
  - `src/widget/failures.ts`: the one-file over-budget sentence and `tooLargeNotice`'s fallback. Comments in `src/widget/state.ts` and `src/workers/worker-core.ts`.
  - `scripts/check-worker.mjs`.
  - `src/content/tools/png-to-pdf.md`: two answers.
  - Tests: `picture.test.ts`, `images-to-pdf.test.ts`, `sign-pdf.test.ts`, `webp-tiff-to-pdf.test.ts`, `registry.test.ts`, `failures` tests, new `png-image.test.ts`, the timed tests, the guards in `tests/unit/engine-code.ts`'s scanner, and the Image to PDF e2e spec.
- **Tools:**
  - Image to PDF and Sign PDF (published).
  - WebP and TIFF to PDF (held).
  - Edit PDF's pictures (`add-edit-pdf-images`, paused) must use this step.
- **Where files are processed:** in the browser, in the tool worker, as today. No network request is added and no page's request list changes: the strict check uses the browser's decompressor through the existing `inflateStream` key, and the new code is built into `picture-*.js`, which every caller already fetches.
- **Page weight:**
  - `picture-*.js` grows, estimated 1.2 to 2 KB gzip. It is fetched after a pick by Image to PDF, Sign PDF, Compress PDF, Compress to a target size, WebP and TIFF to PDF and Extract images.
  - No built file is added. Pages before a pick are unchanged.

## Out of scope

- qpdf unpacking object streams on opening: `bound-object-streams`, which still blocks launch.
- A shared read budget across a pick. Each read is kept small instead: at most 64 MiB unpacked is inflated at reading, and nothing after a stream's end (design decision 4).
- Shipping our own PNG decoder. The decode path keeps pdf-lib's, so its pixels stay exactly as today.
- Keeping a grey PNG's colour profile. Grey PNGs get none today and get none after this change.
- Combining the PNG header walks in `picture.ts` and `picture-work.ts` into one.

## Owner decisions and open questions

- No Open decision in `SPEC.md` is touched.
- **"Very large PNGs"** was settled as built on 11 Dec 2026: "a notice, not a refusal". This change adds a refusal at reading for a file whose own PNG work passes the budget, and at job start for a job whose PNG work does. It is the agent's call under "The agent decides and ships", recorded in design decision 4, for the same reason the owner accepted work budgets for WebP and TIFF (30 Nov), Extract images (1 Dec), item pictures (6 Dec) and Sign PDF (8 and 9 Dec): crafted pictures only. It departs from `SPEC.md`'s "There is no fixed size limit" as a limit on work, not on file size. The ordinary sets named in design decision 10 must still convert; refusing one is a hard stop.
- The agent's other calls, recorded in the design:
  - passing plain PNGs through;
  - keeping pdf-lib's level 6 within a 16 MiB budget instead of grants from `pack.ts`;
  - the budget's units and figures;
  - where the code lives;
  - the page words (drafts for the owner's text review, issue #7);
  - leaving WebP and TIFF to PDF's scanning-app advice on a PNG past its budget for its text review (design decision 8).
