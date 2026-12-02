# Spec Delta

## MODIFIED Requirements

### Requirement: The library for each job

Engines SHALL use the library that the tech stack table in `SPEC.md` names for the job, or the owner's later choice. A different choice MUST be justified in the change's design. (SPEC.md: Architecture and tech stack; CLAUDE.md: Owner decisions, 13 Nov 2026, 28 Nov 2026 and 1 Dec 2026)

#### Scenario: A page-structure tool is designed

- **WHEN** a tool merges, splits, rotates, deletes, reorders, encrypts, decrypts or repairs
- **THEN** it uses qpdf compiled to WebAssembly

#### Scenario: A file qpdf cannot read is repaired

- **WHEN** Repair PDF is given a file qpdf cannot open
- **THEN** it reads the file with `@cantoo/pdf-lib` after our own pre-pass, with pdf-lib's decoders and parser guarded, and qpdf writes and checks the result, by the owner's decision of 28 Nov 2026

#### Scenario: Form fields and comments are flattened

- **WHEN** Flatten PDF draws a file's form fields and comments into its pages
- **THEN** it uses qpdf's own flattening and field drawing, with our own steps before and after it, and no pdf-lib; the tech stack table names no library for flattening, and the choice is justified in `add-flatten-pdf`'s design

#### Scenario: A form is filled

- **WHEN** Fill a form sets a form's field values and draws them in their boxes, keeping the form
- **THEN** it uses qpdf's own field drawing, with our own steps before and after it that set aside every field not changed, and no pdf-lib, by the owner's decision of 1 Dec 2026, which departs from the tech stack table's pdf-lib for form filling

#### Scenario: A drawing tool is designed

- **WHEN** a tool adds page numbers, a watermark or a signature, or turns images into a PDF
- **THEN** it uses `@cantoo/pdf-lib`

#### Scenario: A rendering tool is designed

- **WHEN** a tool shows thumbnails, turns a PDF into images or extracts text
- **THEN** it uses PDF.js (`pdfjs-dist`)

#### Scenario: OCR is designed

- **WHEN** a tool reads text from a scan
- **THEN** it uses Tesseract.js

#### Scenario: Compression is designed

- **WHEN** a tool compresses a PDF
- **THEN** it uses our own recompression on qpdf, with pictures decoded and encoded by the browser in the worker, by the owner's decision of 13 Nov 2026, and no Ghostscript

### Requirement: Both sides check a reading outcome

The limits SHALL be written once, in one plain module. The worker, before it posts, and the page, before it takes the reading, SHALL accept a reading outcome only in exactly its shape and within those limits; any other outcome SHALL end the read as the engine's failure. Only an engine that declares form fields MAY give fields or a turned-away reason, and it SHALL give fields with every ready outcome. (SPEC.md: Rules for the code, 3; Privacy, limits and security, Browser tools)

#### Scenario: A well-formed outcome

- **WHEN** a test engine that declares form fields gives a ready outcome of one field of each kind within every limit
- **THEN** the worker posts it and the page takes it, exactly as given

#### Scenario: A limit passed by one

- **WHEN** the outcome holds 2,001 fields, a label of 201 characters, a text box whose limit is 0 or 1,001, a current value longer than its limit, 501 choices in one field, 20,001 choices in all, 21 "also on" pages, an "also on" page not after the field's own page, past the page count or out of order, a field on an earlier page than the one before it, a chosen choice past the last, a required mark other than true, or a form key that is not 16 lowercase hexadecimal characters
- **THEN** the worker does not post it and the read ends as the engine's failure, and the page's own check refuses the same outcome

#### Scenario: Characters the mark cleaning replaces

- **WHEN** a label or a choice word is empty, or a label, a current value or a choice word holds any character the shared mark cleaning replaces (U+0000 to U+0008, U+000B, U+000C, U+000E to U+001F, U+007F to U+009F, U+2028 to U+202E, U+2066 to U+2069, U+FFFE, U+FFFF, or an unpaired surrogate), or a tab, line feed or carriage return
- **THEN** the outcome is refused on both sides, and the same outcome checked twice in a row is refused both times

#### Scenario: Direction marks are accepted

- **WHEN** a label, a current value or a choice word holds U+200E, U+200F or U+061C
- **THEN** the outcome is accepted on both sides

#### Scenario: Holes and undefined keys

- **WHEN** the field list, an "also on" list or a choice list has a hole, or a field has an optional key present with the value `undefined`
- **THEN** the outcome is refused on both sides

#### Scenario: An extra key

- **WHEN** a field description or the outcome has a key that is not in its shape, such as an export word or an object number, or a field has an unknown kind, character rule or reason
- **THEN** the outcome is refused on both sides

#### Scenario: Undeclared fields

- **WHEN** an engine that does not declare form fields gives a ready outcome with fields, or a turned-away reason; or an engine that declares them gives a ready outcome without fields, or has no reader
- **THEN** the read ends as the engine's failure

#### Scenario: A several-line value

- **WHEN** a form engine reads a field whose current value holds a line feed, carriage return or tab
- **THEN** it gives that field as left as it is, never as a text box holding that value

#### Scenario: Every other tool

- **WHEN** every existing engine reads every file in `tests/fixtures/`
- **THEN** each outcome passes the worker's check unchanged, and no tool's behaviour changes

#### Scenario: A form's fields in parts

- **WHEN** a form engine gives fields (Fill a form's task 6.3)
- **THEN** the worker sends them in messages of at most 10, in order, then the outcome with an empty list and the number of parts; the page puts them back together, and a count that does not match, or more parts than 2,000 fields need, ends the read as the engine's failure

#### Scenario: The page's check in slices

- **WHEN** the page receives a form outcome
- **THEN** it checks the outcome's shape at once and every field in slices of about 8 ms, starting after one pause, with the same answers as the worker's one pass; a form the full check refuses ends the read as the engine's failure
