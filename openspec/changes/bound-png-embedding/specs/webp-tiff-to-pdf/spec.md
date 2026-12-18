## ADDED Requirements

### Requirement: JPG and PNG inputs are charged and packed within bounds

A PNG or JPG listed in WebP and TIFF to PDF SHALL go into the file through the same shared step as Image to PDF. When read, it SHALL be charged against the job's decoding work budget:

- a passed-through PNG its unpacked data;
- a decoded PNG its unpacked data, 4 bytes a pixel for decoding, and `packWeight` times the colour and alpha bytes it may pack;
- a JPG nothing.

A file past the budget SHALL be refused with the existing over-budget words. (CLAUDE.md entries 69 and 70)

#### Scenario: A PNG that packs slowly

- **WHEN** an RGB PNG of identical two-valued rows (120 KB, 6,000 by 6,000) is listed beside TIFF pages and converted
- **THEN** it is passed through, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: PNGs past the budget

- **WHEN** crafted RGBA PNGs are listed until their cost passes the budget
- **THEN** the files past it are refused when read, with the existing over-budget words
