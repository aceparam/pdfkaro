# fill-pdf-form Specification

## Purpose
What the Fill a form tool at `/fill-pdf-form` does: listing a PDF form's fields as plain inputs, filling the text boxes, check boxes, radio buttons and drop-downs it can draw as a reader shows them, leaving the rest as they are with a reason, and giving back a file whose form still works, with every state the page shows and no file data leaving the browser. Its scope is the owner's (CLAUDE.md: Owner decisions, 1 Dec 2026).

## Requirements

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

While the engine loads and reads the file, its row SHALL show "Getting ready". Once read, the row SHALL show the name, page count and size with the first page's thumbnail and any shared large-file notice, followed by the heading "Fields in this form", the fields, then "Fill in and download". Focus SHALL move to that heading. (SPEC.md: Tool page anatomy, 4 and 5; States every tool handles, Engine loading; CLAUDE.md: Owner decisions, 1 Dec 2026, "A plain list")

#### Scenario: A file being read

- **WHEN** a file has been chosen and the engine has not finished loading or reading it
- **THEN** its row shows "Getting ready", no field is shown, and the main button is shown but cannot be used yet

#### Scenario: A form has been read

- **WHEN** `form.pdf` has been read
- **THEN** its row shows "1 page" and its size; under "Fields in this form" and "Page 1" a text field labelled "name" holds "Sample text" and a check box labelled "agree" is not ticked; and focus is on "Fields in this form"

#### Scenario: A large file

- **WHEN** a visitor chooses the 110 MB file made by `make-large.mjs`
- **THEN** the large-file notice is shown by the file's row, above the list, and the file is listed with its fields or as having none

### Requirement: Which fields are listed, and how they are named

Every field with a box that can be seen on a page SHALL be listed once, at the first page it appears on, in page order and then in the order of that page's boxes, under a heading naming the page. A field SHALL be labelled by its tooltip, else its full name; a field with neither SHALL be named by its place in the list. Push buttons and fields with no visible box SHALL NOT be listed. (CLAUDE.md: Owner decisions, 1 Dec 2026, "A plain list")

#### Scenario: Labels

- **WHEN** `fill-kinds.pdf` is read
- **THEN** a field with the tooltip "Your full name" is labelled "Your full name", a field `line1` under a parent `address` with no tooltip is labelled "address.line1", and a field with no name or tooltip is labelled "Field" with its number in the list

#### Scenario: A field on two pages

- **WHEN** a field has boxes on pages 1 and 3
- **THEN** it is listed once, under "Page 1", with "Also on page 3" read with its control, and an answer given to it shows in both boxes of the new file

#### Scenario: Not listed

- **WHEN** a form holds a push button, a field whose every box is hidden, and a field with no box on any page
- **THEN** none of them is listed

#### Scenario: A hostile label

- **WHEN** a field's tooltip is 5,000 characters long and holds control characters and characters that change text direction, or 2,000 fields share one 60 MB name
- **THEN** each label is cut to 200 characters with "…", each such character is shown as "�", the label is shown as text, never as markup, and reading finishes in time proportional to the file

### Requirement: What each kind of field shows

Each field that can be filled SHALL show what the file holds now, as an ordinary control: a text box as a one-line text field, a check box as a check box, a radio group as radio buttons in a group named by the field, a drop-down as a drop-down of its choices, each named by the form's own shown word. Every control SHALL fit the column at 360px. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices"; SPEC.md: What we are building, rule 5)

#### Scenario: A text box

- **WHEN** a one-line, left-aligned text box holds "Old"
- **THEN** it is a text field holding "Old", and a field with a limit of 9 characters says "Up to 9 characters."

#### Scenario: Boxes of several lines, letter boxes, centred and right-aligned boxes

- **WHEN** `fill-kinds.pdf` is read, with its several-line, letter-box (`/MaxLen 5`), centred and right-aligned boxes (CLAUDE.md: Owner decisions, 1 Dec 2026, "Ship now, draw next")
- **THEN** each is a one-line text field holding its current value, the letter box says "Up to 5 characters.", and a keyboard or screen reader user reaches and hears each exactly as any other text field, with its label and limit

#### Scenario: A field whose font takes plain letters only

- **WHEN** a text field's font is not a Windows Western one, such as an Arial with a Mac Roman base (CLAUDE.md: Owner decisions, 1 Dec 2026, "English characters only")
- **THEN** it says "This field takes English letters, numbers and common marks only.", and an answer with "é" is refused beside it

#### Scenario: A field where qpdf would curl straight quotes

- **WHEN** a text field's font has no base encoding or `/StandardEncoding`, where qpdf would draw `'` and `` ` `` as curly quotes (CLAUDE.md: Owner decisions, 2 Dec 2026, "Refuse them there")
- **THEN** it says "This field takes English letters, numbers and common marks only, but not apostrophes or the backtick (`).", and an answer with "O'Brien" is refused beside it with "Apostrophes cannot be used in this field."

