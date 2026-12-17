## MODIFIED Requirements

### Requirement: How a file is repaired

A file qpdf can read SHALL be written again by qpdf; any other SHALL be read object by object from its start, ignoring its cross-reference table, then written by qpdf. When its dictionaries fit the shared listing cap, broken page parts SHALL be removed and damaged streams kept within budget or emptied, as the scenarios say. The file SHALL pass qpdf's structural check, which unpacks no stream, or not be given. (SPEC.md: Architecture; Definition of done, with this change's departures 2 and 5; CLAUDE.md: Owner decisions, 28 Nov 2026; entry 66)

#### Scenario: The damaged kinds measured for this change

- **WHEN** the engine repairs each of the 36 damaged files the unit tests make from `text.pdf`, `rich.pdf` and `pages-500.pdf` (wrong cross-reference offsets, a wrong or missing `startxref`, a missing table, trailer, tail or `/Root`, files cut off in four places, junk or inserted bytes, a missing header, a wrong or missing stream `/Length`, damaged compressed, object and cross-reference streams, a broken page dictionary, a missing `endobj`, a page tree pointing to a missing object, every line ending changed to CR LF, 4 KB zeroed, a wrong `/Prev`)
- **THEN** every result (none past the listing cap) passes `qpdf --check`, holds at least the pages, page text, bookmarks, link and attachment recorded for that file in the fixtures README, which are at least what desktop qpdf 12.4.2 recovered when this change was planned, and has as many pages as the page said before the job

#### Scenario: A file qpdf reads with warnings

- **WHEN** the engine repairs `warning.pdf`
- **THEN** the result is qpdf's own rewrite: 3 pages, no warning from `qpdf --check`, and the same page contents as the input

#### Scenario: A damaged compressed stream

- **WHEN** a page's compressed drawing stream has bytes changed part way through
- **THEN** the page keeps the drawing that unpacks before the damage, the other pages are unchanged, and the result passes `qpdf --check`

#### Scenario: A damaged stream in another filter

- **WHEN** a stream in a filter other than Flate that the engine's own capped decoders read (as drawing streams are read) cannot be read to its end
- **THEN** the stream is emptied, and the result passes `qpdf --check`

#### Scenario: Damaged pictures past the budget for kept bytes

- **WHEN** a file holds 33 Flate pictures each unpacking to 60 MiB, every one cut short, read on either route
- **THEN** the recovered bytes kept over the job stay within `min(256 MiB, 2 × the plain copy + 16 MiB)`, the pictures past it are emptied, the result passes `qpdf --check`, and memory stays within its bound

#### Scenario: Dictionaries past the listing cap

- **WHEN** a file's JSON of dictionaries passes the shared listing cap (64 MB, about 400,000 objects)
- **THEN** the file is written as it was read, with no sweep; when the result passes qpdf's structural check it is given, otherwise the job says the file is too damaged; a damaged stream in it is kept as it was, as nothing judged it

#### Scenario: A page whose drawing is missing

- **WHEN** a file is cut off so that a page's drawing stream is gone but the page itself was found
- **THEN** that page is kept as a blank page of its size, and the result passes `qpdf --check`

#### Scenario: A page with too much drawing

- **WHEN** a page's drawing instructions unpack past 64 MiB
- **THEN** the job stops with "Page N has too much drawing on it to repair here. Delete that page, or split the file, and repair the rest.", naming the page

### Requirement: A file with nothing to repair

When qpdf's structural check of the file finishes with exit 0 and prints nothing, the file starts with `%PDF-` and ends with `%%EOF`, its page tree passes the shared check, any fast web view dictionary agrees with it (page count, first page, file length), its plain copy is written with no warning and the sweep changes nothing, no new file SHALL be made, and the page SHALL say "This file has no damage this tool can find." with "No new file was made. You can use your file as it is. If it does not open in one program, try opening it in another." This is found only after the main button. (CLAUDE.md: owner question 4 of `add-repair-pdf`; entry 66)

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

#### Scenario: A sound file whose fast web view names other pages

- **WHEN** a visitor repairs a file qpdf reads cleanly whose linearization dictionary names a first page or a page count the page tree does not hold
- **THEN** a new file is made, written without fast web view, and the page never says it has no damage

#### Scenario: A sound file with a drawing past the sweep's page cap

- **WHEN** a visitor repairs a file qpdf reads cleanly, one of whose pages has a drawing that unpacks past 64 MiB
- **THEN** the job stops with "Page N has too much drawing on it to repair here. Delete that page, or split the file, and repair the rest.", naming the page, as every readable file is swept

### Requirement: Repair's result passes the page-tree check

Before a file is given, its page tree SHALL pass the shared check on the qpdf instance that runs the final structural check; a result that fails SHALL not be given, and the job SHALL say the file is too damaged. A result too large inside to check or list within the reading's bounds SHALL not be given either, with the shared words for a new file far larger than expected, never "too damaged". (SPEC.md: Definition of done, Each tool)

#### Scenario: Every result passes the check

- **WHEN** Repair runs on every fixture, the 36 damaged kinds and every crafted page-tree shape in the unit tests
- **THEN** every file it gives passes the shared check and `qpdf --check` (a file past the listing cap that keeps a damaged stream passes the structural check only), and every file it gave before this change is given byte for byte as before (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: Same requests and instances

- **WHEN** Repair reads and repairs a lying file and a sound file
- **THEN** the site's own files fetched are the same for both, and a sound file makes the qpdf instances of a repair (the plain copy, the sweep and the final write) before it says there is nothing to repair, so the count does not tell whether the sweep changed anything

#### Scenario: Large files

- **WHEN** Repair reads and repairs the 110 MB damaged file and the 120,000-page file
- **THEN** the peak memory in Node and Chromium stays within the shared ceilings, as recorded in the design
