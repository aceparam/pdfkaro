# quality-gates

## ADDED Requirements

### Requirement: A shared piece with no published page is tested in a harness

A shared component that must be tested by pointer, keyboard, layout or timing before any published page uses it SHALL be tested end to end in a harness page, at 360px and 1280px, that only a separate test build contains. The published build SHALL never contain a harness page, and a check SHALL fail if it does. (SPEC.md: Definition of done, Each tool; Build phases, 3 and 7)

#### Scenario: The harness is built and tested

- **WHEN** CI runs the harness build and its end-to-end tests
- **THEN** the harness page is served from its own output folder on its own port, and the placement's pointer, keyboard, layout, screen reader name, no-request and timing tests run in the phone and desktop projects

#### Scenario: The published build has no harness

- **WHEN** `npm run build` writes `dist/`
- **THEN** no file under `dist/` holds the harness page or its route, the sitemap does not list it, and the check that looks for it passes
