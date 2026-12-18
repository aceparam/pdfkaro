## MODIFIED Requirements

### Requirement: Only what draws a PNG reaches pdf-lib

A PNG SHALL reach pdf-lib's decoder only on the decode path of the shared PNG step, and then rebuilt from its IHDR, PLTE, tRNS, IDAT and IEND chunks only, so pdf-lib never reads a text chunk, an animation chunk or a colour profile. A PNG with a second IHDR before its IEND SHALL be damaged. (SPEC.md: Privacy, limits and security; CLAUDE.md entry 60)

#### Scenario: A bomb in a text chunk

- **WHEN** a 1 by 1 PNG whose `zTXt` chunk inflates to 20 MB is converted
- **THEN** its picture goes into the PDF without that chunk, and the PDF passes `qpdf --check`

#### Scenario: A second header

- **WHEN** a PNG whose first IHDR says 1 by 1 pixel and whose second says 30,000 by 30,000 pixels at 1 bit is listed
- **THEN** it is shown as damaged, and an engine sent it refuses it before any of its data is inflated or decoded

## ADDED Requirements

### Requirement: A plain PNG goes in as stored

A PNG that is not interlaced, has no alpha channel and no `tRNS` chunk, and has 8 bits or fewer per sample SHALL keep its own packed image data, byte for byte, with no decoding or packing: grey stays grey and a palette stays a palette. Pixels SHALL be the same as before this change. (SPEC.md: Definition of done, "Produces a correct result"; CLAUDE.md entry 70)

#### Scenario: A plain PNG

- **WHEN** `palette.png`, `grey-profile.png`, `animated.png` and a 6,000 by 6,000 RGB PNG of identical two-valued rows (120 KB) are converted
- **THEN** each image stream holds the PNG's own IDAT bytes with `/Predictor 15`, PDF.js draws every pixel as pdf-lib decodes it, and the job on the 120 KB file ends within its same-run reference bound and under 30 s in Node, where `main` took about 20 s

### Requirement: A PNG is passed through only when it reads strictly

A plain PNG SHALL be passed through only when the browser's strict decompressor reads its data to exactly the size its header gives, every row has a filter type from 0 to 4, its Adler-32 matches and its zlib header is plain. Any other PNG SHALL be decoded as today. (SPEC.md: Definition of done, "Output passes `qpdf --check`")

#### Scenario: A PNG the strict decompressor refuses

- **WHEN** a plain PNG whose data fflate reads but strict zlib refuses (a wrong Adler-32, or junk after the end of its stream) is converted
- **THEN** it is decoded and packed as a decoded PNG, and every Flate stream in the PDF reads under strict zlib

### Requirement: Packing a PNG is bounded

A decoded PNG SHALL be packed by pdf-lib's own packing only while the job's pdf-lib packing budget, 32 MiB of colour and alpha data, holds the whole picture. Otherwise it SHALL be packed at level 1 by the site's own writer, into the same image and soft-mask dictionaries. (CLAUDE.md entries 68 to 70)

#### Scenario: Ordinary pictures

- **WHEN** every picture in `tests/fixtures/pictures/` that converts today is converted alone
- **THEN** each decoded PNG's output is byte for byte as before, each passed-through PNG's is listed in the change's record, and every PDF passes `qpdf --check`

#### Scenario: Pictures that pack slowly

- **WHEN** RGBA PNGs of identical two-valued rows (153 KB each, about 137 MiB unpacked) are converted, as many as the picture work budget holds
- **THEN** pdf-lib packs at most 32 MiB of them, and the job ends within its same-run reference bound and under 30 s in Node

### Requirement: A job's picture work is bounded

Before any picture is decoded, the job SHALL count every PNG's work from its header. Past the budget, the job SHALL stop with the over-budget sentence and keep the list as it was. A PNG first counted as passed through that is then decoded SHALL be counted again as decoded. (SPEC.md: Privacy, limits and security; States every tool handles, "Engine fails"; CLAUDE.md entry 70)

#### Scenario: Crafted pictures past the budget

- **WHEN** enough crafted RGBA PNGs to pass the budget are listed and "Convert and download" is pressed
- **THEN** within a second, before any picture is decoded, the page says "These files would take this tool past what it can convert in one go. Convert fewer files at a time." and the list is as it was

#### Scenario: Ordinary sets still convert

- **WHEN** the ordinary sets named in the change's design are converted
- **THEN** none is refused, and each gives a PDF

#### Scenario: Requests stay as they were

- **WHEN** the no-upload and uniform-requests tests run for `/jpg-to-pdf`, `/png-to-pdf` and `/image-to-pdf`
- **THEN** they pass with the same request lists as before, and no request carries a picture's contents or name
