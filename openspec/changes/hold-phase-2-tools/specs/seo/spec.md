## MODIFIED Requirements

### Requirement: The search check runs on every build

A build check SHALL fail if any page lacks its canonical, social tags or a unique title and description within the lengths of "Title tag" and "Meta description"; if a tool page's JSON-LD is missing, invalid or does not match the registry; if a hub page is missing, extra or lists the wrong tools; if the sitemap misses or adds a page; or if a build that holds tools back has a page for a held tool, or links to or lists one. It SHALL read the built files, the registry and the build setting with its own code. CI SHALL run it. (SPEC.md: SEO; Definition of done, The site; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: A page loses a tag

- **WHEN** a built page is edited to remove its canonical, change its `og:url` or drop a JSON-LD field
- **THEN** the check names the page and the problem and fails

#### Scenario: The sitemap drifts

- **WHEN** the sitemap lacks a tool page or a hub page, or lists a placeholder page, the 404 page or an address with no page
- **THEN** the check names the address and fails

#### Scenario: Titles repeat

- **WHEN** two built pages share a title or a description, or one is 60 or 155 characters or longer
- **THEN** the check names them and fails

#### Scenario: Where it runs

- **WHEN** a pull request is opened, or the preview is built
- **THEN** the check runs on the root build, on the sub-path build of `check:base`, on the full test build (with its setting, so held tools count as published) and on the preview build, and must pass

#### Scenario: A held page in the published build

- **WHEN** a built page, a hub list, a related link, a next-step address in a page's island, or a sitemap entry of a build with no full-build setting names `/repair-pdf` or another held tool's address
- **THEN** the check names the page and the address and fails

#### Scenario: A launch sitemap naming the full build

- **WHEN** the published build's `sitemap.xml` names an address under `all/`
- **THEN** the check names the address and fails

#### Scenario: The full build under a nested base

- **WHEN** the full test build is made with `SITE_BASE=/pdfkaro/all`
- **THEN** every page carries `noindex`, every link, stylesheet and script stays under `/pdfkaro/all/`, and the search and policy checks pass on it

#### Scenario: The full test build's hubs and sitemap

- **WHEN** the check runs on the full test build
- **THEN** it expects every declared tool page, hub page and sitemap entry, and fails if any held page is missing
