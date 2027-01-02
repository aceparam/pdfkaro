# Design

## Decisions

1. **In the browser,** for the reasons in `add-office-to-pdf`.
2. **PDF.js reads the page** (`openDocument`, its safe options and bounds, the page tree checked against qpdf). `thumbnail.ts` gains `study(page, use)`, which hands the open page to a step inside the same time and bounds guard, and a `filter` for `draw`; what is read there is in `page-parts.ts`, loaded by these three engines alone: the page's words with place, width, size and font, and its drawing list walked once for colours, ruled lines and boxes, pictures, and which words are covered, invisible or used as a cut-out. Words are cut apart where the colour changes or a table line stands between them, since PDF.js joins them. `fontExtraProperties` is set for these tools only, so a font's own name says bold, italic and fixed width.
3. **Lines, then blocks** (`page-layout.ts`, plain functions): words on one baseline make a line; a gap of more than one and a half letter heights splits it; columns are found by a gap running down the page; lines at the page's usual distance make a paragraph. Right-to-left lines are ordered as in PDF to text. Every step is at most n log n.
4. **Tables** are taken from ruled lines first (a grid of at least two by two). Without lines, a table is at least three rows in a run whose words start or end at the same two or more places. A wrong guess moves words into cells; it never drops a word.
5. **Word:** one section a page size; headings by letter size, as PDF to Markdown does; runs carry bold, italic, size, colour and a font name from a fixed list of common fonts; pictures go in line where they stand; tables become tables. Page breaks are kept. Drawn shapes other than table lines are left out.
6. **Excel:** a sheet a page. Words outside a table go to rows in the first column, so nothing is lost. A cell is a number when its whole text is a plain number with `,` or Indian grouping, a sign, brackets, a currency mark or `%`; a number of more than 15 digits, or with a leading zero, stays text. A cell never starts a formula: text is always written as a string.
7. **PowerPoint:** the page is drawn without its text (`operationsFilter`) at 150 pixels to the inch as the slide's background, and each line group becomes a text box in its place. So drawings keep their look and words can be edited. Invisible text (a searchable scan) is left out, since its picture already shows the words.
8. **No words.** Word and Excel give no file for a scan, with a sentence naming Make a scan searchable. PowerPoint gives picture slides.
9. **The Office files are ours** (`office-write.ts`): the fewest parts each program opens, written as text with every character escaped and the ones XML forbids dropped, zipped with each part packed at level 1 through `zlib.ts`, with fixed times, so two runs give the same bytes and no date is written. No macro, outside link or personal detail is written. Tests read every part back strictly (well formed, typed, each link's target there) and turn the Word and PowerPoint files back into PDFs with this site's own readers; LibreOffice was used by hand, as no test may need it.
10. **Limits:** across a job 5,000,000 words, 50,000,000 drawing steps, 256 MiB of Office XML counted as it is written, 256 MiB of pictures and 2,000,000,000 drawn pixels; 100,000 words and 500 pictures a page; 1,000 slides, 2,000 sheets and 10,000 Word pages; a page with more than 2,000 rules or 100,000 places is given no table. A page past PDF.js's own bounds stops the job and is named. They are limits on work, as in `add-office-to-pdf`, decision 10.
11. **Requests** do not depend on the file: `qpdf` at read; `qpdf`, `pdfjs` and `fflate` in the job.
12. **Held,** as in `add-office-to-pdf`.
13. **Letters that cannot be read.** PDF.js gives some letters of Hindi, Telugu, Arabic and others as `\uFFFD`. A page with at least three, and one in fifty of its letters, comes out as a picture in Word and PowerPoint, so the page keeps its look; the result's note says so. Excel has no place for a picture of a page, and its note says such letters may be missing. This is the clear message the multilingual test file asks for.
14. **What can be seen decides.** Words hidden under a later shape or picture are left out, and white words are copied; each page says so. Values typed in form fields and notes' drawn words are read from the page's drawing.
15. **No next steps.** No tool here takes a Word, Excel or PowerPoint file as a PDF tool's next step.

## Left out, and said so

Each page says: works best on simple documents; check the result; forms that can be filled in, charts as charts, and pages mostly in letters PDF.js cannot read are not converted.

## Privacy

Nothing is sent. The new file holds the PDF's words and pictures, and no name or date.
