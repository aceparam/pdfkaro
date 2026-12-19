## ADDED Requirements

### Requirement: Object streams are counted before qpdf opens a file

Every tool that reads PDFs SHALL count, in its own code, the work qpdf would do unpacking and parsing the visitor's cross-reference and object streams, before its first qpdf call that opens those bytes. Past 134,217,728 units plus 2,560 units per byte of file, the file SHALL be turned away as too large inside to check, with no Repair link, and qpdf SHALL not open it. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: Many large object streams

- **WHEN** a tool reads a 5.2 MB file of 40 object streams that each unpack to 128 MiB
- **THEN** the reading outcome is unsupported, too large inside to check, with the shared too-many-parts words; qpdf is never asked to open the file; and the reading ends within 1.5 times a same-run reference plus 0.2 s, under 3 s in Node (11.2 s on `main`)

#### Scenario: Dense parsing

- **WHEN** a tool reads an 8.7 KB file whose object stream is one array of 4 million numbers, or a 6.6 KB file whose object stream is one dictionary of a repeated key
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (on `main` 1.4 s ready, and 6.0 s per job opening)

#### Scenario: Chained cross-reference streams and many entries

- **WHEN** a tool reads a 5.2 MB file whose 40 cross-reference streams each unpack to 128 MiB, or a 1.1 MB file of 40 cross-reference streams of a million entries each
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (21.2 s and 6.4 s on `main`)

#### Scenario: A predictor or a filter chain behind an object stream

