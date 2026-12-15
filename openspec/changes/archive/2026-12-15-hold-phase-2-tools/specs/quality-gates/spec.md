## ADDED Requirements

### Requirement: Held tools keep being built and tested

CI SHALL make, after the published build and the harness build and never beside either, a full test build into its own folder that publishes every declared tool, and SHALL run on it the page-weight, worker, policy, search and harness checks and the end-to-end tests of every held page. No held tool's unit or end-to-end test SHALL be dropped or skipped. (SPEC.md: Definition of done, Each tool; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Each test runs against the build that publishes its page

- **WHEN** the end-to-end tests run in CI
- **THEN** each held tool's own spec and each held page's runs of the shared specs (uniform requests, no-upload, policy, thumbnails, page tree, early listing estimate, thumbnail cap, performance) run against the full test build, in phone, desktop and performance projects (and Firefox where the published build's projects run Firefox), served from its own folder on its own port; every other test runs against the published build as before; no test runs in neither and none is skipped

#### Scenario: The full test build's site checks

- **WHEN** the full test build is checked
- **THEN** a test confirms that its home page, hub pages and sitemap list every declared tool, that Merge PDF's damaged notice links to Repair PDF, and that its Privacy page shows every paragraph

#### Scenario: The published build's site checks

- **WHEN** the published build is tested end to end
- **THEN** the home page, hubs and sitemap list the 17 Phase 1 pages only, `/repair-pdf` and every other held address answer with the 404 page, and no PDF tool's damaged notice shows the Repair sentence or link

#### Scenario: Page weight of held pages

- **WHEN** the page-weight check runs on the full test build
- **THEN** every page, the held ones included, stays under 100 KB, so a held tool can be released without a weight surprise

#### Scenario: The full build stays apart

- **WHEN** `npm run build` writes `dist/`
- **THEN** the full test build's folder is not touched, and a build of either never empties the folder a running end-to-end server reads

## MODIFIED Requirements

### Requirement: Site checks

The site SHALL meet these checks: the speed and Lighthouse targets of the `seo` capability on the home page and three tool pages; a unique title and description on every page, with every page in the sitemap except the 404 page and pages still showing an owner placeholder; the plain 404 page of the `look-and-feel` capability; and a full pass over every page at 360px and 1280px that finds nothing from the banned patterns list. (SPEC.md: The site)

#### Scenario: The site is checked before launch

- **WHEN** phase 1 is ready to launch
- **THEN** each site check has been run and its result recorded

#### Scenario: Titles, descriptions and the sitemap on every build

- **WHEN** the site is built in CI
- **THEN** the search check of the `seo` capability confirms the unique titles and descriptions and the sitemap's pages, so this part of the site check is never left to launch day

#### Scenario: The sitemap item rests on an open owner question

- **WHEN** the site checks are reported after the owner's "Accept all the defaults" of 11 Dec 2026
- **THEN** leaving pages that still show a placeholder or a draft line out of the sitemap, with `noindex`, is the owner's rule (question 2 of `add-search-basics` is answered with this default, and no longer open), and the "Definition of done, The site" item "the sitemap lists every page" is judged on the published build by the search check

#### Scenario: Site checks judge the published build

- **WHEN** the site checks are run before launch
- **THEN** they are run on the published build, which holds the Phase 1 tools only

### Requirement: Continuous checks

CI SHALL run lint, type check, unit tests and end-to-end tests on every pull request. A preview of the site SHALL be published from the main branch and from the branches the owner allows, and only after the same checks pass on that push. There is one preview; it shows the latest such push: the published build at the preview's address, so it shows what launch ships, and the full test build under `all/` beneath it, so held tools can still be checked by hand. (SPEC.md: Build phases, phase 0; one shared preview on GitHub Pages by the owner's choice of 10 Nov 2026, recorded in CLAUDE.md; CLAUDE.md: Owner decisions, 11 Dec 2026, "Both")

#### Scenario: A pull request is opened

- **WHEN** a pull request is opened or updated
- **THEN** lint, type check, unit tests and end-to-end tests run and must pass

#### Scenario: A branch the owner allows is pushed

- **WHEN** a push is made to the main branch or to a branch the owner has allowed to deploy
- **THEN** the checks run, and if they pass the preview is replaced with that push's published build at `/pdfkaro/`, with no held tool's page, and its full test build at `/pdfkaro/all/`, each checked by the search, policy and harness checks before they are put together

#### Scenario: The full build on the preview

- **WHEN** a visitor opens `/pdfkaro/all/crop-pdf` on the preview
- **THEN** the page works as in the full test build, carries `noindex`, its links and scripts stay under `/pdfkaro/all/`, its workers start under the page's policy, and the launch sitemap at `/pdfkaro/sitemap.xml` lists no address under `/pdfkaro/all/`

#### Scenario: The checks fail on a push

- **WHEN** a check fails on a push to a branch that can deploy
- **THEN** nothing is published and the preview keeps showing the last good build

#### Scenario: A pull request comes from a fork

- **WHEN** a pull request is opened from a fork
- **THEN** the checks run and nothing is published
