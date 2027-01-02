# Tasks

## 1. Shared steps

- [x] 1.1 `zip-read.ts` and `xml.ts`, bounded, with tests on hostile files
- [x] 1.2 `pdf-draw.ts`: pages, standard-font text, drawn text with its words in an invisible layer, lines, fills, pictures, links
- [x] 1.3 `text-flow.ts`: line and page breaking, lists, tables, pictures, headers and footers
- [x] 1.4 `office` reading outcome; Office and web page types in `accept.ts`, by first bytes

## 2. Engines

- [x] 2.1 Word to PDF
- [x] 2.2 Excel to PDF, with number formats
- [x] 2.3 PowerPoint to PDF
- [x] 2.4 Web page to PDF, `.html` and `.mhtml`
- [x] 2.5 Results compared by eye and by text with LibreOffice's PDF of the same files (a check by hand; no test needs LibreOffice)

## 3. Test files

- [x] 3.1 `tests/fixtures/make-office.mjs`: a document, a workbook, slides and a saved page in both kinds, each with Hindi, Telugu, Arabic and Chinese, a link, a photo with its own details, and `SECRET` words in every hidden place
- [x] 3.2 Each: words kept, no `SECRET` in any string or stream, `qpdf --check`, the same bytes twice, old, other, damaged and too-large files
- [x] 3.3 47 crafted shapes at n and 2n

## 4. Site

- [x] 4.1 Registry entries (held), page texts, hub words with launch words, Privacy draft
- [x] 4.2 Shared test lists, `check:worker`, `weigh`, the requests and no-upload tests
- [x] 4.3 End-to-end tests: result, Cancel, each file turned away, paper; 100 ms long-task check; screenshots at 360px and 1280px

## 5. Finish

- [ ] 5.1 Checks, `LICENSES.md` unchanged (no new library), review panel
- [ ] 5.2 Hand checks (Word, Excel and PowerPoint files from Microsoft's own programs, PDF readers, browsers, phones, a reader of each script, screen reader) and page text review (issue #7)
