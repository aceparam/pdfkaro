# tool-page Specification

## Purpose

What every tool page contains, the order it comes in, and what the visitor sees in each state, built from the shared `ToolShell`, `FilePicker`, `PageGrid` and `Result` components. Derived from "Tool page anatomy" and "What we are building" in `SPEC.md`, which stays the source of truth if the two ever differ.

## Requirements

### Requirement: Seven parts in a fixed order

Every tool page SHALL be built from the shared `ToolShell` component and SHALL have these parts in this order: heading, one sentence, file picker, working area, one main button, result, and the text below the tool. (SPEC.md: Tool page anatomy)

#### Scenario: Two tool pages are compared

- **WHEN** any two tool pages are opened side by side
- **THEN** both show the same parts in the same order

### Requirement: Heading and sentence

The heading SHALL state the job in plain words. The sentence under it SHALL say what the tool does and where the file goes. For a browser tool it SHALL say the files stay on the device: "Your file stays on your device." on a page whose picker takes one file, and "Files stay on your device." on a page whose picker takes several. For a server tool it SHALL say "Your file is uploaded to convert it and deleted within an hour." (SPEC.md: Tool page anatomy, 1 and 2; add-delete-pdf-pages)

#### Scenario: A browser tool page is opened

- **WHEN** a visitor opens Merge PDF
- **THEN** the heading reads "Merge PDF files" and the sentence says files stay on the device

#### Scenario: A server tool page is opened

- **WHEN** a visitor opens a server tool
- **THEN** the sentence says the file is uploaded and deleted within an hour, and it is shown before any file is chosen

#### Scenario: A one-file browser tool page is opened

- **WHEN** a visitor opens Delete pages, Split PDF or any other browser tool whose picker takes one file
- **THEN** the sentence says "Your file stays on your device." and never "Files stay on your device.", as the registry test checks for every page from the picker's own rule

### Requirement: File picker

The page SHALL show one large file picker button, named for what it takes, such as "Choose PDF files". The picker SHALL be visible without scrolling on a 360px wide screen. Dropping a file anywhere on the page SHALL work, and so SHALL paste. (SPEC.md: Tool page anatomy, 3; What we are building, rules 1 and 5)

#### Scenario: A page loads on a phone

- **WHEN** a tool page loads at 360px wide
- **THEN** the file picker button is on screen without scrolling

#### Scenario: A file is dropped

- **WHEN** a visitor drops a PDF anywhere on the page
- **THEN** the file is taken as if it had been chosen with the button

#### Scenario: A file is pasted

- **WHEN** a visitor pastes a file into the page
- **THEN** the file is taken as if it had been chosen with the button

#### Scenario: Keyboard only

- **WHEN** a visitor uses only a keyboard
- **THEN** the picker can be reached with Tab and opened with Enter or Space

### Requirement: Working area

After a file is chosen the page SHALL show the working area: page thumbnails and only the options this tool needs. Defaults SHALL be set so that the main button works without touching any option. (SPEC.md: Tool page anatomy, 4)

#### Scenario: A file is chosen and nothing else is touched

- **WHEN** a visitor chooses a file and presses the main button
- **THEN** the tool produces a sensible result with its defaults

### Requirement: One main button named after the result

The page SHALL have one main button, named after the result, such as "Merge and download". It MUST NOT be named "Submit" or "Process". (SPEC.md: Tool page anatomy, 5)

#### Scenario: The main button is read

- **WHEN** a screen reader reads the main button of Merge PDF
- **THEN** it announces "Merge and download"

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

### Requirement: Text below the tool

Below the tool the page SHALL show three or four how-to steps, a short FAQ and links to related tools that are published. This text SHALL be 250 to 500 words, held as Markdown in `src/content/`, drafted plainly and marked for the owner to review. (SPEC.md: Tool page anatomy, 7; SEO, Every tool page; Build phases, 6)

#### Scenario: Draft text is added

- **WHEN** a change adds page text for a tool
- **THEN** the text is in `src/content/`, is marked for the owner to review, and is not counted as done until the owner has reviewed it

### Requirement: Empty state

Before a file is chosen the tool SHALL show the file picker and nothing else. (SPEC.md: States every tool handles)

#### Scenario: A page loads

- **WHEN** a tool page loads with no file
- **THEN** the tool widget shows only the file picker

### Requirement: Engine loading state

While the engine loads the page SHALL show "Getting ready" next to the file name. It MUST NOT show a blank screen. (SPEC.md: States every tool handles)

#### Scenario: A file is chosen on a slow connection

- **WHEN** a file is chosen and the engine has not finished loading
- **THEN** the file name is shown with "Getting ready" beside it

### Requirement: Working state

While a job runs the page SHALL show progress in real units, such as "Page 14 of 120" or "Picture 3 of 40", with a Cancel button. While a single file is read before the work starts, the line SHALL say "Reading the file". Cancel SHALL stop the job until the job has made its file; once it has, Cancel SHALL do nothing and the result SHALL be shown. (SPEC.md: States every tool handles; add-heic-webp-tiff-to-pdf decision 17)

#### Scenario: A long job runs

- **WHEN** a 120-page job is running
- **THEN** the page shows which page of 120 is being worked on and a Cancel button

#### Scenario: Pictures are worked on

- **WHEN** a job works through 40 pictures
- **THEN** the page shows which picture of 40 is being worked on

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel during a job, before it has made its file
- **THEN** the job stops, no result is shown, and the visitor can start again with the same file

#### Scenario: Cancel is pressed after the file is made

- **WHEN** the visitor presses Cancel in the moment between the job making its file and the result being shown
- **THEN** nothing is cancelled and the result is shown, with its download

#### Scenario: Start again or leaving the page in that moment

- **WHEN** the visitor presses Start again, or leaves the page, between the job making its file and the result being shown
- **THEN** no result is shown and the file's download address is let go

### Requirement: Password needed state

When a file needs a password the page SHALL show a password field. In a browser tool the field SHALL carry a note that the password stays in the browser. (SPEC.md: States every tool handles)

#### Scenario: A protected file is chosen

- **WHEN** a visitor chooses a password-protected PDF in a browser tool
- **THEN** a labelled password field appears with the note, and the job continues once the right password is typed

#### Scenario: The password is wrong

- **WHEN** the visitor types a wrong password
- **THEN** the page says the password is wrong and keeps the field for another try

### Requirement: Damaged file state

When a file is damaged the page SHALL say so, name it, and offer to carry on without it. In a build where Repair PDF is published, every other tool that takes PDFs SHALL also link to it after that button, with a plain registry address holding nothing of the file; words and handover are in the scenarios. In a build where Repair PDF is held back or has no entry, no Repair sentence or link SHALL be shown. (SPEC.md: States every tool handles; Rules for the code, 5; CLAUDE.md: 28 Nov and 11 Dec 2026)

#### Scenario: A damaged file is chosen

- **WHEN** a visitor chooses a PDF that the tool cannot read
- **THEN** the page says "appendix.pdf is damaged and cannot be read.", names it, and offers to carry on without it

#### Scenario: Repair PDF is not published

- **WHEN** a file is damaged and Repair PDF has no registry entry, or is held back from the build (the published build while launch ships Phase 1 only)
- **THEN** no Repair sentence or link to Repair PDF is shown, the status region announces only the heading and the advice, and Tab goes from the button to carry on without the file to the next control after the notice

#### Scenario: Repair PDF is published

- **WHEN** a file is damaged on Merge PDF and Repair PDF is published in the build (the full test build today)
- **THEN** after the "Leave this file out" button the notice says, on its own line, "Repair PDF may be able to recover it. On that page, choose the file again." with a link "Go to Repair PDF", at least 44px tall, to Repair's address under the site's base path, holding nothing of the file; following it opens Repair PDF in the same tab with no file listed and no leave-page prompt

#### Scenario: The status announcement

- **WHEN** the damaged notice with the link is shown
- **THEN** the status region announces the heading, the advice and the Repair sentence

#### Scenario: Once files can be handed over

- **WHEN** files can be handed over between tools in memory and a file is damaged on Merge PDF
- **THEN** the link opens Repair PDF with that file already loaded, and the sentence about choosing the file again is no longer shown

#### Scenario: Keyboard and screen reader

- **WHEN** focus moves to the damaged notice's heading and a keyboard user presses Tab
- **THEN** the button to carry on without the file is reached first and the link "Go to Repair PDF" next, both with a visible focus outline, and a screen reader reads the heading, the advice and the sentence about Repair PDF in that order

#### Scenario: A tool that does not take PDFs

- **WHEN** a picture is damaged on Image to PDF
- **THEN** no link to Repair PDF is shown

#### Scenario: Repair PDF's own page

- **WHEN** a file is too damaged for Repair PDF itself
- **THEN** its damaged notice shows no link to Repair PDF

#### Scenario: Nothing of the file goes with the link

- **WHEN** a visitor picks a damaged file with a marked name on Merge PDF, then follows the link, then goes Back
- **THEN** no request for the Repair page is made before the click; the request is a plain `GET` with no query or fragment and no marked string in any header; cookies, storage, `window.name`, the address and `history.state` (null) hold nothing of the file on either page; and after Back the name and the file are gone

### Requirement: Too large state

When a file is too large for a server tool the page SHALL show the limit, the file's size and what to try. Browser tools have no fixed limit. (SPEC.md: States every tool handles; Privacy, limits and security)

#### Scenario: A file over the server limit is chosen

- **WHEN** a visitor chooses a file over the limit in a server tool
- **THEN** the page shows the limit, the file's size and something to try, and no upload starts

### Requirement: Failed state

When a job fails the page SHALL say what happened in one sentence and give one thing to try next. (SPEC.md: States every tool handles)

#### Scenario: A job fails

- **WHEN** an engine reports an error it cannot recover from
- **THEN** the page shows one sentence on what happened and one next step, with no stack trace or error code alone

#### Scenario: A browser tool runs out of memory

- **WHEN** a browser tool runs out of memory on a large file
- **THEN** the page shows the failed state and suggests a smaller file or a computer with more memory

#### Scenario: Going back to one file

- **WHEN** a job fails in a tool that takes one file
- **THEN** the way back reads "Go back to your file"; a tool that takes several files says "Go back to your files"

### Requirement: Output names

Output names SHALL be built from the input name, so that `report.pdf` becomes `report-merged.pdf`. Several outputs SHALL download as one zip named from the input, holding numbered files. A tool whose outputs are not PDFs SHALL give each its own extension, also inside a zip, and the download SHALL carry that file type. A name SHALL hold no path and no character that common systems refuse in file names. (SPEC.md: Details that apply everywhere)

#### Scenario: One output

- **WHEN** `report.pdf` is rotated
- **THEN** the result is named from `report` with a suffix for the job

#### Scenario: Several outputs

- **WHEN** a split produces five files
- **THEN** Download gives one zip holding the five files

#### Scenario: The files inside a zip

- **WHEN** a split of `report.pdf` produces three files
- **THEN** the zip is `report-split.zip` and holds `report-part-1.pdf`, `report-part-2.pdf` and `report-part-3.pdf`, in order

#### Scenario: Outputs that are pictures

- **WHEN** a 12-page `report.pdf` is turned into JPG pictures
- **THEN** the zip is `report.zip` and holds `report-page-01.jpg` to `report-page-12.jpg`, in order, numbered to the width of the total (500 pages give `report-page-001.jpg`); a one-page file gives `report.jpg`, downloaded as a JPG, not a PDF

#### Scenario: An output that is text

- **WHEN** `report.pdf` is turned into text
- **THEN** the result is `report.txt`, downloaded as plain text in UTF-8 (`text/plain;charset=utf-8`), not a PDF

#### Scenario: A name with characters some systems refuse

- **WHEN** the input is named `a:b*c?.pdf` or `../x.pdf`
- **THEN** the result and every file inside a zip are named without `:`, `*`, `?`, `"`, `<`, `>`, `|`, slashes or a leading dot

### Requirement: Outputs that are pictures of two kinds

A tool whose outputs are pictures of either kind, JPG or PNG, SHALL name each `.jpg` or `.png` by what it holds, alone or inside the zip, and the download of a single one SHALL carry that kind's type. (SPEC.md: Details that apply everywhere)

#### Scenario: Outputs that are pictures of two kinds

- **WHEN** the pictures inside `report.pdf` are extracted, a JPG, a PNG and a JPG in that order
- **THEN** the zip is `report.zip` and holds `report-picture-1.jpg`, `report-picture-2.png` and `report-picture-3.jpg`, numbered in order, padded to the width of the total (twelve give `report-picture-01` to `report-picture-12`); a file with one PNG picture gives `report.png`, downloaded as a PNG
- **AND** an output of such a tool that is neither a JPG nor a PNG fails the job instead of being named

### Requirement: Reordering without drag

Wherever items can be reordered, the page SHALL offer drag and also "move up" and "move down" buttons, so that reordering works with a keyboard and on a small touch screen. (SPEC.md: Details that apply everywhere)

#### Scenario: Keyboard reordering

- **WHEN** a visitor focuses an item and presses its "move down" button
- **THEN** the item moves one place down, focus stays on it, and the new position is announced to a screen reader

