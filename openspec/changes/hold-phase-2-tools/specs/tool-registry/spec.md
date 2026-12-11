## ADDED Requirements

### Requirement: A tool can be held back from the published build

A registry entry SHALL be able to carry one mark that holds its tool back. A held tool SHALL keep its entry, engine, tests and page text, and SHALL NOT be published by the published build. A full test build SHALL publish every declared tool. A Phase 1 tool SHALL never be held. (SPEC.md: Tool catalogue, "Seventeen ship at launch"; Build phases, Phase 1; CLAUDE.md: Owner decisions, 11 Dec 2026, "Hold back Phase 2 tools")

#### Scenario: The tools held at launch

- **WHEN** the registry is read after this change
- **THEN** exactly Crop PDF, Resize pages to A4 or Letter, Compress to a target size, Grayscale PDF, Repair PDF, Flatten PDF, WebP and TIFF to PDF, PDF to text, Extract images, Fill a form and Edit PDF are held, and every Phase 1 tool is not; this scenario records the set today, and a release edits it with its one line of code (no test pins the set)

#### Scenario: A Phase 1 tool is marked held

- **WHEN** a test entry marks a Phase 1 tool as held
- **THEN** the registry test fails and names the tool

#### Scenario: The published build

- **WHEN** `npm run build` writes `dist/`
- **THEN** it holds a page for each of the 17 pages of the 14 Phase 1 tools and for none of the 16 held pages, and a held page's address answers with the 404 page

#### Scenario: The full test build

- **WHEN** the full test build writes its own folder
- **THEN** it holds a page for each of the 33 declared pages, listed, linked and in its sitemap as if no tool were held

#### Scenario: A new tool built during the hold

- **WHEN** a change adds a Phase 2 or later tool while launch ships Phase 1 only
- **THEN** its entry carries the hold mark until the owner asks for the tool to be released, and its pull request says so

### Requirement: A published tool is declared and not held in that build