#### Scenario: A radio group

- **WHEN** a radio group `size` has buttons whose export words are "Small" and "Large", and "Small" is chosen
- **THEN** it is a group named "size" holding two radio buttons, "Small" (chosen) and "Large"; a radio button with no export word is named by its state name as written

#### Scenario: A drop-down

- **WHEN** a drop-down offers "India", "France" and "Peru" and holds "India"
- **THEN** it is a drop-down of those three, as wide as the column, with "India" chosen; a drop-down whose current value is none of its choices starts on "No choice", which counts as unchanged; a choice 200 characters long causes no sideways scroll at 360px

#### Scenario: A required field

- **WHEN** a field is marked as required in the form
- **THEN** its label ends with "(required)", and the main button does not wait for it

### Requirement: Fields listed but left as they are

Signature fields, fields that run scripts and list boxes SHALL be listed with their reason, as the owner decided. Fields set not to be changed and fields this tool cannot fill safely SHALL be listed the same way. Each SHALL be left exactly as it is in the new file. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices", "List, leave for now" and "Ship now, draw next"; SPEC.md: What we are building, rule 4)

#### Scenario: The owner's reasons

- **WHEN** `fill-kinds.pdf` is read
- **THEN** its signature field says "A signature field. Left as it is. You can sign it in a PDF reader afterwards.", its field with a keystroke script "This field runs a script. Left as it is. You can fill it in a PDF reader afterwards.", and its list box "This tool cannot fill this kind of field yet. Left as it is. You can fill it in a PDF reader afterwards."

#### Scenario: A box of several lines holding a line break

- **WHEN** a several-line box's current value holds a line break
- **THEN** it says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", as the page's field takes one line, while a several-line box of the same form holding no line break is filled

#### Scenario: This tool's reasons

- **WHEN** `fill-kinds.pdf` is read
- **THEN** its read-only field says "The form does not allow changes to this field.", and its password, rich-text, subset-font and differing-words drop-down fields, the field whose drawing shows `SECRET-OLD`, a picture or an inline picture outside its text part, and the field whose box holds its own value each say "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards."

#### Scenario: Boxes the tool cannot measure or place

- **WHEN** a centred box's font has no widths and is not a standard font, a letter box has no `/MaxLen`, a right-aligned box with no drawing is turned a quarter by its settings, a box's alignment (`/Q`) is not 0, 1 or 2, a box's drawing leaves a text object open before its text part, or a letter box's drawing with no text part does not close what it opens
- **THEN** each says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards."

#### Scenario: A font entry that is not a font

- **WHEN** a text box's own drawing lists its font name with a number or a stream (direct, or a reference to a stream), while the form's font list names a Helvetica with WinAnsi encoding of the same name, for a left-aligned box qpdf would draw and for a centred box this tool would draw
- **THEN** each says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", and is left byte for byte, as qpdf would draw with that entry and not with the form's font; where the drawing lists the name as `null`, the form's Helvetica is used and the box can be filled as before

#### Scenario: Marked content beside the text part

- **WHEN** a text box's drawing wraps its text part in other marked content whose `/ActualText` holds its old value, or marks a part of its drawing for a layer
- **THEN** it says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", whether this tool or qpdf would draw it, so the old value is never kept beside the answer

#### Scenario: Left exactly as they were

- **WHEN** a visitor fills one text box of `fill-kinds.pdf`
- **THEN** in the new file every other field holds its old value and its old drawing byte for byte, including the several-line, letter-box, centred and right-aligned fields and the other field sharing the filled field's drawing, which does not show the answer

#### Scenario: Nothing can be filled

- **WHEN** a form's every listed field is left as it is
- **THEN** the fields are listed with their reasons, and the main button cannot be used, with "None of these fields can be filled here."

#### Scenario: Fonts found the same way in every place

- **WHEN** a text box has no drawing of its own and its font is in the form's font list, or its drawing lists its font as a font
- **THEN** that font decides the field's characters and, for a box this tool draws, its widths, whichever of the field's checks and drawing steps uses it, so one field is never judged by one font and drawn with another

#### Scenario: Fields this tool cannot fill safely

- **WHEN** a field's font cannot be measured, a several-line value holds a line break, its drawing has marked content beside its text part, or its drawing's font list names its font with something that is not a font
- **THEN** the field is listed with its reason and left exactly as it is in the new file

### Requirement: Where a field's font is found

A field's font SHALL be found where qpdf takes it when it draws: the field's own drawing's font list first, then the form's font list (`/AcroForm /DR`), the second only when the first has no entry of that name, an entry of `null` or a reference to a missing object counting as none. (SPEC.md: What we are building, rule 4)

#### Scenario: The drawing's own font comes first

- **WHEN** a field's own drawing lists its font and the form's font list lists another font of the same name
- **THEN** the field is judged by the font in its own drawing

