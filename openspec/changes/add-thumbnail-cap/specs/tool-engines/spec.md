## ADDED Requirements

### Requirement: PDF.js's work is bounded for each drawing

For each drawing (a thumbnail, one page drawn or measured, or one page's text), PDF.js SHALL refuse work before it passes: 256 MiB unpacked; 16,000,000 drawing units (one for each operator, operand and entry of an array or dictionary operand read, 500 for each form drawn); and 8 MiB of field-name units, counted before each name is built. The counts SHALL start afresh for each drawing. (SPEC.md: Privacy, limits and security; Definition of done)

#### Scenario: A page drawing that unpacks to 1 GiB

- **WHEN** a 1 MB file whose page drawing unpacks to 1 GiB is drawn as a thumbnail
- **THEN** PDF.js stops unpacking it at the bound, within 2 seconds, without unpacking the rest

#### Scenario: A form field's drawing that unpacks to 1 GiB

- **WHEN** a page holds a widget whose own drawing unpacks to 1 GiB
- **THEN** the drawing is stopped at the same bound, whether the page is drawn with form values or without

#### Scenario: Long shared field names

- **WHEN** a page holds 800 widgets under one parent whose `/T` is 1 MiB long
- **THEN** PDF.js stops building names at the bound, before joining any name past it, for the page's widgets and for its walk of the document's fields alike

#### Scenario: A sampled function with a huge declared size

- **WHEN** a 1 KB file draws a shading through a sampled function that declares 12,000 by 12,000 samples
- **THEN** the samples are refused before any room is made for them

#### Scenario: One small form drawn a million times

- **WHEN** a page's drawing draws one small unfiltered form 1,000,000 times
- **THEN** drawing stops once the forms drawn pass the drawing units, after about 32,000 forms

#### Scenario: Very short instructions

- **WHEN** a page's drawing is 64 MiB of `0 0 m`
- **THEN** drawing stops once 16,000,000 operators and operands have been read

#### Scenario: At the bound

- **WHEN** a page's drawing unpacks to 120 MiB of spaces through the browser's inflater, which counts 240 MiB
- **THEN** it is drawn as it is today, with nothing refused

#### Scenario: Each page counted on its own

- **WHEN** the 500 pages of `pages-500.pdf`, or the three 2480 by 3508 scans of `compress-scans.pdf`, are drawn one after another from one open document
- **THEN** each page starts its counts from nothing and every page is drawn as today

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

When a drawing passes a bound, PDF.js SHALL tell the drawing step once, before that drawing ends, through the helper-data messages, asking for no data. The drawing step SHALL count this apart from refused helper data and treat that drawing as too large: a thumbnail gives no picture, a measured page is not safe to measure, and a page drawn whole or read for text stops with an error named `PageTooLarge` carrying its page. (SPEC.md: States every tool handles, Failed)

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
- **THEN** the document is closed and opening fails with `PageTooLarge` carrying no page

#### Scenario: Refused helper data is still told apart

- **WHEN** `chinese-unembedded.pdf` is drawn, measured or read
- **THEN** its refused character map is counted as today and no bound is reported

#### Scenario: Ordinary files

- **WHEN** every page of every file in `tests/fixtures/` is drawn as a thumbnail, drawn whole, measured and read for text
- **THEN** no bound is reported and every picture, measurement and text is the same as before this change

### Requirement: The guarded PDF.js worker

The site SHALL ship PDF.js's worker from the pinned package with these guards added at build time by one function, which SHALL fail the build when any place it changes is not found exactly once; unit tests SHALL run the same function on the worker they use. The shipped file SHALL keep PDF.js's licence notice and say it was changed. (SPEC.md: Architecture and tech stack; Rules for the code, 3 and 4)

#### Scenario: PDF.js changes under the guard

- **WHEN** a PDF.js version is installed in which one of the guarded places reads differently
- **THEN** the build and the unit tests fail, naming the place

#### Scenario: The built site

- **WHEN** `npm run check:worker` runs on the built site
- **THEN** it fails unless exactly one PDF.js worker file is built, it holds the guards and both notices, and the tool worker starts that file

#### Scenario: The files fetched after a pick

- **WHEN** a file is picked on any PDF tool's page
- **THEN** the same files are fetched as before this change, PDF.js's worker under its new name, whatever the file holds, and no request carries anything from the file
