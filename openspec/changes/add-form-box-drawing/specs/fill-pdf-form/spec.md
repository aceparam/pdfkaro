## MODIFIED Requirements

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

Signature fields, fields that run scripts and list boxes SHALL be listed with their reason, as the owner decided. Fields set not to be changed and fields this tool cannot fill safely, including boxes whose font it cannot measure, boxes of several lines whose current value holds a line break, and text boxes and drop-downs whose drawing holds marked content other than its one text part, SHALL be listed the same way. Each SHALL be left exactly as it is in the new file. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices", "List, leave for now" and "Ship now, draw next")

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

#### Scenario: Marked content beside the text part

- **WHEN** a text box's drawing wraps its text part in other marked content whose `/ActualText` holds its old value, or marks a part of its drawing for a layer
- **THEN** it says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", whether this tool or qpdf would draw it, so the old value is never kept beside the answer

#### Scenario: Left exactly as they were

- **WHEN** a visitor fills one text box of `fill-kinds.pdf`
- **THEN** in the new file every other field holds its old value and its old drawing byte for byte, including the several-line, letter-box, centred and right-aligned fields and the other field sharing the filled field's drawing, which does not show the answer

#### Scenario: Nothing can be filled

- **WHEN** a form's every listed field is left as it is
- **THEN** the fields are listed with their reasons, and the main button cannot be used, with "None of these fields can be filled here."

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

## ADDED Requirements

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
