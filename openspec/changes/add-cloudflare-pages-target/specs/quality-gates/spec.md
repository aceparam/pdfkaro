# quality-gates

## MODIFIED Requirements

### Requirement: Held tools keep being built and tested

CI SHALL make, after the published build and the harness build and never beside either, a full test build into its own folder that publishes every declared tool, and SHALL run on it the page-weight, worker, policy, search and harness checks and the end-to-end tests of every held page. No held tool's unit or end-to-end test SHALL be dropped or skipped. (SPEC.md: Definition of done, Each tool; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Each test runs against the build that publishes its page

- **WHEN** the end-to-end tests run in CI
- **THEN** each held tool's own spec and each held page's runs of the shared specs (uniform requests, no-upload, policy, thumbnails, page tree, early listing estimate, thumbnail cap, performance) run against the full test build, in phone, desktop and performance projects (and Firefox where the published build's projects run Firefox), served from its own folder on its own port; every other test runs against the published build as before; no test runs in neither and none is skipped

#### Scenario: The full test build's site checks

- **WHEN** the full test build is checked
- **THEN** a test confirms that its home page, hub pages and sitemap list every declared tool, that Merge PDF's damaged notice links to Repair PDF, and unit tests confirm that the Privacy draft, which is not built until the owner approves it, holds every tool's paragraph

#### Scenario: The published build's site checks

- **WHEN** the published build is tested end to end
- **THEN** the home page, hubs and sitemap list the 17 Phase 1 pages only, `/repair-pdf` and every other held address answer with the 404 page, and no PDF tool's damaged notice shows the Repair sentence or link

#### Scenario: Page weight of held pages

- **WHEN** the page-weight check runs on the full test build
- **THEN** every page, the held ones included, stays under 100 KB, so a held tool can be released without a weight surprise

#### Scenario: The full build stays apart

- **WHEN** `npm run build` writes `dist/`
- **THEN** the full test build's folder is not touched, and a build of either never empties the folder a running end-to-end server reads
