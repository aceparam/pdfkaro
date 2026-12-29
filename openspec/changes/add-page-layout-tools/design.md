# Design

## Decisions

1. **Blank pages come from a small PDF of our own, put in by qpdf's `--pages`.** The engine writes one blank page for each different size, turn and user unit, qpdf joins them after the file's own pages, and a second write puts all the pages in order, as Reorder pages does. So bookmarks, links, the form, tags, details and attached files are left as they were. One write that names each blank page between runs of pages would hold a list of the whole file for every one. A page put before page 1 follows page 1's size.
2. **Nothing chosen holds the main button.** The pages chosen are the job's input, as in Extract pages. The choice before page 1 is a native Yes or No choice, No first, below the pages.
3. **Interleave joins the two files, then puts the pages in order.** `z-1` reads the second file from its last page. qpdf's own `--collate` does both at once, but holds a list of the whole file for every page: two files of 12,000 pages ran out of memory at 2.1 GB (measured). The rest of the longer file goes at the end. Bookmarks, details and attached files come from the first file, as in Merge PDF (owner, 11 Nov 2026). Different page counts are not an error: a visitor may have a last sheet with an empty back. The page, the result and the FAQ say what happens.
4. **A page on a sheet is a form XObject.** The page's own content stream gains the form's entries and keeps its data byte for byte; a page with several streams has them decoded by the strict reader, joined and packed again, because a form holds one. The sheet scales, turns and clips it. Text stays text, fonts and pictures are shared, and nothing is drawn as a picture. pdf-lib is not used: it would parse the visitor's whole file again and cannot embed several streams without decoding them itself.
5. **Notes and fields are drawn as they print,** from each one's own stored drawing (the state its `/AS` names), by the standard's rule for fitting a drawing to its rectangle. Only those marked to print and not hidden. One with no stored drawing is left out, and the page says so. A redaction mark that was never applied is left out as well: drawn, it would look like a redaction over text that is still in the file. The page and the Privacy draft say that what it was meant to cover shows.
6. **The new catalog is made from a short list** (details, version, language, layers, colour profiles, attached files). Bookmarks, links, the form, tags, page labels, threads and scripts would point at pages that are gone, so they are left out, and the page says so. Old pages are not reachable, so qpdf does not write them.
7. **One way round for every sheet,** whichever the pages cover more of, summed over the file; upright when equal. Sheets that change direction are hard to read and to print. There are 10 points between pages and at the edges of a pages-per-sheet sheet, so pages do not run together, and none in a booklet, whose pages meet at the fold.
8. **Booklet order:** with N the pages made up to a multiple of 4, sheet s from 0 has N-2s and 2s+1 on its front, 2s+2 and N-2s-1 on its back. Blank pages go at the end. A unit test folds every booklet of 1 to 40 pages and reads it.
9. **Defaults:** 2 pages a sheet, A4 first, last page first for the second scan. The main button works without touching a choice, but for Insert blank pages.
10. **Focus.** Options below a page list, and options in a tool of several files, do not take the focus when files are read: the first would jump past every page, the second would jump each time a file is added.

## Limits on hostile files

Every count a file controls is bounded before it is used: streams a page lists, by the size limit on the update; decoded bytes, by Grayscale PDF's work budget; one page's drawing, 64 MiB, named to the visitor; notes listed over all pages, 1,000,000; new objects and packed data, by the shared size limit. Loops, never recursion. The number of blank pages is the visitor's own presses.

## Known limits

- What was cropped off a page stays in the new file, hidden by a clip. A page whose drawing has a stray restore can draw past its place in some readers, as in Resize pages.
- A page whose several streams use a filter the strict reader does not take stops the job with the general failure. A page with one stream does not.
- Notes set not to turn with the page are drawn turned with it.
- Booklets are set out for reading left to right only, in one stack with no creep allowance. There is no choice for the space at the fold.
- Several blank pages in a row need several runs.
- A page keeps its size limits as qpdf reads them: a page more than 1e12 points away stops the job.
- Not checked by hand yet: printing on paper, folding, Acrobat Reader, Preview and Safari.
- Time grows faster than the page count in Insert blank pages and Interleave: in Node, 1,000 blanks in 12,000 pages took 17 s, and two files of 12,000 pages 44 s (0.36 GB). A 110 MB file of few pages takes under 2 s in every tool here, with a peak of 1.2 to 1.6 GB of memory in Node. A booklet takes 10 s from 16,000 pages and 98 s from 120,000 (1.17 GB). Insert blank pages did not finish on 120,000 pages in eight minutes: the wait is qpdf choosing pages, as in the other page tools, whose notice above 20,000 pages this page shows.
