# Spec Delta

## ADDED Requirements

### Requirement: Placed items' pictures are read and checked in the worker

An item's picture SHALL be read in the tool worker, under its kind's rule, without decoding a pixel, giving its outcome and its size as shown after the camera turn. Before it reads the file, an engine with picture kinds SHALL take the item pictures only as a list exactly as long as the items, holding a usable picture at each item whose kind holds one and nothing elsewhere, else refuse with a fixed message. (SPEC.md: Rules for the code, 2 and 3; Privacy, limits and security)

#### Scenario: Reading each fixture picture as an item's

- **WHEN** every picture in `tests/fixtures/pictures/` is read as a harness photo item's
- **THEN** each has the outcome the fixtures README gives for a picture option, a ready one with its pixels and its shown size (`turn-6.jpg` 104 by 65, `wide.jpg` 2,000 by 1,500), `huge.jpg` and `huge.png` ready, and `data-bomb.png` damaged

#### Scenario: A picture read as an item's with an unknown kind

- **WHEN** the worker is asked to read a picture for a kind that holds no picture, a kind the placement does not have, or a tool with no picture reader
- **THEN** the answer is damaged, so nothing unread is ever called ready

#### Scenario: The engine checks the list

- **WHEN** the harness engine is sent item pictures that are not a plain array, are shorter or longer than the items, have a hole, hold something other than bytes at a photo item, hold bytes at a box item, hold a damaged picture or a picture of a type the kind does not take, or carry an extra key
- **THEN** it refuses before reading the file, with a fixed message holding nothing of a picture, and the worker reports `picture-refused`

#### Scenario: The engine takes a large picture

- **WHEN** the harness engine is sent `huge.jpg` for a photo item
- **THEN** it takes it, as a picture option takes it

#### Scenario: One copy into the worker

- **WHEN** a job is sent with item pictures
- **THEN** the page sends each held picture by reference, never its bytes read on the page, the worker reads each into memory once, and the engine receives them under the placement's pictures key, item *i*'s at *i*, beside the contents, with the passwords last

#### Scenario: Every fixture through the harness engine

- **WHEN** the harness engine runs on every PDF in `tests/fixtures/` with one box and one photo item holding `wide.jpg`, and on `mixed.pdf` with a photo item holding each fixture picture
- **THEN** each gives its report or the clear failure the fixtures README records, and the outcomes are recorded in the README
