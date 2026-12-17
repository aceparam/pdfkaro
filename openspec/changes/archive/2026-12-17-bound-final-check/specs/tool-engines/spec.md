## ADDED Requirements

### Requirement: Jobs check their files without unpacking them

No engine SHALL run `qpdf --check` in a job. Where a job checks a file it wrote or was given, it SHALL use the shared structural check (`checkWritten`), which reads every object, the cross-reference table, the trailer and the encryption with no stream unpacked and no drawing parsed, and SHALL judge its exit as `qpdf --check`'s was judged. Tests SHALL keep running real `qpdf --check` on every tool's output. (CLAUDE.md: entry 66; SPEC.md: Privacy, limits and security)

#### Scenario: One stream named many times

- **WHEN** every engine that checked its result with `qpdf --check` before this change runs in Node on a file of 4 pages whose `/Contents` name one 4 MiB stream ten times each (160 MiB of drawing)
- **THEN** each job finishes in under 5 s, where `main` took over a minute in its final check, and its output opens in qpdf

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

Merge PDF and Reorder pages SHALL write pages with `--remove-unreferenced-resources=no`. Split PDF, Extract pages and Delete pages SHALL let qpdf drop unused resources only when qpdf's own sharing test finds nothing shared, or when the drawing it would parse, counted once per reference or naming key, is within 24 MiB; otherwise, or on any doubt, they SHALL keep the shared resources as they are. Each job SHALL start the same qpdf instances for every file. (CLAUDE.md: entry 66)

#### Scenario: A shared drawing named many times

- **WHEN** Merge PDF, Reorder pages, Split PDF, Extract pages and Delete pages run in Node on a file of 4 pages sharing one `/Resources` whose `/Contents` name one 4 MiB stream ten times each, and on a file whose root `/Pages` holds `/Resources`
- **THEN** each job finishes in under 5 s, where `main` took over 15 s in page selection, and gives files that open in qpdf

#### Scenario: Shared resources within the bound

- **WHEN** Split PDF splits a 4-page file whose pages share one `/Resources` naming four fonts, each page using one
- **THEN** each part holds only the font its page uses, as before this change

#### Scenario: Every fixture as before

- **WHEN** every page tool runs on every fixture
- **THEN** each output is byte for byte what it was before this change (trailer `/ID` aside, `Date.now` fixed), except Merge PDF on `page-tree-lies.pdf`, whose output is 23 bytes larger under `no`

#### Scenario: Doubt keeps the shared resources

- **WHEN** a form is named by ten keys of one shared `/XObject` dictionary past the budget, a form's `/Subtype` is given by reference, a `/Contents` array is shared by 20,000 pages, or the browser's decompressor fails after giving output
- **THEN** the answer is to keep the shared resources, and a part can keep pictures, fonts and drawings only left-out pages showed, which the Split, Extract and Delete pages and the Privacy draft say

#### Scenario: Same instances for every file

- **WHEN** Split PDF, Extract pages and Delete pages run on `text.pdf`, a file with shared resources and the crafted file
- **THEN** each job starts the same number of qpdf instances
