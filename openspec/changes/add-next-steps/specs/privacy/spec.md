# Spec Delta

## ADDED Requirements

### Requirement: Next steps carry nothing of the file

A next step SHALL be a plain link holding nothing of the file, its name or a password. Showing the next steps SHALL make no request and store nothing; no page is prefetched. Following one SHALL make only the ordinary request for that page. (SPEC.md: Privacy, limits and security, Browser tools and Whole site; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The result with next steps is shown

- **WHEN** a job finishes and its result lists next steps, and the page is watched for one second
- **THEN** no request is made from the page or its workers, and no cookie, storage entry or Cache API entry exists

#### Scenario: A next step is followed

- **WHEN** a visitor finishes a merge of `secret-report.pdf` and follows "Compress PDF"
- **THEN** the only request it starts is a `GET` for the Compress PDF page with no body and no query, the address, the request and the new page hold neither the file's name nor any part of it, and the no-upload test passes from the pick to the new page's load

#### Scenario: The no-upload test

- **WHEN** each tool's existing no-upload test reaches the result
- **THEN** it also checks that every next step's address is a plain page address on the site's own origin holding no part of the file or its name

### Requirement: The Privacy draft says what following a next step tells GitHub

While it is a draft, the Privacy page SHALL say that following a next step asks GitHub for that tool's page like any link, which can tell GitHub that the job gave one file and, through the address the browser sends, on which tool page; and that nothing of the file goes with it. (SPEC.md: Whole site; CLAUDE.md: add-next-steps owner question 6)

#### Scenario: The page is read

- **WHEN** the unit tests read the Privacy page's section on what GitHub can tell
- **THEN** it holds the next-steps sentence, marked as a draft, with no absolute claim and no word from "Banned patterns"

#### Scenario: Next steps are removed

- **WHEN** no published tool names a next step but the sentence is still on the page
- **THEN** a unit test fails and says to remove or reword it
