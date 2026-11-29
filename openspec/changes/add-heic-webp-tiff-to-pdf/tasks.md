# Tasks

The owner decided on 29 Nov 2026 (CLAUDE.md: Owner decisions, 29 Nov 2026): HEIC is left out for now, and WebP and TIFF are a new tool. No open owner question blocks building; questions 1 to 5 in the proposal keep their defaults.

## 0. Before this change (own pull request, no change in behaviour)

- [ ] 0.1 Move `a4`, `pointsPerPixel`, `Placement`, `place`, `alternateFor` and Image to PDF's per-picture embed steps from `src/engines/tools/images-to-pdf.ts` into `src/engines/picture-pages.ts`; Image to PDF's tests change only in import lines; its output is byte-identical on every picture fixture (a test compares before and after); `check:worker`, `weigh` and the e2e Image to PDF spec pass; the pull request names any new built file and its size

## 1. Registry entry

- [ ] 1.1 Add the `webp-tiff-to-pdf` entry after `images-to-pdf` in `src/tools/registry.ts`, phase 2, group `to-pdf`, with the pages `webp-to-pdf` and `tiff-to-pdf` and the words in design decision 3; the registry test checks titles under 60 characters, descriptions under 155, the order test counts the entry after PNG to PDF, and the catalogue test names `/heic-to-pdf` as left out by the owner's decision of 29 Nov 2026 (a published one fails); `check:seo` passes with two new pages in the sitemap
- [ ] 1.2 Extensions in `accepts` (registry type, `FilePicker`'s `accept`); the registry test refuses an extension with no matching media type; a component test of the attribute
- [ ] 1.3 First bytes for WebP and TIFF in `src/widget/accept.ts`, and HEIC recognised only to refuse it (design decision 6): the refusal carries its reason through `useToolRun.ts` to the refused-names sentence in `failures.ts`; `accept.test.ts` covers each type, a renamed file, a HEIC named `.webp` and an AVIF (ordinary refusal); unit tests that every other tool's refusal sentence is unchanged
- [ ] 1.4 `listPages: 'when-several'` in the widget words and rows; unit tests that Image to PDF's rows are unchanged

## 2. Engine: WebP and TIFF readers

- [ ] 2.1 `src/engines/webp.ts` (design decision 4): RIFF walk, `VP8 `/`VP8L`/`VP8X` sizes, lossless, alpha, animated, profile, frame-against-canvas check, rebuilt decoder bytes without `EXIF`, `XMP ` or unknown chunks; bounded loops; `webp.test.ts` with truncated, looping, oversized and random inputs
- [ ] 2.2 `src/engines/tiff.ts` (design decision 5): header, directory chain with seen-offset set and the spec's bounds, tag reading with overflow checks, taken and refused compressions, photometrics, bit depths, planar and extra samples, strips and tiles, reduced-size copies skipped, orientation; PackBits and LZW unpackers stopping at the stated size; Deflate through `inflateLimited`; predictor 2; band-wise unpacking with a byte budget; `tiff.test.ts` for each rule and each refusal
- [ ] 2.3 `src/engines/ccitt.ts`: modified Huffman, Group 3 1D and 2D (fill bits, no uncompressed mode) and Group 4, from ITU-T T.4 and T.6, one row at a time, run lengths checked against the width; `ccitt.test.ts` compares every strip of the CCITT fixtures with PDF.js drawing the same data as `/CCITTFaxDecode`, plus truncated and bit-flipped inputs that end in "damaged" within 2 s

## 3. Engine: the tool

- [ ] 3.1 `src/engines/tools/webp-tiff-to-pdf.ts`: `loads` (`read: ['fflate']`, `job: ['fflate', 'pdflib']`), `thumbnails: 'picture'`, `inspect` (header sizes, pages, `pixels` above 50 million, damaged and unsupported outcomes), and `run` (JPG and PNG through Image to PDF's shared steps; lossy WebP and redrawn JPEG-in-TIFF saved once at quality 0.92 through `encodeJpeg`; whole-JPG TIFF pages put in as they are; lossless sources deflated with soft masks; pictures over 16,777,216 pixels scaled; profiles through `profileColourOnly`; no Info or XMP; progress by page then writing)
- [ ] 3.2 `decodePicture` in `tool.worker.ts` takes a WebP, with `colorSpaceConversion: 'none'` for a job; the engine gets `canvas.jpeg` and `canvas.pixels` as Compress and Crop do; no change to `libraries.ts`

## 4. Engine unit tests and fixtures

- [ ] 4.1 Fixtures, committed with how they were made in `tests/fixtures/README.md` (none are shipped): WebPs (lossy, lossless, see-through lossy and lossless, alpha fading 0 to 255, animated, Display P3 profile, EXIF and XMP with marker texts and GPS, a 10 KB claim of 16,383 × 16,383, truncated, canvas-frame mismatch); TIFFs (none, PackBits with `0x80` bytes, LZW with and without predictor 2, Deflate, a Deflate bomb, JPEG with `JPEGTables` in one strip and in several, old JPEG, Group 3 1D, Group 3 2D, Group 4 in one and several strips with FillOrder 1 and 2, WhiteIsZero and BlackIsZero, 2/4/16-bit grey, 16-bit RGB, palette, CMYK, associated and unassociated alpha, planar, tiled, multi-page with a reduced-size copy, Orientation 1 to 8 with four coloured corners, text tags, XMP, IPTC and GPS with marker texts, a directory loop, an offset past the end, a 60,000 × 60,000 Group 4 claim, a 20,001-page file made by script and not committed, BigTIFF, floating point, CIELab, LZMA); and one small HEIC made by libheif (for the refusal only; never decoded)
- [ ] 4.2 `webp-tiff-to-pdf.test.ts`: every fixture through `inspect` and `run`, checking with qpdf's JSON each page's size, the image's filter, bit depth, colour space, decode array and soft mask, `qpdf --check`, no `/Info`, `/Metadata` or marker text in decoded output; pixels of lossless pages equal the source's drawn by PDF.js (one-bit and palette exactly, see-through within 1 over white); TIFF orientation corners; large pictures scaled to at most 16,777,216 pixels; the decoded-size budget never exceeded (spy on allocations); run against every file in `tests/fixtures/` (PDFs are refused by the page's type check), each outcome recorded in the fixtures README
- [ ] 4.3 `picture-thumbnail.ts` gains WebP and TIFF paths; unit tests with `@napi-rs/canvas` that nothing over 50 million pixels is decoded and a TIFF thumbnail never builds a full-size buffer

## 5. Worker wiring checks

- [ ] 5.1 `page-weight.mjs` and `check-worker.mjs` list the new engine file and confirm `webp.ts`, `tiff.ts` and `ccitt.ts` are inside it and not in the worker file; lint keeps `createImageBitmap` and `OffscreenCanvas` out of `src/engines/`

## 6. Page and page text

- [ ] 6.1 The two pages render with their own heading, sentence, title, description and widget words, and the home page and the "Convert to PDF" hub list them after Image to PDF (the hub's words updated in this change, as `add-search-basics` asks)
- [ ] 6.2 Write `src/content/tools/webp-to-pdf.md` and `tiff-to-pdf.md`, 250 to 500 words each, marked as drafts: lossy WebP saved again as JPG, animated WebP gives its first picture, TIFF pages each become a page, fax scans stay black and white, 16-bit stored at 8, what is refused, details not copied, nothing uploaded; checked against "Banned patterns"
- [ ] 6.3 The Privacy draft names the new formats under the same promise (no new kind of data)

## 7. End-to-end test

- [ ] 7.1 `tests/e2e/webp-tiff-to-pdf.spec.ts` at 360px and 1280px: choose a WebP and a three-page TIFF, rows (no count for the WebP, "3 pages" for the TIFF), thumbnails, a JPG on the WebP page, a HEIC (and a HEIC named `photo.webp`) refused with its sentence and nothing listed, a renamed text file refused, reorder by keyboard with announcement, remove, convert and check the download (page count, order, name, `qpdf --check`), damaged and unsupported TIFFs with others and alone, the huge WebP notice with the main button working, Cancel, engine-load failure, the 100 MB notice
- [ ] 7.2 `uniform-requests.spec.ts` gains both pages with a WebP, a TIFF, a damaged TIFF, a HEIC and a text file; `csp.spec.ts` runs a WebP job, so Firefox in CI decodes WebP in the worker

## 8. No-upload test

- [ ] 8.1 The tool's no-upload test: the exact allowlist from the build (engine, shared picture files, `pdflib`, `fflate`; no qpdf, no PDF.js), file names, stems, the camera name and GPS text as secrets for requests, console and title, and searched for in the downloaded PDF; nothing stored; the address with no query and no hash

## 9. Screenshots, licences, checks and review

- [ ] 9.1 Screenshots of `/webp-to-pdf` and `/tiff-to-pdf` at 360px and 1280px, light and dark: empty, listed with thumbnails, working, result, damaged, the large-picture notice; nothing overflows at 200% text size
- [ ] 9.2 `LICENSES.md`: no line needed (no new dependency); confirm in the pull request
- [ ] 9.3 Run lint, the type check, unit tests, the build, `weigh`, `check:worker`, `check:base`, `check:csp`, `check:seo`, end-to-end tests and `openspec validate --all --strict`; record measured job times and memory for the 12-megapixel WebP, a 100 MB multi-page TIFF and the bomb fixtures in Chromium
- [ ] 9.4 Add hand checks to issue #7: WebP decoding in a worker in Safari and iOS Safari; PDFs opened in Chrome, Firefox, Adobe Reader and macOS Preview (fax pages, CMYK, palette, see-through); pages tried in Firefox, Safari, Edge, Android Chrome and iOS Safari at phone size; the TIFF picker on Windows and Android; screen reader
- [ ] 9.5 Run the review panel (see the review-panel skill) and resolve its findings; the pull request lists the owner decisions of 29 Nov 2026, the remaining owner questions 1 to 5 with their defaults, the agent's choice of id and name and the departure from the catalogue row, and does not call the tool done

## 10. Not in this change: HEIC

HEIC is left out for now by the owner's decision of 29 Nov 2026 (CLAUDE.md: Owner decisions, 29 Nov 2026): no HEIC decoder, no `/heic-to-pdf` page, no HEIC fixtures beyond the one used to test the refusal, no `LICENSES.md` line. The only HEIC work in this change is the refusal by first bytes (tasks 1.3, 4.1 and 7.1). Any later HEIC work needs its own change after the owner revisits the decision.

## Workflow follow-up

- After merge: archive the change, add a CLAUDE.md entry, and add the owner questions to "Questions waiting for the owner".
