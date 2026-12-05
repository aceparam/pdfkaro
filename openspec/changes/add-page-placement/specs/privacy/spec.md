# privacy

## ADDED Requirements

### Requirement: Placements and page previews stay in the browser

Placements SHALL be kept only in the page's memory and sent only to the tool worker with the job. A preview SHALL be made only by the tool worker and shown only through a `blob:` address revoked when it is replaced or the file is forgotten. Neither SHALL be stored, put in the address or title, logged or sent in any request, and which site files a placement tool fetches SHALL not depend on the file. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries a placement or a preview

- **WHEN** the harness page is used to add, drag, type and remove items and change pages, with every request recorded
- **THEN** no request leaves the page after it has loaded, and no cookie, storage entry or address change is made

#### Scenario: A preview's address is revoked

- **WHEN** the shown page changes, or the file is removed
- **THEN** the old preview's `blob:` address no longer loads

#### Scenario: The placer's code is fetched for every pick

- **WHEN** a test entry with a placement is picked with an ordinary, a damaged, a protected and a wrong-kind file
- **THEN** the placer's code and styles are fetched at the pick in every case, before the file is read, and no other site file is fetched because of what the file holds
