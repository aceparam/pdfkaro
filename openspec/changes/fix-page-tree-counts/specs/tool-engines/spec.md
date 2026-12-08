## ADDED Requirements

### Requirement: A PDF's page tree is checked when it is read

Every tool that reads PDFs SHALL check a file's page tree once qpdf reads it as ready, so PDF.js and qpdf find the same page for every page number. The page count given SHALL be the pages found; a tree that fails SHALL make the file damaged (Repair PDF reads it instead), except where Repair could not fix it (too many parts, below); no qpdf instance SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: A lying file is not listed as ready

- **WHEN** a tool other than Repair PDF reads a file whose page tree fails the check
- **THEN** the reading outcome is damaged, and the page shows no page grid, preview, page count or main button for it

#### Scenario: No qpdf instance is added

- **WHEN** a ready file, a lying file, a damaged file and a protected file are read on any PDF tool
- **THEN** each read makes exactly the qpdf instances it made before this change, and the site's own files fetched after the pick are the same for every file

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/` but `page-tree-lies.pdf` and `compress-json-bomb.pdf`
- **THEN** each outcome is what it was before this change, with the same page count

#### Scenario: A protected file

- **WHEN** a protected file with a lying tree is read without its password, then with it
- **THEN** the first outcome asks for the password as today, and the second is damaged

### Requirement: What a page tree must be to pass

From the catalog's indirect `/Pages`, with no `/Parent`, a tree SHALL pass only when: each node's `/Count` equals the pages below it; nothing is reached twice; each kid is an indirect dictionary whose `/Parent` is the node listing it; nodes and the root have no `/Type` or a direct name other than `/Page`, and every page the direct name `/Page`; and no node is over 64 levels deep. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026, "Turn them away too")

#### Scenario: Counts that lie

- **WHEN** a tool reads `page-tree-lies.pdf` (inner counts 1 and 2 for two pages and one, root 4), or a four-page file whose root `/Count` is 3 or 6, or whose inner node over two pages has no `/Count`, `(x)`, 2.5 or 0
- **THEN** the reading outcome is damaged

#### Scenario: An empty node counted right

- **WHEN** a four-page file also holds an inner node with `/Kids []` and `/Count 0`
- **THEN** the reading outcome is ready with 4 pages

#### Scenario: A node or array reached twice

- **WHEN** the root lists the same node twice, a `/Kids` points back to an ancestor, or two nodes name one indirect `/Kids` array
- **THEN** the reading outcome is damaged, and the walk ends after entering each node once

#### Scenario: Kids the two programs read differently

- **WHEN** a kid is a dictionary written in place, a reference to a missing object or a number, a dictionary typed `/Page` that also has `/Kids`, a dictionary with no `/Kids` that is not typed `/Page` (including `/Type /Pages` with `/Kids null` or `/Kids` pointing to a missing object), or `/Kids` is not an array
- **THEN** the reading outcome is damaged

#### Scenario: A `/Type` that is not a direct name

- **WHEN** a node, the root or a page has a `/Type` that is an indirect reference (to the name `/Page` or `/Pages`) or a string; among them a node over two pages whose `/Type` refers to `/Page` and that has a drawing of its own, which PDF.js 6.5.438 would show as a page in place of those two
- **THEN** the reading outcome is damaged, with the link to Repair PDF; a node or root with no `/Type` or another direct name still passes

#### Scenario: Malformed shapes both programs read alike

- **WHEN** a four-page file has a page with no `/Type`, a page dictionary written inside its parent's `/Kids`, or one page object listed by two different nodes, and its counts are right
- **THEN** the reading outcome is damaged, with the link to Repair PDF

#### Scenario: A `/Parent` that lies

- **WHEN** a page's `/Parent` names a node other than the one listing it, is written in place, or is missing; a page listed twice is listed by two different nodes; or the root has a `/Parent`
- **THEN** the reading outcome is damaged

#### Scenario: A page listed twice by the same node

- **WHEN** a four-page file lists one page object twice in the same node and its counts say 4
- **THEN** the reading outcome is damaged, with the link to Repair PDF: qpdf copies the page, and PDF.js refuses a page met twice as a loop in some layouts (its last-page check and its page lookup keep a set of the objects met), so the two can count other pages (as built)

#### Scenario: A tree deeper than 64 levels

- **WHEN** a file's only page hangs 65 levels below the root (or 66), and another file's 64 levels below
- **THEN** the first is unsupported, too many parts to check, with no link to Repair PDF (Repair PDF could not fix it without changing what its pages inherit), and the second ready with 1 page

#### Scenario: Depth beside another fault

- **WHEN** a tree deeper than 64 levels also has a wrong root `/Count` or a lying `/Parent` met before the depth
- **THEN** the walk reports the depth, not the other fault; only too many repeated listings wins over it

#### Scenario: Every file the check passes reads alike

- **WHEN** the check passes a fixture, a crafted shape above, or one of 300 seeded random files (random trees, counts right or wrong, repeated pages and nodes, shared arrays, lying `/Parent`s, null and missing-object `/Kids`, indirect `/Type`s, linearization dictionaries, a second cross-reference table, duplicate object numbers in an object stream's header, mismatched generation numbers)
- **THEN** for every page number the guarded PDF.js and qpdf find the same page object, which draws the same text; every random file the check refuses is reported with a problem code; and for every random file the walk's count of page listings is at least the pages qpdf writes

#### Scenario: Linear work on hostile trees

- **WHEN** a tree of 20,000 nodes names one indirect `/Kids` array of 20,000 entries, a chain is 64 levels deep with 20,000 pages at the bottom, or the root holds 120,000 pages
- **THEN** the walk enters each node and looks at each array entry at most once, and its time stays within `1.5 × the listing's own time + 200 ms`, timed in the same run

