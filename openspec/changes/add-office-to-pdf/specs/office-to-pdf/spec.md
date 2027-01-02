## ADDED Requirements

### Requirement: Four tools that make a PDF in the browser

Word to PDF (`/word-to-pdf`), Excel to PDF (`/excel-to-pdf`), PowerPoint to PDF (`/powerpoint-to-pdf`) and Web page to PDF (`/html-to-pdf`) SHALL each take one file, make one PDF in the visitor's browser and send nothing anywhere. (SPEC.md: What we are building, rule 2; the owner's request of 2 Jan 2027)

#### Scenario: A Word file

- **WHEN** `report.docx` is converted
- **THEN** `report.pdf` holds its words, lists, tables and pictures in order, on its own paper size, and no request carries any of it

#### Scenario: A workbook

- **WHEN** a workbook with two visible sheets and a hidden one is converted
- **THEN** the PDF holds the two visible sheets, each starting a page, with numbers and dates written as the program shows them

#### Scenario: A presentation

- **WHEN** a presentation of five slides is converted
- **THEN** the PDF has five pages of the slides' own shape, with text, pictures and shapes in their places

#### Scenario: A saved web page

- **WHEN** an `.html` or `.mhtml` file is converted
- **THEN** its headings, paragraphs, lists, tables and links are set out on A4 or Letter

### Requirement: Office files are known by their content

A file SHALL be accepted by what it holds, whatever its name. An old or password-protected Office file, and an Office file of another kind, MUST be turned away with a sentence saying what to do. (SPEC.md: Tool page anatomy)

#### Scenario: An old Word file

- **WHEN** a `.doc` is picked at `/word-to-pdf`
- **THEN** the page says to save it as `.docx` without a password, and makes no file

#### Scenario: A workbook on the Word page

- **WHEN** an `.xlsx` is picked at `/word-to-pdf`
- **THEN** it is refused as not a Word file

### Requirement: Every script is drawn

Words in letters the standard fonts lack SHALL be drawn by the browser with the device's fonts and put in as pictures that keep the words for search and copying. The result's note SHALL say that letters the device has no font for show as empty boxes. (SPEC.md: The test set)

#### Scenario: A Hindi document

- **WHEN** a Word file of Hindi and English is converted
- **THEN** both are drawn, with the Hindi letters joined as the browser joins them

### Requirement: Nothing in the file is fetched or run

No macro, script, style sheet address, outside picture or outside link target in a file MUST be run or fetched. Only `http`, `https` and `mailto` addresses SHALL become links. (SPEC.md: Privacy, limits and security)

#### Scenario: A web page with a script and a picture on another site

- **WHEN** it is converted
- **THEN** no request is made, the script does not run and the picture is left out

### Requirement: Hostile files stop early

Unpacked sizes, XML depth and nodes, cells, drawn pixels and pages SHALL each have a limit checked before the work is done, and a document type declaration SHALL be refused. (SPEC.md: Privacy, limits and security)

#### Scenario: A zip bomb

- **WHEN** a small file unpacks past its limit
- **THEN** unpacking stops at the limit and the page says the file cannot be converted

### Requirement: Each page says what is not kept

Each page SHALL name what its conversion leaves out and SHALL say the result can look different from the program's own. (SPEC.md: What we are building, rule 4)

#### Scenario: A document with a chart

- **WHEN** it is converted
- **THEN** the page's text and the result's note say charts are left out

### Requirement: Hidden things stay out of the PDF

Words the program does not show or print (hidden or deleted text, comments, speaker notes, hidden sheets, rows, columns and slides, what lies wholly in them or beyond the page's edge, and what a web page hides in its own markup), names, dates and a photo's own details SHALL NOT reach the PDF. A picture nothing shows SHALL NOT be stored. (SPEC.md: Privacy, limits and security)

#### Scenario: A file with secrets in each hidden place

- **WHEN** each test file is converted
- **THEN** none of its `SECRET` words is in any string or stream of the PDF, and the PDF as saved holds no object that no page uses

### Requirement: The page says what hidden things stay

Each page SHALL say what of this does stay in its PDF: words in white, whole pictures that were only cropped, links' whole addresses, and words a web page hides by its style sheet. (SPEC.md: What we are building, rule 4)

#### Scenario: Words a style sheet hides

- **WHEN** a saved web page hides a menu by a class in its style sheet
- **THEN** the menu's words are in the PDF, and the page and the result's note say that hidden words can be

### Requirement: A sheet's words are shown in full

Words that run on past their cell over empty cells SHALL be shown to their end, past the last column used and on to the next page where the paper ends. Rows and columns a sheet hides SHALL take no room. (SPEC.md: What we are building, rule 4)

#### Scenario: A long title in a sheet of one column

- **WHEN** a sheet holds only a title longer than its column
- **THEN** the whole title is in the PDF and nothing cuts it

#### Scenario: A title centred over joined cells on two pages

- **WHEN** a sheet wider than one page has a title centred over joined cells whose middle is on the second page
- **THEN** the title is shown there, and one that crosses the edge shows its parts on both pages

#### Scenario: A filtered list

- **WHEN** a list of 400 rows is filtered down to 31
- **THEN** the 31 rows are on one page, one under the other

### Requirement: The converters keep the page's usual states

The four pages SHALL show progress, Cancel, a failure and the result as every tool page does, SHALL never hold the page for more than 100 ms, and SHALL announce the result to a screen reader by moving focus to its heading. (SPEC.md: Tool page anatomy, 5; Accessibility)

#### Scenario: Cancel during a long document

- **WHEN** a visitor presses Cancel while a long document is converted
- **THEN** the job ends, the file stays listed and the main button works again
