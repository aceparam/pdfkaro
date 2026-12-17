## ADDED Requirements

### Requirement: Jobs check their files without unpacking them

No engine SHALL run `qpdf --check` in a job. Where a job checks a file it wrote or was given, it SHALL use the shared structural check (`checkWritten`), which reads every object, the cross-reference table, the trailer and the encryption with no stream unpacked and no drawing parsed, and SHALL judge its exit as `qpdf --check`'s was judged. Tests SHALL keep running real `qpdf --check` on every tool's output. (CLAUDE.md: entry 66; SPEC.md: Privacy, limits and security)

#### Scenario: One stream named many times

- **WHEN** every engine that checked its result with `qpdf --check` before this change runs on a file of 4 pages whose `/Contents` name one 16 MiB stream ten times each
- **THEN** each job finishes in under 5 s at under 200 MB more memory in Node, where `main` took over a minute in its final check, and its output passes `qpdf --check`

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

Merge PDF and Reorder pages SHALL write pages with `--remove-unreferenced-resources=no`. Split PDF, Extract pages and Delete pages SHALL let qpdf drop unused resources only when qpdf's own sharing test finds nothing shared, or when the drawing it would parse, counted once per reference, is within 24 MiB; otherwise, or on any doubt, they SHALL keep the shared resources as they are. Each of their jobs SHALL start the same qpdf instances for every file. (CLAUDE.md: entry 66)

#### Scenario: A shared drawing named many times

- **WHEN** Merge PDF, Reorder pages, Split PDF, Extract pages and Delete pages run on a file of 4 pages sharing one `/Resources` whose `/Contents` name one 16 MiB stream ten times each, and on a file whose root `/Pages` holds `/Resources` and whose pages have their own
- **THEN** each job finishes in under 5 s, where `main` took over 15 s in page selection, and gives files that pass `qpdf --check`

#### Scenario: Shared resources within the bound

- **WHEN** Split PDF splits a 4-page file whose pages share one `/Resources` naming four fonts, each page using one
- **THEN** each part holds only the font its page uses, as before this change

#### Scenario: Every fixture as before

- **WHEN** every page tool runs on every fixture
- **THEN** each output is byte for byte what it was before this change (trailer `/ID` aside, `Date.now` fixed)

#### Scenario: Same instances for every file

- **WHEN** Split PDF, Extract pages and Delete pages run on `text.pdf`, a file with shared resources and the crafted file
- **THEN** each job starts the same number of qpdf instances
