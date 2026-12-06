## MODIFIED Requirements

### Requirement: Places and words are checked by the engine

Before reading the file the engine SHALL accept the places and contents only as the shared checks allow, and once it has read the file SHALL refuse any item on a page past the file's last or larger than its page, with the placement's fixed refusal and no value sent in any error. (SPEC.md: Rules for the code, 2; Privacy, limits and security; CLAUDE.md: Owner decisions, 6 Dec 2026, "Launch items first")

#### Scenario: A crafted file of many pages sharing one large dictionary

- **WHEN** a crafted file of 4,000 tiny pages that share one `/XObject` dictionary of 6,000 long names has items on 50 pages, then on 100 pages
- **THEN** each job stops with the new-file-too-large failure before any layer is drawn, budgeted by the pages drawn on (the 50-page job would pass the budget of every page); reading a file of very many pages that share one dictionary stays slow before the budget is checked, a known gap shared by every page tool

#### Scenario: A page tree whose counts lie

- **WHEN** a crafted file whose inner page-tree counts disagree with its page lists, but whose total is right, is chosen, or is given to the engine directly with an item on page 2
- **THEN** the page shows the damaged notice with the link to Repair PDF and no preview, so no item can be placed on a page the preview shows differently; the engine, given the file directly, stops with "The pages could not be read." and draws nothing (tool-engines, "A PDF's page tree is checked when it is read")

#### Scenario: A crafted job message

- **WHEN** the engine is sent 101 items, an item with a sixth key, contents one entry short, a text of 201 characters, a text with a refused character, or an item on page 4 of a three-page file
- **THEN** it refuses with `PlacementRefused` before drawing anything, and the page shows "Where the item goes could not be used. Go back to your file and place it again."
