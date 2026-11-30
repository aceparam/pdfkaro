# Proposal

## Why

PDF to text is the next Phase 2 browser tool in catalogue order. "Organise pages" (Crop, Resize) and "Make smaller and fix" (Compress to a target size, Grayscale, Repair, Flatten) have their Phase 2 browser rows built; PDF/A is a Phase 3 server tool; under "Convert to PDF", WebP and TIFF to PDF is built and Word, Excel and PowerPoint to PDF are server tools waiting for the owner's host decision. So the next row is the first Phase 2 row of "Convert from PDF": PDF to text (`/pdf-to-text`, Browser, Phase 2; `SPEC.md` catalogue line 111). Visitors need the words of a PDF to paste into an email, a form or a document, or to read them on a phone without the layout.

## What Changes

- **One new tool, `pdf-to-text`, one page, `/pdf-to-text`,** "Convert PDF to text", in "Convert from PDF" after PDF to JPG and PDF to PNG. Title "Convert PDF to text in your browser - PDFkaro"; sentence "Copy the text of a PDF into a plain text file. Files stay on your device."; main button "Convert to text and download"; 250 to 500 words below the tool, marked as a draft.
- **Choosing a file:** one PDF, from the picker, a drop or paste, listed as one row (first-page thumbnail, name, pages, size), as PDF to JPG lists it. A protected file asks for its password through the shared password field; a damaged one shows the damaged notice with the link to Repair PDF.
- **The job:** PDF.js, in the tool worker, reads the text of every page in order, through the document `src/engines/thumbnail.ts` already opens, with the same safe options and the owner's fixed helper data (11 Nov 2026). The engine joins what PDF.js reads into lines:
  - the order is the order the file stores its text, with PDF.js's own line ends; columns and tables come out in that order, never rearranged;
  - a line written mostly right to left (Arabic, Hebrew) is put back in reading order by the position of its pieces, and Arabic letters stored as presentation forms are turned back into plain letters;
  - a letter PDF.js cannot name (it gives U+0000) becomes U+FFFD, so a missing letter shows instead of vanishing; other control characters do too;
  - spaces at line ends are dropped, and empty lines are kept to one in a row.
- **The result:** one plain text file named after the PDF, `report.txt`, UTF-8 without a byte order mark, lines ending in LF. Each page starts with a line `--- Page 3 ---` (owner question 1). The result shows the name, the size, Download and "Start again", with fixed notes. The PDF itself is not changed.
- **No text at all** (a scan, a photo of pages, or text this tool cannot read) gives no file: "No text was found in this file." with advice naming scans and the Chinese, Japanese and Korean case, through the shared `noSmaller` words. A file with text on some pages only gives the text it has; empty pages keep their page line.
- **What is included:** all the text PDF.js reads in a page's drawing, whatever its colour, whether drawn invisibly (as in a scan made searchable), covered by a box, or outside the shown part of the page. Text in form fields and comments is not included (owner question 7). The page text says both, in plain words, including that text under a black box is copied out.
- **Limits on hostile files:** text is read page by page as PDF.js streams it, and every piece counts against one budget as it arrives (its characters plus a fixed cost for each piece), so a file cannot grow the job's memory without bound; past 256 MiB of text the job stops with its own sentence, naming the limit, and one thing to try. The PDF.js-stopped guard, the shared memory failure and Cancel cover the rest, as for PDF to JPG.
- **Shared pieces riding along,** small and named in the pull request under the open owner question on shared pieces:
  - `txt` joins the closed list of output extensions (`src/widget/format.ts`), typed `text/plain;charset=utf-8`;
  - `thumbnail.ts`'s open document gains `text(page, take)`, which streams a page's text pieces to the engine, raced by the guard, with the page let go after;
  - a new failure kind, `too-much-text`, with its sentence in `src/widget/failures.ts`.
- **The "Convert from PDF" hub words** now name text as well as pictures (drafts for the owner).
- **Page text, tests and screenshots,** as for the earlier tools.

### Scope