### Requirement: The answers it takes

A typed answer SHALL take only its field's characters (the Western European set, or plain ASCII where the field's font draws only that), on one line, up to the field's limit and at most 1,000 characters; anything else SHALL be refused beside the field, and the engine SHALL check every answer again. A radio group or drop-down SHALL take one of its listed choices. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Western European only" and "English characters only")

#### Scenario: Other letters are typed

- **WHEN** a visitor types "नमस्ते" into a text field
- **THEN** the field says "Some characters cannot be used. Other letters cannot be typed here yet.", the note under "Fields in this form" names the letters it takes, and the main button cannot be used while it does

#### Scenario: Too long

- **WHEN** a visitor types 10 characters into a field with a limit of 9
- **THEN** the field says "This answer has 10 characters. Use 9 or fewer.", and the main button cannot be used while it does

#### Scenario: The current value is in another script

- **WHEN** a text field already holds a Hindi value drawn in the form's own font, and the visitor does not change it
- **THEN** it is listed holding that value, is not counted as changed, and is left exactly as it was in the new file

#### Scenario: An answer the page did not check

- **WHEN** a job arrives with an answer for a field that is left as it is, a choice that is not listed, a text the rule refuses, or a field count or form key that differs from the engine's own reading
- **THEN** the engine refuses the job before writing, with the shared refused-answer sentence and "Go back to your file", and nothing of the answer is in the message

### Requirement: The main button waits for a change

"Fill in and download" SHALL wait until at least one answer differs from what the file holds, with a sentence tied to it; while an answer has a problem, the sentence SHALL name the first such field and its page. Changing an answer back SHALL make it wait again. (SPEC.md: Tool page anatomy, 5; CLAUDE.md: Questions waiting for the owner, "Waiting main buttons")

#### Scenario: Nothing changed yet

- **WHEN** `form.pdf` has been read and no field has been changed
- **THEN** the main button cannot be used, and "Change at least one field first." is tied to it

#### Scenario: A field with a problem

- **WHEN** the field "Email address" on page 2 holds a refused character
- **THEN** "“Email address” on page 2 needs a change." is tied to the main button

#### Scenario: One field changed

- **WHEN** the visitor ticks "agree"
- **THEN** the main button can be used

### Requirement: What the new file holds

The new file SHALL hold each changed answer as the field's value, drawn in its box so every reader shows it, and every check box and radio button in the chosen state. Everything else SHALL be left as it was. The form SHALL still work, so answers can be changed later in any reader. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Keep the form"; SPEC.md: Definition of done, Each tool)

#### Scenario: A text answer

- **WHEN** a visitor changes "name" in `form.pdf` to "Zoë Smith €5" and fills it in
- **THEN** the new file's field `name` holds "Zoë Smith €5", its box draws that text inside the field's own border and background, text extraction finds it, and the file still has its form with `name` and `agree`

#### Scenario: A field with no drawing

- **WHEN** a field with no drawing of its own, whose font is in the form's resources, is filled
- **THEN** its box draws the answer in that font and colour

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

- **WHEN** `fill-xfa.pdf`, made with XFA and ordinary fields, is filled (CLAUDE.md: Owner decisions, 1 Dec 2026, "Remove the XFA part")
- **THEN** its XFA part and its copy of the old answers are removed, its ordinary fields hold the answers, and the result notes say that a form also made with XFA has that part removed

#### Scenario: The output name and check

- **WHEN** `form.pdf` is filled
- **THEN** the download is named `form-filled.pdf`, passes `qpdf --check`, has no password and no restrictions, and keeps no earlier saved version of the file

### Requirement: Back to the file after the result

