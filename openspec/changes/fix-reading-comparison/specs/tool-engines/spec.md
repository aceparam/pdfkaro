## MODIFIED Requirements

### Requirement: PDF.js finds pages as qpdf does

The shipped PDF.js worker SHALL ignore a file's linearization dictionary. At every reading that gives a ready outcome with a walk, the tool worker SHALL wait for the pick set to settle, held to the same limit as a reading failure, and then compare PDF.js's page count and first and last pages with the walked ones before posting the outcome; that comparison SHALL never change an outcome after it is posted. Past the hold, the outcome SHALL be posted uncompared, and the first and last pages are then compared only when drawn. Every page PDF.js draws in the worker that read the file, or in a job, SHALL be the walked page of its number; a difference SHALL make the file damaged, or stop a job with "The pages could not be read.". (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 2, 7 and 11 Dec 2026)

#### Scenario: A linearization dictionary that lies

- **WHEN** a four-page file's linearization dictionary names a decoy page as its first page with `/P 1`, says 2 pages, or points to a first cross-reference table rooting a decoy catalog
- **THEN** the guarded PDF.js shows the four pages qpdf finds, in qpdf's order; the file reads as ready with 4 pages; and the build fails if the linearization place is not found exactly once in each PDF.js build

#### Scenario: PDF.js counts other pages at reading

- **WHEN** a stand-in PDF.js document reports a page count, or a first or last page object, other than the walk's
- **THEN** the reading outcome is damaged, posted once, and the walked ids never reach the page

#### Scenario: PDF.js not yet ready at reading

- **WHEN** a file's reading ends before PDF.js's set has settled (a first pick over a slow link)
- **THEN** no outcome is posted until the set settles; the file is then opened in PDF.js and compared, and the one outcome posted is ready or damaged by that comparison

#### Scenario: PDF.js arrives before the reading

- **WHEN** PDF.js's set has settled before the reading ends
- **THEN** the file is compared and the outcome posted exactly as when PDF.js arrives after, so the reading's outcome and the steps taken do not depend on which arrived first

#### Scenario: PDF.js not settled within the hold

- **WHEN** PDF.js's set has not settled within the hold (60 s)
- **THEN** the outcome is posted once, decided by the qpdf check, and each page drawn later in that worker is compared

#### Scenario: One hold for the whole worker

- **WHEN** two files are read in one worker whose PDF.js set never settles, or a password is typed again after the hold has passed
- **THEN** the first reading waits the hold once; the later readings, and any reading failure, are posted at once, uncompared, without a second hold

#### Scenario: PDF.js's set fails to load

- **WHEN** the thumbnail code fails to load
- **THEN** the reading outcome is decided by the qpdf check alone, posted once the set has settled

#### Scenario: A page drawn differently

- **WHEN** a thumbnail or the preview of page N, drawn in the worker that read the file, finds an object other than walked id N
- **THEN** no picture is given, and the page shows that file's damaged notice

#### Scenario: A reading worker started afresh

- **WHEN** a reading worker is started again (after a job, a thumbnail's time limit or Cancel) and draws a file another worker read
- **THEN** it has no walk for that file and its drawings, the middle pages included, are not compared (a known limit); the comparison at reading has been made for that file unless its reading passed the hold or PDF.js could not compare it (the set failed to load, the file could not be opened within its bounds, or a page could not be found)

#### Scenario: Jobs that draw with PDF.js

- **WHEN** PDF to JPG and PNG, PDF to text or Crop PDF find a page count or a page object other than the walk's
- **THEN** the job stops with "The pages could not be read." and gives no file

#### Scenario: A file PDF.js cannot open within its bounds

- **WHEN** the thumbnail cap refuses to open a file whose tree passes
- **THEN** the reading outcome is decided by the qpdf check alone, as no preview is shown

#### Scenario: No request changes

- **WHEN** every tool page's no-upload test and the uniform-requests test run on every fixture
- **THEN** they pass unchanged: the same files are fetched after each pick in the same order, and no request carries file contents, file names or passwords
