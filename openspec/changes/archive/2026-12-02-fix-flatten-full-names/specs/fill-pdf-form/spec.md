## MODIFIED Requirements

### Requirement: Bounded work on hostile files

Before qpdf draws anything, the engine SHALL count each bound and stop at the first passed: 100,000 box entries in all; 1 MiB of full field names, as qpdf builds one for every field; 2,000 fields listed; 500 choices in one field and 20,000 in all; 1,000 box entries for one field; a `/DA` of 256 bytes; a current value within its field's limit; 32 MiB of field text and drawings to redraw, counted per box entry. (SPEC.md: Privacy, limits and security; Definition of done, 100 ms)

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
