# Design

## Context

Image to PDF (entry 7) turns JPG and PNG into one PDF of A4 pages with `@cantoo/pdf-lib`, loaded late; a JPG goes in as its own data, a PNG losslessly; `picture.ts` reads and cleans pictures without decoding them, `picture-thumbnail.ts` draws thumbnails with the browser's decoder (`decodePicture`, `createImageBitmap`) on an `OffscreenCanvas` in the worker. Compress PDF already decodes and saves JPGs again through the worker's `canvas.jpeg`. A PDF can hold JPG data (`/DCTDecode`) and raw pixels under Flate, but has no filter for WebP or HEVC, so for this tool lossy WebP and HEIC must be decoded and saved again.

All measurements below were made on 29 Nov 2026 in this repo's Playwright Chromium (HeadlessChrome 153.0.8010.12), in a dedicated worker, against a stand-in server on port 4399, with sample files made by Pillow 12.3.0 (libwebp 1.6.0, libtiff 4.7.1) and pillow-heif 1.9.0 (libheif 1.23.7, x265). Firefox and WebKit are **not installed** on this machine (`/opt/pw-browsers` holds Chromium only, and `playwright install` was not run), so neither was measured; where they are named below, the source is vendor documentation and is marked so.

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

## Decisions

### 1. A new tool, not an extension of Image to PDF

`webp-tiff-to-pdf`, group `to-pdf`, phase 2, right after `images-to-pdf` in the registry: a new tool, by the owner's decision of 29 Nov 2026 (CLAUDE.md: Owner decisions, 29 Nov 2026). Folding the formats into Image to PDF would have changed finished Phase 1 pages, their accepted types and words.

