## ADDED Requirements

### Requirement: Flate streams are packed again within a budget

Before writing with `--recompress-flate`, the engine SHALL count, on a qpdf instance it already starts, the weighted work of every Flate stream that option unpacks, stopping at 256 MiB plus 32 times the file's size. Past it, or with no listing, the file SHALL be written without `--recompress-flate`, and the result SHALL say, first among its notes and beside "could not be made smaller", that some parts were left as they were. (SPEC.md: Privacy, limits and security)

#### Scenario: A crafted predictor stream

- **WHEN** a file of about 70 KB holds a Flate stream with `/Predictor 2` at 1 bit that unpacks to 64 MiB and Compress PDF is run on it
- **THEN** no write uses `--recompress-flate`, the job ends within a same-run reference bound, the result shows the note first, and the output passes `qpdf --check`

#### Scenario: No smaller file

- **WHEN** the fallback ran and the file comes out no smaller
- **THEN** the "could not be made smaller" advice is followed by the same sentence

#### Scenario: Ordinary files

- **WHEN** Compress PDF is run on every file in `tests/fixtures/`
- **THEN** every output is byte for byte what it was before this change, apart from the trailer `/ID`, and the qpdf instance count is unchanged
