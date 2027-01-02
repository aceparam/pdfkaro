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

Words in letters the standard fonts lack SHALL be drawn by the browser with the device's fonts and put in as pictures that keep the words for search and copying. No letter MUST be replaced or dropped without the page saying so. (SPEC.md: The test set)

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
