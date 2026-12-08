# edit-pdf Specification

## Purpose
What the Edit PDF tool at `/edit-pdf` does: it adds text, rectangles, lines, highlights and whiteout on top of the pages of one PDF, where the visitor places them, in the visitor's browser, and leaves the rest of the file as it was. It does not change or remove the PDF's own text or pictures.

## Requirements

### Requirement: The page

The tool SHALL be served at `/edit-pdf` with the title tag "Edit a PDF in your browser - PDFkaro", the heading "Edit a PDF" and the sentence "Add text, rectangles, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device." Its meta description SHALL say the file stays on the device and is not uploaded. It SHALL be listed fifth under "Edit and sign". (SPEC.md: Tool catalogue; Scope notes, Edit PDF; Tool page anatomy, 1 and 2; SEO, Every tool page)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/edit-pdf`
- **THEN** the heading, sentence and title are as above, the picker reads "Choose a PDF file", and nothing else of the tool is shown

#### Scenario: The home page and the hub list it

- **WHEN** the home page and the "Edit and sign" hub page are built
- **THEN** "Edit PDF" is the fifth link under "Edit and sign", after "Fill a form", its summary and the hub's words say "rectangles", not "boxes", and the hub's words name adding text

### Requirement: Choosing one file

The page SHALL take one PDF from the picker, a drop anywhere on the page, or paste. When several files arrive at once the first PDF SHALL be taken and the page SHALL say the others were not added; a new file SHALL take the place of the listed one and forget every item placed. A file that is not a PDF SHALL be refused with a sentence that names it. (SPEC.md: Tool page anatomy, 3)

#### Scenario: Two files are dropped at once

- **WHEN** a visitor drops `letter.pdf` and `notes.pdf` together
- **THEN** `letter.pdf` is listed, and the page says "This tool takes one file, so notes.pdf was not added."

#### Scenario: A picture is dropped on the page

- **WHEN** a visitor drops `photo.jpg` on the page while `letter.pdf` is listed
- **THEN** `letter.pdf` stays listed with its items, and the page says "photo.jpg is not a PDF, so it was not added."

### Requirement: The file is read, then listed with the placement

While the engine loads, the file's row SHALL show "Getting ready". Once read, the row SHALL show the first page's thumbnail, the name, the page count and the size; then the placement "What to add to the pages" with its hint, the page row, the preview of page 1, the count line, "What to add" with "Text" chosen and focused, and "Add to this page"; then the main button, waiting. (SPEC.md: Tool page anatomy, 4; States every tool handles, Engine loading)

#### Scenario: A file is being read

- **WHEN** `letter.pdf` has been chosen and the engine has not finished loading
- **THEN** its row shows "Getting ready", and no placement is shown yet

#### Scenario: A file has been read

- **WHEN** `letter.pdf`, 3 pages and 180 KB, has been read
- **THEN** its row shows "3 pages, 180 KB", the placement is shown as above with "Text" chosen and focused, and "Edit and download" waits with "Add something to a page first." under it and read with it

### Requirement: Five kinds of item

"What to add" SHALL offer "Text", "Rectangle", "Line", "Highlight" and "Whiteout", in that order, "Text" first. A text item SHALL hold its words, typed in a field labelled "Words" in the chosen item's group; the other kinds SHALL hold nothing but their place. The main button SHALL wait until an item is placed and every text item has words it can draw. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4 and 5)

#### Scenario: Adding a text and typing its words

- **WHEN** the visitor adds a text on page 2 and types "Paid in full"
- **THEN** a box named "Text 1 on page 2, …" is shown with "Text 1" inside it, its "Words" field holds "Paid in full", and the main button works

#### Scenario: A text with no words

- **WHEN** the visitor adds a whiteout and a text and types nothing
- **THEN** the main button waits with "Type the words for text 1 on page 1 first." under it

#### Scenario: Letters the standard font cannot draw

- **WHEN** the visitor types "Привет" in a text's field
- **THEN** the field says "Some characters cannot be used." with the hint naming which letters it takes, and the main button waits with "Text 1 on page 1: Some characters cannot be used."

#### Scenario: Several kinds on several pages

- **WHEN** the visitor adds a whiteout and a text on page 1, a highlight on page 3 and a line on page 3
- **THEN** each is named within its kind ("Whiteout 1", "Text 1", "Highlight 1", "Line 1"), the count line on page 3 says "2 items on this page, 4 items in all", and each page shows only its own items

#### Scenario: A whiteout's sentence

- **WHEN** the visitor adds a whiteout, or later chooses one again by pressing it, by focus, after a page change or after "Go back to your file"
- **THEN** "Whiteout only hides what is under it. The words stay in the file and can still be found or copied. Do not use it to hide private details." is shown as visible text under the item's legend, its box's description names it so a screen reader reads it with the box, nothing pops up, and no other kind shows it

#### Scenario: The text field's hint

- **WHEN** a text item is chosen
- **THEN** its "Words" field's hint says the words fill the box's height unless they are too long for its width, and to make them larger, make the box wider or use fewer words

#### Scenario: The most items

- **WHEN** 100 items are placed
- **THEN** "Add to this page" is marked as unavailable with "You can place up to 100 items." tied to it

### Requirement: What each kind draws

On each page with items, the engine SHALL draw them once, upright as the page is shown whatever its turn, size or boxes, inside each item's box, above the page's own content, in the order whiteouts, highlights, rectangles and lines, then text, each kind in the order added. The result MUST pass `qpdf --check`. (SPEC.md: Scope notes, Edit PDF; Definition of done)

#### Scenario: A text

- **WHEN** a text "Paid in full" is placed in a box 60 mm wide and 10 mm tall on an A4 page
- **THEN** the words are drawn in black Helvetica on one line, left-aligned, centred up and down, at the largest size at which the line's width and the font's full height fit the box, no font is put inside the file, and PDF.js reads "Paid in full" back from that page

#### Scenario: A long text in a narrow box

- **WHEN** a text of 200 characters is placed in a box 30 mm wide
- **THEN** it is drawn on one line, small enough to fit the box's width

#### Scenario: A rectangle and a line

- **WHEN** a rectangle and a line are placed in a box 80 mm wide and 20 mm tall
- **THEN** the rectangle is a black outline 1.5 points wide inside the box, not filled, and the line is black, 1.5 points wide, across the box's middle from its left edge to its right edge

#### Scenario: A line in a tall box

- **WHEN** a line is placed in a box taller than it is wide
- **THEN** it runs up and down through the box's middle

#### Scenario: A highlight over text

- **WHEN** a highlight is placed over a line of black text
- **THEN** the box is yellow where the page was white, the text under it still shows black, and its text can still be selected

#### Scenario: A whiteout and a text on it

- **WHEN** a text is added first and a whiteout second, over the same place on a page with text
- **THEN** the whiteout is drawn first and covers the page's text from view, and the added text shows on top of it

#### Scenario: Pages turned and of mixed sizes

- **WHEN** `mixed.pdf` (A4, Letter on its side, A5 turned a quarter, A4 upside down) has a rectangle placed 10 mm from the left and top of each page
- **THEN** each page, as a reader shows it, has the rectangle upright at that place, within one hundredth of a point

#### Scenario: A page whose shown part is smaller than its paper

- **WHEN** a page's crop box shows only part of its paper
- **THEN** items are placed inside the part shown, as the preview shows it

#### Scenario: Pages with no item

- **WHEN** items are placed on page 2 of a three-page file
- **THEN** pages 1 and 3 are exactly as in a plain copy of the file

#### Scenario: Stored page thumbnails

- **WHEN** `grey-only.pdf`, whose page 2 has a stored thumbnail, has an item on page 2, and in a second job only on page 1
- **THEN** page 2's stored thumbnail is gone after the first job and kept, as in the plain copy, after the second

#### Scenario: Content that leaves its own drawing state

- **WHEN** a page's content sets a low opacity, a scaling `cm` and a fill colour and does not restore them
- **THEN** every item is still at its place, its size and in its colours

#### Scenario: Tags

- **WHEN** `tagged.pdf` is edited with a text and a rectangle
- **THEN** its tags are kept, the rectangle is marked as an artifact, and the text is page content outside the tags

### Requirement: Whiteout covers but does not remove

Before the job, the hint SHALL say a whiteout does not remove what is under it, and each whiteout item's note that its words stay and can still be found or copied. The first result note, the question below the tool and the Privacy draft SHALL give the full list of facts. The engine SHALL not remove or change the page's own content under any item. (SPEC.md: What we are building, rule 4; Scope notes, Edit PDF and Redact)

#### Scenario: The words before the job

- **WHEN** the placement is shown
- **THEN** its hint ends "Whiteout hides what is under it from view but does not remove it from the file.", and a whiteout item's note, when chosen, is the owner's sentence, which says the words stay in the file and can still be found or copied

#### Scenario: The question below the tool

- **WHEN** the built `/edit-pdf` page is fetched, before any file is chosen
- **THEN** the questions below the tool include "Does whiteout remove the text under it?", whose answer says what is under a whiteout stays in the file and anyone who has the file can get it back, that ordinary PDF readers can find, select and copy the covered text and screen readers read it, that links, form fields with their values, and notes are not covered and still show and work, and the answer to "What does not stay the same?" says stored page thumbnails are removed from pages with items

#### Scenario: Text under a whiteout

- **WHEN** a whiteout covers a line of `text.pdf` and the result is read by PDF.js
- **THEN** the covered words are still in the page's text and its content streams are byte for byte as before

#### Scenario: A link under a whiteout

- **WHEN** a whiteout covers the link on `rich.pdf`
- **THEN** the link annotation is kept unchanged, above the page's drawing, and the result notes say a whiteout does not cover links, form fields or notes

#### Scenario: The first result note

- **WHEN** a job finishes, whatever kinds were placed
- **THEN** the first result note says, in plain words, that what is under a whiteout stays in the new file and anyone who has it can get it back, that ordinary PDF readers can find, select and copy the covered text and screen readers read it, and that links, form fields with their values and notes are not covered and still show and work; the third note says stored page thumbnails were removed from the pages with items

### Requirement: Nothing else changes

The new file SHALL keep every page and everything on it: text, links, form fields and values, notes, bookmarks, attached files, the document's details and tags; only a stored thumbnail is removed, from pages with items. A page's own content SHALL stay in its content, unchanged. The file SHALL have no password and no restrictions. (SPEC.md: Definition of done, "Leaves alone what it was not asked to change"; CLAUDE.md: owner, 13 Nov 2026)

#### Scenario: A file with everything

- **WHEN** `rich.pdf`, `form.pdf`, `fill-kinds.pdf` and `tagged.pdf` are edited with one item of each kind on their first page
- **THEN** their bookmarks, link, `note.txt`, form fields and values, note, tags, named destination and reading thread are kept, their text is as before, and their other pages' objects are unchanged

#### Scenario: A protected file

- **WHEN** `password.pdf` opened with its password, or `restricted.pdf`, is edited
- **THEN** the result opens with no password and has no restrictions

#### Scenario: Pages that share one content stream

- **WHEN** a file whose pages all draw the same content stream has an item on every page
- **THEN** that stream is still one stream, shared, and unchanged

#### Scenario: Text in other scripts

- **WHEN** `multilingual.pdf` has a text and a whiteout placed on each page
- **THEN** each page's own decoded content streams are byte for byte as before and PDF.js reads every page's original text back

### Requirement: Places and words are checked by the engine

Before reading the file the engine SHALL accept the places and contents only as the shared checks allow, and once it has read the file SHALL refuse any item on a page past the file's last or larger than its page, with the placement's fixed refusal and no value sent in any error. (SPEC.md: Rules for the code, 2; Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: A crafted file of many pages sharing one large dictionary

- **WHEN** a crafted file of 4,000 tiny pages that share one `/XObject` dictionary of 6,000 long names has items on 50 pages, then on 100 pages
- **THEN** each job stops with the new-file-too-large failure before any layer is drawn, budgeted by the pages drawn on (the 50-page job would pass the budget of every page); reading a file of very many pages that share one dictionary stays slow before the budget is checked, a known gap shared by every page tool

#### Scenario: A page tree whose counts lie

- **WHEN** a crafted file whose inner page-tree counts disagree with its page lists, but whose total is right, is chosen, or is given to the engine directly with an item on page 2
- **THEN** the page shows the damaged notice with the link to Repair PDF and no preview, so no item can be placed on a page the preview shows differently; the engine, given the file directly, stops with "The pages could not be read." and draws nothing (tool-engines, "A PDF's page tree is checked when it is read")

#### Scenario: A crafted job message

- **WHEN** the engine is sent 101 items, an item with a sixth key, contents one entry short, a text of 201 characters, a text with a refused character, or an item on page 4 of a three-page file
- **THEN** it refuses with `PlacementRefused` before drawing anything, and the page shows "Where the item goes could not be used. Go back to your file and place it again."

### Requirement: What the page says about the new file

The result SHALL say first what a whiteout does not do (as above); then that the items are drawn on the pages and the PDF's own text is not changed; that text, links, form fields, bookmarks and attached files are kept; that earlier saved versions are not, so a digital signature in the file will no longer be valid, and stored page thumbnails were removed from the pages with items; and that the new file has no password and no restrictions. (SPEC.md: What we are building, rule 4; Scope notes)

#### Scenario: The result notes

- **WHEN** a job finishes
- **THEN** the result shows these notes, and the questions below the tool cover changing the PDF's own words, whiteout and hidden text, pictures not yet possible, which letters text takes, what is kept, passwords and forgetting the file

### Requirement: Progress and cancel

While the job runs the page SHALL show progress in real units with a Cancel button: "Reading the file", "Page 2 of 5" over the pages with items, then "Writing the edited file", with the bar not full until the file is written. Cancel SHALL stop the work and return to the file with every item and its words kept. The page MUST stay responsive. (SPEC.md: States every tool handles, Working; Definition of done)

#### Scenario: Items on many pages

- **WHEN** items are placed on 5 pages of a 120-page file
- **THEN** the page shows "Reading the file", "Page 2 of 5" as it goes, then "Writing the edited file", a bar that never goes back, and Cancel

#### Scenario: Cancel is pressed

- **WHEN** the visitor has placed a text with words and a whiteout, starts the job and presses Cancel
- **THEN** the work stops, no result is shown, and the file is listed with both items where they were and the text's words kept

### Requirement: The result

When the job is done the page SHALL show the result's name, size and page count, a Download button, "Go back to your file" and "Start again". The name SHALL be the input's name with `-edited` before `.pdf`. Nothing SHALL download until Download is pressed. "Go back to your file" SHALL keep every item and its words; "Start again" SHALL forget every item. (SPEC.md: Tool page anatomy, 6; Details that apply everywhere)

#### Scenario: A job finishes

- **WHEN** the 3 pages of `letter.pdf` are edited
- **THEN** the result reads `letter-edited.pdf` with "3 pages" and its size, focus moves to the result heading, and nothing has downloaded

#### Scenario: Going back from the result

- **WHEN** the visitor presses "Go back to your file" on the result
- **THEN** the file is listed with every item where it was and every text's words kept, a protected file asks for its password again first, and the main button works without placing anything again

#### Scenario: Start again

- **WHEN** the visitor presses "Start again" and chooses another file
- **THEN** once it is read, no item is placed, "Text" is chosen and the main button waits

### Requirement: A file that needs a password

When the file needs a password the page SHALL ask for it in a labelled field that names the file, with a note that the password stays in the browser, and show no placement until it is opened. A wrong password SHALL be reported and the field kept. (SPEC.md: States every tool handles, Password needed)

#### Scenario: A protected file is chosen

- **WHEN** a visitor chooses `password.pdf`
- **THEN** a password field naming it is shown with the note and focus, no placement is shown, and once the right password opens it, focus moves to "What to add"

#### Scenario: The password is wrong

- **WHEN** the visitor types a wrong password
- **THEN** the page says it is wrong and the password field stays

### Requirement: A damaged file

When the file cannot be read the page SHALL say it is damaged and cannot be read, name it, offer "Choose another file", and give the shared link to Repair PDF. (SPEC.md: States every tool handles, Damaged file; CLAUDE.md: owner, 28 Nov 2026)

#### Scenario: A damaged file is chosen

- **WHEN** a visitor chooses `damaged-xref.pdf` or `damaged-cut.pdf`
- **THEN** the page says it is damaged and cannot be read, shows no placement, offers "Choose another file", and says Repair PDF may be able to recover it, with "Go to Repair PDF"

### Requirement: A job that fails

When the job fails, its code cannot be fetched, the browser runs out of memory, or the new file would grow far past what the items add, the page SHALL say "The changes were not made." with what happened in one sentence and one thing to try, and offer "Go back to your file" with every item and its words kept. (SPEC.md: States every tool handles, Failed)

#### Scenario: The engine cannot be fetched

- **WHEN** the engine cannot be fetched because the connection has dropped
- **THEN** the page says "The changes were not made." and that the tool could not be loaded, and to check the connection and try again

#### Scenario: Out of memory

- **WHEN** the browser runs out of memory during the job
- **THEN** the page says the browser ran out of memory and to try on a computer, or with fewer items

#### Scenario: The new file would be far too large

- **WHEN** the file being written passes its size limit
- **THEN** writing stops at the limit, and the page says the new file would be far larger than expected and that the file may be damaged

#### Scenario: Going back after a failure

- **WHEN** the visitor presses "Go back to your file"
- **THEN** the file is listed with every item and its words as they were, and focus is on the main button

### Requirement: Large files

There SHALL be no fixed size limit for the PDF. A file over 100 MB SHALL show "This file is more than 100 MB", and a file of more than 20,000 pages SHALL show "This file has more than 20,000 pages"; the job SHALL still run. (SPEC.md: States every tool handles, Too large; Privacy, limits and security; owner, 13 Nov 2026)

#### Scenario: A file of 120,000 pages

- **WHEN** a file of 120,000 pages has been read and a text is placed on its last page
- **THEN** the 20,000-page notice is shown, placing and typing block the page for no more than 100 ms at a time, and the job finishes with only the last page changed

#### Scenario: A file over 100 MB

- **WHEN** the generated 100 MB file has a whiteout on its first page
- **THEN** the 100 MB notice is shown and the job finishes within the shared memory ceilings

### Requirement: Keyboard and screen reader

Every step SHALL be possible by keyboard alone and with a screen reader, as the shared placement and its kinds specify, with the tool's own words. (SPEC.md: Definition of done, keyboard and screen reader)

#### Scenario: A keyboard user edits a file

- **WHEN** a keyboard user picks a file, chooses "Whiteout", presses "Add to this page", moves the box with the arrow keys, chooses "Text", adds it, presses Tab to its "Words" field, types, and presses Tab to the main button
- **THEN** each step works without a pointer, Enter in "Words" does not start the job, and the main button starts it

#### Scenario: A screen reader user hears the items

- **WHEN** a screen reader user reaches the boxes
- **THEN** each is read as "Whiteout 1 on page 1, …" or "Text 1 on page 1, …" with its place in millimetres, and the hint, including its whiteout line, is read with the placement's group

### Requirement: Nothing is uploaded

From the pick until the result is downloaded, no request SHALL carry file contents, the file name, a password, a place or an item's words, and none SHALL go to another origin. None of them SHALL be written to browser storage, the page address, the title or the console. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the end-to-end test picks a protected file named `qz7letter.pdf`, types its password, places one item of each kind, types "Jq5word Vx2edit" in the text, runs the job and downloads the result, while watching every request from the page and its workers
- **THEN** after the pick only an exact list of the site's own files is requested, including the engine, pdf-lib's file and the placer's code and styles, and no other tool's engine; no request has a body, a query or another origin; none carries `qz7letter`, the password, `Jq5word` or `Vx2edit` (places are numbers, which cannot be searched for as secrets, so the no-body and no-query rules are what keep them in); and storage, the title, the address and the console hold none of them

#### Scenario: No hidden text reaches a request

- **WHEN** `rich.pdf`, `tagged.pdf` and `form.pdf` are edited while every request and the console are watched
- **THEN** their bookmark titles, attachment name, document titles, `SECRET-` markers and field values are in no request and not in the console

### Requirement: Requests do not depend on the file or the items

Which site files the page fetches SHALL depend on the tool only: after every pick, whatever the file; and in every job, whatever kinds and how many items were placed. (SPEC.md: Privacy, limits and security; CLAUDE.md: owner, 22 Nov 2026)

#### Scenario: Every kind of pick

- **WHEN** `/edit-pdf` is picked with an ordinary, a damaged, a protected and a wrong-kind file in the uniform-requests test
- **THEN** the same site files are fetched, the placer's code and styles among them, before the file is said to be usable or not

#### Scenario: Jobs with different items

- **WHEN** one job has a single whiteout and another has 100 items of every kind on many pages
- **THEN** both fetch the same site files

### Requirement: Page text and the Privacy draft

The text below the tool SHALL be 250 to 500 words in `src/content/`, marked as a draft, plain, with nothing from the banned patterns and no question restating the title. The Privacy draft SHALL gain Edit PDF's sentences, guarded by a test. (SPEC.md: Tool page anatomy, 7; How the words should read; Banned patterns; Privacy, limits and security, Whole site)

#### Scenario: The text is in the served page

- **WHEN** the built `/edit-pdf` page is fetched without running scripts
- **THEN** its heading, sentence, steps and questions are in the HTML, and they say pictures cannot be added yet and the PDF's own words cannot be changed

#### Scenario: The Privacy paragraph

- **WHEN** the Privacy draft is built
- **THEN** it says, marked as a draft: Edit PDF asks where to put each item and the words of each text; these are used only by the page and the job's fresh tool worker, kept through Cancel, a failed job and "Go back to your file", kept after the new file is made so "Go back to your file" shows them, and kept when a protected file's password is typed again there; otherwise forgotten on "Choose another file" (choosing another file in its place), "Start again", the file being read again, and leaving the page; the larger picture of a page is drawn by the workers from the copy they keep open and shown through a temporary in-browser address, kept through a job, forgotten when the page shown changes, another file is chosen in its place, "Start again" is pressed or the page is left; tools that show one page large to place things on keep the file open as tools that show every page do; what is under a whiteout stays in the new file and anyone who has the file can get it back; ordinary PDF readers can find, select and copy the covered text and screen readers read it; links, form fields with their values, and notes are not covered; and stored page thumbnails are removed from pages with items; and a unit test fails if the "anyone who has the file" sentence, the links, fields and notes sentence, the stored-thumbnails sentence, or "Start again" among the preview address's moments is missing

#### Scenario: The preview address is forgotten at each moment named

- **WHEN** a preview is shown, and then the visitor presses Next page, replaces the file (chooses another file in its place), presses "Start again" without choosing a new file, or the page is hidden, each in its own run with the policy bypassed for the test (the page lists its one file with no Remove button; removing a file is covered by the harness's placement test)
- **THEN** the old preview's address no longer loads after each