**The id and name** (the agent's choice, named in the proposal): `webp-tiff-to-pdf`, and "WebP and TIFF to PDF" wherever one name for the tool is needed; each page keeps its own name. It is the plainest choice: it names what is built and nothing the tool turns away. The id is internal (no address or page shows it), so a later change that adds HEIC can rename or keep it at small cost. **Departure from the catalogue row**, recorded: the row is "HEIC, WebP, TIFF to PDF" with `/heic-to-pdf`; HEIC is left out by the owner's decision of 29 Nov 2026, and the catalogue test names `/heic-to-pdf` as left out by the owner (`catalogue.ts` keeps the slug, which stays unpublished).

The pages take the tool's formats **and JPG and PNG**, treated exactly as Image to PDF treats them, so an iPhone or download folder with mixed pictures is not refused.

### 2. Shared page building moves first

Before this change, in its own pull request with no change in behaviour (as entries 27, 29 and 33): `a4`, `pointsPerPixel`, `Placement`, `place`, `alternateFor` and the per-picture embed steps of Image to PDF's `run` move into `src/engines/picture-pages.ts`; `images-to-pdf.ts` keeps `loads`, `run`, `inspect` and `thumbnails`. Image to PDF's output is byte-identical on every picture fixture. The new engine imports only shared files (`check:worker` forbids `tools/` importing `tools/`).

### 3. The registry entry and words

- Pages: `webp-to-pdf` ("WebP to PDF") and `tiff-to-pdf` ("TIFF to PDF"); no `heic-to-pdf` (owner, 29 Nov 2026). Titles, headings and sentences as the spec gives; descriptions:
  - `/webp-to-pdf`: "Turn WebP pictures into one PDF, in the order you choose. The pictures stay on your device and are not uploaded."
  - `/tiff-to-pdf`: "Turn TIFF scans and faxes into one PDF, every page included. The files stay on your device and are not uploaded."
- `accepts`: `image/webp`, `image/tiff`, `image/jpeg`, `image/png`, `.webp`, `.tif`, `.tiff`, `.jpg`, `.jpeg`, `.png` (decision 9).
- Widget words as Image to PDF's, except: `acceptsName: 'a WebP, TIFF, JPG or PNG picture'`; `refusedAdvice` none for a HEIC (its own sentence, spec) and "To add a picture of another kind, save it as a JPG or PNG first." otherwise; `unsupportedAdvice: 'Open it in a photo or scanning app, save a copy as a TIFF or PNG, and add the copy.'`; `listNote: 'Each picture becomes one page, and each page of a TIFF becomes a page, in this order.'`; `listPages: 'when-several'` (a new value: a row shows its page count only when a file has more than one page; summary unchanged); `resultPages: 'sum'`; `outputSuffix: ''`; `resultNotes` as Image to PDF's.
- `related`: `images-to-pdf`'s `/jpg-to-pdf`, `merge-pdf`, `compress-pdf`, `pdf-to-jpg`, `rotate-pdf`.

### 4. Reading a WebP: `src/engines/webp.ts`

A pure module, no library, no decoding. `readWebp(bytes)` walks RIFF: `RIFF` size within the file (a smaller file is damaged; trailing bytes are ignored and never reach the decoder: the decoder is given `RIFF`…size only), `WEBP`, then chunks, each length within the RIFF, padded to even, at most 10,000 chunks.

- `VP8 ` (lossy): the frame tag's key-frame bit and start code `9D 01 2A`, 14-bit width and height, both above 0. `VP8L` (lossless): signature `0x2F`, 14-bit width − 1 and height − 1, version 0. `VP8X`: flags, 24-bit canvas width − 1 and height − 1 (up to 16,777,216 each); then `ICCP`, `ANIM`/`ANMF`, `ALPH`, `EXIF`, `XMP `, unknown chunks skipped.
- A still extended file must hold exactly one `VP8 ` or `VP8L` whose size equals the canvas, else damaged. An animated one (`ANIM` flag and chunk) must have a first `ANMF` whose frame lies inside the canvas; the job uses the browser's first picture (measured), a canvas-sized picture.
- Outcome: `{ width, height, lossless, alpha, animated, profile? }`. `lossless` is true for a `VP8L` picture (or a first frame that is `VP8L`); a `VP8 ` with `ALPH` is lossy colour with a lossless mask.
- **The bytes the decoder gets** are rebuilt from the chunks needed to draw: `VP8X` (with the EXIF, XMP and ICC flags cleared), `ALPH`, `VP8 `/`VP8L`, and for animated files `ANIM` and the `ANMF` frames; `EXIF`, `XMP ` and unknown chunks are left out. The colour profile, when kept, is passed separately (decision 7).

### 5. Reading a TIFF: `src/engines/tiff.ts` and `src/engines/ccitt.ts`

Our own code, written for this tool, in a pure module; no new dependency (decision 12 says why not `utif2` or `tiff`).

- **Header and directories.** `II*\0` or `MM\0*` (BigTIFF `+` refused as unsupported), then the IFD chain. Each directory offset inside the file, word-aligned not required, read once (a set of seen offsets, so a loop is damaged at once); at most 100,000 directories and 1,000 entries each; each entry's value inside the file; counts multiplied with overflow checks. Directories with `NewSubfileType` bit 0 (reduced-size copies) are skipped; `SubIFDs`, EXIF, GPS and interoperability directories are never followed.
- **What is taken** (everything else `unsupported`):
  - `Compression` 1 (none), 2 (CCITT modified Huffman), 3 (CCITT Group 3, T4Options 1D or 2D, fill bits allowed; uncompressed mode refused), 4 (Group 4, T6Options without uncompressed mode), 5 (LZW, MSB-first, the TIFF 6 code-width rule; the old LSB-first form refused), 7 (JPEG with `JPEGTables`), 8 and 32946 (Deflate, zlib-wrapped), 32773 (PackBits). `Compression` 6 (old JPEG), 34712 (JPEG 2000), 34925 (LZMA), 50000 (Zstandard), 50001 (WebP), JBIG and camera-maker codes are `unsupported`.
  - `Predictor` 1, or 2 for 8- and 16-bit samples; 3 (floating point) refused.
  - `Photometric` 0 (WhiteIsZero) and 1 (BlackIsZero) at 1, 2, 4, 8 or 16 bits; 2 (RGB) at 8 or 16; 3 (palette) at 1, 2, 4 or 8 with a `ColorMap` of the right length (16-bit entries taken by their high byte); 5 (separated) only with `InkSet` 1 and four inks (CMYK) at 8 bits; 6 (YCbCr) only with JPEG. CIELab, ICCLab, LogLuv, `SampleFormat` other than 1, and bit depths that differ between samples are `unsupported`.
  - `PlanarConfiguration` 1 and 2. `ExtraSamples` 1 (associated alpha) or 2 (unassociated) on the last sample becomes a soft mask; other extra samples are dropped.
  - Strips (`StripOffsets`, `StripByteCounts`, `RowsPerStrip`) or tiles (`TileWidth`, `TileLength` multiples of 16, `TileOffsets`, `TileByteCounts`); each offset plus count inside the file; at most 1,000,000 in all; a missing `StripByteCounts` is damaged (no guessing).
  - `Orientation` 1 to 8 (anything else 1), applied through `orientedMatrix`, as for JPGs.
- **Unpacking.** Each strip or tile is unpacked to exactly its stated size `rows × ceil(width × samples × bits / 8)` (planar: per plane), never more: Deflate through `inflateLimited` (zlib.ts) with that limit plus 1 KB, refused above (as `pngDataFits` does, checked at `inspect` so the visitor sees "damaged" before the main button); LZW by a small decoder with a 4,096-entry table, stopping at the stated size; PackBits by a loop that stops at the stated size (an `0x80` byte is a no-op, as TIFF says); CCITT by `ccitt.ts`, a decoder written from ITU-T T.4 and T.6, one row at a time, at most the stated rows, with run lengths checked against the width, stopping at end-of-block or the row count. A short strip is padded with white and is not damage, as libtiff does; a strip that decodes past its size is damaged. All work is counted against a per-file byte budget before allocation.
- **What goes into the PDF** (all lossless except JPEG):
  - 1-bit grey: one Flate image, `BitsPerComponent 1`, `DeviceGray`, with `/Decode [1 0]` for WhiteIsZero; CCITT pages are unpacked and stored this way (about two to four times the size of Group 4, still small), so every reader draws them alike and strips join without seams.
  - 2- and 4-bit grey widened to 8; 16-bit samples stored at 8 by their high byte (owner question 4); palette as `/Indexed` with its colour table at 8 bits; RGB `DeviceRGB`; CMYK `DeviceCMYK`; associated alpha divided out, unassociated taken as it is, into a Flate soft mask.
  - JPEG (compression 7): each strip or tile is rebuilt as a whole JPG from `JPEGTables` and its own data, checked by `walkJpeg` (8-bit, size as the TIFF says), decoded by the browser (`decodePicture`, colours as stored), drawn into its place on one canvas and saved once at quality 92 (decision 7). A single-strip RGB or YCbCr JPEG whose frame is the whole page is put in as it is, like a JPG (no second saving).
- **Pages.** Every taken directory is one page; the read reports `pages` to the widget (the shared 20,000-page notice applies above 20,000).

### 6. HEIC: refused, not decoded

Not in this change, by the owner's decision of 29 Nov 2026 ("Leave HEIC out for now"): no HEIC decoder, no `LibraryName`, no `/heic-to-pdf`. Only the refusal is built. `accept.ts` recognises a HEIF file by `ftyp` at byte 4 and a brand of `heic`, `heix`, `heim`, `heis`, `hevc`, `hevx`, `mif1` or `msf1` (the major brand or a compatible brand within the first 32 bytes), whatever the file's name. It is handled exactly as any wrong-kind pick is today (`addFiles` in `useToolRun.ts`): the pick still starts the tool's fixed set (uniform requests), the file is never sent to the worker, and it is refused on the page, but with its own sentence: "<name> is a HEIC photo, which this tool cannot read yet. Save it as a JPG first, then add it." For this, the page's refusal carries a reason (`'heic'` or the ordinary one), a small shared change to `accept.ts`, `useToolRun.ts` and the refused-names line in `failures.ts`, with tests that every other tool's refusal sentence is unchanged. Nothing of a HEIC is decoded or read past its first 1,024 bytes (the existing sniff length). A HEIC that does not match (for example a damaged `ftyp`) falls to the ordinary not-a-picture refusal. An AVIF (brand `avif`) is not recognised as HEIC and gets the ordinary refusal. The measurements and candidate decoders above stay in this design as the record for a later change, should the owner revisit the decision.

### 7. Decoded pictures become JPG or Flate

- **Lossy sources** (lossy WebP colour, JPEG-in-TIFF that must be redrawn): decoded with `colorSpaceConversion: 'none'`, drawn on an `OffscreenCanvas` and saved with the worker's existing `canvas.jpeg` at quality 0.92 (owner question 1), then cleaned by `jpegForPdf` and checked by `walkJpeg` (as `encodeJpeg` in `shrink.ts` does; the function is reused). The picture's own ICC profile, read by our code (WebP `ICCP`, TIFF tag 34675), is kept through `profileColourOnly` as an `/ICCBased` space when it fits the stored components; otherwise `DeviceRGB`.
- **Lossless sources** (lossless WebP, lossless TIFF): WebP pixels come from the canvas (`canvas.pixels`); TIFF pixels from our decoder. Colour samples are deflated with `zlibDeflate` (zlib.ts) into one image stream written by pdf-lib's `context.flateStream`; alpha into a soft mask. No pixels are rounded except the premultiplication the browser applies to see-through WebP pixels (measured, at most 1 in 255 over white).
- **Size before saving:** a decoded picture over 16,777,216 pixels is drawn smaller onto the canvas, keeping its shape (owner question 2), with `imageSmoothingQuality: 'high'`; for TIFF, our decoder writes rows into a band buffer and the band is scaled, so a 60,000 × 60,000 fax never exists as RGBA. Pages are placed by the picture's original size at 96 ppi, so a scaled picture sits exactly where the full one would.
- pdf-lib writes the document with no Info and no XMP (`updateMetadata: false`), as Image to PDF.

### 8. Sizes before decoding, and the large-picture notice

`inspect` reads every file's header (WebP chunks, TIFF directories, or the JPG/PNG readers) and returns `{ kind: 'ready', pages, pixels? }`, with `pixels` (largest page) above `maxPngPixels` (50,000,000). `picture-thumbnail.ts` already refuses to decode above it; it gains a WebP path (the cleaned bytes to `decodePicture`) and a TIFF path (our decoder unpacks the first page into a band buffer and draws a scaled thumbnail, never above the 50-million line). The widget's existing notice, worded for pictures ("huge.webp has 268 million pixels…"), is reused unchanged.

### 9. Shared pieces riding along

- **Extensions in `accepts`** (`src/tools/registry.ts` type, `FilePicker`'s `accept`): Chromium's file dialog on Windows and some Android pickers do not know `image/tiff` or `image/webp`; extensions make them offer the file. Sniffing by first bytes still decides. The registry test refuses an extension with no matching media type in the same list.
- **First bytes in `accept.ts`**: WebP (`RIFF????WEBP`), TIFF (`II*\0`, `MM\0*`), and HEIC (decision 6), used only to refuse it with its own sentence; the refusal's reason travels with the refused name.
- **`listPages: 'when-several'`** in the widget words, beside the existing `false`.

Each is tested in this change and named in its pull request.

### 10. Requests: one set per tool

`loads = { read: ['fflate'], job: ['fflate', 'pdflib'] }`, `thumbnails: 'picture'` (draw set `pictureThumbnail`). The same files are fetched for every pick on these pages, a wrong-kind file included; no qpdf, no PDF.js. `tests/e2e/uniform-requests.spec.ts` gains both pages, with a WebP, a TIFF, a damaged TIFF and a text file. A HEIC pick is a wrong-kind pick: it loads the same set, is never sent to the worker, and no HEIC decoder is in any set; the uniform-requests test picks a HEIC too.

### 11. Page budget and late loading

Nothing changes before a pick: the pages are the same shell with the text below the tool (about the same 79 KB as other tool pages). The engine, `webp.ts`, `tiff.ts` and `ccitt.ts` are inlined into this tool's engine file, measured at build; `picture-pages.ts` may split into its own file shared with Image to PDF, which that pull request must name. No WebAssembly is fetched.

### 12. Alternatives considered

- **TIFF strips straight into PDF filters** (`/CCITTFaxDecode`, `/LZWDecode` with predictors, `/RunLengthDecode`): no decoding, smallest output, but PDF's run-length code 128 means end of data where PackBits means nothing, each Group 4 strip restarts its reference line so strips cannot be joined, multi-strip pages become many images that some readers draw with hairline gaps, and thumbnails would still need a decoder. Rejected for unpacking ourselves.
- **`utif2`** covers every compression, but has had no release since May 2023 and inflates without a limit. **`tiff`** is maintained but lacks CCITT, PackBits and JPEG, the formats scanners write most. Our own CCITT decoder is tested against PDF.js (already shipped) as the reference, by drawing the same strip wrapped as `/CCITTFaxDecode`.
- **Lossless everywhere**: about 21 times the WebP's size on a photo (measured). Owner question 1.

## Threats considered

- **Hostile picture headers (decode bombs):** sizes read first; no thumbnail over 50 million pixels; WebP canvas and frame must agree; the decoder is given rebuilt bytes only. The job still decodes a huge WebP after the notice (measured 2 GB for 268 million pixels in Chromium), which may end the worker; the out-of-memory sentence covers it, as for PNGs. Owner question 2 may turn this into a refusal.
- **Hostile TIFF structure:** loops, deep chains, offsets out of the file, counts that overflow, millions of strips: all bounded and counted before allocation (spec, "Bounds on TIFF structure"). CCITT and LZW decoders are linear in their output and stop at the stated size; Deflate is capped by `inflateLimited`. Fuzz-style unit tests with truncated and bit-flipped fixtures, and a timing test (no file under 1 MB takes more than 2 s).
- **The browser's own decoders** (WebP, JPEG strips) run in the worker, never on the page, on bytes our code has checked; a decoder failure is "damaged", never a crash of the page.
- **Hostile file names:** cleaned by `stem` as now.
- **Picture details:** EXIF, XMP, IPTC, TIFF text tags and GPS are never read past what is needed and never written; tested with marker texts.
- **Content Security Policy:** unchanged; `createImageBitmap` and canvases need nothing new.
- **Supply chain:** no new dependency. With HEIC left out, no HEVC decoder (and none of libde265's published memory-safety bugs) reaches visitors.
- **HEIC files:** refused on the page from their first bytes; never sent to the worker or any decoder.

## Risks and trade-offs

- **WebP in Firefox and Safari workers is unmeasured here;** documentation says both decode it. Hand checks in issue #7 and the Firefox CI project (which runs `csp.spec.ts`) gain a WebP job.
- **A second saving of lossy pictures** loses a little quality and roughly doubles a WebP's size (measured); stated on the page.
- **CCITT unpacked to one bit** is about two to four times larger than Group 4 (to be measured on the fixtures at build).
- **Memory:** a 12-megapixel WebP job grows the browser by about 100 MB (measured); TIFF bands keep fax pages small; the notice covers the rest.
- **HEIC is the search most people make** of the three; leaving it out (owner, 29 Nov 2026) costs that page. An iPhone turns a HEIC photo into a JPG when a page asks only for JPG or PNG, so Image to PDF still serves most iPhone visitors.

## Migration plan

None; a new tool. `picture-pages.ts` is introduced by the preceding no-behaviour-change pull request.
