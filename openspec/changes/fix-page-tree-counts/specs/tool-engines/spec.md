## ADDED Requirements

### Requirement: A PDF's page tree is checked when it is read

Every tool that reads PDFs, except Repair PDF, SHALL check a file's page tree once qpdf reads it as ready, before listing it, so PDF.js and qpdf find the same page for every page number. The page count given SHALL be the pages the check found; a tree that fails SHALL make the file damaged; no qpdf instance SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 6 Dec 2026)

#### Scenario: A lying file is not listed as ready

- **WHEN** a tool reads a file whose page tree fails the check
- **THEN** the reading outcome is damaged, and the page shows no page grid, preview, page count or main button for it

### Requirement: What a page tree must be to pass

From the catalog's indirect `/Pages`, a tree SHALL pass only when: each node's `/Count` is a whole number equal to the pages below it; no node is reached twice; each `/Kids` entry is an indirect dictionary; a kid with `/Kids` is a node not typed `/Page`, any other kid a page; `/Kids` is an array, and no indirect array is named by two nodes; and no node is over 64 levels deep. A page listed twice SHALL pass. (SPEC.md: Privacy, limits and security)

#### Scenario: Inner counts that lie

- **WHEN** a tool reads `page-tree-lies.pdf`, four pages whose inner nodes count 1 for two pages and 2 for one page while the root's count of 4 is right
- **THEN** the reading outcome is damaged

#### Scenario: A root count too low or too high

- **WHEN** a tool reads a four-page file whose root `/Count` is 3, or 6
- **THEN** the reading outcome is damaged, not ready with 3 or 6 pages

#### Scenario: A count that is missing, not a whole number, or zero

- **WHEN** an inner node holding two pages of a four-page file has no `/Count`, a `/Count` of `(x)`, of 2.5, or of 0
- **THEN** the reading outcome is damaged

#### Scenario: An empty node counted right

- **WHEN** a four-page file also holds an inner node with `/Kids []` and `/Count 0`
- **THEN** the reading outcome is ready with 4 pages

#### Scenario: A node reached twice

- **WHEN** the root lists the same `/Pages` node twice, or a node's `/Kids` points back to an ancestor
- **THEN** the reading outcome is damaged, and the walk ends after entering each node once

#### Scenario: Kids the two programs read differently

- **WHEN** a `/Kids` entry is a dictionary written in place, a reference to a missing object or to a number, a dictionary typed `/Page` that also has `/Kids`, or `/Kids` is not an array
- **THEN** the reading outcome is damaged

#### Scenario: A page listed twice

- **WHEN** a four-page file lists one page object twice and its counts say 4
- **THEN** the reading outcome is ready with 4 pages, and PDF.js and qpdf show the same page for every page number (tested)

#### Scenario: A tree deeper than 64 levels

- **WHEN** a file's only page hangs 65 levels below the root, and another file's 64 levels below
- **THEN** the first is damaged and the second ready with 1 page

#### Scenario: Every file the check passes reads alike

- **WHEN** the check passes a fixture, a crafted shape above, or one of 300 seeded random trees (random shapes, counts right or wrong, shared and repeated kids)
- **THEN** for every page number PDF.js's page and qpdf's page are the same page, compared by their drawn text; and every random tree the check refuses has at least one count, shape or repeat named above

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/` but `page-tree-lies.pdf` and `compress-json-bomb.pdf`
- **THEN** each outcome is what it was before this change, with the same page count

#### Scenario: A protected file

- **WHEN** a protected file with a lying tree is read without its password, then with it
- **THEN** the first outcome asks for the password as today, and the second is damaged

#### Scenario: Linear work on hostile trees

- **WHEN** a tree of 20,000 nodes names one indirect `/Kids` array of 20,000 entries, a chain is 64 levels deep with 20,000 pages at the bottom, or the root holds 120,000 pages
- **THEN** the walk enters each node and looks at each array entry at most once, and its time stays within a fixed multiple of reading the same file's dictionaries, measured in the same run

#### Scenario: No qpdf instance is added

- **WHEN** a ready file, a lying file, a damaged file and a protected file are read on any PDF tool
- **THEN** each read makes exactly the qpdf instances it made before this change, and the site's own files fetched after the pick are the same for every file (uniform requests)

### Requirement: A page tree too large to check

When a file's dictionaries pass the 64 MB listing cap, so its tree cannot be checked, every tool that reads PDFs except Repair PDF SHALL turn it away before the job as unsupported, too large to check (tool-page, "A file too large to check its pages"), rather than list it unchecked. (SPEC.md: Privacy, limits and security)

#### Scenario: Dictionaries past the listing cap

- **WHEN** a tool reads `compress-json-bomb.pdf`, whose JSON of dictionaries passes 64 MB
- **THEN** the reading outcome is unsupported, as too large to check, and no job starts

### Requirement: Page reading checks the tree again in the job

When an engine reads every page of a file (`readPages`), it SHALL run the same page-tree check on the dictionaries it already holds and SHALL require the tree's pages, in order, to be qpdf's own page list; otherwise the job SHALL stop with "The pages could not be read." before anything is drawn or written. No qpdf instance SHALL be added. (SPEC.md: Rules for the code, 2; Privacy, limits and security)

#### Scenario: An engine given a lying file directly

- **WHEN** Edit PDF's engine is run on `page-tree-lies.pdf` with a rectangle on page 2, without reading it first
- **THEN** the job stops with "The pages could not be read." and no file is made

#### Scenario: Ordinary files in the job

- **WHEN** every engine that reads every page runs on every fixture as before
- **THEN** every output is byte for byte what it was before this change (trailer `/ID` aside where qpdf writes a fresh one)

### Requirement: No file contents leave the page while a tree is checked

Checking a page tree SHALL happen in the tool worker on bytes already given to it; no request SHALL carry file contents, file names or passwords, and nothing of the file's tree SHALL be logged or put in an error. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks `page-tree-lies.pdf` and a ready file on Delete pages and on Edit PDF
- **THEN** no request carries the file, its name or a password, as the shared watch records
