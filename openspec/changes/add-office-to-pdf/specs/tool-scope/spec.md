## MODIFIED Requirements

### Requirement: Browser first

A tool SHALL run in the visitor's browser unless it cannot. Word, Excel, PowerPoint and Web page to PDF, and PDF to Word, Excel and PowerPoint, SHALL run in the browser although the catalogue marks them "Server" (owner, 31 Dec 2026, "Your files are not uploaded", and 2 Jan 2027). (SPEC.md: What we are building, rule 2)

#### Scenario: A browser tool is designed

- **WHEN** a design for a tool marked "Browser" is written
- **THEN** it processes the file in a Web Worker on the visitor's device and makes no upload

#### Scenario: A converter of Office files runs

- **WHEN** any of the seven converters runs
- **THEN** the file is read and the new one made in a Web Worker, with no upload

### Requirement: PDF to Office tools state their limits

PDF to Word, PDF to Excel and PDF to PowerPoint SHALL use this site's own open conversion until the owner decides otherwise, and each page SHALL say the tool works best on simple text documents. (SPEC.md: Scope notes; Open decisions)

#### Scenario: A PDF to Word page is read

- **WHEN** a visitor opens PDF to Word
- **THEN** the page says the tool works best on simple text documents
