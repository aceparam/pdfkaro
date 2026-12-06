# Spec Delta

## ADDED Requirements

### Requirement: A picture for each placed item

When the chosen item's kind holds a picture, its group SHALL show a picture field under its legend and before its place fields: a label, any sentence about what is wrong, a line naming the chosen picture with its size, a button that chooses one JPG or PNG picture, and a hint. The picture SHALL belong to that item alone, follow it when other items are removed, and never be drawn on the page. (SPEC.md: Scope notes, Edit PDF; Tool page anatomy, 4; Look and feel, Images)

#### Scenario: Adding an item that holds a picture

- **WHEN** a file has been read in the harness tool whose placement offers "Box" and "Photo", and the visitor chooses "Photo" and presses the add button
- **THEN** a photo box is added, named "Photo 1 on page 1, …", its group shows the label "Picture", the button "Choose a picture" and the hint, focus moves to that button, and no picture line is shown

#### Scenario: Choosing a picture for an item

- **WHEN** the visitor chooses `wide.jpg` for photo 1
- **THEN** the line reads "wide.jpg, Getting ready." while it is read, then "wide.jpg," with its size, the button reads "Choose another picture", the status region says once "Photo 1 on page 1: wide.jpg," with its size, then "Its box now has the picture's shape.", and no `<img>`, canvas or `blob:` address shows the picture

#### Scenario: The box takes the picture's shape

- **WHEN** photo 1's box is its starting 144 by 144 points and `wide.jpg` (2,000 by 1,500 pixels) is read for it, or `tall.jpg` (1,500 by 2,000)
- **THEN** the box becomes 144 by 108 points, or 108 by 144, about the same centre and inside the box it was; for `turn-6.jpg`, stored on its side with a camera turn, its upright shape (104 by 65) is used; and when the new box would have a side below the smallest side, the box is left as it was

#### Scenario: The shape is kept from then on

- **WHEN** the visitor drags photo 1's handle, or types a new width in its fields
- **THEN** both sides change together and keep the box's shape, as for a placement that keeps its shape, while a box item of the same placement still changes one side at a time

#### Scenario: A picture of the wrong type

- **WHEN** the visitor chooses a file whose first bytes are not a JPG or PNG for photo 1, after a ready picture
- **THEN** the item's sentence reads "notes.txt is not a JPG or PNG picture, so it was not used. No picture is chosen.", the earlier picture is forgotten, the button reads "Choose a picture", and the status region says the sentence once with the item's name before it

#### Scenario: A damaged or unreadable picture

- **WHEN** the visitor chooses `broken.png`, then `arithmetic.jpg`, for photo 1
- **THEN** the item's sentence reads "broken.png is damaged and cannot be read. Choose another picture.", then "arithmetic.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy."

#### Scenario: Pictures follow their items

- **WHEN** the visitor adds photo 1 with `wide.jpg` and photo 2 with `tall.jpg`, then removes photo 1
- **THEN** the remaining item is named "Photo 1", its group names `tall.jpg`, and `wide.jpg` is no longer held by the page

#### Scenario: Kept and forgotten with the items

- **WHEN** items hold pictures and the visitor starts the job and presses Cancel, or the job fails, or the visitor presses "Go back to your file" after the result; and later presses "Choose another file", "Start again", or removes or replaces the file
- **THEN** after Cancel, a failure or "Go back to your file" every item holds its picture, ready, with no new pick; after the others no item and no picture is kept, and the main button waits as for a fresh pick

#### Scenario: A picture still being read when the job is cancelled

- **WHEN** a picture is still being read and the visitor's job is cancelled or fails
- **THEN** back at the file the picture is read again, at most twice, and never stays "Getting ready"

#### Scenario: Leaving the page

- **WHEN** the page is hidden (`pagehide`) with items holding pictures, and shown again from the back-forward cache
- **THEN** no item and no picture is shown or held

#### Scenario: A placement with no picture kind

- **WHEN** a file is read in the other harness tools, or on Edit PDF
- **THEN** no picture field is shown and their end-to-end tests pass unchanged

#### Scenario: Keyboard and screen reader

- **WHEN** a keyboard or screen reader user adds a photo item, chooses its picture and moves on
- **THEN** the button is reached by Tab after the legend, reads its words, then the label, the line, any sentence and the hint, each once; the box's name says its new size after the reshape; and no focus moves when a picture's reading ends

#### Scenario: Picking never blocks the page

- **WHEN** the visitor places 100 photo items and chooses a picture for each on a phone whose processor is slowed four times
- **THEN** none of the page's own tasks blocks it for more than 100 ms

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

An item's picture over its kind's notice sizes SHALL get a notice naming its size and pixels in the item's group, and the page SHALL show one notice above the main button, tied to it, while any item's picture is over those sizes or the item pictures together pass 100 MB. No picture SHALL be refused for its size. (SPEC.md: Privacy, limits and security, Browser tools; States every tool handles, Too large)

#### Scenario: One very large picture

- **WHEN** the visitor chooses `huge.jpg` for photo 1
- **THEN** photo 1's group shows "huge.jpg is" its size ", with" its pixels "pixels." with the kind's advice, the notice above the main button names it, and the main button works

#### Scenario: Pictures that add up

- **WHEN** the items' pictures together pass 100 MB though none is over the notice sizes
- **THEN** the notice above the main button names their total, says a phone may run out of memory, says the job can still go ahead, and the main button works

### Requirement: An item's picture the engine refuses

When a tool's engine refuses the item pictures it was sent, the page SHALL show the failed heading with the shared refused-picture sentence, and "Go back to your file" SHALL show every item with its picture. (SPEC.md: States every tool handles, Failed)

#### Scenario: The engine refuses the pictures

- **WHEN** the harness engine is sent item pictures it refuses
- **THEN** the page shows the failed heading and "The picture could not be used. Choose another picture.", and "Go back to your file" shows every item with its picture where it was
