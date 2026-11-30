## ADDED Requirements

### Requirement: Extract images is one tool with one page

Extract images SHALL be one registry entry, `extract-images`, in the "Convert from PDF" group after PDF to text, with the one page `/extract-images-from-pdf`. The group's hub words SHALL name the pictures inside a PDF as well as pictures of pages and text, still say that the file stays on the device, and still pass the registry test's limits. (SPEC.md: Tool catalogue; SEO, Site-wide; add-search-basics: a tool that joins a group with a hub updates that group's words)

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `extract-images` counts at the catalogue place of Extract images, after PDF to text, and its phase is 2

#### Scenario: The hub page is built

- **WHEN** the "Convert from PDF" hub page is built
- **THEN** it lists PDF to JPG, PDF to PNG, PDF to text and Extract images in that order, its sentence and description name the pictures inside a PDF, and its title is under 60 characters and its description under 155

#### Scenario: Related tools

- **WHEN** the page's related links are built
- **THEN** it shows four to six links to published tools, never to itself, and a related tool named in the entry that is not yet published is not shown
