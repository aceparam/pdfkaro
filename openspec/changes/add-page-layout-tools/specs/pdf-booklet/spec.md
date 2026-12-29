## ADDED Requirements

### Requirement: Booklet

The tool SHALL be served at `/pdf-booklet`, take one PDF and offer "Paper size" (A4 or Letter, A4 first). It SHALL put two pages on each side of that paper on its side, each scaled to fit half and centred, in the order that reads 1 to the last once the sheets are printed on both sides, stacked and folded. (SPEC.md: Tool catalogue)

#### Scenario: An 8 page file

- **WHEN** an 8 page file is made into a booklet
- **THEN** the new file has 4 pages holding pages 8 and 1, 2 and 7, 6 and 3, and 4 and 5, left then right

### Requirement: Blank pages in a booklet

The pages SHALL be made up to a multiple of 4 with blank ones at the end.

#### Scenario: A 5 page file

- **WHEN** a 5 page file is made into a booklet
- **THEN** the new file has 4 pages, and pages 6, 7 and 8 of the folded booklet are blank

### Requirement: How to print a booklet

The result SHALL say to print on both sides, flip on the short edge, keep the sheets in order and fold the stack in half, and that the pages look out of order on screen.

#### Scenario: The result is shown

- **WHEN** the booklet is ready
- **THEN** its first note says how to print and fold it

### Requirement: What a booklet keeps

A booklet SHALL draw, keep and leave out what Pages per sheet does, under the same limits.

#### Scenario: A file with bookmarks and links

- **WHEN** it is made into a booklet
- **THEN** the new file has neither, its text can still be searched, and the page says so