### Requirement: The walk follows what qpdf follows

A dictionary written in place inside a `/Kids` array SHALL fail the tree, but when it has its own `/Kids` the walk SHALL still enter it as a node, at any depth, in place inside another too, so every page listing qpdf would copy below it is counted. The walk SHALL stay linear. (SPEC.md: Privacy, limits and security)

#### Scenario: A node written in place with no repeats

- **WHEN** a four-page file has an inner node written inside the root's `/Kids`, and its counts are right
- **THEN** the reading outcome is damaged, and the walk counts the pages below that node

### Requirement: Repeated page listings are bounded

A file whose page objects are listed, in all, more than 1,000 times beyond the number of distinct pages SHALL be turned away on every tool, Repair PDF included, as too many parts to check (tool-page), with no link to Repair PDF, before qpdf copies any page. The listings SHALL be counted over every reachable `/Kids` entry, below nodes written in place too, whatever other fault the tree has, and this refusal SHALL win over any other fault. (SPEC.md: Privacy, limits and security)

#### Scenario: A page listed many times

- **WHEN** a tool reads a file whose one page object is listed 1,002 times in one node with a right count, and another listed 1,001 times
- **THEN** the first is unsupported, too many parts to check, before any job and with no link to Repair PDF, and the second is damaged, with the link to Repair PDF (a page listed twice, above)

#### Scenario: Repeats beside another fault

- **WHEN** a file lists one page object 1,002 times and also has a lying `/Parent` on page 1, or a wrong `/Count` on a node met before the repeats, or a root with a `/Parent`, or its repeats more than 64 levels down
- **THEN** the walk reports too many repeated listings, not the other fault, having looked at each reachable entry once

#### Scenario: Repeats below a node written in place

- **WHEN** a file lists one page object 1,002 times below a node written inside its parent's `/Kids`, and another file below a node written in place inside another node written in place
- **THEN** each is turned away as too many parts to check, the walk having entered each node once

### Requirement: PDF.js finds pages as qpdf does

The shipped PDF.js worker SHALL ignore a file's linearization dictionary. When PDF.js is ready at reading, its page count and first and last pages SHALL be the walked ones, and every page PDF.js draws in the worker that read the file, or in a job, SHALL be the walked page of its number; a difference SHALL make the file damaged, or stop a job with "The pages could not be read.". (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 2 and 7 Dec 2026)

#### Scenario: A linearization dictionary that lies

- **WHEN** a four-page file's linearization dictionary names a decoy page as its first page with `/P 1`, says 2 pages, or points to a first cross-reference table rooting a decoy catalog
- **THEN** the guarded PDF.js shows the four pages qpdf finds, in qpdf's order; the file reads as ready with 4 pages; and the build fails if the linearization place is not found exactly once in each PDF.js build

#### Scenario: PDF.js counts other pages at reading

- **WHEN** PDF.js is ready at reading and a stand-in PDF.js document reports a page count, or a first or last page object, other than the walk's
- **THEN** the reading outcome is damaged, and the walked ids never reach the page

#### Scenario: PDF.js not yet ready at reading

- **WHEN** a file is read before PDF.js has settled (a first pick over a slow link)
- **THEN** the reading does not wait for it and is decided by the qpdf check, and each page drawn later in that worker is compared

#### Scenario: A page drawn differently

- **WHEN** a thumbnail or the preview of page N, drawn in the worker that read the file, finds an object other than walked id N
- **THEN** no picture is given, and the page shows that file's damaged notice

#### Scenario: A reading worker started afresh

