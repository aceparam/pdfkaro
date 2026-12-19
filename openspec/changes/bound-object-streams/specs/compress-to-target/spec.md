## ADDED Requirements

### Requirement: The job's openings of the file are bounded

The job SHALL count the file's object streams at its start and spend at most 8 budgets on qpdf calls that open the visitor's bytes across its plan's raw reads and its writes, holding one opening back for each write it makes. Past that it SHALL read no more pictures, keep the rest as they were, and give the existing kept note. (SPEC.md: Privacy, limits and security)

#### Scenario: A packed file with many pictures

- **WHEN** Compress to a target size is run on a crafted file that counts just under its budget and holds 2,000 candidate pictures
- **THEN** no more than 8 budgets are spent, the job gives a file or no new file as its rules say, with the kept note, and ends within a same-run bound under 30 s

#### Scenario: Ordinary files

- **WHEN** it is run on every file in `tests/fixtures/` at each of its five targets
- **THEN** every outcome and output is what it was before this change, apart from the trailer `/ID`
