# Design

## Context

See proposal.md, "Why", for the callers and the measurements. What pdf-lib 2.11.1 does inside `embedPng`, read from `node_modules/@cantoo/pdf-lib/es`:

- `PNG.load` (`utils/png.js`) runs UPNG's `decode`:
  - it inflates the joined IDAT data with fflate `unzlibSync` (no limit of its own);
  - it unfilters it, or reads Adam7.
- `toRGBA8` makes one RGBA frame. 16-bit samples become their high byte. Palette and `tRNS` are applied.
- `splitAlphaChannel` makes an RGB copy and an alpha copy. The alpha copy is dropped when every alpha is 255. So pdf-lib holds the unpacked data plus about 8 bytes a pixel at once, which is what `pdfLibWork` charges (entry 60).
- `PngEmbedder.embedIntoContext` writes the RGB as a `/DeviceRGB` image and the alpha as a `/DeviceGray` soft mask with `/Decode [0 1]`, both through `context.flateStream`. That is fflate `zlibSync(data)` at fflate's default level, 6, packed at once in the call.
- `doc.embedPng` calls `PngEmbedder.for` at once and `embedIntoContext` from `PDFImage.embed()`.

Our code before the call:

- `pngDataFits` checks that the IDAT data inflates to no more than the header's size plus 1 KiB.
- `pngForPdf` keeps only IHDR, PLTE, tRNS, IDAT and IEND.
- Sign PDF also charges `pdfLibWork` against 512 MiB.
- Nothing bounds the packing's time.

The bounds `bound-fflate-packing` set:

