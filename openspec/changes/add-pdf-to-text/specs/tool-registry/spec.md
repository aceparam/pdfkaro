## ADDED Requirements

### Requirement: PDF to text is one tool with one page

PDF to text SHALL be one registry entry, `pdf-to-text`, in the "Convert from PDF" group after PDF to JPG and PDF to PNG, with the one page `/pdf-to-text`. The group's hub words SHALL name text as well as pictures, still say that the file stays on the device, and still pass the registry test's limits. (SPEC.md: Tool catalogue; SEO, Site-wide; add-search-basics: a tool that joins a group with a hub updates that group's words)

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `pdf-to-text` counts at the catalogue place of PDF to text, after PDF to PNG, and its phase is 2

#### Scenario: The hub page is built

- **WHEN** the "Convert from PDF" hub page is built
- **THEN** it lists PDF to JPG, PDF to PNG and PDF to text in that order, its sentence and description name pictures and text, and its title is under 60 characters and its description under 155

#### Scenario: Related tools

- **WHEN** the page's related links are built
- **THEN** it shows four to six links to published tools, never to itself, and a related tool named in the entry that is not yet published is not shown
