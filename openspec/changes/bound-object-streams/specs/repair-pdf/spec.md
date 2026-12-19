## ADDED Requirements

### Requirement: Repair PDF counts the file before qpdf opens it in its job

Repair PDF's job SHALL count the visitor's file at its start: within the budget it SHALL use qpdf as before, its first qpdf call on those bytes held to the reading's 384 MiB growth limit; with a chain the count cannot read and nothing large found, as before; with a chain it cannot read and streams past the budget, it SHALL go straight to its pdf-lib route with no qpdf call on those bytes; past the budget it SHALL stop as too damaged. (SPEC.md: Privacy, limits and security)

#### Scenario: A file past the budget

- **WHEN** Repair PDF's job is given the 40-stream file without reading it first
- **THEN** the job stops as too damaged before any qpdf call on the file, within 3 s in Node

#### Scenario: A damaged file holding a large object stream

- **WHEN** Repair PDF's job is given a file whose chain cannot be read and which holds an object stream that unpacks past the budget
- **THEN** no qpdf call opens the file, and the job goes on through its pdf-lib route under its own guards

#### Scenario: Ordinary and damaged files

- **WHEN** Repair PDF reads and repairs every fixture and each of its damaged kinds
- **THEN** each outcome and output is what it was before this change, apart from the trailer `/ID`
