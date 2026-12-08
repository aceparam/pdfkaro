## ADDED Requirements

### Requirement: A page tree that fails the check is a damaged file

When a PDF's page tree fails the shared check, or PDF.js finds other pages than the walk (tool-engines), every tool that takes PDFs except Repair PDF SHALL show the existing damaged notice for that file (past the repeat allowance, the too-many-parts notice instead), with its existing words, buttons and link to Repair PDF, and no thumbnail, page count or main button for it. (SPEC.md: States every tool handles, Damaged file; CLAUDE.md: Owner decisions, 28 Nov 2026 and 7 Dec 2026)

#### Scenario: A lying file on a page tool

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Delete pages, and on Edit PDF
- **THEN** the page says "page-tree-lies.pdf is damaged and cannot be read.", offers to carry on without it, and after that button says "Repair PDF may be able to recover it. On that page, choose the file again." with the link "Go to Repair PDF"; no page grid, preview or main button is shown

#### Scenario: A lying file among others on Merge PDF

- **WHEN** a visitor chooses `text.pdf` and `page-tree-lies.pdf` on Merge PDF
- **THEN** `text.pdf` is listed as ready and `page-tree-lies.pdf` gets the damaged notice, and leaving it out lets the merge run

#### Scenario: A page drawn differently after the file was listed

- **WHEN** a file listed as ready has a thumbnail whose page PDF.js finds differently from the walk (a stand-in in the test)
- **THEN** that thumbnail shows no picture, the file's row becomes the damaged notice with the Repair link, and the main button no longer counts it

#### Scenario: Keyboard and screen reader

- **WHEN** the damaged notice for a lying file is shown
- **THEN** the status region reads the heading, the advice and the Repair sentence, and Tab reaches the button to carry on without the file and then "Go to Repair PDF", each with a visible focus outline, as on every damaged notice (where focus starts after the notice appears is the shared gap left for later, entry 43)

#### Scenario: Repaired, then used

- **WHEN** a visitor repairs `page-tree-lies.pdf` on Repair PDF and chooses the downloaded file on Delete pages
- **THEN** it is listed as ready with 4 pages whose thumbnails show "one", "two", "three" and "four" in that order

### Requirement: A file too large inside to check

When a PDF passes the 64 MB listing cap or the repeat allowance (tool-engines), every PDF tool SHALL turn the file away before the job with "<name> has too many parts inside for this tool to check." and "Open it in a PDF reader, print it to a new PDF, and choose the new file." (form tools: their own), row "Too many parts to check", in place of the tool's own words, with no Repair link, limit or size. (SPEC.md: States every tool handles, Too large; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: A file of huge listing

- **WHEN** a visitor chooses `compress-json-bomb.pdf` on Compress PDF, Delete pages, Remove a password, Flatten PDF and Repair PDF
- **THEN** each page says "compress-json-bomb.pdf has too many parts inside for this tool to check." with "Open it in a PDF reader, print it to a new PDF, and choose the new file.", offers to carry on without it, shows no link to Repair PDF and no main button; Remove a password shows no certificate advice and Flatten PDF not its "cannot be flattened" heading; Repair PDF never says the file has no damage

#### Scenario: Many repeated page listings

- **WHEN** a visitor chooses a file whose one page object is listed 1,002 times on Delete pages
- **THEN** the page says "<name> has too many parts inside for this tool to check." with the printing advice, offers to carry on without it, and shows no damaged notice, no link to Repair PDF and no main button

#### Scenario: Beside a ready file on Merge PDF

- **WHEN** a visitor chooses `text.pdf` and `compress-json-bomb.pdf` on Merge PDF
- **THEN** `text.pdf` is ready, the other row says "Too many parts to check" with its notice, and leaving it out lets the merge run

#### Scenario: Read aloud and by keyboard

- **WHEN** that notice is shown
- **THEN** the status region reads the heading and the advice once, and Tab reaches the button to carry on without the file with a visible focus outline, as on every notice for an unreadable file; the end-to-end test does not assume focus on the heading

#### Scenario: The worker's answer is checked

- **WHEN** a worker answers a reading with the new reason and any key beside the kind and the reason, with a reason the page does not know, or from an engine whose reading does not load qpdf
- **THEN** the answer is refused as malformed, as for every reading outcome the shared check refuses, and the file is not listed as ready

#### Scenario: A long reading

- **WHEN** a file of very many objects takes seconds to read
- **THEN** its row shows "Getting ready" as for every file, and nothing else is added to the page

### Requirement: A form tool's own advice for a file too large inside to check

A tool whose engine declares form fields SHALL give its own advice for a file too large inside to check, as a registry word, in place of the advice to print it to a new PDF (which would remove the fields); Fill a form's SHALL be "Open it in a PDF reader to fill it in.". The page SHALL choose the advice from the registry word, never from a tool's id. (SPEC.md: States every tool handles, Too large; Rules for the code, 1)

#### Scenario: On Fill a form

- **WHEN** a visitor chooses `compress-json-bomb.pdf` on Fill a form
- **THEN** the page says "compress-json-bomb.pdf has too many parts inside for this tool to check." with "Open it in a PDF reader to fill it in." (its registry word), never the advice to print it to a new PDF, and shows no field list, Repair link or main button

#### Scenario: A form tool without its own advice

- **WHEN** the registry declares a tool whose engine declares form fields but gives no advice for a file too large inside to check
- **THEN** the registry test fails; the page's words never depend on a tool's id
