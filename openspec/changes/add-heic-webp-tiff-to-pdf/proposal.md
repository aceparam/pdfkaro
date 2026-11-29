# Proposal

## Why

"HEIC, WebP, TIFF to PDF" is the next Phase 2 browser tool in catalogue order: "Organise pages" (Crop, Resize) and "Make smaller and fix" (Compress to a target size, Grayscale, Repair, Flatten) are built, PDF/A is a Phase 3 server tool, and this is the first Phase 2 row of "Convert to PDF" (Word, Excel and PowerPoint to PDF after it are server tools that wait for the owner's host decision). `SPEC.md` names "heic to pdf", "webp to pdf" and "tiff to pdf" among the specific-search pages a new site can win first; this change builds the WebP and TIFF pages, and HEIC waits by the owner's decision of 29 Nov 2026. Visitors have pictures saved from the web (WebP) and scanner or fax output (TIFF) and need one PDF to send or upload.

## What Changes

- **One new tool, `webp-tiff-to-pdf`, with two pages from one registry entry** (a new tool, by the owner's decision of 29 Nov 2026; the one-tool-with-pages pattern of 13 Nov 2026):
  - `/webp-to-pdf`, "Convert WebP to PDF";
  - `/tiff-to-pdf`, "Convert TIFF to PDF".
  `/heic-to-pdf` is not published (owner, 29 Nov 2026). Each has its own title, description, heading, sentence (ending "Files stay on your device.") and 250 to 500 words below the tool, written for its search. Both pages take the tool's every format, plus JPG and PNG, so a phone's mixed set of pictures is not refused.
- **Image to PDF is not changed.** Its pages, requests and words stay as they are. The page-building steps it shares with this tool (`place`, the A4 rules, the embed loop) move into a shared engine file first, in their own pull request with no change in behaviour, because no file under `src/engines/tools/` may import another (`check:worker`).
- **WebP** is decoded by the browser's own decoder in the tool worker (measured: Chromium decodes lossy, lossless, see-through and animated WebP in a worker). An animated WebP gives its first picture.
- **TIFF** is read by our own code, no new dependency: every page of a multi-page file becomes a page; uncompressed, PackBits, LZW, Deflate (with or without the horizontal predictor), CCITT Group 3 and Group 4 (black-and-white scans and faxes) and JPEG-in-TIFF (compression 7) are accepted; old-style JPEG (6), floating-point samples, CIELab, and other compressions are refused by name, before anything is decoded. No browser engine measured decodes TIFF in a worker.
- **HEIC is left out for now** (owner, 29 Nov 2026). Chromium does not decode it (measured) and Firefox does not either (documentation), so it would need a shipped decoder; the owner chose not to add one. No HEIC decoder is added and `/heic-to-pdf` is not published. A HEIC file picked or dropped on either page is recognised by its first bytes and refused with a sentence telling the visitor to save it as a JPG first.
- **How pictures go in.** Each picture, or TIFF page, becomes one A4 page by Image to PDF's rules (centred, never past 96 pixels to the inch, the camera's or the TIFF's turn applied). Lossless sources (lossless WebP, uncompressed, PackBits, LZW, Deflate and CCITT TIFF) are stored without loss; lossy sources (lossy WebP, JPEG-in-TIFF that must be redrawn) are saved once as JPG at quality 92 (owner question 1). See-through parts show the white page. No picture details are copied.
- **Decode bombs.** Every picture's size is read from its header before any decoding. Measured in Chromium: a 10 KB lossless WebP that claims 16,383 by 16,383 pixels decodes in 0.7 s and grows the browser by about 2.06 GB, and asking the decoder for a 100-pixel result still grows it by about 1.35 GB. So pictures over 50 million pixels get no thumbnail and the existing large-picture notice, as PNGs do; decoded pictures are scaled to at most 16,777,216 pixels before they are saved, Safari's canvas limit (owner question 2).
- **Shared pieces riding along,** each named in the design: the picker's `accept` list may name file extensions (`.webp`, `.tif`, `.tiff`), as some systems do not know these types; page-sniffing checks for WebP and TIFF first bytes, and for HEIC first bytes only to refuse it; a file row may show a TIFF's page count while a single picture shows none.
- **Page text, tests, fixtures and screenshots,** as for earlier tools.

### Scope

- One tool. It reuses `ToolShell`, `FilePicker`, `PageGrid` (rows of files), `Result` and the widget; no new shared component.
- **Not in this change:** HEIC: no decoder, no `/heic-to-pdf` page, no HEIC conversion (owner, 29 Nov 2026); only the refusal by first bytes is built. A later change can add it if the owner chooses a decoder.
- **Out of scope:** AVIF, GIF, BMP and camera RAW; a page size or margin choice (the open Image to PDF question applies); OCR; next steps after the result, a known gap across the site; changing Image to PDF's pages.

### `SPEC.md` sections

- "Tool catalogue": HEIC, WebP, TIFF to PDF (Convert to PDF, Browser, Phase 2), after PNG to PDF, built as "WebP and TIFF to PDF" with `/webp-to-pdf` and `/tiff-to-pdf` only. **Departure from the catalogue row, recorded:** the row names HEIC and `/heic-to-pdf`; by the owner's decision of 29 Nov 2026 (CLAUDE.md: Owner decisions, 29 Nov 2026) HEIC is left out for now, so neither is built, and the registry test names `/heic-to-pdf` as left out by the owner, not missing.
- "Architecture and tech stack": `@cantoo/pdf-lib` for "images to PDF"; "Rules for the code" 1 to 4.
- "Tool page anatomy" parts 1 to 7, and the states of "States every tool handles" that apply (no password: a picture has none).
- "SEO": "Every tool page" and "Specific-search pages" ("Format pairs: heic to pdf, webp to pdf, tiff to pdf"), for WebP and TIFF; HEIC waits (owner, 29 Nov 2026).
- "Privacy, limits and security", "Browser tools"; "Definition of done", "Each tool".

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same set for every file on these pages: the worker, the workspace chunk, this tool's engine, the shared picture files and `fflate`; at the main button, pdf-lib's file. No qpdf, no PDF.js and no WebAssembly; with HEIC left out, no decoder is fetched.

## Open decisions and owner questions

**Decided by the owner on 29 Nov 2026** (CLAUDE.md: Owner decisions, 29 Nov 2026):

- **The HEIC decoder: "Leave HEIC out for now".** No HEIC decoder is added (`libheif-js`, LGPL-3.0 with HEVC patent exposure and about 512 KB after every pick, was not chosen, nor the browser's own decoder in Safari only); `/heic-to-pdf` is not published; a HEIC file is refused with a sentence telling the visitor to save it as a JPG first.
- **The tool's shape: "New tool".** WebP and TIFF are a separate tool after Image to PDF, whose pages also take JPG and PNG; Image to PDF stays as it is.

**Questions still for the owner, each with a recommended default. None blocks building.**

1. **Lossy pictures saved again as JPG at quality 92.** A PDF has no WebP filter, so a lossy picture must be decoded and saved again. Measured on a 12-megapixel WebP of 0.93 MB: JPG at quality 92 gives 1.85 MB in about 0.12 s; storing it without loss would give 20.1 MB. Options: JPG 92 (recommended), a lower quality, or without loss. Lossless sources stay lossless either way.
2. **Very large pictures.** Recommended, as for PNGs (13 and 21 Nov decisions): above 50 million pixels a notice and no thumbnail, and the job still runs; any decoded picture over 16,777,216 pixels (for example a 48-megapixel photo) is scaled down to that before it is saved, still over 400 pixels to the inch on A4. Options: keep, refuse above a size, or never scale.
3. **Several pictures in one file.** Recommended: every page of a TIFF becomes a page, and an animated WebP gives its first picture; each page text says so.
4. **16-bit TIFFs are stored at 8 bits per colour,** as Image to PDF does for 16-bit PNGs. Recommended keep.
5. **Page size and margin** stay A4 with no margin, as Image to PDF; the open Image to PDF question covers both tools.

**The agent's choice, named for the owner: the tool's id and name.** Id `webp-tiff-to-pdf`, and "WebP and TIFF to PDF" wherever one name for the whole tool is needed (each page keeps its own name, "WebP to PDF" and "TIFF to PDF"). This is the plainest choice: it says what the tool does now and names nothing it refuses. A neutral id such as `more-images-to-pdf` would outlast a later HEIC addition but says less; the id is internal (never in an address or on a page), so a later change that adds HEIC can rename or keep it at small cost. Keeping `heic-webp-tiff-to-pdf` would name a format the tool turns away. The catalogue row reads "HEIC, WebP, TIFF to PDF"; the departure is recorded under "`SPEC.md` sections" above. The OpenSpec change keeps its folder name, `add-heic-webp-tiff-to-pdf`, so earlier references still find it.

**Open decisions in `SPEC.md` touched:** none. With HEIC left out no library is added, so "Licence" is not touched and no `LICENSE` file is added. **Owner decisions followed:** 13 Nov (one tool with pages; Image to PDF's rules), 21 Nov (large pictures get a notice), 22 Nov (requests do not depend on the file), 23 Nov (Phase 2 before the Phase 1 gate), 29 Nov (HEIC left out for now; a new tool). **Existing open questions this tool also meets:** Image to PDF page size and margin; picture details (none copied); very large PNGs (the same rule here).

## Capabilities

### New Capabilities

- `webp-tiff-to-pdf`: what the tool at `/webp-to-pdf` and `/tiff-to-pdf` does: which pictures it takes and refuses (HEIC included), how each becomes a page, every state that applies, limits on hostile pictures, nothing uploaded, and the words on each page.

### Modified Capabilities

- `tool-registry`: the tool is one entry with two pages, and `/heic-to-pdf` is recorded as left out by the owner; a tool's accepted types may name file extensions for the picker.
- `tool-engines`: pictures no browser decodes in a worker are read by our own code (TIFF); no shipped decoder is added.

## Impact

- **Before this change, in its own pull request with no change in behaviour:** Image to PDF's `place`, `a4`, `pointsPerPixel` and embed steps move from `src/engines/tools/images-to-pdf.ts` into `src/engines/picture-pages.ts`; Image to PDF's output byte-identical on its fixtures.
- **New code:** `src/engines/tools/webp-tiff-to-pdf.ts`; `src/engines/webp.ts` (header and chunk walk), `src/engines/tiff.ts` (IFD walk and strip decoders), `src/engines/ccitt.ts` (Group 3 and 4 decoder, written from ITU-T T.4 and T.6); three page texts; fixtures; unit, end-to-end and no-upload tests.
- **Changed code:** the registry and its test; `accept.ts` (first bytes of WebP and TIFF, and of HEIC to refuse it); `FilePicker`'s accept list with extensions; `picture-thumbnail.ts` (WebP and TIFF thumbnails); no change to `LibraryName` or `libraries.ts`; `check-worker.mjs`, `page-weight.mjs`; the Privacy draft (new formats, same promise); no `LICENSES.md` line (no new dependency).
- **Page budget:** no effect before a pick; the engine loads late. **WebAssembly:** none.