The result SHALL offer "Go back to your file", which SHALL list the file again with the answers kept and move focus to the main button. A protected form SHALL ask for its password again first, with focus on the password field, and SHALL keep its answers only when the same form is read. (The agent's choice at stage 2, an owner question.)

#### Scenario: Back to the file after the result

- **WHEN** the visitor presses "Go back to your file" in the result
- **THEN** the file and its fields are listed with the answers as typed, focus is on the main button, and a changed answer can be filled again

#### Scenario: Back to a protected form after the result

- **WHEN** the visitor presses "Go back to your file" in the result of a protected form
- **THEN** its password is asked for again with focus on the password field; once typed, the same form is read and its answers are kept, and focus moves to the main button

#### Scenario: A different form read after going back

- **WHEN** the file is read again after going back and gives a different form (another field list)
- **THEN** the answers are cleared, as for any new form

### Requirement: A file that needs a password

When the file needs a password, the page SHALL ask for it in a labelled field naming the file, with the note that the password stays in the browser; a wrong one SHALL be reported and the field kept. A file with restrictions only SHALL ask for no password. The new file SHALL have no password and no restrictions. (SPEC.md: States every tool handles, Password needed)

#### Scenario: A protected form

- **WHEN** a visitor chooses a protected form and types its password
- **THEN** its fields are listed, and the filled file opens with no password

#### Scenario: A file with restrictions only

- **WHEN** a visitor chooses `restricted.pdf`
- **THEN** no password is asked for

### Requirement: Files with no fields, or turned away

A file with no field to list SHALL be shown as having no fields to fill, with "Choose another file" and the main button held. A form made with XFA alone, a file with more than 2,000 fields, or one whose parts pass the reading limit SHALL be turned away, each with its own advice naming the limit. A damaged file SHALL show the shared damaged notice with its link to Repair PDF. (SPEC.md: States every tool handles; What we are building, rule 4)

#### Scenario: No fields

- **WHEN** a visitor chooses `text.pdf`
- **THEN** the page says "text.pdf has no form fields to fill." and "This tool fills in the fields a form already has. It cannot add new ones.", with "Choose another file"

#### Scenario: Turned away, each reason in its own words

- **WHEN** a visitor chooses a form made with XFA alone (CLAUDE.md: Owner decisions, 1 Dec 2026, "Remove the XFA part"), a form of 2,001 fields, or `compress-json-bomb.pdf`
- **THEN** the page says "<name> cannot be filled in by this tool." with, in turn, "It is a form made with Adobe's XFA alone, which this tool cannot read. …", "It has more than 2,000 fields, more than this tool can list. …" or "This form is too large for this tool to check. …", and "Choose another file"

#### Scenario: A damaged file

- **WHEN** a visitor chooses `damaged-xref.pdf`
- **THEN** the page says "damaged-xref.pdf is damaged and cannot be read.", with "Choose another file" and the sentence and link to Repair PDF

### Requirement: Long forms on a phone

The field list SHALL show 200 fields at first and add more with a button naming how many it will add, moving focus to the first field added, so a long form does not hold up the page. (SPEC.md: What we are building, rule 5; Definition of done, Each tool, 100 ms)

#### Scenario: A form of 2,000 fields

- **WHEN** a form of 2,000 fields is read on a screen 360px wide with the CPU slowed four times
- **THEN** 200 fields are shown, "Show the next 200 fields" adds 200 more and moves focus to the first of them, nothing scrolls sideways, typing in a field draws only that field again, and no task of the page's own code takes more than 100 ms

### Requirement: Bounded work on hostile files

Before qpdf draws anything, the engine SHALL count each of the bounds named in the scenario below and stop at the first passed, so the read and the job take time and memory in proportion to the file. (SPEC.md: Privacy, limits and security; Definition of done, 100 ms)


#### Scenario: The bounds counted

- **WHEN** a form is read or filled
- **THEN** the engine counts, and stops at the first passed: 100,000 box entries in all; 1 MiB of full field names, as qpdf builds one for every field; 2,000 fields listed; 500 choices in one field and 20,000 in all; 1,000 box entries for one field; a `/DA` of 256 bytes; a current value within its field's limit; 32 MiB of field text and drawings to redraw, counted per box entry; and the copies qpdf makes of a shared font list or resources for each changed box it draws with a font found only in the form's own font list

#### Scenario: Past a whole-file bound

- **WHEN** a crafted file has 100,001 box entries, or 2,001 fields to list
- **THEN** it is turned away when read, in time proportional to its size

#### Scenario: Long field names shared by many fields

- **WHEN** a crafted file's 2,000 fields share one parent whose name is 2 MB, 6 MB or 60 MB long
- **THEN** it is turned away when read (the count itself adds next to nothing; the read follows the file's size: 0.68 s for the 2.4 MB file, 13.5 s for the 63 MB one, measured in Node), with "This form is too large for this tool to check.", and no qpdf drawing call is made; the five real forms of the design's measurements are far below the bound

#### Scenario: A field tree too deep to count, or a looping chain

- **WHEN** a crafted file holds a `/Kids` tree that goes on more than 32 levels below `/Fields`, or a field whose `/Parent` chain is longer than 32, loops, or holds a `/Parent` given inline rather than as a reference, wherever it is entered
- **THEN** it is turned away when read as too large to check, with no qpdf drawing call, as the names qpdf would build cannot be counted

#### Scenario: Past a field's bound

- **WHEN** a field has 501 choices, 1,001 box entries, a 257-byte `/DA`, a current value longer than its limit, or a drawing that unpacks past 32 MiB
- **THEN** that field is listed as left as it is, and the rest of the form can be filled

#### Scenario: Many entries over one drawing

- **WHEN** five fields of forty box entries each share one drawing and all five are changed
- **THEN** each changed box is drawn once on its own copy, the text work is counted per box drawn, and the job gives the file or stops with the shared output-limit sentence

#### Scenario: One box listed many times

- **WHEN** one changed box is listed 300 times on its page's list of boxes, or on several pages
- **THEN** it is drawn once, every listing in the new file shows the answer once, and the job gives the file

#### Scenario: Answers past the text work

- **WHEN** a job's changed fields would make qpdf redraw more than 32 MiB of text and drawings
- **THEN** the job stops before writing with the shared output-limit sentence and no file

#### Scenario: Deep and looping trees

- **WHEN** a box is not reached from the form's field list
- **THEN** that field is listed as left as it is; a chain that loops or is more than 32 deep turns the whole file away, as the scenario "A field tree too deep to count, or a looping chain" says

#### Scenario: A field drawing that unpacks to a bomb

- **WHEN** a one-page form's text field has a drawing that unpacks to 1 GiB (a 1 MB file), beside an ordinary text field
- **THEN** the drawing is unpacked only until it passes the 32 MiB text work, the field is listed as left as it is and the other field can be filled; the read and a job filling the other field each finish in well under a second in Node with no more than about 100 MB above the test's own memory, qpdf is never asked to unpack the drawing, and qpdf starts as many instances as for any other form (on the earlier build the read took 1.9 s at a 1.16 GB peak and the job 3.4 s at 1.24 GB)

#### Scenario: Drawings unpacked as before

- **WHEN** every fixture and the five real forms of the design's measurements are read and the first field that can be filled is filled
- **THEN** every drawing comes out byte for byte as qpdf unpacked it before, and every listed field, reason and new file is the same as on the earlier build, the trailer `/ID` included with the clock fixed

#### Scenario: A damaged drawing beside good ones

- **WHEN** a form holds one drawing whose data qpdf cannot unpack at all (raw deflate with no header), one whose Flate data ends early, and one with an `/F` key, beside fields with ordinary drawings
- **THEN** those three fields are listed as left as they are and every other field can be filled (on the earlier build the first drawing left every field with a drawing, and the second and third were filled from what qpdf read)

#### Scenario: A drawing whose predictor asks for huge rows

- **WHEN** a field's drawing is Flate with `/DecodeParms << /Predictor 12 /Columns 500000000 >>`, beside an ordinary field
- **THEN** the drawing is not read, the field is listed as left as it is and the other field can be filled; the read and a job filling the other field each stay within about 150 MB of the test's own memory (on the earlier build the read peaked at 1.64 GB, and the read and job at 2.55 GB)

#### Scenario: Raw drawing data past the text work

- **WHEN** the drawings a form's fields need state more than 32 MiB of raw data together
- **THEN** every field with a drawing is listed as left as it is, as when their unpacked size passes the text work, qpdf is not asked for their data, and the same number of qpdf instances is started as for any other form

#### Scenario: Many changed boxes over one shared font list

- **WHEN** 1,000 changed boxes each have their own drawing, the drawings share one font list of 30,000 entries (given by reference, through shared resources or each drawing's own), and the field font is found only in the form's own font list; or 2,000 such boxes share a list of 100,000 entries
- **THEN** the copies qpdf would make of that list for each box are counted before qpdf is called, the copy bound is passed and the job stops with the shared output-limit sentence and no file, in time close to that of reading the file, qpdf is never asked to draw, and the job starts four qpdf instances, as any job refused before writing does (on the earlier build the first ran 14.9 s at 1.39 GB, then the output limit, and the second 32 s at 2.24 GB, then qpdf failed)

#### Scenario: A shared font list that holds the field font

- **WHEN** the same 1,000 boxes share a font list of 30,000 entries that also names the field font
- **THEN** nothing is counted, as qpdf draws with that entry and copies nothing, and the job gives the file as before

#### Scenario: Ordinary forms and qpdf's copies

- **WHEN** the fixtures and the five real forms are filled, every field that can be filled changed
- **THEN** the copy count is 0, as none of their boxes qpdf draws takes its font only from the form's own font list, and each gives the same file as before


### Requirement: Field drawings unpacked by the site's own decoder

Field drawings SHALL be unpacked by the site's own decoder from their raw data, every byte counted against the 32 MiB as it is made, never by qpdf; each drawing SHALL be judged by itself. (SPEC.md: Privacy, limits and security)

#### Scenario: One drawing cannot be unpacked

- **WHEN** one field's drawing is damaged or past the text work and the others are sound
- **THEN** only that field is left with its reason, and the others can be filled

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
- **THEN** the page is empty, and no answer, nor any count kept of one, is held in the page or a worker

#### Scenario: Leaving the page forgets the answers

- **WHEN** the visitor leaves the page after typing answers and comes back with Back
- **THEN** no answer is shown or held, and no field holds one

### Requirement: Nothing is uploaded

No request SHALL carry the file's contents, its name, a field's name, label or value, an answer or a password, and no page, worker or error message SHALL hold or log them. Answers SHALL go only to the tool's worker, never to PDF.js's, and never be written to storage or the address. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the end-to-end test fills `qz7form.pdf`, a protected form with `SECRET-` field names, tooltips and values, opened with its password, typing `SECRET-ANSWER` and choosing options, and picks `qz7none.pdf` (no fields) and `qz7xfa.pdf` (turned away)
- **THEN** no request, header, title, storage entry, address or console line holds any file name or stem, the password, any marked string or any answer, plain or URL-encoded, and every request is in the allowlist read from the build

#### Scenario: Error messages

- **WHEN** the engine fails, refuses an answer or stops at a bound in the unit tests
- **THEN** no thrown message holds a field name, label, value, answer, password or file name

### Requirement: Which requests can differ

Which site files the page fetches SHALL depend on the tool only: qpdf and `fflate` with the draw set after every pick, and qpdf and `fflate` in every job, whatever the file and whether its drawings are unpacked. The qpdf instance count at read time SHALL be the same for every file qpdf opens; every job that writes SHALL start the same number whatever was changed. The remaining differences SHALL be named. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The uniform-requests test

- **WHEN** `uniform-requests.spec.ts` runs `/fill-pdf-form` with `form.pdf`, `fill-kinds.pdf`, `text.pdf` (no fields), `fill-xfa.pdf`, an XFA-only form, a 2,001-field form, `damaged-xref.pdf`, `password.pdf`, a form whose field drawing unpacks to 1 GiB (with a job filling its other field) and a form of damaged and ordinary field drawings, the last two built in the test
- **THEN** each phase fetches the same set of files for every input, apart from the named instance count of a damaged file or one waiting for its password

#### Scenario: Instance counts

- **WHEN** a ready form, a file with no fields, an XFA-only form, a 2,001-field form, a file of 100,001 entries and a file past the reading limit are read, and jobs change only a check box or text boxes on several pages
- **THEN** each read starts five qpdf instances, each job that writes starts seven, and a job refused before writing starts four

#### Scenario: The differences are named

- **WHEN** the pull request is opened and the Privacy draft is built
- **THEN** both say that the qpdf instance count can tell whether a picked file was damaged or waiting for a password, that it does not follow how many fields the file has, and that starting a job tells GitHub the file had a field to fill and the visitor changed one

#### Scenario: The decoder is fetched for every file

- **WHEN** a form, a file with no fields, a damaged file, a file waiting for its password and a form whose drawing unpacks past the text work are picked
- **THEN** `fflate` and the shared decoder's file are fetched after each pick, before the file is read, and in every job, and no request depends on whether a drawing was unpacked

### Requirement: Keyboard and screen reader

The whole flow SHALL work with a keyboard alone and with a screen reader, every control at least 44px tall and labelled, each radio group a group with its name. (SPEC.md: Definition of done, Each tool; What we are building, rule 5)

#### Scenario: Keyboard only

- **WHEN** a keyboard user chooses `fill-kinds.pdf`, types into a text field and presses Enter, ticks a check box with Space, moves through a radio group with the arrow keys, picks a drop-down choice, tabs to the main button and presses Enter
- **THEN** Enter in a text field moves to the next control (the main button after the last field) and never starts the job, except while a word is being composed, which it leaves alone; the job runs and the result is reached without a mouse, with a visible focus outline at each step

#### Scenario: Screen reader

- **WHEN** a screen reader user reads the list of `fill-kinds.pdf`
- **THEN** "Fields in this form" and each page heading are read, each control with its label, its limit, "Also on page …" where it has it and its state, each radio group with its name, each left field with its reason as text, and a refused answer's sentence with its field

### Requirement: Page text and the Privacy draft

The text below the tool SHALL be 250 to 500 words, marked as a draft for the owner, plain, with nothing from the banned patterns. The Privacy draft SHALL gain form answers in its short list, a Fill a form paragraph and the request sentences, guarded by a test. (SPEC.md: Tool page anatomy, 7; How the words should read; Banned patterns; Privacy, limits and security, Whole site)

#### Scenario: What the text says

- **WHEN** the text is written
- **THEN** it says which fields can be filled (text boxes, check boxes, radio buttons and drop-down lists), and which are left as they are and why, naming only those still left; that in a box of several lines the answer is typed on one line and split into lines to fit the box; that an answer longer than its box is saved whole in the field while the box shows and prints only what fits, that some boxes make the text smaller first, and to check the new file before printing or sending it; that typed answers take Western European letters for now and are not sent anywhere; that the form still works afterwards; that fields cannot be filled on the page picture yet; that a form made with XFA has that part removed; that a form with a submit button or scripts can still send its answers in a reader that runs them; that a digital signature stops being valid; that the new file has no password and no restrictions; and to fill only forms the visitor may change

#### Scenario: The Privacy paragraph

- **WHEN** the site is built
- **THEN** the Privacy draft says, marked as a draft: form answers are kept in the page, in its short list; field names, tooltips, current values and choice words are read in the tool's worker and shown on the page; the page shows the file's own field names and current values; typed answers are used only by the page and the job's fresh tool worker, never PDF.js's, are kept through Cancel, a failure, "Go back to your file" and after the result, and are forgotten on "Start again", when the file is removed, replaced or read again as a different form, and when the page is left, without claiming they are wiped at the exact moment the page is left; a sentence about a refused answer may name up to three of its characters, on the page only; the page asks the browser not to remember or suggest answers, but some browsers may still offer saved details, which may be copied to the browser account; the new file holds every answer and every other field's value as it was, hidden fields included, has no password, has its XFA part removed and keeps no earlier saved version, while signature data stays; scripts and submit buttons stay and can send the answers in a reader that runs them; and the request sentences above

#### Scenario: The text is built

- **WHEN** the site is built
- **THEN** `/fill-pdf-form` holds the text as plain HTML with the draft mark, the questions "Why can some fields not be filled?", "What if my answer is longer than its box?" and "Are my answers sent anywhere?", and no banned word or pattern

### Requirement: Aligned boxes are drawn where readers put them

When a widget of a changed text box is centred or right-aligned, the new file SHALL draw the answer in that widget measured with the box's own font, centred or ending two border widths from the right edge, on the baseline qpdf uses for one-line boxes. An answer wider than the room SHALL start at the left inset. Drop-downs and the field's other widgets SHALL be drawn as before. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Ship now, draw next"; SPEC.md: Definition of done, Each tool)

#### Scenario: A centred box

- **WHEN** a visitor fills `fill-kinds.pdf`'s centred box with "Zoë 42"
- **THEN** the field's value is "Zoë 42", its box draws it with equal room on both sides, measured with the box's Helvetica, and PDF.js's text extraction finds "Zoë 42" there

#### Scenario: A right-aligned box

- **WHEN** a visitor fills the right-aligned box with "12,345.67"
- **THEN** the drawn text ends two points from the box's right edge, clear of a 1 point border (the border's width read from `/BS /W`, else `/Border`, at least 1 point), and six points from it in a box whose border is 3 points wide

#### Scenario: A centred drop-down stays as before

- **WHEN** a visitor chooses "Peru" in a centred drop-down
- **THEN** its box is drawn exactly as before this change, with "Peru" at the left

#### Scenario: One field, two alignments

- **WHEN** a field has a centred widget and a left-aligned widget, and a visitor fills it
- **THEN** the centred widget is drawn centred by this tool, the left-aligned widget is drawn as before this change, and the field's value is the answer

#### Scenario: Too wide

- **WHEN** a right-aligned box 60 points wide is given an answer 200 points wide at its size
- **THEN** the answer is drawn from two points inside the box's left edge, the box shows what fits, and the field's value holds the whole answer

### Requirement: Letter boxes put one character in each cell

When a changed text box is a comb, the new file SHALL divide it into as many equal cells as its `/MaxLen` and draw each character of the answer centred in its own cell, starting at the first cell, or moved by whole cells for a centred or right-aligned comb. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Ship now, draw next")

#### Scenario: A letter box

- **WHEN** a visitor types "AB1" into `fill-kinds.pdf`'s letter box of 5 cells
- **THEN** "A", "B" and "1" are each drawn centred in the first three of five equal cells, and the field's value is "AB1"

#### Scenario: Cell lines kept

- **WHEN** a letter box's own drawing holds only its border and cell lines, as on IRS Form 1040
- **THEN** the box is filled, its border and cell lines are kept byte for byte, set apart so nothing they set reaches the characters, and the characters are drawn after them

### Requirement: Boxes of several lines wrap the answer

When a changed text box is of several lines, the new file SHALL draw the answer in lines from the top of the box, broken at spaces to fit its width (a word wider than the box broken where it no longer fits), each line placed by the box's alignment. Every line SHALL hold at least one character, so a box never holds more lines than its answer has characters. Lines below the box SHALL not be drawn. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Ship now, draw next"; owner question 2)

#### Scenario: A long address

- **WHEN** a visitor types an 82-character address into `fill-kinds.pdf`'s several-line box
- **THEN** it is drawn on as many lines as it needs, each within the box's width, broken at spaces, and the field's value is the address as typed, on one line

#### Scenario: A box narrower than one letter

- **WHEN** a several-line box has no room inside its padding, or every letter of the answer is wider than its room even at 4 points
- **THEN** each line holds one character, the lines below the box are not drawn, and the job gives the file

#### Scenario: Line breaks cannot be typed

- **WHEN** a visitor presses Enter in a several-line box's field
- **THEN** focus moves to the next control, as in every text field of the list, and no line break is added

### Requirement: Text in boxes that size their own

When a drawn box asks readers to size its text (`/DA` size 0), the text SHALL be at most 11 points, made smaller in hundredths of a point to fit the box's height and, on one line or in a cell, the answer's width; in a box of several lines, the largest size from 11 down to 4 points, in half points, at which the lines fit. It SHALL never be smaller than 4 points. (SPEC.md: Definition of done, Each tool)

#### Scenario: A small box

- **WHEN** a centred box 100 by 11 points with size 0 is given a 49-character answer
- **THEN** the text is drawn smaller than 11 points so it fits the box's height, down to 4 points, and the field's value holds the whole answer

#### Scenario: An answer with no width

- **WHEN** a box with size 0, 2 points wide, is given an answer whose characters all have width 0 in its font
- **THEN** the size comes from the box's height alone, and every number in the drawing is a finite number

#### Scenario: A box of several lines that fills up

- **WHEN** a several-line box 200 by 40 points with size 0 is given 600 characters
- **THEN** the text is drawn at the largest half-point size from 11 down to 4 at which every line fits, or at 4 points with the lines that fit

### Requirement: Drawn boxes keep everything else

A drawn box's old drawing SHALL be kept byte for byte outside its text part, with only that part replaced; a drawing with no text part that shows nothing SHALL be kept byte for byte in its own saved state, the text part after it. The answer SHALL be drawn with its own text state. No other field, drawing or box SHALL change. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Keep the form"; SPEC.md: Definition of done, Each tool)

#### Scenario: A box with no drawing

- **WHEN** a visitor fills a centred box that has no drawing of its own
- **THEN** it gets a new drawing the size of its box, holding the answer

#### Scenario: Border kept, old value gone

- **WHEN** a visitor fills `fill-kinds.pdf`'s centred box, whose drawing has a border and "Old" in its text part
- **THEN** the new drawing keeps the border's bytes, holds the answer, and does not hold "Old"

#### Scenario: Text settings in the old drawing

- **WHEN** a centred box's old drawing sets invisible text and wide character spacing before its text part
- **THEN** the answer is drawn visible, with no extra spacing, and the bytes before the text part are kept

#### Scenario: Not redrawn by anyone else

- **WHEN** a job fills a centred box and an ordinary box together
- **THEN** the ordinary box is drawn as before, and the centred box's drawing in the new file is exactly the one the tool wrote

### Requirement: Measured with the box's own font

The answer SHALL be measured with the widths of the font qpdf would use for the box: the font's own widths, or the standard metrics for the 12 Latin standard fonts when the font has none. A box whose font gives no width for some character its field takes SHALL be left as it is. The same character rules SHALL apply as to every other text field. (SPEC.md: Definition of done, Each tool; CLAUDE.md: Owner decisions, 1 Dec 2026, "Western European only", "English characters only")

#### Scenario: A font with its own widths

- **WHEN** a right-aligned box uses a TrueType Arial with its own widths, as on SF 2809
- **THEN** the answer is measured with those widths, takes plain letters only as before, and is drawn ending two points from the right edge

#### Scenario: A standard font with no widths

- **WHEN** a centred box uses Helvetica with no widths of its own
- **THEN** the answer is measured with Helvetica's standard metrics

### Requirement: Drawing adds no request

Drawing boxes SHALL happen in the tool's worker with the files it already fetches, so no request is added, none depends on which boxes are drawn, and none carries the file, its name, a field's text or an answer. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The same requests

- **WHEN** `uniform-requests.spec.ts` and the no-upload test run `/fill-pdf-form` and fill a centred, a letter and a several-line box
- **THEN** the page fetches the same files as before and no request holds the file, its name, a field's text or an answer

### Requirement: Bounded work drawing boxes

Each drawn box SHALL count its old drawing, answer, wrapping passes, bytes drawn and keys copied into new resources against the job's existing 32 MiB of text work, which qpdf's redraw shares, before anything is written; past it the job SHALL stop with the shared output-limit sentence and no file. A box SHALL hold at most as many lines or cells as its answer has characters. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: At the bound

- **WHEN** a crafted form's changed several-line fields, each with many boxes, would draw more than 32 MiB
- **THEN** the job stops before writing with the shared output-limit sentence, in time proportional to the work counted

#### Scenario: Many boxes over one large set of fonts

- **WHEN** 1,000 changed boxes need a font found only in the form's own font list, and their drawings share resources holding 1,000,000 fonts
- **THEN** those resources are copied once, not once per box, the copy is counted before it is built, and the job gives the file or stops with the shared output-limit sentence, in time proportional to the file

#### Scenario: A large shared font list

- **WHEN** many changed boxes each have their own drawing whose font list is one shared dictionary holding a large value, and their font is found only in the form's own font list
- **THEN** each copy of that list is counted with its values against the 32 MiB of text work before it is written, and past it the job stops with the shared output-limit sentence and no file

#### Scenario: Hostile sizes

- **WHEN** a drawn box's font has widths that are negative, not numbers or too many, its box has a corner, width or height that is not a finite number within the page's largest size (14,400 points either way), or its size is not a finite number from 0 to 1,000
- **THEN** that field is listed as left as it is, and the rest of the form can be filled
