# Proposal

## Why

"HEIC, WebP, TIFF to PDF" is the next Phase 2 browser tool in catalogue order: "Organise pages" (Crop, Resize) and "Make smaller and fix" (Compress to a target size, Grayscale, Repair, Flatten) are built, PDF/A is a Phase 3 server tool, and this is the first Phase 2 row of "Convert to PDF" (Word, Excel and PowerPoint to PDF after it are server tools that wait for the owner's host decision). `SPEC.md` names "heic to pdf", "webp to pdf" and "tiff to pdf" among the specific-search pages a new site can win first. Visitors have iPhone photos (HEIC), pictures saved from the web (WebP) and scanner or fax output (TIFF) and need one PDF to send or upload.

## What Changes

- **One new tool, `heic-webp-tiff-to-pdf`, with three pages from one registry entry** (the owner's pattern for JPG and PNG, 13 Nov 2026; owner question 2):
  - `/heic-to-pdf`, "Convert HEIC to PDF" (waits for owner question 1);
  - `/webp-to-pdf`, "Convert WebP to PDF";
  - `/tiff-to-pdf`, "Convert TIFF to PDF".
  Each has its own title, description, heading, sentence (ending "Files stay on your device.") and 250 to 500 words below the tool, written for its search. All three pages take the tool's every format, plus JPG and PNG, so a phone's mixed set of pictures is not refused.
- **Image to PDF is not changed.** Its pages, requests and words stay as they are. The page-building steps it shares with this tool (`place`, the A4 rules, the embed loop) move into a shared engine file first, in their own pull request with no change in behaviour, because no file under `src/engines/tools/` may import another (`check:worker`).
- **WebP** is decoded by the browser's own decoder in the tool worker (measured: Chromium decodes lossy, lossless, see-through and animated WebP in a worker). An animated WebP gives its first picture.
- **TIFF** is read by our own code, no new dependency: every page of a multi-page file becomes a page; uncompressed, PackBits, LZW, Deflate (with or without the horizontal predictor), CCITT Group 3 and Group 4 (black-and-white scans and faxes) and JPEG-in-TIFF (compression 7) are accepted; old-style JPEG (6), floating-point samples, CIELab, and other compressions are refused by name, before anything is decoded. No browser engine measured decodes TIFF in a worker.
- **HEIC** cannot be decoded by Chromium or Firefox. It needs a decoder we ship, with licence and patent questions that are the owner's (question 1). Until the owner answers, the HEIC page and its decoder are not built; WebP and TIFF can be.
- **How pictures go in.** Each picture, or TIFF page, becomes one A4 page by Image to PDF's rules (centred, never past 96 pixels to the inch, the camera's or the TIFF's turn applied). Lossless sources (lossless WebP, uncompressed, PackBits, LZW, Deflate and CCITT TIFF) are stored without loss; lossy sources (lossy WebP, JPEG-in-TIFF, HEIC) are saved once as JPG at quality 92 (owner question 3). See-through parts show the white page. No picture details are copied.
- **Decode bombs.** Every picture's size is read from its header before any decoding. Measured in Chromium: a 10 KB lossless WebP that claims 16,383 by 16,383 pixels decodes in 0.7 s and grows the browser by about 2.06 GB, and asking the decoder for a 100-pixel result still grows it by about 1.35 GB. So pictures over 50 million pixels get no thumbnail and the existing large-picture notice, as PNGs do; decoded pictures are scaled to at most 16,777,216 pixels before they are saved, Safari's canvas limit (owner question 4).
- **Shared pieces riding along,** each named in the design: the picker's `accept` list may name file extensions (`.heic`, `.webp`, `.tif`, `.tiff`), as some systems do not know these types; page-sniffing checks for WebP, TIFF and HEIC first bytes; a file row may show a TIFF's page count while a single picture shows none.
- **Page text, tests, fixtures and screenshots,** as for earlier tools.

### Scope

- One tool. It reuses `ToolShell`, `FilePicker`, `PageGrid` (rows of files), `Result` and the widget; no new shared component.
- **Out of scope:** AVIF, GIF, BMP and camera RAW; HEIC depth maps, gain maps and image sequences beyond the primary picture; a page size or margin choice (the open Image to PDF question applies); OCR; next steps after the result, a known gap across the site; changing Image to PDF's pages.

### `SPEC.md` sections

- "Tool catalogue": HEIC, WebP, TIFF to PDF (Convert to PDF, Browser, Phase 2), after PNG to PDF.
- "Architecture and tech stack": `@cantoo/pdf-lib` for "images to PDF"; "Rules for the code" 1 to 4.
- "Tool page anatomy" parts 1 to 7, and the states of "States every tool handles" that apply (no password: a picture has none).
- "SEO": "Every tool page" and "Specific-search pages" ("Format pairs: heic to pdf, webp to pdf, tiff to pdf").
- "Privacy, limits and security", "Browser tools"; "Definition of done", "Each tool".

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same set for every file on these pages: the worker, the workspace chunk, this tool's engine, the shared picture files and `fflate`; at the main button, pdf-lib's file. No qpdf and no PDF.js. If the owner chooses a shipped HEIC decoder (question 1, option a), its WebAssembly (about 512 KB by gzip, measured) is fetched after every pick on all three pages, including a WebP, a TIFF or a wrong-kind file, because a tool's set never depends on the file (owner, 22 Nov 2026).

## Open decisions and owner questions

**Questions for the owner, each with a recommended default.**

1. **The HEIC decoder (blocks the HEIC page and its decoder only).** Chromium does not decode HEIC (measured; `ImageDecoder.isTypeSupported('image/heic')` is false); Firefox does not either (documentation, not measured); Safari 17 and later does (documentation, not measured). The options:
   - (a) Ship `libheif-js` 1.23.5 (libheif with libde265 and dav1d compiled to WebAssembly; released 4 Oct 2026). Its wasm is 482,812 bytes by gzip plus 29,054 for its loader, measured. It is **LGPL-3.0**, the project's first copyleft-library dependency, which needs its licence text and source offer shipped and the wasm kept as a separate replaceable file. It is a software **HEVC decoder**: the Access Advance pool's FAQ says HEVC software downloaded by users needs a licence, so publishing it may carry patent exposure (not legal advice). libde265 has a record of memory-safety bugs on crafted streams (for example CVE-2024-38949 and CVE-2024-38950, both heap overflows); in WebAssembly a bug stays inside the worker's memory.
   - (b) Use only the browser's own decoder: HEIC works in Safari, and other browsers say "This browser cannot read HEIC photos. On an iPhone, …" with advice. No dependency, but most visitors searching "heic to pdf" on Windows would be refused.
   - (c) **Recommended default: build WebP and TIFF now and leave HEIC out until you decide.** `/heic-to-pdf` is not published; a HEIC dropped on the other pages is refused with advice to save it as JPG. An iPhone already turns a HEIC photo into a JPG when a page asks only for JPG or PNG, so Image to PDF serves most iPhone visitors today.
2. **One new tool with three pages, or fold the three formats into Image to PDF** (one tool with six pages). Recommended: a new tool. Folding would change the published JPG and PNG pages' words, accepted types and, with a HEIC decoder, add about 512 KB fetched after every JPG or PNG pick (a tool's set is per tool, not per page). Not blocking, but please answer before building starts, as it sets the registry entry.
3. **Lossy pictures saved again as JPG at quality 92.** A PDF has no WebP or HEVC filter, so a lossy picture must be decoded and saved again. Measured on a 12-megapixel WebP of 0.93 MB: JPG at quality 92 gives 1.85 MB in about 0.12 s; storing it without loss would give 20.1 MB. Options: JPG 92 (recommended), a lower quality, or without loss. Lossless sources stay lossless either way. Not blocking.
4. **Very large pictures.** Recommended, as for PNGs (13 and 21 Nov decisions): above 50 million pixels a notice and no thumbnail, and the job still runs; any decoded picture over 16,777,216 pixels (for example a 48-megapixel phone photo) is scaled down to that before it is saved, which is still over 400 pixels to the inch on A4. Options: keep, refuse above a size, or never scale. Not blocking.
5. **Several pictures in one file.** Recommended: every page of a TIFF becomes a page; an animated WebP gives its first picture; a HEIC gives its primary picture only (no depth map, burst or sequence); each page text says so. Not blocking.
6. **16-bit TIFFs are stored at 8 bits per colour,** as Image to PDF does for 16-bit PNGs. Recommended keep. Not blocking.
7. **Page size and margin** stay A4 with no margin, as Image to PDF; the open Image to PDF question covers both tools. Not blocking.

**Open decisions in `SPEC.md` touched:** "Licence" (question 1, option a adds an LGPL-3.0 library; no `LICENSE` file is added). No other open decision is touched. **Owner decisions followed:** 13 Nov (one tool with pages; Image to PDF's rules), 21 Nov (large pictures get a notice), 22 Nov (requests do not depend on the file), 23 Nov (Phase 2 before the Phase 1 gate). **Existing open questions this tool also meets:** Image to PDF page size and margin; picture details (none copied); very large PNGs (the same rule here).

## Capabilities

### New Capabilities

- `heic-webp-tiff-to-pdf`: what the tool at `/heic-to-pdf`, `/webp-to-pdf` and `/tiff-to-pdf` does: which pictures it takes, how each becomes a page, every state that applies, limits on hostile pictures, nothing uploaded, and the words on each page.

### Modified Capabilities

- `tool-registry`: the tool is one entry with three pages; a tool's accepted types may name file extensions for the picker.
- `tool-engines`: pictures no browser decodes in a worker are read by our own code (TIFF), or by a decoder the owner has chosen (HEIC).

## Impact

- **Before this change, in its own pull request with no change in behaviour:** Image to PDF's `place`, `a4`, `pointsPerPixel` and embed steps move from `src/engines/tools/images-to-pdf.ts` into `src/engines/picture-pages.ts`; Image to PDF's output byte-identical on its fixtures.
- **New code:** `src/engines/tools/heic-webp-tiff-to-pdf.ts`; `src/engines/webp.ts` (header and chunk walk), `src/engines/tiff.ts` (IFD walk and strip decoders), `src/engines/ccitt.ts` (Group 3 and 4 decoder, written from ITU-T T.4 and T.6); three page texts; fixtures; unit, end-to-end and no-upload tests. With question 1 (a) only: `src/workers/heif.ts` and `src/engines/heic.ts`.
- **Changed code:** the registry and its test; `accept.ts` (first bytes of WebP, TIFF, HEIC); `FilePicker`'s accept list with extensions; `picture-thumbnail.ts` (WebP, TIFF and, later, HEIC thumbnails); `LibraryName` and `libraries.ts` only with question 1 (a); `check-worker.mjs`, `page-weight.mjs`; the Privacy draft (new formats, same promise); `LICENSES.md` only with question 1 (a).
- **Page budget:** no effect before a pick; the engine loads late. **WebAssembly:** none, unless question 1 (a).
