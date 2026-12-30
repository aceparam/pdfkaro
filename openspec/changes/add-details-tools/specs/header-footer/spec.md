## ADDED Requirements

### Requirement: A line at the top or bottom of every page

The tool at `/add-header-footer-to-pdf` SHALL take one PDF and draw the visitor's line as a header, a footer or both, at the left, centre or right, on every page, upright as the page is shown and inside its margins. A line too long for the page SHALL be drawn smaller, never cut. (SPEC.md: Tool catalogue, Edit and sign)

#### Scenario: Both lines

- **WHEN** a visitor chooses "Both", types two texts and picks right for the footer
- **THEN** every page shows the header at the top centre and the footer at the bottom right

#### Scenario: Turned and cropped pages

- **WHEN** pages are stored turned or cropped
- **THEN** the lines stand at the edges of the page as shown

### Requirement: Only what is chosen is asked for and sent

The text and place of a line SHALL be shown only while that line is chosen, and only shown texts SHALL go to the engine. Each text SHALL take up to 100 Western European characters on one line, and the main button SHALL wait for it. (SPEC.md: Tool page anatomy, 4)

#### Scenario: From both to footer

- **WHEN** a visitor types a header, then chooses "A footer, at the bottom"
- **THEN** the header's box is gone, and the new file holds the footer only

#### Scenario: Letters that cannot be drawn

- **WHEN** the text holds Hindi letters
- **THEN** the main button waits, and a sentence says some characters cannot be used

### Requirement: The rest of the file stays

Text, links, form fields, bookmarks and attached files SHALL be kept, and the lines SHALL be marked as page headers and footers for screen readers. The new file SHALL have no password and no restrictions. No request SHALL carry the file, its name, its password or the text. (SPEC.md: Definition of done; Privacy, limits and security)

#### Scenario: The no-upload test for Header and footer

- **WHEN** the end-to-end test adds lines to a protected file and watches every request
- **THEN** only the site's own files are fetched, none holding the texts, the name or the password
