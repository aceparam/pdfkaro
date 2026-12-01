# Proposal

## Why

Extract images is the next Phase 2 browser tool in catalogue order. Under "Convert from PDF", PDF to text (Phase 2) is built; the row after it is Extract images (`/extract-images-from-pdf`, Browser, Phase 2; `SPEC.md` "Tool catalogue", Convert from PDF, fourth row). The rows before it in earlier groups are built or are server tools waiting for the owner's host decision. Visitors need the photos, logos or scans inside a PDF as picture files, at the size and quality they were stored, not as a picture of the whole page (which PDF to JPG already gives).

## What Changes

- **One new tool, `extract-images`, one page, `/extract-images-from-pdf`,** "Extract images", in "Convert from PDF" after PDF to text. Title "Extract images from a PDF in your browser - PDFkaro"; meta description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded."; heading "Extract images from a PDF"; sentence "Save the pictures inside a PDF as JPG and PNG files. Files stay on your device."; main button "Extract images and download"; done heading "Your download is ready"; 250 to 500 words below the tool, marked as a draft. No options.
- **Choosing a file:** one PDF, from the picker, a drop or paste, listed as one row (first-page thumbnail, name, pages, size), as PDF to text lists it. A protected file asks for its password through the shared password field; a damaged one shows the damaged notice with the link to Repair PDF.
- **Which pictures** (owner decision B4, "Pictures the pages show"): the pictures each page draws, found by reading the page's drawing instructions with the content reader (`content.ts`): every `Do` that names a picture, and every `Do` that names a form, followed into that form's own drawing, each picture object given once, in page order (within a page, in the order first drawn). Where a page's or a form's drawing cannot be read with certainty (a stream the reader is in doubt about, cannot decode or finds too large, a `Do` name its resources do not hold, or forms nested deeper than 32), every picture that page or form lists in its resources is given instead, so a picture a page lists but does not draw can come out; the page text, a result note and the Privacy draft say so. No content stream on any fixture was in doubt (measured, 1 Dec 2026). Pictures no page draws or lists, masks, stored page thumbnails, and pictures inside comments, stamps, form fields, patterns and Type 3 fonts are not given.
- **How each picture is written,** never redrawn, scaled or turned:
  - **JPG pictures** (`/DCTDecode`, grey, RGB or CMYK, 8-bit, baseline or progressive, at most 1,000 scans (N15)) come out as `.jpg` with the same picture data, byte for byte, rebuilt from the parts needed to draw it (owner decision B3, "Remove them"): camera details, places, comments, thumbnails, trailing data and colour profiles stored inside the JPG are left out. The JPG's own frame must match the PDF's description of it; a CMYK JPG is given only when picture viewers read its values the way the PDF does.
  - **Pictures stored without loss** (`/FlateDecode`, 1, 2, 4, 8 or 16 bits, grey, RGB or a palette of either, with or without a PNG predictor) come out as `.png` without loss, at their own bit depth. When the PDF already stores PNG-style rows and every check passes, its stored data goes into the PNG as it is; otherwise the rows are unpacked and packed again.
  - **Black-and-white scans** (`/CCITTFaxDecode`, Group 3 and Group 4) and **image masks** come out as one-bit `.png`, black on white.
  - **Left out, named on the page and in a fixed result note** (owner decision B2, "Leave out, say so", B5 below, and the agent's 1,000-scan limit, N15): JPEG 2000, JBIG2, pictures in CMYK stored without loss, spot colours (Separation, DeviceN), Lab, damaged pictures, very large pictures (over 100 million pixels, over 65,535 pixels a side (B5), or a JPG of more than 1,000 scans (the agent's choice, N15)), small pictures written inside a page's drawing (inline pictures), and pictures stored in other unusual ways.
  - **Transparency is not kept** (owner decision B1, "As stored, no mask"): a picture with a soft mask or a mask comes out as stored, and its see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides. Masks are not given as pictures of their own.
