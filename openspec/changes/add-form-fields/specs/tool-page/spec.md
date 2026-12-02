# tool-page

## ADDED Requirements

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

At most 200 fields SHALL be shown at first, with a button naming how many more it adds, which moves focus to the first field it added. Typing in one field SHALL draw only that field again. (SPEC.md: What we are building, rule 5; Definition of done, Each tool, 100 ms)

#### Scenario: A long form

- **WHEN** a form of 2,000 fields has been read
- **THEN** 200 fields are shown, then the button "Show the next 200 fields"; pressing it shows 200 more, moves focus to the first field it added, says "Showing 400 of 2,000 fields", and a page whose fields run past a batch keeps one heading; typing in one field draws only that field again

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
