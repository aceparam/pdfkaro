## ADDED Requirements

### Requirement: Jobs check their files without unpacking them

No engine SHALL run `qpdf --check` in a job. Where a job checks a file it wrote or was given, it SHALL use the shared structural check (`checkWritten`), which reads every object, the cross-reference table, the trailer and the encryption with no stream unpacked and no drawing parsed, and SHALL judge its exit as `qpdf --check`'s was judged. Tests SHALL keep running real `qpdf --check` on every tool's output. (CLAUDE.md: entry 66, `bound-final-check`; SPEC.md: Privacy, limits and security)

#### Scenario: One stream named many times

- **WHEN** Rotate PDF, Add page numbers, Merge PDF, Split PDF, Extract pages, Delete pages, Reorder pages, Watermark, Sign PDF, Protect with a password and Remove a password each run on a file of 4 pages whose `/Contents` name one 16 MiB stream ten times each
- **THEN** each job finishes in under 5 s at under 200 MB more memory in Node, where `main` took over a minute in its final check

#### Scenario: Same exits on every fixture

- **WHEN** the structural check and `qpdf --check` run on every fixture, with and without its password
- **THEN** both give the same exit code

#### Scenario: JPG data is not decoded

- **WHEN** the structural check runs on a file whose `/DCTDecode` stream holds corrupt data that `qpdf --check` refuses
- **THEN** it finishes with exit 0

#### Scenario: No engine calls the check

- **WHEN** the engine sources are scanned
- **THEN** no call passes `'--check'` to qpdf

### Requirement: Page selection parses drawings only within a bound

Merge PDF and Reorder pages SHALL write pages with `--remove-unreferenced-resources=no`. Split PDF, Extract pages and Delete pages SHALL let qpdf drop unused resources only when no page or form shares a resources or `/XObject` dictionary, or when the drawing qpdf would parse, counted once per reference, is within 32 MiB plus twice the plain copy's size; otherwise, or on any doubt, SHALL keep the shared resources as they are. (CLAUDE.md: entry 66)

#### Scenario: A shared drawing named many times

- **WHEN** Split PDF, Extract pages and Delete pages run on a file of 4 pages sharing one `/Resources` whose `/Contents` name one 16 MiB stream ten times each
- **THEN** each job finishes in under 5 s and gives parts that pass `qpdf --check`

#### Scenario: Shared resources within the bound

- **WHEN** Split PDF splits a 4-page file whose pages share one `/Resources` naming four fonts, each page using one
- **THEN** each part holds only the font its page uses, as before this change

#### Scenario: Every fixture as before

- **WHEN** every page tool runs on every fixture
- **THEN** each output is byte for byte what it was before this change (trailer `/ID` aside, `Date.now` fixed)

### Requirement: Streams packed again are bounded at reading

Every PDF tool's reading SHALL find each stream whose filter qpdf unpacks and packs again in a job (only generalized steps, at least one unpacking step, and not one `/FlateDecode`, `/Fl`, `/RunLengthDecode` or `/RL` name) and SHALL count their unpacked size with a stop. Past 256 MiB plus 64 times the file's size, the file SHALL be turned away with the too-many-parts words and no Repair link. A file whose worst case fits SHALL cost no more qpdf instance. (CLAUDE.md: entry 66)

#### Scenario: A one-item Flate array

- **WHEN** a 261 KB file holding 256 MiB of zeros under `[/FlateDecode]`, repeated to pass the budget, is read by every PDF tool
- **THEN** each turns it away as too many parts within 5 s, and no job is offered

#### Scenario: LZW within the budget

- **WHEN** a file of an LZW stream that unpacks to 40 times its size is read
- **THEN** it reads as ready, and its job's output passes `qpdf --check`

#### Scenario: Ordinary files

- **WHEN** every fixture is read by every tool
- **THEN** each outcome and page count is what it was before this change, and no fixture's reading starts another qpdf
