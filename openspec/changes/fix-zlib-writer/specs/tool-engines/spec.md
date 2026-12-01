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

An engine SHALL never hand out any part of a stream that its own check found a strict reader would refuse. When the compressor's first attempt at a stream would be refused, the engine SHALL write the stream again with its first 32 KiB (or all of it, when shorter) stored and the rest compressed with those bytes as its history, which every reader reads. (SPEC.md: What we are building, rule 4; Privacy, limits and security, Browser tools)

#### Scenario: The data written again on a refusal

- **WHEN** the compressor's first attempt at a stream would be refused, including when fewer than 32 KiB of the stream had come before the refusal was found
- **THEN** the stream given starts with its first 32 KiB (or all of it, when shorter) stored, the rest compressed with those bytes as its history, Node's zlib reads it to the data, and nothing from the refused attempt was handed out

#### Scenario: The compressor library changes

- **WHEN** the installed `fflate` is any version but 0.8.3
- **THEN** a unit test fails with a sentence saying the strict-reader trials must be run again, and the reasoning that only the first 32 KiB can be refused (design of `fix-zlib-writer`) checked against the new version, before the version is changed in the test

### Requirement: Readable outputs keep their bytes or their data

Fixing refused streams SHALL change no output's decoded data, and SHALL change its bytes only where a stream was refused, where a stream holding a zero byte in its first 32 KiB first came in pieces of more than 64 KiB (compressed in two pieces, the same data), or for Extract images' PNGs holding more than 32 KiB of rows (which no longer begin with a stored block). (SPEC.md: Definition of done, "Each tool": "Leaves alone what it was not asked to change")

#### Scenario: Readable outputs do not change

- **WHEN** Compress PDF, Compress to a target size (all five targets), Grayscale PDF and WebP and TIFF to PDF run on every file in `tests/fixtures/` before and after this change
- **THEN** Compress PDF, Compress to a target size and Grayscale PDF give every output byte for byte as before (encrypted outputs compared after decrypting, the trailer `/ID` aside); WebP and TIFF to PDF gives every output byte for byte as before except `rgba-associated.tif`'s, whose refused mask is now readable, and outputs with a picture of more than 64 KiB holding zero bytes near its start, which hold the same decoded data within 1% of their size

#### Scenario: Extract images' PNGs hold the same rows

- **WHEN** Extract images runs on every file in `tests/fixtures/` before and after this change
- **THEN** every PNG holds exactly the same rows (each inflated by Node's zlib), PNGs of at most 32 KiB of rows are byte for byte as before, and larger PNGs may differ in bytes and be smaller

## MODIFIED Requirements

### Requirement: Shared zlib steps

Deflating and inflating with a cap SHALL live in one shared engine file. Every zlib stream an engine writes, whether given whole, in bands or row by row, SHALL go through one shared streaming writer there, so the rule in "Zlib data every reader reads alike" is written once; no engine file outside the shared one SHALL make the compressor or write a zlib header or an Adler-32 after deflated data, except Repair PDF's one constant, empty Flate stream. Reading an Adler-32 to check stored data (Extract images' stored PNG path) is allowed. Inflating with a cap SHALL behave exactly as before it moved. A step SHALL give back the first bytes of zlib data and stop there as a success, however large the data, and give nothing for data without a zlib header or with fewer bytes; it SHALL ignore predictors, which its caller must refuse. (SPEC.md: Rules for the code, 2; Repo layout)

#### Scenario: The tools that use them give the same files

- **WHEN** Image to PDF and Sign PDF run on every file in `tests/fixtures/` after this change
- **THEN** each output is byte for byte the output before it, encrypted outputs compared after decrypting and the trailer `/ID` aside

#### Scenario: One writer

- **WHEN** a unit test reads every file under `src/engines/`
- **THEN** only the shared zlib file makes fflate's streaming compressor or writes a zlib header or an Adler-32 after deflated data, apart from Repair PDF's constant empty Flate stream, and Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images all write their Flate data through the shared writer

#### Scenario: Data given in pieces

- **WHEN** the shared writer is given seeded two-valued data whole, in pieces of 1 byte, 1,000, 8,193, 32,768, 65,536, 70,000 and 163,841 bytes and 1 MiB, data two-valued only after its first 40,000 bytes, and empty data, at each level it is used at
- **THEN** Node's zlib inflates every result to the data, the writer hands on no piece of a first attempt before the start of the data has been checked, it checks no more than the first 32 KiB, and data two-valued only after 40,000 bytes is never written again

#### Scenario: Data with no zero byte at its start

- **WHEN** the shared writer is given data with no zero byte in its first 32 KiB, such as drawing instructions or a document scan with no pure black
- **THEN** it writes exactly what the compressor writes, with no check, and nothing held back once the first 32 KiB have come

#### Scenario: A first try of at most 64 KiB

- **WHEN** the shared writer is given 1 KiB and then 4 MiB of data holding zero bytes near its start
- **THEN** the compressor is given at most 64 KiB in all before the start has been checked, and the rest only after

#### Scenario: A stream given a known length

- **WHEN** a caller tells the shared writer the stream's length, and then pushes more data than that, or ends it short of that
- **THEN** the writer throws a fixed sentence that holds nothing of the data; a known length of at most 32 KiB gives one stored block

#### Scenario: More data after the end

- **WHEN** the shared writer is given data after its last piece
- **THEN** it throws a fixed sentence that holds nothing of the data

#### Scenario: The start of a large stream

- **WHEN** the first 20 bytes are asked of a Flate-compressed colour profile larger than 128 bytes, and of zlib data that inflates past 256 MiB
- **THEN** the 20 bytes come back, and inflating stops once they are made

#### Scenario: Not zlib data, or too short

- **WHEN** they are asked of raw deflate data with no zlib header, or of zlib data that inflates to 12 bytes
- **THEN** nothing comes back
