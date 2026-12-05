## ADDED Requirements

### Requirement: A page with too much drawing on it

When reading a page's text passes PDF.js's bounds for one reading (tool-engines: PDF.js's work is bounded), the job SHALL stop, give no file, and say which page, with what to do, keeping the file. (SPEC.md: States every tool handles, Failed; Privacy, limits and security)

#### Scenario: A page drawing that unpacks to 1 GiB

- **WHEN** a three-page file whose page 2 drawing unpacks to 1 GiB is converted to text
- **THEN** within 10 seconds the job stops, no file is given, and the page says "Page 2 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest."

#### Scenario: Opening the file passes a bound

- **WHEN** PDF.js passes a bound while opening the file for the job
- **THEN** the job stops, no file is given, and the page says "A page of this file has too much drawing on it to convert here. Split the file, and convert the parts one at a time.", naming no page to delete

#### Scenario: Keyboard and screen reader

- **WHEN** the job stops this way
- **THEN** the sentence is read by the page's status announcement and focus moves as for any failed job, with "Go back to your file" reachable by keyboard

#### Scenario: Ordinary files

- **WHEN** every file in `tests/fixtures/` that this tool reads today is read
- **THEN** every text file is byte for byte the same as before this change
