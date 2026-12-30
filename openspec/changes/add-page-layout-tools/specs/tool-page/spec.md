## ADDED Requirements

### Requirement: A tool that takes only so many files

A tool of several files MAY set the most it takes. Past it, the files SHALL stay listed, the main button SHALL wait, and the tool's own sentence SHALL say what to do. (SPEC.md: Tool page anatomy)

#### Scenario: One file too many

- **WHEN** a third file is added to a tool that takes two
- **THEN** all three are listed, the main button cannot run, and leaving one out lets it run again

### Requirement: Options that do not take the focus

In a tool that lists pages or takes several files, choosing or reading files SHALL NOT move the focus to the options.

#### Scenario: A second file is added

- **WHEN** the second of two files has been read
- **THEN** the focus stays where it was, or on the list's own line
