## MODIFIED Requirements

### Requirement: A damaged file

When a file cannot be read as a PDF the page SHALL say that the file is damaged, name it, and offer to carry on without it. It MUST NOT offer a link to a tool that is not published. (SPEC.md: States every tool handles; openspec: tool-registry, related tools and held tools)

#### Scenario: A damaged file is chosen with others

- **WHEN** a visitor chooses two good files and one that is cut off part way
- **THEN** the page says "part-3.pdf is damaged and cannot be read.", lists the two good files, and offers "Leave this file out"

#### Scenario: A damaged file is chosen on its own

- **WHEN** a visitor chooses only one file and it is damaged
- **THEN** the page says it is damaged and cannot be read, offers no "Leave this file out" button, and returns to the file picker

#### Scenario: Only one good file is left

- **WHEN** a visitor chooses one good file and one damaged file
- **THEN** the page says the second is damaged, and leaving it out returns to one file, which asks for at least one more

#### Scenario: Repair PDF is not published

- **WHEN** a file is damaged and Repair PDF is not published in the build: it has no registry entry, or it is held back (the published build while launch ships Phase 1 only)
- **THEN** no Repair sentence or link to Repair PDF is shown

#### Scenario: Repair PDF is published

- **WHEN** a file is damaged in the full test build, where Repair PDF is published
- **THEN** the notice shows the Repair sentence and link of the `tool-page` capability after "Leave this file out"
