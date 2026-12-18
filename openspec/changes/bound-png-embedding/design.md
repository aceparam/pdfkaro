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

- `pngDataFits` checks that the IDAT data inflates to no more than the header's size plus 1 KiB. It inflates at reading (`images-to-pdf.ts:50`, `webp-tiff-to-pdf.ts:101`) and in the job, up to whatever size the header claims.
- `pngForPdf` keeps only IHDR, PLTE, tRNS, IDAT and IEND.
- Sign PDF also charges `pdfLibWork` against 512 MiB.
- `addPicturePage` packs each colour profile with `doc.context.flateStream` (`picture-pages.ts:96`): level 6, outside every budget.
- Nothing bounds the packing's time.

The bounds `bound-fflate-packing` set:

- Our own `ZlibWriter` packs at level 1, or at level 6 under a deflate grant from `pack.ts`.
- `pack.ts` is built into the qpdf wrapper's file. `check:worker` forbids a `pack-*.js`.
- Image to PDF loads no qpdf, so it cannot take a grant without fetching a new file: the reason WebP and TIFF to PDF got no allowance (that change's decision 2).

## Goals / Non-Goals

**Goals:**
- No crafted picture or set of pictures makes a picture job run past about 30 s in Node in any tool that embeds PNGs.
- No crafted PNG holds a file's row on "Getting ready" past a few seconds.
- Ordinary pictures give the same pixels as today. Ordinary jobs keep today's bytes where possible: any picture that is decoded and fits the pdf-lib packing budget.
- Ordinary sets are never refused (decision 10, a stop rule).
- No new built file. No change to any page's request list.

**Non-Goals:**
- `bound-object-streams`.
- Our own PNG decoder.
- The memory pdf-lib needs to decode a very large PNG in Image to PDF: "Very large PNGs" stays a notice. The new budget refuses only by work, which also stops the largest decodes.
- pdf-lib's own packing of its object streams at `save()`. They hold only the document's dictionaries, a few hundred bytes a page.

## Decisions

These are the agent's calls under "The agent decides and ships" (CLAUDE.md, owner, 11 Dec 2026).

### 1. Two paths in one shared step

`pngImage(context, file, { lib, fflate, start, job })` puts one PNG into a pdf-lib `PDFContext` (stage 1, A6). `lib` is `tools.pdflib()`'s module, `fflate` the job's fflate, `start` the browser decompressor's start (or undefined), `job` the job's `PngJob`. It returns the image's reference and its width, height and number of colours. The colour profile is set by the caller, as today.

- **Passed through** (decision 2): a raw stream over the PNG's own IDAT bytes, joined, with `/Filter /FlateDecode` and `/DecodeParms << /Predictor 15 /Colors c /BitsPerComponent d /Columns w >>`.
  - Grey (type 0) is `/DeviceGray`.
  - RGB (type 2) is `/DeviceRGB`.
  - A palette (type 3) is `[/Indexed /DeviceRGB hival <palette>]`, with the palette padded with black to 2^depth entries, so an index past the PNG's palette draws black, as pdf-lib's `toRGBA8` draws it.
  - The PLTE must be a whole number of entries, from 1 to 2^depth, or the PNG is decoded instead.
  - Every object is built from pdf-lib values, never from joined text (stage 1, S4): the stream is a `PDFRawStream` made with `lib.PDFRawStream.of(context.obj({...}), bytes)`; the palette is a `PDFHexString` (`lib.PDFHexString.of`), written as hex digits, so no byte of it can close a string; names and numbers come from `context.obj`. A fixture whose palette holds `(`, `)`, `\`, CR and LF proves it with `qpdf --check` and a pixel comparison.
- **Decoded:**
  - `lib.PngEmbedder.for(pngForPdf(file))`, pdf-lib's decoder as today, so pixels, 16-bit rounding, palettes and `tRNS` are exactly today's.
  - Then the pdf-lib packing budget (decision 3) decides who packs: `embedIntoContext` (pdf-lib, level 6, byte for byte as today), or our `zlibDeflate(data, fflate)` with no grant (level 1). The level-1 streams carry the dictionaries pdf-lib writes, key for key: an image `/XObject` with `/BitsPerComponent 8`, `/Width`, `/Height`, `/ColorSpace /DeviceRGB` and `/SMask`; a soft mask `/DeviceGray` with `/Decode [0 1]`; `/Filter /FlateDecode`. They too are built with `context.obj` and `PDFRawStream.of`.
  - **The pdf-lib internal relied on** (stage 1, A5): the level-1 path reads the decoded pixels from the embedder's `image` field, which pdf-lib's types mark private: `embedder.image.rgbChannel` (a `Uint8Array` of 3 × pixels) and `embedder.image.alphaChannel` (absent, or a `Uint8Array` of pixels), as set by `PNG.load` and `splitAlphaChannel` in `utils/png.js`. The version is pinned exactly (2.11.1). The pin test (task 3.2) runs on every picture fixture and checks the field's name, both members' types and lengths, and that they are the same bytes `embedIntoContext` packs (inflating its streams). A pdf-lib upgrade that moves or reshapes it fails that test. Only the level-1 path reads it.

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
- **The stream ends exactly where the data ends, counted by our code** (stage 1, S3). The check runs fflate's `Inflate` (fflate 0.8.3, pinned) over the whole joined data, keeping no output, and after its final block reads how much input it did not use from the `Inflate`'s own state (`p`, the input left, and `s.p`, the bit position). The deflate data must end exactly four bytes before the data's end. Any byte after the Adler-32, even four bytes that repeat it, sends the PNG to the decode path. The pin test of fix-zlib-writer is extended to this state (junk of 1, 4 and 5 bytes after the stream, and the Adler-32 written again after junk). The browser decompressor's own trailing-data error is a second line only, never relied on: older Safari versions ignore trailing data.
- The joined data unpacks through the browser's strict decompressor (the existing `'always'` tools key `inflateStream`, `DecompressionStream('deflate')`, which fetches nothing). The output must end exactly at the header's size (`pngDataSize`), with no error, and no more output.
- The first byte of every row is 0 to 4.
- An Adler-32 of the output (`Adler32` in `zlib.ts`) equals the data's last four bytes.

**The check keeps no decoded output** (stage 1, S5). Its `take` callback counts the bytes, reads each row's filter byte at its offset, and adds each piece to a running Adler-32, then lets the piece go. It stops as soon as the output passes the header's size. Measured in Node 22 on 1 GiB of zeros (1 MB packed): pieces of at most 16 KiB, about 21 MB of resident memory growth and about 10 MB of array buffers waiting for collection; nothing grows with the picture.

Any failure, or no `inflateStream` (a test tool set, or a browser without `DecompressionStream`), sends the PNG to the decode path, which reads it as leniently as today. Nothing is refused for failing these checks.

Why strict: fflate, and so `pngDataFits` and pdf-lib, read some data zlib refuses (fflate checks no Adler-32, and `pngDataFits` stops at the stream's end without looking past it; the build lists any other such fault it finds). Today pdf-lib re-packs such data cleanly. Passed through, strict readers would refuse it. This keeps `SPEC.md`'s "Output passes `qpdf --check`" true for the stricter reading `tests/unit/strict-flate.ts` gives every Flate output.

**The private copies** (stage 1, A3). The strict loop is `listing-estimate.ts`'s `unpack`, copied into `png-image.ts` with its body unchanged (with its `piece` of 4,096 bytes). Importing that file would bring `inspect-*.js` (13 KB) to the picture pages. The row and Adler-32 checks live only in the `take` callback the copy is given. `inspect.ts`'s four-line `inflateFrom` gets the same treatment: copied unchanged. A unit test strips comments from both pairs and requires identical bodies, and runs both `unpack`s on the same inputs: whole, cut short, with junk after, damaged, and with output past 128 KiB (Chromium's decompressor failed after 128 KiB in `bound-final-check`; the same inputs run in the Chromium and Firefox e2e projects through a harness page). The duplication stays under "Left for later".

### 3. The pdf-lib packing budget: 32 MiB a job, whole pictures

A `PngJob` object, one per job, made by the engine. Its pdf-lib packing budget starts at 32 MiB.

- After decoding, a picture whose RGB plus alpha (as pdf-lib holds them) fits what is left is packed by pdf-lib and its size taken from the budget.
- Otherwise it is packed by us at level 1. A picture is never split between the two.

32 MiB at pdf-lib's slowest measured 199 ms per MiB (fflate's own worst, two letters at random, is 283) is at most about 6.4 to 9 s. This level-6 share is a fixed allowance outside the picture work budget: decision 4's units charge every decoded byte at level 1's rate, and never the level-6 rate (stage 1, U1). No growth with input.

Ordinary effect: a job's first 32 MiB of decoded pictures are as today. That is about three 2,560 × 1,440 screenshots, or about 3,000 small icons. Later ones are packed at level 1:

- the fixture screenshot: 8 to 9 KB;
- a flat synthetic one: 33 to 246 KB, the worst measured;
- photos: equal.

The figure is the same as `pack.ts`'s `32 MiB` base and is written once in `png-image.ts`. A test pins it to `pack.ts`'s constant, without a run-time import.

### 4. The picture work budget, counted from headers

**One header description** (stage 1, A4). `png-image.ts` exports `pngHeader(file)`, from `walkPng` alone: the path (`candidate` or `decoded`), the unpacked size (`pngDataSize`), the pixels, the channels pdf-lib may pack (3, or 4 for colour types 4 and 6 or any PNG with `tRNS`), and the profile's most inflated size (min(4 MiB, 1,032 × the iCCP data's length), so reading and the job agree without inflating it). Each budget applies its own weights to it: Image to PDF's units below, WebP and TIFF to PDF's cost (decision 8), and Sign PDF's `pdfLibWork` (unchanged in value, now read from it). One `OverBudget` class is exported from `png-image.ts` through `picture.ts`; WebP and TIFF to PDF's private copy is deleted and it imports this one. The comments at `src/widget/state.ts:76` and `src/workers/worker-core.ts:93` are updated to name the shared class and both tools.

**Units** (re-derived at stage 1, U1, from the measurements under "Stage 1 review"):

- **Passed-through candidate:** ¼ × its unpacked size. This pays for the two inflates (fflate about 2.2 ms per MiB, the strict decompressor with its Adler-32 about 4.5).
- **Decoded:** ¼ × its unpacked size, plus c × its pixels, c being the channels above. That is decoding plus level-1 packing of the RGB and possible alpha, measured together; the earlier extra unit a pixel for decoding is dropped, as the measured time per unit already holds it. A colour type 6 PNG whose alpha is all opaque, common in screenshots, is still charged c = 4 (the header cannot tell), though pdf-lib packs only 3; that is part of the ordinary sets' margin.
- **Profile:** its most inflated size, as above, for a PNG; a JPG's ICC profile its own bytes (stage 1, A1).
- **JPG:** otherwise 0. pdf-lib copies its data and never decodes it.

**Limit:** `640 MiB + 48 × the job's input bytes`. Chosen at stage 1 from the measurements: the slowest crafted shapes cost 20 to 23 ms per million units in Node, so 640 MiB of units is about 18 s, plus the 6.4 to 9 s pdf-lib allowance; ordinary screenshots cost 11 to 13.4 ms per million units. Task 3.3 measures again on the built code and may move both figures, but only to values for which both hard stop rules of decision 10 hold: the crafted shapes under 30 s in Node, and every ordinary set converting with at least 15% of its limit to spare. **If no figures hold both, the plan stops**: the build records the figures under Build decisions, and the change goes back to planning. There is no rule that the time bound wins over an ordinary set.

**When it is counted:**

- **At reading** (stage 1, S1), before any inflate: one file's units against the limit for that file alone (`640 MiB + 48 × its size`). Past it, the file gets the existing `too-large` reading outcome with reason `work`, with no inflating. Image to PDF now declares `'too-large'` in its engine's `outcomes`. Only then does `pngDataFits` run. A lone file within it inflates at most 4 × its limit at reading (a candidate of zeros at 2.2 ms per MiB: about 5.6 s for a small file); a header bomb past it is refused in milliseconds. A timed reading test with a header-bomb PNG (a zero-filled IDAT under an IHDR claiming 60,000 × 60,000 grey pixels) fails first against `main`, where it holds "Getting ready" for about 2.3 s a MB of file, and passes under 100 ms.
- **In the job**, before any picture is decoded or checked: every file's units, against the job's limit. A test pins the order: with `pngDataFits`, the strict check and `PngEmbedder.for` wrapped, an over-budget set throws `OverBudget` with none of them called.
- **A candidate that fails decision 2's checks** is charged the difference to its decoded cost when it fails. Past the limit there, the job stops the same way. Only a PNG fflate reads but strict zlib does not can do this: crafted or broken files.

Over the limit in the job, the engine throws `OverBudget` (its `name`, which the worker maps to the existing `over-budget` failure). The page keeps the list, and the main button works again. Its words (stage 1, P6):

- **One file listed:** "<name> would take this tool past what it can convert in one go. Save a copy with fewer pixels, and add the copy." The same words as that file's reading refusal (the registry's `tooLarge.work` and `tooLarge.workAloneAdvice`), so the two agree. `failureSentence` is given the one listed file's name for this kind when the tool has `tooLarge` words.
- **Several files:** the existing "These files would take this tool past what it can convert in one go. Convert fewer files at a time."

