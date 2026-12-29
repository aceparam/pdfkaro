## ADDED Requirements

### Requirement: The text of two PDFs compared

Compare two PDFs, at `/compare-pdf`, SHALL take two PDFs and list the lines of text only the first holds and only the second holds, with their pages, on the page and as a text file. It SHALL compare the whole text, so that a page put in is found once. (SPEC.md: Tool catalogue, Read and check)

#### Scenario: A page is put in

- **WHEN** the second file is the first with a page added in the middle
- **THEN** only that page's lines are listed, as added

#### Scenario: The same text

- **WHEN** both files hold the same text
- **THEN** the page says the text is the same and that pictures and layout were not compared

#### Scenario: A line broken elsewhere

- **WHEN** the same words are broken into lines in another place
- **THEN** they are not listed

### Requirement: Changes are told without colour

Each changed line SHALL carry the word "Removed" or "Added", and a line through or under it. Colour MUST NOT be the only sign. (SPEC.md: Look and feel)

#### Scenario: A screen reader reads the list

- **WHEN** a removed line is reached
- **THEN** the word "Removed" is read with it

### Requirement: What is not compared is said

The page and every result SHALL say that pictures, drawings and layout are not compared, and SHALL name the pages whose text could not be read. (SPEC.md: Page text)

#### Scenario: Two scans

- **WHEN** neither file holds text
- **THEN** the page says no text was found and does not say the files are the same

### Requirement: The comparison is bounded

A job SHALL stop with a sentence past 32 MiB of text or 400,000 lines in one file, and the search for changes SHALL be bounded, listing a stretch past the bound whole. (SPEC.md: Privacy, limits and security)

#### Scenario: Two long files with nothing in common

- **WHEN** each file holds many lines and no line is in both
- **THEN** the job ends in seconds with the lines listed as removed and added

### Requirement: Exactly two files

The main button SHALL wait until two files are listed, and SHALL wait with a sentence while there are more. (SPEC.md: Tool page anatomy)

#### Scenario: A third file

- **WHEN** three PDFs are listed
- **THEN** the main button is unavailable and the page says to remove the others
