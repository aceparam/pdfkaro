## MODIFIED Requirements

### Requirement: A tool can be held back from the published build

A registry entry SHALL be able to carry one mark that holds its tool back. A held tool SHALL keep its entry, engine, tests and page text, and SHALL NOT be published by the published build. A full test build SHALL publish every declared tool. A Phase 1 tool SHALL never be held. (SPEC.md: Tool catalogue; Build phases; CLAUDE.md: Owner decisions, 11 and 30 Dec 2026)

#### Scenario: The tools held at launch

- **WHEN** the registry is read after this change
- **THEN** exactly Pages per sheet and Booklet are held, for the memory they use on large files, and a unit test names them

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
