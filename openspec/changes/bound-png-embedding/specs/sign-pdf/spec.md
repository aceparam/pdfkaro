## ADDED Requirements

### Requirement: The signature PNG goes in through the bounded step

A signature PNG SHALL go into the file through the same shared step as Image to PDF: passed through as stored when it is a plain PNG that reads strictly, otherwise decoded by pdf-lib and packed within the job's pdf-lib packing budget, or at level 1 past it. Its existing 512 MiB work budget, words and outcomes SHALL stay as they are, and no picture that budget allows SHALL reach the picture work budget. (CLAUDE.md entries 60 and 70; SPEC.md: Definition of done)

#### Scenario: A signature that packs slowly

- **WHEN** a 6,000 by 6,000 RGBA signature PNG of identical two-valued rows (153 KB, within the 512 MiB budget) is placed on a one-page PDF carrying a 16 MB attachment, so its size budget holds the signature packed at level 1
- **THEN** the job ends within its same-run reference bound and under its ceiling of 30 s plus 0.11 s for each MB of PNG data past 8 MiB in Node, where `main` took about 26 s, and the signature is drawn with its see-through parts

#### Scenario: A large decoded signature on a small PDF

- **WHEN** the same signature, whose decoded colour and alpha pass pdf-lib's 16 MiB packing allowance, is placed on a small PDF such as `text.pdf`
- **THEN** it is packed at level 1, larger than pdf-lib's level 6 would make it, and the job can stop with the existing `picture-too-large` failure where `main` signed some PDFs of about 3.3 to 5.5 MB

#### Scenario: The largest signatures allowed

- **WHEN** the largest PNG of each colour type and depth that the 512 MiB budget allows is placed
- **THEN** the job never stops with the over-budget failure

#### Scenario: Ordinary signatures

- **WHEN** each picture in `tests/fixtures/pictures/` that signs today is placed on every PDF fixture
- **THEN** it reads with the same outcome, a decoded PNG's picture and soft mask are byte for byte as before, a passed-through PNG's are listed in the change's record, and every PDF passes `qpdf --check` and reads under strict zlib

#### Scenario: Nothing is uploaded

- **WHEN** the no-upload and uniform-requests tests run for `/sign-pdf`
- **THEN** they pass with the same request lists as before

### Requirement: Signature palette and transparency chunks a PNG can hold

A signature PNG SHALL be damaged when its PLTE is over 768 bytes or not a whole number of 3-byte entries, its tRNS is over 256 bytes on colour type 3, not exactly 2 bytes on type 0 or not exactly 6 on type 2, or it has any tRNS on types 4 and 6, so pdf-lib never copies such a chunk outside the picture work count. (bound-png-embedding, Build decision 19; SPEC.md: Privacy, limits and security)

#### Scenario: A 99 MB palette

- **WHEN** a 1 by 1 palette PNG with a 99 MB PLTE, or an RGBA PNG with a tRNS chunk, is chosen as the signature
- **THEN** it is refused as damaged when read, in well under a second, and a job sent it stops with `picture-refused`