### Requirement: Thumbnails load as they come into view

Page thumbnails SHALL load as they scroll into view. A 500-page file MUST NOT freeze the page. (SPEC.md: Details that apply everywhere)

#### Scenario: A 500-page file is chosen

- **WHEN** a 500-page file is chosen
- **THEN** only thumbnails near the visible area are rendered, and the page stays responsive while scrolling

#### Scenario: A long list of files is chosen

- **WHEN** a visitor chooses more files than fit on the screen
- **THEN** thumbnails are drawn for the files on screen and just below it first, the rest as the visitor scrolls to them, and no task on the page runs longer than 100 ms while they are drawn

### Requirement: Real sizes in plain units

Size figures SHALL be real and in plain units, such as "4.2 MB, was 11.8 MB". (SPEC.md: Details that apply everywhere)

#### Scenario: A file is compressed

- **WHEN** a compression job finishes
- **THEN** the result shows the true new size and the true old size in KB or MB

### Requirement: Handover between tools

The next steps in the result block SHALL open the chosen tool with the file already loaded, handed over in memory, once files can be handed over between tools (`add-tool-handover`). Until then each next step SHALL be a plain link to the tool's page with nothing of the file in it, and the result SHALL say to download the file first and choose it on that page. (SPEC.md: Tool page anatomy, 6; Rules for the code, 5; CLAUDE.md: Owner decisions, 7 Dec and 28 Nov 2026)

#### Scenario: A next step is chosen

- **WHEN** files can be handed over between tools in memory, and a visitor finishes a merge and chooses "Compress PDF"
- **THEN** Compress PDF opens with the merged file loaded, the visitor is not asked to choose it again, and the sentence about downloading the file first is no longer shown

#### Scenario: The handover is looked for afterwards

- **WHEN** a handover has just happened and the next tool is still open
- **THEN** cookies, local storage, session storage, IndexedDB, `window.name` and the URL hold no part of the file, and after the tab is closed nothing of it remains

#### Scenario: Before files can be handed over

- **WHEN** files cannot yet be handed over between tools, and a visitor finishes a merge and follows "Compress PDF"
- **THEN** Compress PDF opens in the same tab at its plain address with no file listed and no leave-page prompt, and the visitor chooses the downloaded file there

### Requirement: One generic tool widget

Every tool page SHALL mount the same island, `ToolWidget`, told which tool it is by the registry. Before a file is picked the island SHALL load only what the file picker needs. The tool's engine, its WebAssembly and the rest of the widget SHALL load after a file is picked. (SPEC.md: Rules for the code, 1 and 4; Tool page anatomy)

#### Scenario: A tool page loads

- **WHEN** a tool page loads and no file has been picked
- **THEN** no engine script, worker script or WebAssembly file has been requested

#### Scenario: A second tool is added

- **WHEN** a second tool is added to the registry
- **THEN** its page uses the same island, and `[slug].astro` gains no branch for it

### Requirement: The file picker works without the mouse and before the script

The file picker SHALL be a real file input with a visible label styled as the main button. It SHALL open with Enter or Space, show where focus is, and take files chosen before the page's script has loaded. (SPEC.md: Tool page anatomy, 3; Definition of done, keyboard use)

#### Scenario: The picker is used with the keyboard

- **WHEN** a visitor reaches the file picker with Tab and presses Enter or Space
- **THEN** the file chooser opens

#### Scenario: Files are chosen before the script loads

- **WHEN** a visitor chooses files before the page's script has finished loading
- **THEN** the files are taken as soon as it has

### Requirement: Focus goes where the visitor needs it

When a part of the widget appears or goes, focus SHALL move to the next thing the visitor needs, as the table in the `add-tool-widget` design sets out. A change SHALL be announced to a screen reader once: by moving focus to it, or by a status message, not both. (SPEC.md: Definition of done, keyboard and screen reader use)

#### Scenario: The main button is pressed

- **WHEN** a visitor presses the main button with the keyboard
- **THEN** focus moves to Cancel, and progress is read from a status region

#### Scenario: The result appears

- **WHEN** a job finishes
- **THEN** focus moves to the result's heading, and no separate status message repeats it

#### Scenario: The last file is removed

- **WHEN** a visitor removes the only file in the list
- **THEN** the page returns to the file picker alone and focus moves to it

#### Scenario: A one-file tool lists its file as a row

- **WHEN** a visitor chooses a file in a tool that takes one file and lists it as a row, with no summary line above it (Compress PDF)
- **THEN** focus moves to the main button, and once the file has been read the status region says its name, pages and size once, such as "report.pdf, 64 pages, 11.8 MB."

### Requirement: Page thumbnails of the visitor's own file

In the working area, each listed item SHALL show a small picture of a page of the visitor's file: the first page of each file in a tool that lists files, and each page in a tool that lists pages. A page SHALL keep its own shape. Thumbnails SHALL be drawn in a worker, never on the page's own thread, and only after a file is picked. (SPEC.md: Tool page anatomy, 4; Look and feel, Images and Dark mode; Rules for the code, 3 and 4)

#### Scenario: Files are listed in a tool that lists files

- **WHEN** a visitor chooses `report.pdf` and `appendix.pdf` in Merge PDF
- **THEN** each file in the list shows a thumbnail of its own first page beside its name

#### Scenario: A wide page is shown

- **WHEN** a listed file's first page is wider than it is tall
- **THEN** its thumbnail is drawn wide, inside the same space as the others, so the list does not move

#### Scenario: The device is set to dark mode

- **WHEN** thumbnails are shown in dark mode
- **THEN** each page is drawn in its own colours on white paper with a line around it, as in light mode

#### Scenario: A page loads and no file is chosen

- **WHEN** a tool page has loaded and no file has been picked
- **THEN** no script or data used to draw thumbnails has been requested

### Requirement: A thumbnail never holds up the job

While a thumbnail is being drawn, the item SHALL show a blank paper box of the same size. When a page cannot be drawn, the blank box SHALL stay and the tool SHALL work as before. Pressing the main button SHALL stop any thumbnail being drawn, so the job starts at once. (SPEC.md: States every tool handles; Each tool, never blocks the page and Cancel works)

#### Scenario: A thumbnail is still being drawn

- **WHEN** a file has been listed and its thumbnail is not ready
- **THEN** a blank paper box of the thumbnail's size is shown in its place, and the main button can be used as soon as every file has been read

#### Scenario: The main button is pressed while a thumbnail is drawn

- **WHEN** a thumbnail is still being drawn and the visitor presses the main button
- **THEN** the drawing stops, the job starts at once, and the job's progress is shown

#### Scenario: A file needs a password

- **WHEN** a listed file needs a password and none has been given
- **THEN** its blank box stays until the right password is given, and then its thumbnail is drawn

#### Scenario: A file is damaged

- **WHEN** a listed file is damaged
- **THEN** its blank box stays, and the damaged file state is shown as before

#### Scenario: Drawing fails or takes too long

- **WHEN** a thumbnail cannot be drawn, because the drawing code could not be fetched, the page could not be read, or drawing took too long
- **THEN** the blank box stays, no error is shown or announced for it, and the job can still be run

#### Scenario: The files are over 100 MB

- **WHEN** the listed files add up to more than 100 MB
- **THEN** the large-file warning is shown as before, thumbnails are drawn one at a time, and the main button can be used whether or not they are done

### Requirement: Thumbnails are pictures only

A thumbnail SHALL be hidden from screen readers and SHALL NOT take keyboard focus, since the file's name beside it already says what it is. It SHALL NOT be a link or a control, and SHALL NOT be dragged on its own. (SPEC.md: Each tool, keyboard and screen reader; Look and feel)

#### Scenario: A screen reader reads the list

- **WHEN** a screen reader user moves through the list of files
- **THEN** each item is read by its name and details, and nothing is read for the thumbnail

#### Scenario: A keyboard user tabs through the list

- **WHEN** a visitor presses Tab through the list
- **THEN** focus moves between the Move up, Move down and Remove buttons and never stops on a thumbnail

#### Scenario: An item is dragged by its thumbnail

- **WHEN** a visitor with a mouse drags an item by its thumbnail
- **THEN** the item is moved as when dragged anywhere else on it, and the picture itself is not dragged

### Requirement: Thumbnails stay on the device and are forgotten with the files

Drawing a thumbnail SHALL add no request that carries file contents, a file name, a password, or anything that depends on the file. The only new requests SHALL be for a fixed set of the site's own files, the same for every file, after a pick. Thumbnails SHALL be forgotten when their file is removed, on "Start again" and on leaving the page. (SPEC.md: Browser tools; openspec: privacy, The no-upload test; owner's decision of 11 Nov 2026)

#### Scenario: The no-upload test runs with thumbnails

- **WHEN** the no-upload test picks files, types a password, waits for every thumbnail, merges and downloads
- **THEN** after the pick only an exact list of the site's own files is requested, the same whichever files were picked, and the in-browser `blob:` addresses of the thumbnails are the only other addresses used

#### Scenario: A file is removed

- **WHEN** the visitor removes a file from the list, even while its thumbnail is being drawn
- **THEN** its thumbnail is forgotten, and a picture that arrives later is thrown away

#### Scenario: The visitor starts again or leaves

- **WHEN** the visitor presses "Start again" or leaves the page
- **THEN** no thumbnail of any file is left on the page or can still be opened from its address

### Requirement: Tools that work on pages list the pages

A tool that works on the pages of one file SHALL, once the file has been read, show one line naming the file with its page count and size, then its pages in order as a wrapping grid, each a thumbnail drawn as it comes into view with "Page N" under it. Pages SHALL be moved only by the tool's own controls, never by drag alone. (SPEC.md: Tool page anatomy, 4; Details that apply everywhere; Works on a phone)

#### Scenario: A file is chosen in a tool that works on pages

- **WHEN** a visitor chooses `report.pdf`, 12 pages, in a tool that works on pages
- **THEN** a line reads "report.pdf, 12 pages" and its size, with a way to remove it, and below it twelve pages, "Page 1" to "Page 12", each with a thumbnail or blank paper until it is drawn

#### Scenario: A 500-page file is chosen

- **WHEN** a visitor chooses a 500-page file in a tool that works on pages
- **THEN** only pages on screen or near it are drawn, the rest as the visitor scrolls, no task on the page runs longer than 100 ms, and a "Skip to the main button" link above the pages takes focus straight past them

#### Scenario: The file is still being read, needs a password, is damaged or is large

- **WHEN** the file in a tool that works on pages is being read, needs a password, is damaged, or is over 100 MB
- **THEN** the page shows that state as for a list of files, with "Getting ready", the password field, the damaged file notice or the large file warning, and lists no pages until the file has been read

#### Scenario: A page is dragged in a tool with no controls of its own

- **WHEN** a visitor drags a page in a tool whose pages have no controls
- **THEN** nothing moves

#### Scenario: A screen reader user reads the pages

- **WHEN** a screen reader user moves through the list of pages
- **THEN** each item is read by its page number, and nothing is read for its thumbnail

#### Scenario: A keyboard user moves through the pages

- **WHEN** a visitor presses Tab through a list of pages with no controls of the tool's own
- **THEN** focus passes over the pages without stopping on any page or thumbnail

#### Scenario: The file is removed

- **WHEN** the visitor removes the file
- **THEN** its pages, thumbnails and the copy kept open to draw them are all forgotten, and the page returns to the file picker

### Requirement: Several results come as one zip

When a job gives more than one file, the files SHALL be joined into one zip off the page's own thread, and the result block SHALL show the zip's name, its true size and how many files it holds, with one Download button. Nothing SHALL download until the visitor presses it. (SPEC.md: Details that apply everywhere; Tool page anatomy, 6)

#### Scenario: A job gives four files

- **WHEN** a job on `report.pdf` gives four files
- **THEN** the result block shows `report-split.zip`, its size, and "4 files", and Download saves that one zip

#### Scenario: A job gives one file

- **WHEN** a job gives one file
- **THEN** that file is handed back as it is, with no zip

#### Scenario: Nothing is uploaded, and the requests do not depend on the file

- **WHEN** the no-upload test runs a tool that can give several files, on a file that gives one and on one that gives several
- **THEN** both runs request the same files, including the site's own zip script, by exact name, and no request carries file contents, the file name or a password

### Requirement: Very long lists of pages are shown in batches

A list of pages SHALL show at most 500 pages at first, then a button naming the next pages in real units, "Show pages 501 to 1,000", which shows up to 500 more each time. There SHALL be no limit on the number of pages a file may have. After a press, focus SHALL move to the first new page and the page SHALL announce how many pages are shown. (SPEC.md: Details that apply everywhere, "A 500-page file must not freeze the page"; Privacy, limits and security, "There is no fixed size limit")

#### Scenario: A 500-page file

- **WHEN** a file of 500 pages is listed
- **THEN** all 500 pages are shown and there is no button to show more

#### Scenario: A file with very many pages

- **WHEN** a file of 120,000 pages is listed
- **THEN** pages 1 to 500 are shown, followed by "Show pages 501 to 1,000", the page never blocks for more than 100 ms, and every page can still be reached

