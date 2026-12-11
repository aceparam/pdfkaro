# look-and-feel Specification

## Purpose

How every page looks and reads: white boxes on a light grey page in a centred frame (one column on a phone, two on a wide tool page), system fonts, a fixed small set of colours, plain words, and a list of patterns that never appear. Also the home page, the header and footer, and the pages only the owner may write. Derived from "Look and feel" in `SPEC.md`, which stays the source of truth if the two ever differ.

## Requirements

### Requirement: The screenshot test

Every page SHALL pass this test: in a screenshot, it could be a page one careful person built for their own use and then tidied, and could not be the landing page of any software startup. When a design question is not answered, the plainer option SHALL be chosen. (SPEC.md: Look and feel)

#### Scenario: A page is reviewed

- **WHEN** a page is changed
- **THEN** screenshots at 360px and 1280px wide are taken and judged against the test before the change is called done

### Requirement: Layout

By the owner's choice of 4 Dec 2026 ("Tool workspace"), pages SHALL sit in one centred frame at most 72rem wide, with a gutter of at least 16px on each side. Sidebars other than a tool page's text box MUST NOT be used. The order of content in the HTML SHALL NOT change with the layout. Spacing SHALL be generous and uneven where content calls for it. (SPEC.md: What to build, overridden by CLAUDE.md: Owner decisions, 4 Dec 2026)

#### Scenario: A page is viewed at 360px

- **WHEN** any page is opened at 360px wide
- **THEN** every box is one column, nothing overflows sideways, every control can be reached with one thumb, and on a tool page the file picker is visible without scrolling

#### Scenario: Keyboard order is checked

- **WHEN** a visitor tabs through a tool page at 1280px
- **THEN** focus goes through the tool before the text beside it, the same order as at 360px

### Requirement: Boxes

Content SHALL sit in white boxes with a thin edge. The home page SHALL show its groups as boxes in a grid of at most three columns. A tool page at 64rem wide or more SHALL show the tool in one box and the text below the tool in a second box beside it; narrower, the boxes SHALL stack in the served order. Text pages, hub pages and the 404 page SHALL keep their content in one box at most 44rem wide. (CLAUDE.md: Owner decisions, 4 Dec 2026)

#### Scenario: A page is viewed at 1280px

- **WHEN** a tool page is opened at 1280px wide
- **THEN** the heading and sentence sit above two boxes side by side, the tool on the left and the text below the tool on the right, inside a frame no wider than 72rem

#### Scenario: The home page is viewed at 1280px

- **WHEN** the home page is opened at 1280px wide
- **THEN** the groups are boxes in a grid of three columns, below the site name, the sentence and the filter box

### Requirement: Type

Pages SHALL use the system font stack and MUST NOT download a web font. Body text SHALL be 17px with 1.55 line height. Headings SHALL be in the same font, bold. (SPEC.md: What to build)

#### Scenario: A page loads

- **WHEN** a page loads
- **THEN** no font file is requested and body text computes to 17px

### Requirement: Colours

In light mode the page SHALL be `#f4f5f7`, boxes and header `#ffffff`, text `#16181d`, secondary text `#5b6170` and links `#0b4fa8`. Links SHALL always be underlined. The main button SHALL have a `#16181d` background, white text and 4px corners. Lines and box edges SHALL be 1px solid `#dde0e5`, corners 4px at most; an input's or secondary button's edge SHALL be `#6b7280`. No shadow or gradient SHALL be used. (SPEC.md: What to build; CLAUDE.md: Owner decisions, 4 Dec 2026)

#### Scenario: Light mode styles are checked

- **WHEN** the stylesheet is reviewed
- **THEN** every light mode colour on a page is one of the listed values, no corner radius exceeds 4px, and no shadow or gradient is used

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
- **THEN** the page is dark, links are still underlined, and every text and background pair has a contrast of 4.5 to 1 or more

### Requirement: No images, icons or motion

Pages SHALL carry no images apart from page thumbnails of the visitor's own file and the one plain social image. Pages SHALL use no icons by default; a word is used instead. Pages SHALL have no motion apart from the progress bar. (SPEC.md: What to build; SEO, Social tags)

#### Scenario: A control needs a label

- **WHEN** a control such as "move up" is added
- **THEN** it is labelled with words, not an icon

### Requirement: A blank site icon

Every page SHALL link one site icon of its own, from the same origin, a 16 by 16 icon whose every pixel is fully see-through, so no icon shows and no browser asks for a missing `/favicon.ico`. (owner, 9 Dec 2026, "Blank icon file")

#### Scenario: The site icon

- **WHEN** any page is opened, the 404 page included
- **THEN** it links exactly one icon, on the site's own origin, which answers 200 with a 16 by 16 icon whose every pixel is see-through, nothing is drawn in the tab (that the console then holds no error for a missing icon is a release check, by Lighthouse's console audit)

