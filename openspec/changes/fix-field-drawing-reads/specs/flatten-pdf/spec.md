## MODIFIED Requirements

### Requirement: Bounded work on hostile files

The read and the job SHALL take time and memory proportional to the file: walks linear, shared parts visited once, and field text work, qpdf's resource copies and every update's size bounded before they are made. Field drawings that are measured SHALL be unpacked by the site's own decoder from their raw data, every byte counted against the 32 MiB text work as it is made, never by qpdf. Past a bound the file SHALL be turned away before the job, or the job SHALL stop with the shared sentence for that limit. (SPEC.md: Definition of done, Each tool; Privacy, limits and security)

#### Scenario: The annotation bounds

- **WHEN** more than 1,000 `/Annots` entries would be left on one page for the flattening, or more than 100,000 in all, or more than 100,000 set-aside entries in all, counting every entry including repeats, popups and entries that are not dictionaries
- **THEN** the file is turned away before the job, the count stopping as soon as a bound is passed

#### Scenario: One annotation listed many times

- **WHEN** a 30 KB file lists one drawn square 5,000 times on one page
- **THEN** it is turned away within the time of reading the file, and qpdf is never asked to flatten it

#### Scenario: One list shared by many pages

- **WHEN** 120,000 pages share one list of 500 links
- **THEN** the set-aside total is passed and the file is turned away before any update is built

#### Scenario: Resource names on flattened pages

- **WHEN** the flattened pages' resource names add up to more than 1,000,000 (a shared dictionary counted on every page), or their entries times names, plus their widget entries times the names in `/AcroForm /DR`, to more than 20,000,000
- **THEN** the file is turned away before the job, the names of each dictionary counted once

#### Scenario: Radio groups walked when fields are drawn

- **WHEN** fields are drawn and the widget entries' radio-group kids add up to more than 20,000,000
- **THEN** the file is turned away before the job

#### Scenario: A field drawing that unpacks to a bomb

- **WHEN** fields are drawn and the redrawn fields' existing drawings, measured whenever their guessed size would pass the 32 MiB text work, pass it, or one uses a filter the plain copy leaves, or one cannot be unpacked with certainty (its data ends early, it has an `/F` key, or it is not zlib data)
- **THEN** the file is turned away before qpdf flattens it

#### Scenario: Drawings with predictor parameters are always measured

- **WHEN** fields are drawn and a redrawn field's lone Flate drawing has `/DecodeParms`, whatever its guessed size: a PNG predictor (`/Predictor 12`), a TIFF predictor (`/Predictor 2`), or a predictor asking for rows of 500,000,000 columns
- **THEN** it is measured by the site's own decoder before qpdf flattens; the first two are flattened as before, with the same bytes; the third is turned away at read time within about 150 MB of the test's own memory, and qpdf is never asked to flatten it (on the earlier build the 1.2 KB file planned to flatten and the job peaked at 1.92 GB, then qpdf failed)

#### Scenario: A 1 GiB drawing measured

- **WHEN** a one-page form asking readers to draw its fields has a field with a value whose drawing unpacks to 1 GiB (a 1 MB file)
- **THEN** the drawing is unpacked only until it passes the 32 MiB text work, the file is turned away at read time in well under a second in Node with no more than about 100 MB above the test's own memory, qpdf is never asked to unpack the drawing, and one qpdf is started to judge the file, as for any other (on the earlier build the read took 1.8 s at a 1.16 GB peak)

#### Scenario: Measured sizes as before

- **WHEN** every widget and comment drawing of every fixture and of the five real forms of the design's measurements is measured
- **THEN** each size is the one qpdf gave before, and every read outcome and flattened file is the same as on the earlier build, the trailer `/ID` included with the clock fixed

#### Scenario: Ordinary field drawings

- **WHEN** a form asking readers to draw its 600 one-line fields has an ordinary compressed drawing for each
- **THEN** the drawings are measured, and the file is flattened

#### Scenario: Many field drawings measured

- **WHEN** a form asks readers to draw 100,000 widget entries, each with its own compressed drawing, or 20 pages of 1,000 such fields
- **THEN** every drawing's raw data is read in one qpdf call and unpacked in the tool's worker, judging the first in well under a minute (measured as built: 6.4 to 6.6 s for 80,000 drawings, against 4.4 s when qpdf unpacked them), and reading and flattening the second takes time that grows with the file, not its square

#### Scenario: One drawing redrawn for many fields

