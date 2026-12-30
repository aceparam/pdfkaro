## ADDED Requirements

### Requirement: One tool with two pages

Text and Markdown to PDF SHALL be one tool with two pages, `/text-to-pdf` and `/markdown-to-pdf`, each taking one text file and giving one PDF on A4 or Letter, A4 first. (SPEC.md: Tool catalogue, Convert to PDF)

#### Scenario: A text file

- **WHEN** `notes.txt` is converted at `/text-to-pdf`
- **THEN** `notes.pdf` holds it line for line in letters of one width

#### Scenario: A Markdown file

- **WHEN** `notes.md` is converted at `/markdown-to-pdf`
- **THEN** headings, lists, bold, italics, code, quotes and links are set out

### Requirement: Letters that cannot be written make no file

A file holding a character the standard fonts cannot draw SHALL be turned away when it is read, naming up to five of the characters, and MUST NOT give a PDF with gaps. (SPEC.md: The test set)

#### Scenario: A Hindi text file

- **WHEN** a file of Hindi is picked
- **THEN** the page names the first characters and says which letters can be written

### Requirement: Text files are known by their content

A file SHALL be accepted when its first bytes read as text and as no other kind of file, whatever its name. One that is not UTF-8, or UTF-16 with its mark, SHALL be turned away with advice to save it as UTF-8, and SHALL NOT be called damaged. (SPEC.md: Privacy, limits and security)

#### Scenario: A PDF named notes.txt

- **WHEN** it is picked
- **THEN** it is refused as not a text file

### Requirement: Nothing in a Markdown file is fetched or run

A picture's address MUST NOT be fetched, HTML SHALL be written as words, and only `http`, `https` and `mailto` addresses SHALL become links. (SPEC.md: Privacy, limits and security)

#### Scenario: A Markdown file with a picture

- **WHEN** it is converted
- **THEN** no request is made and the picture's words are written

#### Scenario: A script address

- **WHEN** a link points to a `javascript:` address
- **THEN** its words are written and it is no link

### Requirement: The new PDF carries no details

The PDF SHALL have no title, author, program or date, and SHALL stop with a sentence past 10,000 pages. (SPEC.md: Privacy, limits and security)

#### Scenario: The details are read

- **WHEN** the new PDF is opened in Page count and file info
- **THEN** every detail says "Not given"
