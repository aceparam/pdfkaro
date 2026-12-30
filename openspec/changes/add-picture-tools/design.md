# Design

## Context

Browser tools on the existing worker, qpdf, PDF.js, fflate and pdf-lib. No new dependency.

## Decisions

### 1. Older browsers

`src/workers/older-browsers.ts` adds the built-in functions PDF.js 6.5.438 calls (from Safari 17 to 26.2), each only where missing. The build puts the same function's text at the top of PDF.js's own worker. A unit test reads PDF.js's files for newer names, so an upgrade that needs another one fails. Its limit: a browser without WebAssembly or workers of this kind still cannot use the tools, and old Safari itself is checked by hand only.

### 2. Redact: the new file is planned from nothing

A replaced page's words can remain in shared resources, field values, comments, bookmarks, tags, names, thumbnails and earlier saved versions. So `src/engines/kept-pages.ts` takes nothing away from the old file: it lists what may stay, page by page, and only that is written. Removed: bookmarks, attachments, scripts, form, comments, tags, layer names, details. On pages without a box, fields and comments are drawn in, and only web links stay links.

### 3. Redact: pictures with the box in them

Each page with a box is drawn at 200 pixels to the inch, the boxes painted black and the pixels read back; a pixel that is not black ends the job. A page that cannot be read with certainty becomes a picture too. Failing towards a picture was chosen over keeping doubtful content.

### 4. Scan to PDF

`FilePicker` gains `camera`: a second picker with `capture="environment"`, shown only where the screen takes touch, so the phone's own camera is used and the page never asks for the live camera. "As taken" is Image to PDF's output byte for byte. "Black and white" is an adaptive threshold in our own code, at most 300 pixels to the inch, stored as one bit a pixel. Pictures over 100 million pixels are refused when read. With several files, options no longer take focus after a pick.

### 5. View PDF

- `viewer: true` in the tool's words puts a page viewer in place of options and main button. It is its own file (`PageViewer`), fetched at the pick on that tool only, whatever the file holds.
- The picture comes from the shared page preview (at most 2,048 pixels a side, 4 million in all, ten seconds). One page is held at a time. "Bigger" asks for a larger picture and scrolls inside its own frame.
- The words come from an optional engine step, `pageWords`, read by the worker from the document already open and sent beside the picture; for every other tool nothing is read or sent. At most 100,000 characters a page, checked again by the page.
- The engine's `run` refuses: there is no job, so no result, download or next step. The words the registry type still asks for (main button, done heading) are never shown.
- Focus goes to the page once read. Left and Right change the page, plus and minus the size; a page wider than its frame scrolls instead.

### 6. Redact: what a box covers is not kept for another page

Found by the review of 30 Dec 2026: two halves of a scanned spread often share one drawing or one picture, and the half without a box kept all of it, covered words included. `src/engines/covered.ts` reads each boxed page's drawing, places every picture and form it draws, and lists those a box touches, with what they hold and any exact copy stored apart. A kept page that reaches one becomes a picture (`planKept`). Turning a page into a picture for sharing anything at all was rejected: a logo would make every page of a letterhead document a picture. Comparing page sizes was rejected too: a spread is often split by moving the picture, on two pages of the same size. Clips are ignored and any doubt lists everything the page has, so mistakes make one more picture. What each object is (`/Type`, `/Subtype`, `/PatternType`) is written into it first where the file only refers to it, so none is missed. The walk stops after 2,000,000 values, and then every stream counts as covered. A copy saved again with other settings is not an exact copy: the page tells the visitor that pages cut from one sheet can each hold the whole sheet.

## Known limits

- Redact: words not covered stay, also hidden text on pages without a box. Up to 100 boxes, 256 MiB of page pictures. A font kept for another page can still list which letters it holds, and JPGs on kept pages keep their camera details; the page says both. Text in a Chinese, Japanese or Korean font not inside the file can be missing from a picture. The file's name is kept.
- Scan: no crop, straightening or searchable text; pale colours and faint pencil can be lost in black and white.
- View: words of joined scripts can be missing or out of order, as in PDF to text; fields and comments are in the picture only. Past 2,048 pixels a picture is not sharper. A page that failed once is not drawn again until the file is chosen again.

## Threats

Hostile files meet the shared reading checks and PDF.js's bounds. Redact's name reading, objects and pictures are counted. A scan's pixel count is read before decoding. Page words stop at a count of characters and of pieces, and are shown as text only.