### Requirement: Home page

The home page SHALL hold the site name, one sentence, a plain text box that filters the list ("What do you need to do?"), and every tool as a text link under the seven group headings, each with a one-line description. It SHALL hold nothing else. (SPEC.md: What to build)

#### Scenario: A visitor filters the list

- **WHEN** a visitor types "merge" in the box
- **THEN** only tools matching "merge" remain listed

#### Scenario: The served page is read

- **WHEN** the home page is fetched and no script is run
- **THEN** every tool is listed as a link in the response

### Requirement: Header and footer

The header SHALL be a full-width bar holding the site name as a text link and a link to "All tools". It MUST NOT stick to the top while scrolling. The footer SHALL be five text links: About, Privacy, Changes, Known problems, Contact. (SPEC.md: What to build; Banned patterns)

#### Scenario: A page is scrolled

- **WHEN** a visitor scrolls down a long page
- **THEN** the header bar scrolls away with the page

### Requirement: Wording

Page text SHALL use short sentences and plain verbs, say what the tool does and then stop, and carry no selling. Errors SHALL say what happened and what to do next. FAQ entries SHALL answer questions people really have and MUST NOT restate the page title. Exclamation marks MUST NOT appear anywhere. (SPEC.md: How the words should read)

#### Scenario: Page text is checked

- **WHEN** the text of a changed page is searched
- **THEN** it holds no exclamation mark and no FAQ entry that repeats the title

### Requirement: Banned patterns

Nothing on the "Banned patterns" list in `SPEC.md` SHALL appear on any page. The list in `SPEC.md` is the one to check against; it is not copied here so that the two cannot drift apart. By the owner's decision of 22 Nov 2026, the word "unlock" stays banned on every page: only the address `/unlock-pdf` and the registry id keep it, and the tool is named "Remove a password". (SPEC.md: Banned patterns; Tool catalogue; CLAUDE.md: Owner decisions)

#### Scenario: A page is checked before it is called done

- **WHEN** a page is added or changed
- **THEN** it is checked against each item on the list at 360px and 1280px, and its text is searched for the banned words

#### Scenario: A banned styling tool is added

- **WHEN** a change adds the Inter font, shadcn/ui, Tailwind, Lucide or Heroicons
- **THEN** the change is rejected

#### Scenario: A banned visual pattern is added

- **WHEN** a page gains a hero section, a row of feature cards, a purple or indigo gradient, a drop shadow, a pill badge, an entrance animation, a testimonial or a pop-up
- **THEN** the page fails the check

#### Scenario: Unlock PDF is built

- **WHEN** the tool at `/unlock-pdf` is built, and the visible text and title of every built page, the home page and `/unlock-pdf` among them, are searched
- **THEN** none holds "unlock"; the word appears only in the address `/unlock-pdf` (in links, the canonical tag, `og:url`, structured data and the sitemap), and the tool is listed and headed as "Remove a password" and "Remove a password from a PDF"

### Requirement: Pages only the owner writes

Agents SHALL leave a clearly marked placeholder for the About, Changes and Known problems pages and MUST NOT write them. The Contact page SHALL be a marked placeholder with no invented address. Agents MUST NOT invent a person, a backstory or a motive for the site. A page that still shows a placeholder, or an agent's draft not yet approved by the owner, SHALL carry `noindex` and stay out of the sitemap. (SPEC.md: Pages only the owner can write; What to build; SEO, Site-wide)

#### Scenario: A placeholder page is built

- **WHEN** the About page is built before the owner has written it
- **THEN** it says plainly that the owner has yet to write it and holds no made-up content

#### Scenario: The Contact page is built

- **WHEN** the Contact page is built before the owner has given an address
- **THEN** it says plainly that the owner has yet to add one, and shows no email address

#### Scenario: Until the owner answers

- **WHEN** the owner has not yet answered whether placeholder pages belong in the sitemap (owner question 2 of `add-search-basics`)
- **THEN** placeholders carry `noindex` and are left out as the agent's default, and this can be undone by marking them written

#### Scenario: A placeholder is built at the site's root

- **WHEN** the site is built at its root and a page shows a placeholder or an agent's draft line
- **THEN** that page carries `noindex`, keeps its canonical and social tags, and is not in the sitemap, and no page without a placeholder or a draft line carries `noindex`

#### Scenario: The Privacy draft is built

- **WHEN** the Privacy page is an agent's draft waiting for the owner's review
- **THEN** it shows the draft line under its heading, invents no person, contact or motive, and carries `noindex` at the site's root

### Requirement: Plain 404 page

The site SHALL have a plain 404 page that links to the list of tools. (SPEC.md: Definition of done, The site)

#### Scenario: A missing page is opened

- **WHEN** a visitor opens a URL that does not exist
- **THEN** the 404 page says the page was not found and links to the list of tools
