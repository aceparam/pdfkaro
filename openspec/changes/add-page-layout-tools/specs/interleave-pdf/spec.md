## ADDED Requirements

### Requirement: Interleave two scans

The tool SHALL be served at `/alternate-mix-pdf` and take exactly two PDFs, the first the fronts and the second the backs. It SHALL give one file with a page of the first, then a page of the second, in turn. With one file or more than two, the main button SHALL wait and a sentence SHALL say why. (SPEC.md: Tool catalogue)

#### Scenario: Three files are listed

- **WHEN** a visitor has added three files
- **THEN** the main button cannot run and the page says the tool works on two files

### Requirement: The order of the second file

The choice "Order of the second file" SHALL offer "Last page first", chosen at first, and "First page first". The engine SHALL refuse any other value.

#### Scenario: A stack turned over

- **WHEN** 3 fronts and 3 backs are put together without touching the choice
- **THEN** the backs follow in the order 3, 2, 1, each behind its own front

### Requirement: Different page counts

When one file has more pages, the rest of its pages SHALL go at the end, and the result and the page SHALL say so.

#### Scenario: One back is missing

- **WHEN** the first file has 4 pages and the second 2
- **THEN** the new file has 6 pages, the last two being fronts 3 and 4

### Requirement: What each scan gives

Every page of both files SHALL be kept as it is. Bookmarks, attached files and details SHALL come from the first file only. The new file SHALL have no password and no restrictions. The page SHALL say both.

#### Scenario: The second file has a password

- **WHEN** the visitor types it and the job runs
- **THEN** the new file opens without a password