#### Scenario: More pages are shown with the keyboard

- **WHEN** a keyboard user presses "Show pages 501 to 1,000"
- **THEN** pages 501 to 1,000 appear, focus moves to page 501's first control, which sits where the button was, and "Showing 1,000 of 120,000 pages" is announced

#### Scenario: The last batch is short

- **WHEN** a 1,200-page file shows 1,000 pages
- **THEN** the button reads "Show pages 1,001 to 1,200"

### Requirement: Files of very many pages are warned about

A tool that works on pages SHALL show a notice when its file has more than 20,000 pages: "This file has more than 20,000 pages. The job may take a long time." The job SHALL still be allowed to run, with progress and Cancel. (SPEC.md: What we are building, rule 4, "Honest about limits"; the owner's decision of 13 Nov 2026)

#### Scenario: A file of 120,000 pages

- **WHEN** a file of 120,000 pages is listed in a tool that works on pages
- **THEN** the notice is shown, and the main button can still be used

#### Scenario: A file of 500 pages

- **WHEN** a file of 500 pages is listed
- **THEN** no such notice is shown

### Requirement: Pages that a tool lets move

When a tool lets the pages of one file move, each page SHALL have "Earlier" and "Later" buttons, named "Move page N earlier" and "Move page N later", no Remove, and mouse drag. The file's first "Earlier" and last "Later" SHALL be unavailable but focusable. A move SHALL be announced with the new place in the whole file, and focus SHALL stay on a usable move button. (SPEC.md: Details that apply everywhere, reordering; Tool page anatomy, 4)

#### Scenario: A page is moved with the keyboard

- **WHEN** a keyboard user presses "Move page 3 earlier" in a 12-page file
- **THEN** page 3 takes place 2, the status region says "Page 3 moved to place 2 of 12.", and focus stays on "Move page 3 earlier"

#### Scenario: The buttons at phone width

- **WHEN** the pages are shown at 360px, at 1280px, or with text at 200%
- **THEN** each page's two buttons are stacked, each as wide as the page's cell and at least 2.75rem tall, and nothing overflows sideways

#### Scenario: A page at the end of a batch

- **WHEN** a 900-page file shows its first 500 pages
- **THEN** the "Later" of the page at place 500 can be used, and pressing it shows the next batch with the page at place 501 and announces "of 900"

#### Scenario: A file list keeps its own moves

- **WHEN** a tool lists files, as Merge PDF does
- **THEN** each file still has "Move up", "Move down" and "Remove", as before

### Requirement: Pages that a tool lets turn

When a tool lets the pages of one file turn, each page SHALL have "Turn left" and "Turn right" buttons, stacked and named "Turn page N left" and "Turn page N right", and no Remove; its thumbnail SHALL be drawn turned within its slot, and its caption SHALL say how far it is turned from how it was. Focus SHALL stay on the button pressed. (SPEC.md: Tool page anatomy, 4; Works on a phone)

#### Scenario: A page is turned

- **WHEN** a keyboard user presses "Turn page 3 right"
- **THEN** page 3's thumbnail is drawn a quarter turned to the right within its slot, its caption reads "Page 3, turned right", the turn is announced, and focus stays on the button

#### Scenario: The buttons at phone width

- **WHEN** the pages are shown at 360px, at 1280px, or with text at 200%
- **THEN** each page's two buttons are stacked, each as wide as the page's cell and at least 2.75rem tall, and nothing overflows sideways

### Requirement: Options a tool needs

A tool with options SHALL show them once its file has been read, below the file and above the main button. A choice SHALL start at a value with which the main button works and be a group of radio buttons, one per line, named by a visible legend. A text or a new password SHALL start empty, as their own requirements say. Focus SHALL then move to the first option. What each option holds SHALL be kept and reset as the scenarios below say. (SPEC.md: Tool page anatomy, 4; Definition of done)

#### Scenario: A file is read in a tool with options

- **WHEN** a file has been read in a tool with one choice
- **THEN** the group is shown below the file with its starting value chosen, focus moves to that radio button, and pressing the main button without touching it gives a sensible result

#### Scenario: A keyboard user goes through the options

- **WHEN** a keyboard user is on the chosen radio button and presses the arrow keys, then Tab
- **THEN** the arrow keys change the choice within the group, and Tab leaves the group, which takes one Tab stop, for the next option, then the rest of the working area in page order and the main button

#### Scenario: A screen reader user reaches a group

- **WHEN** focus moves into a group of radio buttons with a screen reader running
- **THEN** the legend is read, then the button's label, its state and its place in the group, and nothing is announced twice

#### Scenario: How a group looks

- **WHEN** a group is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** it has no border of its own other than, at most, a 1px line in the colour for lines, no extra padding, a legend that looks like the other field labels, each radio button and its label a target at least 2.75rem tall, and nothing overflows sideways

#### Scenario: Cancel and Start again

- **WHEN** the visitor changes a choice, starts the job and presses Cancel, then later gets a result and presses "Start again"
- **THEN** after Cancel the choice is as the visitor left it, and after "Start again" the next file shows every option at its starting value

#### Scenario: Another file

- **WHEN** the visitor changes a choice, then picks another file with "Choose another file" while the file is listed
- **THEN** the new file shows the choice as the visitor left it; but when the only file is removed, including a damaged or password-protected file left out from its notice, the next file shows every option at its starting value

#### Scenario: A tool with no options

- **WHEN** a tool lists no options
- **THEN** its working area and where focus goes are as before

### Requirement: A text a tool needs

A text SHALL be a one-line field with a visible label and a hint read with it. It is the job's input, so it SHALL start empty and the main button SHALL wait while it holds no text, with the tool's sentence tied to it. Enter in the field while the main button waits SHALL have the status region say why, on every press. (SPEC.md: Tool page anatomy, 4 and 5; Definition of done)

#### Scenario: A file is read in a tool with a text

- **WHEN** a file has been read in a tool whose first option is a text
- **THEN** the empty field is shown below the file with its label and hint, focus moves to the field, and the main button waits with the tool's sentence shown under it and read with it

#### Scenario: Text is typed

- **WHEN** the visitor types " Draft copy " into the field
- **THEN** the sentence under the main button goes, the main button works, and the job is sent "Draft copy", trimmed at both ends

#### Scenario: Only spaces are typed

- **WHEN** the field holds only spaces
- **THEN** it counts as empty, and the main button still waits with the tool's sentence

#### Scenario: The text is too long

- **WHEN** the visitor types or pastes 63 characters into a field that takes 50
- **THEN** nothing typed is cut off, the field is marked invalid, and "This text has 63 characters. Use 50 or fewer." is shown between the label and the field, read with the field and tied to the main button, which does nothing when pressed

#### Scenario: A few Western characters the rule does not take

- **WHEN** the visitor types "Łódź" into a field whose rule is the standard fonts' characters
- **THEN** the field is marked invalid, and "Ł and ź cannot be used." is shown, with the rule left to the hint under the field, read with the field and tied to the main button, which does nothing when pressed

#### Scenario: Text in another script

- **WHEN** the visitor types "नमस्ते" or "مرحبا" into such a field
- **THEN** the field is marked invalid, and "Some characters cannot be used." is shown, with the rule left to the hint under the field, with no list of characters, tied to the main button; nothing is ever drawn as question marks

#### Scenario: Accented letters in composed or separate form

- **WHEN** the visitor types "Café", with the accent typed as its own mark after the "e"
- **THEN** it is taken as "Café", counted as four characters, and the main button works

#### Scenario: A phone keyboard is open

- **WHEN** the visitor types on a phone at 360px and the on-screen keyboard covers the lower half of the screen
- **THEN** a sentence about the text is shown above the field, where the keyboard does not cover it, and the keyboard's Enter key is labelled as "Go"

#### Scenario: A keyboard user uses the field

- **WHEN** a keyboard user is in the field and presses Tab, or presses Enter
- **THEN** Tab moves on to the next option, then the rest of the working area in page order and the main button; Enter does what pressing the main button does, so it starts the job only when the main button works, and while the button waits the status region says why on every press ("Type the watermark text first.", or the field's sentence); the Enter that confirms a word in an input method or a phone keyboard's suggestion does not press it

#### Scenario: A screen reader user reaches the field

- **WHEN** focus moves into the field with a screen reader running
- **THEN** the label is read, then that it is an edit field, its text, the hint, and, when something is wrong, that it is invalid and the sentence; the sentence is said once by the status region when it first appears or changes, and nothing is announced twice

#### Scenario: How the field looks

- **WHEN** the field is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** it has the site's field style, a label that looks like the other field labels, a height of at least 2.75rem, the sentence between the label and the field, bold in the text colour as a wrong password's is, the hint under the field, and nothing overflows sideways

#### Scenario: Cancel, Start again and another file

- **WHEN** the visitor types a text, starts the job and presses Cancel, or the job fails, or the visitor picks another file with "Choose another file" while listing; and later presses "Start again" or removes the only file
- **THEN** after Cancel, a failure or another file the text is as typed; after "Start again" or removing the only file the field is empty again

### Requirement: A typed text that cannot be used

Text that is too long, or has a character the tool's rule does not take, SHALL get one sentence tied to the field and to the main button, which stays focusable and does nothing. A sentence about refused characters SHALL say only which characters cannot be used, since the hint states the rule. (SPEC.md: Tool page anatomy, 4; What we are building, rule 4)

#### Scenario: A text with a problem

- **WHEN** the typed text is too long or has a character the tool's rule does not take
- **THEN** one sentence saying what is wrong is tied to the field and to the main button, which stays focusable, and a press does nothing

### Requirement: A text the engine refuses

When a tool's engine refuses the text it was sent, the page SHALL say "The text could not be used. Check it and try again.", or the tool's own words for its text, under the tool's heading for a failed job, and offer "Go back to your file" with the text as typed. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses a text

- **WHEN** a test entry's engine is sent a text it refuses
- **THEN** the page shows the failed heading and "The text could not be used. Check it and try again.", and "Go back to your file" lists the file with the text still in the field

### Requirement: Options shown for one choice

An option that names a condition SHALL be shown only while the earlier choice it names holds the value it names, after the options before it. While hidden it SHALL NOT hold the main button back and SHALL NOT be sent to the engine, and what it holds SHALL be kept for when it is shown again. Changing the choice SHALL NOT move focus. (SPEC.md: Tool page anatomy, 4; Scope notes, Sign PDF; Definition of done)

#### Scenario: The file is read

- **WHEN** a file has been read in a test entry whose first option is a choice of "a" or "b", starting at "a", followed by a text shown for "a" and a text shown for "b"
- **THEN** the choice and the text for "a" are shown, the text for "b" is not in the page, and only the text for "a" can hold the main button back

#### Scenario: The choice is changed

- **WHEN** the visitor types in the text for "a", then chooses "b" with the arrow keys
- **THEN** the text for "a" goes and the text for "b" appears after the choice, focus stays on the radio button for "b", Tab moves next to the text for "b", and the main button waits only for the text for "b"

#### Scenario: Switching back

- **WHEN** the visitor chooses "a" again
- **THEN** the text for "a" is shown as the visitor typed it

#### Scenario: What the engine is sent

- **WHEN** the job starts with "b" chosen
- **THEN** the engine is sent the choice and the text for "b" only, and nothing under the key of the text for "a"

#### Scenario: A screen reader user changes the choice

- **WHEN** a screen reader user moves through the radio buttons and chooses "b"
- **THEN** the radio button's label, state and place are read as for any choice, nothing else is announced, and the next Tab reaches the field now shown, read with its label and hint

#### Scenario: Start again and the last file removed

- **WHEN** the visitor has chosen "b" and typed in both texts, then presses "Start again", or removes the only file, and picks another file
- **THEN** once it is read the choice is at "a" again and both texts are empty

#### Scenario: A tool with no conditions

- **WHEN** a tool's options name no condition
- **THEN** every option is shown, held and sent as before

### Requirement: A drawing a tool needs

A drawing SHALL be a box the width of the column with a visible label, a hint and a Clear button, drawn on with a finger, mouse or pen without moving the page. It is the job's input, so it SHALL start empty and the main button SHALL wait while nothing is drawn, with the tool's sentence tied to it. It SHALL never be a tool's first option, and the tool's hint SHALL name a way to do the job without drawing. (SPEC.md: Scope notes, Sign PDF; Tool page anatomy, 4 and 5; Works on a phone)

#### Scenario: A drawing is shown

- **WHEN** a file has been read in a test entry whose options include a drawing
- **THEN** the drawing's label, an empty box, its hint and its Clear button are shown in registry order, and the main button waits with the tool's sentence under it and read with it

#### Scenario: Drawing with a mouse or a pen

- **WHEN** the visitor presses in the box, moves and lets go, twice
- **THEN** two lines show where the pointer went, in the text colour, the sentence under the main button goes, and the main button works

#### Scenario: Drawing with a finger on a phone

- **WHEN** the visitor draws in the box with a finger at 360px
- **THEN** the line follows the finger, the page does not scroll or zoom, no text is selected and no menu opens

#### Scenario: A second finger

- **WHEN** a second finger touches the box while the first is drawing
- **THEN** only the first finger draws

#### Scenario: Clear

- **WHEN** the visitor presses Clear
- **THEN** the box is empty, the status region says the drawing is cleared, and the main button waits again with the tool's sentence

#### Scenario: A full drawing

- **WHEN** a drawing reaches its most lines or points
- **THEN** it takes no more, what was drawn stays, and the status region says once that the drawing is full and to clear it to start again

#### Scenario: A keyboard user reaches the drawing

- **WHEN** a keyboard user presses Tab through the working area
- **THEN** the box takes no Tab stop, Clear does, and Clear is read with the drawing's hint, which names the tool's way to do the job without drawing

#### Scenario: A screen reader user reaches the drawing

- **WHEN** a screen reader user moves through the working area
- **THEN** the box is read as a picture named by the drawing's label and described by its hint, and Clear as a button with its words, described by the same hint

#### Scenario: How the drawing looks

- **WHEN** the drawing is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** the box is 5 wide to 2 tall, the column's width, with a 1px edge in the control colour and corners of 4px, lines stay sharp, and nothing overflows sideways

#### Scenario: The window changes size

- **WHEN** the window is resized or the phone is turned after something is drawn
- **THEN** the drawing is shown again whole, at the new size, in the same place in the box

#### Scenario: Cancel, Start again and another file

- **WHEN** the visitor draws, starts the job and presses Cancel, or the job fails, or the visitor picks another file while listing; and later presses "Start again" or removes the only file
- **THEN** after Cancel, a failure or another file the drawing is as it was; after "Start again" or removing the only file the box is empty

#### Scenario: Drawing never blocks the page

- **WHEN** the visitor draws quickly on a phone whose processor is slowed four times
- **THEN** no task blocks the page for more than 100 ms

### Requirement: A drawing the engine refuses

When a tool's engine refuses the drawing it was sent, the page SHALL say "The drawing could not be used. Clear it and draw again.", or the tool's own words, under the tool's heading for a failed job, and offer "Go back to your file" with the drawing kept. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses a drawing

- **WHEN** a test entry's engine is sent a drawing it refuses
- **THEN** the page shows the failed heading and "The drawing could not be used. Clear it and draw again.", and "Go back to your file" lists the file with the drawing still in the box

### Requirement: A picture a tool needs

A picture SHALL be a field with a label, a button to choose one picture of the tool's types, and a hint. A chosen picture SHALL be named with its size, not shown. The main button SHALL wait until one is read. A wrong, damaged or unreadable picture SHALL get one sentence naming it and what to do, tied to the field and the main button; a large one, a notice, and still be used. (SPEC.md: Scope notes, Sign PDF; Tool page anatomy, 4 and 5; States every tool handles; Look and feel)

#### Scenario: The field is shown

- **WHEN** a file has been read in a test entry whose options include a picture
- **THEN** the picture's label, a "Choose a picture" button and its hint are shown in registry order, and the main button waits with the tool's sentence under it and read with it

#### Scenario: A picture is chosen

- **WHEN** the visitor chooses `signature.png`, 120 KB, and it is read
- **THEN** a line reads "signature.png, 120 KB.", the button reads "Choose another picture", the status region says "signature.png, 120 KB.", no picture is shown, and the main button works

#### Scenario: Not a picture of the tool's types

- **WHEN** the visitor chooses `notes.txt` renamed `notes.png`, with or without a picture chosen before
- **THEN** no picture is chosen, any earlier one is forgotten, and "notes.png is not a JPG or PNG picture, so it was not used. No picture is chosen." is shown between the label and the button, read with the button and tied to the main button, which does nothing when pressed, and the button reads "Choose a picture" again

#### Scenario: A damaged picture

- **WHEN** the visitor chooses a PNG whose data is cut short
- **THEN** "broken.png is damaged and cannot be read. Choose another picture." is shown by the field and tied to the main button

#### Scenario: A picture saved in a way the tool cannot read

- **WHEN** the visitor chooses a JPG with arithmetic coding
- **THEN** "arithmetic.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy." is shown by the field and tied to the main button

#### Scenario: A very large picture

- **WHEN** the visitor chooses `photo.jpg`, 12.4 MB and 24 million pixels, in a tool whose notice sizes are 8 MB and 16 million pixels
- **THEN** it is read and used, its line reads "photo.jpg, 12.4 MB.", a notice says "photo.jpg is 12.4 MB, with 24 million pixels." and "A picture this large makes the new file larger, and a phone may run out of memory. Crop it to the signature, or save a smaller copy. You can still go ahead.", the notice is tied to the main button, and the main button works

#### Scenario: The worker is ended while a picture is read

- **WHEN** the worker is ended while a picture is being read, because a thumbnail ran out of time
- **THEN** the picture is read again while it is still chosen and the files are listed, and never stays "Getting ready"

#### Scenario: The job ends while a hidden picture is being read

- **WHEN** a picture hidden by a choice is still being read when the job starts, and the job's end cancels the read
- **THEN** it is not read again during the job or on its result, and no worker is started for it

#### Scenario: Cancel while a hidden picture is being read

- **WHEN** a picture hidden by a choice is still being read when the visitor starts the job and presses Cancel
- **THEN** the file is listed again and the picture is read again, so it never stays "Getting ready" and thumbnails are not held back

#### Scenario: A picture is picked again while the last is still being read

- **WHEN** the visitor picks another picture while the last one is still being read
- **THEN** the worker reading the last one is ended, the new one is read on a fresh worker, and the last one is never read again

#### Scenario: Another picture

- **WHEN** the visitor chooses another picture after one was read
- **THEN** the new one takes its place, and the old one is forgotten

#### Scenario: A keyboard user chooses a picture

- **WHEN** a keyboard user tabs to the button and presses Enter or Space
- **THEN** the system's file chooser opens, the chosen picture is named in the line, and focus stays on the button

#### Scenario: A screen reader user reaches the field

- **WHEN** a screen reader user reaches the button
- **THEN** its words are read, then the field's label, the line naming the picture if one is chosen, the sentence about a problem if there is one, and the hint, and nothing is announced twice

#### Scenario: How the field looks

- **WHEN** the field is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** the label looks like the other field labels, the button has the site's secondary style, the sentence is bold in the text colour between the label and the button, a long file name wraps, and nothing overflows sideways

#### Scenario: Cancel, Start again and another file

- **WHEN** the visitor chooses a picture, starts the job and presses Cancel, or the job fails, or the visitor picks another PDF while listing; and later presses "Start again" or removes the only file
- **THEN** after Cancel, a failure or another PDF the picture is still chosen; after "Start again" or removing the only file no picture is chosen and its bytes are forgotten

### Requirement: A picture too large for the file

When a tool's engine finds that the chosen picture alone would make the new file pass its size budget, the page SHALL say "photo.jpg (24.6 MB) is too large to place on these pages. Crop it to the signature, or save a smaller copy.", with the picture's name and size and the tool's own step where it gives one, under the failed heading, and offer "Go back to your file". (SPEC.md: States every tool handles, Too large and Failed)

#### Scenario: The engine finds the picture too large

- **WHEN** a test entry's engine throws the picture-too-large error for a chosen `photo.jpg` of 24.6 MB
- **THEN** the page shows the failed heading and that sentence, and "Go back to your file" lists the file with the picture still chosen

### Requirement: A picture the engine refuses

When a tool's engine refuses the picture it was sent, the page SHALL say "The picture could not be used. Choose another picture.", or the tool's own words, under the tool's heading for a failed job, and offer "Go back to your file" with the picture still chosen. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses a picture

- **WHEN** a test entry's engine is sent a picture it refuses
- **THEN** the page shows the failed heading and "The picture could not be used. Choose another picture.", and "Go back to your file" lists the file with the picture still named in its line

### Requirement: A new password a tool needs

A new password SHALL be two hidden labelled fields, one under the other: the password, then the same again. The tool's hint SHALL sit under the first and a shared note on where the password goes under the second; both SHALL be read with the first. Both SHALL start empty, and the main button SHALL wait until both hold the same password the tool's rule takes. (SPEC.md: Tool page anatomy, 4 and 5; States every tool handles, Password needed; Definition of done)

#### Scenario: A file is read in a tool with a new password

- **WHEN** a file has been read in a tool whose first option is a new password
- **THEN** both empty fields are shown below the file with their labels, the hint under the first and the shared note under the second, focus moves to the first field, and the main button waits with the tool's first sentence ("Type a password first.") shown under it and read with it

#### Scenario: The password is typed in the first field only

- **WHEN** the visitor types a password the rule takes in the first field and nothing in the second
- **THEN** the main button still waits, with the tool's second sentence ("Type the password again to check it.") under it and read with it

#### Scenario: The second field is being typed

- **WHEN** the second field holds the start of the first field's password, but not all of it
- **THEN** no sentence is shown by either field, the second field is not marked invalid, and the main button waits with the tool's second sentence

#### Scenario: Both fields hold the same password

- **WHEN** both fields hold "open  Sesame-9", with two spaces inside
- **THEN** the sentence under the main button goes, the main button works, and the job is sent "open  Sesame-9" exactly as typed, and nothing from the second field

#### Scenario: A space first

- **WHEN** the first field holds " open sesame"
- **THEN** the first field is marked invalid at once, "A password cannot start or end with a space." is shown between its label and the field, read with it and tied to the main button, which does nothing when pressed

#### Scenario: A space last

- **WHEN** the first field holds "open sesame " and focus is still in it
- **THEN** no sentence is shown by the field and nothing is announced, and the main button waits with the tool's second sentence ("Type the password again to check it.") under it; once focus leaves the first field, or Enter is pressed, or the main button is pressed, the field is marked invalid and "A password cannot start or end with a space." is shown between its label and the field, tied to the main button

#### Scenario: Typing a password with a space inside, one key at a time

- **WHEN** the visitor types "open sesame" into the first field one key at a time, passing through "open "
- **THEN** no sentence is shown by either field at any point, the field is never marked invalid, and the status region announces nothing

#### Scenario: The two passwords differ

- **WHEN** the second field holds something that is not the start of the first field's password, or is longer than it
- **THEN** the second field is marked invalid, "The two passwords are not the same. Type the password again in this box." is shown between its label and the field, read with it and tied to the main button, which stays focusable and does nothing when pressed

#### Scenario: Characters the rule does not take

- **WHEN** the visitor types "café", "पासवर्ड", a tab, a no-break space or "£" into the first field of a field whose rule is printable ASCII
- **THEN** the first field is marked invalid and "Some characters cannot be used. Use only the characters listed under the box." is shown between its label and the field, naming no character, read with the field and tied to the main button, which does nothing when pressed; the hint under the field says which characters can be used

#### Scenario: The password is too long

- **WHEN** the visitor types or pastes 130 characters into the first field of a field that takes 127
- **THEN** nothing typed is cut off, the first field is marked invalid, and "This password is too long. Use 127 characters or fewer." is shown between its label and the field, tied to the main button, which does nothing when pressed; the sentence does not say how many characters were typed

#### Scenario: A phone keyboard is open

- **WHEN** the visitor types on a phone at 360px and the on-screen keyboard covers the lower half of the screen
- **THEN** a sentence about either field is shown above that field, where the keyboard does not cover it, the keyboard's Enter key is labelled as "Next" in the first field and "Go" in the second, the second field's label starts close under the first field (within about 200px at 360px wide), and the fields stay hidden, so the keyboard offers no corrections, suggestions or capitals

#### Scenario: A keyboard user uses the fields

- **WHEN** a keyboard user is in the first field and presses Tab, or presses Enter in either field
- **THEN** Tab moves to the second field, then to the next option, then the rest of the working area in page order and the main button; Enter in the first field moves focus to the second field once the first holds a password the rule takes, and otherwise shows the first field's sentence or has the status region say the sentence that holds the main button, on every press; Enter in the second field does what pressing the main button does, so it starts the job only when the main button works, and while the button waits the status region says why on every press, in the words of the sentence that holds it; the Enter that confirms a word in an input method does neither

#### Scenario: A screen reader user reaches the fields

- **WHEN** focus moves into the first field, then the second, with a screen reader running
- **THEN** the first is read with its label, as a password field, then the hint and the shared note (the note, though shown under the second field, is part of the first field's description), and, when something is wrong with it, that it is invalid and the sentence; the second with its label, as a password field, and, when the two differ, that it is invalid and its sentence; a sentence is said once by the status region when it first appears or changes kind, never holds the password, and nothing is announced twice

#### Scenario: How the fields look

- **WHEN** the fields are shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** each has the site's field style, a label that looks like the other field labels and a height of at least 2.75rem, a sentence sits between its field's label and the field, bold in the text colour as a wrong password's is, the hint sits under the first field and the note under the second, and nothing overflows sideways

#### Scenario: The note under the first field

- **WHEN** a new password's fields are drawn
- **THEN** the note is no longer under the first field but its own paragraph under the second, still read with the first field, and it reads, in draft words for the owner, "The password stays in your browser. This site does not send it anywhere. Your browser may offer to save it or to suggest one. A saved password is kept by your browser and may be copied to your browser account."; it never claims the password goes nowhere at all

#### Scenario: Cancel, a failure and another file

- **WHEN** the visitor types the password in both fields, starts the job and presses Cancel, or the job fails and the visitor presses "Go back to your file", or the visitor picks another file with "Choose another file" while listing
- **THEN** both fields hold what was typed, and the main button works without typing it again

#### Scenario: The password is forgotten

- **WHEN** a job with the password finishes, or the visitor presses "Start again", removes the only file, or leaves the page
- **THEN** the page holds the password no longer, and the next file read shows both fields empty

#### Scenario: A new password shown for one choice

- **WHEN** a test entry shows a new password only while an earlier choice holds one value, and the visitor types it, then changes the choice
- **THEN** the fields go, the password is not sent and does not hold the main button, and changing the choice back shows both fields as typed

### Requirement: A new password is used as typed and never said back

A new password SHALL be sent exactly as typed: never trimmed, composed or cut. No sentence or status message on the page SHALL hold the password, a part of it, a refused character or its length. (SPEC.md: What we are building, rule 4; Privacy, limits and security, Browser tools)

#### Scenario: What is sent

- **WHEN** both fields hold "Open  Sesame-9 ", with two spaces inside and one at the end
- **THEN** the job is not started, because of the space at the end; and once both hold "Open  Sesame-9", the job is sent "Open  Sesame-9", byte for byte

#### Scenario: A sentence about a password

- **WHEN** any sentence about a new password is shown or said, for refused characters, a space at an end, a password too long, two passwords that differ, or a password the engine refused
- **THEN** it is one of the fixed sentences, naming no character and no number of characters typed

### Requirement: A new password the engine refuses

When a tool's engine refuses the new password it was sent, the page SHALL say "The password could not be used. Go back to your file and type it again.", or the tool's own words for its password, under the tool's heading for a failed job, and offer "Go back to your file" with both fields as typed. The sentence SHALL NOT hold the password. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses a password

- **WHEN** a test entry's engine is sent a new password it refuses
- **THEN** the page shows the failed heading and "The password could not be used. Go back to your file and type it again.", and "Go back to your file" lists the file with both fields as typed

### Requirement: A tool page links to its group

Below its related tools, every tool page SHALL show one text link to its group's hub page, worded "All tools in" and the group name, in the served HTML. It is part of the text below the tool and adds no new part. (SPEC.md: Tool page anatomy, 7; SEO, Site-wide; SEO, Every tool page, Structured data)

#### Scenario: A tool page is fetched

- **WHEN** `/merge-pdf` is fetched and no script is run
- **THEN** after its related tools it holds a link "All tools in Organise pages" to the "Organise pages" hub page, and the link matches the middle step of its breadcrumb

#### Scenario: Keyboard and screen reader

- **WHEN** a visitor tabs past the related tools
- **THEN** the hub link takes focus next with a visible outline, is at least 44px tall, and a screen reader reads its words as they are shown

#### Scenario: A phone-sized screen

- **WHEN** a tool page is shown 360px wide
- **THEN** the link wraps within the column and nothing scrolls sideways

### Requirement: A target size a page sets

A tool whose pages each set a target size SHALL take the target's bytes and label from `src/widget/option-values.ts`, never from words typed in the registry, and its words SHALL be written once, as plain functions. When a picked file's size is at or under the target, the main button SHALL be unavailable with a sentence tied to it that names the file, decided at the pick, and no password SHALL be asked for that file. (SPEC.md: Tool page anatomy, 5; What we are building, rule 4)

#### Scenario: A file already under the target

- **WHEN** a file of 84 KB is listed on a page whose target is 200 KB
- **THEN** the main button is unavailable, described by "<name> is already 200 KB or smaller, so there is nothing to do here. You can use it as it is.", and the sentence is announced with the status line

#### Scenario: A file name with markup

- **WHEN** a file named `<b>x</b>.pdf` is held as already under the target
- **THEN** the sentence shows the name as text

### Requirement: A result measured against the page's target

A result at or under the page's target SHALL say so in its heading. A result over it SHALL say so in its heading and in a sentence naming its size and the target, then the tool's advice, and SHALL still offer Download. (SPEC.md: Tool page anatomy, 6)

#### Scenario: A result under the target

- **WHEN** a job on a 200 KB page gives a file of 184 KB
- **THEN** the result heading is "Your file is now 200 KB or smaller", followed by the shared "was" line

#### Scenario: A result over the target

- **WHEN** a job on a 200 KB page gives a file of 312 KB
- **THEN** the heading is "Your file is still over 200 KB", then "The smallest file this tool could make is 312 KB, which is over 200 KB.", the tool's advice, and Download

### Requirement: One byte rule for sizes over a target

A size over the target SHALL be shown in bytes, with a thousands separator, whenever the size the shared format shows, taken back to bytes in 1024s, is at most the label in 1024s. The over-target sentence and the "was" line SHALL use the same form. (SPEC.md: Details that apply everywhere)

#### Scenario: Sizes that would read the same

- **WHEN** a job on a 200 KB page gives a file of 203,000 bytes
- **THEN** the sentence and the "was" line both name "203,000 bytes", never "198 KB"

#### Scenario: The byte rule's edges

- **WHEN** the rule is given 1,000,001, 1,040,000, 1,048,576, 1,101,000 and 1,101,004 bytes against 1 MB, 2,050,000 against 2 MB, and 102,400 and 102,911 against 100 KB
- **THEN** each is shown in bytes; 1,101,005 and 1,110,000 against 1 MB show "1.1 MB", 2,150,000 against 2 MB shows "2.1 MB", and 102,912 against 100 KB shows "101 KB"

#### Scenario: Keyboard and screen reader

- **WHEN** a keyboard or screen reader user meets the held main button or the over-target result
- **THEN** the button is reachable and announced as unavailable with its sentence, and focus moves to the result heading, which is announced with its sentence

### Requirement: Form fields are listed once the file is read

A tool whose engine reads a file's form fields SHALL list them once the file has been read, after the file's row and its large-file notices and above the main button. The list SHALL open with a heading in the tool's words that takes focus. The fields SHALL be grouped under one heading for each page, in the order the engine gives. (SPEC.md: Tool page anatomy, 4; CLAUDE.md: Owner decisions, 1 Dec 2026, "A plain list")

#### Scenario: A form has been read

- **WHEN** a test entry whose engine declares form fields is given a ready outcome with a text box, a check box, a radio group and a drop-down on page 1 and a text box on page 2
- **THEN** the list shows the tool's heading, the character note (shown because a standard-font text box is listed; a list whose only text boxes take plain letters has none), "Page 1" with those four controls in order, then "Page 2" with its text box, each holding the file's current value, and focus moves to the list heading

### Requirement: Each form field is an ordinary control

Each field SHALL show what the file holds now: a text box as a one-line text field, a check box as a check box, a radio group as radio buttons in a group named by the field, and a drop-down as a native drop-down. A field left as it is SHALL be shown as text with its reason, not as a control. Every control SHALL fit the column at 360px. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices"; SPEC.md: What we are building, rules 4 and 5; Look and feel)

#### Scenario: A text box

- **WHEN** a text box with the label "Name", the limit 9 and the standard-font rule is drawn
- **THEN** it is a one-line text field labelled "Name", with the hint "Up to 9 characters." tied to it; a field with the limit 1 says "Up to 1 character."

#### Scenario: A text box that takes plain letters only

- **WHEN** a text box's rule is the plain-ASCII rule, or the plain-ASCII rule without quote marks
- **THEN** its hint is followed by the tool's sentence for that rule, and an answer holding "é" is refused beside the field

#### Scenario: Quote marks and long dashes in a plain-letter box

- **WHEN** the visitor types "Don’t – “now”" into a plain-ASCII text box
- **THEN** the field says "Curly quote marks and long dashes cannot be used. Type straight ones.", with no other advice

#### Scenario: Apostrophes in a box without quote marks

- **WHEN** the visitor types "O'Brien" or "O’Brien" into a plain-ASCII text box without quote marks
- **THEN** the field says "Apostrophes cannot be used in this field.", with no other advice; an answer holding both an apostrophe and a long dash gets both sentences, apostrophes first; and the tool's sentence for that rule names apostrophes and the backtick in words

#### Scenario: A radio group

- **WHEN** a radio group labelled "Size" with the choices "Small" and "Large", "Small" chosen, is drawn
- **THEN** it is a group named "Size" holding two radio buttons, "Small" (chosen) and "Large", which takes one Tab stop and is moved through with the arrow keys; its buttons share a page-local name made from the widget id and the field number, and each button's value is its choice number

#### Scenario: A drop-down

- **WHEN** a drop-down with three choices and none chosen is drawn at 360px
- **THEN** it is a native drop-down as wide as the column and at least 44px tall, its first item is the tool's "No choice" and is shown chosen, choosing it again counts as unchanged, and a choice 200 characters long causes no sideways scroll

#### Scenario: A required field and a field on several pages

- **WHEN** a field is required and also appears on pages 3 and 5
- **THEN** its label ends with "(required)", the main button does not wait for it, and "Also on pages 3 and 5" is shown and read with its control; a field whose engine says it appears on more pages than are listed ends "and more"

#### Scenario: A field left as it is

- **WHEN** a field is left as it is with the reason "signature"
- **THEN** its label and the tool's sentence for that reason are shown as secondary text, with no control and no Tab stop

#### Scenario: How the list looks

- **WHEN** the list is shown at 360px and 1280px, in dark mode and with text at 200%
- **THEN** every control and its label is a target at least 44px tall, text fields and drop-downs have the site's control edge and corners of 4px, a left field reads as secondary text, and nothing scrolls sideways

### Requirement: Long forms are shown in batches

At most 200 fields SHALL be shown at first, with a button naming how many more it adds, which moves focus to the first field it added. Each batch SHALL be drawn over several frames, paced by time: about 8 ms of the page's own work a frame, at least one row a frame, the button shown once the batch is drawn. Typing in one field SHALL draw only that field again. (SPEC.md: What we are building, rule 5; Definition of done, Each tool, 100 ms)

#### Scenario: A long form

- **WHEN** a form of 2,000 fields has been read
- **THEN** 200 fields are shown, then the button "Show the next 200 fields"; pressing it shows 200 more, moves focus to the first field it added, says "Showing 400 of 2,000 fields", and a page whose fields run past a batch keeps one heading; typing in one field draws only that field again

#### Scenario: Rows over several frames

- **WHEN** a batch of 200 fields is shown at CPU ×4 (Fill a form's task 6.3)
- **THEN** its rows appear over several frames, as many a frame as about 8 ms of the page's own work allows and at least one (heavy rows one or two, ordinary rows many), focus moves to the first added field once it is drawn, "Showing N of M fields" is said once the batch is complete, and no task of the page's own code takes more than 100 ms

### Requirement: Keyboard and screen reader in a form list

The list SHALL work with a keyboard alone and with a screen reader. Enter in a text box SHALL move to the next control and never start the job. (SPEC.md: Definition of done, Each tool)

#### Scenario: Enter in a text box

- **WHEN** a keyboard user presses Enter in a text box
- **THEN** focus moves to the next field that can be filled: "Show the next 200 fields" after the last field shown while more remain, else the main button. The job never starts from Enter in a text box, and an Enter that confirms a word being composed is left alone

#### Scenario: A screen reader user reads the list

- **WHEN** a screen reader user moves through the list
- **THEN** the list heading and each page heading are read as headings, each control with its label, its hint and its "Also on" words, each radio group with its name, each left field's reason as text, and a refused answer's sentence with its field

#### Scenario: The controls' markup

- **WHEN** the list is drawn
- **THEN** no text field, check box or drop-down has a `name`; each radio group's buttons share only a name of the form `<widget id>-f<field number>`; no control sits in a form; every control has `autocomplete="off"`; text fields have `spellcheck="false"`, `enterkeyhint="next"`, no `maxlength` and no `value` attribute, even when they show the file's value or an answer; and no control has `required` or `aria-required`

### Requirement: Form answers are kept and cleared

The visitor's answers SHALL be kept through Cancel, a failure, "Go back to your file" and after the result, and cleared by "Start again", by removing or replacing the file, and by a new reading of it. (SPEC.md: Privacy, limits and security, Browser tools; Tool page anatomy, 6)

#### Scenario: Cancel, a failure and the result keep the answers

- **WHEN** the visitor changes answers, starts the job and presses Cancel, or the job fails and the visitor presses "Go back to your file"
- **THEN** the list shows the answers as the visitor left them, focus stays where the widget put it, and the main button can be used

#### Scenario: Answers are cleared

- **WHEN** the visitor presses "Start again", removes the file, chooses another file, or the file is read again
- **THEN** no answer is held, and the next form shows what its own file holds

### Requirement: The main button waits for a form's answers

In a tool that lists form fields, the main button SHALL wait while every field is left as it is, while a changed answer has a problem, or while no answer is changed, with one sentence tied to it, in that order. A text answer SHALL take only its field's characters, on one line, up to its limit, and MAY be empty. (SPEC.md: Tool page anatomy, 5; CLAUDE.md: Owner decisions, 1 Dec 2026, "Western European only" and "English characters only"; Questions waiting for the owner, "Waiting main buttons")

#### Scenario: Nothing changed yet

- **WHEN** a form has been read and no answer has been changed
- **THEN** the main button cannot be used, and the tool's "Change at least one field first." is tied to it

#### Scenario: Nothing can be filled

- **WHEN** every listed field is left as it is
- **THEN** the main button cannot be used, and the tool's "None of these fields can be filled here." is tied to it

#### Scenario: Other letters are typed

- **WHEN** the visitor types "नमस्ते" into a standard-font text box labelled "Email address" on page 2, the first field with a problem
- **THEN** the field says "Some characters cannot be used." followed by the tool's character advice, "“Email address” on page 2 needs a change." is tied to the main button, and the status line says the field's sentence once, not again for each further character of the same kind of problem in that field

#### Scenario: Named letters

- **WHEN** the visitor types "Łódź" into a standard-font text box
- **THEN** the field says "Ł and ź cannot be used." followed by the tool's character advice

#### Scenario: Too long

- **WHEN** the visitor types 10 characters into a text box with the limit 9
- **THEN** the field says "This answer has 10 characters. Use 9 or fewer.", the main button waits, the status line says it once, and typing an eleventh character changes the field's sentence but is not said again

#### Scenario: A current value in another script

- **WHEN** a text box already holds a value the field's rule does not take, and the visitor does not change it
- **THEN** it is shown holding that value, it has no problem, and it does not count as changed

#### Scenario: A changed answer, changed back

- **WHEN** the visitor ticks a check box, then unticks it
- **THEN** the main button can be used after the tick and waits again after the untick

#### Scenario: An emptied text box

- **WHEN** the visitor empties a text box that held "Old"
- **THEN** the answer counts as changed and has no problem, and the main button can be used

### Requirement: A file with no form fields

In a tool that lists form fields, a file the engine reads with no field to list SHALL be shown as having none, in the tool's words, with "Choose another file", and the main button SHALL be shown but wait. (SPEC.md: States every tool handles; What we are building, rule 4)

#### Scenario: No fields

- **WHEN** a test entry is given a ready outcome with no fields for `text.pdf`
- **THEN** the row shows the file, a notice says "text.pdf" followed by the tool's no-fields heading, with its advice and "Choose another file", focus moves to the notice's heading, no list heading is shown, and the main button waits, described by the notice

#### Scenario: Choose another file

- **WHEN** the visitor presses "Choose another file" in that notice
- **THEN** the file is removed and the picker is shown again

### Requirement: A form tool turns a file away for a named reason

A tool that lists form fields MAY turn a file away for one of three reasons: a form made with XFA alone, more fields than it can list, or parts too large to check. Each SHALL show the file's name with the tool's turned-away heading, the tool's advice for that reason, and "Choose another file". (SPEC.md: States every tool handles, Unsupported; What we are building, rule 4)

#### Scenario: Each reason in its own words

- **WHEN** a test entry is given a turned-away outcome for each of the three reasons in turn
- **THEN** each notice shows the name and the tool's `unsupportedHeading`, then that reason's own advice, then "Choose another file", and the main button is not shown

### Requirement: An answer the engine refuses

When an engine refuses a job's answers before it writes anything, the page SHALL show "An answer could not be used. Go back to your file and check the fields." with "Go back to your file", and the answers SHALL be kept. (SPEC.md: States every tool handles, Failed)

#### Scenario: The engine refuses the answers

- **WHEN** a job ends with the refused-answer failure
- **THEN** that sentence is shown with "Go back to your file", and pressing it shows the list with the answers as they were

### Requirement: A placement a tool needs

Once the file is read, a placement SHALL show a preview of one page with its items as boxes, a way to choose the page, and typed fields for the chosen item. An item SHALL be placeable by dragging, by a tap or click, by the arrow keys and by typing, each enough alone, with every place said in words. It SHALL start empty, and the main button SHALL wait until the place shown can be sent. (SPEC.md: Scope notes, Edit PDF and Sign PDF; Tool page anatomy, 4 and 5; Works on a phone; Definition of done)

#### Scenario: A placement is shown

- **WHEN** a file has been read in a test entry whose options include a placement
- **THEN** the placement is a group named by its label, and its label, its hint, "Page 1 of N" with a page field and Previous and Next buttons, the preview of page 1, a line saying nothing is placed yet and the add button are shown in that order, focus moves to the add button, and the main button waits with the tool's sentence under it and read with it

#### Scenario: Adding an item

- **WHEN** the visitor presses the add button
- **THEN** a box of the tool's starting size appears in the middle of the shown page, is chosen and takes focus, its name saying where it is with nothing more said by the status region, its fields show its place and size in millimetres, the sentence under the main button goes, and the main button works

#### Scenario: A second item on the same page

- **WHEN** the visitor presses the add button again on a page that already has an item
- **THEN** the new box appears 10 mm down and right of the last one added on that page, held inside the page, never exactly on top of it, and both can be pressed with a finger

#### Scenario: A small box on a larger one

- **WHEN** a smaller box lies inside a larger one
- **THEN** the smaller box is drawn above the larger one, the chosen box above all, so each can be pressed with a finger, while the order boxes are reached by Tab stays page order, then the order added

#### Scenario: Dragging with a mouse or a pen

- **WHEN** the visitor presses on a box, moves and lets go
- **THEN** the box follows the pointer, stays wholly inside the page, its fields show the new place, and the status region says the new place once, after the pointer is let go

#### Scenario: Dragging with a finger on a phone

- **WHEN** the visitor drags a box with one finger at 360px
- **THEN** the box follows the finger, the page does not scroll, no text is selected and no menu opens

#### Scenario: Scrolling and zooming past the preview

- **WHEN** the visitor swipes one finger on the preview outside every box, or pinches with two fingers anywhere on it
- **THEN** the page scrolls or zooms as the browser does elsewhere, and no box moves

#### Scenario: A second finger during a drag

- **WHEN** a second finger touches the preview while the first is dragging a box
- **THEN** the box goes back to where the drag began and only the browser's own zoom acts on the two fingers

#### Scenario: Tap or click to place

- **WHEN** a box is chosen and the visitor taps or clicks on the page outside it, without dragging
- **THEN** the box moves so its middle is where the page was tapped, held inside the page, and the status region says the new place once; with no box chosen nothing is added or moved; and a touch that only stops the page scrolling moves nothing

#### Scenario: Changing the size with the handle

- **WHEN** the visitor drags the chosen box's corner handle
- **THEN** the box's width and height change from its top-left corner, never below the tool's smallest side and never past the page's edges, keeping its shape when the tool's rule asks, and its fields show the new size

#### Scenario: The handle on a small box

- **WHEN** the chosen box measures less than 44 CSS pixels on a side on screen
- **THEN** the handle's target is still 44 by 44 CSS pixels, placed outside the box's corner, and pressing the box's middle still moves the box

#### Scenario: A box at the page's corner on a phone

- **WHEN** a box sits flush with the bottom-right corner of the page at 360px
- **THEN** the handle's whole 44 by 44 target, the box's outer line and its focus ring stay inside the preview's frame, moved inward where needed, and nothing scrolls sideways

#### Scenario: Moving with the keyboard

- **WHEN** a keyboard user presses Tab to a box and presses an arrow key, then Shift with an arrow key
- **THEN** the box moves 1 mm, then 10 mm, that way, stops at the page's edge, the page does not scroll, and the status region says the new place once the keys have stopped for half a second, saying when the box is at an edge; the box's name is not changed while it holds focus, so the place is read once, and is brought up to date when focus leaves it

#### Scenario: Typing the place and size

- **WHEN** the visitor types a distance from the left edge, from the top edge, a width or a height in millimetres, with a point or a comma, and presses Enter or leaves the field
- **THEN** the box moves or changes size to match, the field shows the value to one decimal, and Enter only takes the value and never starts the job

#### Scenario: A typed value that does not fit

- **WHEN** a typed value is not a number, would put the box past the page's edge, or is below the smallest side
- **THEN** the box does not move, the field keeps what was typed, a sentence tied to the field names the range that fits, such as "Use a number from 0 to 160.0.", and the main button waits with that sentence tied to it until the value is fixed or another item or page is chosen

#### Scenario: Choosing another page

- **WHEN** the visitor presses Next page, Previous page, or types a page number and presses Enter
- **THEN** that page's preview is shown with its own items, the page line says "Page 4 of N" and the status region says it once, the chosen item becomes the first item added on that page or none, a number outside 1 to N leaves the page as it was with a sentence tied to the field naming the range, the page field is read with its total, and Previous on page 1 and Next on page N are marked as unavailable without losing focus

#### Scenario: A file of very many pages

- **WHEN** the file has 120,000 pages, or is larger than 100 MB
- **THEN** choosing a page, previewing it and placing an item on it, the last page included, take the same steps as on a short file, and nothing lists every page

#### Scenario: Several items

- **WHEN** the visitor adds items up to the tool's most, chooses one by pressing or focusing it, and presses the remove button
- **THEN** the add button is marked as unavailable at the most with a sentence saying so, only the chosen item has a handle and fields under a legend naming it ("Box 2 on page 3"), the remove button names the chosen item ("Remove box 2") and takes it away, focus moves to the next box on the page, else the previous one, else the add button, the line says how many items are on this page and in all with the tool's words for one and several, and with no item on the shown page chosen the fields and the remove button are not shown

#### Scenario: Removing the last item

- **WHEN** the visitor removes the only item
- **THEN** focus moves to the add button, the status region says the item is removed, and the main button waits again with the tool's sentence

#### Scenario: A screen reader user reaches the placement

- **WHEN** a screen reader user moves through the working area
- **THEN** the preview is read as a picture named "Page 3 of N", each box as a button named by its item, page and place ("Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall"), the handle is not reached separately, the placement is heard as a group named by its label, and the typed fields, add and remove buttons and page controls are ordinary labelled controls, each at least 44 CSS pixels tall

#### Scenario: How the placement looks

- **WHEN** the placement is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** the preview is the column's width and the page's shape, no taller than three quarters of the window, each box has a white outer and a near-black inner line in the same fixed colours in light and dark mode, so it shows on any page, its focus ring is drawn in the same two colours, the chosen box has a thicker line and its handle, corners are 4px at most, there is no shadow, hover lift, transition or animation, and nothing overflows sideways

#### Scenario: The window changes size

- **WHEN** the window is resized or the phone is turned with items placed
- **THEN** every box stays at the same place on the page, and the preview is drawn again at the new size once its width has changed by more than a quarter

#### Scenario: Cancel, a failure, another reading and Start again

- **WHEN** the visitor places items, starts the job and presses Cancel, or the job fails, or the visitor presses "Go back to your file"; and later presses "Start again", removes or replaces the file
- **THEN** after Cancel, a failure or "Go back to your file" the items are where they were; after "Start again", removing or replacing the file no item is placed

#### Scenario: Placing never blocks the page

- **WHEN** the visitor drags a box for two seconds on a phone whose processor is slowed four times
- **THEN** none of the page's own tasks blocks it for more than 100 ms, and the widget is told once, when the drag ends

### Requirement: A larger page preview

The preview SHALL be the chosen page as a reader shows it, drawn by PDF.js in the tool worker within its bounds, at most 2,048 pixels a side and 4,000,000 pixels, one drawing at a time, under the thumbnails' time limit. A blank paper box with a visible sentence SHALL show while it is drawn and when it cannot be; a page that cannot be drawn SHALL still take items by typing. (SPEC.md: Tool page anatomy, 4; States every tool handles, Engine loading; Privacy, limits and security)

#### Scenario: The preview is drawn

- **WHEN** a page is chosen
- **THEN** a blank box of the page's shape shows with "Getting page 3 ready" as visible text in it, not announced (after a page change only "Page 3 of N." is), with no picture element until there is a picture, then the page's picture, turned as a reader turns it, and only one preview is drawn at a time, before any waiting thumbnail

#### Scenario: Pages chosen quickly

- **WHEN** the visitor presses Next page five times quickly
- **THEN** only the page shown last is drawn after the one already being drawn, no two drawings run at once in the worker whatever the page sends, PDF.js's canvases for each stay within four times the preview's pixels, and an older picture never replaces a newer page

#### Scenario: A page past PDF.js's bounds

- **WHEN** the chosen page holds drawing that passes PDF.js's bounds for one drawing
- **THEN** the blank paper box stays, with "This page could not be shown. You can still place the box by typing where it goes.", and the job is not held up

#### Scenario: A page that takes too long to draw

- **WHEN** the chosen page is still being drawn when the thumbnails' time limit passes
- **THEN** the drawing is stopped as a thumbnail's is, the blank paper box shows the same sentence, typing still works, other pages can still be chosen and drawn, and that page is not drawn again for that file when the window changes size

#### Scenario: A page whose size cannot be read

- **WHEN** PDF.js cannot read the chosen page at all
- **THEN** the sentence says items cannot be placed on that page and to choose another, the add button is marked as unavailable on it, and its typed fields are not shown

### Requirement: A placement the engine refuses

When a tool's engine refuses the placement it was sent, the page SHALL say a fixed sentence built from the item's name, such as "Where the box goes could not be used. Go back to your file and place it again.", or the tool's own words, never a page size or a value sent, under the tool's heading for a failed job, and offer "Go back to your file" with the items kept. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses a placement

- **WHEN** a test entry's engine is sent a placement it refuses
- **THEN** the page shows the failed heading and the sentence, and "Go back to your file" shows the placement with its items where they were

### Requirement: Kinds of item in a placement

A placement that declares kinds SHALL offer a labelled drop-down of them before its add button, the first kind chosen, with the add row before the chosen item's group, and the add button SHALL add an item of the chosen kind. Each item SHALL be named by its kind and its number within that kind, in its box's name, legend, remove button and status sentences, and inside its box when it fits. A placement with no kinds SHALL work as before. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4)

#### Scenario: The kinds are offered

- **WHEN** a file has been read in a test entry whose placement declares the kinds "box" and "label"
- **THEN** after the line saying nothing is placed yet come the drop-down "What to add" with "Box" chosen, then the add button, focus moves to the drop-down, and the main button waits with the tool's sentence

#### Scenario: The add row comes before the chosen item's fields

- **WHEN** a label is chosen at 360px in a placement with kinds
- **THEN** the order under the preview is the count line, "What to add" and the add button, then the label's group with its legend, its text field, its four place fields and its remove button, so the add button is reached without scrolling past the label's fields

#### Scenario: Adding an item of a chosen kind

- **WHEN** the visitor chooses "Label" and presses the add button, then does it again
- **THEN** two boxes are added as `add-page-placement` adds them, named "Label 1 on page 1, …" and "Label 2 on page 1, …", each showing "Label 1" or "Label 2" inside its top-left corner, focus moves each time to the new label's text field, the drop-down still shows "Label", and the remove button reads "Remove label 2"

#### Scenario: Adding an item of a kind with no words

- **WHEN** the visitor chooses "Box" and presses the add button
- **THEN** focus moves to the new box, as a placement with no kinds does

#### Scenario: Numbers within each kind

- **WHEN** the visitor adds a box, a label, then another box, and removes the first box
- **THEN** the remaining items are named "Box 1" and "Label 1", the count line says "2 items on this page, 2 items in all" with the placement's own words, and the status region says "Box 1 removed."

#### Scenario: A placement with no kinds

- **WHEN** a file is read in a harness tool whose placement declares no kinds
- **THEN** no drop-down is shown, items are named by the placement's item name as before, and its end-to-end tests pass unchanged

#### Scenario: A kind's own article

- **WHEN** the shown page is smaller than the smallest box and the chosen kind's name with its article is "an image"
- **THEN** the sentence tied to the add button reads "This page is too small to place an image on. Choose another page."

#### Scenario: A kind's starting size

- **WHEN** a kind's rule gives its own starting size and an item of it is added
- **THEN** the new box has that size, and a kind without one starts at the placement's starting size

#### Scenario: Keyboard and screen reader with kinds

- **WHEN** a keyboard or screen reader user moves through the placement
- **THEN** the drop-down is an ordinary labelled native control at least 44 CSS pixels tall, reached by Tab before the add button, changed with the arrow keys without adding anything, and the short name inside each box is not read again beside the box's name

#### Scenario: How the short name looks

- **WHEN** boxes are shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** each box's short name is drawn in the boxes' two fixed colours so it shows on a white or a black page, is not shown at all on a box whose drawn width or height is smaller than the label, and nothing overflows sideways

#### Scenario: A kind's note

- **WHEN** an item of a kind with a note is chosen, by pressing it, by focus, by adding it, after a page change or after "Go back to your file"
- **THEN** the note is shown under the item's legend as visible text, before its other fields, its box's description names it so a screen reader reads it with the box, it is not said by the status region, and an item of a kind with no note shows none

### Requirement: Words an item holds

When the chosen item's kind holds words, its text field SHALL be shown in the item's group, under its legend and before its place fields, labelled by the kind's words, with its hint and any sentence about what is wrong between the label and the field. Enter in it SHALL take the value and never start the job. Removing an item SHALL remove its words. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4)

#### Scenario: The field takes no suggestions

- **WHEN** an item's text field is drawn
- **THEN** it has `autocomplete="off"`, `spellcheck="false"` and `enterkeyhint="done"`, and no name or form

#### Scenario: Typing an item's words

- **WHEN** the visitor adds a label and types "Paid" in its field
- **THEN** the field shows "Paid", the item keeps it when another item is chosen and chosen back, and an item of a kind with no words shows no text field

#### Scenario: Enter in an item's field

- **WHEN** the visitor presses Enter in a label's text field
- **THEN** the value is taken, the job does not start, and focus stays in the field

#### Scenario: Characters an item's field refuses

- **WHEN** the visitor types characters the kind's text rule refuses, or more than its limit
- **THEN** the field's sentence says so with the existing text sentences, read with the field, and the field keeps what was typed

#### Scenario: Removing an item with words

- **WHEN** the visitor types "Paid" in label 1, adds label 2, and removes label 1
- **THEN** the remaining item is named "Label 1" and its field is empty, as label 2's was

#### Scenario: Words kept and cleared with the places

- **WHEN** the visitor types words in an item, starts the job and presses Cancel, or the job fails, or the visitor presses "Go back to your file"; and later presses "Choose another file", "Start again", or removes the file
- **THEN** after Cancel, a failure or "Go back to your file" every item holds its words; after "Choose another file", "Start again" or removing the file no item and no words are kept

#### Scenario: Leaving the page

- **WHEN** the page is hidden (`pagehide`) with items and words placed, and shown again from the back-forward cache
- **THEN** no item and no word is shown, and the main button waits as for a fresh pick

#### Scenario: Typing never blocks the page

- **WHEN** the visitor types 200 characters into an item's field on a phone whose processor is slowed four times, with 100 items placed
- **THEN** none of the page's own tasks blocks it for more than 100 ms

### Requirement: The main button waits for an item's words

While an item whose kind holds words has none, or holds words its rule refuses, the main button SHALL wait with a sentence naming the first such item in the order added and its page, tied to the button and read with it. (SPEC.md: Tool page anatomy, 5; Definition of done)

#### Scenario: An item with no words

- **WHEN** the visitor adds a box and then a label and types nothing in the label
- **THEN** the main button waits with "Type the words for label 1 on page 1 first." under it and read with it

#### Scenario: An item with refused words

- **WHEN** label 1 holds characters its rule refuses
- **THEN** the main button waits with "Label 1 on page 1: Some characters cannot be used." under it, and once the words are fixed or label 1 is removed the main button works

#### Scenario: The item is on another page

- **WHEN** label 1, with no words, is on page 3 and page 1 is shown
- **THEN** the sentence reads "Type the words for label 1 on page 3 first."

### Requirement: Item contents the engine refuses

When a tool's engine refuses the contents it was sent with a placement, the page SHALL show the same failure as for a refused placement, with the item's words kept for "Go back to your file", never saying a value sent. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses the contents

- **WHEN** the harness engine is sent contents it refuses
- **THEN** the page shows the failed heading and "Where the item goes could not be used. Go back to your file and place it again.", and "Go back to your file" shows every item with its words where they were

### Requirement: A placement tool's result offers the way back to its items

The result of a tool with a placement SHALL offer "Go back to your file" beside "Start again", as a form tool's result does, and going back SHALL show the file with every placed item and its words as they were; a protected file SHALL ask for its password again first, and a wrong password typed there SHALL keep the items. (SPEC.md: Tool page anatomy, 6; States every tool handles, Done)

#### Scenario: Going back from a placement tool's result

- **WHEN** a job of a tool with a placement finishes and the visitor presses "Go back to your file"
- **THEN** the file is listed with every item where it was and every item's words kept, and the main button works without placing anything again

#### Scenario: A protected file

- **WHEN** the file had a password and the visitor presses "Go back to your file" on the result
- **THEN** the page asks for the password again, and once it opens the file the items and their words are shown as they were

### Requirement: A picture for each placed item

When the chosen item's kind holds a picture, its group SHALL show a picture field under its legend and before its place fields: a label, any sentence about what is wrong, a line naming the chosen picture with its size, a button that chooses one JPG or PNG picture, and a hint. The picture SHALL belong to that item alone, follow it when other items are removed, and never be drawn on the page. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4; Look and feel, Images)

#### Scenario: Adding an item that holds a picture

- **WHEN** a file has been read in the harness tool whose placement offers "Box" and "Photo", and the visitor chooses "Photo" and presses the add button
- **THEN** a photo box is added, named "Photo 1 on page 1, …", its group shows the label "Picture", the button "Choose a picture" and the hint, focus moves to that button, and no picture line is shown

#### Scenario: Choosing a picture for an item

- **WHEN** the visitor chooses `wide.jpg` for photo 1
- **THEN** the line reads "wide.jpg, Getting ready." while it is read, then "wide.jpg," with its size, the button reads "Choose another picture", the status region says once "Photo 1 on page 1: wide.jpg," with its size, then "Its box now has the picture's shape. Width and height keep the picture's shape.", and no `<img>`, canvas or `blob:` address shows the picture

#### Scenario: A picture of the wrong type

- **WHEN** the visitor chooses a file whose first bytes are not a JPG or PNG for photo 1, after a ready picture
- **THEN** the item's sentence reads "notes.txt is not a JPG or PNG picture, so it was not used. No picture is chosen.", the earlier picture is forgotten, the button reads "Choose a picture", and the status region says the sentence once with the item's name before it

#### Scenario: A damaged or unreadable picture

- **WHEN** the visitor chooses `broken.png`, then `arithmetic.jpg`, for photo 1
- **THEN** the item's sentence reads "broken.png is damaged and cannot be read. Choose another picture.", then "arithmetic.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy."

#### Scenario: Pictures follow their items

- **WHEN** the visitor adds photo 1 with `wide.jpg` and photo 2 with `tall.jpg`, then removes photo 1
- **THEN** the remaining item is named "Photo 1", its group names `tall.jpg`, `wide.jpg` is no longer held by the page, and the next job's run message carries only `tall.jpg`'s bytes

#### Scenario: Kept with the items

- **WHEN** items hold pictures and the visitor starts the job and presses Cancel, or the job fails, or the visitor presses "Go back to your file" after the result, including for a protected file whose password is asked for again there
- **THEN** every item holds its picture, ready, with no new pick, also after the password is typed again

#### Scenario: Forgotten with the items

- **WHEN** items hold pictures and the visitor presses "Choose another file", "Start again", or removes or replaces the file
- **THEN** no item and no picture is kept, and the main button waits as for a fresh pick

#### Scenario: A picture still being read when the job is cancelled

- **WHEN** a picture is still being read and the visitor's job is cancelled or fails
- **THEN** back at the file the picture is read again, at most twice, and never stays "Getting ready"

#### Scenario: Leaving the page

- **WHEN** the page is hidden (`pagehide`) with items holding pictures, and shown again from the back-forward cache
- **THEN** no item and no picture is shown or held

#### Scenario: A placement with no picture kind

- **WHEN** a file is read in the other harness tools, or on Edit PDF
- **THEN** no picture field is shown, the slot's code is not fetched, and their end-to-end tests pass unchanged

#### Scenario: Keyboard and screen reader

- **WHEN** a keyboard or screen reader user adds a photo item, chooses its picture and moves on
- **THEN** the button is reached by Tab after the legend, reads its words, then the label, the line, any sentence and the hint, each once; and no focus moves when a picture's reading ends

#### Scenario: Picking never blocks the page

- **WHEN** the visitor places 100 photo items and chooses a picture for each on a phone whose processor is slowed four times
- **THEN** none of the page's own tasks blocks it for more than 100 ms

### Requirement: An item's box takes its picture's shape

Once an item's picture is read, its box SHALL become the largest box of the picture's proportions, as shown after its camera turn, inside the box as drawn and about the same centre, unless a side would fall below the smallest side; from then on, while the item holds that picture, the handle and the typed sizes SHALL keep that shape, and the group SHALL say so. Otherwise the box SHALL resize freely. (Owner decision of 6 Dec 2026, "Take picture's shape")

#### Scenario: The box takes the picture's shape

- **WHEN** photo 1's box is its starting 144 by 144 points and `wide.jpg` (2,000 by 1,500 pixels), `tall.jpg` (1,500 by 2,000) or `turn-6.jpg` (shown 160 by 100 after its camera turn) is read for it
- **THEN** the box becomes 144 by 108, 108 by 144, or 144 by 90 points, about the same centre and inside the box it was

#### Scenario: Width and height keep the shape

- **WHEN** photo 1 has taken its picture's shape and the visitor drags its handle or types a new width
- **THEN** both sides change together and keep the shape, the group shows "Width and height keep the picture's shape." tied to the width and height fields, and a box item of the same placement still changes one side at a time

#### Scenario: Before a picture, the box is free

- **WHEN** a photo item has no picture yet, or its new picture is still being read
- **THEN** its width and height change one at a time, and no keep-shape sentence is shown

#### Scenario: A picture too narrow for the box

- **WHEN** `narrow.png` (2,000 by 10 pixels) is read for photo 1 in its 144 by 144 box, whose smallest side is 12 points
- **THEN** the box is left as it was, its sides change one at a time, and the status region says only the picture's line

#### Scenario: The reshape fits what the visitor drew

- **WHEN** the visitor makes photo 1 72 by 144 points before choosing `wide.jpg`
- **THEN** the box becomes 72 by 54 points about the same centre

### Requirement: The main button waits for each item's picture

While an item whose kind holds a picture has none, has one still being read, or has one that cannot be used, the main button SHALL wait with a sentence naming the first such item in the order added and its page, tied to the button and read with it. (SPEC.md: Tool page anatomy, 5; States every tool handles, Engine loading)

#### Scenario: An item with no picture

- **WHEN** the visitor adds a box and then a photo and chooses no picture
- **THEN** the main button waits with "Choose a picture for photo 1 on page 1 first." under it and read with it

#### Scenario: A picture being read

- **WHEN** photo 1's picture is still being read
- **THEN** the main button waits with "The picture for photo 1 on page 1 is still being read."

#### Scenario: A picture that cannot be used

- **WHEN** photo 1, on page 3, holds a damaged picture and page 1 is shown
- **THEN** the main button waits with "Photo 1 on page 3: broken.png is damaged and cannot be read. Choose another picture.", and once a ready picture is chosen or photo 1 is removed the main button works

### Requirement: Large item pictures get a notice

An item's picture over its kind's notice sizes SHALL get a notice naming its size and pixels in the item's group, and the page SHALL show one notice above the main button, tied to it, while any item's picture is over those sizes or the ready item pictures together pass 100 MB. No picture SHALL be refused for its file size. (SPEC.md: Privacy, limits and security, Browser tools; States every tool handles, Too large)

#### Scenario: One very large picture

- **WHEN** the visitor chooses `huge.jpg` for photo 1
- **THEN** photo 1's group shows "huge.jpg is" its size ", with" its pixels "pixels." and "A picture this large makes the new file larger, and a phone may run out of memory. Save a smaller copy. You can still go ahead.", the notice above the main button says the same, and the main button works

#### Scenario: Several very large pictures

- **WHEN** three items' pictures are over the notice sizes, the largest a 24.6 MB `photo.jpg` for photo 3 on page 2
- **THEN** the notice above the main button reads "3 pictures are very large. The largest, photo.jpg for photo 3 on page 2, is 24.6 MB, with" its pixels "pixels." then "Pictures this large make the new file larger, and a phone may run out of memory. Save smaller copies. You can still go ahead."

#### Scenario: Pictures that add up

- **WHEN** two padded copies of `tall.jpg` of about 55 MB each, written to a temporary folder by the test, are chosen for two photo items
- **THEN** the notice above the main button names their total, says a phone may run out of memory and that the job can still go ahead, and the main button works

### Requirement: Item pictures have a work budget

An item's picture whose unpacking work, counted from its header before any data is unpacked, passes the work budget for one picture, or would take the ready item pictures past the work budget for a job, SHALL be turned away when first read, with a sentence naming the picture, the budget and what to try, and the main button SHALL wait. Pictures within the budget SHALL never be refused for their size. (Owner decision of 6 Dec 2026, "Work budget, refuse")

#### Scenario: A crafted picture over the budget

- **WHEN** the visitor chooses `bomb.png`, a small PNG whose header claims 65,535 by 65,535 pixels at 16 bits with transparency, for photo 1
- **THEN** within a second the item's sentence reads "bomb.png would take too much work to unpack (" its claimed size ", more than this tool's 512 MB for one picture). Save a smaller copy and choose it.", the main button waits naming photo 1, and a picture then chosen for photo 2 is read and the page preview drawn without waiting for it

#### Scenario: Pictures past the job's budget

- **WHEN** ready item pictures already take 1.8 GB of work and the visitor chooses a picture of 400 MB of work for another item
- **THEN** that item's sentence reads "<name> cannot be used with the other pictures. Together they would take more than this tool's 2 GB to unpack. Choose a smaller picture, or remove another picture.", and the earlier pictures stay ready

#### Scenario: After removing another item, the refused picture becomes ready

- **WHEN** a picture was turned away for the job's budget and the visitor removes another item holding a picture, or picks a smaller picture for it, so that the pictures now fit
- **THEN** the refused picture becomes ready without a new pick, takes its box's shape, the status region says its ordinary ready line once, and the main button works

#### Scenario: A large ordinary picture

- **WHEN** the visitor chooses `huge.png` (16,000 by 16,000 grey pixels, about 256 MB of work)
- **THEN** it is ready, with the large-picture notice, and the main button works

### Requirement: An item's picture the engine refuses

When a tool's engine refuses the item pictures it was sent, the page SHALL show the failed heading with the shared refused-picture sentence, and "Go back to your file" SHALL show every item with its picture. When the pictures add up to more than the worker can hold, or the browser runs out of memory while reading them, the page SHALL show the out-of-memory failure. (SPEC.md: States every tool handles, Failed)

#### Scenario: The engine refuses the pictures

- **WHEN** the harness engine is sent item pictures it refuses
- **THEN** the page shows the failed heading and "The picture could not be used. Choose another picture.", and "Go back to your file" shows every item with its picture where it was

#### Scenario: Pictures too many to hold

- **WHEN** a job is sent with distinct item pictures adding up to more than 4 GiB, or reading them runs out of memory
- **THEN** the page shows the out-of-memory failure with the tool's memory advice, and "Go back to your file" keeps every item and picture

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

The next steps SHALL be only pages whose accepted types include the result's file type. A single JPG or PNG SHALL list Image to PDF, at `/image-to-pdf`. A zip, a text file and a job with no new file SHALL show no next steps and no heading for them. (SPEC.md: Tool page anatomy, 6; CLAUDE.md: Owner decisions, 12 Nov 2026 and 7 Dec 2026, "A single picture links Image to PDF")

#### Scenario: A single picture

- **WHEN** PDF to JPG finishes on a one-page PDF and gives one JPG
- **THEN** the result lists Image to PDF as its one next step, linked to `/image-to-pdf`

#### Scenario: A single picture from Extract images

- **WHEN** Extract images finds one picture and gives one PNG
- **THEN** the result lists Image to PDF as its one next step, linked to `/image-to-pdf`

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

### Requirement: A page tree that fails the check is a damaged file

When a PDF's page tree fails the shared check, or PDF.js finds other pages than the walk (tool-engines), every tool that takes PDFs except Repair PDF SHALL, except past the repeat allowance (see below), show the existing damaged notice for that file, with its existing words and buttons, its link to Repair PDF in a build where Repair PDF is published, and no thumbnail, page count or main button for it. (SPEC.md: States every tool handles, Damaged file; CLAUDE.md: 28 Nov, 7 Dec and 11 Dec 2026)

#### Scenario: A lying file on a page tool

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Delete pages, and on Edit PDF, in the full test build
- **THEN** the page says "page-tree-lies.pdf is damaged and cannot be read.", offers to carry on without it, and after that button says "Repair PDF may be able to recover it. On that page, choose the file again." with the link "Go to Repair PDF"; no page grid, preview or main button is shown

#### Scenario: A lying file in the published build

- **WHEN** a visitor chooses `page-tree-lies.pdf` on Delete pages in the published build, where Repair PDF is held
- **THEN** the page says "page-tree-lies.pdf is damaged and cannot be read." and offers to carry on without it, with no Repair sentence or link; no page grid or main button is shown

#### Scenario: A lying file among others on Merge PDF

- **WHEN** a visitor chooses `text.pdf` and `page-tree-lies.pdf` on Merge PDF
- **THEN** `text.pdf` is listed as ready and `page-tree-lies.pdf` gets the damaged notice, and leaving it out lets the merge run

#### Scenario: A page drawn differently after the file was listed

- **WHEN** a file listed as ready has a thumbnail whose page PDF.js finds differently from the walk (a stand-in in the test)
- **THEN** that thumbnail shows no picture, the file's row becomes the damaged notice with the Repair link, and the main button no longer counts it

#### Scenario: Keyboard and screen reader

- **WHEN** the damaged notice for a lying file is shown in a build where Repair PDF is published
- **THEN** the status region reads the heading, the advice and the Repair sentence, and Tab reaches the button to carry on without the file and then "Go to Repair PDF", each with a visible focus outline, as on every damaged notice (where focus starts after the notice appears is the shared gap left for later, entry 43)

#### Scenario: Repaired, then used

- **WHEN** a visitor repairs `page-tree-lies.pdf` on Repair PDF and chooses the downloaded file on Delete pages, in the full test build
- **THEN** it is listed as ready with 4 pages whose thumbnails show "one", "two", "three" and "four" in that order

### Requirement: A file too large inside to check

When a PDF is too large inside to check (tool-engines), every PDF tool SHALL turn the file away before the job with "<name> has too many parts inside for this tool to check." and "Open it in a PDF reader, print it to a new PDF, and choose the new file." (form tools: their own), row "Too many parts to check", in place of the tool's own words, with no Repair link, limit or size. (SPEC.md: States every tool handles, Too large; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: A file of huge listing

- **WHEN** a visitor chooses `compress-json-bomb.pdf` on Compress PDF, Delete pages, Remove a password, Flatten PDF and Repair PDF
- **THEN** each page says "compress-json-bomb.pdf has too many parts inside for this tool to check." with "Open it in a PDF reader, print it to a new PDF, and choose the new file.", offers to carry on without it, shows no link to Repair PDF and no main button; Remove a password shows no certificate advice and Flatten PDF not its "cannot be flattened" heading; Repair PDF never says the file has no damage

#### Scenario: Many repeated page listings

- **WHEN** a visitor chooses a file whose one page object is listed 1,002 times on Delete pages
- **THEN** the page says "<name> has too many parts inside for this tool to check." with the printing advice, offers to carry on without it, and shows no damaged notice, no link to Repair PDF and no main button

#### Scenario: Beside a ready file on Merge PDF

- **WHEN** a visitor chooses `text.pdf` and `compress-json-bomb.pdf` on Merge PDF
- **THEN** `text.pdf` is ready, the other row says "Too many parts to check" with its notice, and leaving it out lets the merge run

#### Scenario: Read aloud and by keyboard

- **WHEN** that notice is shown
- **THEN** the status region reads the heading and the advice once, and Tab reaches the button to carry on without the file with a visible focus outline, as on every notice for an unreadable file; the end-to-end test does not assume focus on the heading

#### Scenario: The worker's answer is checked

- **WHEN** a worker answers a reading with the new reason and any key beside the kind and the reason, with a reason the page does not know, or from an engine whose reading does not load qpdf
- **THEN** the answer is refused as malformed, as for every reading outcome the shared check refuses, and the file is not listed as ready

#### Scenario: A long reading

- **WHEN** a file of very many objects takes seconds to read
- **THEN** its row shows "Getting ready" as for every file, and nothing else is added to the page

### Requirement: A form tool's own advice for a file too large inside to check

A tool whose engine declares form fields SHALL give its own advice for a file too large inside to check, as a registry word, in place of the advice to print it to a new PDF (which would remove the fields); Fill a form's SHALL be "Open it in a PDF reader to fill it in.". The page SHALL choose the advice from the registry word, never from a tool's id. (SPEC.md: States every tool handles, Too large; Rules for the code, 1)

#### Scenario: On Fill a form

- **WHEN** a visitor chooses `compress-json-bomb.pdf` on Fill a form
- **THEN** the page says "compress-json-bomb.pdf has too many parts inside for this tool to check." with "Open it in a PDF reader to fill it in." (its registry word), never the advice to print it to a new PDF, and shows no field list, Repair link or main button

#### Scenario: A form tool without its own advice

- **WHEN** the registry declares a tool whose engine declares form fields but gives no advice for a file too large inside to check
- **THEN** the registry test fails; the page's words never depend on a tool's id

### Requirement: A picture over a tool's work budget

When the worker answers that a picture chosen for an option is over its tool's work budget, the field SHALL show the tool's sentence for it, starting with the picture's name and its file size, between the label and the button, read with the button and tied to the main button, which SHALL do nothing when pressed. The picture SHALL stay named as tried, so the button reads "Choose another picture". (SPEC.md: States every tool handles, Too large; Tool page anatomy, 4 and 5)

#### Scenario: The worker answers over the budget

- **WHEN** a test entry's picture option is given an over-budget answer for `bomb.png` (10,486,209 bytes)
- **THEN** the field shows "bomb.png (10.0 MB) " followed by the tool's sentence, the status region says it once, the main button's description is that sentence, a press starts no job, and the button reads "Choose another picture"

#### Scenario: Kept and forgotten as other picture problems are

- **WHEN** the visitor presses "Choose another file", or "Start again", or removes the only file, after an over-budget answer
- **THEN** after "Choose another file" the picture and its sentence are kept; after "Start again" or removing the only file no picture is chosen and the sentence is gone

#### Scenario: How the sentence looks

- **WHEN** the sentence is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** it looks like the field's other problem sentences, a long file name wraps, and nothing overflows sideways
