## ADDED Requirements

### Requirement: A result shown on the page

A tool whose result is a report SHALL show it under Download, read from the same text file Download gives, as headings and labelled lines set as text. The page SHALL show the first part of a very long report and say so. It MUST be forgotten on "Start again" and on leaving. (SPEC.md: Tool page anatomy, 6)

#### Scenario: A report is shown

- **WHEN** Page count and file info finishes
- **THEN** the list is on the page and Download gives the same list

#### Scenario: Words that look like HTML

- **WHEN** a report holds `<b>`
- **THEN** it shows as those letters

### Requirement: A file with characters a tool cannot write

A file turned away for its characters SHALL be named with up to five of them and the number of the others, with the tool's advice, and SHALL hold no main button. (SPEC.md: Tool page anatomy, states)

#### Scenario: Characters that cannot be shown alone

- **WHEN** one is a control character or a combining mark
- **THEN** it is named by its number, such as U+094D

### Requirement: An output that is Markdown

A Markdown output SHALL be named `report.md` and carry the type `text/markdown;charset=utf-8`. (SPEC.md: Details that apply everywhere)

#### Scenario: A Markdown file is downloaded

- **WHEN** `report.pdf` is converted to Markdown
- **THEN** the download is `report.md`
