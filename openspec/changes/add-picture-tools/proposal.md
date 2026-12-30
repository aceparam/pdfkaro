# Proposal

## Why

`SPEC.md` "Tool catalogue" lists Redact PDF (phase 2, "Protect"), Scan to PDF (phase 3, "Convert to PDF") and View PDF (phase 3, "Read and check"). None is built. The 22 Dec 2026 tests also showed that page previews and PDF to JPG and PNG fail in Safari versions older than 26.2, because PDF.js calls functions those browsers lack.

## What Changes

- **Older browsers:** PDF.js's missing built-in functions are added in the tool worker and at the top of PDF.js's own worker, only where the browser lacks them.
- **Redact PDF** (`/redact-pdf`): black boxes placed on pages. A page with a box becomes a picture with the box painted in; the rest of the file is written afresh, without what could repeat the hidden words.
- **Scan to PDF** (`/scan-to-pdf`): pictures from the phone's camera or files, one A4 page each, as taken or in black and white.
- **View PDF** (`/pdf-viewer`): pages shown on the page itself, with their words as text; no new file.

All three run in the browser and add no request beyond the site's own files and no dependency. All three are `held: true` (owner, 11 Dec 2026): the published build has no page, listing or link for them.

One change holds three tools and two small shared pieces, against "one tool per pull request", because they were asked for as one batch; each is its own commit.

### Scope

Out: finding words to redact by search; cropping, straightening or text recognition of scans; search, links, form filling, printing and continuous scrolling in the viewer.

## Impact

Specs: new `redact-pdf`, `scan-to-pdf`, `pdf-viewer`; `tool-engines` and `tool-page` gain requirements. Open decisions touched: none; no licence, hosting or address question is changed.
