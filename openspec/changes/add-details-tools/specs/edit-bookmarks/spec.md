## ADDED Requirements

### Requirement: Bookmarks in boxes

The tool at `/pdf-bookmarks` SHALL take one PDF and list each bookmark's title in a box under the page it opens, naming the bookmark it sits inside, and an empty box for a new bookmark under each page. The main button SHALL wait until one box changes. (SPEC.md: Tool catalogue, Edit and sign)

#### Scenario: A file with no bookmarks

- **WHEN** a file with three pages and no bookmarks is chosen
- **THEN** each page has one empty box, "New bookmark to page 1", "2" and "3"

#### Scenario: Keyboard and screen reader

- **WHEN** a visitor moves through the list with the Tab key
- **THEN** every box has its own label, and Enter moves to the next box

### Requirement: Rename, remove and add

A changed title SHALL rename its bookmark. An emptied one SHALL remove it, and those inside it SHALL move up to its place. A new one SHALL open the top of its page and stand at the outer level before the first outer bookmark that opens a later page. All others SHALL keep their title, place, nesting and target. (SPEC.md: Definition of done, The result)

#### Scenario: A removed parent

- **WHEN** a visitor empties a bookmark that has two inside it
- **THEN** those two stand where it stood, in the same order, and open the same pages

#### Scenario: Every bookmark removed

- **WHEN** all titles are emptied
- **THEN** the new file has no bookmark list and opens without its panel

### Requirement: Limits of a bookmark list

A file whose pages and bookmarks come to more than 2,000 SHALL be turned away with that number. A list that loops, shares an item or is damaged SHALL be turned away and never changed. (SPEC.md: States every tool handles)

#### Scenario: A list that loops

- **WHEN** a bookmark's next one is itself or an earlier one
- **THEN** the file is turned away at reading, with a sentence and no hang

### Requirement: The rest of a bookmarked file stays

Pages, links, form fields, details and attached files SHALL be kept. The new file SHALL have no password and no restrictions. No request SHALL carry the file, its name, its password or a title. (SPEC.md: Definition of done; Privacy, limits and security)

#### Scenario: The no-upload test for Edit bookmarks

- **WHEN** the end-to-end test renames, removes and adds bookmarks and watches every request
- **THEN** only the site's own files are fetched, none holding a title or the name
