## ADDED Requirements

### Requirement: Lossless pictures pack within the allowance

Each lossless picture Compress PDF makes smaller SHALL be packed by our deflate at level 6 when its unpacked size fits what is left of the job's packing allowance, and at level 1 past it; the replacement is still used only when smaller. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Pictures that pack slowly

- **WHEN** a file of about 1.3 MB holding lossless pictures of two-valued pixels drawn at 300 ppi is compressed
- **THEN** pictures past the allowance pack at level 1, the job ends within its same-run reference bound and under 30 s in Node, and the output passes `qpdf --check`

#### Scenario: An ordinary picture

- **WHEN** `compress-lossless.pdf` is compressed
- **THEN** its picture packs at level 6 under a grant