- **WHEN** a reading worker is started again (after a job, a thumbnail's time limit or Cancel) and draws a file another worker read
- **THEN** it has no walk for that file and its drawings are not compared; the comparison at reading has already been made for that file

#### Scenario: Jobs that draw with PDF.js

- **WHEN** PDF to JPG and PNG, PDF to text or Crop PDF find a page count or a page object other than the walk's
- **THEN** the job stops with "The pages could not be read." and gives no file

#### Scenario: A file PDF.js cannot open within its bounds

- **WHEN** the thumbnail cap refuses to open a file whose tree passes
- **THEN** the reading outcome is decided by the qpdf check alone, as no preview is shown

### Requirement: qpdf lets go before PDF.js opens

Wherever qpdf and PDF.js both read a file (the reading worker's comparison, and PDF to JPG and PNG and PDF to text jobs, which load qpdf for this), qpdf SHALL list and walk the file first, keep only the page ids, and let the listing and its instance go before PDF.js opens the file or is asked about it. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026, "Accept")

#### Scenario: Order in a job and at reading

- **WHEN** PDF to JPG and PNG or PDF to text runs a job, or the reading worker compares a file with its PDF.js document
- **THEN** the qpdf instance that listed the file has been let go, with only the page ids kept, before PDF.js opens the file or is asked about it

### Requirement: A page tree too large to check

When a file's listing passes the 64 MB cap, reading it would grow qpdf's memory past 384 MiB, its listings pass the repeat allowance, or its tree is deeper than 64 levels, every PDF tool, Repair PDF included, SHALL turn it away before any job as too large inside to check (tool-page). A listing qpdf could not write SHALL make the file damaged. This limits a file's internal listing, not its size. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026, "Turn away")

#### Scenario: Dictionaries past the listing cap

- **WHEN** a tool reads `compress-json-bomb.pdf`, whose listing passes 64 MB
- **THEN** the reading outcome is unsupported, too large inside to check, and no job starts

#### Scenario: A listing qpdf could not write

- **WHEN** qpdf counts a file's pages but writes no listing, or writes something other than its listing
- **THEN** the reading outcome is damaged, with the link to Repair PDF

#### Scenario: Past the cap is judged from the capped file

- **WHEN** qpdf's write into the capped listing is refused and qpdf still exits 0, or says no space was left
- **THEN** the reading outcome is unsupported, too large inside to check, not damaged

#### Scenario: An object stream that unpacks past the bound

- **WHEN** a tool reads a file of about 0.5 MB whose catalog names one object stored in an object stream that unpacks to 480 MiB (qpdf unpacks a whole object stream into its memory to read any object in it)
- **THEN** the reading outcome is unsupported, too large inside to check, on the reading's one qpdf instance, and qpdf's memory grows by no more than 384 MiB while it lists

#### Scenario: A page tree stored in an object stream that unpacks past the bound

- **WHEN** a tool reads a file of 0.5 to 2 MB whose catalog, page tree and page are stored in one object stream that unpacks to 480 MiB to 2 GiB, which qpdf unpacks to count the pages
- **THEN** the reading outcome is unsupported, too large inside to check, from the page count, with no listing made, and the count and any listing on that qpdf together grow its memory by no more than 384 MiB

#### Scenario: Running out of memory while listing

- **WHEN** the browser runs out of memory while qpdf lists a file or its listing is read
- **THEN** the failure is passed on as running out of memory, not as a damaged file

#### Scenario: The worst listing under the cap

- **WHEN** a tool reads a 4.4 MB file of 585,000 small dictionaries in object streams, whose listing is 66,740,226 bytes (99.45% of the 64 MiB cap), and Merge PDF reads three such files one after another
- **THEN** the file reads as ready, and the reading's peak memory in Node and in Chromium stays within the shared ceilings, as recorded in the design

### Requirement: Page reading checks the tree again in the job

When an engine reads every page of a file (`readPages`), it SHALL run the same check on the listing it holds and SHALL require the walked pages, in order, to be qpdf's page list; otherwise the job SHALL stop with "The pages could not be read." before anything is drawn or written. No qpdf instance SHALL be added. (SPEC.md: Rules for the code, 2)

#### Scenario: An engine given a lying file directly

- **WHEN** Edit PDF's engine is run on `page-tree-lies.pdf` with a rectangle on page 2, without reading it first
- **THEN** the job stops with "The pages could not be read." and no file is made

#### Scenario: Ordinary files in the job

- **WHEN** every engine that reads every page runs on every fixture
- **THEN** every output is byte for byte what it was before this change (trailer `/ID` aside, `Date.now` fixed)

### Requirement: No file contents leave the page while a tree is checked

Checking a page tree and comparing it with PDF.js SHALL happen in the tool worker; no request SHALL carry file contents, file names or passwords, the walked ids SHALL not be posted to the page, and nothing of the tree SHALL be logged or put in an error. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks `page-tree-lies.pdf` and a ready file on Delete pages and on Edit PDF, and runs a PDF to JPG job and a PDF to text job
- **THEN** no request carries the file, its name or a password, as the shared watch records; nothing is stored; and neither the page's title, its address nor its console holds the file's name
