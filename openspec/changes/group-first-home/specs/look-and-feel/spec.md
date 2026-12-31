## MODIFIED Requirements

### Requirement: Boxes

Content SHALL sit in white boxes with a thin edge. The home page SHALL show its groups as boxes of one height in each row, at most four a row. A tool page at 64rem wide or more SHALL show the tool in one box and the text below the tool in a second box beside it; narrower, the boxes SHALL stack in the served order. Text pages, hub pages and the 404 page SHALL keep their content in one box at most 44rem wide. (CLAUDE.md: Owner decisions, 4 and 31 Dec 2026)

#### Scenario: A page is viewed at 1280px

- **WHEN** a tool page is opened at 1280px wide
- **THEN** the heading and sentence sit above two boxes side by side, the tool on the left and the text below the tool on the right, inside a frame no wider than 72rem

#### Scenario: The home page is viewed at 1280px

- **WHEN** the home page is opened at 1280px wide
- **THEN** the seven groups are boxes in rows of four and three, each row's boxes of one height, below the site name, the sentence and the filter box

### Requirement: Home page

The home page SHALL hold the site name, one sentence, the privacy line, a plain text box ("What do you need to do?") and the seven groups, each a link to its hub page with a few words and its number of tools, and nothing else. Typing SHALL list the matching tools instead, with their descriptions, under their groups. The box SHALL look for the phrase as typed and, only when no tool holds it, for tools where every typed word begins a word of the name or description, in any order. (CLAUDE.md: Owner decisions, 31 Dec 2026, over SPEC.md: What to build)

#### Scenario: Nothing is typed

- **WHEN** a visitor opens the home page, or empties the box
- **THEN** the seven groups show with their few words, and no tool is listed

#### Scenario: A group is pressed

- **WHEN** a visitor presses anywhere in a group's box
- **THEN** the group's hub page opens, which lists its tools

#### Scenario: A visitor filters the list

- **WHEN** a visitor types "merge" in the box
- **THEN** only tools matching "merge" are listed, under their groups

#### Scenario: Words that are not side by side

- **WHEN** a visitor types "remove password"
- **THEN** only "Remove a password" is listed

#### Scenario: A phrase found as typed

- **WHEN** a visitor types "pdf to jpg"
- **THEN** only "PDF to JPG" is listed

#### Scenario: The served page is read

- **WHEN** the home page is fetched and no script is run
- **THEN** the seven group links work, and every tool is a link in the response, hidden from view
