## MODIFIED Requirements

### Requirement: No images, icons or motion

Pages SHALL carry no images apart from page thumbnails of the visitor's own file and the one plain social image. Pages SHALL use no icons by default; a word is used instead. Every page SHALL link one site icon of its own, from the same origin, a 16 by 16 icon whose every pixel is fully see-through, so no icon shows and no browser asks for a missing `/favicon.ico` (owner, 9 Dec 2026, "Blank icon file"). Pages SHALL have no motion apart from the progress bar. (SPEC.md: What to build; SEO, Social tags; owner, 9 Dec 2026)

#### Scenario: A control needs a label

- **WHEN** a control such as "move up" is added
- **THEN** it is labelled with words, not an icon

#### Scenario: The site icon

- **WHEN** any page is opened, the 404 page included
- **THEN** it links exactly one icon, on the site's own origin, which answers 200 with a 16 by 16 icon whose every pixel is see-through, nothing is drawn in the tab (that the console then holds no error for a missing icon is a release check, by Lighthouse's console audit)
