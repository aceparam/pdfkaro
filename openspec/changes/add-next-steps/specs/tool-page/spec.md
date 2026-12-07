# Spec Delta

## MODIFIED Requirements

### Requirement: Result block

When a job is done the page SHALL show the file name, the new size, a Download button and next steps to other tools that take the new file, as "Next steps after the result" sets out. A tool that makes files smaller SHALL also show the old size, and a job that ends with no new file SHALL say so with no Download button and no next steps, as the scenarios set out. Nothing SHALL download until the visitor presses a button. (SPEC.md: Tool page anatomy, 6; Details that apply everywhere)

#### Scenario: A job finishes

- **WHEN** a job finishes
- **THEN** the result block appears and no download starts on its own

#### Scenario: The result is announced

- **WHEN** a job finishes while a screen reader is in use
- **THEN** the screen reader announces that the result is ready

#### Scenario: A file is made smaller

- **WHEN** a tool that makes files smaller finishes with a smaller file
- **THEN** the result shows the new size, "was" and the old size

#### Scenario: There is no new file

- **WHEN** a tool's job ends with no new file because the file could not be improved
- **THEN** the page shows the tool's sentence and advice, "Start again" and no Download button, focus moves to the sentence, and the screen reader announces it

#### Scenario: The result's parts in order

- **WHEN** Merge PDF finishes with one file
- **THEN** the result shows, in this order, the heading, the file's name and size, Download, the tool's notes, the next steps, and "Start again"

### Requirement: Handover between tools

The next steps in the result block SHALL open the chosen tool with the file already loaded, handed over in memory, once files can be handed over between tools (`add-tool-handover`). Until then each next step SHALL be a plain link to the tool's page with nothing of the file in it, and the result SHALL say to download the file first and choose it on that page. (SPEC.md: Tool page anatomy, 6; Rules for the code, 5; CLAUDE.md: Owner decisions, 7 Dec 2026, and 28 Nov 2026 for the Repair link it follows)

#### Scenario: A next step is chosen

- **WHEN** files can be handed over between tools in memory, and a visitor finishes a merge and chooses "Compress PDF"
- **THEN** Compress PDF opens with the merged file loaded, the visitor is not asked to choose it again, and the sentence about downloading the file first is no longer shown

#### Scenario: The handover is looked for afterwards

- **WHEN** a handover has just happened and the next tool is still open
- **THEN** cookies, local storage, session storage, IndexedDB, `window.name` and the URL hold no part of the file, and after the tab is closed nothing of it remains

#### Scenario: Before files can be handed over

- **WHEN** files cannot yet be handed over between tools, and a visitor finishes a merge and follows "Compress PDF"
- **THEN** Compress PDF opens in the same tab at its plain address with no file listed and no leave-page prompt, and the visitor chooses the downloaded file there

## ADDED Requirements

### Requirement: Next steps after the result

When a job gives one file, the result SHALL list, under a small heading, the published tool pages its tool names as next steps that take that kind of file, in registry order, at most three, never a page of the same tool. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: A PDF result

- **WHEN** Merge PDF finishes with one PDF
- **THEN** the result lists "Compress PDF", "Add page numbers" and "Protect with a password", in that order, each linking to that tool's page under the site's base path

#### Scenario: A next step that is not published

- **WHEN** a tool names a next step whose page has no registry entry
- **THEN** that step is left out and no link points to a page that does not exist

#### Scenario: The tool's own pages

- **WHEN** Compress to a target size finishes on `/compress-pdf-to-200kb`
- **THEN** no next step links to any of the five Compress to a target size pages

#### Scenario: A result still over its target

- **WHEN** Compress to a target size gives a file still over the page's target
- **THEN** the result lists its next steps after its sentence, advice and notes, as for any file, with no warning about the target

### Requirement: Next steps follow the kind of file the job gave

The next steps SHALL be only pages whose accepted types include the result's file type. A zip, a text file and a job with no new file SHALL show no next steps and no heading for them, and so SHALL a single picture while no tool names a step for it. (SPEC.md: Tool page anatomy, 6; CLAUDE.md: Owner decisions, 12 Nov 2026; add-next-steps owner question 4)

#### Scenario: A single picture

- **WHEN** PDF to JPG finishes on a one-page PDF and gives one JPG, and PDF to JPG and PNG names no next step
- **THEN** the result shows no next steps and no heading for them

#### Scenario: A single picture from Extract images

- **WHEN** Extract images finds one picture and gives one PNG, and Extract images names no next step
- **THEN** the result shows no next steps and no heading for them

#### Scenario: A zip

- **WHEN** Split PDF gives three parts in one zip
- **THEN** the result shows no next steps and no heading for them

#### Scenario: One part from Split PDF

- **WHEN** Split PDF gives a single PDF
- **THEN** the result lists Split PDF's next steps

#### Scenario: A text file

- **WHEN** PDF to text gives `report.txt`
- **THEN** the result shows no next steps and no heading for them

#### Scenario: No new file

- **WHEN** Compress PDF ends with "This file could not be made smaller."
- **THEN** no next steps are shown

### Requirement: The words and place of the next steps

Inside the result, after the notes and before "Go back to your file" and "Start again", the next steps SHALL show the heading "Do something else with this file", then "Download the file first. Then open one of these tools and choose the file there.", then the links, named by each page's registry name. The words SHALL be drafts marked for the owner's review. (SPEC.md: Tool page anatomy, 6; How the words should read; Build phases, 6)

#### Scenario: The words are shown

- **WHEN** a result lists next steps
- **THEN** the heading and the sentence are shown above the links, with no exclamation mark, icon or word from "Banned patterns"

#### Scenario: The heading's look

- **WHEN** the next steps' heading is shown
- **THEN** it is in bold at the body text size, with no new colour, line or box

#### Scenario: Each link

- **WHEN** a next step's link is inspected
- **THEN** its address is the page's plain address under the site's base path on the site's own origin, with no query and no fragment, it has no `target`, and it stands alone on its line at least 44px tall

#### Scenario: A phone-sized screen

- **WHEN** a result with next steps is shown 360px wide, including with text at 200%
- **THEN** the heading, sentence and links wrap within the tool box, nothing scrolls sideways, adjacent links do not touch or overlap, and the first link stands clear of Download

#### Scenario: A form or placement tool's result

- **WHEN** Fill a form or Edit PDF finishes
- **THEN** the next steps come before "Go back to your file", which keeps working as before

### Requirement: Next steps with a keyboard and a screen reader

The next steps SHALL be a list straight after a heading and its sentence inside the result, reached by Tab after Download and before the result's buttons, each link with a visible focus outline and read by a screen reader as its words. Showing them SHALL NOT move focus or add to what the status region says. (SPEC.md: Definition of done, keyboard alone and screen reader)

#### Scenario: Keyboard only

- **WHEN** focus is on the result's heading and a keyboard user presses Tab
- **THEN** Download is reached first, then each next step's link in order, then "Go back to your file" where shown, then "Start again", each with a visible focus outline

#### Scenario: Screen reader

- **WHEN** a screen reader reads the result after it is announced
- **THEN** it reads the heading "Do something else with this file" as a heading, the sentence, and a list of as many links as are shown, each by its tool name

#### Scenario: Focus when the result appears

- **WHEN** a job finishes and the result has next steps
- **THEN** focus moves to the result's heading as before, and the status region's words are unchanged
