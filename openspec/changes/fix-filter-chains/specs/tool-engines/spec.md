## ADDED Requirements

### Requirement: Streams qpdf would unpack without bound are turned away at reading

Every tool that reads PDFs SHALL check every stream dictionary in the reading's listing before the page-tree walk, and SHALL turn the file away as too large inside to check, with no Repair link and before any job, when a stream holds layered unpacking steps or a predictor row past the bound. No qpdf instance, request or page word SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles, Too large; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Two unpacking steps in one stream

- **WHEN** a tool reads a file of about 1 KB whose page drawing is `/Filter [/FlateDecode /FlateDecode]` over 256 MiB of zeros
- **THEN** the reading outcome is unsupported, too large inside to check; no job starts; and qpdf never writes the file or checks it

#### Scenario: A huge predictor row

- **WHEN** a tool reads a file of about 500 bytes whose stream has `/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 500000000 >>`
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf is asked only to count the pages and list the dictionaries

#### Scenario: Repair PDF

- **WHEN** Repair PDF reads either crafted file, or a file holding either stream beside a page tree that fails the check
- **THEN** the reading outcome is unsupported, too large inside to check, with no repair attempted

#### Scenario: Repair PDF on a file qpdf cannot list

- **WHEN** Repair PDF reads, or is given in a job, a damaged copy of either crafted file that qpdf cannot read, so pdf-lib reads it
- **THEN** the same rules are run on what pdf-lib read before its bytes reach qpdf: the reading outcome is unsupported, too large inside to check, and the job stops as too damaged, each within 5 s

#### Scenario: Repair PDF's job on a file the reading could not list

- **WHEN** Repair PDF's job is given a file holding either stream that qpdf counts but the reading could not list
- **THEN** qpdf's own view is listed and judged before qpdf checks or rewrites the file: the job stops as too damaged within 5 s, and qpdf is never asked to rewrite the file itself

#### Scenario: Repair PDF's job judges before its first check

- **WHEN** Repair PDF's job is given either crafted file straight, which qpdf reads whole
- **THEN** the job stops as too damaged with no `--check` and no rewrite asked of qpdf

#### Scenario: Jobs that read the file again

- **WHEN** the PDF to JPG and PNG or PDF to text engine is run on either crafted file without reading it first
- **THEN** the job stops with "The pages could not be read." before PDF.js opens the file

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every reading outcome and page count is what it was before this change, and every job gives the outcome it gave; Repair PDF's job changes only for a file the reading could not list, which no fixture is

#### Scenario: On the page

- **WHEN** a visitor picks the two-step crafted file on Compress PDF, a one-file tool, in Chromium and in Firefox, then an ordinary file in its place
- **THEN** the crafted file shows the shared too-many-parts notice with no Repair link and the main button stays unavailable; the ordinary file reads as ready and the main button becomes available; and no request carries either file, its name or a password

### Requirement: Which streams the filter check turns away

A stream SHALL be turned away when its `/Filter`, resolved, names two or more of `/FlateDecode`, `/LZWDecode`, `/RunLengthDecode`, `/Fl`, `/LZW`, `/RL`; or names one of `/FlateDecode`, `/LZWDecode`, `/Fl`, `/LZW` and any dictionary in its `/DecodeParms`, a dictionary or an array entry in any place, has a `/Predictor` of 2 or more whose row passes 4 MiB, or a predictor value that is not a whole number of at least 1. (SPEC.md: Privacy, limits and security)

#### Scenario: The row and its defaults

- **WHEN** a parameters dictionary with `/Predictor` 2 or more is read
- **THEN** its row is `Columns × Colors × BitsPerComponent / 8` rounded up, with 1, 1 and 8 for a missing value, and a row of 4,194,304 bytes or less (65,535 columns × 32 colours × 16 bits) passes

#### Scenario: Shapes qpdf applies loosely

- **WHEN** a lone filter name comes with a parameters array, a filter array comes with a parameters dictionary, a step's parameters sit at another place in the array, or a filter or parameter value is an indirect reference
- **THEN** each parameters dictionary is still judged, and each reference is followed as qpdf follows it: a loop, a missing object or a stream counts as null, and a chain of more than 32 references turns the file away

#### Scenario: What passes

- **WHEN** a stream has no filter, one unpacking step with or without other steps such as `/ASCII85Decode` or `/DCTDecode`, `/Predictor` 1 or none, `/DP` instead of `/DecodeParms`, or a filter value that is not a name or an array of names
- **THEN** the filter check does not turn the file away

#### Scenario: Bounded on hostile listings

- **WHEN** the listing holds many streams whose own references all lead to one shared filter or parameters array of hundreds of thousands of entries, or each stream behind a 32-long reference chain
- **THEN** the check takes time in line with the listing's size, each reference is followed once and each resolved array judged once, and no recursion is used

### Requirement: No file contents leave the page while filters are checked

The filter check SHALL run in the tool worker on the reading's listing; it SHALL send nothing, store nothing, log nothing and put nothing of the file in an error. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks the two-step crafted file and then a ready file on Compress PDF
- **THEN** no request carries the file, its name or a password, nothing is stored, and the worker's console is empty

## MODIFIED Requirements

### Requirement: A listing that must pass the cap is found before qpdf writes it

When the qpdf call before a reading's listing read the file with no warning and no password, the engine SHALL first work out a lower bound on the listing's size from the file's own bytes, and SHALL give the listing's too-large outcome at once, without asking qpdf for the listing, when the bound passes the limit. Otherwise the listing SHALL run as before. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 9 Dec 2026, "Build early estimate first")

#### Scenario: Where the estimate runs

- **WHEN** a file is listed by every PDF tool's reading, by the PDF to JPG and PNG and PDF to text jobs through it, or by Repair PDF's job before its check of the file (since fix-filter-chains, before `--check` rather than after a clean one)
- **THEN** the estimate is made before the listing, and the listing is not asked for when the estimate gives the too-large outcome

#### Scenario: The crafted listing file is turned away at once

- **WHEN** any PDF tool reads `compress-json-bomb.pdf` (140 KB, a listing of about 70 MB)
- **THEN** the reading outcome is unsupported, too large inside to check, as before; qpdf is not asked for the listing; and the reading takes no more than 1.5 times a reference timed in the same run (the page count and one unpacking of the file's object streams) plus 0.2 s, and well under a second in Node

#### Scenario: The engine given the crafted file in a job

- **WHEN** the PDF to JPG and PNG or PDF to text engine is run on `compress-json-bomb.pdf` without reading it first
- **THEN** the job stops as it did before this change, and qpdf is not asked for the listing

#### Scenario: Repair PDF

- **WHEN** Repair PDF reads and is given `compress-json-bomb.pdf`, and is given every other fixture
- **THEN** each outcome is the one it gave before this change; for the crafted file the job stops before qpdf's check runs (fix-filter-chains), and qpdf is not asked for the listing

#### Scenario: A reading that was not clean

- **WHEN** the qpdf call before the listing printed a warning, needed a password, or was refused its memory
- **THEN** no estimate is made and the listing runs as before

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every outcome, page count and output is what it was before this change (trailer `/ID` aside, `Date.now` fixed), and for every fixture but `compress-json-bomb.pdf` the listing still runs
