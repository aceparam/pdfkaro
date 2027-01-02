# Design

## Decisions

1. **In the browser,** for the reasons in `add-office-to-pdf`.
2. **PDF.js reads the page** (`openDocument`, its safe options and bounds, the page tree checked against qpdf). `thumbnail.ts` gains `layout(page)`: the page's words with place, width, size and font, and its drawing list walked once for fill colours, ruled lines and boxes, and where pictures are drawn. `fontExtraProperties` is set for these tools only, so a font's own name says bold, italic and fixed width.
3. **Lines, then blocks** (`page-layout.ts`, plain functions): words on one baseline make a line; a gap of more than one and a half letter heights splits it; columns are found by a gap running down the page; lines at the page's usual distance make a paragraph. Right-to-left lines are ordered as in PDF to text. Every step is at most n log n.
4. **Tables** are taken from ruled lines first (a grid of at least two by two). Without lines, a table is at least three rows in a run whose words start or end at the same two or more places. A wrong guess moves words into cells; it never drops a word.
5. **Word:** one section a page size; headings by letter size, as PDF to Markdown does; runs carry bold, italic, size, colour and a font name from a fixed list of common fonts; pictures go in line where they stand; tables become tables. Page breaks are kept. Drawn shapes other than table lines are left out.
6. **Excel:** a sheet a page. Words outside a table go to rows in the first column, so nothing is lost. A cell is a number when its whole text is a plain number with `,` or Indian grouping, a sign, brackets, a currency mark or `%`; a number of more than 15 digits, or with a leading zero, stays text. A cell never starts a formula: text is always written as a string.
7. **PowerPoint:** the page is drawn without its text (`operationsFilter`) at 150 pixels to the inch as the slide's background, and each line group becomes a text box in its place. So drawings keep their look and words can be edited. Invisible text (a searchable scan) is left out, since its picture already shows the words.
8. **No words.** Word and Excel give no file for a scan, with a sentence naming Make a scan searchable. PowerPoint gives picture slides.
9. **The Office files are ours** (`office-write.ts`): the fewest parts each program opens, written as text with every character escaped and the ones XML forbids dropped, zipped by `zipSync`. No macro, outside link or personal detail is written. They are checked by LibreOffice in tests where it is installed.
10. **Limits:** the text budgets of PDF to text; 10,000,000 drawing steps and 2,000 pictures a page; 256 MiB of pictures; 1,000 slides, 2,000 sheets and 10,000 Word pages. Past one the job stops with a sentence.
11. **Requests** do not depend on the file: `qpdf` at read; `qpdf`, `pdfjs` and `fflate` in the job.
12. **Published, not held,** as in `add-office-to-pdf`.

## Left out, and said so

Each page says: works best on simple documents; check the result; form fields, notes, drawn charts as charts, and letters PDF.js cannot read are not converted.

## Privacy

Nothing is sent. The new file holds the PDF's words and pictures, and no name or date.
