## MODIFIED Requirements

### Requirement: Only server tools use the server

A file SHALL be sent to the server only by a tool the catalogue marks "Server" that this site does not run in the browser. The seven converters of Office files and saved web pages SHALL never send one. The server MUST NOT be built before phase 2, and the 17 launch tools run in the browser. (SPEC.md: Architecture and tech stack; Build phases; Tool catalogue)

#### Scenario: A browser tool runs

- **WHEN** any tool that runs in the browser runs
- **THEN** no request goes to the conversion server

#### Scenario: The launch site is built

- **WHEN** the phase 1 site is built
- **THEN** it needs no conversion server to work
