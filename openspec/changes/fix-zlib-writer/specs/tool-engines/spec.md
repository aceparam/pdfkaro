## ADDED Requirements

### Requirement: Zlib data every reader reads alike

Every zlib stream an engine writes SHALL be read whole, and to exactly the data the engine meant, by a strict zlib reader (one that refuses a back-reference past the start of the data), not only by PDF.js. (SPEC.md: Definition of done, "Each tool": "Produces a correct result for every file in the test set", "opens without warnings in Chrome, Firefox, Adobe Reader and macOS Preview"; What we are building, rule 4)

#### Scenario: WebP and TIFF to PDF on a picture with see-through parts

- **WHEN** WebP and TIFF to PDF converts `tests/fixtures/webp-tiff/rgba-associated.tif`
- **THEN** every `/FlateDecode` stream in the new file, the soft mask included, is inflated by Node's zlib without an error and gives the picture's samples and alpha, which before this change Node's zlib refused ("invalid distance too far back")

#### Scenario: Black-and-white pictures and see-through masks

- **WHEN** WebP and TIFF to PDF converts at least 30 seeded black-and-white lossless WebPs, WebPs whose alpha is only 0 or 255, black-and-white 8-bit TIFFs and RGBA TIFFs whose alpha is only 0 or 255
- **THEN** every `/FlateDecode` stream in every new file is inflated by Node's zlib to its samples, where before the change 13 to 25 of every 30 such files held a refused stream

#### Scenario: Compressing black-and-white scans

- **WHEN** Compress PDF, and Compress to a target size at 100 KB and 500 KB, run on at least 30 seeded PDFs each holding a large black-and-white scan stored without loss
- **THEN** every job gives its file, none stops with "qpdf could not write the new file", and every `/FlateDecode` stream in each new file is inflated by Node's zlib, where before the change 25 of every 30 jobs failed

#### Scenario: Grayscale PDF's edited drawing

- **WHEN** Grayscale PDF edits drawing instructions holding binary text codes and black-and-white inline pictures, and runs on every file in `tests/fixtures/`
- **THEN** every `/FlateDecode` stream in each new file is inflated by Node's zlib

#### Scenario: Extract images' PNGs

- **WHEN** Extract images writes PNGs from every file in `tests/fixtures/` and from at least 300 seeded pictures of rows of two values
- **THEN** every PNG's `IDAT` data is inflated by Node's zlib to exactly the PNG's rows

#### Scenario: Every fixture loop reads strictly

- **WHEN** the unit tests run Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF or Extract images over the files in `tests/fixtures/`
- **THEN** each test inflates every `/FlateDecode` stream (or PNG `IDAT` data) of every output with Node's zlib, and fails on any refusal

#### Scenario: Built code, in the browser

- **WHEN** the end-to-end test converts `rgba-associated.tif` on `/tiff-to-pdf` in the built site and downloads the result
- **THEN** every `/FlateDecode` stream in the download is inflated by Node's zlib

### Requirement: A refused first attempt is written again

An engine SHALL never hand out any part of a stream that its own check found a strict reader would refuse. When the compressor's first attempt at a stream would be refused, the engine SHALL write the stream again in a form every reader reads, at a cost of at most 32 KiB on that stream. (SPEC.md: What we are building, rule 4; Privacy, limits and security, Browser tools)

#### Scenario: The data written again on a refusal

- **WHEN** the compressor's first attempt at a stream would be refused, including when fewer than 32 KiB of the stream had come before the refusal was found
- **THEN** the stream given starts with its first 32 KiB (or all of it, when shorter) stored, the rest compressed with those bytes as its history, Node's zlib reads it to the data, and nothing from the refused attempt was handed out

#### Scenario: The compressor library changes

- **WHEN** the installed `fflate` is any version but 0.8.3
- **THEN** a unit test fails with a sentence saying the strict-reader trials must be run again, and the reasoning that only the first 32 KiB can be refused (design of `fix-zlib-writer`) checked against the new version, before the version is changed in the test

### Requirement: Readable outputs stay as they were

Where the compressor's first attempt at a stream is readable, the stream given SHALL be exactly that attempt, framed with the same zlib header and checksum as before, so fixing refused streams changes no other output. (SPEC.md: Definition of done, "Each tool": "Leaves alone what it was not asked to change")

#### Scenario: Readable outputs do not change

- **WHEN** Compress PDF, Compress to a target size (all five targets), Grayscale PDF and WebP and TIFF to PDF run on every file in `tests/fixtures/` before and after this change
- **THEN** every output whose streams Node's zlib read before is byte for byte the same, encrypted outputs compared after decrypting and the trailer `/ID` aside, and only outputs that held a refused stream differ

## MODIFIED Requirements

### Requirement: Shared zlib steps

Deflating and inflating with a cap SHALL live in one shared engine file. Every zlib stream an engine writes, whether given whole, in bands or row by row, SHALL go through one shared streaming writer there, so the rule in "Zlib data every reader reads alike" is written once; no engine SHALL frame zlib data or count its checksum itself. Inflating with a cap SHALL behave exactly as before it moved. A step SHALL give back the first bytes of zlib data and stop there as a success, however large the data, and give nothing for data without a zlib header or with fewer bytes; it SHALL ignore predictors, which its caller must refuse. (SPEC.md: Rules for the code, 2; Repo layout)

#### Scenario: The tools that use them give the same files

- **WHEN** Image to PDF and Sign PDF run on every file in `tests/fixtures/` after this change
- **THEN** each output is byte for byte the output before it, encrypted outputs compared after decrypting and the trailer `/ID` aside

#### Scenario: One writer

- **WHEN** a unit test reads every file under `src/engines/`
- **THEN** only the shared zlib file makes fflate's streaming compressor or writes an Adler-32 sum after deflated data, and Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images all write their Flate data through the shared writer (Repair PDF's one fixed, empty Flate stream is a constant, not written by a compressor)

#### Scenario: Data given in pieces

- **WHEN** the shared writer is given the same data whole, in pieces of 1 byte, 1,000 bytes, 64 KiB and 1 MiB, and empty, at each level it is used at
- **THEN** Node's zlib inflates every result to the data, and the writer hands on no piece of a first attempt before the start of the data has been checked

#### Scenario: More data after the end

- **WHEN** the shared writer is given data after its last piece
- **THEN** it throws a fixed sentence that holds nothing of the data

#### Scenario: The start of a large stream

- **WHEN** the first 20 bytes are asked of a Flate-compressed colour profile larger than 128 bytes, and of zlib data that inflates past 256 MiB
- **THEN** the 20 bytes come back, and inflating stops once they are made

#### Scenario: Not zlib data, or too short

- **WHEN** they are asked of raw deflate data with no zlib header, or of zlib data that inflates to 12 bytes
- **THEN** nothing comes back
