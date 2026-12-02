## ADDED Requirements

### Requirement: Full field names counted before flattening

Before any flattening call, at read time and in the job, the engine SHALL count the full field names qpdf will build: every node reached from `/Fields` and every widget on a page, each name's length plus its parent steps. Past the bound, with a field tree deeper than 32 levels, or a parent chain that loops, passes 32 steps or is given inline, the file SHALL be turned away as too large to check. (SPEC.md: Definition of done, Each tool; Privacy, limits and security)

#### Scenario: A long name shared by many fields

- **WHEN** a visitor chooses a file whose one ordinary field sits beside a node in `/Fields` with a 512 KB `/T` over 2,000 kids that are not widgets
- **THEN** its row says "Cannot be flattened by this tool", the page says "<name> cannot be flattened by this tool." with the tool's advice and "Choose another file", and no main button is shown; the engine's read gives that outcome within 5 s with no qpdf call asked to flatten annotations

#### Scenario: The job judges again

- **WHEN** the engine is given that file directly, as the job is
- **THEN** it refuses with the tool's one refusal sentence within 5 s, with no qpdf call asked to flatten annotations

#### Scenario: Other shapes of the same cost

- **WHEN** each kid's own `/T` points to one shared 512 KB string, or the long `/T` is a UTF-16 string, or widgets on the page that `/Fields` does not reach sit under a long-named parent
- **THEN** each file is turned away the same way, at read time and in the job

#### Scenario: No widget on any page

- **WHEN** a file's only flattened annotation is a drawn square, and its `/Fields` holds the long-named node over 2,000 kids
- **THEN** it is turned away the same way, as qpdf names every field in `/Fields` whenever it flattens

#### Scenario: Trees too deep and loops

- **WHEN** a file's `/Kids` tree under `/Fields` holds anything more than 32 levels down, or a field node's `/Parent` chain loops or passes 32 steps, whether or not any widget is on a page
- **THEN** it is turned away as too large to check, at read time and in the job, while a tree exactly 32 levels deep is not turned away for its depth

#### Scenario: A parent given inline is turned away

- **WHEN** a file's field nodes, or a widget on a page, have a `/Parent` that is a dictionary given inline rather than a reference, as above a long name shared by 2,000 kids
- **THEN** it is turned away as too large to check, at read time and in the job, within 5 s and with no qpdf call asked to flatten annotations

#### Scenario: Ordinary forms still flatten

- **WHEN** `form.pdf`, `flatten-kinds.pdf`, every other fixture that flattens today, a form of 20 pages of 1,000 fields, or a form of 100,000 widgets with full names of about 35 units over 3 to 4 levels is flattened
- **THEN** none is turned away by this bound, and each fixture gives the same file, byte for byte, as before it
