## MODIFIED Requirements

### Requirement: Very large pictures

Sizes SHALL be read from headers before any decoding. A picture or TIFF page of over 50 million pixels SHALL get no thumbnail and the large-picture notice, and the job SHALL run unless the work budget refuses it; a JPG or PNG is refused only by that budget. A WebP, or a JPEG-in-TIFF page that must be redrawn, of over 100 million pixels SHALL be refused when read. (SPEC.md: States every tool handles, "Too large"; departs from "There is no fixed size limit" by the owner's 30 Nov 2026 decision)

#### Scenario: A WebP of 50.3 million pixels

- **WHEN** a WebP of 8,192 by 6,144 pixels is listed
- **THEN** nothing is decoded on listing, its blank box stays, the notice "big.webp has 50 million pixels" says "Converting it may be slow, and a phone may run out of memory. You can still go ahead.", and the main button works

#### Scenario: A small WebP that claims a huge size

- **WHEN** a 10 KB WebP that claims 16,383 by 16,383 pixels is listed
- **THEN** nothing is decoded, its row reads "Too large to convert", the page says "huge.webp has 268 million pixels. This tool can convert pictures of up to 100 million pixels." then "Open it in a photo app, save a smaller copy, and add the copy.", and "Leave this file out" (or "Choose another file" when it is alone) is offered

#### Scenario: A WebP just over the limit

- **WHEN** a WebP of 100,000,001 pixels is listed
- **THEN** the page says "edge.webp has 100.1 million pixels. This tool can convert pictures of up to 100 million pixels.", never "100 million pixels" twice

#### Scenario: An animated WebP whose canvas is too large

- **WHEN** an animated WebP claims a canvas wider or taller than 16,383 pixels
- **THEN** it is refused as damaged and never given to the decoder

#### Scenario: A JPEG-in-TIFF whose frame does not match the page

- **WHEN** a 64 by 64 TIFF holds a JPEG whose frame says 20,000 by 20,000 pixels
- **THEN** it is refused as damaged when read, and its JPEG is never given to the browser's decoder, for a thumbnail or the job

#### Scenario: A PNG that claims a huge picture

- **WHEN** a small PNG whose zero-filled data sits under a header claiming 60,000 by 60,000 pixels is listed
- **THEN** with nothing inflated, its row reads "Too large to convert" and the page gives the existing work-budget words

## ADDED Requirements

### Requirement: JPG and PNG inputs are charged and packed within bounds

A PNG or JPG listed in WebP and TIFF to PDF SHALL go into the file through the same shared step as Image to PDF. When read, before any of its data is inflated, it SHALL be charged against the job's decoding work budget from its header, as the change's design sets: a PNG its unpacked data, plus decoding and packing when it is decoded, and a colour profile its packing. A file past the budget SHALL be refused with the existing over-budget words. (CLAUDE.md entries 69 and 70)

#### Scenario: Each input's cost

- **WHEN** a PNG or JPG is read
- **THEN** a passed-through PNG costs its unpacked data; a decoded PNG its unpacked data, 4 bytes a pixel and `packWeight` times the colour and alpha bytes it may pack; a colour profile `packWeight` times its most inflated size; a JPG nothing else; and a PNG of more than 64 MiB unpacked is not inflated at reading, its damage, if any, found in the job with the file named

#### Scenario: A PNG that packs slowly

- **WHEN** an RGB PNG of identical two-valued rows (120 KB, 6,000 by 6,000) is listed beside TIFF pages and converted
- **THEN** it is passed through, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: One file past the budget in the job

- **WHEN** one file is listed and the job finds it past the budget
- **THEN** the failure names the file with the tool's over-budget words, whose advice speaks of a scanning app even when the file is a PNG; that advice is for the owner's text review (issue #7)

#### Scenario: PNGs past the budget

- **WHEN** crafted RGBA PNGs are listed until their cost passes the budget
- **THEN** the files past it are refused when read, with the existing over-budget words

### Requirement: PNG input palette and transparency chunks a PNG can hold

A PNG listed in WebP and TIFF to PDF SHALL be damaged when its PLTE is over 768 bytes or not a whole number of 3-byte entries, its tRNS is over 256 bytes on colour type 3, not exactly 2 bytes on type 0 or not exactly 6 on type 2, or it has any tRNS on types 4 and 6, so pdf-lib never copies such a chunk outside the picture work count. (bound-png-embedding, Build decision 19; SPEC.md: Privacy, limits and security)

#### Scenario: A 99 MB palette

- **WHEN** a 1 by 1 palette PNG with a 99 MB PLTE, a palette PNG with 257 bytes of tRNS, or a grey-alpha PNG with a tRNS chunk is listed
- **THEN** it is shown as damaged when read, and a job sent it stops with the file named
