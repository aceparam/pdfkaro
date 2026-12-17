## ADDED Requirements

### Requirement: Kept shared resources are said where they happen

Split PDF, Extract pages and Delete pages SHALL each say that a new file can keep pictures, fonts and drawings only left-out pages showed, and the Privacy draft SHALL say so whenever any of the three is published. A test SHALL fail, naming the page, if any of these sentences is missing while the three tools are published. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: A sentence is removed

- **WHEN** the kept-resources sentence is removed from one of the three pages or from the Privacy draft
- **THEN** the guard test fails, naming the page
