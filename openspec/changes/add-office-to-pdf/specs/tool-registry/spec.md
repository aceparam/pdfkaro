## MODIFIED Requirements

### Requirement: Registry entries match the catalogue

Each registry entry SHALL use the name, URL, group, "runs in" value and phase given for that tool in the "Tool catalogue" tables of `SPEC.md`, except that the seven converters of Office files and saved web pages run in the browser where the catalogue says "Server" (owner, 2 Jan 2027). A tool MUST NOT be added to the registry unless it is in the catalogue. (SPEC.md: Tool catalogue)

#### Scenario: An entry is checked against the catalogue

- **WHEN** a registry entry is reviewed
- **THEN** its slug, group, runs-in value and phase equal the catalogue row for that tool, or the exception above

#### Scenario: A tool is not in the catalogue

- **WHEN** a change proposes a tool that the catalogue does not list
- **THEN** the change is stopped and the owner is asked

## ADDED Requirements

### Requirement: The converters are declared in catalogue order

Word, Excel, PowerPoint and Web page to PDF SHALL follow WebP and TIFF to PDF, and PDF to Word, Excel and PowerPoint SHALL come before PDF to Markdown, held until the owner releases them. The three of phase 3 MAY be built before the phase 2 gate, at the owner's word of 2 Jan 2027, which passes no gate. (SPEC.md: Tool catalogue; Build phases)

#### Scenario: The registry is read

- **WHEN** the registry test runs
- **THEN** it finds the seven in that order, with its phase from the catalogue

### Requirement: Words for an Office file turned away

A tool SHALL declare a heading and advice for each reason its engine can turn an Office file or saved page away, and SHALL declare none otherwise. (SPEC.md: Tool page anatomy, states)

#### Scenario: An engine gains a reason with no words

- **WHEN** an engine declares the `office` outcome and its tool has no `office` words
- **THEN** the registry test fails and names the tool
