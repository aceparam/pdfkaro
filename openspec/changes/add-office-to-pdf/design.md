# Design

## Decisions

1. **In the browser, not on a server.** See the proposal. LibreOffice compiled to WebAssembly was looked at and not taken: its one file is well over Cloudflare Pages' 25 MB limit for a file, it is far past the site's page weight, and it needs more memory than a phone gives a tab. The price of our own readers is fidelity, so every page says what it does not keep.
2. **Known by content, not by name.** An Office file starts as a zip (`PK\3\4`); which kind it is is read from `[Content_Types].xml`'s main part. A Word file on the Excel page is refused as the wrong kind. Old `.doc`, `.xls`, `.ppt` and password-protected Office files share another first mark (`D0 CF 11 E0`) and get advice: open it in the program, save it without a password as the newer kind. Macro files (`.docm`, `.xlsm`, `.pptm`) are read; no macro is ever run.
3. **The zip reader is ours and bounded** (`zip-read.ts`): the central directory gives the entries (at most 20,000), two entries of one name, a name with `..`, an encrypted entry and a zip64 file are refused, and only the parts asked for are unpacked, by `fflate`'s streaming `Inflate`, each stopped at the size it may have (64 MiB for XML, 100 MiB for a picture) and all at 512 MiB a job.
4. **The XML reader is ours and strict** (`xml.ts`): one pass, no recursion, depth at most 256, at most 4,000,000 nodes a job. A `<!DOCTYPE` refuses the part, so no entity is ever defined or fetched; only the five named entities and number references are read. Local names are compared after the namespace prefix is taken off.
5. **Nothing outside the file is fetched.** A relationship with `TargetMode="External"` is never followed: an outside picture is left out, a link's address goes into the PDF only when it is `http`, `https` or `mailto`. In a web page no script runs, no style sheet, picture, frame or font is fetched; pictures count only when they are in the file (`data:` or a part of the `.mhtml`).
6. **One layout** (`flow.ts`): the Word and web page readers give blocks (paragraphs of styled runs, lists, tables, pictures, page breaks), and one step breaks them into lines and pages. The PowerPoint reader gives boxes at places, and the Excel reader a grid; both use the same line breaking and the same PDF writer (`pdf-draw.ts`).
7. **Fonts.** Words in the standard fonts' characters are written in Helvetica, Times or Courier (the nearest of the three to the font named), not put in the file, so they can be searched and copied. Any other word is drawn by the browser on a canvas with the device's fonts, at 300 pixels to the inch, and put in as a one-colour mask with `/ActualText` holding the word. Neighbouring such words are drawn together, so the browser joins letters and orders right-to-left words. The total drawn is capped at 2,000,000,000 pixels a job. This settles issue #20 for these four tools only.
8. **What each keeps** is listed in its page text, tested, and no more is claimed:
   - Word: paper and margins, paragraphs, styles, headings, bold, italics, underline, colour, size, highlighting, alignment, lists, tables with merged cells and shading, pictures, links, page breaks, headers and footers with page numbers, footnotes (after the text). Inserted text of tracked changes is kept, deleted text and comments are not.
   - Excel: each visible sheet, values as the program last saved them, number and date formats, bold, colour, fills, borders, column widths, merged cells. Columns are made smaller to fit the page, down to half size, then go on to further pages.
   - PowerPoint: slide size, backgrounds of one colour or picture, text boxes, pictures, tables, simple shapes and lines, with what they take from the layout and master.
   - Web page: headings, paragraphs, lists, tables, links, bold, italics, code, quotes and pictures in the file. Not the page's own look.
   - None keep charts, SmartArt, equations as drawn, embedded files, sound or video. When a file holds a chart, drawing or picture that is left out, the engine cannot name it in the result; the page's fixed result note says such things are left out.
9. **Pictures** go in through Image to PDF's shared step (`picture.ts`), so its work budget, its checks on PNGs and its removal of photo details hold. GIF, BMP, EMF, WMF, SVG and TIFF pictures are left out and named on the page. WebP is decoded by the browser.
10. **Limits:** at most 10,000 pages (`OutputTooLarge`), 2,000,000 cells and 5,000,000 runs. Every reading is linear in the file.
11. **Requests do not depend on the file.** `loads` is `fflate` at read and `fflate` with `pdflib` in the job for every file. The canvas and the picture decoder fetch nothing.
12. **The PDF has no title, author or date,** as Text to PDF's.
13. **Published, not held.** The owner asked for these tools and, on 30 Dec 2026, for every tool to go live; each upload to Cloudflare stays the owner's.

## Left out, and said so

- A page by its address. The page's text says to save the page first, and that the browser's own Print, Save as PDF keeps a page's look better.
- Tagged structure for screen readers, as Text to PDF.
- Word text in columns is set in one column; floating pictures are set where their paragraph is.

## Privacy

Nothing is sent. Links in the PDF are the file's own. The next steps links say that the file had something to convert, as Text to PDF's do.
