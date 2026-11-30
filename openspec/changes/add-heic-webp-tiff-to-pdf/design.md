# Design

## Context

Image to PDF (entry 7) turns JPG and PNG into one PDF of A4 pages with `@cantoo/pdf-lib`, loaded late; a JPG goes in as its own data, a PNG losslessly; `picture.ts` reads and cleans pictures without decoding them, `picture-thumbnail.ts` draws JPG and PNG thumbnails with the browser's decoder (`decodePicture`, `createImageBitmap`) on an `OffscreenCanvas` in the worker. Compress PDF already decodes and saves JPGs again through the worker's `canvas.jpeg` and `encodeJpeg`. A PDF can hold JPG data (`/DCTDecode`) and raw pixels under Flate, but has no WebP filter, so lossy WebP must be decoded and saved again. HEIC is left out (owner, 29 Nov 2026) and is only recognised, to refuse it.

The first measurements below were made on 29 Nov 2026 in this repo's Playwright Chromium (HeadlessChrome 153.0.8010.12), in a dedicated worker, against a stand-in server on port 4399 in a separate worktree, with sample files made by Pillow 12.3.0 (libwebp 1.6.0, libtiff 4.7.1) and pillow-heif 1.9.0 (libheif 1.23.7, x265). Firefox and WebKit are **not installed** on this machine (`/opt/pw-browsers` holds Chromium only, and `playwright install` was not run), so neither was measured; where they are named below, the source is vendor documentation and is marked so. Stage 1 added the measurements under "Job-time measurements".

## Measurements

### What the browser decodes in a worker

| Check (Chromium 153, worker) | WebP | HEIC | TIFF |
| --- | --- | --- | --- |
| `createImageBitmap(blob)` | lossy, lossless, see-through and animated all decode; the animated file gives its first picture | "The source image could not be decoded" for plain, see-through, sequence and turned files | refused for every compression tried: none, LZW, PackBits, Deflate, JPEG, Group 3, Group 4, CMYK, RGBA, 16-bit grey, palette, multi-page |
| `ImageDecoder.isTypeSupported` | true | false (`image/heic` and `image/heif`) | false |
| `ImageDecoder` frame count | 1, or 2 with `animated: true` for the animated file | NotSupportedError | NotSupportedError |
| `OffscreenCanvas.convertToBlob` type | encodes `image/webp`, `image/jpeg`, `image/png`; `image/tiff` and `image/heic` fall back to PNG | | |

