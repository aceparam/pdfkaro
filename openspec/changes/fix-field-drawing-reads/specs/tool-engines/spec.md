## ADDED Requirements

### Requirement: Form field drawings are unpacked by our own decoder

The form tools' shared field-drawing reads SHALL ask one fresh qpdf, in one call, only for the raw data of the drawings they name, and SHALL unpack each drawing with the site's shared strict decoder, every byte counted against the caller's budget as it is made. qpdf SHALL never unpack a field drawing for these reads. A drawing the decoder does not take SHALL be reported as not read. (SPEC.md: Privacy, limits and security; Rules for the code, 2)

#### Scenario: Stated sizes past the budget

- **WHEN** the drawings named state more raw data together than the budget, or any of them has a `/Length` that is not a direct whole number from 0 up (a reference, a string, a negative number or a fraction)
- **THEN** the reads report it over the budget without asking qpdf for any data, still starting their one fresh qpdf, and otherwise qpdf's file is capped at the stated sizes as base64, plus room for each drawing's dictionary as qpdf writes it and a small allowance a drawing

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
- **THEN** it fails if `src/engines/fields.ts` imports the content tokenizer; if the decoder's file has any run-time import but the shared zlib steps; if the decoder is not in exactly one built file of its own, or is inlined into an engine, the tokenizer's file or the worker; if Flatten PDF's built imports reach the tokenizer's file or miss the decoder's; or if the worker file holds the decoder's marker

### Requirement: Shared steps are moved before a tool uses them

A step that a tool is about to share SHALL first be moved into a shared file with no change in behaviour, and proven so, before any tool changes behaviour on it. Here that means the decoder and Flatten PDF's count of qpdf's resource copies. (SPEC.md: Build phases, How agents work, 3)

#### Scenario: Moved with no change in behaviour

- **WHEN** the decoder is moved out of the content reader's file before the reads use it
- **THEN** Grayscale PDF, Repair PDF, Fill a form and Extract images give byte-identical outputs on every fixture, their tests change only in import lines, and the built files are the same until a second file imports the decoder

#### Scenario: Flatten PDF's copy count moved

- **WHEN** Flatten PDF's weigher of qpdf's resource copies and its charge for drawing with a font from the form's own list are moved where Fill a form can use them, before Fill a form uses them
- **THEN** Flatten PDF's copy counts on the fixtures and the five real forms are the ones before (`fill-kinds.pdf` 165, IRS 1040 9, SF 2809 459, every other 0), and its read outcomes and outputs are byte-identical on every fixture
