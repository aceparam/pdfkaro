## ADDED Requirements

### Requirement: Form field drawings are unpacked by our own decoder

The form tools' shared field-drawing reads SHALL ask one fresh qpdf, in one call, only for the raw data of the drawings they name, and SHALL unpack each drawing with the site's shared strict decoder, every byte counted against the caller's budget as it is made. qpdf SHALL never unpack a field drawing for these reads. A drawing the decoder does not take SHALL be reported as not read. (SPEC.md: Privacy, limits and security; Rules for the code, 2)

#### Scenario: A bomb stops at the budget

- **WHEN** the reads are asked for a drawing that unpacks to 1 GiB, with a 32 MiB budget
- **THEN** they report it over the budget after unpacking at most the budget, qpdf is called with `--decode-level=none`, and no qpdf call holds the unpacked data

#### Scenario: The same bytes as qpdf

- **WHEN** the reads are asked for every widget and comment drawing of every fixture and the five real forms, after the plain copy
- **THEN** each drawing's bytes, and each size measured, equal what qpdf unpacked with `--decode-level=generalized`

#### Scenario: Drawings the decoder does not take

- **WHEN** a drawing's Flate data ends early, is raw deflate with no zlib header, has a predictor it does not take, or carries `/F`, `/FFilter`, `/FDecodeParms` or `/DP`
- **THEN** that drawing alone is reported as not read, and the other drawings named in the same call are read

### Requirement: The form rules bring the decoder without the tokenizer

The shared decoder SHALL live in a file of its own, apart from the content tokenizer, so a form tool that reads field drawings fetches the decoder and not the tokenizer. (SPEC.md: Rules for the code, 4)

#### Scenario: The decoder without the tokenizer

- **WHEN** `npm run check:worker` runs on the built site
- **THEN** it fails if `src/engines/fields.ts` imports the content tokenizer, or if the decoder's file imports it, and Flatten PDF's read and job fetch the decoder's file but not the tokenizer's

#### Scenario: Moved with no change in behaviour

- **WHEN** the decoder is moved out of the content reader's file before the reads use it
- **THEN** Grayscale PDF, Repair PDF and Fill a form give byte-identical outputs on every fixture, their tests change only in import lines, and the built files are the same until a second file imports the decoder
