## ADDED Requirements

### Requirement: A page tree that fails the check is a damaged file

When a PDF's page tree fails the shared check (tool-engines, "A PDF's page tree is checked when it is read"), every tool that takes PDFs except Repair PDF SHALL show the existing damaged notice for that file, with its existing words, buttons and link to Repair PDF, and SHALL show no thumbnail, page count or main button for it. (SPEC.md: States every tool handles, Damaged file; CLAUDE.md: Owner decisions, 28 Nov 2026 and 6 Dec 2026)

#### Scenario: A lying file on a page tool

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Delete pages, and on Edit PDF
- **THEN** the page says "page-tree-lies.pdf is damaged and cannot be read.", offers to carry on without it, and after that button says "Repair PDF may be able to recover it. On that page, choose the file again." with the link "Go to Repair PDF"; no page grid, preview or main button is shown

#### Scenario: A lying file among others on Merge PDF

- **WHEN** a visitor chooses `text.pdf` and `page-tree-lies.pdf` on Merge PDF
- **THEN** `text.pdf` is listed as ready and `page-tree-lies.pdf` gets the damaged notice, and leaving it out lets the merge run

#### Scenario: Keyboard and screen reader

- **WHEN** the damaged notice for a lying file is shown and a keyboard user presses Tab from its heading
- **THEN** focus and announcements are those of every damaged notice: the button to carry on without the file first, then "Go to Repair PDF", and the status region reads the heading, the advice and the Repair sentence

#### Scenario: Repaired, then used

- **WHEN** a visitor repairs `page-tree-lies.pdf` on Repair PDF and chooses the downloaded file on Delete pages
- **THEN** it is listed as ready with 4 pages, and its thumbnails show "one", "two", "three" and "four" in that order

### Requirement: A file too large to check its pages

When a PDF's dictionaries pass the 64 MB listing cap, so its page tree cannot be checked, every tool that takes PDFs except Repair PDF SHALL turn the file away before the job with "<name> has too many parts for this tool to check." and "Try another copy of it.", whatever the tool's own advice for unreadable files, and with no link to Repair PDF. The words are drafts for the owner's review. (SPEC.md: States every tool handles, Failed and Too large; Privacy, limits and security)

#### Scenario: A file of huge dictionaries

- **WHEN** a visitor chooses `compress-json-bomb.pdf` on Compress PDF, on Delete pages and on Remove a password
- **THEN** each page says "compress-json-bomb.pdf has too many parts for this tool to check." with "Try another copy of it.", offers to carry on without it, shows no link to Repair PDF and no main button; Remove a password does not show its certificate advice

#### Scenario: Read aloud and by keyboard

- **WHEN** that notice is shown
- **THEN** the status region reads the heading and the advice once, and the button to carry on without the file is reached by Tab with a visible focus outline, as on every notice for an unreadable file

#### Scenario: The worker's answer is checked

- **WHEN** a worker answers a reading with the new reason and any key beside the kind and the reason, or with a reason the page does not know
- **THEN** the answer is refused as malformed, as for every reading outcome the shared check refuses, and the file is not listed as ready