- **WHEN** a tool reads a 66 KB file whose object stream unpacks to 64 MiB behind a 1-bit TIFF predictor, or a 15 KB file whose object streams carry a chain of two unpacking steps
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, the five real forms and their packed copies, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file, and the protected copies named in the design
- **THEN** every outcome and page count is what it was before this change, each file charges no more than 75% of its budget, and every engine on every fixture gives the output it gave before (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: The reading's qpdf instance

- **WHEN** a tool reads any crafted shape, or a file whose chain the count cannot read
- **THEN** the reading starts the same number of qpdf instances as before this change, and only qpdf calls are withheld

### Requirement: What the opening count charges

Each stream SHALL be charged once: 16 units per unpacked byte times its predictor weight (PNG 6, TIFF 12 at 8 bits or more, 32 under), 20,000 a stream, 64 a cross-reference entry, and for object streams 400 a token, 600 more a dictionary key, 7,000 more a repeated key and 1,000 an object. The count SHALL stop as soon as its answer is known. (SPEC.md: Privacy, limits and security)

#### Scenario: Filter chains and rows

- **WHEN** an object or cross-reference stream names two or more of the six unpacking filter names, or has a predictor row past 4 MiB
- **THEN** the count gives over at once

#### Scenario: Streams qpdf never unpacks

- **WHEN** an object stream is named by no newest entry, or its own place is missing or free
- **THEN** it costs nothing

#### Scenario: A stream named many times

- **WHEN** 2,000 entries name one object stream
- **THEN** it is charged once

#### Scenario: A stream that fails part-way

- **WHEN** a stream's data stops unpacking cleanly, or has junk after a clean end
- **THEN** exactly the output zlib gives before the stop is charged, and a stray line end after a clean end changes nothing

#### Scenario: Deep nesting and many keys

- **WHEN** an object nests past 64 levels, or a dictionary holds more than 4,096 keys
- **THEN** the rest of that object is charged as one-byte tokens, and every further key as repeated

### Requirement: The cross-reference chain is read as qpdf reads it

The count SHALL read sections newest first, the first entry for an object number in a section winning, a classic table before its `/XRefStm`, free entries deleting, at most 64 sections, and SHALL charge every place any section gives for an object stream. Where it cannot read the chain, it SHALL count every stream that could be a cross-reference or object stream, and let qpdf decide when they fit. (SPEC.md: States every tool handles, Damaged file)

#### Scenario: An object number placed twice in one section

- **WHEN** a section places an object stream's number twice, the first at a 256 MiB stream
- **THEN** the 256 MiB stream is charged and the file is turned away as too large inside to check

#### Scenario: Damaged files

- **WHEN** every tool reads each of Repair PDF's damaged kinds and every damaged fixture
- **THEN** each outcome is the one it gave before this change, with the Repair link where it had one

#### Scenario: A damaged file holding a large object stream

- **WHEN** a file's chain cannot be read and it holds a stream with `/Type /ObjStm` that unpacks past the budget
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf is not asked

### Requirement: Encryption values in object streams are turned away

When the trailer's `/Encrypt` or `/ID`, or any value inside `/Encrypt`, resolves to an object inside an object stream, the file SHALL be turned away as too large inside to check before any qpdf call, as ISO 32000 forbids both and qpdf unpacks that stream before it checks a password. (SPEC.md: Privacy, limits and security)

#### Scenario: `/Encrypt` inside a large object stream

- **WHEN** a tool reads a 262 KB file whose `/Encrypt` sits in a 256 MiB object stream, with and without a password
- **THEN** the reading outcome is unsupported, too large inside to check, within the bound of the first requirement (31 s on `main`)

### Requirement: Encrypted files are counted with qpdf's file key

For an encrypted file the count SHALL charge the cross-reference streams first; when bounds cannot settle it, the reading SHALL ask its own qpdf once for the method and file key through one narrow reader, and the count SHALL decrypt and count each object stream in turn. qpdf's recovered password SHALL never be read, and the key SHALL never leave the count. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: With the password

- **WHEN** a tool reads encrypted copies of the 40-stream file (AES-256 and RC4) with their password
- **THEN** each is turned away as too large inside to check within the bound of the first requirement

#### Scenario: Without the password

- **WHEN** a tool reads the same files with no password or a wrong one
- **THEN** the reading asks for the password, as before this change, in under 1 s in Node

#### Scenario: Ordinary protected files

- **WHEN** every tool reads `password.pdf`, `restricted.pdf`, `compress-password.pdf` and the protected ordinary copies, with the opening and the owner password
- **THEN** every outcome is the one it gave before this change; any turned away stops the build

#### Scenario: The key leaves nothing behind

- **WHEN** RC4 and AES-128 copies opened with the owner password and an AES-256 copy are read, each too large for bounds to settle
- **THEN** the key call runs once, and neither the key (hex or bytes) nor the recovered password appears in the outcome, the printed text returned, any error, any worker message or the console

#### Scenario: No Web Crypto

- **WHEN** the decryption key is left empty in the engine's tools
- **THEN** a stream that must be decrypted is charged its bound, and the file is turned away as too large inside to check if bounds cannot settle it

### Requirement: Openings of a file are bounded across a reading and a job

One opening allowance SHALL be made per reading or job and passed as a parameter; each qpdf call that opens the visitor's bytes, at reading or in a job, SHALL spend the file's count from it. A reading SHALL spend at most 4 budgets and a job at most 8; every job that opens the visitor's bytes SHALL count the file at its start. (SPEC.md: Privacy, limits and security)

#### Scenario: A reading near its budget

- **WHEN** a file charges just under its budget and the re-pack count would read raw data in many calls
- **THEN** no more than 4 budgets are spent, and the file is turned away as too large inside to check if more reads were needed

#### Scenario: Engines that open the file at reading

- **WHEN** Flatten PDF, Fill a form and Repair PDF read a file
- **THEN** their own openings spend from the same allowance

#### Scenario: A job given a file that is over

- **WHEN** any engine's job is given a file that charges past its budget, without reading it first
- **THEN** the job stops as too large inside to check before any qpdf call on the file

#### Scenario: Every opening is listed

- **WHEN** the capture test runs every engine's reading and job on every fixture and crafted shape
- **THEN** it lists every opening of the visitor's bytes and of each output, and fails if any opening of the visitor's bytes does not spend from the allowance

#### Scenario: Files with nothing to count

- **WHEN** a file charges nothing, such as the 110 MB file
- **THEN** its reading and jobs open it as before

### Requirement: The opening count adds no request and sends nothing

The count SHALL run in the tool worker with the browser's own decompressor and Web Crypto handed to the engine by the worker, inside the shared reading file, with no new qpdf instance; it SHALL send, store, log or put in an error nothing of the file, its password or its key. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload and uniform-requests tests

- **WHEN** the tests pick the 40-stream file, its encrypted copy, Protect's output of `pages-500.pdf` and a ready file on every PDF tool page
- **THEN** the site files fetched after each pick are the same as before this change, nothing is stored, and no request carries the file, its name, its password or its key

#### Scenario: Engines do not use Web Crypto themselves

- **WHEN** lint and the built-worker check run
- **THEN** they fail if an engine names `crypto` in any spelling, if `crypto.subtle` is used outside the tool worker's own file, or if the count's code is in any built file but the shared reading file