Firefox (documentation, not measured): WebP since 65, no HEIC, no TIFF. Safari (documentation, not measured): WebP since 14 on macOS 11, HEIC since Safari 17, TIFF through the system's image library; whether each works in a worker's `createImageBitmap` must be checked by hand (issue #7).

### Decode bombs (Chromium)

- A 10,308-byte lossless WebP claiming 16,383 × 16,383 pixels: decoded in 0.72 s, drawn on a canvas by 1.36 s; browser memory grew by about **2,060 MB**. A 477 KB lossy one of the same size: 0.99 s decode.
- The same two files with `resizeWidth: 100, resizeHeight: 100`: still about **1,353 and 1,367 MB** of growth and 1.4 to 1.9 s. Asking for a small result does not make the decoder decode less. So the header must be read and a limit applied before the decoder sees the file, for thumbnails too.
- A 60,000 × 60,000 one-bit Group 4 TIFF is 390,122 bytes: 3.6 billion pixels, 450 MB at one bit, 14.4 GB as RGBA. Our own TIFF reader decides how much it unpacks.

### A real-sized photo (Chromium)

A 4,032 × 3,024 (12.2 megapixel) lossy WebP of 926,970 bytes: decode 106 to 120 ms, JPG at quality 92 by `convertToBlob` 118 to 121 ms giving 1,847,922 bytes, `getImageData` 44 ms, growth about 100 MB. Stored without loss (Pillow, zlib level 6, RGB) it would be 20,050,601 bytes.

### See-through pixels through the browser

A lossless WebP of 256 pixels of one colour (200, 100, 37) with alpha 0 to 255: read back through a canvas, and through `ImageDecoder` and `VideoFrame.copyTo` with `premultiplyAlpha: 'none'`, 196 and 197 of 256 pixels came back with changed colour (for example alpha 3 gave 170, 85, 0). Chromium keeps decoded pictures premultiplied. Drawn over white, the difference is at most 1 in 255 in each colour; the spec's lossless rule for see-through WebP is stated over white for that reason.

### Candidate decoders (npm metadata and packed tarballs; nothing installed, nothing run)

| Package | Version, released | Licence | Kind | Size by gzip | Covers | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `libheif-js` | 1.23.5, 4 Oct 2026 | LGPL-3.0 (libheif, libde265); dav1d inside is BSD-2-Clause | Emscripten WebAssembly | `libheif.wasm` 482,812 B + `libheif.js` 29,054 B (the inlined `libheif-bundle.js` is 717,100 B; the asm.js build 764,216 B) | HEIC (HEVC by libde265), AVIF (dav1d), grids, transforms, alpha | Maintained (releases in 2025 and 2026). Loader has no `eval` or `new Function` (searched). Has libheif's security limits (box counts, image size, memory blocks). libde265: published heap overflows, e.g. CVE-2024-38949 and CVE-2024-38950 (2024), fixed upstream in 1.0.16 to 1.0.19 per Debian; which libde265 the package builds must be checked at stage 1. Running it in Node to time it was refused in this session, so its speed and memory are **not measured** |
| `heic-to` | 1.6.7, 27 Oct 2026 | LGPL-3.0 | WebAssembly (libheif) | tarball 6.3 MB | HEIC | Same libraries, larger package |
| `heic2any` | 0.0.4, last change Mar 2023 | MIT wrapper around an LGPL libheif build | asm.js | 2.7 MB unpacked | HEIC | Not maintained; dropped |
| `utif2` | 4.1.0, May 2023 | MIT | JavaScript | `UTIF.js` 30,767 B, plus `pako` | Every TIFF compression including CCITT and old JPEG | No release for 3.5 years; inflates with `pako.inflateRaw` and no output limit; no bounds checks of note. Dropped |
| `tiff` (image-js) | 7.1.3, 18 Dec 2025 | MIT | TypeScript | about 9.7 KB | none, LZW, Deflate | Maintained, but throws "Unsupported Compression" for CCITT Group 3 and PackBits, and has no JPEG or Group 4. Dropped: it would cover the easy half only |
| `geotiff` | 3.0.5, 11 Mar 2026 | MIT | JavaScript, with eight dependencies | 3.8 MB unpacked | GeoTIFF; no CCITT | Too large for this job; dropped |

No other existing code decodes HEVC. HEVC patents: the Access Advance FAQ says HEVC software downloaded by users needs a licence (its 2016 "royalty-free software" statement is contradicted by the current FAQ). This is why HEIC went to the owner, who left it out on 29 Nov 2026.

The HEIC rows stay as the record for a later change, should the owner revisit the decision of 29 Nov 2026.

### Job-time measurements (stage 1, 29 Nov 2026)

**A WebP job in Chromium** (decode with `colorSpaceConversion: 'none'`, draw onto a canvas of at most 16,777,216 pixels with `imageSmoothingQuality: 'high'`, JPG at 0.92, canvas released), growth of all Chromium processes, sampled every 30 ms:

| WebP | Pixels | Canvas | Time | Growth |
| --- | --- | --- | --- | --- |
| 4,032 × 3,024 lossy, 0.93 MB | 12.2 M | 4,032 × 3,024 | 295 ms | 109 MB |
| 8,192 × 6,144 lossy, 90 KB | 50.3 M | 4,729 × 3,547 | 591 ms | 352 MB |
| 10,000 × 10,000 lossy, 179 KB | 100 M | 4,096 × 4,096 | 1,563 ms | 741 MB |
| 16,383 × 16,383 lossless, 10 KB | 268 M | 4,096 × 4,096 | 2,085 ms | 2,024 MB |
| 16,383 × 16,383 lossy, 477 KB | 268 M | 4,096 × 4,096 | 2,384 ms | 2,050 MB |

About 7.5 bytes a pixel. No page crashed on this machine (Playwright's `crash` event was watched). A phone's tab limit is far lower, and running out of memory inside the browser's decoder ends the renderer, not a JavaScript call, so the worker's out-of-memory sentence cannot catch it. The owner chose to refuse above 100 million pixels (CLAUDE.md: Owner decisions, 30 Nov 2026).

**WebP turns:** a lossless 64 × 48 WebP with EXIF Orientation 6, decoded with `imageOrientation: 'from-image'` and with `'none'`, gave 64 × 48 with the red corner top left both times: Chromium does not apply a WebP's EXIF turn.

**Deflating TIFF pixels in bands** (Node 22, `fflate` streaming `Deflate` at level 6, 4 MiB bands, `process.resourceUsage().maxRSS`):

| Input | Output | Time | Peak |
| --- | --- | --- | --- |
| 256 MiB incompressible | 268,492,836 B | 8.6 s | 377 MB |
| 512 MiB incompressible | 536,985,752 B | 17.0 s | 630 MB |
| 512 MiB of zeros | 525,327 B | 3.2 s | 102 MB |
| 1,024 MiB of zeros | 1,050,655 B | 5.9 s | 94 MB |

So about 30 MiB/s for noise and 170 MiB/s for blank pages; memory is the band plus the output.

## Decisions

### 1. A new tool, `webp-tiff-to-pdf`

Group `to-pdf`, phase 2, after Flatten PDF in the registry (the registry lists phase 2 tools in catalogue order after phase 1; within the "Convert to PDF" group it comes right after Image to PDF), a new tool by the owner's decision of 29 Nov 2026 (CLAUDE.md: Owner decisions, 29 Nov 2026).

**The id and name** (the agent's choice, named in the proposal): `webp-tiff-to-pdf`, and "WebP and TIFF to PDF" wherever one name for the tool is needed; each page keeps its own name. It names what is built and nothing the tool turns away. The id is internal, so a later change that adds HEIC can rename or keep it at small cost. **Departure from the catalogue row**, recorded: the row is "HEIC, WebP, TIFF to PDF" with `/heic-to-pdf`; HEIC is left out by the owner, `catalogue.ts` keeps the slug unpublished, and the catalogue test names it as left out by the owner (a published one fails).

The pages take WebP, TIFF, **and JPG and PNG**, treated exactly as Image to PDF treats them.

### 2. Shared code moves first, and what splits

Before this change, in its own pull request with no change in behaviour (as entries 27, 29 and 33):

- `a4`, `pointsPerPixel`, `Placement`, `place`, `alternateFor` and Image to PDF's per-picture embed steps move into `src/engines/picture-pages.ts`;
- `encodeJpeg` (with its types) moves from `shrink.ts` into `picture.ts`, beside `walkJpeg` and `jpegForPdf`, so this tool never pulls in `shrink`, `plain` or `qpdf`; `shrink.ts` imports it from there. Its two helpers move with it: `isWhole` is copied into `picture.ts` as a private one-line guard (`shrink.ts` keeps its own, which it uses elsewhere), and the sentence `cannotRedo` moves into `picture.ts` and is exported for `shrink.ts`, so `picture.ts` never imports `shrink.ts` (a `check:worker` rule).

Outputs byte-identical: Image to PDF on its fixtures; Compress PDF and Compress to a target size on every fixture (trailer `/ID` aside, as entry 29). With one importer, `picture-pages.ts` stays inside `images-to-pdf-*.js`.

**In this change** this tool becomes its second importer, so `picture-pages-*.js` becomes its own built file. Both engines import it statically, so it is fetched with the engine, at the pick, not at the main button: Image to PDF's pick fetches one more file (`picture-pages`); this change names it, updates Image to PDF's no-upload allowlist and its `uniform-requests` lists, and adds a `check:worker` rule that `picture-pages` is one file, imported only by these two engines. Which phase each file falls in follows the build and is written from it at stage 2. `picture.ts` grows by `encodeJpeg` (a few hundred bytes); every tool that fetches `picture-*.js` today keeps the same set of files.

### 3. The registry entry and words

- Pages: `webp-to-pdf` ("WebP to PDF", summary "Turn WebP pictures into one PDF.") and `tiff-to-pdf` ("TIFF to PDF", summary "Turn TIFF scans and faxes into one PDF."); no `heic-to-pdf`. Titles, headings and sentences as the spec gives; descriptions:
  - `/webp-to-pdf`: "Turn WebP pictures into one PDF, in the order you choose. The pictures stay on your device and are not uploaded."
  - `/tiff-to-pdf`: "Turn TIFF scans and faxes into one PDF, every page included. The files stay on your device and are not uploaded."
- `accepts`: `image/webp`, `image/tiff`, `image/jpeg`, `image/png` (media types only; decision 10).
- Widget words as Image to PDF's, except:
  - `acceptsName: 'a WebP, TIFF, JPG or PNG picture'`; `refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.'`;
  - a new optional `heicRefusal: { one: 'is a HEIC photo, which this tool cannot read.', adviceOne: 'Open it in a photo app, save a copy as a JPG, and add the copy.', adviceMany: 'Open them in a photo app, save copies as JPGs, and add the copies.' }` (decision 6);
  - `unsupportedAdvice: 'Open it in a photo or scanning app, save a copy as a PNG or JPG, and add the copy.'`; `damagedAdvice: 'Open it in a photo app, save a copy, and add the copy.'`;
  - `listNote: 'Each picture, and each page of a TIFF, becomes one page, in this order.'`;
  - `listPages: 'when-several'`: a row shows "3 pages, 1.2 MB" when a file has more than one page and "300 KB" for one page, never reordered; the summary keeps the total ("2 files, 4 pages, 1.5 MB."), pinned by a test;
  - `resultPages: 'sum'`, `outputSuffix: ''`, `resultNotes` as Image to PDF's.
- `related`: `jpg-to-pdf`, `merge-pdf`, `compress-pdf`, `pdf-to-jpg`, `rotate-pdf`.
- The "Convert to PDF" hub's sentence becomes "Tools that turn JPG, PNG, WebP and TIFF pictures into a PDF." (`add-search-basics`: a tool joining a group updates its words).

### 4. Reading a WebP: `src/engines/webp.ts`

A pure module, no library, no decoding. `readWebp(bytes)` walks RIFF: `RIFF` size within the file (a smaller file is damaged; bytes after the RIFF are never given to the decoder), `WEBP`, then chunks, each length within the RIFF, padded to even, at most 10,000 chunks.

- `VP8 ` (lossy): key-frame bit, start code `9D 01 2A`, 14-bit width and height above 0. `VP8L` (lossless): signature `0x2F`, 14-bit width − 1 and height − 1, version 0. `VP8X`: flags and 24-bit canvas sizes; `ICCP`, `ANIM`/`ANMF`, `ALPH`, `EXIF`, `XMP ` and unknown chunks noted.
- A still extended file must hold exactly one `VP8 ` or `VP8L` whose size equals the canvas, else damaged. An animated file's canvas must be at most **16,383 a side** (else damaged), and its first `ANMF` frame must lie inside the canvas.
- Outcome: `{ width, height, lossless, alpha, animated, profile? }`; `lossless` for a `VP8L` picture or first frame.
- **The bytes the decoder gets** are rebuilt: `RIFF` with a new size, `WEBP`, `VP8X` with the EXIF, XMP and ICC flags cleared, then for a still picture its `ALPH` and `VP8 `/`VP8L`, and for an animated one `ANIM` and the **first `ANMF` only**. `EXIF`, `XMP `, `ICCP`, unknown chunks, later frames and trailing bytes are left out. The profile goes separately through `profileColourOnly`.
- **No turn:** a WebP's EXIF orientation is not read and not applied, in the thumbnail (decoded with `imageOrientation: 'none'`) or the job, so every browser shows the page as Chromium shows the file (measured: Chromium ignores it). The WebP page text says a turned photo may need Rotate PDF.
- **A browser that cannot decode WebP in a worker** (Safari is unmeasured): the engine holds a known-good 1 × 1 WebP as constant bytes; the first WebP read in a worker decodes it once through `decodePicture`. If that fails, every WebP is `unsupported` with "<name> cannot be read in this browser." and "Try another browser, or save it as a PNG or JPG first." (a new optional widget word, `browserCannot`), and no request is made. If the check passes and a real WebP fails, it is damaged (spec words).

### 5. Reading a TIFF: `src/engines/tiff.ts` and `src/engines/ccitt.ts`

Our own code, no new dependency (decision 15).

**Header and directories.** `II*\0` or `MM\0*` (BigTIFF refused as unsupported). The IFD chain: each offset inside the file, read once (a set of seen offsets: a loop is damaged at once); at most 100,000 directories, 1,000 entries each and **2,000,000 entries in all**; each value inside the file; products checked for overflow. A directory with `NewSubfileType` bit 0 (reduced-size copy) is skipped; `SubIFDs`, EXIF, GPS and interoperability directories are never followed.

**What is taken** (everything else `unsupported`):
- `Compression` 1, 2 (modified Huffman), 3 (Group 3, T4Options 1D or 2D, fill bits allowed, no uncompressed mode), 4 (Group 4, no uncompressed mode), 5 (LZW, MSB-first; the old LSB-first form refused), 7 (JPEG, decision 7), 8 and 32946 (Deflate), 32773 (PackBits). Refused: 6 (old JPEG), 34712, 34925, 50000, 50001, JBIG and maker codes.
- `Predictor` 1, or 2 for 8- and 16-bit samples.
- `Photometric` 0 and 1 at 1, 2, 4, 8 or 16 bits; 2 (RGB) at 8 or 16; 3 (palette) at 1, 2, 4 or 8 with a `ColorMap` of 3 × 2^bits entries; 5 only with `InkSet` 1 and four inks at 8 bits; 6 (YCbCr) only with JPEG. Refused: CIELab, ICCLab, LogLuv, `SampleFormat` other than 1, mixed bit depths.
- **`SamplesPerPixel`** is at most 5 and equals the photometric's base count (1, 3 or 4, palette 1) plus `ExtraSamples`' count; at most one extra sample is taken (1 associated or 2 unassociated alpha, as a soft mask) and it must be last; any other extra-sample shape is unsupported.
- `PlanarConfiguration` 1 and 2. Strips, or tiles with `TileWidth` and `TileLength` multiples of 16; the tile count must equal ceil(w / tw) × ceil(h / th) × (planar 2 ? samples : 1), and tile area times count must not exceed the picture padded to whole tiles. A missing `StripByteCounts` is damaged.
- **Strip and tile ranges:** every offset plus count inside the file; at most 1,000,000 in all; sorted by offset and checked in one pass (n log n): ranges that overlap are damaged (so they also sum to no more than the file length).
- `Orientation` 1 to 8 (anything else 1), applied through `orientedMatrix`, as for JPGs.

**Unpacking, in bands.** A page is unpacked strip by strip (tile row by tile row) into a band of a **fixed 4 MiB**, each band handed on before the next is made; no strip or tile unpacks past its stated size or past **64 MiB**. Deflate goes through fflate's `Inflate` with `pushPieces` (zlib.ts), counted against the stated size (at read time by `deflateFits`, within one 1 KiB piece of input and 1 KB past it); LZW and PackBits by small loops stopping at the stated size; CCITT by `ccitt.ts`, one row at a time. A short strip is padded with white, as libtiff does.

**Linear-time rules,** each with a test:
- **CCITT:** the reference positions b1 and b2 are searched forward only from the last position; every mode either advances a0 or consumes input bits; an a1 at or before a0 (other than the start of a row) is damage; run lengths are checked against the width; fill bits and EOL/RTC codes consume input; the row count stops at the stated rows.
- **LZW:** the table is kept as prefix and suffix pairs (4,096 entries), never as copied strings; a code is emitted by walking prefixes into a fixed buffer.
- **Every loop step consumes input or writes output**, so a stream of only fill bits, EOL/RTC codes, zero-length runs, ClearCodes or PackBits no-ops (`0x80`) ends in time linear in its length. Tests are made of exactly those streams.

**What goes into the PDF** (lossless, never scaled; decision 8):
- 1-bit grey: one Flate image at `BitsPerComponent 1`, `DeviceGray`, `/Decode [1 0]` for WhiteIsZero. CCITT pages are unpacked and stored this way, so every reader draws them alike and strips join without seams.
- 2- and 4-bit grey widened to 8; 16-bit samples by their high byte (owner question 4); palette as `/Indexed` with its table at 8 bits; RGB `DeviceRGB`; CMYK `DeviceCMYK`; associated alpha divided out, unassociated taken as it is, into a Flate soft mask (colours under see-through parts are kept, as Image to PDF keeps them for PNG).
- Rows go band by band into `deflateBands` (decision 11), never held whole.

**Which damage is found when.** At read time (`inspect`): everything about structure above, every bound in decision 9, the colour profile, and a Deflate strip's unpacked size (as `pngDataFits` does), charged to the work budget. At job time: damage inside LZW, PackBits, CCITT and JPEG data, which fails the job as damaged, naming the file.

### 6. HEIC: refused by this tool's own words

Not decoded (owner, 29 Nov 2026). `accept.ts` gains `isHeic(firstBytes)`: `ftyp` at byte 4 and a major or compatible brand of `heic`, `heix`, `heim`, `heis`, `hevc`, `hevx`, `mif1` or `msf1` within the first 32 bytes (an AVIF's `avif` brand is not HEIC). It is not an accepted type, so `looksAccepted` refuses a HEIC as any wrong-kind file, and the pick behaves as wrong-kind picks do today: the tool's fixed set still loads (uniform requests), and the file is never sent to the worker (no `inspect` message).

The refusal carries a reason: `useToolRun.ts` sorts refused names into HEIC and other **only when the tool's words carry `heicRefusal`**; without it every name is an ordinary refusal, so other tools are word for word unchanged. Shared code never checks a tool id. `failures.ts` builds the lines: one "<name> is a HEIC photo, which this tool cannot read." per HEIC, then `adviceOne` or `adviceMany` once, then the ordinary "…is not a WebP, TIFF, JPG or PNG picture, so it was not added." sentences, then `refusedAdvice` once. Tests: a mixed drop, a HEIC named `.webp`, an AVIF, and every other tool's words for a HEIC unchanged.

### 7. JPEG-in-TIFF

- `JPEGTables` at most **64 KiB**; each strip or tile is rebuilt as a whole JPG from the tables and its data and checked by `walkJpeg`: **baseline only (SOF0 and SOF1)**, 8-bit, the size the TIFF says.
- **The frame must match the TIFF, at read time and again before every decode** (stage 2, security S1: a 64 × 64 TIFF whose JPEG frame said 20,000 × 20,000 grew Chromium by 2 GB when its thumbnail was drawn). A whole-page JPG's frame must equal the page's width and height; a strip's or tile's frame width must equal the piece's width and its height must be at most the piece's rows. Anything else is damaged, in `pageOf` when the file is read, and checked again in `drawThumbnail` and in the job before each piece goes to the browser's decoder.
- **The decode cap is counted before any JPEG is looked at** (stage 2, security S4: a crafted file took 10.1 s to read). `walk` keeps a running total of redraw pieces across every directory of the file and refuses the file as over the work budget once it passes 10,000, before any `jpegPiece` or `walkJpeg` call for the page that passes it. At read time each piece is joined with the tables into one buffer allocated once per page (the largest piece), not a fresh copy each.
- **One whole JPG covering the page** goes in as JPG data, rebuilt by `jpegForPdf` (only the parts needed to draw; COM, APPn and anything else left out, in the tables and the strip), its ICC profile (TIFF tag 34675) through `profileColourOnly`.
- **Several strips or tiles** are decoded by the browser one at a time (`decodePicture`, colours as stored), each decode charged to the work budget at the larger of width × height × 4 bytes and a fixed 64 KiB (so many tiny tiles cannot slip under it), held to 64 MiB, at most 10,000 such decodes a job, drawn into place on one canvas and saved once at quality 92 (decision 8: canvas rules apply, including 2b scaling and the 100-million-pixel refusal).
- Marker texts in COM and APP1 inside both the tables and the strip are tested on both paths.

### 8. Two paths for pixels

- **Our decoder (lossless TIFF):** never scaled; rows deflated band by band; the only bounds are decision 9's. A 600 dpi A4 Group 4 page (4,960 × 7,016) stays 1-bit and exact (test).
- **The canvas (WebP, redrawn JPEG-in-TIFF):** refused at read time above 100 million pixels (owner, 30 Nov 2026); otherwise decoded with `colorSpaceConversion: 'none'` and drawn onto an `OffscreenCanvas` of at most 16,777,216 pixels, keeping its shape (`imageSmoothingQuality: 'high'` only when scaled; owner question 2b). **Scaling comes before the lossless rule:** a lossless WebP over the cap is scaled, then stored without loss at that size.
  - Lossy: saved with `encodeJpeg` (now in `picture.ts`) at 0.92. **See-through lossy WebP:** the canvas is filled white before drawing, so colours are blended over white, and the alpha (read once with `canvas.pixels` from a second draw on a transparent canvas) becomes a Flate soft mask with `/Matte [1 1 1]`; a reader un-blends the colours, so there are no dark fringes, and over the white page the result is exact.
  - Lossless: `canvas.pixels` gives straight RGBA (rounded by the browser's premultiplying, measured at most 1 in 255 over white); colour and alpha are deflated into two streams.
  - The picture's own profile (WebP `ICCP`, TIFF 34675) is kept through `profileColourOnly` when it fits; otherwise `DeviceRGB`.
- Pages are placed by the picture's original size at 96 ppi, so a scaled picture sits where the full one would.
- **Image streams are written already deflated**, through pdf-lib's `context.stream(bytes, { Filter: 'FlateDecode', … })`, never `flateStream`, so nothing is deflated twice. No Info and no XMP (`updateMetadata: false`).

### 9. Bounds and budgets, with numbers

Worked out from headers at read time, before any decoding, like `pixelWorkBudget` in Compress to a target size:

| Bound | Value | Past it |
| --- | --- | --- |
| Width and height of a TIFF page | 1 to 65,535 | refused, naming the limit |
| Decoded size of a TIFF page (rows × row bytes per plane at the stored depth after widening, plus alpha) | 256 MiB | refused, naming the limit |
| Canvas-decoded pixels (WebP, redrawn JPEG-in-TIFF) | 100,000,000 | refused (owner, 30 Nov 2026) |
| Work budget per job (and so per file): every TIFF sample unpacked at read time and at job time, plus every browser decode charged at the larger of 4 bytes a pixel and a fixed 64 KiB | 2 GiB | the file that passes it is refused before the main button |
| JPEG strips and tiles decoded by the browser, per job | 10,000 | refused as over the work budget |
| Least a TIFF page is charged against the work budget (`pageCharge`), whatever its size or path | 64 KiB, so at most 32,768 pages a job | refused as over the work budget |
| One strip or tile unpacked | 64 MiB | damaged |
| Band | 4 MiB, fixed | — |
| `JPEGTables` | 64 KiB | damaged |
| Directories / entries per directory / entries in all / strips and tiles | 100,000 / 1,000 / 2,000,000 / 1,000,000 | damaged |
| Output | `2 × total input + 16 MiB + 1.001 × lossless bytes counted in the budget` | `output-limit` failure |

**Where the shared work budget lives** (architect, stage 1 round 2). The engine keeps no state between files:

- `inspect` returns each file's **own cost**: `{ work, decodes }` (work bytes: every sample it would unpack at read and job time plus its read-time checks, browser decodes charged as above; and its browser decode count). A file whose own cost alone passes 2 GiB or 10,000 decodes, or whose page passes the page bounds, is refused by the engine as `too-large` (`reason: 'work'` or `'page'`): the "by itself" case.
- A pure function in `src/widget/budget.ts`, `overSharedBudget(files)` (with `workBudget`, `decodeBudget` and `fitsBudget`), adds up the costs of the listed, ready files **in list order** on every add, remove, "Leave this file out" and reorder. The first file whose running total passes either limit, and every later file that does not fit what is left, are marked over the shared budget (the "with others" case, decision 11a); the others are ready. It holds the main button while any listed file is over. It is called by the widget's reducer, never by the engine.
- **Removing a file gives its share back:** the function is simply run again over the files still listed, so a file marked over the shared budget becomes ready again when it now fits, with no new reading, no new request and no state in the engine (this replaces the earlier "read again"). A file refused by itself is never changed by this.
- **The job checks the total again** in the worker: the engine sums the costs of the files it is given (from their headers, as `inspect` did) and fails before decoding, with the shared-budget words, if the total passes either limit (only a page out of step could send such a job).
- Unit tests in Node for `overSharedBudget` and the reducer (add, remove, leave out, reorder, by-itself files untouched, the main button held) and for the job's own check.

Above 20,000 pages a TIFF gets the 20,000-page notice (decision 12).

**Every page costs something** (stage 2, security S2). A 12.8 MB TIFF of 100,000 one-pixel pages cost nothing against the budget, then took 797 s and 1 GB in pdf-lib, which slows down more than linearly with the page count, before failing on the output limit. Each TIFF page is now charged at least 64 KiB (`pageCharge` in `tiff.ts`; a WebP's decode already was), so a job holds at most 32,768 TIFF pages and a file like that is refused when it is read, as over the work budget by itself. The 20,001-page test file (1.3 GB of charge) still converts. No ordinary scanner file comes near it: a 600 dpi A4 fax page is charged its 4.3 MB of pixels. JPG and PNG files are not charged: each is its own listed file and one page.

**CCITT work per strip** (stage 2, security S3). The reference and coding arrays (8 × width bytes each) were allocated for each strip, so a page of one-row strips allocated 16 × width bytes per row, which the budget did not count (62.5 s at the budget). They are now allocated once per page and reused for every strip (`ccittScratch`).

**Measured as built** (stage 2, round 1, 30 Nov 2026; after the round's fixes: pieces written without joining, level 6, the page charge and the CCITT arrays). Memory is judged as for Flatten PDF and Grayscale PDF: Node's `maxRSS` (read and job each in a fresh Vitest process, whose own baseline is 97 MB) against the **1.19 GB** ceiling, and the growth of every Chromium process over the page's own, sampled every 50 ms, in the built site.

| Case | Input | Output | Node job | Node maxRSS | Chromium job | Chromium growth |
| --- | --- | --- | --- | --- | --- | --- |
| A 12 MP lossy WebP (4,032 × 3,024) | 2.7 MB | 4.3 MB | 0.9 s | 265 MB | 0.9 s | +199 MB |
| **The largest allowed page:** 9,459 × 9,459 RGB noise, uncompressed (256 MiB decoded) | 268 MB | 268 MB | 13.6 s | **943 MB** | 16.2 s | **+830 MB** |
| A job at the 2 GiB budget: 4 Deflate pages of 9,459 × 9,459 RGB zeros | 1.1 MB | 1.1 MB | 20.4 s | 202 MB | 24.8 s | +310 MB |
| 10,000 tiny JPEG tiles (100 × 100 of 16 × 16): the decode cap | 8.7 MB | 2.1 MB | 1.6 s | 204 MB | 13.6 s | +183 MB |
| A 100 MB TIFF of 25 grey pages of 2,000 × 2,000 | 100 MB | 100 MB | 5.0 s | 451 MB | 5.5 s | +280 MB |
| **The page bound:** 32,768 one-pixel pages (security S2) | 3.8 MB | 17.8 MB | **89.5 s** | 534 MB | **79.3 s** | +326 MB |
| **The budget with one row per strip:** 8 Group 4 pages of 65,535 × 32,768, 262,144 strips (security S3; 62.5 s before the fix) | 2.6 MB | 2.1 MB | **30.2 s** | 254 MB | **33.7 s** | +136 MB |

Read times: every file above is read in under 0.2 s in Node, except the at-budget Deflate file, whose read-time inflate check takes 3.3 s (7.2 s in Chromium, where it is listed). The largest page is under the ceiling on both measures (943 MB and +830 MB; 1,127 MB in Node before the pieces were kept apart), so it is not an owner question.

**Bombs and refusals in Chromium:** the 268 MP WebP claim is refused 0.87 s after the pick (+25 MB); the 60,000² Group 4 claim at 0.87 s (+29 MB); the reviewer's 64 × 64 TIFF claiming a 20,000² JPEG frame is refused as damaged when read, and its JPEG never reaches the decoder (before the fix: +2 GB). In Node, a Deflate strip that unpacks past its size stops within one 1 KiB piece of input; header refusals take under 0.1 s; 100,000 one-pixel pages are refused at once.

**The timing rule is not met by every file at a bound** (recorded, not loosened; a question for the change's review). The rule below holds for the at-budget Deflate file (20.4 s against 22.5 s), but not for the page bound (89.5 s; pdf-lib's per-page cost grows faster than the page count) or the one-row-strip budget file (30.2 s; it unpacks and deflates 2 GiB of rows). Both finish, with their memory far under the ceiling.

**Band deflate level** (architect A2), Node, 256 MiB pushed in 4 MiB bands: random data, level 6 10.5 s and level 9 9.5 s (268,492,810 and 268,492,844 bytes); a noisy scan-like page, level 6 33.4 s and level 9 30.7 s (128,800,505 and 128,801,074 bytes); peak memory 138 to 156 MB in every case. The two levels are the same here; level 6 is kept, as this decision first said.

**Built sizes:** `/webp-to-pdf` 80.0 KB and `/tiff-to-pdf` 80.1 KB by gzip (Image to PDF's `/jpg-to-pdf` 79.6 KB and Merge PDF 79.1 KB, against 78.9 and 78.5 KB on `main`: the shared listing step of decision 17); after a pick at most 2,073.0 KB more is fetched (44 files, against 2,058.3 KB and 42 on `main`); `webp-tiff-to-pdf-*.js` 12,724 B by gzip; `picture-pages-*.js` 868 B; `zlib-*.js` byte for byte as on `main`.

**Thumbnails of wide pages:** rows over 32,767 pixels, and every TIFF thumbnail, are scaled in JavaScript by a small band-wise area average (`shrinkTiff` in the engine file, fed by `unpackPage`'s bands), with band heights chosen so each band maps to whole thumbnail rows, and the thumbnail size from the same rule as `fittedSize`; no canvas wider than the thumbnail is made. `resample.ts` is **not** imported: its `scaleDown` needs the whole picture in one buffer, which bands never build, and a third importer without `shrink.ts` would split `resample.ts` out of `shrink-*.js` (where a 24 Nov build has it), adding a file to Compress PDF's and Compress to a target size's requests. A `check:worker` rule keeps `resample.ts` imported only by `shrink.ts` and `compress-to-target.ts`. Thumbnails are not drawn above 50 million pixels (decision 12).

**The timing test** is stated against the budget: every fixture is read in under 0.1 s when a header bound refuses it (the 60,000² Group 4 claim is refused by the 256 MiB page bound before decoding), and a file at the budget finishes in under 2 s plus 1 s per 100 MiB of budgeted work in Node. Two crafted files at the bounds do not meet this rule and are recorded rather than hidden: 32,768 one-page-charge pages (89.5 s in Node, 79.3 s in Chromium; pdf-lib slows as the page count grows, so a lower page bound would not help much) and the Group 4 budget file with one row per strip (30.2 s in Node, 33.7 s in Chromium; mostly unpacking and deflating 2 GiB of rows). Both stay well under the memory ceiling. The rule is kept for every other fixture; whether these two times are acceptable is an owner question in the pull request (default accept, as for Repair PDF's crafted worst case).

### 10. First bytes and the picker's extensions

`accept.ts` gains first-bytes checks for `image/webp` (`RIFF????WEBP`) and `image/tiff` (`II*\0`, `MM\0*`), and one small map from media type to extensions holding **only** `image/webp: .webp` and `image/tiff: .tif .tiff`, used only by `FilePicker`'s `accept` attribute. `FilePicker` is shared (also by Sign PDF's `PictureField`), so JPG, PNG and PDF get no extensions and every other page's attribute is unchanged, keeping Android's photo gallery as it is; a Playwright test reads every other page's built `accept` attribute and compares it with today's. Registry `accepts` stays media types, so `looksAccepted` never passes a file because of an extension. The registry test requires a first-bytes check for every media type any tool accepts. The attribute is checked in the built HTML (Playwright reads it), as there is no DOM test library.

### 11. A streaming band deflate, in the engine

`deflateBands(Deflate, limit)` wraps `fflate`'s streaming `Deflate` so rows are pushed band by band and the zlib stream comes out in pieces counted against the output limit; nothing holds a whole page of rows. As built it sits in this tool's engine file, not `zlib.ts` (decision 16), and its pieces go into the PDF as they are, through a stream object that writes them one after another (`PiecesStream`), so the compressed page is never joined into one buffer. Its level is recorded in decision 16. Tested to inflate back to exactly the rows pushed, and to count every piece against its limit.

### 11a. Refusal words and rows

The owner's limits (30 Nov 2026) depart from `SPEC.md` "Privacy, limits and security", "There is no fixed size limit": they limit decoded pixels and decoding work against hostile files, not file size. Each refusal is a "Too large" state with words in pixels, a row word, and the existing "Leave this file out" (or "Choose another file" when the file is alone):

| Case | Row | Sentence | Advice |
| --- | --- | --- | --- |
| TIFF page over 65,535 a side | Too large to convert | "<name> has a page of <W> by <H> pixels. This tool can convert pages of up to 65,535 pixels across and down." | "Open it in a scanning app, save a smaller copy, and add the copy." |
| TIFF page over 256 MiB decoded | Too large to convert | "<name> has a page of <W> by <H> pixels, which would take about <size> of memory. This tool can convert pages that take up to 256 MB." (<size> by `formatSize`, the site's 1,024-based MB, as 256 MB here is 256 MiB; stage 2 round 2) | "Open it in a scanning app, save a smaller copy, and add the copy." |
| Over the 2 GiB work budget, or the 10,000 browser decodes, because other listed files take part of it | Too large to convert | "<name> would take this tool past what it can convert in one go." | "Convert it on its own, or in a second PDF." |
| Over the work budget or the decode cap by itself (it would be over with no other file listed) | Too large to convert | "<name> would take this tool past what it can convert in one go." | "Open it in a scanning app, save it as several smaller files, and add those." |
| WebP or redrawn JPEG-in-TIFF page over 100 million pixels | Too large to convert | "<name> has <N> million pixels. This tool can convert pictures of up to 100 million pixels." (<N> rounded down, but below 101 million shown with one decimal rounded up, so 100,000,001 pixels reads "100.1 million", never "100 million") | "Open it in a photo app, save a smaller copy, and add the copy." |
| The browser cannot decode WebP in a worker | Cannot be read in this browser | "<name> cannot be read in this browser." | "Try another browser, or save it as a PNG or JPG first." |

`tiff.ts` reports which page limit was hit (`limit: 'side' | 'memory'` on the `page` reason; stage 2, ux U1), so the sentence names it. The 100 million pixel limit is written once, beside `workBudget` in `src/widget/budget.ts` (`pixelBudget`), and the registry sentence is pinned to it by a test.

**Damage found during the job** (stage 2, code C1). Damage inside compressed data, found only while converting, fails the job naming the file: the engine throws `FileDamaged` carrying the file's place in the job (from 1), the worker sends a new failure kind, `file-damaged`, with that number (`file`, only with that kind, a whole number from 1, as `page` is carried for `page-too-large`), and the page marks that file damaged and goes back to the list as it was. The existing damaged notice then names the file, with "Leave this file out" (or "Choose another file" when it is alone). A `file-damaged` failure without a usable number shows the failure sentence "One of the files is damaged and cannot be read. Go back to your files and try them one at a time." Coming back from the job, focus goes to the main button, or, when the damaged file holds it back so it is not drawn, to the notice's own button ("Leave this file out" or "Choose another file"), never the page body (stage 2 round 2, U2). Only damage turns into `file-damaged`: in a Deflate strip, only fflate's own errors (which carry a numeric `code`) become damage, so an `OutputLimit` or an out-of-memory error from writing the band is never reported as a damaged file; and at the job's start only a TIFF read as `damaged` does, while one now too large or unsupported stays the engine failure (stage 2 round 2).

None reads "Saved in a way this tool cannot read". This needs a shared piece, named under the open owner question on shared pieces: `InspectOutcome` gains `{ kind: 'too-large', reason: 'page' | 'work' | 'pixels', width?, height?, pixels? }`, and `unsupported` gains an optional `reason: 'browser'`; the shared-budget case is not an engine outcome but the widget's (decision 9). The words come from the registry (`tooLarge` and `browserCannot` in this tool's widget words), never from the engine.

**How a tool may give these outcomes** (chosen: the engine declares them). `EngineModule` gains an optional `outcomes?: readonly ('too-large' | 'unsupported-browser' | 'shared-budget')[]`; this engine declares all three. `shared-budget` lets a ready outcome carry the file's `cost`; the worker refuses a cost from an engine that has not declared it (stage 2). The worker guard (`isFromWorker`'s worker-side twin in `worker-core.ts`) refuses an outcome the engine did not declare, so the worker never needs the registry; the registry test requires `tooLarge` exactly when the engine declares `'too-large'`, and `browserCannot` exactly when it declares `'unsupported-browser'`. A `check:worker` rule fails if any file under `src/workers/` imports from `src/tools/`. (The alternative, the page refusing an outcome it has no words for, was not chosen: it would let a mistake reach visitors as a generic failure.) The status is shown and announced where `damaged` and `unsupported` are, and holds the main button back. Other tools' words and rows are unchanged (tested).

### 12. Notices and thumbnails

- `inspect` returns `{ kind: 'ready', pages, pixels? }` with `pixels` (largest page) above 50,000,000; the existing notice ("big.webp has 50 million pixels…") is reused.
- **The 20,000-page notice naming the file** ("scan.tif has more than 20,000 pages") is shown only on a tool whose words ask for it (`namesLongFile`, set by this tool alone; stage 2, architect A3); every other tool, Merge PDF included, keeps its notice as on `main` (tested).
- **Thumbnails:** `picture-thumbnail.ts` stays JPG and PNG only. `EngineModule` gains an optional hook, `drawThumbnail?(file, box, tools): Promise<Uint8Array | 'shared'>`, which this engine sets: WebP (rebuilt bytes to `decodePicture` with `imageOrientation: 'none'`) and TIFF (our decoder, first page, scaled per band) are drawn here, in this tool's own engine chunk; JPG and PNG return `'shared'` and go to `picture-thumbnail.ts`. When the engine's own drawing is refused (it throws), the file gets no thumbnail: the worker answers with no picture and never falls back to the shared drawer. A JPEG strip or tile is decoded for a thumbnail at its own frame's size, as in the job, not at the piece's rows (a strip's frame may be shorter; stage 2 round 2). The draw set (`pictureThumbnail`) is unchanged for every tool, and Image to PDF's and Sign PDF's thumbnail files are untouched. A `check:worker` rule refuses any dynamic `import()` in engine or thumbnail code, and in `tool.worker.ts` allows only the existing calls: `fflate`, `../engines/qpdf` and `@neslinesli93/qpdf-wasm`, `./pdfjs-data`, `./pdflib`, `pdfjs-dist`, the engine table (`import.meta.glob('../engines/tools/*.ts')`, chosen by tool id, never by file type), and the two thumbnail drawers `../engines/thumbnail` and `../engines/picture-thumbnail`.
- **Loading:** "Getting ready" beside each file, with the shared "Remove <name>" button (as today's wrong-kind wait).

### 13. Requests: one set per tool

`loads = { read: ['fflate'], job: ['fflate', 'pdflib'] }`, `thumbnails: 'picture'`. The fetched files are taken from the build and written as an exact list in the no-upload and uniform-requests tests at stage 2: the worker, the workspace chunk, `webp-tiff-to-pdf-*.js`, `picture-*.js`, `zlib-*.js` (already its own file), `fflate`'s file, `picture-thumbnail-*.js`, `picture-pages-*.js` (statically imported by the engine, so at the pick); at the job, pdf-lib's file. The phase of each file follows the build. Never qpdf, `plain`, `shrink`, PDF.js or WebAssembly (checked by the no-upload test). A HEIC or other wrong-kind pick loads the same set and sends no file.

### 14. Page budget and late loading

Nothing changes before a pick: 80.0 and 80.1 KB by gzip, as other tool pages (decision 9). `webp.ts`, `tiff.ts` and `ccitt.ts` are inlined into this tool's engine file, 12,724 B by gzip. No WebAssembly.

### 15. Alternatives considered

- **TIFF strips straight into PDF filters:** PDF's run-length code 128 ends data where PackBits means nothing; each Group 4 strip restarts its reference line so strips cannot be joined; multi-strip pages become many images some readers draw with hairline gaps; thumbnails would still need a decoder. Rejected.
- **`utif2`**: no release since May 2023, inflates without a limit. **`tiff`**: lacks CCITT, PackBits and JPEG. Our CCITT decoder is tested against PDF.js (already shipped) as the reference.
- **Scaling lossless TIFF pages to the canvas cap:** would throw away scan resolution with no memory need, since our decoder never builds RGBA. Rejected.

### 16. As built: departures recorded during the build

Each was found while building and is small; none changes what the visitor sees beyond what the decisions above say.

- **Registry position:** the registry array is in full catalogue order (phase 1 rows, then phase 2 rows, each in the catalogue's order), so the entry sits after Flatten PDF, not right after `images-to-pdf` (decision 1); the catalogue test checks that order. The home page and the hub list by group, so it shows right after Image to PDF.
- **Held data:** chunky strips are unpacked and handed on band by band with no 64 MiB hold; planar strip groups and tile rows, which must be held to interleave or join, are held to 64 MiB (`heldBytes`). A single strip still never unpacks past its stated size.
- **CCITT:** after a vertical-left code the b1 search may step back one changing element (as T.4 and PDF.js do); an a1 before a0 is damage, an a1 equal to a0 is allowed. Each step still advances a0 or consumes bits.
- **The WebP worker check** decodes the 1 × 1 probe before each WebP read, not once per worker (workers are fresh per pick and per job, so the cost is one tiny decode a file).
- **A new failure kind, `over-budget`,** for the job's own check of the shared budget (decision 9's last bullet), with the sentence "These files would take this tool past what it can convert in one go. Convert fewer files at a time."; the page never sends such a job.
- **Thumbnails** are scaled by `shrinkTiff` in the engine file rather than a `thumbnailRows` in `tiff.ts` (decision 12); no full-size buffer is built and `resample.ts` is still not imported.
- **The timing rule at the budget** is measured in Chromium and Node at task 9.3 rather than held by a unit test, which would take minutes; header refusals keep their 0.1 s unit test.
- **The band deflate's level and where it lives** (stage 2, architect A2): level 6 and 9 measured the same on the 256 MiB page (decision 9, "Band deflate level"), so level 6 is kept. `deflateBands` moved from `zlib.ts` into this tool's engine file, so `zlib-*.js`, which six other tools fetch, is byte for byte as on `main`. Its pieces are written into the PDF one after another (`PiecesStream`, decision 11), so `finish()` no longer joins them into a second copy of the compressed page; with that, the largest page's Node peak fell from 1,127 MB to 943 MB.
- **`OutputLimit` stays the engine's own class,** named as the shared one so the worker knows it. Moving it into a shared file with no imports (`limits.ts`) was tried at stage 2: the build split that file out on its own, a new file every qpdf tool would fetch, so it was not kept.
- **Fixtures built in tests:** the crafted cases in task 4.1 (loops, overlaps, bombs, size claims, detail tags, sub-pictures, BigTIFF, old JPEG, LZMA, a 64 KiB-plus `JPEGTables`, truncated and mismatched WebPs) are built byte by byte in `tests/unit/tiff-helpers.ts` and `webp-helpers.ts`; an AVIF is checked in `accept.test.ts` by its first bytes.

### 17. Listing many files without blocking the page (shared, found at task 7.3)

**Found:** listing 200 pictures in one pick with the CPU slowed four times made one long task of 187 to 240 ms right after the pick, against the 100 ms rule. Image to PDF on `main` does the same with 200 JPGs (189 and 197 ms).

**Cause, as measured** (Chromium, CPU ×4, files given by Playwright):

- **Most of the task is the browser's own handling of the pick.** A bare `<input type=file multiple>` on a page with no code of ours makes a long task of **141 to 158 ms** for 200 files (three rounds), **59 to 80 ms** for 100 and **none** for 50. On `/jpg-to-pdf` the long task starts about **143 ms before `change` fires**.
- **Our `change` handler added about 60 ms to that same task:** React swapping the picker for the workspace, run inside the event.
- The single React commit of 200 rows, first suspected from a CPU profile, was **not** the cause: the rows were drawn in later tasks with no long task.

**Reading of the rule.** The agent read `SPEC.md` "Each tool" ("the tool never blocks the page for more than 100 ms") as covering the tool's own work, not the browser's handling of a pick. **The owner decided on 30 Nov 2026 ("Our code only"):** the 100 ms rule covers the page's own work; the browser's own handling of a pick is measured and recorded, not counted, and the tests stay strict for our code.

**Measured with start times** (ten runs of two picks of 100 on each page, CPU ×4): every long task of 80 ms or more held a pick's `change` mark, so it was the browser's pick task (up to 136 ms at 100 files; the 102 and 107 ms tasks of the first five-run check were these). One task of ours reached 81 ms: about 110 ms after the main button, React unmounting the 200 visible rows in the click's commit, plus the browser's style and layout for their removal (profiled at 80 to 89 ms with the profiler on). With that fixed, a second reached 83 ms at the end of a job: copying the new file into a `Blob` for the download (about 40 ms for 200 photos) and the result's commit, in one task.

**Fix:**

- **`FilePicker` hands a pick on in a task of its own.** The `FileList` is copied and the input emptied at once, inside the event; the hand-off (and so the swap from picker to workspace and everything after it) runs from a `setTimeout(0)`. Leaving the page (`pagehide`) or the picker going away before that task runs drops the pick, so a page kept for the Back button holds no file. Files chosen before the script loaded, drops and pastes are unchanged.
- **The list stays mounted, hidden, while a job runs.** Moving from listing to working hides the listing block (`hidden`, so it leaves the page and the accessibility tree) instead of unmounting 200 drawn rows in the click's task; it is unmounted on the next step (result, failure) or shown again on Cancel, as before. Removing a subtree that is no longer drawn costs little. While hidden, the list is held as it was (`KeptAsWas`, a `memo` that skips rendering while held), so its rows are not rendered again on each step of progress.
- **The result is shown a task after the download is made.** `start` builds the `Blob` and its address, then pauses one macrotask before showing the result. Whether that job is still the page's job is held by a plain object (`JobTurn` in `src/hooks/run-job.ts`), changed at once by `start`, Start again and unmount, not by state read through an effect (stage 2, code C3). If the job is no longer current after the pause, the address is let go and nothing is shown.
- **Cancel does nothing once the job has made its file** (chosen at stage 2: the privacy reviewer found that Cancel in that pause dropped a result after `runJob` had already forgotten the passwords). From the moment the worker has given the file, the job is finished: Cancel is ignored and the result appears a task later. Start again and leaving the page still drop it, as they forget everything. Tested in Node. This reaches every tool page, so the change carries a MODIFIED `tool-page` "Working state" requirement.
- **At merge:** CLAUDE.md's code layout says `runJob` is "the one plain function" in `src/hooks/`; `run-job.ts` now also holds `JobTurn`, so that line changes when the change is archived.
- **`useToolRun` lists a pick in slices and batches,** with its rules as plain functions in `src/widget/listing.ts`. `readHeads` reads each file's first bytes in order and pauses for a macrotask whenever a slice has used about 8 ms (`sliceMs`). `commitInBatches` lists the accepted files 20 rows at a time (`rowBatch`), each batch its own `added` action and commit, with a pause between batches. Reading files in the worker starts after the last batch, as before. `prepare` is still sent first, before any file is looked at, so which files are fetched and when the worker gets `prepare` do not change.
- **Each pick is an attempt with its own token.** Start again and a new pick end the running attempt at its next pause, so it lists nothing more. Removing a file (or leaving it out) while a pick is still listing removes that file only; the pick goes on listing the rest (stage 2: ending it dropped the unlisted files with no word, so they are carried instead). Files it has already listed are read as usual; the existing per-file tickets drop an answer for a file no longer listed. On a tool that takes several files, a new pick carries the earlier attempt's files not yet listed in front of its own, so no chosen file is lost and the order stays the order of choosing. On a one-file tool they are dropped, as the new pick replaces the file anyway. An ended attempt says nothing; the attempt that carries its files says what was refused.

What the visitor sees and hears does not change (rows, words, order, focus, announcements), so there is no spec delta; the end-to-end specs check focus and announcements as before.

**Checks (task 7.3),** both at CPU ×4, on `/tiff-to-pdf` and `/jpg-to-pdf`:

- **(a) Two picks of 100:** 200 pictures chosen as two picks of 100, the second through "Add more pictures". No long task passes 100 ms from each pick's `change` handler onward, until the next pick or the result.
- **(b) One pick of 200:** no long task passes 100 ms from the `change` handler onward to the result.
- In both, a long task counts from the later of its start and the latest `change` mark before its end; the marks are set by a capture-phase `change` listener in the test, not in app code. The browser's pick task (the task holding each mark) is recorded, with every long task's start and duration and the marks, in each test's annotations; nothing asserts on it. The bare-input task is recorded in the test's comment and here.
- The 20,001-page TIFF test is kept as it is. Unit tests cover `readHeads`, `commitInBatches` and `carriedFiles`.

**Left for later:** `tests/unit/pages.test.ts`, "the update > with no write options, writes as it always did; flags, the object-stream mode and the check can be chosen", compares two qpdf writes byte for byte and failed once under a full parallel unit run (passes alone and in the next full run; from Flatten PDF's change, unrelated to this one). Not loosened.

## Threats considered

- **Decode bombs in headers:** sizes read first; canvas decodes refused above 100 million pixels (owner, 30 Nov 2026) and given no thumbnail above 50 million; WebP canvas and frame must agree, animated canvases at most 16,383 a side; the decoder gets rebuilt bytes only.
- **Hostile TIFF structure and data:** every bound in decision 9 is counted before allocation; the linear-time rules in decision 5 hold for every loop; fuzz-style tests with truncated and bit-flipped fixtures and filler-only streams.
- **The browser's decoders** (WebP, JPEG strips) run in the worker on bytes our code has checked and within the 100-million-pixel limit; a failure is "damaged"; a crash of the renderer is what the 100-million-pixel refusal guards against and is not claimed to be caught by any sentence.
- **Hostile file names:** cleaned by `stem` as now; never logged.
- **Picture details:** never copied (spec list); tested with marker texts in every listed place.
- **HEIC files:** refused on the page from their first 1,024 bytes; never sent to the worker or any decoder.
- **Content Security Policy:** unchanged. **Supply chain:** no new dependency.

## Risks and trade-offs

- **WebP in Firefox and Safari workers is unmeasured here;** the 1-pixel check (decision 4) gives a clear sentence if a browser cannot. Hand checks in issue #7; `csp.spec.ts` runs a WebP job in Firefox in CI.
- **A second saving of lossy pictures** roughly doubles a WebP's size (measured).
- **Lossless 1-bit output** against Group 4's size: on the test set's fax pages, which are drawn by script and very regular, the PDF was smaller than the TIFF (0.05 to 0.74 of it; the 600 dpi A4 page 489,862 B gave 23,649 B). A real scan with paper noise compresses less under Flate than under Group 4; no real scan is in the test set, so the hand checks in issue #7 open one.
- **Peak memory at the largest TIFF page** is 943 MB in Node and +830 MB in Chromium, under the 1.19 GB ceiling (decision 9).
- **HEIC** is the most-searched of the three; leaving it out (owner, 29 Nov 2026) costs that page; an iPhone turns HEIC into JPG when a page asks only for JPG or PNG (hand check in issue #7 for these pages).

## Migration plan

None; a new tool. `picture-pages.ts` and the moved `encodeJpeg` come from the preceding no-behaviour-change pull request.

**Also left for later (found while checking 7.3 and 7.4, not from this change):** `tests/e2e/uniform-requests.spec.ts`, "/compress-pdf-to-2mb: the same files after every pick and every job", fails on this machine in 4 of 5 runs on `main` (64ff57f) and 4 of 5 on this change, always on the packed text-only file over 2 MB. Its thumbnail takes about 9–10.5 s to draw in Chromium here, against the worker's 10 s thumbnail limit (`thumbnailLimitMs` in `src/workers/client.ts`); past the limit the row keeps an empty placeholder with no words, and the test waits for a thumbnail that cannot come. It passed in CI and in earlier runs on a faster machine. Not loosened; it needs its own change (a lighter packed file, or the input marked `noThumbnail`, or words for a thumbnail that ran out of time).
