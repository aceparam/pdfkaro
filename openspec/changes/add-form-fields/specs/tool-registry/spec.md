# tool-registry

## ADDED Requirements

### Requirement: Form words are declared in the registry

A tool whose engine declares form fields SHALL carry its form words in its registry entry: the list heading, the character note, a sentence for each plain-letter rule, the character advice, the two hold sentences, "No choice", a sentence for each reason a field is left, the no-fields heading and advice, the advice for each reason a file is turned away, and a turned-away heading. (SPEC.md: Rules for the code, 1; Tool page anatomy, 4)

#### Scenario: The registry test checks a form tool

- **WHEN** the registry test checks a test entry with form words
- **THEN** it fails unless every form sentence is plain, not empty and has no exclamation mark, there is a sentence for each of the five reasons and each of the three turned-away reasons, the turned-away heading is present, and the sentence for the plain rule without quote marks names apostrophes

#### Scenario: Words and engine agree

- **WHEN** a tool has form words and its engine does not declare form fields, or its engine declares them and it has no form words
- **THEN** the registry test fails

### Requirement: A form tool takes one file and no other inputs

A tool whose engine declares form fields SHALL take one file, have no registry options, and list its items as files with no item controls, item toggle or item turns, so nothing else competes with the form's answers. (SPEC.md: Rules for the code, 1)

#### Scenario: The registry test checks a form tool's inputs

- **WHEN** the registry test checks test entries with form words that take two files, have an option, list pages, have item controls, an item toggle or item turns
- **THEN** each fails, and an entry with one file, no options, items as files and none of the item extras passes

### Requirement: The form keys are reserved

The keys `answers`, `fieldCount` and `formKey` SHALL be used by no option and no page preset of any tool, and the plain-letter rules SHALL be for form answers only. (SPEC.md: Rules for the code, 1)

#### Scenario: A reserved key

- **WHEN** any tool's option, or any page's preset, uses `answers`, `fieldCount` or `formKey`
- **THEN** the registry test fails

#### Scenario: Text options keep their rule

- **WHEN** a tool's typed text names the plain-ASCII rule or the plain-ASCII rule without quote marks
- **THEN** the registry test fails: those rules are for form answers only
