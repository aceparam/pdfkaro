## ADDED Requirements

### Requirement: The text of a PDF as Markdown

PDF to Markdown, at `/pdf-to-markdown`, SHALL take one PDF and give one UTF-8 `.md` file holding its text in page order, with headings found by letter size, paragraphs joined, and bulleted and numbered lists. Characters that mean something in Markdown SHALL be escaped. (SPEC.md: Tool catalogue, Convert from PDF)

#### Scenario: A file with headings

- **WHEN** a short line is in clearly larger letters than the rest
- **THEN** it becomes a heading, of one of three levels

#### Scenario: Text holding Markdown marks

- **WHEN** a page holds `*` and `#`
- **THEN** they come out with a backslash before them

#### Scenario: A scan

- **WHEN** no page holds text
- **THEN** no file is made and the page says no text was found

### Requirement: What the Markdown leaves out is said

The page SHALL say that bold, italics, links, pictures and tables are not marked, and that hidden text is copied. (SPEC.md: Page text)

#### Scenario: A visitor reads the page

- **WHEN** the text below the tool is read
- **THEN** it says what is left out

### Requirement: Letters that cannot be read are marked

A letter with no known value SHALL come out as U+FFFD, and a page whose text may be missing SHALL hold a line saying so. (SPEC.md: The test set)

#### Scenario: The multilingual file

- **WHEN** `multilingual.pdf` is converted
- **THEN** its Hindi, Telugu and Arabic pages mark what is missing
