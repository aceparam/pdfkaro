## MODIFIED Requirements

### Requirement: The Privacy draft is marked and kept from search engines

The Privacy page is published by the owner's word of 30 Dec 2026, which left finishing it to the agent; the owner is asked to read it before an upload that changes it. A Privacy page put back to a draft SHALL begin with a draft line, carry `noindex` at the site's root and stay out of the sitemap until the owner's word again. (SPEC.md: Build phases, 6; CLAUDE.md: Owner decisions, 13 Nov and 30 Dec 2026)

#### Scenario: The draft at the site's root

- **WHEN** the site is built at its root and the Privacy page still shows the draft line
- **THEN** the page carries `noindex`, keeps its canonical and social tags, and `sitemap.xml` does not list it

#### Scenario: A draft marked written by mistake

- **WHEN** the Privacy page is marked written while it still shows the draft line, or marked not written while it shows neither the draft line nor a placeholder sentence
- **THEN** the build check names the page and fails

## ADDED Requirements

### Requirement: The Privacy page says which checks are not made yet

Where the Privacy page rests a statement on the site's tests, it SHALL name the browsers they ran in, and SHALL say of Firefox or Safari that a check is still missing until it is made. (SPEC.md: Whole site, "checked against the code before each release")

#### Scenario: Requests that do not depend on the file

- **WHEN** the page says the programs fetched do not depend on the file
- **THEN** it says the site's tests check this in Chrome, and not yet in Firefox or Safari
