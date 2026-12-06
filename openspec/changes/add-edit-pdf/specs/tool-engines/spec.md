# Spec Delta

## ADDED Requirements

### Requirement: A drawing tool may remove page keys and budget by the pages it draws on

The shared drawing step SHALL let a tool name page keys to remove from each page it draws on, refusing keys the step itself writes or needs, and SHALL let a tool size the update and output limit by the pages it draws on instead of every page of the file. A tool that uses neither SHALL get exactly the output it got before. (SPEC.md: Privacy, limits and security; Definition of done, "Leaves alone what it was not asked to change")

#### Scenario: A key removed from the pages drawn on

- **WHEN** a tool draws on page 2 of `grey-only.pdf` and names the stored-thumbnail key
- **THEN** page 2's stored thumbnail is gone, and every page not drawn on keeps every key

#### Scenario: A key the step needs

- **WHEN** a tool names `/Resources`, `/Contents`, `/Parent` or `/Type` to remove
- **THEN** the step refuses before writing anything

#### Scenario: Budget by the pages drawn on

- **WHEN** a tool that draws on 10 pages of a crafted file of about 120,000 pages, all sharing one `/XObject` dictionary of several MB, asks for the budget of the pages it draws on
- **THEN** the job stops with the output-limit failure before qpdf reads the update, where the budget of every page would have let it through

#### Scenario: Tools that use neither setting

- **WHEN** Add page numbers, Watermark and Sign PDF run on every fixture
- **THEN** their outputs are byte for byte as before, the trailer `/ID` aside