**A second departure** (stage 1 round 2, UX 1). The new too-large words give what to try but no limit and no size, departing from `SPEC.md` "States every tool handles", Too large row ("The limit, the file's size, and what to try"). The limit is counted in work units a visitor cannot use, and a small file can reach it, so naming its size would mislead; WebP and TIFF to PDF's `work` reason and the too-many-parts words (owner, 7 Dec 2026) already do the same. No size or number is added to the words.

**A departure from `SPEC.md`** (stage 1, P4). This departs from "Privacy, limits and security", "There is no fixed size limit". It is a limit on decoding and packing work against crafted files, not on file size, as the 30 Nov 2026 (WebP and TIFF), 1 Dec 2026 (Extract images), 6 Dec 2026 (item pictures) and 8 and 9 Dec 2026 (Sign PDF) budgets were. It is also a refusal where Image to PDF had none ("Very large PNGs", settled as built on 11 Dec 2026: a notice, not a refusal). Under "The agent decides and ships" the agent accepts it, because:

- it counts work, not size;
- crafted shapes reach it from a few hundred KB;
- a single ordinary picture reaches it only at about 130 MP of RGBA from a small file, which pdf-lib could not hold in memory anyway;
- the owner accepted the same kind of budget for Sign PDF and item pictures.

In callers:

