## MODIFIED Requirements

### Requirement: A damaged file

When the file cannot be read as a PDF the page SHALL say it is damaged and cannot be read, name it, and offer "Choose another file", which returns to the file picker. It MUST NOT link to a tool that is not published. (SPEC.md: States every tool handles, Damaged file; openspec: tool-registry, held tools)

#### Scenario: A damaged file is chosen

- **WHEN** a visitor chooses a file that is cut off part way
- **THEN** the page says "part-3.pdf is damaged and cannot be read.", shows no pages, and offers "Choose another file"

#### Scenario: Repair PDF is not published

- **WHEN** the file is damaged and Repair PDF is not published in the build: it has no registry entry, or it is held back (the published build while launch ships Phase 1 only)
- **THEN** no Repair sentence or link to Repair PDF is shown

#### Scenario: Repair PDF is published

- **WHEN** the file is damaged in the full test build, where Repair PDF is published
- **THEN** the notice shows the Repair sentence and link of the `tool-page` capability after "Choose another file"
