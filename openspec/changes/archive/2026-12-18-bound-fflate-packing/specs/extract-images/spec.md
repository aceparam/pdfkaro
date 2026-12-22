## ADDED Requirements

### Requirement: PNG packing is counted

Extract images SHALL charge the bytes its PNG writer packs, at level 1, against its work budget, so a file past it stops or is refused with the existing words. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Pictures that pack slowly

- **WHEN** a file of many pictures of two-valued rows, at the full work budget, is extracted
- **THEN** the job ends, or stops, within 30 s in Node, or within the bound recorded in the change's record

#### Scenario: Ordinary scans

- **WHEN** the 106 MB scans file is extracted
- **THEN** every picture extracted on `main` is extracted
