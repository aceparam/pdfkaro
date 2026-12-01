# Spec Delta

## Purpose

What the Fill a form tool at `/fill-pdf-form` does: listing a PDF form's fields as plain inputs, filling the text boxes, check boxes, radio buttons and drop-downs it can draw as a reader shows them, leaving the rest as they are with a reason, and giving back a file whose form still works, with every state the page shows and no file data leaving the browser. Its scope is the owner's (CLAUDE.md: Owner decisions, 1 Dec 2026).

## ADDED Requirements

### Requirement: The page

The tool SHALL be served at `/fill-pdf-form` with the title, heading and sentence below, and a meta description under 155 characters that says the file stays on the device and is not uploaded. It SHALL be listed under "Edit and sign" after Sign PDF, and the hub's words SHALL name filling in a form. Its words are drafts for the owner. (SPEC.md: Tool catalogue; Tool page anatomy, 1 and 2; SEO, Every tool page and Site-wide)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/fill-pdf-form`
- **THEN** the title is "Fill in a PDF form in your browser - PDFkaro", the heading "Fill in a PDF form", the sentence "Type into the fields of a PDF form, tick its boxes and pick its choices. Your file stays on your device.", the picker reads "Choose a PDF file", and nothing else of the tool is shown

#### Scenario: The home page and the hub list it

- **WHEN** the site is built
- **THEN** "Fill a form" is listed under "Edit and sign" right after "Sign PDF" on the home page and on `/edit-and-sign`, with the summary "Type into a PDF form's fields, tick its boxes and pick its choices.", and the hub's description, under 155 characters, names filling in a form

### Requirement: Choosing one file

The page SHALL take one PDF from the picker, a drop anywhere on the page, or paste. When several files arrive at once the first PDF SHALL be taken and the page SHALL say the others were not added; a new file SHALL take the place of the listed one, and the answers typed for the old file SHALL be forgotten. (SPEC.md: Tool page anatomy, 3)

#### Scenario: Two files are dropped at once

- **WHEN** a visitor drops `form.pdf` and `rich.pdf` together
- **THEN** `form.pdf` is listed, and the page says "This tool takes one file, so rich.pdf was not added."

#### Scenario: A file is not a PDF

- **WHEN** a visitor chooses `not-a-pdf.pdf`
- **THEN** it is not listed, and the page says "not-a-pdf.pdf is not a PDF, so it was not added."

#### Scenario: Another file replaces the form

- **WHEN** a visitor has changed an answer in `form.pdf` and then chooses `fill-kinds.pdf`
- **THEN** `fill-kinds.pdf` is listed with its own fields, each showing what that file holds, and no answer typed for `form.pdf` is kept

### Requirement: The file is read, then its fields are listed

While the engine loads and reads the file, its row SHALL show "Getting ready". Once read, the row SHALL show the name, page count and size with the first page's thumbnail, followed by the form's fields, then "Fill in and download". (SPEC.md: Tool page anatomy, 4 and 5; States every tool handles, Engine loading; CLAUDE.md: Owner decisions, 1 Dec 2026, "A plain list")

#### Scenario: A file being read

- **WHEN** a file has been chosen and the engine has not finished loading or reading it
- **THEN** its row shows "Getting ready", no field is shown, and the main button is shown but cannot be used yet

#### Scenario: A form has been read

- **WHEN** `form.pdf` has been read
- **THEN** its row shows "1 page" and its size; under "Page 1" a text field labelled "name" holds "Sample text" and a check box labelled "agree" is not ticked; and focus moves to the first field

### Requirement: Which fields are listed, and how they are named

Every field with a box that can be seen on a page SHALL be listed once, at the first page it appears on, in page order and then in the order of that page's boxes, under a heading naming the page. A field SHALL be labelled by its tooltip, else its full name; a field with neither SHALL be named by its place in the list. Push buttons and fields with no visible box SHALL NOT be listed. (CLAUDE.md: Owner decisions, 1 Dec 2026, "A plain list")