- **Sign PDF** makes a `PngJob` with the same figures. Its one picture is within 512 MiB of `pdfLibWork` (unpacked data plus 8 bytes a pixel), so at most about 254 Mi units: a 1-bit palette with `tRNS` of about 63 Mi pixels. All are well under the base. The proof test (task 2.7) is a stop rule (decision 10, stage 1, U8): on the largest picture `pdfLibWork` allows in each colour type and depth, the job never throws `OverBudget`. Sign PDF's reading keeps its own `pdfLibWork` check and words; it does not take the `too-large` outcome.
- **WebP and TIFF to PDF (held)** charges its PNG and JPG inputs against its own 2 GiB budget when read, in its own units (decision 8), before `pngDataFits`. Its job also makes a `PngJob`. Whichever bound comes first applies.

### 5. Chunk order a PNG must keep, or it is damaged

`walkPng` calls a PNG damaged when, before IEND (stage 1, S2):

- a second IHDR appears, as `pictureWork` already does (entry 60, decision 8);
- a second PLTE appears;
- a second tRNS appears;
- a PLTE or a tRNS appears after the first IDAT;
- the IDAT chunks are not consecutive.

pdf-lib's decoder takes the last IHDR and the last PLTE and tRNS it meets, and joins every IDAT wherever it sits; the passed-through path takes the first and the joined run. Calling all of these damaged means every reader agrees on what a PNG draws. It applies to every reader of `picture.ts`: Image to PDF, Sign PDF, WebP and TIFF to PDF, item pictures, and the picture thumbnails (`picture-thumbnail.ts` reads through `readPicture`). No fixture changes: a scan of every PNG under `tests/fixtures/` found none of these shapes. Tests in `picture.test.ts` give each shape `damaged` from `readPicture`, `pngDataFits`, `pngForPdf` and `pictureOutcome`. Folding `walkPng` and `pictureWork`'s walk into one is left for later.

