# Spec Delta

## ADDED Requirements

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
