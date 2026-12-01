# Proposal

## Why

Extract images is the next Phase 2 browser tool in catalogue order. Under "Convert from PDF", PDF to text (Phase 2) is built; the row after it is Extract images (`/extract-images-from-pdf`, Browser, Phase 2; `SPEC.md` "Tool catalogue", Convert from PDF, fourth row). The rows before it in earlier groups are built or are server tools waiting for the owner's host decision. Visitors need the photos, logos or scans inside a PDF as picture files, at the size and quality they were stored, not as a picture of the whole page (which PDF to JPG already gives).

## What Changes

- **One new tool, `extract-images`, one page, `/extract-images-from-pdf`,** "Extract images", in "Convert from PDF" after PDF to text. Title "Extract images from a PDF in your browser - PDFkaro"; meta description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded."; heading "Extract images from a PDF"; sentence "Save the pictures inside a PDF as JPG and PNG files. Files stay on your device."; main button "Extract images and download"; 250 to 500 words below the tool, marked as a draft. No options.
- **Choosing a file:** one PDF, from the picker, a drop or paste, listed as one row (first-page thumbnail, name, pages, size), as PDF to text lists it. A protected file asks for its password through the shared password field; a damaged one shows the damaged notice with the link to Repair PDF.
- **Which pictures:** every picture object that a page draws through its resources, including pictures inside forms the page draws, each object given once, in the order of the first page that reaches it (within a page, by the name the page gives it). A picture used on 500 pages comes out once. Pictures no page reaches (left-overs from earlier edits), pictures used only as another picture's mask, and stored page thumbnails are not given (blocking owner question B4).
- **How each picture is written,** never redrawn, never scaled, never turned:
  - **JPG pictures** (`/DCTDecode`, grey, RGB or CMYK, 8-bit, baseline or progressive) come out as `.jpg` with their coded picture data byte for byte, rebuilt from the parts needed to draw it, as Image to PDF and Compress PDF already rebuild JPGs: camera details, places, comments, thumbnails and colour profiles inside the JPG are left out (blocking owner question B3). The JPG's own frame must match the PDF's description of it; a CMYK JPG is given only when the way the PDF reads its values is the way picture viewers read them.
  - **Pictures stored without loss** (`/FlateDecode`, 1, 2, 4, 8 or 16 bits, grey, RGB or a palette of either, with or without a PNG predictor) come out as `.png` without loss, at their own bit depth. When the PDF already stores PNG-style rows, the stored data goes into the PNG as it is, after it is checked; otherwise the rows are unpacked and packed again.
  - **Black-and-white scans** (`/CCITTFaxDecode`, Group 3 and Group 4) and **image masks** (one-bit stencils) come out as one-bit `.png`, black on white.
  - **Left out, named on the page and in a fixed result note** (blocking owner question B2): JPEG 2000, JBIG2, pictures in CMYK stored without loss, spot colours (Separation, DeviceN), Lab, unusual decode settings, pictures whose data is damaged, and small pictures written inside a page's drawing (inline pictures). Pictures inside comments, stamps and form fields, inside patterns and inside Type 3 fonts are also left out (B4).
  - **Transparency is not kept** (blocking owner question B1): a picture with a soft mask or a mask comes out as stored, and its see-through parts show whatever colour is stored there, often black. Masks are not given as pictures of their own.
