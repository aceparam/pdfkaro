# Spec Delta

## ADDED Requirements

### Requirement: Kinds of item in a placement

A placement that declares kinds SHALL offer a labelled drop-down of them before its add button, the first kind chosen, and the add button SHALL add an item of the chosen kind. Each item SHALL be named by its kind and its number among items of that kind, in its box's name, its legend, its remove button, the status sentences and as short visible text inside its box. A placement with no kinds SHALL work as before. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4)

#### Scenario: The kinds are offered

- **WHEN** a file has been read in a test entry whose placement declares the kinds "box" and "label"
- **THEN** after the line saying nothing is placed yet come the drop-down "What to add" with "Box" chosen, then the add button, focus moves to the drop-down, and the main button waits with the tool's sentence

#### Scenario: Adding an item of a chosen kind

- **WHEN** the visitor chooses "Label" and presses the add button, then does it again
- **THEN** two boxes are added as `add-page-placement` adds them, named "Label 1 on page 1, …" and "Label 2 on page 1, …", each showing "Label 1" or "Label 2" inside its top-left corner, the drop-down still shows "Label", and the remove button reads "Remove label 2"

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
- **THEN** each box's short name is drawn in the boxes' two fixed colours so it shows on a white or a black page, is cut off at the box's edge when the box is narrower than it, and nothing overflows sideways

### Requirement: Words an item holds

When the chosen item's kind holds words, its text field SHALL be shown in the item's group, under its legend and before its place fields, labelled by the kind's words, with its hint and any sentence about what is wrong between the label and the field. Enter in it SHALL take the value and never start the job. Removing an item SHALL remove its words. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4)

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

#### Scenario: Typing never blocks the page

- **WHEN** the visitor types 200 characters into an item's field on a phone whose processor is slowed four times, with 100 items placed
- **THEN** none of the page's own tasks blocks it for more than 100 ms

### Requirement: The main button waits for an item's words

While an item whose kind holds words has none, or holds words its rule refuses, the main button SHALL wait with a sentence naming the first such item in the order added, tied to the button and read with it. (SPEC.md: Tool page anatomy, 5; Definition of done)

#### Scenario: An item with no words

- **WHEN** the visitor adds a box and then a label and types nothing in the label
- **THEN** the main button waits with "Type the words for label 1 first." under it and read with it

#### Scenario: An item with refused words

- **WHEN** label 1 holds characters its rule refuses
- **THEN** the main button waits with "Label 1: Some characters cannot be used." under it, and once the words are fixed or label 1 is removed the main button works

### Requirement: Item contents the engine refuses

When a tool's engine refuses the contents it was sent with a placement, the page SHALL show the same failure as for a refused placement, with the item's words kept for "Go back to your file", never saying a value sent. (SPEC.md: States every tool handles, Failed; Rules for the code, 2)

#### Scenario: The engine refuses the contents

- **WHEN** the harness engine is sent contents it refuses
- **THEN** the page shows the failed heading and "Where the item goes could not be used. Go back to your file and place it again.", and "Go back to your file" shows every item with its words where they were
