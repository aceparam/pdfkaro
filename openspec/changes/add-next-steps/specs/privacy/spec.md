# Spec Delta

## ADDED Requirements

### Requirement: Next steps carry nothing of the file

A next step SHALL be a plain link holding nothing of the file, its name or a password. Showing the next steps SHALL make no request and store nothing, and the site asks for no prefetch. Following one SHALL start only the request for that page and then that page's own files. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026 and 7 Dec 2026)

#### Scenario: The result with next steps is shown

- **WHEN** a job finishes and its result lists next steps, and the page is watched for one second while the pointer rests on each link in turn
- **THEN** no request is made from the page or its workers, and no cookie, storage entry or Cache API entry exists

#### Scenario: A next step is followed

- **WHEN** a visitor finishes a merge of a file whose name holds a marker and follows "Compress PDF"
- **THEN** it starts one `GET` for the Compress PDF page with no body, no query and no `Sec-Purpose` or `Purpose` header, whose `Referer` is Merge PDF's plain page address with no query or fragment, and then only Compress PDF's own files before a pick; judged against Merge PDF's tool files and Compress PDF's page files, the no-upload watcher finds no violation from the pick to the new page's load

#### Scenario: Nothing of the result survives the link

- **WHEN** the visitor has followed a next step and then goes Back, whether or not the browser restores the page from its back-forward cache
- **THEN** the result's `blob:` address no longer gives the file, Merge PDF shows its empty picker, and neither page's title nor HTML holds the marker

#### Scenario: The no-upload test

- **WHEN** each tool's existing no-upload test reaches the result
- **THEN** it also checks that every next step's address is a plain page address on the site's own origin holding no part of the file or its name

### Requirement: The Privacy draft says what following a link tells GitHub

While it is a draft, the Privacy page SHALL say what following a next step or the Repair link can tell GitHub, as the scenarios list, and that nothing of the file goes with it. (SPEC.md: Whole site; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: The next-steps paragraph

- **WHEN** the unit tests read the Privacy page's section on what GitHub can tell
- **THEN** it says, as a draft, that a next step shows only when a job gave one file and never for a zip, text or no new file; that one file on Split PDF means the file had one page; that on a Compress to a target size page the links show whether or not the target was reached; that the time of the request tells roughly when the job finished; and that nothing of the file goes with it

#### Scenario: Pictures with next steps

- **WHEN** the unit tests read the paragraph while PDF to JPG and PNG and Extract images name Image to PDF
- **THEN** it also says that one file there means one page, or exactly one picture this tool copies, and that Extract images uses the same link for a JPG and a PNG

#### Scenario: Tools that give no new file when there is nothing to change

- **WHEN** the unit tests read the paragraph while Compress PDF, Crop PDF, Resize pages, Grayscale PDF, Repair PDF, Flatten PDF or Remove a password names a next step
- **THEN** it also says that on each of those pages a job gives a new file only when there was something to change, so following a link there can tell GitHub the file had something to change, and on Remove a password that it had a password or restrictions; a unit test fails if a tool with that outcome names a step and the sentence leaves its page out

#### Scenario: How GitHub can tell

- **WHEN** the unit tests read the next-steps and Repair paragraphs
- **THEN** each says GitHub can tell this for example through the address the browser sends, and that dropping that address would not stop requests being linked by IP address and timing, with no absolute claim and no word from "Banned patterns"

#### Scenario: Next steps are removed

- **WHEN** no published tool names a next step but the paragraph is still on the page
- **THEN** a unit test fails and says to remove or reword it
