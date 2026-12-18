## ADDED Requirements

### Requirement: Streams qpdf packs again are counted at reading

Every tool that reads PDFs SHALL, after the filter check, count the weighted work qpdf's default write would spend unpacking the counted streams, and the catalog's metadata, and SHALL turn the file away as too large inside to check, with no Repair link and before any job, when either passes its budget. No qpdf instance, request or page word SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles, Too large; CLAUDE.md entries 66, 67)

#### Scenario: A one-step Flate array

- **WHEN** a tool reads a file of about 300 KB whose page drawing is `/Filter [/FlateDecode]` over 256 MiB of zeros
- **THEN** the reading outcome is unsupported, too large inside to check; no job starts; and qpdf never writes the file

#### Scenario: Chains, LZW, predictors and a crypt step

- **WHEN** a tool reads a file whose stream is `[/ASCIIHexDecode /FlateDecode]`, `[/FlateDecode /ASCII85Decode]`, LZW with clear codes, `[/FlateDecode]` with `/Predictor 2` at 1 bit, or, in a protected file opened with its password, `[/Crypt /FlateDecode]`, each past the budget
- **THEN** each reading outcome is unsupported, too large inside to check

#### Scenario: Large metadata

- **WHEN** a tool reads a file of about 500 KB whose catalog `/Metadata` is `/FlateDecode` over 512 MiB, plain or encrypted
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf never writes the file

#### Scenario: Within the budget

- **WHEN** a tool reads a file whose counted streams fall within the budget, then any engine runs on it
- **THEN** the reading is ready, and the job gives the outcome it gave before this change

#### Scenario: Scans and real producers

- **WHEN** every tool reads a mostly white 1-bit scan and a grey scan stored as `[/FlateDecode]`, a ReportLab-shaped file with `[/ASCII85Decode /FlateDecode]` streams, and the 110 MB file rewritten with `[/FlateDecode]` arrays
- **THEN** each reads as ready, within the qpdf instance's growth budget
- **AND** a clean scan whose PNG predictor sits inside a Flate array may still be turned away as too many parts, as the predictor's weight counts it

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every reading outcome and page count is what it was before this change, and every output is byte for byte what it was, apart from the trailer `/ID`

#### Scenario: No raw data read when the dictionaries settle it

- **WHEN** a tool reads a file whose listing finished cleanly and whose counted streams' dictionary bound is within the budget
- **THEN** no stream data is read for the count

#### Scenario: On the page

- **WHEN** a visitor picks the one-step Flate array file on Rotate PDF in Chromium and in Firefox, then an ordinary file in its place
- **THEN** the crafted file shows the shared too-many-parts notice with no Repair link; the ordinary file reads as ready; and no request carries either file, its name or a password

### Requirement: Streams that overlap are turned away at reading

Every tool that reads PDFs SHALL, before any stream data is read, add up the stated `/Length` of every stream in the listing, counted or not, and SHALL turn the file away as too large inside to check, with no Repair link, when the total passes the file's size plus 4 KiB, or when a length is not a whole number. Repair PDF SHALL do the same on qpdf's view in its job. (SPEC.md: Privacy, limits and security; stage 2 security review)

#### Scenario: Objects placed inside one another

- **WHEN** a tool reads a file whose cross-reference table places hundreds of stream objects each inside the previous one's data, every `/Length` right, plain Flate, unfiltered or ASCIIHex
- **THEN** the reading outcome is unsupported, too large inside to check, before any raw read and within a same-run reference bound, and Repair PDF's job stops before any check or rewrite

#### Scenario: The edge

- **WHEN** a file's stated lengths pass its size by exactly 4 KiB, and another's by one byte more
- **THEN** the first reads as ready and the second is turned away

### Requirement: Which streams count, and the budgets

The counted streams SHALL be exactly those a pin test finds qpdf's default write unpacks, and the catalog's metadata whenever its filter holds a counted step. Work SHALL be each step's output weighted 32 for predictors and 3 for ASCII85, plus 4 KiB a stream, against 32 MiB plus 64 times the file's size; the metadata against 16 MiB plus the file's size. A failed step SHALL count its output plus 1,032 times the raw bytes left. (SPEC.md: Privacy, limits and security)

#### Scenario: The dictionary bound

- **WHEN** the counted streams are found
- **THEN** each is first bounded as its raw length times its steps' largest ratios (Flate 1,032, LZW 4,096, ASCII85 4, ASCIIHex 1/2) with the weights, and raw data is read only when the listing finished cleanly and a bound passes its budget

#### Scenario: Counting by our own code

- **WHEN** raw data is read for the count
- **THEN** it is read on the reading's own qpdf after the listing is let go, under that instance's growth budget, largest bound first, through every step in turn, and the count stops once it passes the budget or the rest is known to fit

#### Scenario: The set matches qpdf

- **WHEN** the pin test writes each tested shape with `plainCopy`'s arguments
- **THEN** a shape counts exactly when qpdf's output holds it unpacked

#### Scenario: Counters match qpdf

- **WHEN** the LZW, ASCII85 and ASCIIHex counters and the decompressor failure rule are run on random and crafted data beside qpdf
- **THEN** the count is never below the bytes qpdf unpacks

### Requirement: Repair PDF counts what qpdf would pack again

Repair PDF SHALL run the re-pack count on qpdf's own view in its job, before qpdf checks or rewrites the file, and on what pdf-lib read from a file qpdf cannot list, before pdf-lib's bytes reach qpdf, as the filter check does. Past a budget, the reading SHALL be unsupported and the job SHALL stop as too damaged. (SPEC.md: Privacy, limits and security)

#### Scenario: A damaged file with a Flate array

- **WHEN** Repair PDF reads, or is given in a job, a damaged copy of the one-step Flate array file that qpdf cannot read
- **THEN** the reading outcome is unsupported, too large inside to check, and the job stops as too damaged, each within a same-run reference bound, with no qpdf write of pdf-lib's bytes

### Requirement: Merge PDF's unpacking is bounded across files

Merge PDF's write SHALL spend at most the sum, over its files, of each file's budgets, so its work is linear in the files' total size plus 32 MiB per file. (SPEC.md: Privacy, limits and security)

#### Scenario: Many crafted files

- **WHEN** Merge PDF is given 20 files each holding Flate arrays just within its budget
- **THEN** each reads as ready, and the job takes at most 20 times one file's job, plus a same-run reference margin
