## ADDED Requirements

### Requirement: How WebP and TIFF to PDF reads pictures

WebP and TIFF to PDF SHALL read TIFF with our own engine code within fixed bounds and decode WebP with the browser's own decoder in the tool worker, never on the page's own thread. It SHALL NOT decode HEIC until the owner revisits the decision of 29 Nov 2026. (SPEC.md: Rules for the code, 2 and 3; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: A TIFF is converted

- **WHEN** a TIFF page is converted
- **THEN** it is read and unpacked by the engine's own code in the tool worker, with no library added

#### Scenario: A WebP is converted

- **WHEN** a WebP is converted
- **THEN** it is decoded by the browser's image decoder inside the tool worker

#### Scenario: A HEIC decoder is proposed

- **WHEN** a change would add a HEIC decoder to this tool
- **THEN** the change is blocked until the owner revisits the decision of 29 Nov 2026

### Requirement: An engine may draw its own thumbnails

An engine whose thumbnails are pictures MAY offer an optional hook that draws a thumbnail for a file it knows, through the worker's `tools`; other files SHALL fall back to the shared JPG and PNG drawer. The draw set SHALL NOT change, and no code SHALL be fetched by a dynamic import chosen from a file's type. (SPEC.md: Rules for the code, 4; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: Image to PDF's draw set

- **WHEN** a JPG is picked on `/jpg-to-pdf` after this change
- **THEN** the same thumbnail files are fetched as before

#### Scenario: The build is checked

- **WHEN** `check:worker` runs
- **THEN** it fails on any dynamic `import()` in engine or thumbnail code, on any `import()` in `tool.worker.ts` other than the listed ones (fflate, qpdf and its WebAssembly, PDF.js's data, pdf-lib, `pdfjs-dist`, the engine table by tool id, and the two thumbnail drawers), and on any file under `src/workers/` importing from `src/tools/`

#### Scenario: An outcome the engine did not declare

- **WHEN** an engine that does not declare `too-large` gives that outcome
- **THEN** the worker refuses it as an engine failure, and the registry test fails a tool whose words and declared outcomes do not match

### Requirement: A picture's size is read before it is decoded

Before any picture is decoded, for a thumbnail or a job, its width and height SHALL be read from its header, and the decoder SHALL be given nothing whose header is missing, damaged, or disagrees with its frame. (SPEC.md: Privacy, limits and security)

#### Scenario: A WebP whose frame disagrees with its canvas

- **WHEN** an extended WebP's canvas size differs from its picture's frame size
- **THEN** it is refused as damaged, and the browser's decoder is never given it
