# privacy

## ADDED Requirements

### Requirement: Placements and page previews stay in the browser

Placements SHALL be kept only in the page's memory and sent only to the tool worker with the job. A preview SHALL be made only by the tool worker and shown only through a `blob:` address revoked when it is replaced, when the file is forgotten and when the page is left. Neither SHALL be stored, put in the address or title, logged or sent in any request. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries a placement or a preview

- **WHEN** the harness page is used to pick a file, add, drag, type and remove items, change pages and run the job, with every request recorded and the file's name and a word from its page text as the secrets
- **THEN** every request after the pick passes the shared no-upload rules: only `GET` requests with no body, no query, no header set by a script and no cookie, each for a file on the exact list of the harness build's files for the pick and job phases, none holding a secret; and no cookie, storage entry or address change is made

#### Scenario: A preview's address is revoked

- **WHEN** the shown page changes, the file is removed, or the page is left
- **THEN** the old preview's `blob:` address no longer loads

### Requirement: A placement tool's requests do not depend on the file

Which site files a placement tool fetches SHALL not depend on the file, even when a fetch of the placer's code fails. (SPEC.md: Privacy, limits and security, Browser tools; owner decision of 22 Nov 2026, requests must not depend on the file)

#### Scenario: The placer's code is fetched for every pick

- **WHEN** a test entry with a placement is picked with an ordinary, a damaged, a protected and a wrong-kind file
- **THEN** the placer's code and styles are fetched at the pick in every case, before the file is read, and no other site file is fetched because of what the file holds

#### Scenario: A failed fetch of the placer's code

- **WHEN** the first fetch of the placer's code fails
- **THEN** it is not fetched again by a later render or a later pick on that page, and the page shows the same failure whatever the file holds
