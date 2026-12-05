## MODIFIED Requirements

### Requirement: Fields this tool cannot draw as a reader shows them

When qpdf would draw fields itself, every widget it would draw SHALL be judged as qpdf reads it, up the widget's own `/Parent` chain, and the file SHALL be turned away before the job, with the tool's notice, if any cannot be drawn as a reader shows it, or the form is drawn by XFA alone. Each widget's font SHALL be judged where qpdf takes it when it draws: from the widget's own drawing's font list first, and from the form's font list (`/AcroForm /DR`) only when the drawing has none of that name; an entry in the drawing's list that is there but is not a font SHALL count as a font that cannot draw. The engine SHALL judge again before writing. (CLAUDE.md: Owner decisions, 28 Nov 2026; SPEC.md: What we are building, rule 4)

#### Scenario: What cannot be drawn

- **WHEN** a widget qpdf would draw is a password field; holds a character outside the shared standard-font set or its font's encoding, in its value or any `/Opt` entry; has several lines, centring, right alignment or a comb; holds rich text or a script format; has a `/DA` that is not numbers, one font and size, and one grey, RGB or CMYK colour, or is over 256 bytes; names a font that neither its own drawing nor the form holds, or one not simple with a standard encoding; holds text that is not decoded exactly as qpdf decodes it; has an `/Ff` that is not a whole number from 0 to 4,294,967,295; is not reachable from `/Fields`, or has a looping or too-deep `/Parent` chain; or is a check box or radio button that is on with no drawing
- **THEN** the file is turned away, and no new file ever holds `?` in place of a field's letters or a password field's value

#### Scenario: A font only in the field's own drawing

- **WHEN** a form asks readers to draw its fields, and a text field holding `it's` names `/Helv`, which only the field's own drawing lists, as Helvetica with WinAnsi encoding (the form's font list has no `/Helv`)
- **THEN** the file is not turned away, and the new file draws `it's` in that font, found as typed by searching

#### Scenario: The drawing's font differs from the form's

- **WHEN** a form asks readers to draw its fields, the form's font list names `/Helv` as Helvetica with WinAnsi encoding, and a text field's own drawing names `/Helv` as Symbol (holding `abc`), or as Helvetica with no encoding (holding `it's`)
- **THEN** each file is turned away at read time and the job refuses it, so no new file shows `αβχ` or a curly quote in place of what the field holds

#### Scenario: An entry that is not a font

- **WHEN** a form asks readers to draw its fields, the form's font list names `/Helv` as Helvetica with WinAnsi encoding, and a text field's own drawing lists `/Helv` as a number or a stream
- **THEN** the file is turned away; but where the drawing lists `/Helv` as `null` or as a reference to an object the file lacks, the form's Helvetica is judged, as qpdf then takes it

#### Scenario: Fields whose fonts are only in the form's list

- **WHEN** a form asks readers to draw its fields and its text fields have no drawing of their own, their fonts in the form's font list
- **THEN** each field is judged with the form's font exactly as before this change

#### Scenario: Letters in other scripts

- **WHEN** a visitor chooses `flatten-cannot-draw.pdf`, a form that asks readers to draw its fields and holds Hindi, Telugu, Arabic and Chinese values
- **THEN** the file's row says "Cannot be flattened by this tool", and the page says "flatten-cannot-draw.pdf cannot be flattened by this tool." with the tool's advice (fields it cannot draw yet, too many comments on a page, or a file too large to check) and "Choose another file", and shows no main button

#### Scenario: A file too large to check

- **WHEN** a visitor chooses `compress-json-bomb.pdf`, whose dictionaries pass the shared 64 MB cap
- **THEN** it is turned away with the same row words, heading and advice, none of which claims the file has fields or comments

#### Scenario: Settings read through the widget's own parent

- **WHEN** a widget sits in field A's `/Kids` but its `/Parent` is field B, a password field holding `SECRETPWKIDS`; or `/Fields` is empty and an orphan text widget is a password field holding `SECRETORPHAN`
- **THEN** each file is turned away at read time and the job refuses it, and neither string is ever drawn

#### Scenario: Fields that already carry their drawing

- **WHEN** a form that does not ask readers to draw its fields holds a Hindi value in a field whose own drawing shows it
- **THEN** the file is not turned away, and the field's own drawing is drawn as it is

#### Scenario: Forms that do not ask for drawing

- **WHEN** a form does not ask readers to draw its fields and every field carries its own drawing, its font listed only in that drawing, as `form.pdf`, `tagged.pdf` and `flatten-kinds.pdf` are
- **THEN** no font is judged, the file is not turned away for its fonts, and each field's own drawing is flattened as it is

### Requirement: Bounded work on hostile files

The read and the job SHALL take time and memory proportional to the file: dictionaries read within the shared caps, walks linear with shared parts visited once, field text work, the resources qpdf copies (deeply) for each flattened widget and onto each page, and every update's size bounded and estimated before it is built. Past a bound the file SHALL be turned away before the job, or the job SHALL stop with the shared sentence for that limit. (SPEC.md: Definition of done, Each tool; Privacy, limits and security)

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

- **WHEN** fields are drawn and the redrawn fields' existing drawings, measured as qpdf decodes them under a cap whenever their guessed size would pass the 32 MiB text work, pass it, or one uses a filter the plain copy leaves
- **THEN** the file is turned away before qpdf flattens it

#### Scenario: Ordinary field drawings

- **WHEN** a form asking readers to draw its 600 one-line fields has an ordinary compressed drawing for each
- **THEN** the drawings are measured, and the file is flattened

#### Scenario: Many field drawings measured

- **WHEN** a form asks readers to draw 100,000 widget entries, each with its own compressed drawing, or 20 pages of 1,000 such fields
- **THEN** every drawing is measured in one qpdf call, judging the first in well under a minute, and reading and flattening the second takes time that grows with the file, not its square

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