#### Scenario: Labels

- **WHEN** `fill-kinds.pdf` is read
- **THEN** a field with the tooltip "Your full name" is labelled "Your full name", a field `line1` under a parent `address` with no tooltip is labelled "address.line1", and a field with no name or tooltip is labelled "Field" with its number in the list

#### Scenario: A field on two pages

- **WHEN** a field has boxes on pages 1 and 3
- **THEN** it is listed once, under "Page 1", with "Also on page 3", and an answer given to it shows in both boxes of the new file

#### Scenario: Not listed

- **WHEN** a form holds a push button, a field whose every box is hidden, and a field with no box on any page
- **THEN** none of them is listed

#### Scenario: A hostile label

- **WHEN** a field's tooltip is 5,000 characters long and holds control characters and characters that change text direction
- **THEN** its label is cut to 200 characters with "…", each such character is shown as "�", and the label is shown as text, never as markup

### Requirement: What each kind of field shows

Each field that can be filled SHALL show what the file holds now, as an ordinary control: a text box as a one-line text field, a check box as a check box, a radio group as radio buttons in a group named by the field, a drop-down as a drop-down of its choices, each choice named by the form's own shown word. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices")

#### Scenario: A text box

- **WHEN** a one-line, left-aligned text box holds "Old"
- **THEN** it is a text field holding "Old", and a field with a limit of 9 characters says "Up to 9 characters."

#### Scenario: A radio group

- **WHEN** a radio group `size` has buttons whose export words are "Small" and "Large", and "Small" is chosen
- **THEN** it is a group named "size" holding two radio buttons, "Small" (chosen) and "Large"; a radio button with no export word is named by its state name as written

#### Scenario: A drop-down

- **WHEN** a drop-down offers "India", "France" and "Peru" and holds "India"
- **THEN** it is a drop-down of those three, with "India" chosen; a drop-down whose current value is not one of its choices shows no choice chosen

#### Scenario: A required field

- **WHEN** a field is marked as required in the form
- **THEN** its label ends with "(required)", and the main button does not wait for it

### Requirement: Fields listed but left as they are

Signature fields, fields that run scripts, fields set not to be changed, and fields this tool cannot draw as a reader shows them SHALL be listed in their place as text with a short reason, and SHALL be left exactly as they are in the new file. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices")

#### Scenario: The reasons

- **WHEN** `fill-kinds.pdf` is read
- **THEN** its signature field says "A signature field. Left as it is.", its field with a keystroke script says "This field runs a script. Left as it is.", its read-only field says "This field is set not to be changed. Left as it is.", and its fields of several lines, letter boxes, centred text, list box, password, rich text, and drop-down with stored words that differ from its shown words each say "This field cannot be filled here yet. Left as it is."

#### Scenario: Left exactly as they were

- **WHEN** a visitor fills one text box of `fill-kinds.pdf`
- **THEN** in the new file every other field holds its old value and its old drawing byte for byte, including the centred and letter-box fields

#### Scenario: Nothing can be filled

- **WHEN** a form's every listed field is left as it is
- **THEN** the fields are listed with their reasons, and the main button cannot be used, with "None of these fields can be filled here."

### Requirement: The answers it takes

A typed answer SHALL take only the standard font's Western European characters, on one line, up to the field's limit and at most 1,000 characters; anything else SHALL be refused beside the field with a sentence, and the engine SHALL check every answer again. A check box SHALL be ticked or not; a radio group or drop-down SHALL take one of its listed choices. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Western European only")

#### Scenario: Other letters are typed

- **WHEN** a visitor types "नमस्ते" into a text field
- **THEN** the field says "Some characters cannot be used. Other letters cannot be typed here yet.", the note above the fields names the letters it takes, and the main button cannot be used while it does

#### Scenario: Too long

- **WHEN** a visitor types 10 characters into a field with a limit of 9
- **THEN** the field says it takes up to 9 characters, and the main button cannot be used while it does

