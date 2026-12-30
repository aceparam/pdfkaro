# Spec Delta

## ADDED Requirements

### Requirement: What a box covers is not in the new file

Redact PDF SHALL replace each page that has a box with a picture of the page with the box painted black, and SHALL keep none of that page's text, pictures, links, notes or fields in the new file. (SPEC.md: Tool catalogue; Definition of done)

#### Scenario: A covered word

- **WHEN** a visitor covers a word that the file also holds in a bookmark, a field, a tag and the title
- **THEN** no stream, string or detail of the new file holds the word

#### Scenario: What is covered is stored for another page too

- **WHEN** a box touches a drawing, picture, form or stamp that a page without a box also uses, whole or in part, or holds an exact copy of
- **THEN** that page becomes a picture too, so what was covered is not in the new file through it, while a page that shares only what no box touches stays text

#### Scenario: A page in doubt

- **WHEN** a page without a box cannot be read with certainty
- **THEN** it becomes a picture too

### Requirement: What the new file leaves out is said

The new file SHALL have no bookmarks, attachments, form, comments, tags, details, password or restrictions, and the page SHALL say so and that uncovered words stay. (SPEC.md: Privacy, limits and security)

#### Scenario: The result

- **WHEN** the job is done
- **THEN** the notes tell the visitor to look at every page and name what was removed

### Requirement: Redact PDF sends nothing

No request SHALL carry the file, its name, its password or where boxes are placed. (SPEC.md: Privacy, limits and security)

#### Scenario: The no-upload test

- **WHEN** a protected file is redacted
- **THEN** only the site's own files are fetched and nothing is stored

### Requirement: Redact PDF works with a keyboard and says what went wrong

A box SHALL be added, moved and sized with the keyboard alone, and a damaged or protected file SHALL get the shared states. (SPEC.md: States every tool handles)

#### Scenario: Keyboard only

- **WHEN** a visitor uses only the keyboard
- **THEN** they can place a box and start the job
