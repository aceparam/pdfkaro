# Word, Excel, PowerPoint and web page to PDF, in the browser

## Why

The owner asked on 2 Jan 2027 (by voice, passed on word for word): "Please implement PDF to Word, Word to PDF, PPT to PDF, and vice versa. Excel to PDF, PDF to Excel. uh, HTML and web page to PDF, and let me know once you have implemented." This change builds the four that make a PDF; `add-pdf-to-office` builds the other three.

`SPEC.md` marks these tools "Server" (Gotenberg). There is no server: its host and budget are the owner's, and the owner's own words on the site since 31 Dec 2026 are "Your files are not uploaded" and "every tool works in your browser". A server tool would make both lines false. So these tools run in the browser, with our own readers, and each page says plainly what it does not keep.

## What Changes

- `/word-to-pdf`: one `.docx` in, one PDF out, on the document's own paper.
- `/excel-to-pdf`: one `.xlsx` in, one PDF out, each sheet shown in the program starting a new page.
- `/powerpoint-to-pdf`: one `.pptx` in, one PDF out, one page a slide.
- `/html-to-pdf` ("Web page to PDF"): one saved web page in (`.html`, or the one-file `.mhtml` Chrome and Edge save), one A4 or Letter PDF out.
- Letters outside the standard fonts are drawn by the browser with the device's own fonts and put in as pictures, with the words kept for search and copying, so Hindi and other scripts are not turned away.
- Shared pieces: a bounded reader of zipped Office files and their XML, a page layout step and a PDF writer.

## Capabilities

### New Capabilities

- `office-to-pdf`: the four tools and what they share.

### Modified Capabilities

- `tool-scope`: "Browser first" says these tools run in the browser; the "PDF to Office" requirement names our own conversion.
- `conversion-server`: the seven converters never use it.
- `tool-registry`: phase 3 tools built early at the owner's request, and the words for an Office file turned away.
- `tool-page`: an Office file turned away with its reason.

Both changes' site-wide deltas are written here, and the two are built, reviewed and archived together, after `release-tools`, whose "Tools ship in phase and catalogue order" this one relies on.

## Impact

- New engines and shared files under `src/engines/`; four registry entries in "Convert to PDF"; four page texts; Privacy draft paragraphs; tests and fixtures.
- Every tool is held (`held: true`): built, tested and on the preview under `/pdfkaro/all/`, and absent from the published build until the owner releases it.
- No new dependency (`fflate` and `@cantoo/pdf-lib` are shipped already), no request to another host, no Content Security Policy change.
- Taking a page by its address is not built: a browser may not read another site's page, and our policy forbids it. It needs a server.
