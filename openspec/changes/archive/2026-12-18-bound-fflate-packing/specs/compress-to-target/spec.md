## ADDED Requirements

### Requirement: Each lossless picture's packing level is settled in the plan

The plan SHALL ask, per lossless candidate, one deflate grant covering every encode it may make (the measuring pass and up to three writes), so every encode of a picture packs at the same level, and its measured size equals its written size. The plan SHALL weight each lossless candidate's work by its colour components (`losslessPixelCost` 25 per pixel and component), so its work budget bounds RGB and CMYK pictures as it bounds grey ones. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Measured equals written

- **WHEN** a lossless picture is measured and then written, once under a grant and once past the allowance
- **THEN** each written size equals its measured size

#### Scenario: Pictures that pack slowly

- **WHEN** a file of a few MB holding many lossless pictures of two-valued pixels drawn at 300 ppi is made to fit 20,000 bytes
- **THEN** the job ends within its bound and under 30 s in Node

#### Scenario: RGB pictures that fill the plan's budget

- **WHEN** a file of RGB lossless pictures of two-valued bytes, whose plan fills more than 90% of the work budget for its size, is made to fit 20,000 bytes
- **THEN** the job ends within its same-run reference bound and under 30 s in Node

### Requirement: The plan's budget grows with the file

The plan's work budget SHALL be 12,000,000,000 units plus 300 for each byte of the file, in the same component-weighted units. (CLAUDE.md entry 69)

#### Scenario: Ordinary lossless scans

- **WHEN** the 106 MB lossless scans are made to fit 100 KB
- **THEN** the plan keeps all 12 pictures at every step, and the file given is the same as before this change
