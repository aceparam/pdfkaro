## ADDED Requirements

### Requirement: OCR's one request that follows a choice

The OCR job's requests SHALL depend only on the language the visitor picked, never on the file, and the tool page and the Privacy draft SHALL say that the language picked can be told from them. No word read from a page SHALL be sent, stored or logged. (SPEC.md: Privacy, limits and security; owner, 22 Nov 2026)

#### Scenario: A scan and a file with nothing to read

- **WHEN** the same language is picked for a scan, a file made of text and a file whose job fails
- **THEN** the same site files are requested for each

#### Scenario: Nothing read leaves the page

- **WHEN** a scan is read
- **THEN** no request, title, address, storage or console holds a word of it or its name
