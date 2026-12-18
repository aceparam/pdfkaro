## ADDED Requirements

### Requirement: qpdf packs at level 1 unless granted

Every qpdf call SHALL start with `--compression-level=1` (`quickPack`), put there by the qpdf wrapper, or with `--compression-level=6` (`grantedPack`) when it holds a grant from the job's packing allowance (`pack.ts`: 32 MiB plus 8 times the job's input size). A grant SHALL be asked only by a write that can count what it packs. No engine SHALL ask qpdf for level 9. (SPEC.md: Definition of done; CLAUDE.md entry 68)

#### Scenario: A plain copy of data that packs slowly

- **WHEN** a page tool copies a file of about 3.2 MB holding 200 MiB of two letters repeating every 2,000 bytes behind `[/FlateDecode]`
- **THEN** the copy packs at level 1 and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: Object text that packs slowly

- **WHEN** Rotate PDF or Add page numbers runs on a file of about 169 KB holding a 30 MiB string inside an object stream
- **THEN** each write packs at level 6 only within the allowance and at level 1 past it, and the job ends within its same-run bound (1.5 × a same-run reference that packs fast, plus the granted level-6 time, plus the level-1 time, plus 2 s; see the design's timed tests and build decisions) and under 30 s in Node

#### Scenario: Ordinary files

- **WHEN** every engine runs on every file in `tests/fixtures/`
- **THEN** outputs are byte for byte as before except those listed in the change's record, and every output passes `qpdf --check`

### Requirement: The packing guard

A guard test SHALL scan every `.ts` file under `src/engines/` and `src/workers/`, comments aside. It SHALL fail on a quoted `--compression-level` outside `quickPack` and `grantedPack` in `qpdf.ts`, on `compressionLevel`, and on a grant made or cast outside `pack.ts`, each with a positive control. An argument-capture test below the wrapper SHALL check that every qpdf call of every engine carries exactly one of the two, `grantedPack` only with a grant. (CLAUDE.md entry 68)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** every forbidden form is absent, each positive control is found, and every captured write is at level 1 or granted
