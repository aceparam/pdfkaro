# tool-engines

## ADDED Requirements

### Requirement: A form's fields reach the page in one shape

An engine that declares form fields SHALL give, for every file it reads as ready, its page count, at most 2,000 field descriptions in page order, and a form key of 16 lowercase hexadecimal characters. Each description SHALL be a text box, check box, radio group, drop-down, or a field left as it is with one of five reasons, with a label, a page, and optionally its later pages and a required mark. Nothing else SHALL cross to the page. (SPEC.md: Rules for the code, 2 and 3)

#### Scenario: What the page receives

- **WHEN** a test engine that declares form fields reads a file as ready
- **THEN** the page receives the page count, the field descriptions and the form key, and no export word, state name, object number or field name beyond each label

### Requirement: Both sides check a reading outcome

The limits SHALL be written once, in one plain module. The worker, before it posts, and the page, when it receives, SHALL accept a reading outcome only in exactly its shape and within those limits; any other outcome SHALL end the read as the engine's failure. Only an engine that declares form fields MAY give fields or a turned-away reason, and it SHALL give fields with every ready outcome. (SPEC.md: Rules for the code, 3; Privacy, limits and security, Browser tools)

#### Scenario: A well-formed outcome

- **WHEN** a test engine that declares form fields gives a ready outcome of one field of each kind within every limit
- **THEN** the worker posts it and the page takes it, exactly as given

#### Scenario: A limit passed by one

- **WHEN** the outcome holds 2,001 fields, a label of 201 characters, a text box whose limit is 0 or 1,001, a current value longer than its limit, 501 choices in one field, 20,001 choices in all, 21 "also on" pages, an "also on" page not after the field's own page, past the page count or out of order, a field on an earlier page than the one before it, a chosen choice past the last, a required mark other than true, or a form key that is not 16 lowercase hexadecimal characters
- **THEN** the worker does not post it and the read ends as the engine's failure, and the page's own check refuses the same outcome

#### Scenario: Characters the mark cleaning replaces

- **WHEN** a label or a choice word is empty, or a label, a current value or a choice word holds any character the shared mark cleaning replaces (U+0000 to U+0008, U+000B, U+000C, U+000E to U+001F, U+007F to U+009F, U+2028 to U+202E, U+2066 to U+2069, U+FFFE, U+FFFF, or an unpaired surrogate), or a tab, line feed or carriage return
- **THEN** the outcome is refused on both sides, and the same outcome checked twice in a row is refused both times

#### Scenario: Direction marks are accepted

- **WHEN** a label, a current value or a choice word holds U+200E, U+200F or U+061C
- **THEN** the outcome is accepted on both sides

#### Scenario: Holes and undefined keys

- **WHEN** the field list, an "also on" list or a choice list has a hole, or a field has an optional key present with the value `undefined`
- **THEN** the outcome is refused on both sides

#### Scenario: An extra key

- **WHEN** a field description or the outcome has a key that is not in its shape, such as an export word or an object number, or a field has an unknown kind, character rule or reason
- **THEN** the outcome is refused on both sides

#### Scenario: Undeclared fields

- **WHEN** an engine that does not declare form fields gives a ready outcome with fields, or a turned-away reason; or an engine that declares them gives a ready outcome without fields, or has no reader
- **THEN** the read ends as the engine's failure

#### Scenario: A several-line value

- **WHEN** a form engine reads a field whose current value holds a line feed, carriage return or tab
- **THEN** it gives that field as left as it is, never as a text box holding that value

#### Scenario: Every other tool

- **WHEN** every existing engine reads every file in `tests/fixtures/`
- **THEN** each outcome passes the worker's check unchanged, and no tool's behaviour changes

### Requirement: Answers are checked again by the engine

A form tool SHALL send, with the job, only the changed answers as pairs of a field number (from 0, in list order) and a value, with the field count and the form key. One shared rule SHALL let an engine check them against its own reading before it writes; anything else SHALL make it refuse the job with the refused-answer error, whose message holds nothing of any answer, label or value. (SPEC.md: Rules for the code, 2; Privacy, limits and security, Browser tools)

#### Scenario: Answers the page made

- **WHEN** the page sends the answers its rules made for a test form, and the shared rule checks them against the same descriptions and form key
- **THEN** they are accepted, each text cleaned as it was sent: the same field count and form key, at least one answer, each field number once, in range and not a field left as it is, a text with no problem under its rule and limit (empty allowed), a check box true or false, and a radio group or drop-down the number of one of its choices

#### Scenario: Forged answers

- **WHEN** the answers name a field twice, a field past the last, a field left as it is, a value of the wrong kind, a choice past the last, a text with a refused character, a line break or one character too many, no answer at all, or a field count or form key that differs, or are not a plain array of pairs
- **THEN** the shared rule refuses them, and the refused-answer error's message holds none of the values sent

#### Scenario: The worker maps the refusal

- **WHEN** an engine throws the refused-answer error
- **THEN** the page is sent the `answer-refused` failure and nothing else from the error
