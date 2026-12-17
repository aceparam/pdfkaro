## MODIFIED Requirements

### Requirement: A file with nothing to repair

When qpdf's structural check of the file finishes with exit 0 and prints nothing, the file starts with `%PDF-` and ends with `%%EOF`, its page tree passes the shared check, its plain copy is written with no warning and the sweep changes nothing, no new file SHALL be made, and the page SHALL say "This file has no damage this tool can find." with "No new file was made. You can use your file as it is. If it does not open in one program, try opening it in another." This is found only after the main button. (CLAUDE.md: owner question 4 of `add-repair-pdf`; entry 66)

#### Scenario: A sound file

- **WHEN** a visitor repairs `text.pdf`
- **THEN** the page says "This file has no damage this tool can find." with the advice, shows no Download button, and offers "Start again"

#### Scenario: A sound file with junk before its header

- **WHEN** a visitor repairs a copy of `text.pdf` with 250 bytes of junk before `%PDF-`
- **THEN** a new file is made, starting with `%PDF-`, with the same 3 pages

#### Scenario: A file whose only fault is its page tree

- **WHEN** a visitor repairs `page-tree-lies.pdf`, which `qpdf --check` passes
- **THEN** a new file is made; the page does not say there is no damage

#### Scenario: A file whose only fault is a stream's data

- **WHEN** a visitor repairs a copy of `text.pdf` whose one page's Flate drawing is cut short
- **THEN** a new file is made with the drawing that unpacks before the damage, and the page does not say there is no damage

#### Scenario: A file whose only fault is a corrupt JPG

- **WHEN** a visitor repairs a sound file whose one picture holds corrupt JPG data
- **THEN** the page says there is no damage this tool can find, as qpdf's structural check and the sweep do not decode JPGs

### Requirement: Repair's result passes the page-tree check

Before a file is given, its page tree SHALL pass the shared check on the qpdf instance that runs the final structural check; a result that fails SHALL not be given, and the job SHALL say the file is too damaged. A result too large inside to check or list within the reading's bounds SHALL not be given either, with the shared words for a new file far larger than expected, never "too damaged". (SPEC.md: Definition of done, Each tool)

#### Scenario: Every result passes the check

- **WHEN** Repair runs on every fixture, the 36 damaged kinds and every crafted page-tree shape in the unit tests
- **THEN** every file it gives passes the shared check and `qpdf --check`, and every file it gave before this change is given byte for byte as before (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: Same requests and instances

- **WHEN** Repair reads and repairs a lying file and a sound file
- **THEN** the site's own files fetched are the same for both, and a sound file makes the qpdf instances of a repair (the plain copy, the sweep and the final write) before it says there is nothing to repair, so the count does not tell whether the sweep changed anything

#### Scenario: Large files

- **WHEN** Repair reads and repairs the 110 MB damaged file and the 120,000-page file
- **THEN** the peak memory in Node and Chromium stays within the shared ceilings, as recorded in the design
