## ADDED Requirements

### Requirement: Lossless pictures are packed within bounds

Each lossless picture Compress PDF makes smaller SHALL be packed at level 6 when its scaled unpacked size fits what is left of the job's packing allowance, asked after it decodes, and at level 1 past it. A job-wide lossless work budget, counted from dictionaries before any raw data, SHALL leave pictures past it as they were, and the job SHALL then send the existing `'kept'` signal, so the result shows the existing note. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Many pictures that pack slowly

- **WHEN** a file of a few MB holding many lossless pictures of two-valued pixels drawn at 300 ppi is compressed
- **THEN** the job ends within its bound (the reference, the granted level-6 time and the budget's measured worst time) and under 30 s in Node, the result carries the `'kept'` note, and any file given passes `qpdf --check`

#### Scenario: Ordinary lossless scans

- **WHEN** the 106 MB lossless scans are compressed
- **THEN** every picture made smaller on `main` is made smaller, and every picture's deflate holds a grant
