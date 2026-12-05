## MODIFIED Requirements

### Requirement: Bounded work on hostile files

Before qpdf draws anything, the engine SHALL count each bound and stop at the first passed: 100,000 box entries in all; 1 MiB of full field names, as qpdf builds one for every field; 2,000 fields listed; 500 choices in one field and 20,000 in all; 1,000 box entries for one field; a `/DA` of 256 bytes; a current value within its field's limit; 32 MiB of field text and drawings to redraw, counted per box entry; and the copies qpdf makes of a shared font list or resources for each changed box it draws with a font found only in the form's own font list. Field drawings SHALL be unpacked by the site's own decoder from their raw data, every byte counted against the 32 MiB as it is made, never by qpdf; each drawing SHALL be judged by itself. (SPEC.md: Privacy, limits and security; Definition of done, 100 ms)

#### Scenario: Past a whole-file bound

- **WHEN** a crafted file has 100,001 box entries, or 2,001 fields to list
- **THEN** it is turned away when read, in time proportional to its size

#### Scenario: Long field names shared by many fields

- **WHEN** a crafted file's 2,000 fields share one parent whose name is 2 MB, 6 MB or 60 MB long
- **THEN** it is turned away when read (the count itself adds next to nothing; the read follows the file's size: 0.68 s for the 2.4 MB file, 13.5 s for the 63 MB one, measured in Node), with "This form is too large for this tool to check.", and no qpdf drawing call is made; the five real forms of the design's measurements are far below the bound

#### Scenario: A field tree too deep to count, or a looping chain

- **WHEN** a crafted file holds a `/Kids` tree that goes on more than 32 levels below `/Fields`, or a field whose `/Parent` chain is longer than 32, loops, or holds a `/Parent` given inline rather than as a reference, wherever it is entered
- **THEN** it is turned away when read as too large to check, with no qpdf drawing call, as the names qpdf would build cannot be counted

#### Scenario: Past a field's bound

- **WHEN** a field has 501 choices, 1,001 box entries, a 257-byte `/DA`, a current value longer than its limit, or a drawing that unpacks past 32 MiB
- **THEN** that field is listed as left as it is, and the rest of the form can be filled

#### Scenario: Many entries over one drawing

- **WHEN** five fields of forty box entries each share one drawing and all five are changed
- **THEN** each changed box is drawn once on its own copy, the text work is counted per box drawn, and the job gives the file or stops with the shared output-limit sentence

#### Scenario: One box listed many times

- **WHEN** one changed box is listed 300 times on its page's list of boxes, or on several pages
- **THEN** it is drawn once, every listing in the new file shows the answer once, and the job gives the file

#### Scenario: Answers past the text work

- **WHEN** a job's changed fields would make qpdf redraw more than 32 MiB of text and drawings
- **THEN** the job stops before writing with the shared output-limit sentence and no file

#### Scenario: Deep and looping trees

- **WHEN** a box is not reached from the form's field list
- **THEN** that field is listed as left as it is; a chain that loops or is more than 32 deep turns the whole file away, as the scenario "A field tree too deep to count, or a looping chain" says

#### Scenario: A field drawing that unpacks to a bomb

- **WHEN** a one-page form's text field has a drawing that unpacks to 1 GiB (a 1 MB file), beside an ordinary text field
- **THEN** the drawing is unpacked only until it passes the 32 MiB text work, the field is listed as left as it is and the other field can be filled; the read and a job filling the other field each finish in well under a second in Node with no more than about 100 MB above the test's own memory, qpdf is never asked to unpack the drawing, and qpdf starts as many instances as for any other form (on the earlier build the read took 1.9 s at a 1.16 GB peak and the job 3.4 s at 1.24 GB)

#### Scenario: Drawings unpacked as before

- **WHEN** every fixture and the five real forms of the design's measurements are read and the first field that can be filled is filled
- **THEN** every drawing comes out byte for byte as qpdf unpacked it before, and every listed field, reason and new file is the same as on the earlier build, the trailer `/ID` included with the clock fixed

#### Scenario: A damaged drawing beside good ones

- **WHEN** a form holds one drawing whose data qpdf cannot unpack at all (raw deflate with no header), one whose Flate data ends early, and one with an `/F` key, beside fields with ordinary drawings
- **THEN** those three fields are listed as left as they are and every other field can be filled (on the earlier build the first drawing left every field with a drawing, and the second and third were filled from what qpdf read)

#### Scenario: A drawing whose predictor asks for huge rows

- **WHEN** a field's drawing is Flate with `/DecodeParms << /Predictor 12 /Columns 500000000 >>`, beside an ordinary field
- **THEN** the drawing is not read, the field is listed as left as it is and the other field can be filled; the read and a job filling the other field each stay within about 150 MB of the test's own memory (on the earlier build the read peaked at 1.64 GB, and the read and job at 2.55 GB)

#### Scenario: Raw drawing data past the text work

- **WHEN** the drawings a form's fields need state more than 32 MiB of raw data together
- **THEN** every field with a drawing is listed as left as it is, as when their unpacked size passes the text work, qpdf is not asked for their data, and the same number of qpdf instances is started as for any other form

#### Scenario: Many changed boxes over one shared font list

- **WHEN** 1,000 changed boxes each have their own drawing, the drawings share one font list of 30,000 entries (given by reference, through shared resources or each drawing's own), and the field font is found only in the form's own font list; or 2,000 such boxes share a list of 100,000 entries
- **THEN** the copies qpdf would make of that list for each box are counted before qpdf is called, the copy bound is passed and the job stops with the shared output-limit sentence and no file, in time close to that of reading the file, qpdf is never asked to draw, and the job starts four qpdf instances, as any job refused before writing does (on the earlier build the first ran 14.9 s at 1.39 GB, then the output limit, and the second 32 s at 2.24 GB, then qpdf failed)

#### Scenario: A shared font list that holds the field font

- **WHEN** the same 1,000 boxes share a font list of 30,000 entries that also names the field font
- **THEN** nothing is counted, as qpdf draws with that entry and copies nothing, and the job gives the file as before

#### Scenario: Ordinary forms and qpdf's copies

- **WHEN** the fixtures and the five real forms are filled, every field that can be filled changed
- **THEN** the copy count is 0, as none of their boxes qpdf draws takes its font only from the form's own font list, and each gives the same file as before

### Requirement: Which requests can differ

Which site files the page fetches SHALL depend on the tool only: qpdf and `fflate` with the draw set after every pick, and qpdf and `fflate` in every job, whatever the file and whether its drawings are unpacked. The qpdf instance count at read time SHALL be the same for every file qpdf opens; every job that writes SHALL start the same number whatever was changed. The remaining differences SHALL be named. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The uniform-requests test

- **WHEN** `uniform-requests.spec.ts` runs `/fill-pdf-form` with `form.pdf`, `fill-kinds.pdf`, `text.pdf` (no fields), `fill-xfa.pdf`, an XFA-only form, a 2,001-field form, `damaged-xref.pdf`, `password.pdf`, a form whose field drawing unpacks to 1 GiB (with a job filling its other field) and a form of damaged and ordinary field drawings, the last two built in the test
- **THEN** each phase fetches the same set of files for every input, apart from the named instance count of a damaged file or one waiting for its password

#### Scenario: Instance counts

- **WHEN** a ready form, a file with no fields, an XFA-only form, a 2,001-field form, a file of 100,001 entries and a file past the reading limit are read, and jobs change only a check box or text boxes on several pages
- **THEN** each read starts five qpdf instances, each job that writes starts seven, and a job refused before writing starts four

#### Scenario: The differences are named

- **WHEN** the pull request is opened and the Privacy draft is built
- **THEN** both say that the qpdf instance count can tell whether a picked file was damaged or waiting for a password, that it does not follow how many fields the file has, and that starting a job tells GitHub the file had a field to fill and the visitor changed one

#### Scenario: The decoder is fetched for every file

- **WHEN** a form, a file with no fields, a damaged file, a file waiting for its password and a form whose drawing unpacks past the text work are picked
- **THEN** `fflate` and the shared decoder's file are fetched after each pick, before the file is read, and in every job, and no request depends on whether a drawing was unpacked
