## MODIFIED Requirements

### Requirement: Layout

By the owner's choice of 4 Dec 2026 ("Tool workspace"), pages SHALL sit in one centred frame at most 72rem wide, with a gutter of at least 16px on each side. Content SHALL sit in white boxes with a thin edge. The home page SHALL show its groups as boxes in a grid of at most three columns. A tool page at 64rem wide or more SHALL show the tool in one box and the text below the tool in a second box beside it; narrower, the boxes SHALL stack in the served order. Text pages, hub pages and the 404 page SHALL keep their content in one box at most 44rem wide. Sidebars other than a tool page's text box MUST NOT be used. The order of content in the HTML SHALL NOT change with the layout. Spacing SHALL be generous and uneven where content calls for it. (SPEC.md: What to build, overridden by CLAUDE.md: Owner decisions, 4 Dec 2026)

#### Scenario: A page is viewed at 1280px

- **WHEN** a tool page is opened at 1280px wide
- **THEN** the heading and sentence sit above two boxes side by side, the tool on the left and the text below the tool on the right, inside a frame no wider than 72rem

#### Scenario: A page is viewed at 360px

- **WHEN** any page is opened at 360px wide
- **THEN** every box is one column, nothing overflows sideways, every control can be reached with one thumb, and on a tool page the file picker is visible without scrolling

#### Scenario: The home page is viewed at 1280px

- **WHEN** the home page is opened at 1280px wide
- **THEN** the groups are boxes in a grid of three columns, below the site name, the sentence and the filter box

#### Scenario: Keyboard order is checked

- **WHEN** a visitor tabs through a tool page at 1280px
- **THEN** focus goes through the tool before the text beside it, the same order as at 360px

### Requirement: Colours

In light mode the page background SHALL be `#f4f5f7`, boxes and the header bar `#ffffff`, text `#16181d`, secondary text `#5b6170` and links `#0b4fa8`. Links SHALL always be underlined. The main button SHALL have a `#16181d` background, white text and 4px corners. Lines and box edges SHALL be 1px solid `#dde0e5` with corners of 4px at most, except the edge of an input or secondary button, which SHALL be `#6b7280`. No box SHALL carry a shadow or a gradient. Dark mode colours SHALL be defined in `src/styles/site.css`. (SPEC.md: What to build, overridden by CLAUDE.md: Owner decisions, 4 Dec 2026)

#### Scenario: Light mode styles are checked

- **WHEN** the stylesheet is reviewed
- **THEN** every light mode colour on a page is one of the listed values, no corner radius exceeds 4px, and no shadow or gradient is used

#### Scenario: The edge of a control is checked

- **WHEN** the unit test reads the colour tokens
- **THEN** text and secondary text are at least 4.5 to 1 and control edges at least 3 to 1, on both the page background and a box, in light and dark mode

#### Scenario: Dark mode styles are checked

- **WHEN** the dark mode colours are reviewed
- **THEN** the main button is still clearly set apart from the background, and the owner is shown the palette in the pull request

### Requirement: Header and footer

The header SHALL be a full-width bar holding the site name as a text link and a link to "All tools". It MUST NOT stick to the top while scrolling. The footer SHALL be five text links: About, Privacy, Changes, Known problems, Contact. (SPEC.md: What to build; Banned patterns)

#### Scenario: A page is scrolled

- **WHEN** a visitor scrolls down a long page
- **THEN** the header bar scrolls away with the page