- **WHEN** fields are drawn and more than 50 widget entries, counted on every page that lists them, have their fields redrawn over one shared drawing
- **THEN** the file is turned away before the job (qpdf's WebAssembly fails at job time from about 200)

#### Scenario: Field text work

- **WHEN** a list box with 100,000 `/Opt` entries is shared by 1,000 widgets, or a 100 KB `/DA` by 1,000 widgets, or a long value by 100,000 widgets
- **THEN** the `/Opt` total of 1,000,000, the 256-byte `/DA` limit or the 32 MiB text-work limit is passed and the file is turned away before the job

#### Scenario: A result past its size budget

- **WHEN** a crafted file's flattened result would pass its size budget
- **THEN** the job stops with the shared output-limit sentence and no file

#### Scenario: One font list shared by many field drawings

- **WHEN** 1,000 text widgets' drawings share one font list of 30,000 entries, the form's own font list naming the field font, whether or not fields are drawn, whether the drawings' resources are shared or each their own, and whether the shared list also holds the field font
- **THEN** the copies qpdf would make of that list, counted for every widget entry and once more for each field qpdf draws with a font from the form's list, pass the bound and the file is turned away at read time in about a second, with the tool's existing notice ("<name> cannot be flattened by this tool."), and qpdf is never asked to flatten it (on `main` this file ran 15 to 25 s and 1.4 to 2.2 GB, then failed)

#### Scenario: One resources list shared by many field drawings

- **WHEN** 1,000 text widgets' drawings share one resources list of 30,000 entries holding no fonts, the form's own font list naming the field font, whether or not fields are drawn
- **THEN** the copies qpdf would make of that list, counted for every widget entry and once more for each field qpdf draws with a font from the form's list, pass the bound and the file is turned away at read time in about a second, with the tool's existing notice, and qpdf is never asked to flatten it (on `main` this file ran 10 to 10.5 s at 2.2 GB, then failed)

#### Scenario: Comments sharing a font list

- **WHEN** 1,000 drawn square comments' drawings share one font list of 30,000 entries, with no form field
- **THEN** nothing is counted for them, as qpdf copies the form's resources only into field drawings, and the file is flattened

#### Scenario: The form's own resources copied into every field drawing

- **WHEN** 1,000 text widgets' drawings have empty resources and the form's resource list (`/AcroForm /DR`) holds a font list of 1,000 entries, a `/ProcSet` of 100,000 names, a direct array of 100,000 items or a string of 1 MB; or 1,000 text widgets with values and no normal drawing (no `/AP`, an empty `/AP`, or an `/AP` holding only a down drawing) are drawn by qpdf with a form font list of 1,000 entries
- **THEN** what qpdf would copy from the form's list into each drawing, the drawing it makes for a widget with none included, is counted for every widget entry, passes the bound, and the file is turned away at read time in about a second, with the tool's existing notice, and qpdf is never asked to flatten it (on `main` these files ran up to about 12 s, or failed at about 2 GB)

#### Scenario: Deep copies of the resources

- **WHEN** 1,000 text widgets' drawings share an indirect resources list holding a 100,000-item array, or the form's resource list holds, in a type the drawings lack or in its font list, a dictionary or nested arrays around a 100,000-item array, a 1,000,000-byte name or a 1,000,000-digit number
- **THEN** each copy qpdf makes is counted at its full size, every value nested inside it down to the next separate object, names and numbers by their bytes, the bound is passed and the file is turned away at read time in about a second, with the tool's existing notice, and qpdf is never asked to flatten it (on the earlier build these files planned to flatten, then reached 1.3 to 2.4 GB)

#### Scenario: Page resources copied onto every page

- **WHEN** 2,000 pages share one resource list, or inherit one from the page tree, whose font list holds 2,000 entries, and one page has a drawn comment
- **THEN** the copies qpdf would make of that list on every page after the first are counted, beyond a small allowance a page, the page-copy bound is passed and the file is turned away at read time, with the tool's existing notice

#### Scenario: Page resources that are not a list, and shared object lists

- **WHEN** 1,000 pages share, or inherit, a page resource entry that is an array of 100,000 items or a long string; or 1,000 pages with a drawn comment or a field each name one shared object list holding a 100,000-item array, through their own resources, shared or inherited ones
- **THEN** each copy qpdf would make on every page after the first is counted, beyond a small allowance a copy, the page-copy bound is passed and the file is turned away at read time, with the tool's existing notice

#### Scenario: Page resources inherited through a very deep page tree

- **WHEN** 1,000 pages inherit, from a page-tree node more than 64 levels above them, a resource entry that is an array of 100,000 items, or a resource list whose object list is shared by reference
- **THEN** the file is turned away at read time in about a second, with the tool's existing notice, as its copies cannot be counted within the depth the tool reads, and qpdf is never asked to flatten it; the same files 63 levels deep are counted as any other

#### Scenario: A long name in the form's resource list

- **WHEN** the form's resource list holds a type whose name is 1,000,000 bytes long, beside 1,000 field drawings
- **THEN** the name is counted by its bytes for every drawing it would be copied into, the bound is passed and the file is turned away at read time

#### Scenario: Ordinary forms and their font lists

- **WHEN** a form's field drawings each hold the few resources they use, as the fixtures and the measured real forms do (at most 459 counted in a whole file, and no page resources copied)
- **THEN** the copy count stays far below the bound and the file is judged as before

### Requirement: Which requests can differ

Which site files the page fetches SHALL depend on the tool only: the read set (qpdf and `fflate`) and the draw set after every pick, and the job set (qpdf and `fflate`) in every job, whether or not any drawing is measured. The differences in the qpdf instance count, at read time and in the job, and that starting a job shows the file was not turned away, SHALL be named. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The uniform-requests test

- **WHEN** `uniform-requests.spec.ts` runs `/flatten-pdf` with `form.pdf`, `flatten-kinds.pdf`, `text.pdf` (no new file), `flatten-cannot-draw.pdf` (turned away), `damaged-xref.pdf`, `password.pdf` and a form asking for its fields to be drawn whose field drawing unpacks to 1 GiB (built in the test, turned away by measuring) (no real file is read as ready and then fails in the job, as the read runs the job's own plan)
- **THEN** each phase fetches the same set of files for every input, apart from the named instance count

#### Scenario: The differences are named

- **WHEN** the pull request is opened and the Privacy draft is built
- **THEN** both say that the qpdf instance count can tell whether a file was damaged, waiting for a password or too large to check at read time, and whether it had anything to flatten in the job, that it does not follow how many fields or comments the file has, and that starting a job tells GitHub the file was not turned away

#### Scenario: One qpdf to judge every file

- **WHEN** a file is judged, at read time or in the job, whether its fields' drawings are measured or not, and whether it is flattened, has nothing to flatten or is turned away
- **THEN** exactly one qpdf is started to judge it, every drawing that needs measuring has its raw data read in one call, and `fflate` and the shared decoder's file were fetched before the file was read, whether or not anything is measured
