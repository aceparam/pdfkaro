## MODIFIED Requirements

### Requirement: Colours

In light mode the page SHALL be `#f4f6f5`, boxes and header `#ffffff`, text `#16181d`, secondary text `#5b6170`, and links and the main button's background `#0b6b50`, with white button text. Lines and box edges SHALL be 1px solid `#dde0e5`, except under the mouse; an input's or secondary button's edge SHALL be `#6b7280`. Corners SHALL be 4px at most, the home page's search box 8px. No shadow or gradient SHALL be used. (CLAUDE.md: Owner decisions, 4 and 31 Dec 2026, over SPEC.md: What to build)

#### Scenario: Light mode styles are checked

- **WHEN** the stylesheet is reviewed
- **THEN** every light mode colour on a page is one of the listed values or the tint of a group's box under the mouse, no corner but the search box's exceeds 4px, and no shadow or gradient is used

#### Scenario: The edge of a control is checked

- **WHEN** the unit test reads the colour tokens
- **THEN** text and secondary text are at least 4.5 to 1 and control edges at least 3 to 1, on both the page background and a box, in light and dark mode

#### Scenario: Dark mode styles are checked

- **WHEN** the dark mode colours are reviewed
- **THEN** the main button is still clearly set apart from the background, and the owner is shown the palette in the pull request

### Requirement: Dark mode

Pages SHALL follow the device's light or dark setting under the same rules, with no toggle. Dark mode colours SHALL be defined in `src/styles/site.css`. Text contrast SHALL be at least 4.5 to 1 in both modes. (SPEC.md: What to build; Definition of done)

#### Scenario: The device is set to dark

- **WHEN** a page is opened on a device set to dark mode
- **THEN** the page is dark, links look as "Links and the mouse" asks, and every text and background pair has a contrast of 4.5 to 1 or more

### Requirement: No images, icons or motion

Pages SHALL carry no images apart from page thumbnails of the visitor's own file, the one plain social image and the logo. Pages SHALL use no icon on or beside a control; a word is used instead. Pages SHALL have no motion apart from the progress bar. (SPEC.md: What to build; SEO, Social tags; CLAUDE.md: Owner decisions, 31 Dec 2026)

#### Scenario: A control needs a label

- **WHEN** a control such as "move up" is added
- **THEN** it is labelled with words, not an icon

## REMOVED Requirements

### Requirement: A blank site icon

**Reason**: The owner chose a logo for the browser tab on 31 December 2026.
**Migration**: "The logo" below.

## ADDED Requirements

### Requirement: The logo

The header SHALL show the logo, a green page with a turned corner and a tick, beside the site name, inside the same link and hidden from screen readers. Every page SHALL link one site icon from the same origin that draws the same logo at 16 and 32 pixels. (CLAUDE.md: Owner decisions, 31 Dec 2026)

#### Scenario: The site icon

- **WHEN** any page is opened, the 404 page included
- **THEN** it links exactly one icon, on the site's own origin, which answers 200 with the green logo at both sizes

#### Scenario: A screen reader reads the header

- **WHEN** a screen reader reaches the header
- **THEN** it reads "PDFkaro" once, as a link, and nothing for the logo

### Requirement: Links and the mouse

Links SHALL be underlined, apart from the site name in the header and the group names on the home page, which SHALL be underlined under the mouse. A group's box SHALL change colour at once under the mouse, with no movement or shadow, and only on a device with a mouse. (CLAUDE.md: Owner decisions, 31 Dec 2026, over SPEC.md: What to build)

#### Scenario: The mouse is over a group

- **WHEN** a visitor moves the mouse over a group's box
- **THEN** its edge turns green, its background takes a light tint and its name is underlined, all at once

### Requirement: The search box's example

The home page's search box SHALL show an example inside while it is empty, and SHALL keep its label above it. (CLAUDE.md: Owner decisions, 31 Dec 2026)

#### Scenario: The empty box at 360px

- **WHEN** the home page is opened at 360px wide
- **THEN** the whole example can be read
