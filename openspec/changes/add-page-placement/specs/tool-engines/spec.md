# tool-engines

## ADDED Requirements

### Requirement: Placements are read on the page as shown

A placement SHALL be a list of items, each a page number and a box (left, top, width, height) in whole hundredths of a point from the top-left corner of the page as shown, after its crop box, user unit and `/Rotate`, by the rule the engines' page reading and PDF.js's viewport share. An engine SHALL refuse anything else before it reads the file, refuse an item past its page once it has, and draw each item where its box says. (SPEC.md: Rules for the code, 2; Scope notes, Edit PDF)

#### Scenario: The engine is sent something that is not a placement

- **WHEN** an engine is sent, for a placement, something that is not a plain list, an empty list, more items than its most, an item that is not a plain object with exactly the keys page, left, top, width and height, a value that is not a whole number (such as 1.5, NaN, Infinity, text, null or a big integer), a negative value, a page of 0, a side below the smallest side, or a number past 10,000,000,000
- **THEN** it refuses before it reads the file with the refused-placement error, whose message is fixed text holding no value sent, checking the list's length before any item and every key before any number, and writes nothing

#### Scenario: An item past its page

- **WHEN** an item names page 9 of an 8-page file, or a box whose right or bottom edge passes the page as shown by more than one hundredth of a point
- **THEN** the engine refuses it with the refused-placement error and writes nothing

#### Scenario: The same box on every kind of page

- **WHEN** a test entry draws a box at 10 mm from the left and top on pages turned 0, 90, 180 and 270, a page with a crop box smaller than its paper, and a page with a user unit of 2
- **THEN** on each page as a reader shows it, the box's top-left corner is 10 mm from the left and the top edge, within one hundredth of a point

#### Scenario: The preview and the engine agree on every fixture

- **WHEN** every page of every file in `tests/fixtures/` that PDF.js and qpdf both read is measured both ways
- **THEN** the page size PDF.js's viewport gives at scale 1 and the size the engines' page reading gives are the same within one hundredth of a point
