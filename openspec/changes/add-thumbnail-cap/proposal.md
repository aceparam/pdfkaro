# Proposal

## Why

This is a shared fix, not a tool, and takes no catalogue position. It is the second of the owner's "Two fixes before the box drawing (2 Dec 2026)" (`CLAUDE.md`): "after Fill a form, Flatten PDF's full-name limit, then a shared cap on what a thumbnail may unpack, then the drawing of several-line, comb, centred and right-aligned boxes". It is item 2 of `add-fill-pdf-form` design "Left for later", and it takes over the PDF.js name work that `fix-flatten-full-names` handed on (its proposal "Out of scope" and design "As built" 6). It is built and merged after `fix-flatten-full-names` (PR #56); task 0.1 rebases on that `main`.

Every PDF tool page draws thumbnails with PDF.js in its own worker, and Crop PDF, PDF to JPG and PNG and PDF to text use the same PDF.js worker for their jobs. PDF.js puts no bound on what it unpacks or builds while reading and drawing a page, so a small crafted file costs the visitor's browser gigabytes, already on `main`. Measured (one page drawn at thumbnail size, `pdfjs-dist` 6.5.438; Node is the process's peak RSS, Chromium the whole browser's peak over its baseline; rows marked † were measured by the stage 1 security review with its own generators, `scratchpad/sec/gen2.mjs`; rows marked ‡ are the shapes of its round 2 review, `scratchpad/sec2gen/`, measured again here; rows marked § are the shapes of its round 3 review, `scratchpad/sec3r/`, measured again here):

| Crafted file (size) | Node today | Chromium today |
| --- | --- | --- |
| Page drawing that unpacks to 1 GiB (1.0 MB) | 13.4 s, 2.31 GB | 7.1 s, +2,203 MB |
| A form field's drawing that unpacks to 1 GiB (1.0 MB) | 15.8 s, 2.30 GB | 8.5 s, +2,202 MB |
| A 1,000 × 1,000 picture whose data unpacks to 1 GiB (1.0 MB) | 8.9 s, 2.31 GB | 2.1 s, +2,213 MB |
| 200 widgets under one parent with a 1 MiB `/T` (1.1 MB) | 23.0 s, 2.13 GB | 8.6 s, +915 MB |
| 800 widgets, the same (1.1 MB; the shape stage 1 security of `fix-flatten-full-names` found) | 224 s, 2.77 GB | 135 s, +3,532 MB |
| A sampled function declaring 12,000 × 12,000 samples (1 KB) | 5.7 s, 1.63 GB | 5.6 s, +788 MB |
| One small form drawn 1,000,000 times (10 KB) | 91 s, 5.81 GB | 38 s, +5,643 MB |
| 64 MiB of `0 0 m` (0.1 MB) | 3.4 s, 0.59 GB | 2.7 s, +477 MB |
| 30 different 1-bit 4000 × 4000 grey pictures (66 KB) † | | +2,364 MB |
| 100 of them (220 KB) † | | +4,314 MB |
| 100 different 4000 × 4000 picture masks (220 KB) † | | +4,488 MB |
| A patch mesh of 16,000 patches at 1 bit a coordinate (1 KB) † | 3.3 GB | |
| A patch mesh whose data ends inside a patch (748 B) † | over 6 GB | still running at 60 s |
| An operand of nested arrays holding 12 million empty dictionaries (49 KB) † | 3.8 GB | +1,954 MB |
| A 100 MiB string shown with `Tj` (103 KB) † | 4.8 GB | +3,275 MB |
| A page dictionary in a packed object stream holding 12 million empty dictionaries (49 KB) | 9.6 s, 3.77 GB | 4.5 s, +1,970 MB |
| The same behind 100 MB of padding (105 MB) | 7.7 s, 3.88 GB | 5.6 s, +2,079 MB |
| A picture `/Width` of −10⁹ (or −10⁴⁰⁰, or a soft mask 0 × 10⁴⁰⁰, or a sampled function `/Size` of `1.` and 400 zeros) followed by a form that unpacks to 1 GiB (1 MB) ‡ | 12 s, 2.31 GB | 5.4 s, +2,203 MB |
| Eight fonts, each with a 16.7-million-entry character map (7 KB) ‡ | over 6 GB at 53 s | 43 s, +3,077 MB |
| A Type 4 function program of 16 MiB (25 KB) ‡ | over 60 s | 57 s, +496 MB |
| 400,000 small annotations in one object stream (9.7 MB) ‡ | 42 s, 5.65 GB | 16 s, +3,071 MB |
| Ten pages whose dictionaries hold 2 million empty dictionaries each, drawn as thumbnails (69 KB) ‡ | 11 s, 5.03 GB | 7.2 s, +2,635 MB |
| Text read through a small form drawn 4 million times (36 KB) ‡ | over 90 s | over 90 s |
| A form filtered with `/DCTDecode` whose frame is 32,000 × 32,000 (4 MB) § | 4.0 s, 2.18 GB | 3.7 s, +2,094 MB |
| 5,000 font dictionaries sharing one raw TrueType file on one page (1 MB) § | 8.2 s, 1.96 GB | 7.6 s, +1,766 MB |
| 1,500 such font dictionaries on each of ten pages, drawn as thumbnails (2.8 MB) § | 5.5 GB | 24.7 s, +4,999 MB |
| Ten pages each with its own Type 3 font whose glyph holds 4 million operators, drawn as thumbnails (162 KB) § | over 6 GB | still running at 120 s |
| Ten pages each with its own 28-million-sample function, drawn as thumbnails (40 KB) § | 1.25 GB | 4.0 s, +1,393 MB |

