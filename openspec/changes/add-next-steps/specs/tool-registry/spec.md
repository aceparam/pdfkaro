# Spec Delta

## ADDED Requirements

### Requirement: Next steps are chosen in the registry

Each registry entry SHALL name its next steps: at most three catalogue pages, in the order the result shows them, none repeated and none a page of the same tool. A page SHALL link only to the next steps that are published. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: Too many next steps

- **WHEN** an entry names four next steps, names one twice, or names one of its own pages
- **THEN** the registry test fails and names the tool

#### Scenario: A next step is not published yet

- **WHEN** an entry names a catalogue page that has no registry entry
- **THEN** the registry test passes, and no page links to it until it is published

### Requirement: A next step takes what each page gives

For each page of a tool, judged by that page's own output extension, every published next step SHALL accept at least one kind of file the page can give, by the next step's own accepted types. A page that can give a PDF SHALL have at least one published next step. A page that gives only text MAY have none. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1)

#### Scenario: A next step that cannot take the file

- **WHEN** PDF to text names Merge PDF as a next step
- **THEN** the registry test fails, because no output of PDF to text is a PDF

#### Scenario: A page that forgets its next steps

- **WHEN** a published tool whose pages give PDFs names no next step
- **THEN** the registry test fails and names the tool and page

#### Scenario: A page that gives text

- **WHEN** PDF to text names no next step
- **THEN** the registry test passes

#### Scenario: Each page is judged by its own output

- **WHEN** PDF to JPG and PNG names a step that takes JPG but not PNG
- **THEN** the registry test fails for `/pdf-to-png` and names that page

### Requirement: A page that gives pictures names Image to PDF

A page that can give a picture SHALL name Image to PDF (`image-to-pdf`) as a next step, so a single JPG or PNG lists it. (SPEC.md: Tool page anatomy, 6; CLAUDE.md: Owner decisions, 7 Dec 2026, "A single picture links Image to PDF")

#### Scenario: Pages that give pictures

- **WHEN** PDF to JPG and PNG or Extract images does not name Image to PDF
- **THEN** the registry test fails and names the tool and page
