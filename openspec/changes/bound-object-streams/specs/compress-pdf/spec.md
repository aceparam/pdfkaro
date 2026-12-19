## ADDED Requirements

### Requirement: The job's openings of the file are bounded

The job SHALL count the file's object streams at its start and spend at most 8 budgets on qpdf calls that open the visitor's bytes, holding one opening back for its final write. When the next picture batch would pass that, it SHALL fetch no more, keep the remaining pictures as they were, and give the existing note that some parts were left as they were. (SPEC.md: Privacy, limits and security)

#### Scenario: Many pictures in a packed file

- **WHEN** Compress PDF is run on a crafted file that counts just under its budget and holds 2,000 candidate pictures
- **THEN** the job stops fetching batches at 8 budgets, writes the file, shows the kept note first, ends within a same-run bound under 30 s, and the output passes `qpdf --check`

#### Scenario: Ordinary files

- **WHEN** Compress PDF is run on every file in `tests/fixtures/`
- **THEN** every output is byte for byte what it was before this change, apart from the trailer `/ID`, and the qpdf instance count is unchanged
