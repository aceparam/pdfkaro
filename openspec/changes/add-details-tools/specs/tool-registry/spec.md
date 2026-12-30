## MODIFIED Requirements

### Requirement: An option's condition is declared in the registry

An option MAY name, in its registry entry, a condition: an earlier choice of the same tool, and one or several of that choice's values. The option is shown while the choice holds one of them. The first option SHALL have no condition, and an option named by a condition SHALL itself have none. (SPEC.md: Rules for the code, 1; Tool page anatomy, 4)

#### Scenario: The registry test checks a condition

- **WHEN** the registry test checks a tool whose options name conditions
- **THEN** it fails unless each condition names a choice listed earlier in the same tool, at least one value and only that choice's values, and a choice with no condition of its own, and unless the tool's first option has no condition

#### Scenario: A condition that cannot hold

- **WHEN** a test entry names a condition on a key that is not an earlier choice, on a value the choice does not have, on no value, or on its own first option
- **THEN** the registry test fails for each

#### Scenario: Several values

- **WHEN** Header and footer's choice is "Both"
- **THEN** the header's and the footer's texts and places are all shown

## ADDED Requirements

### Requirement: A text may have to end with a digit

A text option's rule, written once beside its limit, MAY ask that the text end with a digit from 0 to 9. The page SHALL hold the main button with one sentence until it does, and the engine SHALL refuse it. A text whose rule does not ask SHALL behave as before. (SPEC.md: Rules for the code, 1)

#### Scenario: The rule is read by page and engine

- **WHEN** "ABC" is given as Bates numbering's first number, on the page or straight to the engine
- **THEN** the page holds its button and the engine refuses

### Requirement: A form list for the whole file

A form tool's boxes MAY take letters of any script where nothing is drawn, less control characters and marks that turn text round. A tool whose boxes belong to the whole file MAY show no page headings, and its sentences then SHALL name no page. (SPEC.md: Tool page anatomy, 4)

#### Scenario: Edit metadata's list

- **WHEN** a file is read on Edit metadata
- **THEN** its four boxes follow the list's heading with no "Page 1" between them