#### Scenario: The current value is in another script

- **WHEN** a text field already holds a Hindi value drawn in the form's own font, and the visitor does not change it
- **THEN** it is listed holding that value, is not counted as changed, and is left exactly as it was in the new file

#### Scenario: An answer the page did not check

- **WHEN** a job arrives with an answer for a field that is left as it is, a choice that is not listed, or a text the rule refuses
- **THEN** the engine refuses the job before writing, with the shared refused-answer sentence and "Go back to your file", and nothing of the answer is in the message

### Requirement: The main button waits for a change

"Fill in and download" SHALL wait until at least one answer differs from what the file holds, with a sentence tied to it. Changing an answer back SHALL make it wait again. (SPEC.md: Tool page anatomy, 5; CLAUDE.md: Questions waiting for the owner, "Waiting main buttons")

#### Scenario: Nothing changed yet

- **WHEN** `form.pdf` has been read and no field has been changed
- **THEN** the main button cannot be used, and "Change at least one field first." is tied to it

#### Scenario: One field changed

- **WHEN** the visitor ticks "agree"
- **THEN** the main button can be used

### Requirement: What the new file holds

The new file SHALL hold each changed answer as the field's value, drawn in its box so every reader shows it, and every check box and radio button in the chosen state. Everything else SHALL be left as it was. The form SHALL still work, so answers can be changed later in any reader. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Keep the form"; SPEC.md: Definition of done, Each tool)

#### Scenario: A text answer

- **WHEN** a visitor changes "name" in `form.pdf` to "Zoë Smith €5" and fills it in
- **THEN** the new file's field `name` holds "Zoë Smith €5", its box draws that text inside the field's own border and background, text extraction finds it, and the file still has its form with `name` and `agree`

#### Scenario: Ticks and choices

- **WHEN** a visitor ticks a check box, chooses "Large" in a radio group and "Peru" in a drop-down
- **THEN** each box shows the chosen state, the radio group's other button is off, and each field's value is the form's own word for the choice

#### Scenario: Everything else kept

- **WHEN** a visitor fills one field of `tagged.pdf` or `rich.pdf`
- **THEN** every page's drawing, the text, links, bookmarks, attachments, notes, accessibility tags and the document's details are kept, and the order of each page's boxes is unchanged

#### Scenario: A form that asked readers to draw its fields

- **WHEN** a form marked for readers to draw its fields is filled
- **THEN** the new file is still marked so, and the changed answers are drawn as well

#### Scenario: A form also made with XFA

- **WHEN** `fill-xfa.pdf`, made with XFA and ordinary fields, is filled
- **THEN** its XFA part is removed, its ordinary fields hold the answers, and a result note says so

#### Scenario: The output name and check

- **WHEN** `form.pdf` is filled
- **THEN** the download is named `form-filled.pdf`, passes `qpdf --check`, and has no password and no restrictions

### Requirement: A file that needs a password

When the file needs a password, the page SHALL ask for it in a labelled field naming the file, with the note that the password stays in the browser; a wrong one SHALL be reported and the field kept. A file with restrictions only SHALL ask for no password. The new file SHALL have no password and no restrictions. (SPEC.md: States every tool handles, Password needed)

#### Scenario: A protected form

- **WHEN** a visitor chooses a protected form and types its password
- **THEN** its fields are listed, and the filled file opens with no password

#### Scenario: A file with restrictions only

- **WHEN** a visitor chooses `restricted.pdf`
- **THEN** no password is asked for

### Requirement: Files with no fields, or turned away

A file with no field to list SHALL be shown as having no fields to fill, with "Choose another file" and the main button held. A form made with XFA alone, a file with more than 2,000 fields to list, or one too large to check SHALL be turned away with the tool's notice. A damaged file SHALL show the shared damaged notice with its link to Repair PDF. (SPEC.md: States every tool handles; What we are building, rule 4)

#### Scenario: No fields

