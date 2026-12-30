## ADDED Requirements

### Requirement: The Privacy draft covers the details tools

In a build that publishes them, the Privacy draft SHALL say what Edit metadata, Edit bookmarks and Remove metadata change and leave, where typed details, titles, lines and numbers go and when the page forgets them, and that a Remove metadata job's number of requests can tell the host roughly how much JPG data a file holds. (SPEC.md: Whole site)

#### Scenario: The launch build

- **WHEN** the published build is made while the five tools are held
- **THEN** its Privacy page names none of them

#### Scenario: The full test build

- **WHEN** the full test build is made
- **THEN** its Privacy page names each of them, and the guards in the unit tests check it