### 6. Where the code lives: inside `picture-*.js`

`src/engines/png-image.ts` holds the step, `PngJob`, `pngHeader` and `OverBudget`.

- Its only importer is `picture.ts`, which re-exports it, so Rollup builds it into `picture-*.js`. A comment at the re-export says why (stage 1, A7): a second importer would split it into a file of its own, a new request on three tools.
- That file is already fetched after a pick by Image to PDF, Sign PDF and WebP and TIFF to PDF. No request list changes and no file is added.
- To avoid an import cycle, `png-image.ts` takes `walkPng`'s result from `picture.ts`'s wrapper and imports only types from `picture.ts`, and `Adler32`, `isZlib` and `zlibDeflate` from `zlib.ts`, which `picture.ts` already imports as values. Imports from `pack.ts` are types only (the shared 32 MiB pin is a test). `@cantoo/pdf-lib` is imported as types only; every pdf-lib value arrives as `lib` (stage 1, A2).

Alternatives:

- **`picture-pages.ts`.** Smaller after a pick for tools that never embed, but Sign PDF would fetch `picture-pages-*.js`, one more request.
- **A file of its own.** Two importer chunks would split it into `png-image-*.js`, a new request for three tools.

Cost: Compress PDF, Compress to a target size and Extract images also fetch `picture-*.js` and carry about 1.2 to 2 KB gzip they never run. `picture-*.js` is 4,106 B gzip on the last local build. Stop rule: more than 2.5 KB gzip growth (decision 10). Task 4.1 records the measured growth and `npm run weigh`'s most fetched after a pick (stage 1, A7).

### 7. Callers and colour profiles