- Our own `ZlibWriter` packs at level 1, or at level 6 under a deflate grant from `pack.ts`.
- `pack.ts` is built into the qpdf wrapper's file. `check:worker` forbids a `pack-*.js`.
- Image to PDF loads no qpdf, so it cannot take a grant without fetching a new file: the reason WebP and TIFF to PDF got no allowance (that change's decision 2).

## Goals / Non-Goals

**Goals:**
- No crafted picture or set of pictures makes a picture job run past about 30 s in Node in any tool that embeds PNGs.
- Ordinary pictures give the same pixels as today. Ordinary jobs keep today's bytes where possible: any picture that is decoded and fits the pdf-lib packing budget.
- No new built file. No change to any page's request list.

**Non-Goals:**
- `bound-object-streams`.
- Our own PNG decoder.
- The read-time cost of `pngDataFits`, beyond charging it.
- The memory pdf-lib needs to decode a very large PNG in Image to PDF: "Very large PNGs" stays a notice. The new budget refuses only by work, which also stops the largest decodes.

## Decisions

These are the agent's calls under "The agent decides and ships" (CLAUDE.md, owner, 11 Dec 2026).

### 1. Two paths in one shared step

`pngImage(context, file, lib, fflate, start, job)` puts one PNG into a pdf-lib `PDFContext`. It returns the image's reference and its width, height and number of colours. The colour profile is set by the caller, as today.

- **Passed through** (decision 2): a raw stream over the PNG's own IDAT bytes, joined, with `/Filter /FlateDecode` and `/DecodeParms << /Predictor 15 /Colors c /BitsPerComponent d /Columns w >>`.
  - Grey (type 0) is `/DeviceGray`.
  - RGB (type 2) is `/DeviceRGB`.
  - A palette (type 3) is `[/Indexed /DeviceRGB hival <palette>]`, with the palette padded with black to 2^depth entries, so an index past the PNG's palette draws black, as pdf-lib's `toRGBA8` draws it.
  - The PLTE must be a whole number of entries, from 1 to 2^depth, or the PNG is decoded instead.
- **Decoded:**
  - `PngEmbedder.for(pngForPdf(file))`, pdf-lib's decoder as today, so pixels, 16-bit rounding, palettes and `tRNS` are exactly today's.
  - Then the pdf-lib packing budget (decision 3) decides who packs: `embedIntoContext` (pdf-lib, level 6, byte for byte as today), or our `zlibDeflate(data, fflate)` with no grant (level 1). The level-1 streams carry the dictionaries pdf-lib writes, key for key: an image `/XObject` with `/BitsPerComponent 8`, `/Width`, `/Height`, `/ColorSpace /DeviceRGB` and `/SMask`; a soft mask `/DeviceGray` with `/Decode [0 1]`; `/Filter /FlateDecode`.
  - Our level-1 path reads the decoded RGB and alpha from the embedder's `image` field, which pdf-lib's types mark private. The version is pinned exactly (2.11.1). A test pins the field's shape on every picture fixture (RGB length 3 × pixels, alpha absent or pixels long, the same bytes `embedIntoContext` packs). A pdf-lib upgrade that moves it fails that test.

Alternatives considered:

- **Our own decoder for alpha, `tRNS`, interlaced and 16-bit PNGs.** Rejected for now: it re-implements `toRGBA8`'s palette, `tRNS` and 16-bit rules, with every pixel to prove again, and gains no time, since packing is the cost.
- **Level 1 for every decoded PNG.** Rejected: it gives about 7.5 times the bytes on flat screenshots (proposal, "Why"), changes every ordinary RGBA output, and gains nothing within 32 MiB.
- **Grants from `pack.ts`.** Rejected: Image to PDF would fetch the qpdf wrapper's file or a new `pack-*.js` (decision 6).

### 2. Passing a plain PNG through, strictly

A PNG is a candidate when it:

- is not interlaced;
- has colour type 0, 2 or 3 and a depth of 8 or less;
- has no `tRNS`.

PDF image streams take exactly that data: zlib with PNG row predictors (ISO 32000, 7.4.4.4). Before it is used, every check must pass:

- The first IDAT's zlib header: method 8, window of 32 KB or less, no preset dictionary, a valid check (`isZlib`).
- The joined IDAT data unpacks through the browser's strict decompressor (the existing `'always'` tools key `inflateStream`, `DecompressionStream('deflate')`, which fetches nothing). The output must end exactly at the header's size (`pngDataSize`), with no error, and no more output.
- The first byte of every row is 0 to 4.
- An Adler-32 of the output (`Adler32` in `zlib.ts`) equals the data's last four bytes, so no junk follows the stream.

Any failure, or no `inflateStream` (a test tool set, or a browser without `DecompressionStream`), sends the PNG to the decode path, which reads it as leniently as today. Nothing is refused for failing these checks.

Why strict: fflate, and so `pngDataFits` and pdf-lib, read some data zlib refuses (fflate checks no Adler-32, and `pngDataFits` stops at the stream's end without looking past it; the build lists any other such fault it finds). Today pdf-lib re-packs such data cleanly. Passed through, strict readers would refuse it. This keeps `SPEC.md`'s "Output passes `qpdf --check`" true for the stricter reading `tests/unit/strict-flate.ts` gives every Flate output. The helper is a small private copy of `listing-estimate.ts`'s `unpack` loop. Importing that file would bring `inspect-*.js` (13 KB) to the picture pages. The duplication is named under "Left for later".

### 3. The pdf-lib packing budget: 32 MiB a job, whole pictures

A `PngJob` object, one per job, made by the engine. Its pdf-lib packing budget starts at 32 MiB.

- After decoding, a picture whose RGB plus alpha (as pdf-lib holds them) fits what is left is packed by pdf-lib and its size taken from the budget.
- Otherwise it is packed by us at level 1. A picture is never split between the two.

32 MiB at pdf-lib's slowest measured 199 ms per MiB (fflate's own worst, two letters at random, is 283) is at most about 9 s, the same figure as `pack.ts`'s fixed part. No growth with input: `pack.ts`'s 8 × input term would add about 2.2 s a MB of crafted input here, and decision 4's budget already grows.

Ordinary effect: a job's first 32 MiB of decoded pictures are as today. That is about three 2,560 × 1,440 screenshots, or about 3,000 small icons. Later ones are packed at level 1:

- the fixture screenshot: 8 to 9 KB;
- a flat synthetic one: 33 to 246 KB, the worst measured;
- photos: equal.

The figure is the same as `pack.ts`'s `32 MiB` base and is written once in `png-image.ts`. A test pins it to `pack.ts`'s constant, without a run-time import.

### 4. The picture work budget, counted from headers

The job counts every PNG before decoding any, from its header (`walkPng`, `pngDataSize`, the presence of `tRNS`), in units:

- **Passed-through candidate:** ¼ × its unpacked size (two inflates: about 4 ms per MiB through fflate in `pngDataFits`, and 2.5 to 7 through the strict decompressor).
- **Decoded:** ¼ × its unpacked size, plus (c + 1) × its pixels. c is 4 for colour types 4 and 6 or any PNG with `tRNS`, else 3. That is the RGB and possible alpha packed, plus about one unit a pixel for decoding. Decoding measured 6 to 17 ms per MiB of RGBA, packing at level 1 14 to 29 ms per MiB of output.
- **JPG:** 0. pdf-lib copies its data and never decodes it.

The limit is `512 MiB + 16 × the job's input bytes`, a starting figure. The build measures ms per unit on every crafted shape and sets the base and growth so that the slowest shape, with decision 3's 9 s, stays under 30 s in Node. The ordinary sets of decision 10 must also fit. If both cannot hold, the time bound wins and the build records which ordinary set is refused (Build decisions).

Over the limit before decoding, the engine throws `OverBudget` (its `name`, as WebP and TIFF to PDF's, which the worker maps to the existing `over-budget` failure). The page says the existing sentence, keeps the list, and the main button works again.

A candidate that fails decision 2's checks is charged the difference to its decoded cost when it fails. Past the limit there, the job stops the same way. Only a PNG fflate reads but strict zlib does not can do this: crafted or broken files.

This is a refusal where Image to PDF had none ("Very large PNGs", settled as built on 11 Dec 2026: a notice, not a refusal). Under "The agent decides and ships" the agent accepts it, because:

- it counts work, not size;
- crafted shapes reach it from a few hundred KB;
- a single ordinary picture cannot: about 100 MP of RGBA, which pdf-lib could not hold in memory anyway, as the existing out-of-memory scenario says;
- the owner accepted the same kind of budget for Sign PDF and item pictures.

No read-time words are added to Image to PDF: the 50 MP notice stays, and the refusal comes when the button is pressed, at once.

In callers:

- **Sign PDF** makes a `PngJob` with the same figures. Its one picture is within 512 MiB of `pdfLibWork` (unpacked data plus 8 bytes a pixel), so at most about 332 Mi units: a 1-bit palette with `tRNS` of about 66 MP. 8-bit RGBA reaches about 268 Mi and 16-bit RGBA about 235 Mi. All are under the base. A test proves the bound is never reached on the largest picture `pdfLibWork` allows in each colour type.
- **WebP and TIFF to PDF (held)** charges its PNG and JPG inputs against its own 2 GiB budget when read, in its own units (decision 8). Its job also makes a `PngJob`. Whichever bound comes first applies.

### 5. A second IHDR is damaged everywhere

`walkPng` refuses a chunk typed IHDR after the first, before IEND, as `pictureWork` already does (entry 60, decision 8). Every PNG reader in `picture.ts` then agrees with pdf-lib's decoder, which takes the last one, and with the passed-through path, which takes the first. No fixture has one. Folding `walkPng` and `pictureWork`'s walk into one is left for later.

### 6. Where the code lives: inside `picture-*.js`

`src/engines/png-image.ts` holds the step and `PngJob`.

- Its only importer is `picture.ts`, which re-exports it, so Rollup builds it into `picture-*.js`.
- That file is already fetched after a pick by Image to PDF, Sign PDF and WebP and TIFF to PDF. No request list changes and no file is added.
- To avoid an import cycle, `png-image.ts` takes `walkPng`'s result from `picture.ts`'s wrapper and imports only types from `picture.ts`, and `Adler32`, `isZlib` and `zlibDeflate` from `zlib.ts`, which `picture.ts` already imports as values. Imports from `pack.ts` are types only (the shared 32 MiB pin is a test).

Alternatives:

- **`picture-pages.ts`.** Smaller after a pick for tools that never embed, but Sign PDF would fetch `picture-pages-*.js`, one more request.
- **A file of its own.** Two importer chunks would split it into `png-image-*.js`, a new request for three tools.

Cost: Compress PDF, Compress to a target size and Extract images also fetch `picture-*.js` and carry about 1.2 to 2 KB gzip they never run. Stop rule: more than 2.5 KB gzip on `picture-*.js` (decision 10).

### 7. Callers

- `addPicturePage`'s PNG branch calls the step instead of `doc.embedPng` and `image.embed()`. It names the returned reference on the page as before.
- A colour profile (RGB only, `pngProfile`, unchanged) becomes `/ColorSpace [/ICCBased …]` for an RGB image. For a passed-through palette it becomes the `/Indexed` base: `[/Indexed [/ICCBased …] hival <palette>]`. Grey keeps none, as today.
- `images-to-pdf.ts` makes the `PngJob` from all files' sizes, counts the files (decision 4) before the first page, and passes `tools.inflateStream`'s `start` (read as `inspect.ts`'s `inflateFrom` does; a four-line copy).
- `sign-pdf.ts`'s `pictureParts` calls the step on its scratch context instead of `PngEmbedder.for` and `embedIntoContext`, and keeps the streams' bytes and entries as today. The JPG branch is unchanged.
- `webp-tiff-to-pdf.ts` as decision 8.
- `item-pictures.ts` embeds nothing yet. `add-edit-pdf-images` must put pictures in through this step (recorded in CLAUDE.md at archive).

### 8. WebP and TIFF to PDF's read-time cost for JPG and PNG inputs

Its PNG inputs had no `cost`, so its shared budget ignored them. Now, in its own units (decoding bytes plus `packWeight` × bytes packed):

- **Passed-through candidate:** its unpacked size.
- **Decoded PNG:** its unpacked size, 4 × pixels, and `packWeight` × (c × pixels).
- **JPG:** 0.

`inspect` gives `ready` with that `cost`, so `overSharedBudget` and the job's check agree. A file past the budget gets the existing over-budget row and words. This narrows in effect the owner's 30 Nov 2026 limit for this held tool, as `bound-fflate-packing` did.

### 9. Guards and loading checks

- **Scanner test** (the shared comment-stripping scanner, `tests/unit/engine-code.ts`), each with a positive control. It fails on:
  - `embedPng` in any `.ts` file under `src/engines/` and `src/workers/`;
  - `PngEmbedder` outside `png-image.ts`;
  - `embedIntoContext` in `png-image.ts` outside the one call behind the budget check, marked by a fixed comment the test looks for.
- **Capture test** over Image to PDF, Sign PDF and WebP and TIFF to PDF on every picture fixture and every crafted shape. It wraps pdf-lib's `PngEmbedder.for` and `embedIntoContext` and checks that:
  - no passed-through PNG is given to `for`;
  - the RGB and alpha handed to `embedIntoContext` add up to at most 32 MiB a job.
- **`check:worker`:**
  - `png-image.ts` is imported only by `picture.ts`;
  - there is no `png-image-*.js`;
  - its marker sentence is in `picture-*.js` only and not in the worker file;
  - `picture-*.js` imports neither the qpdf wrapper's file nor `pack`.

### 10. Ordinary files, timed tests and stop rules

**Fixtures:** every picture engine on every file in `tests/fixtures/pictures/`, `tests/fixtures/item-pictures/` and the WebP and TIFF set, compared with `main`.

- Every differing output is listed with its size before and after.
- Every PDF passes `qpdf --check`, and every Flate stream reads under strict zlib (`tests/unit/strict-flate.ts`).
- Every passed-through image is drawn by PDF.js and decoded by Node's zlib with its predictor, and compared pixel for pixel with pdf-lib's decoding of the same PNG.

**Ordinary sets, each must convert in Image to PDF:**

- 60 synthetic phone screenshots of 1,170 × 2,532 RGBA at about 300 KB each;
- 20 synthetic 3,840 × 2,160 RGBA screenshots;
- 120 MB of plain and RGBA PNGs (the "Large files" scenario);
- a 48 MP RGB PNG;
- a 16-bit RGBA PNG of 24 MP;
- `huge.png`. It now converts by passing through. On `main` it ran out of memory.

**Timed tests:** one file per shape, as in the two packing changes, Node, shortest of two rounds. The reference is the same job with the crafted data replaced by zeros of the same size and kind. The bound is `1.5 × reference + 32 MiB × measured pdf-lib worst ms per MiB + units used × measured worst ms per unit + 2 s`, under a 30 s ceiling.

| Shape | Tool | `main` |
| --- | --- | --- |
| two 6,000² RGB PNGs of identical two-valued rows (passed through) | Image to PDF | about 40 s |
| 6,000² RGBA PNGs of identical two-valued rows, up to the budget | Image to PDF | about 25.5 s a picture |
| 4,000² 1-bit palette PNGs with `tRNS`, random, up to the budget | Image to PDF | about 7 s a picture |
| one past the budget: refused before decoding, under 1 s | Image to PDF | pdf-lib's time |
| a 6,000² RGBA signature of identical two-valued rows | Sign PDF | about 26 s |
| an RGB PNG of identical two-valued rows beside TIFF pages | WebP and TIFF to PDF | about 20 s |

Each fails first against `main`, or is recorded as a bound only.

**Stop rules (stop and decide, recorded under Build decisions):**

- any decoded-path output on a fixture not byte for byte as before;
- any passed-through pixel that differs;
- a published fixture output more than 5% larger;
- an ordinary set refused, or past 30 s;
- `picture-*.js` growing more than 2.5 KB gzip;
- any page's request list changing.

**Recorded, not a stop:**

- outputs past the pdf-lib packing budget being larger at level 1;
- `huge.png` and other very large plain PNGs now converting;
- the unit suite's time.

### 11. Page words

`/png-to-pdf`, "Why is the PDF bigger than my PNG files?" says "In the PDF each pixel is stored in full colour", which stops being true for plain PNGs. Draft replacement, for the owner's text review (issue #7):

> "A PNG that can hold see-through parts, as most screenshots can, is stored in the PDF in full colour, which can make a page larger than the PNG, sometimes several times as large. Other PNGs keep their own compressed data, so their pages are about the size of the files. If the PDF is too big to send, compress it afterwards."

The page stays at 500 words or under (the page-text test). No other page's words change: `/png-to-pdf`'s and `/image-to-pdf`'s "kept without loss" and 16-bit sentences stay true. Screenshots of `/png-to-pdf` at 360 and 1280 px go in the pull request.

### 12. Requests

No request list changes. The no-upload and uniform-requests tests run for `/jpg-to-pdf`, `/png-to-pdf`, `/image-to-pdf`, `/sign-pdf`, and `/webp-to-pdf` and `/tiff-to-pdf` in the full build.

## Risks / Trade-offs

- **[Readers and PNG predictors]** → `/Predictor 15` with 1 to 8 bits and `/Indexed` is in PDF 1.2 onward and common (img2pdf and pdfkit write it). Tests draw every passed-through fixture with PDF.js and decode it with Node. The hand checks in Acrobat Reader, Preview, Chrome and Firefox go to issue #7.
- **[Strict check and browser differences]** → Any refusal or missing decompressor falls back to decoding. Nothing is refused for it. Safari and iOS Safari are hand checks.
- **[pdf-lib's private field]** → The version is pinned exactly. A test fails on any shape change. Only the level-1 path uses it.
- **[A refusal where none was]** → It counts work, not size. The ordinary sets are a stop rule. The words exist and keep the list.
- **[Larger outputs past 32 MiB]** → Level 1 is at most about 7.5 times larger on the flattest synthetic screenshots and equal on photos. Recorded. A later grant-based allowance without a new request could narrow it.
- **[Bytes on tools that never embed]** → 1.2 to 2 KB gzip on `picture-*.js`. Stop at 2.5 KB.
- **[Very large plain PNGs now convert]** → For example `huge.png`, 256 MP. The PDF holds the PNG's own data and readers decode it. The 50 MP notice still shows.

## Threats considered

- **Malicious PNG:**
  - data that packs slowly at level 6: bounded by decision 3;
  - many such pictures, or 1-bit palettes that grow 32 times on decoding: bounded by decision 4, from headers before decoding;
  - a second IHDR: damaged (decision 5);
  - zlib data fflate reads but strict readers refuse: decoded instead (decision 2);
  - a palette with too few entries: padded to draw as today;
  - a PLTE that is not whole: decoded instead;
  - text and animation chunks: still never reach pdf-lib (`pngForPdf`).
- **Oversized file:** the budget grows with input at 16 units a byte, about 0.5 s a MB on the slowest shape. The pdf-lib budget does not grow.
- **Hostile file name:** not read by this change.
- No new dependency, request, storage, page or server.

## Migration Plan

No migration. Outputs change as recorded. Rolling back restores pdf-lib's embedding.

## Open Questions

None for the owner.

## Left for later

- One shared strict-unpack helper for `listing-estimate.ts` and `png-image.ts` that brings no file to pages that do not fetch it.
- Folding `walkPng` and `picture-work.ts`'s header walk into one.
- A packing allowance with grants for tools that load no qpdf, without a new request, so decoded PNGs past 32 MiB can pack at level 6.
- Read-time words for Image to PDF's work budget, if the owner wants the refusal before the button.
- Keeping a grey PNG's grey colour profile now that grey stays grey.
