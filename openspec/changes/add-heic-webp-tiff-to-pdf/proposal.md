# Proposal

## Why

"HEIC, WebP, TIFF to PDF" is the next Phase 2 browser tool in catalogue order: "Organise pages" (Crop, Resize) and "Make smaller and fix" (Compress to a target size, Grayscale, Repair, Flatten) are built, PDF/A is a Phase 3 server tool, and this is the first Phase 2 row of "Convert to PDF" (Word, Excel and PowerPoint to PDF after it are server tools that wait for the owner's host decision). `SPEC.md` names "heic to pdf", "webp to pdf" and "tiff to pdf" among the specific-search pages a new site can win first; this change builds the WebP and TIFF pages, and HEIC waits by the owner's decision of 29 Nov 2026. Visitors have pictures saved from the web (WebP) and scanner or fax output (TIFF) and need one PDF to send or upload.

## What Changes

- **One new tool, `webp-tiff-to-pdf`, with two pages from one registry entry** (a new tool, by the owner's decision of 29 Nov 2026; the one-tool-with-pages pattern of 13 Nov 2026):
  - `/webp-to-pdf`, "Convert WebP to PDF";
  - `/tiff-to-pdf`, "Convert TIFF to PDF".
  `/heic-to-pdf` is not published (owner, 29 Nov 2026). Each page has its own title, description, heading, sentence (ending "Files stay on your device.") and 250 to 500 words below the tool, written for its search. Both pages take WebP, TIFF, JPG and PNG, so a mixed set of pictures is not refused.
- **Image to PDF's behaviour is not changed.** Its page-building steps (`place`, the A4 rules, the embed loop) move into `src/engines/picture-pages.ts`, and `encodeJpeg` moves from `shrink.ts` into `picture.ts`, first, in their own pull request with no change in behaviour. When this tool becomes the second importer, `picture-pages.ts` becomes its own built file, so Image to PDF's pages fetch one more file at the main button (named, with Image to PDF's request lists updated).
- **WebP** is decoded by the browser's own decoder in the tool worker (measured in Chromium: lossy, lossless, see-through and animated). An animated WebP gives its first picture. A WebP's EXIF turn is not applied, in the thumbnail or the job, because Chromium does not apply it either (measured); the page text says so.
- **TIFF** is read by our own code, with no new dependency: every main page of a file becomes a page; uncompressed, PackBits, LZW, Deflate (with or without the horizontal predictor), CCITT Group 3 and Group 4, and baseline JPEG-in-TIFF are accepted; other codings are refused by name before anything is decoded. No browser engine measured decodes TIFF in a worker.
- **HEIC is left out for now** (owner, 29 Nov 2026). No HEIC decoder is added and `/heic-to-pdf` is not published. This tool's registry words carry a HEIC sentence, so a HEIC picked or dropped here is refused by its first bytes, never reaching the worker: "IMG_0042.HEIC is a HEIC photo, which this tool cannot read." then "Open it in a photo app, save a copy as a JPG, and add the copy." Every other tool keeps its ordinary refusal.
- **How pictures go in.** Each picture or TIFF page becomes one A4 page by Image to PDF's rules. TIFF pages decoded by our code are stored without loss and never scaled. Pictures drawn through a canvas (WebP, and JPEG-in-TIFF that must be redrawn) are saved once as JPG at quality 92 when lossy (owner question 1) and without loss when lossless, scaled down first only above 16,777,216 pixels (owner question 2b). No picture details are copied.
- **Limits on hostile pictures** (design decisions 8 and 9). Sizes are read from headers before any decoding. Measured in Chromium: a 10 KB WebP claiming 16,383 × 16,383 pixels grows the browser by about 2 GB when converted (about 7.5 bytes a pixel), and on this machine the tab survived; on a phone that is likely to end the tab, which no sentence can catch. So, by default, a picture the browser must decode is refused above 100 million pixels (owner question 2c), and above 50 million pixels a picture gets the existing notice and no thumbnail (owner question 2a). A TIFF is held to per-page and per-job bounds set from its header (at most 65,535 pixels a side, 256 MiB decoded a page, 2 GiB of decoding work a job); past them it is refused (owner question 6).
- **Shared pieces riding along,** each named in the pull request under the open owner question on shared pieces: first-bytes checks for WebP and TIFF, and HEIC recognition used only where a tool's words carry a HEIC sentence; a small map from media type to extensions for the picker's `accept` attribute (registry `accepts` stays media types only); a file's row page count shown only when a file has more than one page (`listPages: 'when-several'`); the 20,000-page notice naming the file on a tool that lists several files; an optional engine hook that draws its own thumbnails (`picture-thumbnail.ts` stays JPG and PNG only); a streaming band deflate in `zlib.ts`.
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

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same set for every file on these pages, a HEIC or any wrong-kind file included: the worker, the workspace chunk, this tool's engine, the shared picture files and `fflate`; at the main button, pdf-lib's file and `picture-pages`. The exact list is taken from the build and written into the no-upload and uniform-requests tests at stage 2. No qpdf, no `plain`, no `shrink`, no PDF.js and no WebAssembly. Image to PDF's pages fetch one more file at the main button (`picture-pages`), named and tested.

## Open decisions and owner questions

**Decided by the owner on 29 Nov 2026** (CLAUDE.md: Owner decisions, 29 Nov 2026):

- **The HEIC decoder: "Leave HEIC out for now".** No HEIC decoder is added (`libheif-js`, LGPL-3.0 with HEVC patent exposure and about 512 KB after every pick, was not chosen, nor the browser's own decoder in Safari only); `/heic-to-pdf` is not published; a HEIC file is refused with a sentence telling the visitor to save it as a JPG first.
- **The tool's shape: "New tool".** WebP and TIFF are a separate tool after Image to PDF, whose pages also take JPG and PNG; Image to PDF stays as it is.

**Questions still for the owner, each with a recommended default. None blocks building.**

1. **Lossy pictures saved again as JPG at quality 92.** A PDF has no WebP filter, so a lossy picture must be decoded and saved again. Measured on a 12-megapixel WebP of 0.93 MB: JPG at quality 92 gives 1.85 MB; storing it without loss would give 20.1 MB. Options: JPG 92 (recommended), a lower quality, or without loss. Lossless sources stay lossless either way.
2. **Very large pictures.**
   - **2a.** Above 50 million pixels a picture or TIFF page gets a notice and no thumbnail, and the job still runs, as for PNGs (13 and 21 Nov decisions). Keep the notice (recommended), or refuse?
   - **2b.** Pictures drawn through a canvas (WebP, redrawn JPEG-in-TIFF) are scaled down to 16.8 megapixels (16,777,216 pixels, Safari's canvas limit) before saving, still over 400 pixels to the inch on A4; lossless TIFF pages from our decoder are never scaled. Keep (recommended), or never scale?
   - **2c. New: the browser's decoder and a crashed tab.** Measured in Chromium, converting a WebP grows the browser by about 7.5 bytes a pixel: 352 MB at 50 million pixels, 741 MB at 100 million, 2,024 MB at 268 million (the largest a WebP can be). On this machine nothing crashed, but running out of memory inside the browser's own decoder can end the whole tab on a phone, before any sentence can be shown. Recommended: refuse a WebP, or a JPEG-in-TIFF page that must be redrawn, above 100 million pixels, at reading time, with the "too large" sentence naming the limit. Options: refuse above 100 million (recommended), refuse above 50 million, or warn only and accept that a phone tab may close.
3. **Several pictures in one file.** Recommended: every main page of a TIFF becomes a page (reduced-size copies and sub-pictures are skipped), and an animated WebP gives its first picture; each page text says so.
4. **16-bit TIFFs are stored at 8 bits per colour,** as Image to PDF does for 16-bit PNGs. Recommended keep.
5. **Page size and margin** stay A4 with no margin, as Image to PDF; the open Image to PDF question covers both tools.
6. **New: TIFF limits.** At most 65,535 pixels a side; at most 256 MiB decoded a page (600 dpi A4 in colour is about 100 MiB); at most 2 GiB of decoding work a job, read-time checks included; past any of them the file is refused with a sentence naming the limit. Measured: deflating 256 MiB of incompressible pixels takes 8.6 s at 377 MB peak in Node; 1 GiB of blank pixels 5.9 s. Keep (recommended), or raise?

**The agent's choice, named for the owner: the tool's id and name.** Id `webp-tiff-to-pdf`, and "WebP and TIFF to PDF" wherever one name for the whole tool is needed (each page keeps its own name, "WebP to PDF" and "TIFF to PDF"). This is the plainest choice: it says what the tool does now and names nothing it refuses. A neutral id such as `more-images-to-pdf` would outlast a later HEIC addition but says less; the id is internal (never in an address or on a page), so a later change that adds HEIC can rename or keep it at small cost. Keeping `heic-webp-tiff-to-pdf` would name a format the tool turns away. The catalogue row reads "HEIC, WebP, TIFF to PDF"; the departure is recorded under "`SPEC.md` sections" above. The OpenSpec change keeps its folder name, `add-heic-webp-tiff-to-pdf`, so earlier references still find it.

**Open decisions in `SPEC.md` touched:** none. With HEIC left out no library is added, so "Licence" is not touched and no `LICENSE` file is added. **Owner decisions followed:** 13 Nov (one tool with pages; Image to PDF's rules), 21 Nov (large pictures get a notice), 22 Nov (requests do not depend on the file), 23 Nov (Phase 2 before the Phase 1 gate), 29 Nov (HEIC left out for now; a new tool). **Existing open questions this tool also meets:** Image to PDF page size and margin; picture details (none copied); very large PNGs (question 2a uses the same rule); shared pieces in tool pull requests (the pieces above are named under it).

## Capabilities

### New Capabilities

- `webp-tiff-to-pdf`: what the tool at `/webp-to-pdf` and `/tiff-to-pdf` does: which pictures it takes and refuses (HEIC included), how each becomes a page, every state that applies, limits on hostile pictures, nothing uploaded, and the words on each page.

### Modified Capabilities

- `tool-registry`: the tool is one entry with two pages, and `/heic-to-pdf` is recorded as left out by the owner; every media type a tool accepts has a first-bytes check, and the picker's extensions come from one map beside those checks.
- `tool-engines`: for this tool, TIFF is read by our own code, WebP by the browser's decoder, and HEIC is not decoded until the owner revisits the 29 Nov decision.

## Impact

- **Before this change, in its own pull request with no change in behaviour:** Image to PDF's `place`, `a4`, `pointsPerPixel`, `alternateFor` and embed steps move into `src/engines/picture-pages.ts`, and `encodeJpeg` moves from `shrink.ts` into `picture.ts` beside `walkJpeg` and `jpegForPdf`; outputs byte-identical (Image to PDF, Compress PDF, Compress to a target size).
- **New code:** `src/engines/tools/webp-tiff-to-pdf.ts`; `src/engines/webp.ts`, `src/engines/tiff.ts`, `src/engines/ccitt.ts`; two page texts; fixtures; unit, end-to-end, long-task and no-upload tests.
- **Changed code:** the registry and its test; `accept.ts` (first bytes, the extension map, HEIC recognition); `FilePicker`'s accept attribute; `useToolRun.ts` and `failures.ts` (a refusal with a reason, the HEIC words from the registry); `ToolWorkspace` (`listPages: 'when-several'`, the 20,000-page notice naming the file); `types.ts`, `worker-core.ts` (the optional thumbnail hook); `zlib.ts` (band deflate); `check-worker.mjs`, `page-weight.mjs`; Image to PDF's request lists; the Privacy draft. No change to `LibraryName`, `libraries.ts` or `picture-thumbnail.ts`. No `LICENSES.md` line.
- **Page budget:** no effect before a pick. **WebAssembly:** none.
