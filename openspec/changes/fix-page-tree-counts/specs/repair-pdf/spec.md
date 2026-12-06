## MODIFIED Requirements

### Requirement: A file with nothing to repair

When qpdf reads the file with no warning, `qpdf --check` passes, the file starts with `%PDF-` and ends with `%%EOF`, and its page tree passes the shared check (tool-engines) or its dictionaries pass the listing cap, no new file SHALL be made, and the page SHALL say "This file has no damage this tool can find." with "No new file was made. You can use your file as it is. If it does not open in one program, try opening it in another." This is found only after the main button. (CLAUDE.md: owner question 4 of `add-repair-pdf`; Owner decisions, 6 Dec 2026, "Launch items first")

#### Scenario: A sound file

- **WHEN** a visitor repairs `text.pdf`
- **THEN** the page says "This file has no damage this tool can find." with the advice, shows no Download button, and offers "Start again"

#### Scenario: A sound file with junk before its header

- **WHEN** a visitor repairs a copy of `text.pdf` with 250 bytes of junk before `%PDF-`
- **THEN** a new file is made, starting with `%PDF-`, with the same 3 pages

#### Scenario: A file whose only fault is its page tree

- **WHEN** a visitor repairs `page-tree-lies.pdf`, which `qpdf --check` passes
- **THEN** a new file is made; the page does not say there is no damage

## ADDED Requirements

### Requirement: Page trees are repaired

A file whose page tree fails the shared check SHALL be read as ready, with the pages qpdf will write. Its repair SHALL set every node's `/Count` to the pages below it, keeping qpdf's page order and all else a repair keeps. Past the listing cap the tree SHALL be left as today. No qpdf instance SHALL be added. (SPEC.md: States every tool handles; Definition of done, Each tool)

#### Scenario: Inner counts that lie

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Repair PDF and repairs it
- **THEN** the row shows "4 pages" and no damaged notice; the new file's tree passes the check, its counts are 2, 1 and 4, PDF.js shows "one", "two", "three", "four", and the file passes `qpdf --check`

#### Scenario: Root counts too low or too high

- **WHEN** a four-page file whose root `/Count` is 3, or 6, is repaired
- **THEN** the row shows "4 pages", and the new file has 4 pages that PDF.js and qpdf show alike, with a root count of 4

#### Scenario: Shapes the plain copy settles

- **WHEN** a file with a page dictionary written in place in `/Kids`, a page listed twice, a page typed wrongly, or a dictionary typed `/Page` that has `/Kids`, is repaired
- **THEN** the new file's tree passes the check, and every page qpdf found is kept in its order

#### Scenario: A node listed twice

- **WHEN** a file whose root lists one `/Pages` node twice is repaired
- **THEN** the file is read the repair way, as qpdf reports a loop, each page is kept once, and the new file's tree passes the check

### Requirement: Repair's result passes the page-tree check

Before a file is given, its page tree SHALL pass the shared check, run on the qpdf instance that runs the final `qpdf --check`; a result that fails SHALL not be given, and the job SHALL say the file is too damaged. Past the listing cap the result is not checked. (SPEC.md: Definition of done, Each tool)

#### Scenario: Every result passes the check

- **WHEN** Repair runs on every fixture, the 36 damaged kinds and every crafted page-tree shape in the unit tests
- **THEN** every file it gives passes the shared page-tree check, and every file it gave before this change whose tree passed is given byte for byte as before (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: Same requests and instances

- **WHEN** Repair reads and repairs a lying file and a sound file
- **THEN** each makes the qpdf instances it made before this change for a file qpdf reads, and the site's own files fetched are the same for both
