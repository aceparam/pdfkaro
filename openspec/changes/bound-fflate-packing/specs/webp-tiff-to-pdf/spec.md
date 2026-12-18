## ADDED Requirements

### Requirement: Packing is level 1 and counted

WebP and TIFF to PDF SHALL pack every stream at level 1, and SHALL charge what it packs against its decoding work budget, refusing a file past it with the existing over-budget words where the size is known from headers. (SPEC.md: Definition of done; CLAUDE.md entry 69. This narrows in effect the owner's 30 Nov 2026 limit of 2 GiB of decoding work a job: a 256 MiB Deflate page now counts 1,280 MiB.)

#### Scenario: Pages that pack slowly

- **WHEN** a TIFF of many pages of two-valued rows repeating every 32,000 bytes, at the full work budget, is converted
- **THEN** the job ends, or is refused, within 30 s in Node, or within the bound recorded in the change's record

#### Scenario: Ordinary pictures

- **WHEN** the largest 256 MiB page and 100 MB of 25 pages are converted
- **THEN** they convert as before, with outputs listed in the change's record

### Requirement: A WebP is charged what is packed

A WebP SHALL be charged for packing exactly what its job packs: three bytes a drawn pixel for a lossless picture, one for an alpha channel, and its colour profile. (CLAUDE.md entry 69)

#### Scenario: What a WebP is charged

- **WHEN** a lossy WebP with no alpha, a lossy WebP with alpha, and lossless WebPs with and without alpha are read
- **THEN** each is charged for packing exactly the bytes its job pushes through our deflate
