## ADDED Requirements

### Requirement: WebP and TIFF to PDF is one tool with two pages

The catalogue's "HEIC, WebP, TIFF to PDF" SHALL be one registry entry, `webp-tiff-to-pdf`, in the "Convert to PDF" group after Image to PDF, with the pages `/webp-to-pdf` and `/tiff-to-pdf`. `/heic-to-pdf` SHALL NOT be published: HEIC is left out for now. Image to PDF's entry SHALL NOT change. (SPEC.md: Tool catalogue; CLAUDE.md: Owner decisions, 13 Nov 2026 and 29 Nov 2026)

#### Scenario: The home page lists the pages

- **WHEN** the home page is built
- **THEN** "WebP to PDF" and "TIFF to PDF" are listed under "Convert to PDF" after "Image to PDF", each linking to its own page, and no "HEIC to PDF" is listed

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `webp-tiff-to-pdf` counts at the catalogue place of HEIC, WebP, TIFF to PDF, after PNG to PDF

#### Scenario: The catalogue test runs

- **WHEN** the catalogue test compares the registry with `catalogue.ts`
- **THEN** `/heic-to-pdf` is named as left out by the owner's decision of 29 Nov 2026, not as missing, and a published `/heic-to-pdf` fails the test

### Requirement: Accepted types may name file extensions

A tool's accepted list in the registry MAY name file extensions beside media types, and the picker's `accept` attribute SHALL carry both, so a system that does not know a picture type still offers the file. Which files are taken SHALL still be decided by their first bytes, never by the name. (SPEC.md: Tool page anatomy, 3; Privacy, limits and security)

#### Scenario: A TIFF with no known type

- **WHEN** a visitor's system reports no media type for `scan.tif`
- **THEN** the picker on `/tiff-to-pdf` still offers it, and it is taken because its first bytes are a TIFF's

#### Scenario: A renamed file

- **WHEN** a PNG is named `scan.tif`
- **THEN** it is taken as a PNG, from its first bytes
