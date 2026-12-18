## ADDED Requirements

### Requirement: The signature PNG goes in through the bounded step

A signature PNG SHALL go into the file through the same shared step as Image to PDF: passed through as stored when it is a plain PNG, otherwise decoded by pdf-lib and packed within the job's pdf-lib packing budget, or at level 1 past it. Its existing 512 MiB work budget, words and outcomes SHALL stay as they are. (CLAUDE.md entries 60 and 70; SPEC.md: Definition of done)

#### Scenario: A signature that packs slowly

- **WHEN** a 6,000 by 6,000 RGBA signature PNG of identical two-valued rows (153 KB, within the 512 MiB budget) is placed on a small PDF
- **THEN** the job ends within its same-run reference bound and under 30 s in Node, where `main` took about 26 s, and the signature is drawn with its see-through parts

#### Scenario: Ordinary signatures

- **WHEN** each picture in `tests/fixtures/pictures/` that signs today is placed
- **THEN** it reads with the same outcome, a decoded PNG's picture and soft mask are byte for byte as before, and a passed-through PNG's are listed in the change's record

#### Scenario: Nothing is uploaded

- **WHEN** the no-upload and uniform-requests tests run for `/sign-pdf`
- **THEN** they pass with the same request lists as before
