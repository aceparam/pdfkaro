## ADDED Requirements

### Requirement: Our deflate packs at level 1 unless granted

Every zlib stream an engine writes through fflate SHALL go through `ZlibWriter` in `zlib.ts`, at level 1, or at level 6 when it holds an unused grant from the job's packing allowance (`pack.ts`, the one allowance qpdf's writes also take from). A grant SHALL be asked, before the writer starts, for the bytes it will push. No engine SHALL deflate at level 9. (SPEC.md: Definition of done; CLAUDE.md entries 68 and 69)

#### Scenario: A drawing stream that packs slowly

- **WHEN** Grayscale PDF edits a crafted drawing stream of two-valued string text larger than the job's allowance
- **THEN** the stream packs at level 1, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: A TIFF page that packs slowly

- **WHEN** WebP and TIFF to PDF converts a small TIFF whose page decodes to more two-valued samples than the job's allowance
- **THEN** the page packs at level 1, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: Ordinary files

- **WHEN** every engine runs on every file in `tests/fixtures/`
- **THEN** outputs are byte for byte as before except those listed in the change's record, and every PDF output passes `qpdf --check`

### Requirement: The deflate guard

A guard test SHALL scan every `.ts` file under `src/engines/` and `src/workers/`, comments aside, and fail on a `level` given to fflate's `Deflate` or a numeric level given to `ZlibWriter` outside `zlib.ts`, and on any fflate level other than 0 outside it, each with a positive control. (CLAUDE.md entry 69)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** every forbidden form is absent and each positive control is found