- `addPicturePage`'s PNG branch calls the step instead of `doc.embedPng` and `image.embed()`. It names the returned reference on the page as before.
- A colour profile (RGB only, `pngProfile`, unchanged) becomes `/ColorSpace [/ICCBased …]` for an RGB image. For a passed-through palette it becomes the `/Indexed` base: `[/Indexed [/ICCBased …] hival <palette>]`. Grey keeps none, as today.
- **Profiles are packed by `zlibDeflate` at level 1, always** (stage 1, A1), PNG and JPG alike, instead of `doc.context.flateStream` (level 6). They are small (at most 4 MiB) and their inflated size counts in decision 4's units. Every output with a profile changes in its profile stream's bytes only: `profile.png`, `p3.jpg`, `tall.jpg` and `wide.jpg` among the fixtures, each listed with its size at task 3.5.
- `images-to-pdf.ts` makes the `PngJob` from all files' sizes, counts the files (decision 4) before the first page, and passes `start` from its copy of `inflateFrom`.
- `sign-pdf.ts`'s `pictureParts` calls the step on its scratch context instead of `PngEmbedder.for` and `embedIntoContext`, and keeps the streams' bytes and entries as today. The JPG branch is unchanged.
- `webp-tiff-to-pdf.ts` as decision 8.
- `item-pictures.ts` embeds nothing yet. `add-edit-pdf-images` must put pictures in through this step (recorded in CLAUDE.md at archive).

### 8. WebP and TIFF to PDF's read-time cost for JPG and PNG inputs

Its PNG inputs had no `cost`, so its shared budget ignored them. Now, in its own units (decoding bytes plus `packWeight` × bytes packed), from `pngHeader`:

- **Passed-through candidate:** its unpacked size.
- **Decoded PNG:** its unpacked size, 4 × pixels, and `packWeight` × (c × pixels).
- **Profile:** its most inflated size, at `packWeight`.
- **JPG:** its profile's bytes at `packWeight`, else 0.

`inspect` checks a file's own cost against the budget before `pngDataFits`: past it, the existing `too-large` reason `work`, with no inflating. Otherwise `ready` with that `cost`, so `overSharedBudget` and the job's check agree. This narrows in effect the owner's 30 Nov 2026 limit for this held tool, as `bound-fflate-packing` did.

**Its advice for a PNG past the budget** (stage 1, U7). Its `workAloneAdvice` is scanning-app advice ("Open it in a scanning app, save it as several smaller files, and add those."), which fits a TIFF, not a PNG. Photo-app advice ("Open it in a photo app, save a smaller copy, and add the copy.") would need the file's kind on the `too-large` outcome or a new reason, with the worker's outcome guard, the page's state and the registry test widened for one held tool. The agent's call: not cheap, so not built here. It is recorded for the held tool's text review in issue #7.

### 9. Guards and loading checks

- **Scanner test** (the shared comment-stripping scanner, `tests/unit/engine-code.ts`), each with a positive control. It fails on:
  - `embedPng` in any `.ts` file under `src/engines/` and `src/workers/`;
  - `PngEmbedder` outside `png-image.ts`;
  - `embedIntoContext` in `png-image.ts` outside the one call behind the budget check, marked by a fixed comment the test looks for;
  - `flateStream(` anywhere in `picture-pages.ts` or `png-image.ts` (stage 1, A1); pdf-lib's own calls happen only inside the marked `embedIntoContext`;
  - a value import of `@cantoo/pdf-lib` in `png-image.ts` (types only, stage 1, A2).
- **Capture test** over Image to PDF, Sign PDF and WebP and TIFF to PDF on every picture fixture and every crafted shape. It wraps pdf-lib's `PngEmbedder.for`, `embedIntoContext` and `PDFContext.prototype.flateStream` for the whole job and checks that:
  - no passed-through PNG is given to `for`;
  - the RGB and alpha handed to `embedIntoContext` add up to at most 32 MiB a job;
  - every `flateStream` call happens inside the marked `embedIntoContext`, and their data adds up to at most 32 MiB a job: none for profiles, none anywhere else.
- **`check:worker`:**
  - `png-image.ts` is imported only by `picture.ts`;
  - there is no `png-image-*.js`;
  - its marker sentence is in `picture-*.js` only and not in the worker file;
  - `picture-*.js` imports only `zlib-*.js` (stage 1, A2): not the pdf-lib file, not the fflate chunk, not the qpdf wrapper's file, not `pack`.

### 10. Ordinary files, timed tests and stop rules

**Fixtures:** every picture engine on every file in `tests/fixtures/pictures/`, `tests/fixtures/item-pictures/` and the WebP and TIFF set, and Sign PDF on every PDF fixture with every PNG signature, compared with `main`.

