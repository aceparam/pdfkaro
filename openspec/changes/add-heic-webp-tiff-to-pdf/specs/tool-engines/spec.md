## ADDED Requirements

### Requirement: Pictures no browser decodes in a worker

A picture format that the browsers this site supports do not all decode in a worker SHALL be read by our own engine code within fixed bounds (TIFF), or by a decoder the owner has chosen and `LICENSES.md` lists (HEIC). WebP SHALL be decoded by the browser's own decoder in the tool worker. No picture SHALL be decoded on the page's own thread. (SPEC.md: Rules for the code, 2 and 3; Architecture and tech stack)

#### Scenario: A TIFF is converted

- **WHEN** a TIFF page is converted
- **THEN** it is read and unpacked by the engine's own code in the tool worker, with no library added

#### Scenario: A WebP is converted

- **WHEN** a WebP is converted
- **THEN** it is decoded by the browser's image decoder inside the tool worker

#### Scenario: A HEIC decoder without the owner's choice

- **WHEN** a change would add a HEIC decoder before the owner has chosen one
- **THEN** the change is blocked and the owner is asked

### Requirement: A picture's size is read before it is decoded

Before any picture is decoded, for a thumbnail or a job, its width and height SHALL be read from its header, and the decoder SHALL be given nothing whose header is missing, damaged, or disagrees with its frame. (SPEC.md: Privacy, limits and security)

#### Scenario: A WebP whose frame disagrees with its canvas

- **WHEN** an extended WebP's canvas size differs from its picture's frame size
- **THEN** it is refused as damaged, and the browser's decoder is never given it