- **The result:** one picture gives that file (`report.jpg` or `report.png`); several give `report.zip` holding the pictures numbered in order, padded to the width of the total (three give `report-picture-1.jpg` to `report-picture-3.png`, twelve give `report-picture-01.jpg` to `report-picture-12.jpg`), each named `.jpg` or `.png` by what it holds. Fixed result notes: the pictures hold the same picture data as stored (JPGs without camera details, others as PNG without loss) and the PDF was not changed; each picture comes out once, whole, at its stored size and possibly sideways, including parts outside a crop, under a box or a redaction mark not yet applied, or in a hidden layer; which kinds are not copied out; see-through parts.
- **No pictures** (a text-only file, or only pictures this tool leaves out) gives no file: "No pictures could be copied out of this file." with "Text and drawn shapes are not pictures, and some kinds of picture cannot be copied out (listed below). PDF to JPG can make a picture of each whole page." Known only after the main button, as for the other tools with no new file.
- **Limits on hostile files:**
  - each drawing stream is read within the content reader's caps, and every decoded byte counts against the job's work budget;
  - before any picture data is read, the job adds up, from the pictures' descriptions alone, what they need: bytes unpacked and packed (a stored-path picture charged as if it fell back: unpacked twice, packed once), plus a fixed cost for every row; past the shared 2 GiB work budget, or past one zip's 65,535 files, the job stops before reading;
  - lossless data is unpacked in small pieces with a cap at exactly the described size and streamed into the PNG row by row; no whole unpacked picture is held;
  - the pictures given stop at 256 MiB (planned as PDF to JPG's 1 GiB; lowered at task 3.3, as the outputs and their zip are held together);
  - work and listing stops say "This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts."; the 256 MiB stop names its limit: "This file has too much in it to copy its pictures out, more than the 256 MB this tool makes at once. Use Split PDF first, then extract images from the parts."
- **Shared pieces riding along,** small and named in the pull request under the open owner question on shared pieces (kept riding along, the plain default):
  - outputs of two kinds: the widget words' `outputExtension` may be `'picture'`, meaning each output is a JPG or a PNG, named `.jpg` or `.png` by its first bytes, alone or inside the zip, with the download's type to match; anything else fails the job. `'picture'` never joins the closed list of output extensions;
  - `OutputTooLarge` moves whole from `src/widget/text-limits.ts` into `src/widget/zip-limits.ts`, already in the tool worker's file, so no new built file (its second caller, as `add-pdf-to-text` left for later); PDF to text's behaviour, words, outputs and requests do not change;
  - `outputTooLargeSentence` names a whole number of GiB as "1 GB" rather than "1,024 MB" (PDF to text's 256 MB unchanged; planned for this tool's 1 GiB stop, now 256 MiB, so no published sentence uses it yet);
  - `src/engines/zlib.ts` exports a rolling `Adler32`; `zlibDeflate` is untouched;
  - `ccitt.ts` and `src/widget/budget.ts` gain a second importer, so the fax decoder becomes a built file of its own (`ccitt-*.js`, about 2 KB), which WebP and TIFF to PDF then fetches as a separate file too; `content-*.js` gains a third importer.
- **The "Convert from PDF" hub words** name the pictures inside a PDF as well (drafts): description "Turn a PDF into pictures or text, or save the pictures inside it, in your browser. The file stays on your device and is not uploaded." (133 characters); sentence "Tools that turn the pages of a PDF into JPG or PNG pictures, copy out its text, or save the pictures inside it."; title unchanged.
- **Page text, the Privacy draft paragraph, tests and screenshots,** as for the earlier tools.

### Scope

- One tool. It reuses `ToolShell`, `FilePicker`, `PageGrid` (one row), `Result` and the widget; no new shared component.
- **Out of scope:** choosing pages or pictures, a minimum picture size or any other option; redrawing pictures (no scaling, turning, colour or format conversion); joining masks as transparency; converting CMYK, spot or Lab pictures; decoding JPEG 2000 or JBIG2; inline pictures; pictures of whole pages (PDF to JPG and PNG); next steps after the result (a known gap across the site, and for a zip by the owner's decision of 12 Nov 2026).

### `SPEC.md` sections

- "Tool catalogue": Extract images, `/extract-images-from-pdf`, Convert from PDF, Browser, Phase 2.
- "What we are building", rule 4, "Honest about limits": kinds the tool cannot copy out are named on the page and in a result note, never claimed complete; a file with none gives no file and a sentence.
- "Architecture and tech stack": qpdf for the file's structure, and "Rules for the code" 1 to 4. No PDF.js in the job.
- "Tool page anatomy" parts 1 to 7, and "States every tool handles".
- "Details that apply everywhere": output names; "Several outputs download as one zip"; nothing downloads on its own; sizes in plain units.
- "SEO": "Every tool page" and "Site-wide" (the group's hub words).
- "Privacy, limits and security", "Browser tools". "There is no fixed size limit": the 100-million-pixel and 65,535-pixel-a-side limits (owner decision B5), the 2 GiB work budget and the 256 MiB stop are limits on pictures, work and output against hostile files, not on the file picked; like the owner's 30 Nov 2026 WebP and TIFF limits, they depart from that sentence, and the work and output limits are put to the owner (N7).
- "Definition of done", "Each tool": `qpdf --check` and the four PDF readers do not apply to JPG and PNG files; in their place every output is checked by its own structure in unit tests and opened by hand in the systems' picture viewers (design decision 15).

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same for every file on this page, a damaged, protected or wrong-kind file included: the worker and the workspace chunk; qpdf, its WebAssembly and `inspect`; this tool's engine and the files it imports statically (`picture-*.js`, `zlib-*.js`, `content-*.js`, `ccitt-*.js`, as the build splits them); and PDF.js, its worker, its fixed helper data and the thumbnail step, for the first-page thumbnail. At the main button a fresh worker loads the job set: qpdf and `fflate`, and the engine with the same static imports. No PDF.js and no pdf-lib in the job; the engine makes no dynamic `import()`.

**What the number of requests can tell GitHub** (N11): each qpdf instance is its own WebAssembly request where the cache is not used. A job makes two for the plain copy and its page count, one to read the pages, then batches of drawing streams (cut at 32 MiB of stated length or 20,000 streams, one round for each level of forms), then palette batches and picture batches (cut the same way). A job that finds no copyable picture or stops at a limit makes no picture batch. So the count can tell GitHub whether the file had pictures this tool copies, roughly how much picture data (in 32 MiB steps), roughly how many pictures (in 20,000 steps), whether some of the pictures copied keep their colours in a separate table (a palette whose lookup is a stream adds palette batches), and whether a limit stopped the job; and, from the drawing batches, read whether or not the file has pictures, roughly how much drawing the pages hold (in 32 MiB or 20,000-stream steps for each level of forms) and how deeply its forms nest. Nothing of the file itself is sent. Default: a page Privacy sentence says so, as for Repair PDF and Flatten PDF; its wording is the owner's.

## Open decisions and owner questions

**Owner decisions followed:** 11 Nov 2026 (PDF.js's fixed helper data, for thumbnails); 12 Nov 2026 (several outputs as one zip with `fflate`; no next steps for a zip; the 65,535-file and 4 GB zip limit); 13 Nov 2026 (the agent merges once CI and the panel pass); 22 Nov 2026 (requests do not depend on the file); 23 Nov 2026 (Phase 2 before the Phase 1 gate); 28 Nov 2026 (the damaged notice links to Repair PDF); 30 Nov 2026 (the 100 ms rule judged on our own code; the WebP and TIFF pixel limits, followed by B5).

**Open decisions in `SPEC.md` touched:** none. No library is added, so "Licence" is not touched.

**Existing open owner questions this tool meets:** "Picture details" (JPGs rebuilt without them, B3); "Shared pieces in tool pull requests" (the pieces above ride along, the plain default, and are named); "Next steps after the result" (not built); "The 1 GB stop in PDF to JPG and PNG" (the same doubling while zipping; this tool's stop was lowered to 256 MiB at task 3.3).

**Owner decisions for this change (1 Dec 2026):**

- **B1. Transparency: (a), "As stored, no mask".** Each picture comes out as stored, without its mask; a result note says see-through parts may show black, white or whatever the file stores there. Not built: joining masks as PNG transparency; masks as pictures of their own.
- **B2. Pictures a JPG or PNG cannot hold as stored: (a), "Leave out, say so".** JPEG 2000, JBIG2, lossless CMYK, spot colours, Lab and inline pictures are left out and named on the page and in a result note; a file holding only such pictures gives no file. Not built: conversion, `.jp2` output, inline pictures.
- **B3. Details inside JPGs: (a), "Remove them".** JPGs are rebuilt with their picture data byte for byte, without camera details, dates, places, comments, thumbnails or colour profiles.
- **B4. Which pictures: (a), "Pictures the pages show".** Pictures drawn on the pages, including through forms, each once, in page order. Read faithfully by drawing (the content reader), with the resource list only where a drawing cannot be read with certainty, which is said on the page.
- **B5. Very large pictures: "Leave out above 100 MP".** A picture over 100 million pixels in total is left out and named on the page and in the left-out note, matching the 30 Nov 2026 WebP and TIFF limit; so is a picture over 65,535 pixels on a side.

**Non-blocking questions, each with a default used here, for the pull request:**

- **N1. Names and words:** "Extract images", "Extract images from a PDF", "Extract images and download", "Your download is ready", `report.jpg` or `report.png`, `report.zip` of `report-picture-N`; "picture" in sentences, "images" in the title and button as people search; the hub words; the four result notes; for the page-text review in issue #7.
- **N2. Order:** page order, and within a page the order first drawn; where a drawing cannot be read, by the name the page gives the picture. Names carry no page number.
- **N3. Duplicates:** each picture object once; the same picture stored twice as two objects comes out twice.
- **N4. Small pictures:** every picture is given, whatever its size; no minimum.
- **N5. Whole and as stored:** a picture comes out whole, at its stored size and possibly sideways, even where a page shows only part of it, covers it, puts a redaction mark not yet applied over it, turns it or puts it in a hidden layer; the page says so.
- **N6. Colour profiles:** neither a PNG nor a JPG carries a colour profile; a picture stored with an ICC profile comes out as plain RGB or grey, so wide-gamut colours may look a little different.
- **N7. Work and output limits:** the 2 GiB work budget (the measured 106 MB lossless scans file plans about 313 MB of data, plus row costs), the 256 MiB stop on what is given (lowered from 1 GiB at task 3.3: outputs and their zip are held together; a 106 MB scans file peaks at 0.92 GB in Node, and a file of about 110 MB whose pictures grow 2.4 times would reach about 1.25 GB, estimated), one sentence for work and listing stops and one naming 256 MB. Level 1 packing for PNGs (level 9 took hours on hostile rows) makes some PNGs a little larger. Like the 30 Nov WebP and TIFF limits, they are limits against hostile files, not on the file picked. Keep, raise or remove?
- **N8. No pictures:** no file, with a sentence, known only after the main button.
- **N9. Copying restrictions:** a file whose owner forbade copying content is read like any other, as the other tools ignore restrictions; the page asks visitors to copy only pictures they are allowed to.
- **N10. 16-bit pictures** come out as 16-bit PNGs, without loss.
- **N11. Requests:** the qpdf instance count depends on the file, as described above, including how much drawing the pages hold (true even for a file with no pictures) and whether some copied pictures keep their colours in a separate table (added at stage 2, privacy review); a page Privacy sentence says what it can tell GitHub. Accept, with that sentence in the owner's words?
- **N12. Image masks and black-and-white scans** come out black on white, with no transparency.
- **N13. A JPG whose own frame does not match its PDF description** (crafted or broken files) is left out, as Compress PDF leaves it alone.
- **N14. The listed-not-drawn fallback:** where a drawing cannot be read with certainty, every picture its resources list is given, which can include a picture the page never shows. Keep (recommended: nothing a page may draw is silently missed), or give nothing from that page and say so? If task 3.2 finds the drawing scan missing names in ordinary files (the planning measurement did not resolve `grey-only.pdf`'s `Do` names), the count is recorded and put to the owner here before merge.
- **N15. JPGs of more than 1,000 scans** are left out as hostile (a progressive JPG of thousands of scans can stall a viewer), named among very large pictures. This is the agent's choice, not part of B5. Keep?

## Capabilities

### New Capabilities

- `extract-images`: what the tool at `/extract-images-from-pdf` does: choosing one PDF, which pictures are found and in what order, how each kind is written, what is left out and how that is said, duplicates, the result and its names, no pictures found, every state of "States every tool handles", the limits on hostile files, nothing uploaded, and the words on the page.

### Modified Capabilities

- `tool-page`: "Output names" gains outputs of two kinds: a tool whose outputs are pictures of either kind names each `.jpg` or `.png` by what it holds, alone or inside the zip, and the download carries that type.
- `tool-registry`: the "Convert from PDF" group's words name the pictures inside a PDF as well, and the tool sits after PDF to text.

## Impact

- **New code:** `src/engines/tools/extract-images.ts` (the engine: drawing scan, plan, writing each picture); `src/engines/png.ts` (a PNG writer with its own streaming zlib framing on fflate's `Deflate`, row-wise unfiltering and CRC-32; chunks `IHDR`, `PLTE`, `IDAT`, `IEND` only); `src/content/tools/extract-images-from-pdf.md`; `tests/unit/extract-images.test.ts`, `tests/unit/png.test.ts`; `tests/e2e/extract-images.spec.ts`; `extract-kinds.pdf` in `tests/fixtures/make.mjs`.
- **Changed code:** the registry entry and the group's words, and the registry test; `src/widget/format.ts` (`pictureExtension`), the registry type, the worker's zip naming in `src/workers/worker-core.ts` and `isZipNaming` in `messages.ts`, and the page's single-output naming in `src/hooks/useToolRun.ts`; `src/widget/zip-limits.ts` (`OutputTooLarge`, moved), `src/widget/text-limits.ts` and `pdf-to-text.ts` (its import only), `src/widget/failures.ts` (GB wording); `src/engines/zlib.ts` (`Adler32` exported); `check-worker.mjs` (the engine's rules, the fax decoder's own file in place of the line-275 rule that wants it inside WebP and TIFF to PDF's engine file) and `page-weight.mjs`; the tool's no-upload test, WebP and TIFF to PDF's no-upload and uniform-requests file lists (the new `ccitt-*.js`), `uniform-requests.spec.ts`, `csp.spec.ts` and `performance.spec.ts`; `engine-loads-*` tests; the fixtures README; the Privacy draft (a paragraph and the requests sentence) and its guards.
- **Other tools:** no change in behaviour, words or outputs. Requests change only by file layout: WebP and TIFF to PDF fetches the fax decoder as its own file (`ccitt-*.js`) beside a smaller engine file; every tool whose job fetches `zlib-*.js` fetches it a few bytes larger (the `Adler32` export). Sizes before and after are recorded in task 4.1 and named in the pull request.
- **Page budget:** no change before a pick beyond the island's props. **WebAssembly:** qpdf's, at the pick and in the job, as every qpdf tool.
- **Dependencies:** none added; no `LICENSES.md` line.
