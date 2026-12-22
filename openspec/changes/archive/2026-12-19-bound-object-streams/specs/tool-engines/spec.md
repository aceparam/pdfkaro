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
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (21.2 s and 6.4 s on `main`); a file of 40 cross-reference sections that each hold 17 million free entries is over the entry cap

#### Scenario: A predictor or a filter chain behind an object stream

- **WHEN** a tool reads a 66 KB file whose object stream unpacks to 64 MiB behind a 1-bit TIFF predictor, or a 15 KB file whose object streams carry a chain of two unpacking steps
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/` except `compress-json-bomb.pdf` (a crafted file, now turned away), the five real forms and their packed copies, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file, and the protected copies named in the design
- **THEN** every outcome and page count is what it was before this change, each file charges no more than 75% of its budget, and every engine on every fixture except `compress-json-bomb.pdf` gives the output it gave before (trailer `/ID` aside, `Date.now` fixed; Compress PDF's encrypted outputs compared once decrypted)

#### Scenario: The reading's qpdf instance

- **WHEN** a tool reads any crafted shape, or a file whose chain the count cannot read
- **THEN** the reading starts the same number of qpdf instances as before this change, and only qpdf calls are withheld

### Requirement: What the opening count charges

Each stream SHALL be charged once: 16 units per unpacked byte times its predictor weight (PNG 6, TIFF 12 at 8 bits or more, 32 under), 20,000 a stream, 200 a cross-reference entry (free entries included), and for object streams 400 a token, 600 more a dictionary key, 10,500 more a repeated key and 1,000 an object. The count SHALL stop as soon as its answer is known. (SPEC.md: Privacy, limits and security)

#### Scenario: Filter chains and rows

- **WHEN** an object or cross-reference stream names two or more of the six unpacking filter names, or has a predictor row past 4 MiB
- **THEN** the count gives over at once

#### Scenario: Streams qpdf never unpacks

- **WHEN** an object stream is named by no newest entry, or its own place is missing or free
- **THEN** it costs nothing

#### Scenario: A stream named many times

- **WHEN** 2,000 entries name one object stream
- **THEN** it is charged once

#### Scenario: Deep nesting and many keys

- **WHEN** an object nests past 64 levels, or a dictionary holds more than 4,096 keys
- **THEN** the rest of that object is charged as one-byte tokens, and every further key as repeated

#### Scenario: An object stream described by reference

- **WHEN** an object stream's `/Type`, `/N` or `/First` is given by reference, and its first object opens a comment or a string
- **THEN** the stream is charged its bound in doubt, and a file whose hidden objects pass the budget is turned away as too large inside to check

### Requirement: A stream that fails to unpack is charged closed

A stream that fails to unpack SHALL be charged what was counted plus the bound of the packed bytes it did not accept, unless a fresh decompressor given exactly the bytes before a place matching its output's Adler-32 closes cleanly there, which proves junk after a clean end. (SPEC.md: Privacy, limits and security)

#### Scenario: A stream that fails part-way

- **WHEN** a stream's data stops unpacking part-way with no clean zlib end
- **THEN** it is charged what was counted plus the bound of the packed bytes not accepted

#### Scenario: Junk after a clean end

- **WHEN** an object stream's data ends cleanly and is followed by a stray line end
- **THEN** only the output before the clean end is charged, and the file reads as it did before this change

### Requirement: Cross-reference entries are capped

More than 1,048,576 cross-reference entries plus one for every two bytes of file, across all sections, SHALL be over, free entries included. (SPEC.md: Privacy, limits and security)

#### Scenario: Many free entries

- **WHEN** a tool reads a 1.09 MB file of 40 cross-reference streams of a million free entries each
- **THEN** the count gives over and the file is turned away as too large inside to check within the bound of the first requirement (3.7 s for `--show-npages` alone on `main`)

### Requirement: The cross-reference chain is read as qpdf reads it

The count SHALL read sections newest first, the first entry for an object number in a section winning, a classic table before its `/XRefStm`, free entries deleting, at most 64 sections, and SHALL charge every place any section gives for an object stream. (SPEC.md: Privacy, limits and security)

#### Scenario: An object number placed twice in one section

- **WHEN** a section places an object stream's number twice, the first at a 256 MiB stream
- **THEN** the 256 MiB stream is charged and the file is turned away as too large inside to check

#### Scenario: Older sections that place many numbers elsewhere

- **WHEN** two cross-reference streams list the same 8,000,000 numbers as in use at different offsets
- **THEN** at most 1,048,576 extra places are held, the chain past that is read by the raw-byte scan, and the count takes no longer than the same file with one place for each number

### Requirement: A chain the count cannot read

Where the count cannot read the chain, it SHALL scan the raw bytes everywhere, including other streams' data, for every dictionary that could be a cross-reference or object stream (`/N` with `/First` in any spelling, `/Type /XRef` or `/ObjStm`, or one that does not read), charging ciphertext with no key and anything that fails to unpack its bound, and SHALL let qpdf decide when they fit. (SPEC.md: States every tool handles, Damaged file)

#### Scenario: Damaged files

- **WHEN** every tool reads each of Repair PDF's damaged kinds and every damaged fixture
- **THEN** each outcome is the one it gave before this change, with the Repair link where it had one

#### Scenario: A damaged encrypted file holding object streams

- **WHEN** a file's chain cannot be read, it is encrypted, it holds object streams, and no key is known (no password, or a wrong one)
- **THEN** the streams that need no key are counted first; the rest wait for the reading's one key call, and with no key qpdf opens none of the file's objects, so the reading asks for the password as before; with the password each such stream whose header and dictionary read is decrypted and counted, and one that does not read is charged its bound

#### Scenario: A damaged file holding a large object stream

- **WHEN** a file's chain cannot be read and it holds a stream with `/Type /ObjStm` that unpacks past the budget, or a dictionary with `/N` and `/First` hidden inside another stream's data
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf is not asked

### Requirement: Encryption values in object streams are turned away

When the trailer's `/Encrypt` or `/ID`, or any value inside `/Encrypt`, resolves to an object inside an object stream, the file SHALL be turned away as too large inside to check before any qpdf call, as ISO 32000 forbids both and qpdf unpacks that stream before it checks a password. (SPEC.md: Privacy, limits and security)

#### Scenario: `/Encrypt` inside a large object stream

- **WHEN** a tool reads a 262 KB file whose `/Encrypt` sits in a 256 MiB object stream, with and without a password
- **THEN** the reading outcome is unsupported, too large inside to check, within the bound of the first requirement (31 s on `main`)

### Requirement: Encrypted files are counted with qpdf's file key

For an encrypted file the count SHALL charge the cross-reference streams first; when bounds cannot settle it, the reading SHALL ask its own qpdf once for the method and file key through one narrow reader, and the count SHALL decrypt and count each object stream in turn. qpdf's recovered password SHALL never be read, and the key SHALL never leave the count. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: With the password

- **WHEN** a tool reads AES-256 and RC4 copies, written by qpdf, of a file over its count (the catalog names an array of a million numbers in an object stream) with their password
- **THEN** each is turned away as too large inside to check, within 1.5 times a same-run reference plus 0.2 s, under 3 s in Node

#### Scenario: Without the password

- **WHEN** a tool reads the same files with no password or a wrong one
- **THEN** the reading asks for the password, as before this change, in under 1 s in Node

#### Scenario: Ordinary protected files

- **WHEN** every tool reads `password.pdf`, `restricted.pdf`, `compress-password.pdf` and the protected ordinary copies, with the opening and the owner password
- **THEN** every outcome is the one it gave before this change; any turned away stops the build

#### Scenario: The key leaves nothing behind

- **WHEN** RC4 and AES-128 copies opened with the owner password and an AES-256 copy are read, each too large for bounds to settle
- **THEN** the key call runs once, and neither the key (hex or bytes) nor the recovered password appears in the outcome, the printed text returned, any error, any worker message or the console

#### Scenario: Per-stream crypt filters

- **WHEN** a tool reads an RC4 V 4 copy of the 40-stream file whose object streams each carry `/Crypt` with `/DecodeParms /Name /Identity`
- **THEN** each object stream is counted as plain data, as qpdf 12.2 reads it (pinned: `/Identity` is not decrypted, `/StdCF` is), and the file is turned away as too large inside to check with no qpdf call, within the bound of the first requirement; built just under its budget, it reads as ready

#### Scenario: An encryption dictionary that is not one

- **WHEN** a file's trailer gives `/Encrypt null`, or an `Encrypt` name appears where qpdf finds no encryption
- **THEN** the count does not switch off: the file is counted as a plain file, and a file over its count is turned away as too large inside to check

#### Scenario: The key call in jobs

- **WHEN** Protect with a password, Remove a password and Compress PDF are run on large protected copies that bounds cannot settle
- **THEN** each job makes the key call once, through the one shared helper, on an instance it already starts; no write, rewrite or check carries any `--show-encryption` option; and neither the key nor the recovered password appears in any message, failure, the console or the output

#### Scenario: No Web Crypto

- **WHEN** the decryption key is left empty in the engine's tools
- **THEN** a stream that must be decrypted is charged its bound, and the file is turned away as too large inside to check if bounds cannot settle it

### Requirement: Openings of a file are bounded across a reading and a job

One opening allowance SHALL be made per reading or job and passed as a parameter; each qpdf call that opens the visitor's bytes, at reading or in a job, SHALL spend the file's count from it. A reading SHALL spend at most 4 budgets and a job at most 8; every job that opens the visitor's bytes SHALL count the file at its start. (SPEC.md: Privacy, limits and security)

#### Scenario: A reading near its budget

- **WHEN** a file charges about 90% of its budget and the re-pack count needs raw data from more than two calls
- **THEN** the reading makes two raw reads, no more than 4 budgets are spent, and the file is turned away as too large inside to check; the same file with a cheap count makes every raw read it needs and reads as ready

#### Scenario: Engines that open the file at reading

- **WHEN** Flatten PDF, Fill a form and Repair PDF read a file that charges about 90% of its budget, which a plain reading accepts
- **THEN** their own openings spend from the same allowance, and the file is turned away as too large inside to check; at about 50% it is not

#### Scenario: A job given a file that is over

- **WHEN** any engine's job is given a file that charges past its budget, without reading it first
- **THEN** the job stops before any qpdf call on the file with the existing output-limit failure and its shared sentence (Repair PDF with its too-damaged failure), and no new words

#### Scenario: Jobs that read the file inside them

- **WHEN** PDF to JPG and PNG or PDF to text runs a job
- **THEN** the file is counted once in that job, and the reading inside the job spends from the job's allowance

#### Scenario: Every opening is listed

- **WHEN** the capture test runs every PDF engine's reading and job on `text.pdf`, `pages-500.pdf`, `fill-kinds.pdf`, `compress-password.pdf` with its password and `damaged-xref.pdf`
- **THEN** every qpdf call naming a path that holds the visitor's bytes spends one opening from the allowance, and a stand-in job that opens the file once more without spending is caught

#### Scenario: Files with nothing to count

- **WHEN** a file charges nothing, such as the 110 MB file
- **THEN** its reading and jobs open it as before

### Requirement: The opening count adds no request and sends nothing

The count SHALL run in the tool worker with the browser's own decompressor and Web Crypto handed to the engine by the worker, inside the shared reading file, with no new qpdf instance; it SHALL send, store, log or put in an error nothing of the file, its password or its key. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload and uniform-requests tests

- **WHEN** the browser tests pick the 40-stream file, a dense file and two ready files on Rotate PDF and Compress PDF, and on Remove a password an encrypted file over its count and Protect's outputs of the 120,000-page file and of `pages-500.pdf`, each with its password, the last run through to its download
- **THEN** nothing is stored, the page and worker consoles are empty, and no request carries the file, its name, its password or its key (hex or base64); the uniform-requests test, unchanged, still passes on every PDF tool page

#### Scenario: Engines do not use Web Crypto themselves

- **WHEN** lint and the built-worker check run
- **THEN** they fail if an engine names `crypto` in any spelling, if `crypto.subtle` is used outside the tool worker's own file, or if the count's code is in any built file but the shared reading file
