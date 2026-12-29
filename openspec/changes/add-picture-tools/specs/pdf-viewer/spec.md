# Spec Delta

## ADDED Requirements

### Requirement: Pages are read on the page itself

View PDF SHALL show the file one page at a time, with Previous, Next, a page number, Bigger and Smaller, and SHALL make no new file. (SPEC.md: Tool catalogue)

#### Scenario: Moving through a file

- **WHEN** a visitor presses Next or types a page number and presses Enter
- **THEN** that page is shown and its place in the file is said

#### Scenario: A page the file does not have

- **WHEN** a visitor types a page past the end
- **THEN** a sentence by the field gives the pages there are, and the shown page stays

### Requirement: The words of a page are given as text

Below each page its words SHALL be given as text, with a sentence when there are none, when some are left out and when some could not be read. (SPEC.md: Definition of done)

#### Scenario: A scan

- **WHEN** the page is a picture of words
- **THEN** the page says that no words were found

### Requirement: The viewer works with a keyboard

Every control SHALL work with the keyboard, Left and Right SHALL change the page and plus and minus its size, except while a page number is typed. (SPEC.md: Definition of done)

#### Scenario: A page wider than its frame

- **WHEN** the page is wider than its frame and Right is pressed on it
- **THEN** the page scrolls and is not changed

### Requirement: The viewer's states and privacy

A protected file SHALL ask for its password, a damaged one SHALL say so, a page that cannot be drawn SHALL say so while others still show, and no request SHALL carry the file, its name, its words or its password. (SPEC.md: States every tool handles; Privacy, limits and security)

#### Scenario: The no-upload test

- **WHEN** a protected file is opened and read
- **THEN** only the site's own files are fetched and nothing is stored
