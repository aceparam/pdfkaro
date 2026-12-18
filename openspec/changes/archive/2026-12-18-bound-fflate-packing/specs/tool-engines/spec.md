## ADDED Requirements

### Requirement: Our deflate packs at level 1 unless granted

Every zlib stream an engine writes through fflate SHALL go through `ZlibWriter` in `zlib.ts`, at level 1, or at level 6 when it holds a deflate grant with a use left from the job's packing allowance (`pack.ts`, the allowance qpdf's writes also take from). A deflate grant SHALL be asked for the bytes it will push, and a push past them SHALL fail with a fixed sentence. No engine SHALL deflate at level 9. (SPEC.md: Definition of done; CLAUDE.md entries 68 and 69)

#### Scenario: A drawing stream that packs slowly

- **WHEN** Grayscale PDF edits a crafted drawing stream of two-valued string text larger than the job's allowance
- **THEN** the stream packs at level 1, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: Ordinary files

- **WHEN** every engine runs on every file in `tests/fixtures/`
- **THEN** outputs are byte for byte as before except those listed in the change's record, and every PDF output passes `qpdf --check`

### Requirement: Grants keep to their packer

qpdf SHALL accept only an unused single-use grant, and `ZlibWriter` only a deflate grant, whose uses SHALL be a safe integer of at least 1. Only `qpdf.ts` and `zlib.ts` SHALL spend grants. `zlib.ts` SHALL import grants as a type only, so no built file is added and no page's requests change. (CLAUDE.md entry 69)

#### Scenario: A grant given to the other packer

- **WHEN** a deflate grant reaches qpdf, or a single-use grant reaches `ZlibWriter`
- **THEN** that call packs at level 1

#### Scenario: Requests stay as they were

- **WHEN** the no-upload and uniform-requests tests run for Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF, Extract images, Image to PDF and Sign PDF
- **THEN** they pass with the same request lists as before

### Requirement: The deflate guard

A guard test SHALL scan every `.ts` file under `src/engines/` and `src/workers/`, comments aside, and fail on a `level` given to fflate's `Deflate` outside `zlib.ts`, a numeric level given to `ZlibWriter`, any fflate level other than 0 outside `zlib.ts`, and a grant spent outside `qpdf.ts` and `zlib.ts`, each with a positive control. (CLAUDE.md entry 69)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** every forbidden form is absent and each positive control is found
