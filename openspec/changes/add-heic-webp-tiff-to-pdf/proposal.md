# Proposal

## Why

"HEIC, WebP, TIFF to PDF" is the next Phase 2 browser tool in catalogue order: "Organise pages" (Crop, Resize) and "Make smaller and fix" (Compress to a target size, Grayscale, Repair, Flatten) are built, PDF/A is a Phase 3 server tool, and this is the first Phase 2 row of "Convert to PDF" (Word, Excel and PowerPoint to PDF after it are server tools that wait for the owner's host decision). `SPEC.md` names "heic to pdf", "webp to pdf" and "tiff to pdf" among the specific-search pages a new site can win first; this change builds the WebP and TIFF pages, and HEIC waits by the owner's decision of 29 Nov 2026. Visitors have pictures saved from the web (WebP) and scanner or fax output (TIFF) and need one PDF to send or upload.

## What Changes

- **One new tool, `webp-tiff-to-pdf`, with two pages from one registry entry** (a new tool, by the owner's decision of 29 Nov 2026; the one-tool-with-pages pattern of 13 Nov 2026):
  - `/webp-to-pdf`, "Convert WebP to PDF";
  - `/tiff-to-pdf`, "Convert TIFF to PDF".
  `/heic-to-pdf` is not published (owner, 29 Nov 2026). Each page has its own title, description, heading, sentence (ending "Files stay on your device.") and 250 to 500 words below the tool, written for its search. Both pages take WebP, TIFF, JPG and PNG, so a mixed set of pictures is not refused.
- **Image to PDF's behaviour is not changed.** Its page-building steps (`place`, the A4 rules, the embed loop) move into `src/engines/picture-pages.ts`, and `encodeJpeg` moves from `shrink.ts` into `picture.ts`, first, in their own pull request with no change in behaviour. When this tool becomes the second importer, `picture-pages.ts` becomes its own built file, imported statically by both engines, so Image to PDF's pages fetch one more file at the pick (named, with Image to PDF's request lists updated).
- **WebP** is decoded by the browser's own decoder in the tool worker (measured in Chromium: lossy, lossless, see-through and animated). An animated WebP gives its first picture. A WebP's EXIF turn is not applied, in the thumbnail or the job, because Chromium does not apply it either (measured); the page text says so.
- **TIFF** is read by our own code, with no new dependency: every main page of a file becomes a page; uncompressed, PackBits, LZW, Deflate (with or without the horizontal predictor), CCITT Group 3 and Group 4, and baseline JPEG-in-TIFF are accepted; other codings are refused by name before anything is decoded. No browser engine measured decodes TIFF in a worker.
- **HEIC is left out for now** (owner, 29 Nov 2026). No HEIC decoder is added and `/heic-to-pdf` is not published. This tool's registry words carry a HEIC sentence, so a HEIC picked or dropped here is refused by its first bytes, never reaching the worker: "IMG_0042.HEIC is a HEIC photo, which this tool cannot read." then "Open it in a photo app, save a copy as a JPG, and add the copy." Every other tool keeps its ordinary refusal.
- **How pictures go in.** Each picture or TIFF page becomes one A4 page by Image to PDF's rules. TIFF pages decoded by our code are stored without loss and never scaled. Pictures drawn through a canvas (WebP, and JPEG-in-TIFF that must be redrawn) are saved once as JPG at quality 92 when lossy (owner question 1) and without loss when lossless, scaled down first only above 16,777,216 pixels (owner question 2b). No picture details are copied.
- **Limits on hostile pictures** (design decisions 8 and 9). Sizes are read from headers before any decoding. Measured in Chromium: a 10 KB WebP claiming 16,383 × 16,383 pixels grows the browser by about 2 GB when converted (about 7.5 bytes a pixel), and on this machine the tab survived; on a phone that is likely to end the tab, which no sentence can catch. So, a picture the browser must decode is refused above 100 million pixels (owner, 30 Nov 2026), and above 50 million pixels a picture gets the existing notice and no thumbnail (owner question 2a). A TIFF is held to per-page and per-job bounds set from its header (at most 65,535 pixels a side, 256 MiB decoded a page, 2 GiB of decoding work a job); past them it is refused (owner, 30 Nov 2026).
- **Shared pieces riding along,** each named in the pull request under the open owner question on shared pieces: first-bytes checks for WebP and TIFF, and HEIC recognition used only where a tool's words carry a HEIC sentence; a small map giving `.webp`, `.tif` and `.tiff` to the picker's `accept` attribute for WebP and TIFF only, so every other page's attribute is unchanged (registry `accepts` stays media types only); a file's row page count shown only when a file has more than one page (`listPages: 'when-several'`); the 20,000-page notice naming the file, only on a tool whose words ask for it (`namesLongFile`, this tool alone); an optional engine hook that draws its own thumbnails (`picture-thumbnail.ts` stays JPG and PNG only), with no fallback to the shared drawer when the engine's own drawing is refused; a `too-large` read outcome and a `browser` reason on `unsupported`, declared by the engine (`outcomes`) and worded from the registry (design decision 11a); a pure `overSharedBudget` in `src/widget/budget.ts` that adds up each file's own cost, with the 100 million pixel limit written beside the work budget (design decision 9); two new failure kinds, `over-budget` (the job's own check of the shared budget) and `file-damaged` (damage found while converting, carrying the file's place so the page can name it; design decision 11a); and `encodeJpeg` moved from `shrink.ts` into `picture.ts` (in the preceding no-behaviour-change pull request).
- **Shared changes that reach every tool page** (design decision 17, found at task 7.3, and kept to what the visitor sees and hears today):
  - `FilePicker` copies a pick and empties the input inside the `change` event, then hands the pick on from a later task, so nothing of ours runs in the browser's own pick task; this also reaches Sign PDF's `PictureField`, which uses `FilePicker`.
  - `src/widget/listing.ts`: first bytes read in short slices and rows listed 20 at a time, each pick an attempt with its own token (Start again and a new pick end it; a several-file tool's new pick carries the files not yet listed; removing a file while listing removes that file only).
  - While a job runs the list is hidden, not unmounted, and held as it was (`KeptAsWas`), so pressing the main button and each step of progress do not draw 200 rows again.
  - The result is shown one task after the download is made, through `JobTurn` in `run-job.ts`; Cancel does nothing once the job has made its file.
  - **The owner's decision of 30 Nov 2026, "Our code only":** the 100 ms rule covers the page's own work; the browser's own handling of a pick is measured and recorded, not counted, and the tests stay strict for our code.
- **Page text, tests, fixtures and screenshots,** as for earlier tools.

### Scope

- One tool. It reuses `ToolShell`, `FilePicker`, `PageGrid` (rows of files), `Result` and the widget; no new shared component.
- **Not in this change:** HEIC: no decoder, no `/heic-to-pdf` page, no HEIC conversion (owner, 29 Nov 2026); only the refusal by first bytes is built. A later change can add it if the owner chooses a decoder.
- **Out of scope:** AVIF, GIF, BMP and camera RAW; a page size or margin choice (the open Image to PDF question applies); OCR; next steps after the result, a known gap across the site; changing Image to PDF's pages.

### `SPEC.md` sections

- "Tool catalogue": HEIC, WebP, TIFF to PDF (Convert to PDF, Browser, Phase 2), after PNG to PDF, built as "WebP and TIFF to PDF" with `/webp-to-pdf` and `/tiff-to-pdf` only. **Departure from the catalogue row, recorded:** the row names HEIC and `/heic-to-pdf`; by the owner's decision of 29 Nov 2026 (CLAUDE.md: Owner decisions, 29 Nov 2026) HEIC is left out for now, so neither is built, and the registry test names `/heic-to-pdf` as left out by the owner, not missing.
- "Privacy, limits and security", "Browser tools": **departure, recorded** (CLAUDE.md: Owner decisions, 30 Nov 2026). `SPEC.md` says "There is no fixed size limit." This tool refuses pictures by limits on decoded pixels and decoding work, set against hostile files, not by file size: a WebP or redrawn JPEG-in-TIFF page over 100 million pixels; a TIFF page over 65,535 pixels a side or 256 MiB decoded; a job over 2 GiB of decoding work. A large ordinary file of any size within those limits still runs, with the 100 MB notice.
- "Architecture and tech stack": `@cantoo/pdf-lib` for "images to PDF"; "Rules for the code" 1 to 4.
- "Tool page anatomy" parts 1 to 7, and the states of "States every tool handles" that apply (no password: a picture has none).
- "SEO": "Every tool page" and "Specific-search pages" ("Format pairs: heic to pdf, webp to pdf, tiff to pdf"), for WebP and TIFF; HEIC waits (owner, 29 Nov 2026).
- "Privacy, limits and security", "Browser tools"; "Definition of done", "Each tool".

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same set for every file on these pages, a HEIC or any wrong-kind file included: the worker, the workspace chunk, this tool's engine, the shared picture files and `fflate`; at the main button, pdf-lib's file. This tool's engine and Image to PDF's both import `picture-pages` statically, so `picture-pages-*.js` is fetched with the engine, at the pick. The exact list, and which phase each file falls in, are taken from the build and written into the no-upload and uniform-requests tests at stage 2. No qpdf, no `plain`, no `shrink`, no PDF.js and no WebAssembly. Image to PDF's pages fetch one more file at the pick (`picture-pages`), named and tested.

## Open decisions and owner questions

**Decided by the owner on 29 Nov 2026** (CLAUDE.md: Owner decisions, 29 Nov 2026):

- **The HEIC decoder: "Leave HEIC out for now".** No HEIC decoder is added (`libheif-js`, LGPL-3.0 with HEVC patent exposure and about 512 KB after every pick, was not chosen, nor the browser's own decoder in Safari only); `/heic-to-pdf` is not published; a HEIC file is refused with a sentence telling the visitor to save it as a JPG first.
- **The tool's shape: "New tool".** WebP and TIFF are a separate tool after Image to PDF, whose pages also take JPG and PNG; Image to PDF stays as it is.

**Decided by the owner on 30 Nov 2026** (CLAUDE.md: Owner decisions, 30 Nov 2026):

- **2c, the browser's decoder and a crashed tab: "Refuse above 100 MP".** Measured in Chromium, converting a WebP grows the browser by about 7.5 bytes a pixel (352 MB at 50 million pixels, 741 MB at 100 million, 2,024 MB at 268 million); running out of memory inside the browser's own decoder can end a phone's tab before any sentence can be shown. A WebP, or a JPEG-in-TIFF page that must be redrawn, of more than 100 million pixels is refused when it is read.
- **6, TIFF limits: "Keep these limits".** A TIFF is refused, before any decoding, above 65,535 pixels a side, above 256 MiB decoded for one page (600 dpi A4 in colour is about 100 MiB), or above 2 GiB of decoding work for one job, read-time checks included. Measured: deflating 256 MiB of incompressible pixels takes 8.6 s at 377 MB peak in Node; 1 GiB of blank pixels 5.9 s.

**Questions still for the owner, each with a recommended default. None blocks building.** (Numbers kept from earlier rounds: 2c and 6 are decided above.)

1. **Lossy pictures saved again as JPG at quality 92.** A PDF has no WebP filter, so a lossy picture must be decoded and saved again. Measured on a 12-megapixel WebP of 0.93 MB: JPG at quality 92 gives 1.85 MB; storing it without loss would give 20.1 MB. Options: JPG 92 (recommended), a lower quality, or without loss. Lossless sources stay lossless either way.
2. **Very large pictures.**
   - **2a.** Above 50 million pixels a picture or TIFF page gets a notice and no thumbnail, and the job still runs, as for PNGs (13 and 21 Nov decisions). Keep the notice (recommended), or refuse?
   - **2b.** Pictures drawn through a canvas (WebP, redrawn JPEG-in-TIFF) are scaled down to 16.8 megapixels (16,777,216 pixels, Safari's canvas limit) before saving, still over 400 pixels to the inch on A4. This includes a lossless WebP over 16.8 megapixels: it is scaled, then stored without loss at that size. Lossless TIFF pages from our decoder are never scaled. Keep (recommended), or never scale?
3. **Several pictures in one file.** Recommended: every main page of a TIFF becomes a page (reduced-size copies and sub-pictures are skipped), and an animated WebP gives its first picture; each page text says so.
4. **16-bit TIFFs are stored at 8 bits per colour,** as Image to PDF does for 16-bit PNGs. Recommended keep.
5. **Page size and margin** stay A4 with no margin, as Image to PDF; the open Image to PDF question covers both tools.
7. **A floor on each TIFF page's cost.** Each page counts at least 64 KiB against the 2 GiB work budget, so one job holds at most 32,768 pages (found at stage 2: tiny pages otherwise cost almost nothing). Accept as part of the 30 Nov "Keep these limits" decision? Recommended accept.
8. **Two crafted files take longer than the design's timing rule.** 32,768 tiny pages take 89.5 s (79.3 s in Chromium); the Group 4 file with one row per strip at the budget takes 30.2 s (33.7 s). Both stay well under the memory ceiling. The page-count cost is pdf-lib's own (its cost per page grows with the page count), so any later pdf-lib tool with very many pages meets it too. Accept for now? Recommended accept, as for Repair PDF's crafted worst case.
9. **Cancel once the file is made.** On every tool, Cancel is ignored once the job has made its file, and the result appears a moment later; Start again and leaving the page still drop it (decision 17). Recommended keep.
10. **New sentences for the page-text review:** the too-large sentences naming the side and memory limits, the work-budget wording, the HEIC refusal and the damaged-file words, with both page texts, go to the owner's review in issue #7.
11. **What starting a job tells GitHub.** On this page a file that is too large, damaged at read time or unreadable in this browser holds the main button, so starting a job can tell GitHub the chosen files were not turned away (nothing of their contents, names or sizes). Should the Privacy page say this once for every tool rather than per page? Recommended: one site-wide sentence, worded by the owner; the draft adds a per-page sentence until then.

**The agent's choice, named for the owner: the tool's id and name.** Id `webp-tiff-to-pdf`, and "WebP and TIFF to PDF" wherever one name for the whole tool is needed (each page keeps its own name, "WebP to PDF" and "TIFF to PDF"). This is the plainest choice: it says what the tool does now and names nothing it refuses. A neutral id such as `more-images-to-pdf` would outlast a later HEIC addition but says less; the id is internal (never in an address or on a page), so a later change that adds HEIC can rename or keep it at small cost. Keeping `heic-webp-tiff-to-pdf` would name a format the tool turns away. The catalogue row reads "HEIC, WebP, TIFF to PDF"; the departure is recorded under "`SPEC.md` sections" above. The OpenSpec change keeps its folder name, `add-heic-webp-tiff-to-pdf`, so earlier references still find it.

**Open decisions in `SPEC.md` touched:** none. With HEIC left out no library is added, so "Licence" is not touched and no `LICENSE` file is added. **Owner decisions followed:** 13 Nov (one tool with pages; Image to PDF's rules), 21 Nov (large pictures get a notice), 22 Nov (requests do not depend on the file), 23 Nov (Phase 2 before the Phase 1 gate), 29 Nov (HEIC left out for now; a new tool), 30 Nov (refuse above 100 MP; keep the TIFF limits). **Existing open questions this tool also meets:** Image to PDF page size and margin; picture details (none copied); very large PNGs (question 2a uses the same rule); shared pieces in tool pull requests (the pieces above are named under it).

## Capabilities

### New Capabilities

- `webp-tiff-to-pdf`: what the tool at `/webp-to-pdf` and `/tiff-to-pdf` does: which pictures it takes and refuses (HEIC included), how each becomes a page, every state that applies, limits on hostile pictures, nothing uploaded, and the words on each page.

### Modified Capabilities

- `tool-registry`: the tool is one entry with two pages, and `/heic-to-pdf` is recorded as left out by the owner; every media type a tool accepts has a first-bytes check, and the picker's extensions come from one map beside those checks.
- `tool-engines`: for this tool, TIFF is read by our own code, WebP by the browser's decoder, and HEIC is not decoded until the owner revisits the 29 Nov decision.

## Impact

- **Before this change, in its own pull request with no change in behaviour:** Image to PDF's `place`, `a4`, `pointsPerPixel`, `alternateFor` and embed steps move into `src/engines/picture-pages.ts`, and `encodeJpeg` moves from `shrink.ts` into `picture.ts` beside `walkJpeg` and `jpegForPdf`; outputs byte-identical (Image to PDF, Compress PDF, Compress to a target size).
- **New code:** `src/engines/tools/webp-tiff-to-pdf.ts`; `src/engines/webp.ts`, `src/engines/tiff.ts`, `src/engines/ccitt.ts`; `src/widget/budget.ts`; two page texts; fixtures; unit, end-to-end, long-task and no-upload tests.
- **Changed code:** the registry and its test; `accept.ts` (first bytes, the extension map, HEIC recognition); `FilePicker` (its accept attribute, and the later hand-off of a pick); `useToolRun.ts` (slices and batches, the pick token, the result one task later), `run-job.ts` (`JobTurn`) and `failures.ts` (a refusal with a reason, the HEIC words from the registry, the too-large words); `src/widget/listing.ts` (new); `state.ts` (the shared budget, `file-damaged`); `ToolWorkspace` (`listPages: 'when-several'`, the named 20,000-page notice behind `namesLongFile`, the hidden and held list); `types.ts`, `messages.ts`, `client.ts`, `worker-core.ts` (the optional thumbnail hook, declared outcomes, the `file` on a `file-damaged` failure); `check-worker.mjs`, `page-weight.mjs`; Image to PDF's request lists; the Privacy draft. No change to `LibraryName`, `libraries.ts` or `picture-thumbnail.ts`. No `LICENSES.md` line.
- **Page budget:** no effect before a pick. **WebAssembly:** none.
