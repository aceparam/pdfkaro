## ADDED Requirements

### Requirement: The converters are declared in catalogue order

Word, Excel, PowerPoint and Web page to PDF SHALL follow WebP and TIFF to PDF, and PDF to Word, Excel and PowerPoint SHALL come before PDF to Markdown, each held. The three of phase 3 MAY be built before the phase 2 gate, at the owner's word of 2 Jan 2027, which passes no gate. (SPEC.md: Tool catalogue; Build phases)

#### Scenario: The registry is read

- **WHEN** the registry test runs
- **THEN** it finds the seven in that order, each held, with its phase from the catalogue

### Requirement: Words for an Office file turned away

A tool SHALL declare a heading and advice for each reason its engine can turn an Office file or saved page away, and SHALL declare none otherwise. (SPEC.md: Tool page anatomy, states)

#### Scenario: An engine gains a reason with no words

- **WHEN** an engine declares the `office` outcome and its tool has no `office` words
- **THEN** the registry test fails and names the tool
