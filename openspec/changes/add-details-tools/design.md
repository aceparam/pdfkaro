## Context

Every tool here changes a file without redrawing it. Two draw one line through `stampPages`, as Add page numbers and Watermark do. Three change dictionaries through one qpdf JSON update.

## Decisions

1. **One change, two shared engine files.** `edge-text.ts` places and draws one line of text at a page's edge. `document.ts` reads the plain copy's dictionaries with the catalog and trailer, runs the reading of a tool that lists boxes, and makes the one checked write. No tool file imports another.

2. **Dictionary writes.** One `readPages(objects)` call, one update through `pageUpdateWriter`, then `writePageUpdate` with its size limit, packing allowance and check. The writer gains `trailer`, used to point at new details or to drop everything but the catalog. Resolving follows at most eight references; every walk is a loop, never recursion.

3. **Header and footer.** A choice (header, footer or both), and for each a text and a place (left, centre, right). An option's `when` may name several values, so "both" shows all four. A hidden text is not sent. The size is a sixtieth of the page's shorter side, from 8 to 72 points, made smaller when the line would pass margins of a twentieth. Letters are measured one by one, because pdf-lib's width counts kerning that its drawing does not use. Black Helvetica, not put inside the file, marked as a page header or footer artifact.

4. **Bates numbering.** One text; the last run of digits is counted on from with BigInt, keeping its width and growing past it (`99` then `100`). Six places, bottom right first. The text must end with a digit, so what goes up is never in doubt. Letters after the number are not supported. The result does not name the last number, because result words are fixed.

5. **Edit metadata.** The shared form list with four boxes. A new rule, `any-letters`, takes every character but control characters and marks that turn text round. The boxes read the information dictionary, then the XMP record (at most 1 MB, not packed) for a detail the dictionary lacks. A detail that is not text, or is over 1,000 characters, is listed and left. The job writes a new information dictionary, never changing the old object in place, because a damaged file can point it at any object, and a new small XMP record holding the four details only. Other entries (dates, program names) stay. A PDF/A mark is lost; the page says so. One more qpdf instance is always started for the XMP read, whatever the file.

6. **Edit bookmarks.** Each bookmark's title in a box under the page it opens, and one empty box a page to add one. Emptying a title removes the bookmark and its children move up to its place. Order, nesting, targets, colour and open state stay. A new one goes at the outer level before the first outer bookmark that opens a later page, and opens the top of its page. Pages and bookmarks together may be 2,000, the form list's limit. A list that loops, shares an item or holds something else is turned away unchanged. A bookmark that opens no page of the file (a web link, a lost page) is listed on page 1 and says so. A tree of place names is read by key once.

7. **Remove metadata.** No options. Taken out: the information dictionary, every `/Metadata` link that points at a metadata record at any depth, `/PieceInfo`, `/LastModified` and `/Thumb`, the trailer but for the catalog (qpdf writes a new ID), and details in JPG pictures. A JPG is rebuilt by `jpegForPdf` with its picture data byte for byte, and only when it has something to take out and its colours do not depend on it. JPGs inside a second filter, JPEG 2000 and attached files are left; the page and the result name what stays. A new file is always given.

8. **Hub words.** "Protect" becomes partly held, so it gets launch words equal to its words before this change. "Edit and sign" own words name the new jobs.

## Threats

- **Crafted structures**: loops and shared items in bookmark lists, deep page and name trees, references that chain: counted, bounded and turned away. Reading and opening keep the shared limits.
- **Text in the file**: titles and details are shown as text only, with control and direction marks replaced.
- **Typed text into XMP**: escaped for XML; control characters are refused before that.
- **File growth**: every write is held to the shared size limit and packing allowance.
- **Sending**: the engines have no network access; the no-upload tests watch every request.

## Requests and weight

Each tool's files load after a pick and do not depend on the file. The number of qpdf instances in a Remove metadata job follows the amount of JPG data; the Privacy draft says so, as for Compress PDF and Extract images. No page passes 100 KB.

## Known limits

- A file whose tree of named places has no limits entries, or loops, already fails in every page tool, because qpdf's page listing fails on it once a bookmark uses a name. Found here, not changed.
- Letters outside Western European scripts cannot be drawn in a header, footer or Bates number (issue #20).
- One line of text only; no page range, no date or page number inside a header.
- One new bookmark a page in one run; no moving.
- Remove metadata leaves names in comments, form fields, layers, fonts and attached files.

## Open questions, defaults applied

- Whether Edit metadata should keep a password: no, as for the page tools.
- Whether Remove metadata should say "no new file" when there is nothing to remove: it always gives a new file, because the ID and older saved versions go too.
