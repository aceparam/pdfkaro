# Spec Delta

## ADDED Requirements

### Requirement: A drawing tool may remove page keys and budget by the pages it draws on

The shared drawing step SHALL let a tool remove page keys from each page it draws on, only from an allowed list held in the step (just the stored-thumbnail key for now), refusing any other key before writing; and SHALL let a tool size the update and output limit by the pages it draws on. A tool that uses neither SHALL get exactly the output it got before. (SPEC.md: Privacy, limits and security; Definition of done)

#### Scenario: A key removed from the pages drawn on

- **WHEN** a tool draws on page 2 of `grey-only.pdf` and names the stored-thumbnail key
- **THEN** page 2's stored thumbnail is gone, and every page not drawn on keeps every key

#### Scenario: A key not on the allowed list

- **WHEN** a tool names any key but `/Thumb` to remove, such as `/Resources`, `/Contents`, `/Parent`, `/Type` or `/Annots`
- **THEN** the step refuses before writing anything

#### Scenario: Budget by the pages drawn on

- **WHEN** a tool draws on 50 pages of a crafted file of 4,000 pages that all share one `/XObject` dictionary of 6,000 long names, and asks for the budget of the pages it draws on
- **THEN** the job stops with the output-limit failure before any layer is drawn, where the budget of every page would have let it through to drawing; and on 100 pages it stops under either budget

Reading a file of very many pages that share one large dictionary is slow before any budget is checked, because the page reading lists the shared `/XObject` dictionary once per page; this known gap is shared by every page tool and is left for a later change.

#### Scenario: Tools that use neither setting

- **WHEN** Add page numbers, Watermark and Sign PDF run on every fixture
- **THEN** their outputs are byte for byte as before, the trailer `/ID` aside
