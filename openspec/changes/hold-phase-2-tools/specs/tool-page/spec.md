## MODIFIED Requirements

### Requirement: Damaged file state

When a file is damaged the page SHALL say so, name it, and offer to carry on without it. In a build where Repair PDF is published, every other tool that takes PDFs SHALL also link to it after that button, with a plain registry address holding nothing of the file; the scenarios give the words and the handover. In a build where Repair PDF is held back or has no entry, no Repair sentence or link SHALL be shown. (SPEC.md: States every tool handles; Rules for the code, 5; CLAUDE.md: Owner decisions, 28 Nov 2026 and 11 Dec 2026)

#### Scenario: A damaged file is chosen

- **WHEN** a visitor chooses a PDF that the tool cannot read
- **THEN** the page says "appendix.pdf is damaged and cannot be read.", names it, and offers to carry on without it

#### Scenario: Repair PDF is not published

- **WHEN** a file is damaged and Repair PDF has no registry entry, or is held back from the build (the published build while launch ships Phase 1 only)
- **THEN** no Repair sentence or link to Repair PDF is shown, the status region announces only the heading and the advice, and Tab goes from the button to carry on without the file to the next control after the notice

#### Scenario: Repair PDF is published

- **WHEN** a file is damaged on Merge PDF and Repair PDF is published in the build (the full test build today)
- **THEN** after the "Leave this file out" button the notice says, on its own line, "Repair PDF may be able to recover it. On that page, choose the file again." with a link "Go to Repair PDF", at least 44px tall, to Repair's address under the site's base path, holding nothing of the file; following it opens Repair PDF in the same tab with no file listed and no leave-page prompt

#### Scenario: The status announcement

- **WHEN** the damaged notice with the link is shown
- **THEN** the status region announces the heading, the advice and the Repair sentence

#### Scenario: Once files can be handed over

- **WHEN** files can be handed over between tools in memory and a file is damaged on Merge PDF
- **THEN** the link opens Repair PDF with that file already loaded, and the sentence about choosing the file again is no longer shown

#### Scenario: Keyboard and screen reader

- **WHEN** focus moves to the damaged notice's heading and a keyboard user presses Tab
- **THEN** the button to carry on without the file is reached first and the link "Go to Repair PDF" next, both with a visible focus outline, and a screen reader reads the heading, the advice and the sentence about Repair PDF in that order

#### Scenario: A tool that does not take PDFs

- **WHEN** a picture is damaged on Image to PDF
- **THEN** no link to Repair PDF is shown

#### Scenario: Repair PDF's own page

- **WHEN** a file is too damaged for Repair PDF itself
- **THEN** its damaged notice shows no link to Repair PDF

#### Scenario: Nothing of the file goes with the link

- **WHEN** a visitor picks a damaged file with a marked name on Merge PDF, then follows the link, then goes Back
- **THEN** no request for the Repair page is made before the click; the request is a plain `GET` with no query or fragment and no marked string in any header; cookies, storage, `window.name`, the address and `history.state` (null) hold nothing of the file on either page; and after Back the name and the file are gone


### Requirement: A page tree that fails the check is a damaged file

When a PDF's page tree fails the shared check, or PDF.js finds other pages than the walk (tool-engines), every tool that takes PDFs except Repair PDF SHALL, except past the repeat allowance (see below), show the existing damaged notice for that file, with its existing words and buttons, its link to Repair PDF in a build where Repair PDF is published, and no thumbnail, page count or main button for it. (SPEC.md: States every tool handles, Damaged file; CLAUDE.md: Owner decisions, 28 Nov 2026, 7 Dec 2026 and 11 Dec 2026)

#### Scenario: A lying file on a page tool

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Delete pages, and on Edit PDF, in the full test build
- **THEN** the page says "page-tree-lies.pdf is damaged and cannot be read.", offers to carry on without it, and after that button says "Repair PDF may be able to recover it. On that page, choose the file again." with the link "Go to Repair PDF"; no page grid, preview or main button is shown

#### Scenario: A lying file in the published build

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Delete pages in the published build, where Repair PDF is held
- **THEN** the page says "page-tree-lies.pdf is damaged and cannot be read." and offers to carry on without it, with no Repair sentence or link; no page grid or main button is shown

#### Scenario: A lying file among others on Merge PDF

- **WHEN** a visitor chooses `text.pdf` and `page-tree-lies.pdf` on Merge PDF
- **THEN** `text.pdf` is listed as ready and `page-tree-lies.pdf` gets the damaged notice, and leaving it out lets the merge run

#### Scenario: A page drawn differently after the file was listed

- **WHEN** a file listed as ready has a thumbnail whose page PDF.js finds differently from the walk (a stand-in in the test)
- **THEN** that thumbnail shows no picture, the file's row becomes the damaged notice with the Repair link, and the main button no longer counts it

#### Scenario: Keyboard and screen reader

- **WHEN** the damaged notice for a lying file is shown in a build where Repair PDF is published
- **THEN** the status region reads the heading, the advice and the Repair sentence, and Tab reaches the button to carry on without the file and then "Go to Repair PDF", each with a visible focus outline, as on every damaged notice (where focus starts after the notice appears is the shared gap left for later, entry 43)

#### Scenario: Repaired, then used

- **WHEN** a visitor repairs `page-tree-lies.pdf` on Repair PDF and chooses the downloaded file on Delete pages, in the full test build
- **THEN** it is listed as ready with 4 pages whose thumbnails show "one", "two", "three" and "four" in that order

