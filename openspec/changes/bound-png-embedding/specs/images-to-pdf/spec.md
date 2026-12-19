## MODIFIED Requirements

### Requirement: Only what draws a PNG reaches pdf-lib

A PNG SHALL reach pdf-lib's decoder only on the shared step's decode path, rebuilt from its IHDR, PLTE, tRNS, IDAT and IEND chunks only. A PNG SHALL be damaged when, before IEND, it repeats IHDR, PLTE or tRNS, has PLTE or tRNS after the first IDAT, or IDATs not consecutive; or when its PLTE is over 768 bytes or not whole entries, or its tRNS is over 256 bytes on type 3, not 2 on type 0, not 6 on type 2, or there at all on types 4 and 6. (SPEC.md: Privacy; entry 60)

#### Scenario: A bomb in a text chunk

- **WHEN** a 1 by 1 PNG whose `zTXt` chunk inflates to 20 MB is converted
- **THEN** its picture goes into the PDF without that chunk, and the PDF passes `qpdf --check`

#### Scenario: A second header

- **WHEN** a PNG whose first IHDR says 1 by 1 pixel and whose second says 30,000 by 30,000 pixels at 1 bit is listed
- **THEN** it is shown as damaged, and an engine sent it refuses it before any of its data is inflated or decoded

#### Scenario: Chunks out of order

- **WHEN** a PNG with a second PLTE, a second tRNS, a PLTE or tRNS after its first IDAT, or an IDAT after another chunk that follows an IDAT, is listed
- **THEN** it is shown as damaged, and no thumbnail or job decodes it

#### Scenario: Palette and transparency chunks a PNG cannot hold

- **WHEN** a 1 by 1 palette PNG with a 99 MB PLTE, a PNG with 257 palette entries or a 7-byte PLTE, a palette PNG with 257 bytes of tRNS, a grey PNG with 3 bytes of tRNS, an RGB PNG with 5, or an RGBA or grey-alpha PNG with any tRNS is listed
- **THEN** it is shown as damaged when read, before pdf-lib copies any of its chunks, and a job sent it fails before pdf-lib is given any of it

### Requirement: Very large pictures

A PNG of more than 50 million pixels SHALL be listed with a notice that names it, gives its pixels, and says the job may be slow or run out of memory, and the job SHALL still run unless the picture work budget refuses the file or the job. A failure then SHALL get the out-of-memory sentence. Its thumbnail SHALL NOT be drawn. (SPEC.md: Privacy, limits and security, Browser tools; departs from "There is no fixed size limit" as a limit on work, not file size)

#### Scenario: A PNG with very many pixels

- **WHEN** a 1 MB grey PNG that claims 16,000 by 16,000 pixels is listed
- **THEN** nothing is decoded on listing, its blank box stays, the notice "huge.png has 256 million pixels" says "Converting it may be slow, and a phone may run out of memory. You can still go ahead.", and the main button works

#### Scenario: A plain very large PNG converts

- **WHEN** `huge.png`, a grey PNG of 16,000 by 16,000 pixels, is converted
- **THEN** its own data goes into the PDF without being decoded, and the job gives a PDF

#### Scenario: It runs out of memory

- **WHEN** a decoded PNG of 60 million RGBA pixels is converted and the worker runs out of memory
- **THEN** the page says "Your browser ran out of memory. Try fewer pictures, or smaller ones." and the list is as it was

## ADDED Requirements

### Requirement: A plain PNG goes in as stored

A PNG that is not interlaced, has no alpha channel and no `tRNS` chunk, and has 8 bits or fewer per sample SHALL keep its own packed image data, byte for byte, with no decoding or packing: grey stays grey and a palette stays a palette. Pixels SHALL be the same as before this change. Every PDF object made for it SHALL be built from the library's values, never joined text. (SPEC.md: Definition of done, "Produces a correct result"; CLAUDE.md entry 70)

#### Scenario: A plain PNG

- **WHEN** `palette.png`, `grey-profile.png`, `animated.png` and a 6,000 by 6,000 RGB PNG of identical two-valued rows (120 KB) are converted
- **THEN** each image stream holds the PNG's own IDAT bytes with `/Predictor 15`, PDF.js draws every pixel as pdf-lib decodes it, and the job on the 120 KB file ends within its same-run reference bound and under 30 s in Node, where `main` took about 20 s

#### Scenario: A palette holding string marks

