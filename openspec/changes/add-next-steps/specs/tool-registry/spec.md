# Spec Delta

## ADDED Requirements

### Requirement: Next steps are chosen in the registry

Each registry entry SHALL name its next steps: at most three catalogue pages, in the order the result shows them, none repeated and none a page of the same tool. A page SHALL link only to the next steps that are published. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1)

#### Scenario: Too many next steps

- **WHEN** an entry names four next steps, names one twice, or names one of its own pages
- **THEN** the registry test fails and names the tool

#### Scenario: A next step is not published yet

- **WHEN** an entry names a catalogue page that has no registry entry
- **THEN** the registry test passes, and no page links to it until it is published

### Requirement: A next step takes what the tool gives

Every published next step SHALL accept at least one kind of file its tool can give, judged by the page's own accepted types. A tool SHALL name at least one published next step whenever another published tool accepts a kind of file it gives. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1)

#### Scenario: A next step that cannot take the file

- **WHEN** PDF to text names Merge PDF as a next step
- **THEN** the registry test fails, because no output of PDF to text is a PDF

#### Scenario: A tool that forgets its next steps

- **WHEN** a published tool that gives PDFs names no next step
- **THEN** the registry test fails and names the tool

#### Scenario: A tool whose output no tool takes

- **WHEN** PDF to text names no next step and no published tool accepts text
- **THEN** the registry test passes

#### Scenario: A tool that gives pictures

- **WHEN** PDF to JPG and PNG names `/image-to-pdf`, which accepts JPG and PNG
- **THEN** the registry test passes for both of its pages
