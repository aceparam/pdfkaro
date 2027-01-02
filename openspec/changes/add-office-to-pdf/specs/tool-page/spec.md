## ADDED Requirements

### Requirement: An Office file is turned away with its reason

A file in an older format or with a password, of another Office kind, with too much inside, or a Safari web archive SHALL be named with a sentence saying which and what to do, and SHALL leave no main button to press. The sentence SHALL give no number. (SPEC.md: Tool page anatomy, states)

#### Scenario: An old Word file

- **WHEN** `old.doc` is picked at `/word-to-pdf`
- **THEN** the page says "old.doc is in an older Word format, or has a password." and how to save a copy, and a screen reader hears it

### Requirement: Outputs that are Office files

An Office output SHALL be named `report.docx`, `report.xlsx` or `report.pptx`, carry that kind's own type, and show no next step, as no tool here takes one from a PDF tool's result. (SPEC.md: Details that apply everywhere; Tool page anatomy, 6)

#### Scenario: A Word document is downloaded

- **WHEN** `report.pdf` is converted to Word
- **THEN** the download is `report.docx` and no next step is listed
