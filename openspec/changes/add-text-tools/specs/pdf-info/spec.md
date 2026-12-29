## ADDED Requirements

### Requirement: The details of one PDF

Page count and file info, at `/pdf-info`, SHALL take one PDF and list its page count, page sizes, file size, PDF version, details, password and restrictions, and the number of its bookmarks, attachments, signatures, pictures and fonts. It SHALL run in the browser and MUST NOT change the file. (SPEC.md: Tool catalogue, Read and check)

#### Scenario: A file is read

- **WHEN** a visitor picks `report.pdf` and presses "Show the file's details"
- **THEN** the list shows on the page, and Download gives the same list as `report-info.txt`

#### Scenario: A protected file

- **WHEN** the file needs a password to open
- **THEN** the page asks for it, and the list then says the file needs a password

#### Scenario: A damaged file

- **WHEN** the file cannot be read
- **THEN** the page says so by name and lists nothing

### Requirement: The list claims no more than it knows

The list SHALL give what the file says and no verdict on it. The page SHALL say that details can be changed by anyone, that signatures are counted and not checked, and that the second copy of the details (XMP) is not read. (SPEC.md: Page text)

#### Scenario: A detail is missing

- **WHEN** the file has no title
- **THEN** the list says "Not given"

#### Scenario: A signed file

- **WHEN** the file has a signature field that was signed
- **THEN** the list counts it and does not call it valid

### Requirement: Long and hostile lists are bounded

The list SHALL name at most 20 page sizes and 40 fonts and count the rest, and a crafted file MUST NOT add lines to the list through its own words. (SPEC.md: Privacy, limits and security)

#### Scenario: A title holding line breaks

- **WHEN** a title holds a line that looks like another entry
- **THEN** it stays inside the title's own entry