`SPEC.md` "Privacy, limits and security" and "Definition of done" ("Never blocks the page…", "a clear message saying why it cannot") ask that a hostile file is handled without taking the tab down. A thumbnail is drawn on every pick, before any tool's own checks can turn a file away.

## What Changes

- **PDF.js's worker is shipped with PDFkaro's guards added at build time.** One pure function, `guardPdfjsWorker(source, bounds)` in `scripts/pdfjs-guard.mjs`, makes small, anchored insertions at 50 places (51 matches) in `pdfjs-dist/build/pdf.worker.mjs`, each found exactly the expected number of times, in a fixed order, or the build fails naming it. A Vite plugin loads PDF.js's worker source, guards it, minifies it with Vite's own minifier, puts PDF.js's licence notice, its version lines and a changed-file notice back at the top, and emits it as one file; the tool worker imports the plugin's address instead of `pdf.worker.min.mjs?url`. The same function guards the legacy worker the unit tests use. No new dependency; `LICENSES.md` says the shipped file is changed (Apache-2.0 §4(b)).
- **PDF.js's work is bounded for each drawing** (one thumbnail, one page drawn or measured, or one page's text), and for opening a file and finding a page with the same bounds (the round 1 allowance of one unit a file byte is dropped). The counts are kept where the work is made, so every object and every picture counts, at any depth, wherever PDF.js reads it, and every structure whose size the file states is charged from that statement before PDF.js makes room for it (design decision 5's inventory):
  - **Unpacked bytes, 256 MiB:** every decoder's buffer growth; twice what the browser's own inflater gives; what PDF.js's own JPEG decoder makes for a JPEG-filtered stream that is not a picture, from the frame's header, since that decoder bypasses the buffer growth; 4 bytes a byte of every embedded font translated; 16 bytes a sample of a sampled function; 256 bytes a mesh point read or split; 64 bytes a character-map entry; and what JPEG 2000 (`SIZ`), JBIG2 (page, region, symbol and instance counts) and fax (`/Columns`, `/Rows`) headers declare, before their WebAssembly decoders run.
  - **Pictures, 512 MiB (the owner's answer to question 4, 2 Dec 2026):** 4 bytes a pixel for every picture, soft mask and mask drawn, before decoding, after PDF.js's own 16-megapixel limit, so a picture PDF.js removes is never charged; and, for a JPEG picture PDF.js decodes itself, what its frame asks past 12 bytes a drawn pixel. A page of ten 12-megapixel phone photos draws as today, in every browser.
  - **Reading units, 20,000,000:** every object the PDF parser makes (16 for a dictionary, 2 for an array, 1 for anything else and for each dictionary key), every character of every string, hex string and name, and 500 for each form drawn or read for text, 500 for each annotation, 32 for each object an object stream declares, 8 for each cross-reference entry and 256 for each PostScript token. One string holds at most 4 Mi characters, one name 4,096, one PostScript program 64 KiB.
  - **Field-name units, 8 MiB:** the parts of every field name PDF.js builds, counted before it builds it.
  - **Every charge must be finite and not negative**, or the drawing is refused, so no crafted size can cancel a count.
  - Once a bound is passed, every later count in that drawing refuses at once, whatever the bound.
- **What PDF.js keeps for a document is bounded too.** A document count, never reset by drawings, of 32,000,000 units charges the objects PDF.js keeps in its cross-reference cache, cross-reference entries, annotations, character-map entries, translated embedded fonts (8 bytes a unit), Type 3 glyph drawings (8 for each reading unit a glyph used) and cached functions (8 bytes a unit); past it, pages needing new kept objects, fonts or functions are refused. The 120,000-page file uses about 48% over a thumbnail session of every page. The drawing step opens one document at a time in PDF.js's worker, so one document's count is never reset by another.
- **Pictures unpack only what they show.** A picture whose size is known stops unpacking once it has its bytes (`compress-flate-bomb.pdf`: 100 MB unpacked today, under 1 MiB after). The browser's inflater is given the packed data 16 KiB at a time, waiting for room, because Chromium otherwise unpacks a whole stream at once whatever is read (measured: +1,113 MB with the counts but without this). A mesh shading stops at the end of its data instead of reading past it.
- **Past a bound, PDF.js stops that drawing's work and says so once** to the drawing step through its existing helper-data messages; the drawing step then treats the drawing as too large:
  - a thumbnail gives no picture (the existing state), on every PDF tool page;
  - Crop PDF leaves that page as it is, as for a page it cannot measure; when opening a run's copy of the file passes a bound, every page of that run is left;
  - PDF to JPG and PNG and PDF to text stop with the existing `page-too-large` failure naming the page ("Page 3 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest."), or "A page …" when opening the file passed a bound; both tools gain `pageTooLargeAction: 'convert'`, and Crop PDF gains `'crop'` as a backstop it is not expected to show.
- **Ordinary files stay inside the bounds:** measured on every page of every fixture, the five real government forms of Fill a form's survey and the first 60 pages of the generated large files, the largest counts per drawing are 120 MiB unpacked (the dense vector file), 33.2 MiB of pictures (`compress-scans.pdf`), 333,916 reading units among fixtures and real forms (IRS 1040), 13,737,093 on Grayscale PDF's generated 124 MB dense vector stress file (69%), and 49,645 name units (IRS 1040). Opening the 120,000-page test file takes 12,360,203 units (62%); its document count is 12,000,118 once opened and about 15.4 million (48%) after every page is drawn. Thumbnails and text of every page of every fixture and real form are the same with the guard; tasks 3.4 and 6.1 check that every fixture draws, converts, crops and reads as before.
- **After:** every crafted file above ends in 3.5 s or less at +29 to +487 MB in Chromium, the worst being 400,000 annotations in one object stream; round 3's shapes end at +32 to +403 MB (the JPEG form +44 MB, 1,500 fonts on ten pages +369 MB, Type 3 glyphs on ten pages +403 MB, sampled functions on ten pages +32 MB); the picture-only shapes reach +638 to +798 MB at the proposed 512 MiB of pictures, what an ordinary page of ten phone photos costs (+761 MB today), or stay under +432 MB at 256 MiB (owner question 4; design "Measurements"). One shape found while closing round 3, 10 million `0 g` (+744 MB today, +766 to +792 MB after), is left as it is today and named in design "Known limits" for a follow-up change, as the owner asked on 4 Dec 2026. Ordinary drawing time is unchanged within measuring noise.

Out of scope:

- **Unpacking Fill a form's and Flatten PDF's field drawings ourselves** (`add-fill-pdf-form` proposal O1d, "Beside it" in its "Left for later" 2). This change removes the thumbnail's 2.08 GB on those pages; the roughly 1 GB qpdf adds when it decodes a field drawing in Fill a form's reading or Flatten PDF's measuring call stays. It is its own change, `fix-field-drawing-reads`, after the box drawing (owner, 2 Dec 2026).
- Memory inside PDF.js's WebAssembly picture decoders (JPEG 2000, JBIG2, fax) beyond what their headers declare, which is charged before them; measured in task 3.6. JBIG2 and fax headers are refused before their decoders run; a JPEG 2000 picture whose header asks for a huge size still costs about +1.1 GB in Chromium, as before the cap, a named known limit by the owner's answer of 4 Dec 2026 (design "Known limits"), for a follow-up change that charges the header's size before decoding.
- Memory on the page's side for a very dense ordinary page: `vector.pdf`'s first page costs +2.5 GB in Chromium with or without the guard, drawing 13.7 million operations on the canvas; the 10-second thumbnail limit ends it.
- Work on the page's own canvas (transparency groups and soft masks are drawn by the page's PDF.js display code, not the worker): measured for 2,000 nested groups (+52 MB) and not bounded here.
- Drawing time that none of the counts follows (a few costly operations); the existing 10-second thumbnail limit still ends the worker.
- The box drawing, `fix-flatten-font-lookup`, and any change to the page text below the tools.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: PDF.js's work is bounded per drawing; pictures unpack only what they show; what the drawing step does past a bound; the guarded worker.
- `pdf-to-images`: a page past the bounds stops the job with the page-too-large sentence.
- `pdf-to-text`: the same.
- `crop-pdf`: a page past the bounds is left as it is.

## Impact

- Code: new `scripts/pdfjs-guard.mjs` (the guard function, its places and bounds, and the upgrade procedure) and `scripts/pdfjs-guard-plugin.mjs` (the Vite plugin that guards, minifies and emits PDF.js's worker, and serves it in dev); `astro.config.mjs` (the plugin registered in `vite.worker.plugins` for the build and `vite.plugins` for dev); `src/env.d.ts` (the `*?pdfkaro-guarded` module type); `src/workers/tool.worker.ts` (imports the guarded worker's address); `src/engines/thumbnail.ts` (counts PDF.js's signal apart from refused helper data; `render`, `draw`, `measure`, `text`, opening; its own `PageTooLarge`; one document open at a time); `src/engines/tools/crop-pdf.ts` (an opening past a bound leaves that run's pages); `src/tools/registry.ts` (`pageTooLargeAction` for PDF to JPG and PNG, PDF to text and Crop PDF); `scripts/check-worker.mjs` and `scripts/page-weight.mjs`; `LICENSES.md`.
- Tests: `tests/unit/pdfjs-guard.test.ts`, a Vitest `globalSetup` that writes the guarded legacy worker once per run and a setup file that loads it, crafted files built in the tests (never committed), fixture comparisons, `tests/e2e/thumbnail-cap.spec.ts`, and crafted inputs added to `uniform-requests.spec.ts`.
- Where files are processed: in the browser, in the tool worker and PDF.js's worker, as now. No request is added; no request carries file contents, names or passwords; the set of files fetched after a pick is the same, with PDF.js's worker under a new hashed name. The signal is a message between the two workers; the inserted code makes no request and holds no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `import(`, `importScripts` in any form, `new URL`, `console` or `postMessage`.
- Page budget: no change before a pick. After a pick, PDF.js's worker is 371,879 B by gzip -9 with its notices (prototype) against 379,243 B for `pdf.worker.min.mjs` today.
- WebAssembly: fetched when a file is picked, as now.
- Content Security Policy: unchanged; the guarded worker starts through `workerFromBlob` as now.
- Dependencies: none added or changed. The plugin uses `minify` from `vite`, which Astro brings (not in `package.json`); an Astro upgrade that drops it fails the build loudly rather than shipping an unguarded worker.

## Open decisions and owner questions touched

- **"There is no fixed size limit"** (`SPEC.md` "Privacy, limits and security"): these are limits on PDF.js's work per page and per document against hostile files, not on file size, like the decoding limits of 30 Nov and 1 Dec 2026. No count follows the file's bytes, so no file is refused for its size alone; a file whose structure needs more than the bounds (about 195,000 pages of the 120,000-page file's kind, or more than about eleven phone photos on one page at 512 MiB) gets no thumbnail and stops PDF to JPG and PNG and PDF to text.
- **"Character maps for PDF to JPG and PNG"** and **"PDF.js's helper data is one fixed set"**: unchanged; the guard's signal uses the helper-data messages but asks for no data and is not counted as a refusal.
- **"Shared pieces in tool pull requests"**: the three `pageTooLargeAction` words ride along with the shared fix that needs them.

Questions for the owner, for the pull request:

1. **A changed PDF.js (answered):** the site ships PDF.js's worker with these guards added (allowed by its Apache-2.0 licence, with a notice in the file and in `LICENSES.md`), rather than waiting for PDF.js to add limits. The owner answered "Yes, modify it" on 2 Dec 2026 ("Decided by the owner" below); it no longer blocks the build. The pull request restates it with the final list of places.
2. **The revised bounds (does not block):** the owner chose "Thumbnails and jobs" on bounds quoted as 256 MiB unpacked, 16,000,000 drawing units and 8 MiB of names. Two stage 1 reviews showed what counting only operators missed, so the counts now sit in PDF.js's parser, picture, mesh, character-map, function, annotation and cross-reference code, opening uses the drawing's bounds with no allowance for file size, and a document count of 32,000,000 bounds what PDF.js keeps across drawings. The reading bound is 20,000,000 (the dense vector test file reaches 69%, opening the 120,000-page file 62%) and the name bound 8 MiB (IRS 1040 reaches 0.6%). Round 3 added charges for JPEG frames PDF.js decodes itself, for translated embedded fonts (so a document holding more than about 64 MB of different translated fonts, far past any file measured, passes the document count; SF 2809, the largest real form, holds about 3.5 MB with the standard fonts and uses 7%), for Type 3 glyphs and for cached functions. A page past them still gets no thumbnail, is left by Crop PDF and stops PDF to JPG and PNG and PDF to text. Default: keep 20,000,000 reading units, 8 MiB of names and the rest of design decision 5.
3. **Crop PDF when opening passes a bound (does not block):** opening the copy of the file for a run passes a bound only for a crafted file or one past the bounds of question 2. Crop PDF then leaves every page of that run (up to 2,000 pages) uncut and goes on with the next run, giving "No pages were cropped." when no page is cut, rather than failing the job; in the same case PDF to JPG and PNG and PDF to text fail the job with "A page has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest." Default: keep.
4. **Pictures on one page (answered "512 MiB" by the owner on 2 Dec 2026; no longer blocks the build):** PDF.js decodes every picture of a page at full size, whatever the thumbnail's size, and holds them all until the page is drawn: about 6.3 bytes a pixel in Chromium, so a page of six 12-megapixel phone photos costs +545 MB and ten +761 MB today. A count of 4 bytes a pixel per page cannot bound memory below what such pages already cost; it only sets where the line falls. 512 MiB (proposed): ten phone photos on one page draw as today; a crafted page of pictures can cost the same, measured up to +780 MB (twelve 16-megapixel pictures, 16 MB), +638 to +648 MB for 60 or 100 picture masks. 256 MiB: every crafted picture page stays under +432 MB, but a page holding more than about five phone photos (67 million pixels) gets no thumbnail, stops PDF to JPG and PNG and PDF to text naming the page, and is left by Crop PDF. Pictures over 16 megapixels are removed by PDF.js today and are not charged either way. Default: 512 MiB. Re-measured during the round 3 revision: twelve 16-megapixel pictures at +781 to +798 MB over four runs (run-to-run spread about ±20 MB; round 3's guard gave +788 MB the same day); the ordinary ten-photo page +761 MB unguarded, +758 MB guarded.

## Decided by the owner (2 and 4 Dec 2026, stage 1 and the build)

- **What the cap reaches: "Thumbnails and jobs".** The bounds (asked as 256 MiB unpacked, 16,000,000 drawing units with 500 per form drawn, 8 MiB of field-name units, per page drawn; revised after stage 1, question 2) apply to thumbnails, PDF to JPG and PNG, PDF to text and Crop PDF: thumbnails show no picture, the two conversions stop with `page-too-large` naming the page, Crop PDF leaves that page uncut.
- **Order: "Box drawing next".** After this change comes the drawing of several-line, comb, centred and right-aligned boxes; `fix-field-drawing-reads` waits until after it.
- **A modified PDF.js worker: "Yes, modify it"** (asked again on 2 Dec 2026). The site may ship PDF.js's worker with our limits added at build time, with notices in the file and `LICENSES.md`, accepting that each PDF.js upgrade needs the insertions re-checked. This no longer blocks the build.
- **Order: "Yes, build it now"** (2 Dec 2026): the box drawing may be built and merged before this change if this change is still waiting.
- **Pictures per page drawn: "512 MiB"** (2 Dec 2026, asked with the measured figures): a page of up to about ten full-size phone photos draws as today; a crafted picture page can reach +638 to +780 MB in Chromium before it stops.
- **After round 3: "Fix these 3, then build"** (4 Dec 2026): this revision closes round 3's three shapes (JPEG data in a non-picture stream, many font entries sharing one font file, large Type 3 glyphs kept across pages), round 4 checks only that they are closed, and anything new found after that is recorded as a known limit for a follow-up change (design "Known limits") rather than another round before the build.
- **Ceilings judged on PDF.js alone: "PDF.js alone"** (4 Dec 2026, asked at the build's stop in tasks 3.6 and 5.2). The memory ceilings (+500 MB for shapes that are not pictures, +800 MB median of four runs for picture shapes) are judged on PDF.js's own memory, measured with the design's PDF.js-only script and the shipped guarded worker: twelve 16-megapixel JPGs +775 / +795 MB, ten photos +749 / +763 MB, the 120 MiB Type 4 program +470 MB, 400,000 annotations +464 / +490 MB, 10 million `0 g` +778 / +792 MB. The site's own extra 40 to 100 MB on `/merge-pdf` (+835.5 MB median, +513, +557 and +891 MB for the same shapes) is recorded as a known figure, not a stop.
- **JPEG 2000 headers: "Known limit, fix later"** (4 Dec 2026, same stop). A JPEG 2000 picture whose header asks for a huge size reaches +1,058 / +1,125 MB in Chromium after the cap, the same as before it (+1,016 / +1,015 MB): a named known limit, for a follow-up change that charges the header's size before decoding.
