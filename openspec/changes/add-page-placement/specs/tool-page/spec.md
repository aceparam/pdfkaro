# tool-page

## ADDED Requirements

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
