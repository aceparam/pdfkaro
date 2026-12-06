# Spec Delta

## ADDED Requirements

### Requirement: A placement tool's result offers the way back to its items

The result of a tool with a placement SHALL offer "Go back to your file" beside "Start again", as a form tool's result does, and going back SHALL show the file with every placed item and its words as they were; a protected file SHALL ask for its password again first, and a wrong password typed there SHALL keep the items. (SPEC.md: Tool page anatomy, 6; States every tool handles, Done)

#### Scenario: Going back from a placement tool's result

- **WHEN** a job of a tool with a placement finishes and the visitor presses "Go back to your file"
- **THEN** the file is listed with every item where it was and every item's words kept, and the main button works without placing anything again

#### Scenario: A protected file

- **WHEN** the file had a password and the visitor presses "Go back to your file" on the result
- **THEN** the page asks for the password again, and once it opens the file the items and their words are shown as they were
