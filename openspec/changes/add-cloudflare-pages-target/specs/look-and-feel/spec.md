# look-and-feel

## MODIFIED Requirements

### Requirement: Header and footer

The header SHALL be a full-width bar holding the site name as a text link and a link to "All tools". It MUST NOT stick to the top while scrolling. The footer SHALL be text links in this order: About, Privacy, Changes, Known problems, Contact, leaving out each page the owner has not written or approved. Such a page MUST NOT be built, and with no page to link there is no footer. (SPEC.md: What to build; Banned patterns)

#### Scenario: A page is scrolled

- **WHEN** a visitor scrolls down a long page
- **THEN** the header bar scrolls away with the page

#### Scenario: No site page is ready

- **WHEN** the site is built while all five are hidden
- **THEN** no page has a footer or links to them, and their addresses answer with the 404 page

#### Scenario: Only About is ready

- **WHEN** the site is built with About written and the other four hidden
- **THEN** every page's footer links About alone, `/about` holds the owner's words exactly and is in the sitemap, and the other four addresses answer with the 404 page

## REMOVED Requirements

### Requirement: Pages only the owner writes

**Reason**: marked placeholder pages and a built Privacy draft are replaced by leaving the pages out (owner, 22 Dec 2026).
**Migration**: see "Site pages wait for the owner", which keeps what agents must not write.

## ADDED Requirements

### Requirement: Site pages wait for the owner

Agents MUST NOT write the Changes and Known problems pages, change the owner's words on About, or invent a person, an address, a backstory or a motive for the site. A page the owner has not written, and an agent's draft the owner has not approved, SHALL NOT be built or linked. (SPEC.md: Pages only the owner can write; CLAUDE.md: Owner decisions, 22 and 23 Dec 2026)

#### Scenario: A page nobody has written

- **WHEN** the site is built before the owner has written Changes, Known problems or Contact
- **THEN** none of them is built or linked, their addresses answer with the 404 page, and they are not in the sitemap

#### Scenario: The Privacy draft waits

- **WHEN** the site is built before the owner has approved the Privacy draft
- **THEN** `/privacy` answers with the 404 page, the draft and its tests stay in the repository, and what other requirements ask of the built Privacy page is checked by unit tests on the draft as rendered there
