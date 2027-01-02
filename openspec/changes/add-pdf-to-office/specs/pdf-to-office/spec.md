## ADDED Requirements

### Requirement: Three tools that make an Office file in the browser

PDF to Word (`/pdf-to-word`), PDF to Excel (`/pdf-to-excel`) and PDF to PowerPoint (`/pdf-to-powerpoint`) SHALL each take one PDF, make one file in the visitor's browser and send nothing anywhere. (SPEC.md: What we are building, rule 2; the owner's request of 2 Jan 2027)

#### Scenario: A report

- **WHEN** `report.pdf` is converted at `/pdf-to-word`
- **THEN** `report.docx` opens in a word processor with its headings, paragraphs, lists, tables and pictures as things that can be edited

#### Scenario: A table

- **WHEN** a PDF holding a ruled table is converted at `/pdf-to-excel`
- **THEN** each cell is in a cell of its own and its numbers can be added up

#### Scenario: Slides

- **WHEN** a PDF of ten pages is converted at `/pdf-to-powerpoint`
- **THEN** the file has ten slides of the pages' shape, whose words can be edited and whose drawings look as they did

### Requirement: No word is lost without a sentence

Every word PDF.js reads and the page shows SHALL be in the Word or Excel file, even where a table or column was guessed wrongly; a Word page with many letters PDF.js cannot read SHALL come out as a picture instead. Pages whose words may be missing SHALL be covered by the result's note. (SPEC.md: What we are building, rule 4)

#### Scenario: Labels with amounts beside them

- **WHEN** a page lists labels on the left and amounts on the right, with no lines between them
- **THEN** each amount stays on its label's row, in Word after a tab and in Excel in a cell of its own

#### Scenario: A page that is not a table

- **WHEN** it is converted at `/pdf-to-excel`
- **THEN** its lines are in rows, in order

#### Scenario: Words in a font the site cannot read

- **WHEN** `chinese-unembedded.pdf` is converted at `/pdf-to-powerpoint`
- **THEN** the slide holds no words, and the page and the result's note say that some Chinese, Japanese and Korean text is missing

### Requirement: A scan is said to be one

A PDF with no words SHALL give no Word or Excel file, with a sentence saying a scan must be made searchable first. (SPEC.md: What we are building, rule 4)

#### Scenario: A scanned page

- **WHEN** `scanned.pdf` is converted at `/pdf-to-word`
- **THEN** no file is given and the page says why

#### Scenario: A PDF with some scanned pages

- **WHEN** a PDF of text pages and scanned pages is converted
- **THEN** Word and PowerPoint hold the text pages as words and each scanned page as a picture, Excel gives a scanned page no sheet, and the result's note says so

### Requirement: The files are safe to open

The files MUST hold no macro, formula, outside link or personal detail, and text from the PDF MUST be written as text whatever it starts with. (SPEC.md: Privacy, limits and security)

#### Scenario: Text that starts like a formula

- **WHEN** a PDF holds the words `=HYPERLINK("http://example.com")`
- **THEN** the Excel cell shows those words and no formula

### Requirement: Work is bounded

Text, drawing steps, pictures and pages SHALL each have a limit, past which the job stops with a sentence. (SPEC.md: Privacy, limits and security)

#### Scenario: Too many pages

- **WHEN** a PDF of more than 1,000 pages is converted at `/pdf-to-powerpoint`
- **THEN** the page says to split it first

### Requirement: A password is asked for and not carried over

A protected PDF SHALL ask for its password, which SHALL be used only on the device and forgotten when the job gives a file. The new file SHALL have no password and no restrictions, and the page SHALL say so. (SPEC.md: Tool page anatomy, states)

#### Scenario: A protected PDF

- **WHEN** `password.pdf` is picked and its password typed
- **THEN** the job runs and the new file opens without one