- Every differing output is listed with its size before and after.
- Every PDF passes `qpdf --check`, and every Flate stream reads under strict zlib (`tests/unit/strict-flate.ts`), Sign PDF's PDFs with passed-through PNG signatures included (stage 1, P7).
- Every passed-through image is drawn by PDF.js and decoded by Node's zlib with its predictor, and compared pixel for pixel with pdf-lib's decoding of the same PNG.

**Ordinary sets, each must convert in Image to PDF**, with at least 15% of its limit to spare:

- 60 synthetic phone screenshots of 1,170 × 2,532 RGBA, opaque. Measured at stage 1 at 186 KB each (smaller than real ones, so the stricter case): 888 M units against a limit of 1,220 M (73%).
- 20 synthetic 3,840 × 2,160 RGBA screenshots, opaque, measured at 351 KB each: 830 M units against 1,016 M (82%). A set of 20 such screenshots averaging under about 165 KB each would be refused; none was seen.
- 120 MB of plain and RGBA PNGs (the "Large files" scenario);
- a 48 MP RGB PNG;
- a 16-bit RGBA PNG of 24 MP;
- `huge.png` (16,000 × 16,000 grey, 249 KB: 64 M units). It now converts by passing through. On `main` it ran out of memory.

**Timed tests:** one file per shape, as in the two packing changes, Node, shortest of two rounds. The reference is the same job with the crafted data replaced by zeros of the same size and kind. The bound is `1.5 × reference + 32 MiB × measured pdf-lib worst ms per MiB + units used × measured worst ms per unit + 2 s`, under a 30 s ceiling.

| Shape | Tool | `main` |
| --- | --- | --- |
| two 6,000² RGB PNGs of identical two-valued rows (passed through) | Image to PDF | about 40 s |
| 6,000² RGBA PNGs of identical two-valued rows, up to the budget | Image to PDF | about 25.5 s a picture |
| 4,000² 1-bit palette PNGs with `tRNS`, random, up to the budget | Image to PDF | about 7 s a picture |
| one past the budget: refused before decoding, under 1 s | Image to PDF | pdf-lib's time |
| a header bomb at reading: refused under 100 ms | Image to PDF | about 2.3 s a MB |
| a 6,000² RGBA signature of identical two-valued rows | Sign PDF | about 26 s |
| an RGB PNG of identical two-valued rows beside TIFF pages | WebP and TIFF to PDF | about 20 s |

Each fails first against `main`, or is recorded as a bound only.

**End to end** (stage 1, U5, P6): in Image to PDF, a job past the budget with several files listed shows the plural sentence; with one file listed, the one-file sentence. In each, the failure heading takes focus, the sentence is announced, "Go back to your files" (or "Go back to your file") returns the same list in the same order, and the main button works again. A lone file past its budget is refused when read, with its row reading "Too large to convert" and the one-file words.

**Stop rules (stop and decide, recorded under Build decisions):**

- an ordinary set refused, or with less than 15% of its limit to spare, or past 30 s (a hard stop, stage 1, U1: no figure may be chosen that refuses one);
- no figures for which both the ordinary sets and the crafted time bound hold: the plan stops and goes back to planning;
- Sign PDF reaching `OverBudget` on any picture `pdfLibWork` allows (stage 1, U8);
- any decoded-path output on a fixture not byte for byte as before, its profile stream aside;
- any passed-through pixel that differs;
- a published fixture output more than 5% larger;
- `picture-*.js` growing more than 2.5 KB gzip;
- any page's request list changing.

**Recorded, not a stop:**

- outputs past the pdf-lib packing budget being larger at level 1;
- profile streams packed at level 1;
- `huge.png` and other very large plain PNGs now converting;
- the unit suite's time.

### 11. Page words

`/png-to-pdf` changes in two places, both drafts for the owner's text review (issue #7). The page stays at 500 words or under (the page-text test; 426 words now, 445 after, counted as the test counts). No other page's words change: `/png-to-pdf`'s and `/image-to-pdf`'s "kept without loss" and 16-bit sentences stay true, and no other picture page says there is no limit.

- **"Why is the PDF bigger than my PNG files?"** (stage 1, P3, U4) says "In the PDF each pixel is stored in full colour", which stops being true for plain PNGs. It becomes:

  > "Many PNGs keep their own compressed data in the PDF, so their pages are about the size of the files. Some, such as PNGs with see-through parts, are stored in full colour instead, which can make a page several times larger. If the PDF is too big to send, compress it afterwards."

  A point for the text review: many phone and computer screenshots are saved with an alpha channel even when nothing is see-through, and go the decoded path, so even "Many" may overstate.
