## MODIFIED Requirements

### Requirement: OCR language data loads on choice

Tesseract language data SHALL be downloaded only when the visitor picks a language that is read with it, and only from this site. Hindi and Telugu SHALL be read together with English. (SPEC.md: Architecture and tech stack)

#### Scenario: A visitor picks Hindi

- **WHEN** a visitor picks Hindi in OCR and starts the job
- **THEN** the Hindi data and the English data it is read with are fetched, and no other language's

#### Scenario: No other host

- **WHEN** the site is built
- **THEN** no script of the OCR tool holds an address on another host to fetch from

## ADDED Requirements

### Requirement: Long drawing layers have room

A tool whose drawing on the pages is long SHALL give the drawing step its total size, and the step's size budget SHALL grow by that much. A tool that gives none SHALL have the budget it had. (SPEC.md: Privacy, limits and security)

#### Scenario: Pages full of words

- **WHEN** the words of densely printed pages pass 2 KB a page
- **THEN** the new file is written
