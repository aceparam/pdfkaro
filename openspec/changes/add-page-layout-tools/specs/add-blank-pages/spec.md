## ADDED Requirements

### Requirement: Insert blank pages

The tool SHALL be served at `/add-pages-to-pdf`, take one PDF and show its pages with a "Blank page after" toggle under each, the last included. A choice "Blank page before page 1", No first, SHALL sit below the pages. The main button SHALL wait, saying "Choose where at least one blank page goes.", until a toggle is pressed or the choice is Yes. (SPEC.md: Tool catalogue; Tool page anatomy)

#### Scenario: Two blank pages are put in

- **WHEN** a visitor presses "Blank page after" under pages 1 and 3 of a 3 page file and presses "Insert and download"
- **THEN** the new file has 5 pages, the second and the fifth blank, and is named with `-blank-pages`

#### Scenario: Nothing is chosen

- **WHEN** a file has been read and nothing has been pressed
- **THEN** the main button cannot run and its sentence says to choose where a blank page goes

### Requirement: The size of a blank page

Each blank page SHALL be as large as the page before it as a reader shows it, with the same turn and user unit. A blank page before page 1 SHALL follow page 1.

#### Scenario: A page on its side

- **WHEN** a blank page is put after a page shown on its side
- **THEN** the blank page is on its side too and the same size

### Requirement: What inserting keeps

Every page of the file SHALL keep its place in order and its content, and bookmarks, links, form fields, tags, details and attached files SHALL be kept. The new file SHALL have no password and no restrictions, and the page SHALL say so. (CLAUDE.md: Owner decisions, 13 Nov 2026)

#### Scenario: A bookmark after a blank page

- **WHEN** a blank page is put after page 1 and a bookmark goes to page 2
- **THEN** the bookmark goes to the same page, now page 3
