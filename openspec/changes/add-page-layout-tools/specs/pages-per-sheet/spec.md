## ADDED Requirements

### Requirement: Pages per sheet

The tool SHALL be served at `/pdf-pages-per-sheet`, take one PDF, and offer "Pages on each sheet" (2, 4, 6 or 9, 2 first) and "Paper size" (A4 or Letter, A4 first). It SHALL put the pages on sheets left to right, then down, each scaled to fit its place, centred and never cut off. The engine SHALL refuse any other value before reading the file. (SPEC.md: Tool catalogue)

#### Scenario: Four pages on a sheet

- **WHEN** a 7 page file is made with 4 pages on each sheet
- **THEN** the new file has 2 pages of the chosen paper, the second with one empty place

### Requirement: The way round of the sheets

Every sheet of a file SHALL be the same way round: upright or on its side, whichever the pages cover more of, and upright when equal.

#### Scenario: Two upright pages

- **WHEN** a file of upright pages is made with 2 pages on each sheet
- **THEN** every sheet is on its side, with the two pages side by side

### Requirement: Pages stay text and drawings

A page on a sheet SHALL keep its text, fonts, drawings and pictures, never as a picture of itself, and SHALL be clipped to what a reader showed of it. Notes and form fields that print SHALL be drawn from their own stored drawing. A redaction mark that was never applied SHALL NOT be drawn.

#### Scenario: Searching the new file

- **WHEN** a visitor searches the new file for a word that could be found before
- **THEN** it is found

### Requirement: What sheets do not keep

Links, bookmarks, tags, the working form, and notes as notes SHALL be left out; details, layers and attached files SHALL be kept. The result and the page SHALL say so, and that a note with no drawing of its own is left out. The new file SHALL have no password and no restrictions.

#### Scenario: A filled form

- **WHEN** a form with a filled field is put on sheets
- **THEN** the answer shows on the sheet and can no longer be changed

### Requirement: Sheets of hostile files

The work a file asks for SHALL be counted before it is done, over every page. A file past the limits SHALL stop with the shared sentence for it, and a page with too much drawing SHALL be named.

#### Scenario: One drawing named many times

- **WHEN** a page lists one drawing 100,000 times
- **THEN** the job stops in seconds and names the page
