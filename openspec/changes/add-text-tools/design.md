# Design

## Decisions

1. **One change for four tools.** They share the reading of text and the report on the page. Each tool has its own engine, page text and tests.
2. **PDF to text's steps move to `src/engines/page-text.ts`.** PDF to Markdown and Compare two PDFs read text the same way, within the same bounds (`text-limits.ts`): the work count, the document opened again every 2,000 pages, the page checked against the page tree. PDF to text's output was compared byte for byte, old engine against new, on every PDF fixture. `thumbnail.ts` also gives each piece's height on the page and letter size; PDF to text ignores both.
3. **PDF to Markdown finds structure by size alone.** The commonest letter size is the body. A line at least 1.15 times as large is a heading, of three levels at most. Bullets and numbers at the start of a line make lists. Markdown's own characters are escaped. No bold, italic, link or table is guessed: a wrong guess is worse than plain text. Output stops at 64 MiB or 2,000,000 lines.
4. **Compare two PDFs compares lines of the whole text, not page against page,** so a page put in is found once. `line-diff.ts` anchors on lines found once in both files, then runs a greedy search between anchors that is bounded in edits (2,000) and in all (400,000,000 steps). Past the bound the stretch is listed whole as removed and added, which is still true, only longer. Lines that only broke in another place are left out. A file has at most 32 MiB of text and 400,000 lines.
5. **Removed and added are told by a word and a line, not by colour.** The page uses `del` and `ins`, each beside the word "Removed" or "Added"; the text file uses the words.
6. **Page count and file info reads with qpdf alone.** It lists what the file says and gives no verdict: details can be changed by anyone, signatures are counted and not checked, and XMP is not read. Each of these is said on the page.
7. **A report is the tool's own text file, read back by the page.** The engine gives one UTF-8 text file; a tool with `showsReport` has the page read that same file into headings, entries and lines (`report.ts`), so the page and the download cannot differ. The page shows the first part of a long report and says so. Everything is set as text, never as HTML.
8. **Text to PDF uses the standard fonts, not put inside the file:** Courier for text, so columns stay in line, and Helvetica for Markdown. Only Western European letters can be written for now (issue #20). A file with any other letter is turned away when it is read, with up to five of the characters named, and no PDF is made: a PDF with gaps would lose words without saying so.
9. **Markdown is a subset, read in one pass:** headings, paragraphs, bold, italic, code, links, bulleted and numbered lists, quotes, rules and code blocks. Tables, footnotes and HTML are written as they stand. A picture is not fetched; its words are written. Only `http`, `https` and `mailto` links become links. Nesting is bounded at 8 and nothing recurses.
10. **A text file is known by its content.** Its first bytes must hold no control character and be no other kind of file the site knows; the ending of the name is not enough. The whole must then read as UTF-8, or as UTF-16 with its mark. One in an older encoding is turned away with advice to save it as UTF-8, because guessing the encoding could swap letters silently.
11. **The new PDF holds no title, author or date,** and is not tagged. The page says both. At most 10,000 pages.
12. **Text files load no PDF code when picked.** `thumbnails = 'none'` tells the worker there is nothing to draw, so neither qpdf nor PDF.js is fetched on these two pages. What is fetched stays the same for every file.
13. **The two comparison files are capped by `maxFiles` in the registry words.** A third file is listed, and the main button waits with a sentence saying to remove the others.

## Known limits

- PDF to Markdown: a bold heading at body size is a paragraph; tables come out as lines; columns come in the file's order; headers and footers repeat.
- Compare two PDFs: pictures, layout, colours, fields and comments are not compared. The page says so.
- Page count and file info: XMP and the validity of signatures are not read.
- Text to PDF: no Hindi, Telugu, Arabic, Chinese, Greek or Cyrillic until issue #20; no tables; not tagged for screen readers.
- Text in some Chinese, Japanese and Korean files cannot be read, as for PDF to text; both text tools say which pages.

## Privacy

Nothing new is sent. The report on the page holds words of the visitor's files: it is in the page's memory only, is not put in any address, title or storage, and is forgotten on "Start again" and on leaving. The Privacy draft says so where these tools are published.
