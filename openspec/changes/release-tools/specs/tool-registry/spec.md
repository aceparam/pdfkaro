## MODIFIED Requirements

### Requirement: A tool can be held back from the published build

A registry entry SHALL be able to carry one mark that holds its tool back. A held tool SHALL keep its entry, engine, tests and page text, and SHALL NOT be published by the published build. A full test build SHALL publish every declared tool. A Phase 1 tool SHALL never be held. (SPEC.md: Tool catalogue; Build phases; CLAUDE.md: Owner decisions, 11 and 30 Dec 2026)

#### Scenario: The tools held at launch

- **WHEN** the registry is read after this change
- **THEN** exactly Pages per sheet and Booklet are held, as the owner was told, and a unit test names them

#### Scenario: A Phase 1 tool is marked held

- **WHEN** a test entry marks a Phase 1 tool as held
- **THEN** the registry test fails and names the tool

#### Scenario: The published build

- **WHEN** `npm run build` writes `dist/`
- **THEN** it holds a page for each page of every tool that is not held and for no held page, and a held page's address answers with the 404 page

#### Scenario: The full test build

- **WHEN** the full test build writes its own folder
- **THEN** it holds a page for each declared page, listed, linked and in its sitemap as if no tool were held

#### Scenario: A new tool built during the hold

- **WHEN** a tool is added before the owner has asked for its release
- **THEN** it is declared held

### Requirement: Tools ship in phase and catalogue order

Tools SHALL be built in catalogue order within a phase, Merge PDF first. No phase SHALL start before the one before it passes its gate, except Phase 2 browser tools, which MAY precede the Phase 1 gate (owner, 23 Nov 2026); a Phase 2 server tool SHALL wait for the owner's server host and budget decision. By the owner's word of 30 Dec 2026 tools MAY be published before their phase's gate, with their open hand checks reported; that passes no gate and makes no tool done. (SPEC.md: Build phases; CLAUDE.md: 23 Nov, 29 and 30 Dec 2026)

#### Scenario: A later-phase tool is proposed early

- **WHEN** a change proposes a phase 3 tool before the phase 2 gate has passed
- **THEN** the change is blocked until the gate passes, unless the owner has asked for it, as on 29 Dec 2026

#### Scenario: The first Phase 2 tool

- **WHEN** a change proposes Crop PDF, the first Phase 2 browser tool in catalogue order, while the Phase 1 gate is still open
- **THEN** the change is not blocked by the gate, and the Phase 1 gate's open items stay open

#### Scenario: A Phase 2 server tool

- **WHEN** a change proposes a Phase 2 server tool before the owner has decided the server host and budget
- **THEN** the change is blocked until the owner decides

#### Scenario: Launch

- **WHEN** the site launches
- **THEN** the published build holds every tool that is not held, and a held tool is released later by its own change, at the owner's word

### Requirement: A partly held group shows its launch words

A group MAY declare launch words (title, description, sentence) naming only what its published tools do. In a build where any of the group's declared tools is held, its hub page SHALL use its launch words; otherwise its own words. A group with at least one held and one published tool SHALL declare them. Both sets SHALL meet every rule for hub words. (SPEC.md: SEO, Site-wide; Rules for the code, 1)

#### Scenario: The five groups with held tools

- **WHEN** the published build makes the hub pages while only Pages per sheet and Booklet are held
- **THEN** "Organise pages" shows its launch words, which name neither held job, and every other hub page shows its own words

#### Scenario: The full test build

- **WHEN** the full test build makes the same hub pages
- **THEN** each shows the group's own words

#### Scenario: A group with held tools and no launch words

- **WHEN** a group has at least one held and at least one published tool and declares no launch words
- **THEN** the registry test fails and names the group; a group whose tools are all held has no hub page and needs none

#### Scenario: Launch words checked like any hub words

- **WHEN** the registry test runs
- **THEN** each group's launch title is under 60 characters and ends with the brand, its description under 155 characters, every hub and tool page title and description differ from each other in both builds, and launch words that claim the device need the group's device mark

### Requirement: Pages are generated from the registry

The site SHALL generate one page for each URL of each published tool, from `src/pages/[slug].astro`, and SHALL generate the home page list, the navigation, hub pages, `sitemap.xml` and `robots.txt` from the registry at build time. The sitemap SHALL list the home page, hub pages, published tool pages and site pages the owner wrote or approved, and no held tool's page, placeholder, unapproved draft or 404 page. (SPEC.md: Rules for the code, 1; SEO; Definition of done; CLAUDE.md: 11 Dec 2026)

#### Scenario: The sitemap matches the registry

- **WHEN** the site is built
- **THEN** `sitemap.xml` lists every published tool page, every group hub page and every published site page except the 404 page, pages still showing an owner placeholder and pages still showing a draft line, and nothing else

#### Scenario: The published build's sitemap

- **WHEN** the published build is made
- **THEN** `sitemap.xml` lists the home page, each hub page with a published tool, every page of a tool that is not held, and each written footer page

#### Scenario: The owner writes a placeholder page

- **WHEN** the owner's About page replaces its placeholder and the page is marked as written
- **THEN** the next build lists `/about` in the sitemap and drops its `noindex`

#### Scenario: The owner approves the Privacy draft

- **WHEN** the owner approves the Privacy page, its draft line is removed and the page is marked as written
- **THEN** the next build lists `/privacy` in the sitemap and drops its `noindex`
