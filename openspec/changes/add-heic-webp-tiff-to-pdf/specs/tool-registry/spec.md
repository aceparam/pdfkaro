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

### Requirement: Every accepted type has a first-bytes check

A tool's `accepts` in the registry SHALL list media types only, and every one SHALL have a first-bytes check, so no file of another kind reaches the worker. The picker's `accept` attribute SHALL add the extensions for those types from one map kept beside the first-bytes checks, used only for that attribute. Which files are taken SHALL be decided by first bytes, never by name. (SPEC.md: Tool page anatomy, 3; Privacy, limits and security)

#### Scenario: A media type with no check

- **WHEN** a registry entry accepts a media type that has no first-bytes check
- **THEN** the registry test fails

#### Scenario: The TIFF picker

- **WHEN** `/tiff-to-pdf` is built
- **THEN** its picker's `accept` attribute is `image/webp,image/tiff,image/jpeg,image/png,.webp,.tif,.tiff`, checked in the built HTML

#### Scenario: Other pages' pickers

- **WHEN** every other tool page is built after this change
- **THEN** its picker's `accept` attribute is exactly what it was before, including Sign PDF's picture field

#### Scenario: A renamed file

- **WHEN** a PNG is named `scan.tif`
- **THEN** it is taken as a PNG, from its first bytes

### Requirement: A tool's own words for a recognised file it refuses

A tool MAY carry, in its registry words, a sentence and advice for HEIC files, and words for too-large and browser refusals exactly when its engine declares those outcomes; shared code SHALL use them only when present and SHALL NOT check a tool's id. Without them a HEIC SHALL get the tool's ordinary refusal. (SPEC.md: Rules for the code, 1; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: Other tools' words

- **WHEN** the refusal words of every other tool are rendered for a HEIC and a text file
- **THEN** they are word for word as before this change
