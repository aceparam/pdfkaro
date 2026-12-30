# Spec Delta

## ADDED Requirements

### Requirement: Photos become pages

Scan to PDF SHALL make one PDF with one A4 page for each picture, in the order listed, from the phone's camera or from JPG and PNG files. (SPEC.md: Tool catalogue)

#### Scenario: Two photos

- **WHEN** a visitor takes one photo and chooses another picture
- **THEN** the new PDF has two pages in that order, each the right way up, with none of the photos' details

#### Scenario: A computer with no touch screen

- **WHEN** the page is opened there
- **THEN** only "Choose pictures" is shown

### Requirement: Black and white

The visitor SHALL be able to choose black and white for pages of text; "as taken" SHALL be chosen first. (SPEC.md: Tool page anatomy)

#### Scenario: A page in uneven light

- **WHEN** a photo of a page has a shadow across it and black and white is chosen
- **THEN** the paper comes out white and the words black on both sides of the shadow

### Requirement: Scan to PDF turns away what it cannot use

A damaged picture and one over 100 million pixels SHALL be turned away when read, each with a sentence. (SPEC.md: States every tool handles)

#### Scenario: A very large picture

- **WHEN** a picture has more than 100 million pixels
- **THEN** it is refused before it is decoded and the others can still be used

### Requirement: Scan to PDF sends nothing

No request SHALL carry a photo, its name or its details. (SPEC.md: Privacy, limits and security)

#### Scenario: The no-upload test

- **WHEN** a photo is made into a PDF
- **THEN** only the site's own files are fetched and nothing is stored