- **The result:** one picture gives that file (`report.jpg` or `report.png`); several give `report.zip` holding `report-picture-01.jpg`, `report-picture-02.png` and so on, numbered in order, each named `.jpg` or `.png` by what it holds. Fixed result notes say: pictures are copied as stored (JPGs without camera details, others as PNG without loss) and the PDF was not changed; each picture is given once, whole, at its own size and turn, even where a page shows only part of it or covers it; which kinds are left out; transparent parts are not kept.
- **No pictures** (a text-only file, or only pictures this tool leaves out) gives no file: "No pictures were found in this file." with advice naming drawn shapes, text and the kinds left out, through the shared `noSmaller` words. Known only after the main button, as for the other tools with no new file.
- **Limits on hostile files:** pictures are found from qpdf's JSON of dictionaries with no stream data, in one linear walk that reads each resources dictionary, each `/XObject` dictionary and each object once. Before any picture data is read, the job adds up the work its pictures need from their dictionaries (bytes unpacked, and packed again where they are rewritten) against the shared 2 GiB work budget, and the count against one zip's 65,535 files. Lossless data is unpacked in small pieces with a cap at exactly the size the dictionary gives and streamed straight into the PNG, so no whole unpacked picture is held. The pictures given stop at 1 GiB, as PDF to JPG's do. Past the work budget, the 1 GiB stop or a listing too large to read, the job stops with one sentence of its own words: "This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts."
- **Shared pieces riding along,** small and named in the pull request under the open owner question on shared pieces:
  - outputs of two kinds: a tool's widget words may say `outputExtension: 'picture'`, meaning each output is a JPG or a PNG, named `.jpg` or `.png` by its first bytes, alone or inside the zip, with the download's type to match; anything else fails the job;
  - `OutputTooLarge` moves whole from `src/widget/text-limits.ts` to a neutral `src/widget/output-limits.ts` (its second caller, as `add-pdf-to-text` left for later); PDF to text's behaviour, words and outputs do not change;
  - a streaming zlib writer in `src/engines/zlib.ts` (fflate's streaming `Deflate` with a rolling Adler-32), so a PNG is packed as its rows arrive.
- **The "Convert from PDF" hub words** name the pictures inside a PDF as well (drafts for the owner): description "Turn a PDF into pictures or text, or save the pictures inside it, in your browser. The file stays on your device and is not uploaded." (133 characters); sentence "Tools that turn the pages of a PDF into JPG or PNG pictures, copy out its text, or save the pictures inside it."; title unchanged.
- **Page text, the Privacy draft paragraph, tests and screenshots,** as for the earlier tools.

### Scope

- One tool. It reuses `ToolShell`, `FilePicker`, `PageGrid` (one row), `Result` and the widget; no new shared component.
- **Out of scope:**
  - choosing pages or pictures, a minimum picture size, or any other option (Extract pages first; the page text says so);
  - redrawing pictures: no scaling, no turning, no colour conversion, no format conversion of a JPG;
  - joining masks as transparency (B1, alternative b), converting CMYK, spot or Lab pictures, decoding JPEG 2000 or JBIG2 (B2, alternative b), reading inline pictures with the content reader (B2/B4, later);
  - pictures of whole pages (PDF to JPG and PDF to PNG do that);
  - next steps after the result, a known gap across the site, and for a zip by the owner's decision of 12 Nov 2026.

### `SPEC.md` sections

- "Tool catalogue": Extract images, `/extract-images-from-pdf`, Convert from PDF, Browser, Phase 2.
- "What we are building", rule 4, "Honest about limits": pictures the tool cannot copy out are named on the page and in a result note; a file with none gives no file and a sentence.
- "Architecture and tech stack": qpdf for reading the file's structure, and "Rules for the code" 1 to 4. No PDF.js in the job.
- "Tool page anatomy" parts 1 to 7, and "States every tool handles".
- "Details that apply everywhere": output names; "Several outputs download as one zip"; nothing downloads on its own; sizes in plain units.
- "SEO": "Every tool page" and "Site-wide" (the group's hub words).
- "Privacy, limits and security", "Browser tools", and "There is no fixed size limit": the 2 GiB work budget and the 1 GiB stop are limits on what one job does and makes, not on the file picked, read as within it, as PDF to JPG's 1 GB stop is (owner question N7).
- "Definition of done", "Each tool": `qpdf --check` and the four PDF readers do not apply to JPG and PNG files; in their place every output is checked by its own structure in unit tests and opened by hand in the systems' picture viewers (design decision 13).

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same for every file on this page, a damaged, protected or wrong-kind file included: the worker and the workspace chunk; qpdf, its WebAssembly and `inspect`, to read the file and ask for a password; this tool's engine; and PDF.js, its worker, its fixed helper data and the thumbnail step, for the first-page thumbnail. At the main button a fresh worker loads the job set: qpdf and `fflate` (unpacking, packing PNGs and the zip), and the engine. No PDF.js and no pdf-lib in the job. As for Compress PDF and Grayscale PDF, the number of qpdf instances (each its own WebAssembly request) in a job depends on the file: one for the plain copy, one to count pages, one to read the pages and one per batch of up to 2,000 pictures (owner question N11). The exact list is taken from the build and written into the no-upload and uniform-requests tests.

## Open decisions and owner questions

**Owner decisions followed:** 11 Nov 2026 (PDF.js's helper data is one fixed set, for thumbnails); 12 Nov 2026 (several outputs download as one zip made with `fflate`; no next steps for a zip; the 65,535-file and 4 GB zip limit); 13 Nov 2026 (the agent merges once CI and the panel pass); 22 Nov 2026 (requests do not depend on the file); 23 Nov 2026 (Phase 2 before the Phase 1 gate; catalogue order, browser tools first); 28 Nov 2026 (the damaged notice links to Repair PDF); 30 Nov 2026 (the 100 ms rule judged on our own code).

**Open decisions in `SPEC.md` touched:** none. No library is added, so "Licence" is not touched.

**Existing open owner questions this tool meets:**

- **Picture details** (Image to PDF copies none): this tool's JPGs are rebuilt the same way, so no camera details, places or comments stored inside a JPG come out (B3).
- **Shared pieces in tool pull requests:** the three small pieces above ride along and are named.
- **Next steps after the result:** not built, as for every tool; for a zip the owner's 12 Nov decision applies.
- **The 1 GB stop in PDF to JPG and PNG:** the same limit is reused here, with this tool's own words.

**Blocking questions for the owner, which change what gets built.** Each has a recommended default (the plainer option first); the tasks are written for the recommended defaults, and these are to be asked before building.

- **B1. Transparency.** **Decided by the owner on 1 Dec 2026: (a), "As stored, no mask".** A logo or cut-out photo in a PDF is often stored as a picture plus a soft mask that says which parts show. (a) Give the picture as stored, without its mask; its see-through parts show whatever colour is stored there (often black), and a result note and the page text say so (recommended: no decoding of JPGs, every output is the stored data, and it matches what common extractors give by default). (b) Join a soft mask or mask of the same size to its picture as a PNG with transparency; a JPG with a mask is then decoded by the browser and saved as a PNG (larger, and no longer the stored data), with new limits for decoding. (c) As (a), and also give each mask as a grey picture of its own.
- **B2. Pictures a JPG or PNG cannot hold as stored.** **Decided by the owner on 1 Dec 2026: (a), "Leave out, say so".** JPEG 2000, JBIG2, CMYK stored without loss, spot colours (Separation, DeviceN), Lab, and inline pictures. (a) Leave them out, named in the page text and in a fixed result note; a file holding only such pictures gives no file (recommended: every output stays the stored picture, no colour is guessed). (b) Convert CMYK and single spot colours to RGB or grey by the simple formulas (colours will not match print), and give JPEG 2000 as a `.jp2` file as stored (opens in macOS Preview and some editors, not in most browsers or Windows Photos); JBIG2, Lab and inline pictures still left out. (c) Read inline pictures too, with the content reader (`content.ts`), as a later change of its own.
- **B3. Details inside JPGs.** **Decided by the owner on 1 Dec 2026: (a), "Remove them".** A JPG inside a PDF can still carry its camera's details (maker, model, date, GPS place), measured in `compress-scans.pdf`. (a) Leave them out: each JPG is rebuilt from the parts needed to draw it, its coded picture data byte for byte, so it looks exactly the same, but camera details, places, comments, thumbnails and any colour profile stored inside the JPG are dropped (recommended: what Image to PDF and Compress PDF already do, and it never hands a visitor a place they did not know was there). (b) Give each JPG byte for byte as stored, details included, and say so on the page.
- **B4. Which pictures.** **Decided by the owner on 1 Dec 2026: (a), "Pictures the pages show".** (a) Pictures the pages draw through their resources and the forms they draw, each object once, in page order (recommended: what a visitor sees on the pages). (b) As (a), and also pictures inside comments, stamps, form fields, patterns and Type 3 fonts. (c) Every picture object in the file, including ones no page shows (left-overs from earlier edits, which can hold what an author meant to remove).

**Non-blocking questions, each with a default used here, for the pull request:**

- **N1. Names and words:** "Extract images", "Extract images from a PDF", "Extract images and download", `report.jpg` or `report.png` for one picture, `report.zip` holding `report-picture-01.jpg` and so on; "picture" in sentences, "images" in the title and button as people search; the hub words; the result notes; for the page-text review in issue #7.
- **N2. Order:** by the first page a picture appears on; within a page, by the name the page gives it, not the order it is drawn. Names carry no page number.
- **N3. Duplicates:** each picture object once; the same picture stored twice as two objects comes out twice.
- **N4. Small pictures:** every picture is given, whatever its size; no minimum (a 1 by 1 spacer comes out too).
- **N5. Whole and as stored:** a picture comes out whole, at its own size and turn, even where a page shows only part of it, covers it, turns it or puts it in a hidden layer; the page text says so (it can hold what a page hides).
- **N6. Colour profiles:** a PNG carries no colour profile; a picture stored with an RGB or grey ICC profile comes out as plain RGB or grey, so wide-gamut colours may look a little different.
- **N7. Limits:** the 2 GiB work budget (an ordinary 100 MB file of lossless scans needs about 313 MB, measured), the 1 GiB stop on what is given, and one sentence for every stop. Keep, raise or remove?
- **N8. No pictures:** no file, with a sentence, known only after the main button.
- **N9. Copying restrictions:** a file whose owner forbade copying content is read like any other, as the other tools ignore restrictions; the page asks visitors to copy only pictures they are allowed to.
- **N10. 16-bit pictures** come out as 16-bit PNGs, without loss.
- **N11. Requests:** the number of qpdf instances in a job depends on how many pictures the file has (one per 2,000); is the existing Privacy sentence on repeated program requests enough?
- **N12. Image masks and black-and-white scans** come out black on white, with no transparency.
- **N13. A JPG whose own frame does not match its PDF description** (crafted or broken files) is left out, as Compress PDF leaves it alone.

## Capabilities

### New Capabilities

- `extract-images`: what the tool at `/extract-images-from-pdf` does: choosing one PDF, which pictures are found and in what order, how each kind is written, what is left out and how that is said, duplicates, the result and its names, no pictures found, every state of "States every tool handles", the limits on hostile files, nothing uploaded, and the words on the page.

### Modified Capabilities

- `tool-page`: "Output names" gains outputs of two kinds: a tool whose outputs are pictures of either kind names each `.jpg` or `.png` by what it holds, alone or inside the zip, and the download carries that type.
- `tool-registry`: the "Convert from PDF" group's words name the pictures inside a PDF as well, and the tool sits after PDF to text.

## Impact

- **New code:** `src/engines/tools/extract-images.ts` (the engine: the walk, the plan, writing each picture); `src/engines/png.ts` (a PNG writer: signature, `IHDR`, `PLTE`, `IDAT`, `IEND`, CRC-32, nothing else); `src/widget/output-limits.ts` (`OutputTooLarge`, moved); `src/content/tools/extract-images-from-pdf.md`; `tests/unit/extract-images.test.ts`, `tests/unit/png.test.ts`; `tests/e2e/extract-images.spec.ts`; crafted pictures in `tests/fixtures/make.mjs` (a new fixture, `extract-kinds.pdf`).
- **Changed code:** the registry entry and the group's words, and the registry test; `src/widget/format.ts` (`pictureExtension`, the `'picture'` value), the worker's zip naming in `src/workers/worker-core.ts` and its message guard, and the page's single-output naming in `src/hooks/useToolRun.ts`; `src/engines/zlib.ts` (the streaming writer); `src/engines/tools/pdf-to-text.ts` and `src/widget/text-limits.ts` (the import of `OutputTooLarge` only); `check-worker.mjs` and `page-weight.mjs` for the new engine; the tool's own no-upload test, `uniform-requests.spec.ts`, `csp.spec.ts` and `performance.spec.ts`; `engine-loads-*` tests; the fixtures README; the Privacy draft (a short paragraph) and its guards in `tests/unit/privacy-page.test.ts`.
- **Other tools:** no change in behaviour. Every other tool's outputs, names, words and requests stay as they are, checked by their existing tests; `zlib-*.js` grows by the streaming writer, and every tool whose job already fetches it (Image to PDF, Sign PDF, both compress tools, Grayscale PDF, Repair PDF, WebP and TIFF to PDF, as the build shows) fetches the larger file (sizes before and after recorded in task 4.1 and named in the pull request).
- **Page budget:** no change before a pick beyond the island's props. **WebAssembly:** qpdf's, at the pick and in the job, as every qpdf tool.
- **Dependencies:** none added; no `LICENSES.md` line.
