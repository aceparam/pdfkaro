## ADDED Requirements

### Requirement: A listing that must pass the cap is found before qpdf writes it

When the qpdf call before a reading's listing read the file with no warning and no password, the engine SHALL first work out a lower bound on the listing's size from the file's own bytes, and SHALL give the listing's too-large outcome at once, without asking qpdf for the listing, when the bound passes the limit. Otherwise the listing SHALL run as before. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 9 Dec 2026, "Build early estimate first")

#### Scenario: Where the estimate runs

- **WHEN** a file is listed by every PDF tool's reading, by the PDF to JPG and PNG and PDF to text jobs through it, or by Repair PDF after a clean check of the file
- **THEN** the estimate is made before the listing, and the listing is not asked for when the estimate gives the too-large outcome

#### Scenario: The crafted listing file is turned away at once

- **WHEN** any PDF tool reads `compress-json-bomb.pdf` (140 KB, a listing of about 70 MB)
- **THEN** the reading outcome is unsupported, too large inside to check, as before; qpdf is not asked for the listing; and the reading takes no more than 1.5 times a reference timed in the same run (the page count and one unpacking of the file's object streams) plus 0.2 s, and well under a second in Node

#### Scenario: The engine given the crafted file in a job

- **WHEN** the PDF to JPG and PNG or PDF to text engine is run on `compress-json-bomb.pdf` without reading it first
- **THEN** the job stops as it did before this change, and qpdf is not asked for the listing

#### Scenario: Repair PDF

- **WHEN** Repair PDF reads and is given `compress-json-bomb.pdf`, and is given every other fixture
- **THEN** each outcome is the one it gave before this change; for the crafted file qpdf's check still runs, and qpdf is not asked for the listing

#### Scenario: A reading that was not clean

- **WHEN** the qpdf call before the listing printed a warning, needed a password, or was refused its memory
- **THEN** no estimate is made and the listing runs as before

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every outcome, page count and output is what it was before this change (trailer `/ID` aside, `Date.now` fixed), and for every fixture but `compress-json-bomb.pdf` the listing still runs

### Requirement: The early estimate is never more than qpdf's listing

The estimate SHALL count only what qpdf's listing is sure to hold: strings of objects the cross-reference places in an object stream, at the index named, where the stream's header gives that number. Anything it cannot read with certainty SHALL leave it without an answer. A crafted file whose counted strings pass the limit but which qpdf would find damaged part-way is turned away as too large inside to check. (CLAUDE.md: Owner decisions, 9 Dec 2026, "Yes, accept")

#### Scenario: What a string counts

- **WHEN** an object the estimate counts holds strings
- **THEN** each counts its decoded length (literal escapes decoded, a backslash before a line end counting nothing, a hex string two digits a byte); a string starting with a UTF-16 mark counts one for each code unit outside the surrogate range and each valid surrogate pair; a string starting with a UTF-8 mark counts nothing; and names, numbers, keys and every other part count nothing

#### Scenario: Never more than the real listing

- **WHEN** the estimate's full sum (with its early stop turned off) is made for every file in `tests/fixtures/` and for seeded random files holding object streams of literal, escaped, hex and marked strings (UTF-16 in both byte orders with random surrogates, and UTF-8), in arrays and dictionaries, behind classic tables, xref streams with and without a predictor, chains of updates, superseded and free objects, and random byte changes
- **THEN** whenever it gives an answer, the answer is no more than the length of qpdf's real listing of that file, and it calls a file over the limit only when qpdf's listing passes the limit

#### Scenario: Objects the cross-reference does not place there

- **WHEN** an object stream holds large strings in objects that a later update replaced, that no cross-reference entry names, or that an entry places in another stream or at another index
- **THEN** those strings count nothing

#### Scenario: Doubt runs today's listing

- **WHEN** a file is encrypted, does not start with `%PDF-`, is a hybrid file, has a cross-reference section that does not read in full, a loop or more than 64 sections, or an object stream with a filter other than one Flate, with decode parameters, with a stated length that is not a direct whole number, not followed by `endstream`, whose data read before the bound passes the limit does not unpack cleanly (data after that point is not read: qpdf still lists such a stream's decoded data, so the outcomes agree), whose header does not read, whose objects overlap, or holding a repeated dictionary key, nesting past 64 levels or anything it does not read
- **THEN** the estimate gives no answer and the listing runs, with the outcome it gives today

#### Scenario: No decompressor, or one that fails

- **WHEN** the engine is given no decompressor, the browser has none, starting it throws, or a write or read on it fails
- **THEN** the estimate gives no answer, nothing is left unhandled, the listing runs with the outcome it gives today, and only running out of memory is passed on as an error

#### Scenario: Shapes that read differently

- **WHEN** an object-stream header gives an object number twice, offsets that do not rise in order, or a number past 2,147,483,647, a cross-reference section gives an object number twice or one past 8,388,608, a classic-table offset past 2^32 − 1 (or, for an object in use, at or past the file's end) or a generation past 65,535, the sections hold more than 65,536 subsections and `/Index` pairs, a trailer or stream dictionary holds more than 4,096 keys, an entry places object 0 or an object past the newest `/Size` in a stream, the object stream's own entry is not generation 0, or a counted object holds a comment or a hex string with a byte that is not a hex digit
- **THEN** the estimate gives no answer, and the listing runs

#### Scenario: Two `startxref` in the tail

- **WHEN** the last 1,024 bytes of a file hold two `startxref`
- **THEN** the last one is used, as qpdf uses it, and the file is read normally

### Requirement: The early estimate is bounded on hostile files

The estimate SHALL unpack packed data a few kilobytes at a time without holding an object stream whole, read in one linear pass with no recursion, give no answer past a work budget of 256 MiB unpacked, and stop as soon as its bound passes the limit. Running out of memory SHALL be passed on as such, never as a damaged file. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: Very many small streams

- **WHEN** a file holds about 300,000 tiny object streams
- **THEN** each stream started is charged against the work budget, and the estimate ends with no answer within the times recorded in the design, in Node and in Chromium with a CPU slowed four times

#### Scenario: Little packed data

- **WHEN** a file's packed object-stream data could not pass the limit even at deflate's largest ratio
- **THEN** nothing is unpacked and the listing runs as before

#### Scenario: Data that unpacks far but holds nothing counted

- **WHEN** a file's object streams unpack to more than 256 MiB of spaces
- **THEN** the estimate stops with no answer, at the budget or once what is left could no longer pass the limit, the listing runs as before, and the estimate's own memory stays within a few megabytes over the file

#### Scenario: Many objects in one stream

- **WHEN** an object stream names a million objects, or one object holds a deeply nested array
- **THEN** the estimate's time grows in line with the bytes it reads, and nesting past 64 levels gives no answer

#### Scenario: Ordinary files cost little

- **WHEN** a tool reads `pages-500.pdf`, `multilingual.pdf`, the 110 MB file, the 120,000-page file and the 4.4 MB file of 585,000 small dictionaries in object streams
- **THEN** the reading time grows by no more than the figures recorded in the design (at most 50 ms on the first four, and at most 15% of the reading on the last)

### Requirement: The early estimate adds no request and sends nothing

The estimate SHALL run in the tool worker on the file already held, with the browser's own decompressor handed to the engine by the worker; it SHALL add no library, built file or request to any page, before or after a pick, SHALL not depend on the file for which site files are fetched, and SHALL send, log or put in an error nothing of the file. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026, "Requests must not depend on the file")

#### Scenario: Requests on every PDF tool page

- **WHEN** the uniform-requests test picks `compress-json-bomb.pdf`, a ready file and a damaged file on every PDF tool page
- **THEN** the site files fetched after each pick are the same as before this change for every file, and the no-upload watch records no request carrying the file, its name or a password

#### Scenario: Engines do not start the decompressor themselves

- **WHEN** the lint and the built-worker check run
- **THEN** they fail if any engine uses the browser's decompressor or compressor directly instead of through `tools`, or if the estimate's code is in any built file but the shared reading file
