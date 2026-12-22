## ADDED Requirements

### Requirement: Lossless pictures are packed within bounds

Each lossless picture Compress PDF makes smaller SHALL be packed within the job's packing allowance: at level 1 with no deflate grant when the final qpdf write packs streams again (`--recompress-flate`), then replacing the picture whatever its level-1 size, as the final write judges the whole file; otherwise at level 6 under a deflate grant asked after it decodes, at level 1 past the allowance, replacing it only when smaller. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Many pictures that pack slowly

- **WHEN** a file of a few MB holding many lossless pictures of two-valued pixels drawn at 300 ppi is compressed
- **THEN** the job ends within its bound (the reference, the granted level-6 time and the budget's measured worst time) and under 30 s in Node, the result carries the `'kept'` note, and any file given passes `qpdf --check`

#### Scenario: Ordinary lossless scans

- **WHEN** the 106 MB lossless scans are compressed
- **THEN** every picture made smaller on `main` is made smaller, and the final write holds a grant

#### Scenario: Near-white grey scans

- **WHEN** a file of 12 near-white grey A4 scans stored without loss is compressed
- **THEN** a smaller file is given, every picture is made smaller, no picture's deflate holds a grant, and the final write holds one

### Requirement: A lossless work budget

A job-wide lossless work budget of 576 MiB plus 16 × the file's size, counted from dictionaries before any raw data, SHALL leave pictures past it as they were, and the job SHALL then send the existing `'kept'` signal, so the result shows the existing note. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Past the budget

- **WHEN** a file's lossless pictures, largest first, pass the budget
- **THEN** those past it are left as they were and the result carries the `'kept'` note