- **"Is there a limit on size?"** (stage 1, P2, U3) says "There is no fixed limit", which stops being true. Its first sentence becomes, keeping the notice sentence after it:

  > "There is no limit on file size, as the work happens on your device. A very large picture, or a set of them, can be too much to convert at once; the page then says what to do."

Registry words added for Image to PDF (stage 1, P6): `tooLarge` with `row` "Too large to convert", `work` "would take this tool past what it can convert in one go." and `workAloneAdvice` "Save a copy with fewer pixels, and add the copy." The `tooLarge` type's page, pixel and shared-budget words become optional, as Image to PDF can give only reason `work`; `tooLargeNotice` falls back to the shared cannot-read words if a reason's words are missing (never expected). WebP and TIFF to PDF's existing registry tests keep its full words required; a unit test checks Image to PDF's reading gives only reason `work`.

Screenshots (stage 1, U6): `/png-to-pdf` at 360 and 1280 px, light and dark, plus the over-budget failure (several files and one file) and the one-file reading refusal row, at 360 and 1280 px, light and dark, saved in the scratchpad and attached to the pull request. Wrapping at 360 px is checked by eye on each.

### 12. Requests

No request list changes. The no-upload and uniform-requests tests run for `/jpg-to-pdf`, `/png-to-pdf`, `/image-to-pdf`, `/sign-pdf`, and `/webp-to-pdf` and `/tiff-to-pdf` in the full build. A file refused at reading fetches what any read fetches today.

## Stage 1 review

Each finding and what the plan now does. Figures are from Node 22.23 on the agent's machine, with the scripts in the session's scratchpad (`png/u1.mjs`, `u1b.mjs`, `cand.mjs`, `sim.mjs`, `mem.mjs`); task 3.3 measures again on the built code.

