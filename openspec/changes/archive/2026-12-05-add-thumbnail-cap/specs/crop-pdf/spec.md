## ADDED Requirements

### Requirement: A page past PDF.js's bounds is left as it is

A page whose measuring passes PDF.js's bounds for one drawing (tool-engines: PDF.js's work is bounded) SHALL be left as it is, like a page that cannot be measured safely, and every other page SHALL be measured on its own. When opening the file passes a bound, every page of that run and of every later run SHALL be left as it is, without opening the file again, and the job SHALL go on. (SPEC.md: What we are building, rule 4; Privacy, limits and security)

#### Scenario: One page past the bounds

- **WHEN** a three-page file with wide margins whose page 2 also holds a drawing that unpacks to 1 GiB is cropped
- **THEN** pages 1 and 3 are cut as today, page 2 is left as it is, and the job ends within 10 seconds

#### Scenario: Every page past the bounds

- **WHEN** every page of a file passes the bounds
- **THEN** no page is cut and the page says "No pages were cropped."

#### Scenario: Opening past the bounds

- **WHEN** opening the file in PDF.js passes a bound
- **THEN** no page of that run or of any later run is cut, the file is not opened again for the later runs, the job does not fail with "too much drawing", and when no page is cut the page says "No pages were cropped."

#### Scenario: Ordinary files

- **WHEN** every file in `tests/fixtures/` is cropped
- **THEN** every output is byte for byte the same as before this change, apart from the trailer `/ID`
