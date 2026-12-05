# quality-gates

## ADDED Requirements

### Requirement: A shared piece with no published page is tested in a harness

A shared component that must be tested by pointer, keyboard, layout or timing before any published page uses it SHALL be tested end to end, at 360px and 1280px, in a harness page that only a separate test build adds, never through the registry or a published page file. The published build SHALL never contain a harness page or module, and the build and a check of its files SHALL fail if it does. (SPEC.md: Definition of done, Each tool; Build phases, 3 and 7; Rules for the code, 1)

#### Scenario: The harness is built and tested

- **WHEN** CI runs the harness build, after the published build and never beside it, and its end-to-end tests
- **THEN** the harness page is served from its own output folder on its own port, and the placement's pointer, keyboard, layout, screen reader name, no-request and large-file tests run in the phone and desktop projects in Chromium, its pointer and keyboard tests also in Firefox, and its timing test in its own slowed-processor project

#### Scenario: The published build has no harness

- **WHEN** `npm run build` writes `dist/`
- **THEN** no emitted file comes from a harness module, no file under `dist/` holds a harness module's sentinel, the harness page, its route or its words, the built scripts are only those the worker and the shared chunks account for, the sitemap does not list it, and the check that looks for it passes

#### Scenario: The preview build is checked before it is published

- **WHEN** the preview workflow builds the site to publish it
- **THEN** the harness check runs on that build before the files are uploaded, and a failure stops the upload
