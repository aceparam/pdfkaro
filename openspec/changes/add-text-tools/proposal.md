# Page info, comparing, Markdown and text to PDF

## Why

The owner asked for every remaining tool in the "Tool catalogue" of `SPEC.md` to be built. This change builds four of them, all of which run in the browser: PDF to Markdown, Text and Markdown to PDF, Page count and file info, and Compare two PDFs. They belong to later phases, so each is held back (`held: true`, owner, 11 Dec 2026) and shows in the full test build only.

## What Changes

- `/pdf-info`: one PDF in, its details listed on the page and as a text file. The first tool of "Read and check", so that group's hub page appears in the full test build.
- `/compare-pdf`: two PDFs in, the lines of text removed and added listed on the page and as a text file.
- `/pdf-to-markdown`: one PDF in, one `.md` file out, with headings by text size, paragraphs and lists.
- `/text-to-pdf` and `/markdown-to-pdf`, one tool with two pages: one text file in, an A4 or Letter PDF out, in the standard fonts.
- A result can show a report on the page, a tool can take at most a set number of files, and a reading can end with "holds characters this tool cannot write yet".
- PDF to text's reading steps move to a shared file. Its output does not change by a byte.

## Capabilities

### New Capabilities

- `pdf-info`, `compare-pdf`, `pdf-to-markdown`, `text-to-pdf`: the four tools.

### Modified Capabilities

- `tool-registry`: a group whose tools are all held has a hub page in the full test build alone.
- `tool-page`: a report as a result, a most number of files, text files, and files with nothing to draw.
- `privacy`: what these tools' pages hold and forget.

## Impact

- New: four engines, `page-text.ts`, `line-diff.ts`, `markdown.ts`, `report.ts`, `text-file.ts`, the `Report` component, five page texts, Privacy draft paragraphs shown only where these tools are.
- Every file is processed in the browser. No new dependency, request to another host or Content Security Policy change. The published build has no new page, link or sitemap entry.
