# tool-registry

## ADDED Requirements

### Requirement: Placements are declared in the registry

A placement SHALL be declared in its tool's registry entry by its words only: a key, a label, a hint, an item name for one and for several, the add button's words and its sentences. Each tool's most items, smallest side, starting size and whether a box keeps its shape SHALL be written once, in the plain module its engine reads. A tool with a placement SHALL take one PDF and draw its thumbnails with PDF.js. (SPEC.md: Rules for the code, 1 and 2; Tool page anatomy, 4)

#### Scenario: The registry test checks a placement

- **WHEN** the registry test checks a tool with a placement
- **THEN** it fails unless the words are plain, not empty and have no exclamation mark; the module has a line for that tool and key with most items from 1 to 1,000, a smallest side from 1 to 144 points and a starting size no smaller than the smallest side; every placement line in the module belongs to a placement the registry or one of the harness tools shows; the tool accepts PDF only, takes one file and its engine leaves `thumbnails` to PDF.js; and the key is used by no preset and no other option

#### Scenario: Only a test entry uses it

- **WHEN** the registry of this change is built
- **THEN** no published tool has a placement, the registry holds no harness entry and no build flag, and every published page's words and props are unchanged

#### Scenario: The harness tools are checked

- **WHEN** the registry test runs, with the harness build's flag unset
- **THEN** it imports the harness tools' entries directly and runs each through the placement checks above
