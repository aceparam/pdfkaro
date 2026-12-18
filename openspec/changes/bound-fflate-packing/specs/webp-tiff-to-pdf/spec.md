## ADDED Requirements

### Requirement: Packing is level 1 and counted

WebP and TIFF to PDF SHALL pack every stream at level 1, and SHALL charge what it packs against its decoding work budget, refusing a file past it with the existing over-budget words where the size is known from headers. (SPEC.md: Definition of done; CLAUDE.md entry 69; owner, 30 Nov 2026, the 2 GiB budget)

#### Scenario: Pages that pack slowly

- **WHEN** a TIFF of many pages of two-valued rows repeating about every 16,000 bytes, at the full work budget, is converted
- **THEN** the job ends, or is refused, within 30 s in Node, or within the bound recorded in the change's record

#### Scenario: Ordinary pictures

- **WHEN** the largest 256 MiB page and 100 MB of 25 pages are converted
- **THEN** they convert as before, with outputs listed in the change's record