- **WHEN** a visitor chooses `text.pdf`
- **THEN** the page says "text.pdf has no form fields to fill." with advice that this tool fills fields a form already has, and "Choose another file"

#### Scenario: Turned away

- **WHEN** a visitor chooses a form made with XFA alone, a form of 2,001 fields, or `compress-json-bomb.pdf`
- **THEN** the page says "<name> cannot be filled in by this tool." with advice naming a form made with XFA alone, more than 2,000 fields, or a file too large to check, and "Choose another file"

#### Scenario: A damaged file

- **WHEN** a visitor chooses `damaged-xref.pdf`
- **THEN** the page says "damaged-xref.pdf is damaged and cannot be read.", with "Choose another file" and the sentence and link to Repair PDF

#### Scenario: A file over 100 MB

- **WHEN** a visitor chooses the 110 MB file made by `make-large.mjs`
- **THEN** the large-file notice is shown, and the file is listed with its fields or as having none

### Requirement: Long forms on a phone

The field list SHALL show 200 fields at first and add 200 at a time with a button naming how many more there are, so a long form does not hold up the page. (SPEC.md: What we are building, rule 5; Definition of done, Each tool, 100 ms)

#### Scenario: A form of 2,000 fields

- **WHEN** a form of 2,000 fields is read on a screen 360px wide with the CPU slowed four times
- **THEN** 200 fields are shown, "Show the next 200 fields" adds 200 more, nothing scrolls sideways, and no task of the page's own code takes more than 100 ms

### Requirement: Bounded work on hostile files

Before qpdf draws anything, the engine SHALL count each bound below and stop at the first one passed: at most 100,000 box entries in all; 2,000 fields listed; 500 choices in one field; 1,000 box entries for one field; a `/DA` of 256 bytes; 32 MiB of field text and drawings to redraw; 50 entries redrawn over one shared drawing. (SPEC.md: Privacy, limits and security; Definition of done, 100 ms)

#### Scenario: Past a whole-file bound

- **WHEN** a crafted file has 100,001 box entries, or 2,001 fields to list
- **THEN** it is turned away when read, in time proportional to its size

#### Scenario: Past a field's bound

- **WHEN** a field has 501 choices, 1,001 box entries, a 257-byte `/DA`, a drawing that unpacks past 32 MiB, or 51 entries sharing one drawing
- **THEN** that field is listed as left as it is, and the rest of the form can be filled

#### Scenario: Answers past the text work

- **WHEN** a job's changed fields would make qpdf redraw more than 32 MiB of text and drawings
- **THEN** the job stops before writing with the shared output-limit sentence and no file

#### Scenario: Deep and looping trees

- **WHEN** a field's parent chain loops or is more than 32 deep, or a box is not reached from the form's field list
- **THEN** that field is listed as left as it is, and reading finishes in time proportional to the file

### Requirement: Working, done and failed

While the job runs the page SHALL show "Reading the file", then the writing progress, with Cancel. When done it SHALL show the result block with `report-filled.pdf`, its size, Download and the result notes. A failure SHALL say what happened in one sentence with "Go back to your file", keeping the answers. (SPEC.md: Tool page anatomy, 6; States every tool handles)

#### Scenario: A job runs to the end

- **WHEN** a visitor fills `form.pdf`
- **THEN** progress is shown with Cancel, then "Your filled-in form is ready", `form-filled.pdf` with its size, Download, and the result notes

#### Scenario: Cancel keeps the answers

- **WHEN** the visitor presses Cancel while the job runs
- **THEN** the job stops, the file and its fields are listed with the answers as typed, and the main button can be used again

#### Scenario: Start again forgets the answers

- **WHEN** the visitor presses "Start again" after the result
- **THEN** the page is empty, and no answer is held in the page or a worker

### Requirement: Nothing is uploaded

