## ADDED Requirements

### Requirement: PDF.js's work is bounded for each drawing

For each drawing (a thumbnail, one page drawn or measured, or one page's text), PDF.js SHALL refuse work before it passes 256 MiB unpacked (decoder growth, samples, 4 bytes a pixel for every picture and mask, 256 bytes a mesh point), 20,000,000 reading units (every object parsed at any depth, every string or name character, 500 a form) or 8 MiB of field-name units. (SPEC.md: Privacy, limits and security; Definition of done)

#### Scenario: A page drawing that unpacks to 1 GiB

- **WHEN** a 1 MB file whose page drawing unpacks to 1 GiB is drawn as a thumbnail
- **THEN** PDF.js stops unpacking it at the bound, within 2 seconds, without unpacking the rest

#### Scenario: A form field's drawing that unpacks to 1 GiB

- **WHEN** a page holds a widget whose own drawing unpacks to 1 GiB
- **THEN** the drawing is stopped at the same bound, whether the page is drawn with form values or without

#### Scenario: Many large pictures from little data

- **WHEN** a page draws 30 different 1-bit 4000 by 4000 grey pictures, or 100 different 4000 by 4000 picture masks
- **THEN** the bound is passed before the fifth picture is decoded, each picture being charged 64,000,000 bytes before its decoding

#### Scenario: A mesh shading of many patches

- **WHEN** a 1 KB file draws a patch mesh of 16,000 patches
- **THEN** the points read and split are refused once they pass the bound, with the browser's memory rising by under 500 MB

#### Scenario: A mesh shading whose data ends inside a patch

- **WHEN** a mesh shading's data ends part way through a patch
- **THEN** reading stops at the end of the data and the shading is drawn from the patches read, within 1 second

#### Scenario: Nested objects in one operand

- **WHEN** a page's drawing holds one operand of nested arrays holding 12 million empty dictionaries
- **THEN** parsing stops once the dictionaries pass the reading units, each dictionary counting 8, with the browser's memory rising by under 500 MB

#### Scenario: A very long string or name

- **WHEN** a page's drawing holds a 100 MiB string, a 64 MiB hex string or a 100 MiB name
- **THEN** reading the token stops at 4 Mi characters for a string and 4,096 for a name, or sooner at the reading units, before the rest is held

#### Scenario: Long shared field names

- **WHEN** a page holds 800 widgets under one parent whose `/T` is 1 MiB long
- **THEN** PDF.js stops building names at the bound, before joining any name past it, for the page's widgets and for its walk of the document's fields alike

#### Scenario: A sampled function with a huge declared size

- **WHEN** a 1 KB file draws a shading through a sampled function that declares 12,000 by 12,000 samples
- **THEN** the samples are refused before any room is made for them

#### Scenario: One small form drawn a million times

- **WHEN** a page's drawing draws one small unfiltered form 1,000,000 times
- **THEN** drawing stops once the forms drawn pass the reading units, after about 40,000 forms

#### Scenario: Very short instructions

- **WHEN** a page's drawing is 64 MiB of `0 0 m`
- **THEN** drawing stops once 20,000,000 objects have been read

#### Scenario: At the bound

- **WHEN** a page's drawing unpacks to 120 MiB of spaces through the browser's inflater, which counts 240 MiB
- **THEN** it is drawn as it is today, with nothing refused

### Requirement: When the counts start afresh

The counts SHALL start afresh only when a drawing starts or a file is opened, and SHALL go on outside drawings (opening a file, finding a page), where the reading bound is 20,000,000 plus 1 for each byte of the file. Once one bound is passed, every count SHALL refuse until the counts start afresh. (SPEC.md: Privacy, limits and security)

#### Scenario: A page dictionary that is a bomb

- **WHEN** a 49 KB file's page dictionary, in a packed object stream, holds 12 million empty dictionaries
- **THEN** finding the page stops at the reading bound for work outside a drawing, and the page is treated as past the bounds

#### Scenario: A very large ordinary file

- **WHEN** the 120,000-page test file is opened, taking 9,480,139 reading units
- **THEN** nothing is refused, and every page drawn starts its own counts from nothing

#### Scenario: One bound passed, then another asked

- **WHEN** a drawing passes the unpacked bound and then reads an object, builds a field name or draws a picture
- **THEN** each of those is refused at once, and the next drawing starts its counts afresh

#### Scenario: Work after a drawing has ended

- **WHEN** pictures of a drawing are still being decoded after its last task has finished
- **THEN** their cost is counted in that drawing until the next drawing starts

#### Scenario: Reading a page's text and annotations

- **WHEN** a page's text or its annotations are read rather than drawn
- **THEN** the same counts apply to that reading

### Requirement: Pictures unpack only what they show

A picture whose size PDF.js knows SHALL stop unpacking once it has the bytes it shows, and the browser's own inflater SHALL be given packed data in pieces of at most 16 KiB, each only when the last has been taken, so it never unpacks a whole stream at once. What every picture shows SHALL NOT change. (SPEC.md: Privacy, limits and security; Definition of done, "Leaves alone what it was not asked to change")

#### Scenario: A picture whose data unpacks to 1 GiB

- **WHEN** a page draws a 1,000 by 1,000 RGB picture whose data unpacks to 1 GiB
- **THEN** it is drawn exactly as today, unpacking about 3 MB, with no bound reached

#### Scenario: The shared picture bomb

- **WHEN** a thumbnail of `compress-flate-bomb.pdf` is drawn
- **THEN** it is the same picture as today, and under 1 MiB is unpacked where 100 MB is today

#### Scenario: Chromium's inflater

- **WHEN** a 1 MB page drawing that unpacks to 1 GiB is drawn in Chromium
- **THEN** the browser's memory rises by under 300 MB, where it rises by about 2.2 GB today

### Requirement: The drawing step learns of a drawing past the bounds

When a drawing passes a bound, PDF.js SHALL tell the drawing step once, before that drawing ends, through the helper-data messages of that drawing's document, asking for no data and ignoring any failure. The drawing step SHALL count this apart from refused helper data: a thumbnail gives no picture, a measured page is not safe to measure, and a page drawn whole or read for text stops with `PageTooLarge` carrying its page. (SPEC.md: States every tool handles, Failed)

#### Scenario: A thumbnail past the bounds

- **WHEN** any of the crafted files above is chosen on a PDF tool's page
- **THEN** its thumbnail gives no picture, the file stays listed, and the page keeps responding

#### Scenario: Several pages, one past the bounds

- **WHEN** only page 2 of a three-page file passes a bound
- **THEN** pages 1 and 3 get their thumbnails and page 2 gets none

#### Scenario: Drawing a page whole

- **WHEN** a page drawn whole, or read for its text, passes a bound
- **THEN** the drawing step fails with `PageTooLarge` carrying that page's number, and no picture or text of that page is given

#### Scenario: Opening a file past the bounds

- **WHEN** PDF.js passes a bound while opening a file
- **THEN** the document is closed and opening fails with `PageTooLarge` carrying no page, which the worker reports as `page-too-large` with no page

#### Scenario: Refused helper data is still told apart

- **WHEN** `chinese-unembedded.pdf` is drawn, measured or read
- **THEN** its refused character map is counted as today and no bound is reported

#### Scenario: Ordinary files

- **WHEN** every page of every file in `tests/fixtures/` is drawn as a thumbnail, drawn whole, measured and read for text
- **THEN** no bound is reported and every picture, measurement and text is the same as before this change

#### Scenario: Words in the signal and errors

- **WHEN** a bound is passed
- **THEN** the signal and every error made by the guard carry only fixed text, never anything from the file

### Requirement: The guarded PDF.js worker

The site SHALL ship PDF.js's worker from the pinned package with these guards added at build time by one function that takes only the bounds and fails the build when any place is not found the expected number of times, in order; unit tests SHALL run the same function. The shipped file SHALL keep PDF.js's licence notice and version lines, say it was changed, and its added code SHALL make no request. (SPEC.md: Architecture and tech stack; Rules for the code, 3 and 4)

#### Scenario: PDF.js changes under the guard

- **WHEN** a PDF.js version is installed in which one of the guarded places reads differently or appears a different number of times
- **THEN** the build and the unit tests fail, naming the place

#### Scenario: The built site

- **WHEN** `npm run check:worker` runs on the built site
- **THEN** it fails unless exactly one PDF.js worker file is built, holding the guards, the licence notice, the version lines and the changed-file notice, the tool worker starts it, it holds no measuring hooks, and its counts of `fetch`, `XMLHttpRequest`, `import(`, `new URL` and `import.meta.url` equal those of PDF.js's own minified worker

#### Scenario: The files fetched after a pick

- **WHEN** a file is picked on any PDF tool's page, an ordinary file or one past the bounds
- **THEN** the same files are fetched as before this change, PDF.js's worker under its new name, whatever the file holds, and no request carries anything from the file
