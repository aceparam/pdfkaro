## ADDED Requirements

### Requirement: The Privacy page says which checks are not made yet

Where the Privacy page rests a statement on the site's tests, it SHALL name the browsers they ran in, and SHALL say of Firefox or Safari that a check is still missing until it is made. (SPEC.md: Whole site, "checked against the code before each release")

#### Scenario: Requests that do not depend on the file

- **WHEN** the page says the programs fetched do not depend on the file
- **THEN** it says the site's tests check this in Chrome, and not yet in Firefox or Safari