No request SHALL carry the file's contents, its name, a field's name, label or value, an answer or a password, and no page, worker or error message SHALL hold or log them. Answers SHALL never be written to storage or the address. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the end-to-end test fills `qz7form.pdf`, a protected form with `SECRET-` field names, tooltips and values, opened with its password, typing `SECRET-ANSWER` and choosing options, and picks `qz7none.pdf` (no fields) and `qz7xfa.pdf` (turned away)
- **THEN** no request, header, title, storage entry, address or console line holds any file name or stem, the password, any marked string or any answer, plain or URL-encoded, and every request is in the allowlist read from the build

#### Scenario: Error messages

- **WHEN** the engine fails, refuses an answer or stops at a bound in the unit tests
- **THEN** no thrown message holds a field name, label, value, answer, password or file name

### Requirement: Which requests can differ

Which site files the page fetches SHALL depend on the tool only: the read set (qpdf) and the draw set after every pick, and the job set in every job. Every job SHALL run the same steps whatever was changed. The differences in the qpdf instance count at read time, and that starting a job shows a field was changed, SHALL be named. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The uniform-requests test

- **WHEN** `uniform-requests.spec.ts` runs `/fill-pdf-form` with `form.pdf`, `fill-kinds.pdf`, `text.pdf` (no fields), `fill-xfa.pdf`, `damaged-xref.pdf` and `password.pdf`
- **THEN** each phase fetches the same set of files for every input, apart from the named instance count at read time

#### Scenario: The same job whatever was changed

- **WHEN** one job changes only a check box and another changes text boxes on several pages
- **THEN** both start the same number of qpdf instances

#### Scenario: The differences are named

- **WHEN** the pull request is opened and the Privacy draft is built
- **THEN** both say that the qpdf instance count can tell whether a picked file was damaged, waiting for a password or too large to check, that it does not follow how many fields the file has, and that starting a job tells GitHub the file had a field to fill and the visitor changed one

### Requirement: Keyboard and screen reader

The whole flow SHALL work with a keyboard alone and with a screen reader, every control at least 44px tall and labelled, each radio group a group with its name. (SPEC.md: Definition of done, Each tool; What we are building, rule 5)

#### Scenario: Keyboard only

- **WHEN** a keyboard user chooses `fill-kinds.pdf`, types into a text field, ticks a check box with Space, moves through a radio group with the arrow keys, picks a drop-down choice, tabs to the main button and presses Enter
- **THEN** the job runs and the result is reached without a mouse, with a visible focus outline at each step; Enter in a text field does not start the job

#### Scenario: Screen reader

- **WHEN** a screen reader user reads the list of `fill-kinds.pdf`
- **THEN** each page heading is read, each control is read with its label, its limit and its state, each radio group with its name, each left field with its reason, and a refused answer's sentence is read with its field

### Requirement: Page text and the Privacy draft

The text below the tool SHALL be 250 to 500 words, marked as a draft for the owner, plain, with nothing from the banned patterns. The Privacy draft SHALL gain a Fill a form paragraph and the request sentences, guarded by a test. (SPEC.md: Tool page anatomy, 7; How the words should read; Banned patterns; Privacy, limits and security, Whole site)

#### Scenario: What the text says

- **WHEN** the text is written
- **THEN** it says which fields can be filled and which are left as they are and why; that typed answers take Western European letters for now; that the form still works afterwards; that fields cannot be filled on the page picture yet; that a form made with XFA has that part removed; that a digital signature stops being valid; that the new file has no password and no restrictions; and to fill only forms the visitor may change

#### Scenario: The Privacy paragraph

- **WHEN** the site is built
- **THEN** the Privacy draft says, marked as a draft: the field names and values are read in the page's worker and shown on the page; typed answers stay in the page and its workers, are sent to nothing, are kept through Cancel and a failure, and are forgotten on "Start again", when the file is removed or replaced and when the page is left; the answers become the file's field values and drawing; and the request sentences above

#### Scenario: The text is built

- **WHEN** the site is built
- **THEN** `/fill-pdf-form` holds the text as plain HTML with the draft mark, the question "Why can some fields not be filled?", and no banned word or pattern
