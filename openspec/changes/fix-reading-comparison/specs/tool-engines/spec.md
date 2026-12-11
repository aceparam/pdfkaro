## MODIFIED Requirements

### Requirement: PDF.js finds pages as qpdf does

The shipped PDF.js worker SHALL ignore a file's linearization dictionary. A reading SHALL never wait for PDF.js, and its outcome SHALL never be changed by PDF.js after it is posted. The first time a file is drawn with PDF.js in the worker that read it, PDF.js's page count and first and last pages SHALL be compared with the walked ones before the page is drawn, and every page PDF.js draws in that worker, or in a job, SHALL be the walked page of its number; a difference SHALL give no picture and show the file's damaged notice, or stop a job with "The pages could not be read.". A reading failure SHALL wait at most one hold per worker for the pick set. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 2, 7 and 11 Dec 2026)

#### Scenario: A linearization dictionary that lies

- **WHEN** a four-page file's linearization dictionary names a decoy page as its first page with `/P 1`, says 2 pages, or points to a first cross-reference table rooting a decoy catalog
- **THEN** the guarded PDF.js shows the four pages qpdf finds, in qpdf's order; the file reads as ready with 4 pages; and the build fails if the linearization place is not found exactly once in each PDF.js build

#### Scenario: PDF.js counts other pages at reading

- **WHEN** a stand-in PDF.js document reports a page count, or a first or last page object, other than the walk's
- **THEN** the reading outcome is ready, posted at once with nothing opened in PDF.js, and the walked ids never reach the page; the file's first drawing, of any page, gives no picture and shows the damaged notice

#### Scenario: PDF.js not yet ready at reading

- **WHEN** a file is read before PDF.js has settled (a first pick over a slow link), or after
- **THEN** the reading does not wait for it and is decided by the qpdf check, the same way in both cases; the count and the first and last pages are compared before the file's first drawing in that worker

#### Scenario: The ends are compared once

- **WHEN** a file is drawn several times in the worker that read it
- **THEN** its count and first and last pages are compared once, on the document the first drawing opened, and each later drawing compares only its own page; a new reading of the file compares them again

#### Scenario: A page drawn differently

- **WHEN** a thumbnail or the preview of page N, drawn in the worker that read the file, finds an object other than walked id N
- **THEN** no picture is given, and the page shows that file's damaged notice

#### Scenario: A reading worker started afresh

- **WHEN** a reading worker is started again (after a job, a thumbnail's time limit or Cancel) and draws a file another worker read
- **THEN** it has no walk for that file and its drawings are not compared (a known limit, wider than before: a file first drawn there has had no comparison at all)

#### Scenario: Jobs that draw with PDF.js

- **WHEN** PDF to JPG and PNG, PDF to text or Crop PDF find a page count or a page object other than the walk's
- **THEN** the job stops with "The pages could not be read." and gives no file

#### Scenario: A file PDF.js cannot open within its bounds

- **WHEN** the thumbnail cap refuses to open a file whose tree passes
- **THEN** the reading outcome is decided by the qpdf check alone, as no preview is shown

#### Scenario: One hold for reading failures

- **WHEN** several files fail to read in one worker whose PDF.js set never settles
- **THEN** the first failure waits the hold once and later failures in that worker are posted at once

#### Scenario: No request changes

- **WHEN** every tool page's no-upload test and the uniform-requests test run on every fixture
- **THEN** they pass unchanged, and no request carries file contents, file names or passwords
