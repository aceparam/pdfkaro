## ADDED Requirements

### Requirement: The signature picture has a work budget

A signature picture SHALL be charged, from its header before any data is unpacked, its unpacked data plus 8 bytes a pixel for a PNG and nothing for a JPG. Past 512 MiB it SHALL be turned away when first read, with one sentence naming the picture, its file size, the budget and what to try, and the main button SHALL wait. The engine SHALL charge it again before decoding. (Owner, 7, 8 and 9 Dec 2026; SPEC.md: Privacy, limits and security; Too large)

#### Scenario: A crafted picture over the budget

- **WHEN** the visitor chooses "Use a picture of it" and `bomb.png`, a 10.5 MB PNG whose header claims 65,535 by 65,535 pixels at 16 bits with transparency
- **THEN** within a second "bomb.png (10.0 MB) would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels." is shown between the label and the button, tied to the main button, which does nothing when pressed, and no job starts

#### Scenario: A plain picture over the budget

- **WHEN** the visitor chooses a PNG of 12,000 by 12,000 pixels with transparency, about 576 MB of picture data, packed into about 0.6 MB
- **THEN** the field shows the same sentence naming that picture and its size, the main button waits, and the worker inflates none of its data

#### Scenario: A low-depth picture with many pixels

- **WHEN** the visitor chooses a 1-bit PNG of 30,000 by 30,000 pixels, about 109 KB, whose data alone is within 512 MiB
- **THEN** it is turned away when read with the same sentence, none of its data is inflated, and an engine sent it refuses it before pdf-lib is asked to decode it

#### Scenario: A picture with a second header

- **WHEN** the visitor chooses a PNG whose first header says 1 by 1 pixel and a second header says 30,000 by 30,000 pixels at 1 bit
- **THEN** it is shown as damaged when read, none of its data is inflated, and an engine sent it refuses it before pdf-lib is asked to decode it

#### Scenario: A very large ordinary PNG is turned away

- **WHEN** the visitor chooses `huge.png` (16,000 by 16,000 grey pixels), which signed before this change
- **THEN** it is turned away when read with the same sentence, and the main button waits

#### Scenario: Large ordinary pictures still sign

- **WHEN** the visitor chooses `photo.jpg` (12.4 MB, 24 million pixels) or an 8,000 by 6,000 colour PNG without transparency (48 million pixels)
- **THEN** each is read as ready with the existing notice, the main button works, and the signed file holds the picture

#### Scenario: Every other picture in the test set reads as before

- **WHEN** each picture in `tests/fixtures/pictures/` other than `huge.png` is read for Sign PDF
- **THEN** each gives exactly the outcome it gave before this change

#### Scenario: The engine is sent a picture over the budget

- **WHEN** the engine is sent, with "Use a picture of it" chosen, `bomb.png` or a PNG whose header the counter cannot count
- **THEN** it refuses within a second, before inflating any of its data, before pdf-lib decodes it and before reading the file, and the page says "The signature was not added." and "The picture could not be used. Choose another picture."

#### Scenario: Another picture after a refused one

- **WHEN** the visitor chooses `alpha.png` after `bomb.png` was turned away
- **THEN** the sentence goes, the line names alpha.png with its size, and the main button works

#### Scenario: Keyboard and screen reader

- **WHEN** a keyboard user reaches the picture button after `bomb.png` was turned away, and a screen reader user reaches it or the main button
- **THEN** the button's words are read, then the label, the sentence once, and the hint; the main button is read with the same sentence; and focus stays on the picture button after the pick

#### Scenario: Nothing is uploaded

- **WHEN** the no-upload test chooses `bomb.png`, then `alpha.png`, and signs
- **THEN** no request leaving the page carries the file's or either picture's contents or names, and the requests made are the same as for a damaged picture

### Requirement: The picture hint says large pictures may be turned away

Sign PDF's picture hint SHALL say that a picture over 8 MB or 16 million pixels makes the signed file large, without saying it still works, and that a very large PNG may be turned away. (Follows from the owner's 8 and 9 Dec 2026 decisions; words a draft, owner question 3; SPEC.md: Tool page anatomy, 4)

#### Scenario: The hint

- **WHEN** the visitor chooses "Use a picture of it"
- **THEN** the hint reads "A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large. A very large PNG may be turned away. A picture with a see-through background works best."
