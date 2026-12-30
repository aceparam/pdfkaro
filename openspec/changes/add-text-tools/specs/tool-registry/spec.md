## ADDED Requirements

### Requirement: A group whose tools are all held

A group whose tools are all held SHALL have a hub page, a home heading and a sitemap entry in the full test build alone. (SPEC.md: Tool catalogue)

#### Scenario: Read and check while its tools are held

- **WHEN** both builds are made
- **THEN** `/read-and-check` is in the full test build and absent from the published build
