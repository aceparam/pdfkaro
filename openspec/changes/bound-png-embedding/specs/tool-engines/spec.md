## ADDED Requirements

### Requirement: PNG pictures reach a PDF through one bounded step

Every PNG an engine puts into a PDF SHALL go through the shared PNG step. No engine SHALL call pdf-lib's `embedPng`, only the shared step SHALL use `PngEmbedder`, and no picture engine SHALL pack with pdf-lib's `flateStream` itself. The step SHALL hand pdf-lib's own packing at most 32 MiB a job, SHALL import pdf-lib as types only, and SHALL fetch no file of its own. (CLAUDE.md entries 68 to 70)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** a scanner over every `.ts` file under `src/engines/` and `src/workers/`, comments aside, finds no `embedPng`, no `PngEmbedder` outside the shared step, no `flateStream(` in the step or `picture-pages.ts`, and no value import of pdf-lib in the step, each with a positive control

#### Scenario: The capture test runs

- **WHEN** every picture engine runs on every picture fixture and the crafted shapes, with pdf-lib's decoder, its packing and `flateStream` wrapped for the whole job
- **THEN** at most 32 MiB a job is packed by pdf-lib, every `flateStream` call is inside its packing of a decoded picture, no colour profile is packed by it, and no passed-through PNG is given to pdf-lib's decoder

#### Scenario: The built files

- **WHEN** `npm run check:worker` runs after a build
- **THEN** the step is inside `picture-*.js`, no file of its own exists, `picture-*.js` imports only `zlib-*.js`, and no page's request list changes
