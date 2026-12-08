## MODIFIED Requirements

### Requirement: A file with nothing to repair

When qpdf reads the file with no warning, `qpdf --check` passes, the file starts with `%PDF-` and ends with `%%EOF`, and its page tree passes the shared check, no new file SHALL be made, and the page SHALL say "This file has no damage this tool can find." with "No new file was made. You can use your file as it is. If it does not open in one program, try opening it in another." This is found only after the main button. A file whose listing passes the cap SHALL never get these words. (CLAUDE.md: owner question 4 of `add-repair-pdf`; Owner decisions, 7 Dec 2026)

#### Scenario: A sound file

- **WHEN** a visitor repairs `text.pdf`
- **THEN** the page says "This file has no damage this tool can find." with the advice, shows no Download button, and offers "Start again"

#### Scenario: A sound file with junk before its header

- **WHEN** a visitor repairs a copy of `text.pdf` with 250 bytes of junk before `%PDF-`
- **THEN** a new file is made, starting with `%PDF-`, with the same 3 pages

#### Scenario: A file whose only fault is its page tree

- **WHEN** a visitor repairs `page-tree-lies.pdf`, which `qpdf --check` passes
- **THEN** a new file is made; the page does not say there is no damage

#### Scenario: A file past the listing cap

- **WHEN** a visitor chooses `compress-json-bomb.pdf` on Repair PDF
- **THEN** it is turned away before the job with the shared too-many-parts words (tool-page), no file is made, and the page never says it has no damage

## ADDED Requirements

### Requirement: Page trees are repaired

A file whose page tree fails the shared check SHALL be read as ready, with the pages qpdf will write (a file qpdf counts but cannot list, the repair way), and its repair SHALL make the tree pass: counts, types and parents set, the root's `/Parent` removed, `/Kids` entries that are not indirect dictionaries dropped, keeping qpdf's page order and all else a repair keeps. No qpdf instance SHALL be added. (SPEC.md: States every tool handles; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: Counts that lie

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Repair PDF and repairs it
- **THEN** the row shows "4 pages" and no damaged notice; the new file's tree passes the check, its counts are 2, 1 and 4, PDF.js shows "one", "two", "three", "four", and the file passes `qpdf --check`

#### Scenario: Root counts too low or too high

- **WHEN** a four-page file whose root `/Count` is 3, or 6, is repaired
- **THEN** the row shows "4 pages", and the new file has 4 pages that PDF.js and qpdf show alike, with a root count of 4

#### Scenario: Parents and shapes

- **WHEN** a file with a lying `/Parent`, a page dictionary written in place, a page with no `/Type`, a dictionary typed `/Page` that has `/Kids`, a page listed twice, a root with a `/Parent`, a `/Kids` entry naming a missing object, an inner node whose `/Kids` is not an array (`/Kids 7`), or a node whose `/Type` is an indirect reference (to `/Pages`, or to `/Page` beside a drawing of its own) is repaired
- **THEN** the new file's tree passes the check, every page qpdf (or, where qpdf cannot write the file, Repair's own walk) found is kept in its order, and every page inherits from the nodes above it in the new tree

#### Scenario: A tree deeper than 64 levels

- **WHEN** a visitor chooses a file whose page hangs 66 levels below the root on Repair PDF
- **THEN** it is turned away before the job with the shared too-many-parts words and no Repair link, as on every tool, since a repair would have to change what its pages inherit

#### Scenario: A listing qpdf could not write

- **WHEN** qpdf counts a file's pages at reading but writes no listing of it
- **THEN** Repair PDF reads it the repair way, and never asks qpdf for the pages it will write

#### Scenario: Nodes and arrays listed twice

- **WHEN** a file whose root lists one node twice, or whose two nodes name one indirect `/Kids` array, is repaired
- **THEN** each page is kept once, on whichever route reads it, and the new file's tree passes the check

#### Scenario: A linearized file

- **WHEN** a linearized file whose linearization dictionary lies is repaired
- **THEN** the new file holds no linearization dictionary, and its pages are qpdf's

#### Scenario: Many repeated listings

- **WHEN** a file lists one page object more than 1,000 times beyond its distinct pages
- **THEN** Repair PDF turns it away before the job with the shared too-many-parts words (tool-page) and no Repair link, as every tool does, never its own "No pages could be found" words, and qpdf copies no page

#### Scenario: Many repeated listings beside another fault

- **WHEN** a file lists one page object 1,002 times and also has a lying `/Parent` on page 1, or separately a wrong `/Count` on an earlier node, or separately has the repeats below a node written inside its parent's `/Kids`, or below a node written in place inside another
- **THEN** Repair PDF turns it away before the job with the shared too-many-parts words, and the step that asks qpdf for the pages it will write is never run

### Requirement: Repair's result passes the page-tree check

Before a file is given, its page tree SHALL pass the shared check on the qpdf instance that runs the final `qpdf --check`; a result that fails SHALL not be given, and the job SHALL say the file is too damaged. A result too large inside to check or list within the reading's bounds SHALL not be given either, with the shared words for a new file far larger than expected, never "too damaged". (SPEC.md: Definition of done, Each tool)

#### Scenario: Every result passes the check

- **WHEN** Repair runs on every fixture, the 36 damaged kinds and every crafted page-tree shape in the unit tests
- **THEN** every file it gives passes the shared check, and every file it gave before this change whose tree passed is given byte for byte as before (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: Same requests and instances

- **WHEN** Repair reads and repairs a lying file and a sound file
- **THEN** each makes the qpdf instances it made before this change for a file qpdf reads, and the site's own files fetched are the same for both

#### Scenario: Large files

- **WHEN** Repair reads and repairs the 110 MB damaged file and the 120,000-page file
- **THEN** the peak memory in Node and Chromium stays within the shared ceilings, as recorded in the design
