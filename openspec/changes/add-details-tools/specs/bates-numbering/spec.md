## ADDED Requirements

### Requirement: Numbers that go up by one a page

The tool at `/bates-numbering` SHALL take one PDF and put the typed first number on page 1 and the next number on each page after it, counting on the last digits, keeping their width and growing past it when needed, at one of six places, bottom right first. (SPEC.md: Tool catalogue, Edit and sign)

#### Scenario: Leading zeros

- **WHEN** a visitor types "ABC000123" for a three-page file
- **THEN** its pages read ABC000123, ABC000124 and ABC000125

#### Scenario: Past the width

- **WHEN** a visitor types "A-99" for a two-page file
- **THEN** its pages read A-99 and A-100

### Requirement: The first number ends with a digit

The text SHALL take up to 40 Western European characters and SHALL end with a digit. Until then the main button SHALL wait with a sentence. The engine SHALL refuse any other text. (SPEC.md: Tool page anatomy, 4)

#### Scenario: Letters only

- **WHEN** a visitor types "ABC"
- **THEN** the main button waits and the page says "End this text with a number, such as ABC000123."

### Requirement: A numbered file keeps the rest

Text, links, form fields, bookmarks and attached files SHALL be kept. The new file SHALL have no password and no restrictions. No request SHALL carry the file, its name, its password or the typed number. (SPEC.md: Definition of done; Privacy, limits and security)

#### Scenario: The no-upload test for Bates numbering

- **WHEN** the end-to-end test numbers a protected file and watches every request
- **THEN** only the site's own files are fetched, none holding the number, the name or the password