- One tool. It reuses `ToolShell`, `FilePicker`, `PageGrid` (one row), `Result` and the widget; no new shared component.
- **Out of scope:**
  - choosing pages (Extract pages first; the page text says so) and any other option;
  - reading `/ActualText` spans, which would mend Hindi, Telugu and Arabic shaped by some programs (owner question 4);
  - shipping character maps (owner question 3);
  - text recognition of scans (OCR is its own Phase 2 tool);
  - Word, Markdown or HTML output (PDF to Word is a server tool; PDF to Markdown is Phase 3);
  - form field values and comments (owner question 7);
  - next steps after the result, a known gap across the site.

### `SPEC.md` sections

- "Tool catalogue": PDF to text, `/pdf-to-text`, Convert from PDF, Browser, Phase 2.
- "What we are building", rule 4, "Honest about limits": a scan gives no file with a sentence, and the page says which text may come out wrong.
- "Architecture and tech stack": PDF.js for "text extraction"; "Rules for the code" 1 to 4.
- "Tool page anatomy" parts 1 to 7, and "States every tool handles".
- "Details that apply everywhere": output names; nothing downloads on its own; sizes in plain units.
- "SEO": "Every tool page" and "Site-wide" (the group's hub words).
- "Privacy, limits and security", "Browser tools".
- "Definition of done", "Each tool": "qpdf --check" and the four PDF readers do not apply to a text file; in their place the file is checked as UTF-8 and opened in a plain text editor on each system (design decision 10).

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker and PDF.js's own worker. No request carries file contents, a file name or a password. After a pick the page fetches only the site's own files, the same for every file on this page, a damaged, protected or wrong-kind file included: the worker and the workspace chunk; qpdf, its WebAssembly and `inspect`, to read the file and ask for a password; this tool's engine; and PDF.js, its worker, its fixed helper data and the thumbnail step. At the main button a fresh worker loads the job set: PDF.js and the thumbnail step again, and the engine. No `fflate` (one output, never a zip), no pdf-lib and no qpdf in the job. The exact list is taken from the build and written into the no-upload and uniform-requests tests.

## Open decisions and owner questions

**Owner decisions followed:** 11 Nov 2026 (PDF.js's helper data is one fixed set with no character maps); 13 Nov 2026 (the agent merges once CI and the panel pass); 22 Nov 2026 (requests do not depend on the file); 23 Nov 2026 (Phase 2 before the Phase 1 gate; catalogue order, browser tools first); 28 Nov 2026 (the damaged notice links to Repair PDF); 30 Nov 2026 (the 100 ms rule judged on our own code).

**Open decisions in `SPEC.md` touched:** none. No library is added, so "Licence" is not touched. The "AI tools" decision (leave out) is respected: no text leaves the device.

**Existing open owner questions this tool meets:**

- **Character maps** (the question raised for PDF to JPG and PNG). The default, the fixed set, is used. For this tool it matters more: Chinese, Japanese or Korean text in a font with a named character map is not read at all, so such a file gives no text. Measured on `chinese-unembedded.pdf`: nothing with the fixed set; the right sentence with PDF.js's character maps. See question 3.
- **Shared pieces in tool pull requests:** the three small pieces above ride along and are named.
- **Next steps after the result:** not built, as for every tool.

**Questions for the owner, each with a recommended default (plainer option first).** Questions 3 and 4 change what gets built if the owner chooses the other way, so they should be put to the owner at stage 1, before building; the rest can wait for the pull request.

1. **How pages are marked in the text file.** (a) A line `--- Page 3 ---` before each page's text, with an empty line before it (recommended: a visitor can find a page, and a phone shows it plainly); (b) a form feed only, as `pdftotext` writes (invisible in most editors, a box in some); (c) nothing between pages. The page word is English in every file.
2. **Line ends and byte order mark.** LF and no byte order mark (recommended: every current system opens it as UTF-8, Windows Notepad since 2019), or CRLF, or a byte order mark for older Windows programs.
3. **Character maps for this page. Decided by the owner on 30 Nov 2026: (a) "Keep fixed set, say so".** (a) Keep the fixed set: such Chinese, Japanese or Korean files give no text, the no-text advice and the page text say so (recommended as the plainer default, and what the 11 Nov decision covers); (b) ship PDF.js's 168 character maps (BSD-style licence from Adobe, already inside `pdfjs-dist`; about 0.86 MB by gzip) in a file of their own that only this tool's job fetches, on every job whatever the file, so the 22 Nov rule holds. (b) would read `chinese-unembedded.pdf` correctly, and is a new built file and a `LICENSES.md` line, not a new dependency.
4. **Hindi, Telugu, Arabic and other scripts with joined letters. Decided by the owner on 30 Nov 2026: (a) "Mark missing, say so", which counts as the clear message for the multilingual test file.** Some programs (Chromium, which made the test file, and others) store such letters as shapes and give the real letters only in `/ActualText` spans, which PDF.js does not read. Measured on `multilingual.pdf`: Chinese and English come back exactly; Hindi, Telugu and Arabic come back with letters missing (shown as U+FFFD) or out of place. (a) Use PDF.js as it is, mark missing letters, and say in a fixed result note and the page text that such text may come out with letters missing or out of order, to check it before use (recommended for this change: the plainer option); (b) a later change reads `/ActualText` with our content reader and pairs the spans with PDF.js's pieces (larger, its own design and review). Does (a) meet "a clear message saying why it cannot" in "Definition of done" for the multilingual file?
5. **Right-to-left lines and Arabic letters** (the agent's choice): a line written mostly right to left is ordered by the position of its pieces, and Arabic presentation forms become plain letters. Keep (recommended), or give PDF.js's order as it is?
6. **Hidden text.** All the text in the drawing is included: invisible text (needed for scans made searchable), white text, text under a black box, and text outside the shown part of the page (as an earlier crop leaves it). The page says so. Keep (recommended)?
7. **Form fields and comments.** Not included (recommended, the plainer option: page drawing only); or add each page's field values and comment text after its page's text.
8. **Copying restrictions.** A file whose owner forbade copying text is read like any other, as the other tools ignore restrictions; the page asks visitors to copy text only from files they are allowed to. Keep (recommended), or refuse such files?
9. **No text found.** No file, with a sentence, known only after the main button, as for the other "no new file" tools. Keep (recommended)?
10. **The 256 MiB stop** (the agent's choice): a job stops once its text passes 256 MiB, with its own sentence. Keep, raise or remove?
11. **Names and words:** "PDF to text", "Convert PDF to text", "Convert to text and download", `report.txt`, the hub's new words, and the result notes, for the page-text review in issue #7.

## Capabilities

### New Capabilities

- `pdf-to-text`: what the tool at `/pdf-to-text` does: choosing one PDF, reading the text of every page in order, the text file and how it is laid out, which text is included, what happens to text the tool cannot read, no text found, every state of "States every tool handles", the limit on hostile files, nothing uploaded, and the words on the page.

### Modified Capabilities

- `tool-page`: "Output names" gains a text output (`report.txt`, downloaded as UTF-8 text, never a PDF).
- `tool-registry`: the "Convert from PDF" group's words name text as well as pictures, and the tool sits after PDF to JPG and PDF to PNG.

## Impact

- **New code:** `src/engines/tools/pdf-to-text.ts` (the engine and its pure joining steps); `src/content/tools/pdf-to-text.md`; `tests/unit/pdf-to-text.test.ts`; `tests/e2e/pdf-to-text.spec.ts`.
- **Changed code:** the registry entry and the group's words, and the registry test; `src/widget/format.ts` (`txt`, its type); `src/engines/thumbnail.ts` (`text`, and `streamTextContent` in its `PdfjsModule` type); `src/widget/state.ts`, `failures.ts` and `messages.ts` (`too-much-text`); `check-worker.mjs` and `page-weight.mjs` for the new engine; the no-upload and uniform-requests lists (`tool-files.ts`, `no-upload.spec.ts`, `uniform-requests.spec.ts`); `engine-loads-*` tests; the fixtures README; the Privacy draft (one sentence: the text file is made in the browser; text under a black box is copied out).
- **Other tools:** no change in behaviour. Every other tool's outputs, words and requests stay as they are; the thumbnail drawing is unchanged.
- **Page budget:** no change before a pick beyond the island's props. **WebAssembly:** qpdf's, at the pick, for reading the file, as every PDF tool; none in the job.
- **Dependencies:** none added; no `LICENSES.md` line unless the owner chooses character maps (question 3).
