## ADDED Requirements

### Requirement: Object streams are counted before qpdf opens a file

Every tool that reads PDFs SHALL count the cross-reference streams and object streams qpdf would unpack on opening the visitor's file, in its own code, before its first qpdf call on those bytes. Past 32 MiB plus 16 times the file's size in units, the file SHALL be turned away as too large inside to check, with no Repair link, and qpdf SHALL not open it. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: Many large object streams

- **WHEN** a tool reads a 5.2 MB file of 40 object streams that each unpack to 128 MiB
- **THEN** the reading outcome is unsupported, too large inside to check, with the shared too-many-parts words; qpdf is never asked to open the file; and the reading ends within 1.5 times a same-run reference plus 0.2 s, under 3 s in Node (11.2 s on `main`)

#### Scenario: Chained cross-reference streams

- **WHEN** a tool reads a 5.2 MB file whose 40 cross-reference streams, chained by `/Prev`, each unpack to 128 MiB
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (21.2 s on `main`)

#### Scenario: A predictor behind an object stream

- **WHEN** a tool reads a 66 KB file whose one object stream unpacks to 64 MiB behind a 1-bit TIFF predictor
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (7.9 s and damaged on `main`)

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, the five real forms, the 110 MB file, the 120,000-page file, qpdf's packed copies of it and of `pages-500.pdf`, W-4 and SF 2809, and the 585,000-dictionary file
- **THEN** every outcome and page count is what it was before this change, each file counts no more than 75% of its budget, and every engine on every fixture gives the output it gave before (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: A file with no streams to unpack

- **WHEN** a file's cross-reference is a classic table with no `/XRefStm`
- **THEN** it counts nothing beyond its tables, nothing is unpacked by the count, and its reading is as before

### Requirement: What the opening count charges

The count SHALL charge every cross-reference stream in the chain qpdf reads and every object stream a newest entry names, each once: its unpacked bytes times a predictor weight (PNG 6; TIFF 12 at 8 bits or more, 32 under), plus 1,024 a stream. It SHALL unpack the largest bounds first, a few KiB at a time with nothing kept, and stop as soon as the answer is known. (SPEC.md: Privacy, limits and security)

#### Scenario: Bounds first

- **WHEN** the sum of every stream's bound (packed length times 1,032, or the filter's largest ratio, times its weight, plus 1,024) fits the budget
- **THEN** nothing is unpacked

#### Scenario: Streams qpdf never unpacks

- **WHEN** an object stream is named by no newest entry, or its own place is missing or free
- **THEN** it costs nothing

#### Scenario: A stream named many times

- **WHEN** 2,000 entries name one object stream
- **THEN** it is charged once

#### Scenario: A stream in doubt

- **WHEN** a stream's length is not a direct whole number followed by `endstream`, its dictionary or filter does not read, or its data fails part-way
- **THEN** it is charged what was unpacked plus the bound of what was not, from its data's start to the next `endstream` or the file's end, at weight 32 where its filter is not known

### Requirement: The cross-reference chain is read as qpdf reads it

The count SHALL follow the last `startxref`, `/Prev` and `/XRefStm`, at most 64 sections, each once. Where it cannot read the chain, the reading outcome SHALL be damaged, with the Repair link, without asking qpdf, as this qpdf build gives for a chain it cannot read. (SPEC.md: States every tool handles, Damaged file)

#### Scenario: Damaged kinds

- **WHEN** every tool reads each of Repair PDF's damaged kinds and every damaged fixture
- **THEN** each outcome is the one it gave before this change

#### Scenario: A loop or too many sections

- **WHEN** a file's `/Prev` chain loops, or holds more than 64 sections
- **THEN** the reading outcome is damaged, with the Repair link, and qpdf is not asked

### Requirement: Encrypted files are counted with qpdf's file key

For an encrypted file, the count SHALL charge the cross-reference streams first, then ask the reading's own qpdf once for the encryption method and file key, decrypt each object stream in the tool worker and count it. qpdf's recovered password SHALL never be read, and the key SHALL never leave the count. (SPEC.md: Privacy, limits and security, Browser tools; Definition of done, Each tool)

#### Scenario: With the password

- **WHEN** a tool reads encrypted copies of the 40-stream file (AES-256 and RC4) with their password
- **THEN** each is turned away as too large inside to check within the same bound as the unencrypted file

#### Scenario: Without the password

- **WHEN** a tool reads the same files with no password or a wrong one
- **THEN** the reading asks for the password, as before this change, in under 1 s in Node

#### Scenario: Ordinary protected files

- **WHEN** every tool reads `password.pdf`, `restricted.pdf` and `compress-password.pdf`, with and without the password
- **THEN** every outcome is the one it gave before this change

#### Scenario: The key stays in the count

- **WHEN** the scanner test reads `src/`
- **THEN** `recovereduserpassword` appears nowhere, `--show-encryption-key` appears only in the opening count, and the key is passed only to the decryption steps

### Requirement: Openings of a file are bounded across a reading and a job

A reading SHALL spend at most 4 budgets on qpdf calls that open the visitor's bytes, each costing the file's count; past that its raw reads SHALL stop and streams not read SHALL count as past. A job that opens the visitor's bytes more than 4 times SHALL count the file again at its start and spend at most 8 budgets. (SPEC.md: Privacy, limits and security)

#### Scenario: A reading near its budget

- **WHEN** a file counts just under its budget and the re-pack count would read raw data in many calls
- **THEN** no more than 4 budgets are spent, and the file is turned away as too large inside to check if more raw reads were needed

#### Scenario: Files with nothing to count

- **WHEN** a file counts nothing, such as the 110 MB file
- **THEN** its reading and jobs open it as before

#### Scenario: Every job's openings are listed

- **WHEN** the capture test runs every engine on every fixture
- **THEN** it fails for any engine that opens the visitor's bytes more than 4 times without counting them

### Requirement: The opening count adds no request and sends nothing

The count SHALL run in the tool worker with the browser's own decompressor and Web Crypto handed to the engine by the worker, inside the shared reading file, with no new qpdf instance; it SHALL send, store, log or put in an error nothing of the file, its password or its key. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026, "Requests must not depend on the file")

#### Scenario: The no-upload and uniform-requests tests

- **WHEN** the tests pick the 40-stream file, its encrypted copy and a ready file on every PDF tool page
- **THEN** the site files fetched after each pick are the same as before this change, and no request carries the file, its name, its password or its key

#### Scenario: Engines do not use Web Crypto themselves

- **WHEN** lint and the built-worker check run
- **THEN** they fail if an engine uses `crypto` directly, or if the count's code is in any built file but the shared reading file
