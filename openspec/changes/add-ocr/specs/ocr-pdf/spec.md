## Purpose

What the OCR tool at `/ocr-pdf` does: the words on the scanned pages of one PDF are read in the browser and added to the page as invisible text, so the file can be searched and copied.

## ADDED Requirements

### Requirement: The page takes one PDF and a language

The tool SHALL be served at `/ocr-pdf` in the full test build while it is held, take one PDF, and offer one option, "Language of the pages": English (first), Hindi, Telugu, Spanish, French and German. (SPEC.md: Tool catalogue; Options)

#### Scenario: Nothing is touched

- **WHEN** a visitor chooses a scan and presses "Read the pages and download"
- **THEN** the pages are read as English and `report-searchable.pdf` is given

#### Scenario: Keyboard only

- **WHEN** a keyboard user has chosen a file
- **THEN** focus is on "English", the arrow keys pick another language, and Tab then Enter starts the job

### Requirement: Scanned pages get their words as invisible text

Each page with no text SHALL be read, and the words found SHALL be added over their places in the picture, invisible, in reading order, so that a PDF reader finds and copies them in any of the languages offered. Nothing on a page SHALL look different. (SPEC.md: Tool catalogue; Definition of done)

#### Scenario: A scan in English

- **WHEN** a picture of typed lines is read
- **THEN** PDF.js reads the same lines from the new file, each starting and ending within a hundredth of the page of where it is printed, and the page draws the same

#### Scenario: Hindi

- **WHEN** a picture of the Hindi test page is read as Hindi
- **THEN** its first sentence is read back from the new file letter for letter

#### Scenario: A page on its side or upside down

- **WHEN** a scanned page shows its words turned a quarter or a half, with or without the file saying so
- **THEN** its words are read, and lie over the words in the picture

### Requirement: Pages that already have text are left alone

A page in which any letter is found, and a page on which no words are read, SHALL be left exactly as it was. When no page gets words, the page SHALL say so and give no file. (SPEC.md: States every tool handles)

#### Scenario: A file made of text

- **WHEN** `text.pdf` is read
- **THEN** the page says "No words were added." with the reasons, and there is no Download

### Requirement: What the new file keeps and what the page says

The new file SHALL keep links, form fields, notes, bookmarks, attached files and details, and have no password and no restrictions. The page SHALL say that words may be wrong or missing, and what a page must be like to be read well. (SPEC.md: Definition of done; owner, 13 Nov 2026)

#### Scenario: A protected scan

- **WHEN** a scan is opened with its password and read
- **THEN** the new file opens with no password

### Requirement: Progress, Cancel and failures

The page SHALL say which page is being read, of how many, and Cancel SHALL stop the job at once and keep the file and the language. A failure SHALL be said in one sentence that holds nothing read from the file. (SPEC.md: States every tool handles)

#### Scenario: Cancel

- **WHEN** a visitor presses Cancel while pages are being read
- **THEN** the job stops, and the file and the picked language are still there

#### Scenario: The language data cannot be fetched

- **WHEN** the language's data does not arrive
- **THEN** the page says a part of the site did not load, and the visitor can go back to the file

### Requirement: Work is bounded

One page picture of at most 9 million pixels SHALL be held at a time, and the words kept SHALL be bounded for a page and for a job. (SPEC.md: Privacy, limits and security)

#### Scenario: A page of noise

- **WHEN** a page of thousands of short strokes is read
- **THEN** the job ends, and the file grows by no more than the bounded layer