- **S1, reading is unbounded.** Decision 4, "When it is counted": a lone file's units are checked from its header before `pngDataFits`, and a file past them gets `too-large`/`work` with no inflating; Image to PDF declares `'too-large'`. The job counts every file before any inflate or check, pinned by a test. A header-bomb reading test fails first against `main`.
- **S2, chunk ambiguity.** Decision 5: second PLTE, second tRNS, PLTE or tRNS after the first IDAT, IDATs not consecutive, second IHDR. Every reader; no fixture changes.
- **S3, data after the stream.** Decision 2: our code finds where the deflate data ends (fflate's pinned `Inflate` state) and needs exactly the Adler-32 after it. Tests show the shape falls back to decoding in Chromium and Firefox (task 6.1); Safari and iOS Safari go to issue #7.
- **S4, objects built as text.** Decision 1: `PDFRawStream.of`, `context.obj`, `PDFHexString` for the palette; a fixture whose palette holds `( ) \` CR LF, with `qpdf --check`.
- **S5, state of the check.** Decision 2: no decoded output kept; count, filter bytes and running Adler-32 in `take`; stops past the header size. About 21 MB resident growth on 1 GiB in Node, pieces of at most 16 KiB.
- **A1, profiles.** Decision 7: profiles through `zlibDeflate` at level 1, PNG and JPG; their inflated size in the units; capture test on `flateStream` for the whole job; scanner refuses `flateStream(` in both files. Output changes named.
- **A2, built-file rules.** Decision 9: `picture-*.js` imports only `zlib-*.js`; `png-image.ts` imports pdf-lib as types only.
- **A3, private copies.** Decision 2: `unpack` and `inflateFrom` copied unchanged; a test compares bodies without comments and runs both `unpack`s on the same inputs, past 128 KiB too.
- **A4, one header description, one `OverBudget`.** Decision 4.
- **A5, pdf-lib's private field.** Decision 1 names `image.rgbChannel` and `image.alphaChannel`; the pin test covers them.
- **A6, the step's arguments.** Decision 1: `(context, file, { lib, fflate, start, job })`.
- **A7, placement and size.** Decision 6: kept; comment at the re-export; measured growth and `weigh` recorded at task 4.1.
- **P1, the "Very large pictures" requirement.** Modified in both tools' spec deltas: the notice stays; a job or file past the work budget is refused; the out-of-memory scenario uses a decoded PNG, as `huge.png` now passes through.
- **P2, P3, U3, U4, page words.** Decision 11.
- **P4, the departure.** Decision 4 names it.
- **P5, CLAUDE.md entry 71.** tasks.md, "Workflow follow-up".
- **P6, U2, one-file words.** Decision 4 and the spec delta's scenarios; an e2e case (task 6.1).
- **P7, Sign PDF's outputs.** Decision 10 and task 3.5.
- **U1, ordinary sets.** Units re-derived (decision 4). Measured, decode plus level-1 packing, in ms per million units with the new units: crafted RGBA two-valued rows 16 to 22; crafted letters at random 21; 1-bit palette with `tRNS` 17; grey with `tRNS` 13; passed-through two-valued rows 21.5 and zeros 22.5 (both inflates, simulated jobs); phone screenshot 13.4; 4K screenshot 11; flat design export 9; photos as PNG 24 to 29 (large files, paid by growth). Simulated jobs at the 640 MiB base: passed-through rows 31 files, 837 M units, 18.0 s; decoded RGBA rows 3 files, 540 M units, 10.8 s; plus at most 6.4 to 9 s of pdf-lib level 6, about 24 to 27 s at worst. Level 6 against level 1 on the same pixels: flat export 8.7 against 5.7 ms per MiB, photos about equal, crafted 100 to 180 against 11 to 19. Both sets now fit with margin (decision 10); refusing an ordinary set is a hard stop.
- **U5, failure test.** Decision 10, "End to end".
- **U6, screenshots.** Decision 11 and task 8.1.
- **U7, WebP and TIFF advice.** Decision 8: recorded for issue #7, not built.
- **U8, Sign PDF proof.** Decision 4 and a stop rule in decision 10.

## Risks / Trade-offs

- **[Readers and PNG predictors]** → `/Predictor 15` with 1 to 8 bits and `/Indexed` is in PDF 1.2 onward and common (img2pdf and pdfkit write it). Tests draw every passed-through fixture with PDF.js and decode it with Node. The hand checks in Acrobat Reader, Preview, Chrome, Firefox and Safari go to issue #7.
- **[Strict check and browser differences]** → Any refusal or missing decompressor falls back to decoding. Nothing is refused for it. Trailing data is found by our own count, not the browser's. Safari and iOS Safari are hand checks.
- **[pdf-lib's and fflate's private fields]** → Both versions are pinned exactly. A test fails on any shape change.
- **[A refusal where none was]** → It counts work, not size. The ordinary sets are a hard stop rule. The words exist and keep the list.
- **[Reading a file within its budget]** → A lone small candidate at its limit can still hold "Getting ready" about 5.6 s in Node while `pngDataFits` inflates it. Recorded.
- **[Larger outputs past 32 MiB]** → Level 1 is at most about 7.5 times larger on the flattest synthetic screenshots and equal on photos. Recorded. A later grant-based allowance without a new request could narrow it.
- **[Bytes on tools that never embed]** → 1.2 to 2 KB gzip on `picture-*.js`. Stop at 2.5 KB.
- **[Very large plain PNGs now convert]** → For example `huge.png`, 256 MP. The PDF holds the PNG's own data and readers decode it. The 50 MP notice still shows.

## Threats considered

- **Malicious PNG:**
  - data that packs slowly at level 6: bounded by decision 3;
  - many such pictures, or 1-bit palettes that grow 32 times on decoding: bounded by decision 4, from headers before decoding;
  - a header claiming a huge size over a tiny zero-filled stream: refused at reading before any inflate (decision 4);
  - a second IHDR, PLTE or tRNS, a PLTE or tRNS after IDAT, split IDATs: damaged (decision 5);
  - zlib data fflate reads but strict readers refuse, junk after the stream: decoded instead (decision 2);
  - a palette with too few entries: padded to draw as today;
  - a PLTE that is not whole: decoded instead;
  - palette bytes that would end a string: written as hex (decision 1);
  - a large colour profile: at most 4 MiB, counted and packed at level 1 (decision 7);
  - text and animation chunks: still never reach pdf-lib (`pngForPdf`).
- **Oversized file:** the budget grows with input at 48 units a byte, about 1.1 s a MB on the slowest shape. The pdf-lib budget does not grow.
- **Hostile file name:** not read by this change; the one-file sentence shows the name as text, as every row does.
- No new dependency, request, storage, page or server.

## Migration Plan

No migration. Outputs change as recorded. Rolling back restores pdf-lib's embedding.

## Open Questions

None for the owner.

## Left for later

- One shared strict-unpack helper for `listing-estimate.ts` and `png-image.ts` that brings no file to pages that do not fetch it.
- Folding `walkPng` and `picture-work.ts`'s header walk into one.
- A packing allowance with grants for tools that load no qpdf, without a new request, so decoded PNGs past 32 MiB can pack at level 6.
- Read-time words for Image to PDF's shared work budget across several files, if the owner wants that refusal before the button (a lone file is refused at reading now).
- Photo-app advice for a PNG past WebP and TIFF to PDF's budget (decision 8, issue #7).
- Keeping a grey PNG's grey colour profile now that grey stays grey.
