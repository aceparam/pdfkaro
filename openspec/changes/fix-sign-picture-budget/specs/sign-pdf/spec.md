## ADDED Requirements

### Requirement: The signature picture has a work budget

A signature picture whose unpacking work, counted from its header before any of its data is unpacked, passes 512 MiB SHALL be turned away when first read, with one sentence naming the picture, the budget and what to try, and the main button SHALL wait. The engine SHALL count it again before decoding. A picture within the budget SHALL never be refused for its size. (Owner decision of 7 Dec 2026, "Yes, next change"; SPEC.md: Privacy, limits and security; States every tool handles, Too large)

#### Scenario: A crafted picture over the budget

- **WHEN** the visitor chooses "Use a picture of it" and `bomb.png`, a 10.5 MB PNG whose header claims 65,535 by 65,535 pixels at 16 bits with transparency
- **THEN** within a second "bomb.png would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a smaller copy." is shown between the label and the button, tied to the main button, which does nothing when pressed, and no job starts

#### Scenario: A plain picture just over the budget

- **WHEN** the visitor chooses a PNG of 12,000 by 12,000 pixels with transparency, about 576 MB of picture data, packed into about 0.6 MB
- **THEN** the field shows the same sentence naming that picture, the main button waits, and the worker inflates none of its data

#### Scenario: Large ordinary pictures still sign

- **WHEN** the visitor chooses `photo.jpg` (12.4 MB, 24 million pixels) or `huge.png` (16,000 by 16,000 grey pixels, about 256 MB of work)
- **THEN** each is read as ready with the existing notice, the main button works, and the signed file holds the picture

#### Scenario: Every picture in the test set reads as before

- **WHEN** each picture in `tests/fixtures/pictures/` is read for Sign PDF
- **THEN** each gives exactly the outcome it gave before this change

#### Scenario: The engine is sent a picture over the budget

- **WHEN** the engine is sent, with "Use a picture of it" chosen, `bomb.png` or a PNG whose header the counter cannot count
- **THEN** it refuses within a second, before inflating any of its data and before reading the file, and the page says "The signature was not added." and "The picture could not be used. Choose another picture."

#### Scenario: Another picture after a refused one

- **WHEN** the visitor chooses `alpha.png` after `bomb.png` was turned away
- **THEN** the sentence goes, the line names alpha.png with its size, and the main button works

#### Scenario: Keyboard and screen reader

- **WHEN** a keyboard user reaches the picture button after `bomb.png` was turned away, and a screen reader user reaches it or the main button
- **THEN** the button's words are read, then the label, the sentence once, and the hint; the main button is read with the same sentence; and focus stays on the picture button after the pick

#### Scenario: Nothing is uploaded

- **WHEN** the no-upload test chooses `bomb.png`, then `alpha.png`, and signs
- **THEN** no request leaving the page carries the file's or either picture's contents or names, and the requests made are the same as for a damaged picture