Wherever a requirement speaks of a published tool or page, or of a tool that has or lacks a registry entry for what a page shows or links, it SHALL mean, for each build, a tool declared in the registry that is not held, or any declared tool in the full test build. Every list, link and sentence the site builds from the registry SHALL take its tools from one rule. (SPEC.md: Rules for the code, 1; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Lists, links and words in the published build

- **WHEN** the published build is made
- **THEN** no page, hub list, related link, next step, Repair link, JSON-LD block, sitemap entry or Privacy sentence names or links a held tool, and the same rule decides each of them

#### Scenario: Repair PDF is held

- **WHEN** a file is damaged on any PDF tool page of the published build
- **THEN** the notice says "<name> is damaged and cannot be read." with its button and no Repair sentence or link, as in a build where Repair PDF has no entry

### Requirement: Bringing a held tool back is one line

Releasing a held tool SHALL need only one line of code changed, its hold mark removed: its page, hub listing, sitemap entry, related links and next steps that name it, the Repair link (for Repair PDF), its Privacy paragraphs and its end-to-end tests in the published build SHALL then follow with no other edit. (CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Repair PDF is released

- **WHEN** the hold mark is removed from Repair PDF alone and the site is built
- **THEN** `/repair-pdf` is built, listed on the home page and the "Make smaller and fix" hub, in the sitemap and in the related tools of every published tool that names it, every other PDF tool's damaged notice shows the Repair sentence and link, the Privacy draft shows its Repair paragraphs, and its end-to-end tests run against the published build

#### Scenario: The release is checked

- **WHEN** a test removes the hold mark from a copy of a held entry
- **THEN** the publishing rule, the hub pages and the sitemap paths include that tool's pages, and nothing else in the registry or the page files needs changing

### Requirement: A partly held group shows its launch words

A group MAY declare launch words (title, description, sentence) naming only what its published tools do. In a build where any of the group's declared tools is held, its hub page SHALL use its launch words; otherwise its own words. A group with at least one held and one published tool SHALL declare them. Both sets SHALL meet every rule for hub words. (SPEC.md: SEO, Site-wide; Rules for the code, 1)

#### Scenario: The five groups with held tools

- **WHEN** the published build makes the "Organise pages", "Make smaller and fix", "Convert to PDF", "Convert from PDF" and "Edit and sign" hub pages
- **THEN** each shows its launch words: they name only combining, splitting, copying out, removing, reordering and turning pages; making a file smaller by shrinking its pictures ("A tool that makes a PDF file smaller.", true of its one launch tool); JPG and PNG pictures; JPG or PNG pictures of pages; and page numbers, a watermark or a signature

#### Scenario: The full test build

- **WHEN** the full test build makes the same hub pages
- **THEN** each shows the group's own words, which name every declared tool in it

#### Scenario: A group with held tools and no launch words

- **WHEN** a group has at least one held and at least one published tool and declares no launch words
- **THEN** the registry test fails and names the group; a group whose tools are all held has no hub page and needs none

#### Scenario: Launch words checked like any hub words

- **WHEN** the registry test runs
- **THEN** each group's launch title is under 60 characters and ends with the brand, its description under 155 characters, every hub and tool page title and description differ from each other in both builds, and launch words that claim the device need the group's device mark

## MODIFIED Requirements

### Requirement: One registry declares every tool

The site SHALL declare each tool exactly once, in `src/tools/registry.ts`. Each entry MUST carry the slug or slugs it serves, a name, a page title and description for each URL, group, where it runs (browser or server), phase, accepted file types and related tools, and MAY carry the mark that holds it back from the published build. A catalogue row with several URLs is declared once, and each URL it serves gets its own page, title and description. (SPEC.md: Rules for the code, 1; SEO, Specific-search pages; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: A tool is added

- **WHEN** a new entry with no hold mark is added to the registry and the site is built
- **THEN** the tool has a page at its slug, appears on the home page list under its group, appears on its group hub page and is listed in the sitemap, with no hand-written list of tools, slugs or titles in any page, the navigation, the home page or the sitemap

#### Scenario: A held tool is added

- **WHEN** a new entry with the hold mark is added and both builds are made
- **THEN** the published build has no page, listing, link or sitemap entry for it, and the full test build has all of them

#### Scenario: A row has several URLs

- **WHEN** a tool serves several URLs, such as the compress presets
- **THEN** each URL has its own page with its own title, description and text

### Requirement: Pages are generated from the registry

The site SHALL generate one page for each URL of each tool published in the build, from `src/pages/[slug].astro`, and SHALL generate the home page list, the navigation, the group hub pages, `sitemap.xml` and `robots.txt` from the registry at build time. The sitemap SHALL list the home page, hub pages, published tool pages and site pages the owner has written or approved, and no held tool's page, placeholder, unapproved draft or 404 page. (SPEC.md: Rules for the code, 1; SEO, Site-wide; Definition of done, The site; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: The sitemap matches the registry

- **WHEN** the site is built
- **THEN** `sitemap.xml` lists every published tool page, every group hub page and every published site page except the 404 page, pages still showing an owner placeholder and pages still showing a draft line, and nothing else

#### Scenario: The published build's sitemap

- **WHEN** the published build is made while the eleven Phase 2 tools are held and no footer page is written
- **THEN** `sitemap.xml` lists 24 addresses: the home page, the six hub pages and the 17 Phase 1 tool pages

#### Scenario: The owner writes a placeholder page

- **WHEN** the owner's About page replaces its placeholder and the page is marked as written
- **THEN** the next build lists `/about` in the sitemap and drops its `noindex`

#### Scenario: The owner approves the Privacy draft

- **WHEN** the owner approves the Privacy page, its draft line is removed and the page is marked as written
- **THEN** the next build lists `/privacy` in the sitemap and drops its `noindex`

### Requirement: Seven groups

The registry SHALL place every tool in exactly one of seven groups: Organise pages, Make smaller and fix, Convert to PDF, Convert from PDF, Edit and sign, Protect, Read and check. Each group SHALL declare its hub page's address, title, description, sentence and whether its words claim the device, and SHALL have a hub page once it has a published tool, at an address that is no tool slug or site page. (SPEC.md: Tool catalogue; SEO, Site-wide)

#### Scenario: A hub page is opened

- **WHEN** a visitor opens a group hub page
- **THEN** the page lists every published tool in that group as a text link with a one-line description

#### Scenario: A hub URL matches a tool slug

- **WHEN** a hub page URL would equal a tool slug
- **THEN** the build is not accepted until one of them is changed

#### Scenario: The hub page's parts

- **WHEN** the "Organise pages" hub page is built in the published build
- **THEN** it has one `h1` "Organise pages", the group's launch sentence, and its six published tools' pages in registry order (Merge PDF, Split PDF, Extract pages, Delete pages, Reorder pages, Rotate PDF), each a link with its summary, in the served HTML, with no script, and nothing else between the header and the footer; in the full test build it has the group's own sentence and also Crop PDF and Resize pages to A4 or Letter, in that order, after Rotate PDF

#### Scenario: A group with no published tool

- **WHEN** the site is built while "Read and check" has no published tool
- **THEN** it has no hub page, no home heading and no sitemap entry, and its first tool's change adds them with no hand-written list

#### Scenario: The hub rules rest on open owner questions

- **WHEN** hub pages are built after the owner's "Accept all the defaults" of 11 Dec 2026
- **THEN** the hub addresses (`/organise-pages`, `/make-smaller-and-fix`, `/convert-to-pdf`, `/convert-from-pdf`, `/edit-and-sign`, `/protect`, later `/read-and-check`) and the rule that a group with no published tool has no hub page are the owner's, fixed once launched (questions 1 and 3 of `add-search-basics` are answered with these defaults, and no longer open), and the "Definition of done, The site" hub item is no longer held open by them

#### Scenario: The registry test checks the groups

- **WHEN** the registry test runs
- **THEN** it fails unless every hub address is lowercase with hyphens, unique, and equal to no catalogue slug, footer page path, `/404`, `/sitemap.xml` or `/robots.txt`, and every hub title is under 60 characters and ends with the brand, every hub description is under 155 characters, and the titles and descriptions of tool pages and hub pages all differ from each other

#### Scenario: A hub's words claim the device

- **WHEN** a group's title, sentence or description matches `/device|browser|upload|never leaves|not sent/i`
- **THEN** the registry test fails unless that group declares that its words claim the device, and fails if a group that declares so has any published tool that does not run in the browser

#### Scenario: A server tool joins a group that claims the device

- **WHEN** a test entry adds a server tool to a group whose words claim the device
- **THEN** the registry test fails and names the group

#### Scenario: Keyboard and screen reader

- **WHEN** a hub page is used with a keyboard and a screen reader
- **THEN** Tab reaches every tool link in order with a visible focus outline, the heading is announced as level 1, and the list is announced as a list with its count

### Requirement: Tools ship in phase and catalogue order

Tools SHALL be built in catalogue order within a phase, Merge PDF first. No phase's tools SHALL be built before the phase before it passes its gate, except that Phase 2 browser tools MAY be built, in catalogue order, before the Phase 1 gate (owner, 23 Nov 2026); a Phase 2 server tool SHALL wait for the owner's server host and budget decision. Launch still needs the Phase 1 gate, and ships the Phase 1 tools only: every later tool built before launch is held back from the published build (owner, 11 Dec 2026). (SPEC.md: Build phases; CLAUDE.md: Owner decisions, 23 Nov 2026 and 11 Dec 2026)

#### Scenario: A later-phase tool is proposed early

- **WHEN** a change proposes a phase 3 tool before the phase 2 gate has passed
- **THEN** the change is blocked until the gate passes

#### Scenario: The first Phase 2 tool

- **WHEN** a change proposes Crop PDF, the first Phase 2 browser tool in catalogue order, while the Phase 1 gate is still open
- **THEN** the change is not blocked by the gate, and the Phase 1 gate's open items stay open

#### Scenario: A Phase 2 server tool

- **WHEN** a change proposes a Phase 2 server tool before the owner has decided the server host and budget
- **THEN** the change is blocked until the owner decides

#### Scenario: Launch

- **WHEN** the site launches
- **THEN** the published build holds the Phase 1 tools only, and a held tool is released later by its own change, at the owner's word
