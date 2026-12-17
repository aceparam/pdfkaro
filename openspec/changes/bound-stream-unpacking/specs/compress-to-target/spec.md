## ADDED Requirements

### Requirement: Flate streams are packed again within a budget

Compress to a target size SHALL count Flate streams as Compress PDF does, once per job, before its first write, and every write in the job SHALL then leave out `--recompress-flate` when the count passed the budget, with the same note on a result under or over the target and beside "could not be made smaller". (SPEC.md: Privacy, limits and security)

#### Scenario: A crafted predictor stream

- **WHEN** the 70 KB predictor file is compressed toward 100 KB
- **THEN** no write uses `--recompress-flate`, the result shows the note, and the job ends within a same-run reference bound

#### Scenario: Ordinary files

- **WHEN** Compress to a target size is run on every file in `tests/fixtures/` at each target
- **THEN** every output is byte for byte what it was before this change, apart from the trailer `/ID`, and the qpdf instance count is unchanged