- **WHEN** a palette PNG whose palette bytes include `(`, `)`, `\`, CR and LF is converted
- **THEN** the palette's lookup is written as a stream packed at level 1, never as text, the PDF passes `qpdf --check`, and every pixel draws as pdf-lib decodes it

### Requirement: A PNG is passed through only when it reads strictly

A plain PNG SHALL be passed through only when the browser's strict decompressor reads its data to exactly the size its header gives, every row has a filter type from 0 to 4, its Adler-32 matches, its zlib header is plain, and the site's own count finds the stream ending exactly at the data's end. The check SHALL keep no decoded output. Any other PNG SHALL be decoded as today. (SPEC.md: Definition of done, "Output passes `qpdf --check`")

#### Scenario: A PNG the strict decompressor refuses

- **WHEN** a plain PNG whose data fflate reads but strict zlib refuses (a wrong Adler-32) is converted
- **THEN** it is decoded and packed as a decoded PNG, and every Flate stream in the PDF reads under strict zlib

#### Scenario: Bytes after the stream

- **WHEN** a plain PNG whose zlib stream is followed by more bytes, even its Adler-32 written again, is converted in Chromium or Firefox
- **THEN** it is decoded and packed as a decoded PNG, and every Flate stream in the PDF reads under strict zlib

### Requirement: Packing a PNG is bounded

A decoded PNG SHALL be packed by pdf-lib's own packing only while the job's pdf-lib packing budget, 16 MiB of colour and alpha data, holds the whole picture. Otherwise it SHALL be packed at level 1 by the site's own writer, into the same image and soft-mask dictionaries. Every colour profile SHALL be packed at level 1 by the site's own writer. (CLAUDE.md entries 68 to 70)

#### Scenario: Ordinary pictures

- **WHEN** every picture in `tests/fixtures/pictures/` that converts today is converted alone
- **THEN** each decoded PNG's output is byte for byte as before apart from its profile stream, each passed-through PNG's and each profile's change is listed in the change's record, and every PDF passes `qpdf --check`

#### Scenario: Pictures that pack slowly

- **WHEN** RGBA PNGs of identical two-valued rows (153 KB each, about 137 MiB unpacked) are converted, as many as the picture work budget holds
- **THEN** pdf-lib packs at most 16 MiB of them, and the job ends within its same-run reference bound and under 30 s in Node

### Requirement: A job's picture work is bounded

A file's picture work SHALL be counted from its header before any of its data is inflated, and the limit SHALL grow only with PNG image data, never JPG data or dropped chunks. A file past the limit alone SHALL be refused at reading, and a PNG over 64 MiB unpacked SHALL NOT be inflated at reading. A job past its limit SHALL stop with the over-budget words before any picture is inflated, keeping the list. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md entry 70)

#### Scenario: A header that claims a huge picture

- **WHEN** a small PNG whose zero-filled data sits under a header claiming 60,000 by 60,000 pixels is listed
- **THEN** within 100 ms, with nothing inflated, its row reads "Too large to convert" and the page says "bomb.png would take this tool past what it can convert in one go." then "Save a copy with fewer pixels, and add the copy.", the words are announced, and "Leave this file out" is offered (or "Choose another file" when it is the only file)

#### Scenario: Crafted pictures past the budget

- **WHEN** enough crafted RGBA PNGs to pass the budget are listed and "Convert and download" is pressed
- **THEN** before any picture is inflated or decoded, and in no more time than converting one small picture takes, the page says "These files would take this tool past what it can convert in one go. Convert fewer files at a time.", the failure heading takes focus, the sentence is announced, and "Go back to your files" returns the same list in the same order with the main button working

#### Scenario: One file past the budget in the job

- **WHEN** one file is listed and the job finds it past the budget, as when a plain PNG fails the strict check and is counted again as decoded
- **THEN** the page says "<name> would take this tool past what it can convert in one go. Save a copy with fewer pixels, and add the copy." and the list is as it was

#### Scenario: Padding does not buy work

- **WHEN** a 10 MB JPG, a PNG with a 10 MB chunk the step drops and either a PNG of 10 MB of stored random image data or a PNG whose image data holds 10 MB of junk after its stream are listed with crafted slow PNGs up to the budget, and "Convert and download" is pressed
- **THEN** the JPG and the dropped chunk add nothing to the limit, the random data or the junk adds at most its capped share, and the job ends within its same-run reference bound and under its ceiling of 30 s plus 0.11 s for each MB of PNG data past 8 MiB in Node

#### Scenario: A large damaged PNG

- **WHEN** a PNG of more than 64 MiB unpacked whose data is cut short is listed beside other pictures
- **THEN** it is listed as ready with nothing inflated, and when "Convert and download" is pressed the page goes back to the list with that file marked damaged and its damaged notice, the other files kept

#### Scenario: Data after a stream

- **WHEN** a 16 by 16 PNG whose image data holds its stream and then 32 MiB of other bytes is listed
- **THEN** it is read in under a second, and when converted it is decoded, not passed through

#### Scenario: Ordinary sets still convert

- **WHEN** 60 phone screenshots of 1,170 by 2,532 RGBA pixels, 20 screenshots of 3,840 by 2,160 RGBA pixels, 20 photos of 4,000 by 3,000 RGB pixels saved as PNG, or the other ordinary sets named in the change's design are converted
- **THEN** none is refused, each has at least 15% of its limit to spare, and each gives a PDF

#### Scenario: Requests stay as they were

- **WHEN** the no-upload and uniform-requests tests run for `/jpg-to-pdf`, `/png-to-pdf` and `/image-to-pdf`
- **THEN** they pass with the same request lists as before, and no request carries a picture's contents or name
