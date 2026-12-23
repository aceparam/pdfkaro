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
