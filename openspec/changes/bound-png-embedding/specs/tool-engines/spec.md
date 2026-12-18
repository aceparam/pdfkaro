## ADDED Requirements

### Requirement: PNG pictures reach a PDF through one bounded step

Every PNG an engine puts into a PDF SHALL go through the shared PNG step. No engine SHALL call pdf-lib's `embedPng`, and only the shared step SHALL use `PngEmbedder`. The step SHALL hand pdf-lib's own packing at most 32 MiB a job, and SHALL fetch no file of its own. (CLAUDE.md entries 68 to 70)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** a scanner over every `.ts` file under `src/engines/` and `src/workers/`, comments aside, finds no `embedPng` and no `PngEmbedder` outside the shared step, each with a positive control; and a capture test over every picture engine on every picture fixture and the crafted shapes finds at most 32 MiB handed to pdf-lib's packing a job, and no passed-through PNG given to pdf-lib's decoder

#### Scenario: The built files

- **WHEN** `npm run check:worker` runs after a build
- **THEN** the step is inside `picture-*.js`, no file of its own exists, and no page's request list changes
