# Spec Delta

## ADDED Requirements

### Requirement: Placed items' pictures stay in the browser

A picture chosen for a placed item SHALL go only to the tool worker. Its bytes MUST NOT be held in the widget's state or read on the page beyond its first 1,024 bytes; neither they nor its name SHALL be sent in a request or written to browser storage, the page address, the title or the console; the page MUST NOT make an address for it; and the page SHALL forget it whenever its item is forgotten. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries an item's picture

- **WHEN** the harness page is used to pick a file, add a box and two photos, choose a picture with a marked name, marked bytes and a size no other Blob on the page has for each photo, run the job and download its report, with every request recorded and the file's name, a word from its page text, both picture names and both byte markers as the secrets
- **THEN** every request after the pick passes the shared no-upload rules for the harness build's files, none holds a secret, no cookie, storage entry or address change is made, no `blob:` address is made for a picture (checked by the shared page-script watcher), the console holds no picture name, and the report holds each picture's type and shown size and no name or byte marker

#### Scenario: The run message holds only the remaining pictures

- **WHEN** the visitor removes one of two photo items, picks a new picture for the other and runs the job, with the page's messages to its workers watched
- **THEN** the run message's item pictures are exactly the remaining item's new picture (by size and byte marker), no item content carries a token, and no Blob in it carries a file name

#### Scenario: The picking code

- **WHEN** the source of the item picture slot and of the page's item-picture picking code is checked by a unit test
- **THEN** neither calls `URL.createObjectURL`, reads a picture past its first 1,024 bytes, or writes to storage

#### Scenario: Forgotten with its item

- **WHEN** an item holding a picture is removed, its picture is replaced by a new pick, or the file is replaced, removed or read again (other than for its password asked again after the result), "Start again" is pressed or the page is left
- **THEN** the page no longer holds the old picture, and a read of it still running in the worker is ended once its files have settled, so it is never read again

#### Scenario: Kept when the password is asked again

- **WHEN** a protected file is read again after the result because "Go back to your file" asked for its password
- **THEN** every item keeps its picture, and no picture is read again

### Requirement: A placement tool's requests do not depend on its pictures

Which site files a placement tool with a picture kind fetches SHALL not depend on the pictures chosen for its items, with one named exception: replacing a picture, or removing its item, while its read is still running ends the reading worker, and a fresh one fetches the read set again at a moment that depends on how long the picture took to read. (SPEC.md: Privacy, limits and security, Browser tools; owner decision of 22 Nov 2026, requests must not depend on the file)

#### Scenario: The same files whatever the pictures

- **WHEN** the harness tool with a picture kind is picked with the same PDF, each case in a fresh browser context against the stand-in host, and its photo items are given no picture, a JPG, a PNG, a damaged picture, a file of the wrong type or a picture over the work budget, each run to the job where it can start
- **THEN** the site files fetched, and how many times each, are the same after the pick and before the job in every case, reading a picture fetches nothing, and every job fetches the same list

#### Scenario: Replacing or removing after a read has finished

- **WHEN** a photo's picture has been read and the visitor picks another for it, or removes the item, in a fresh context
- **THEN** the files fetched and their counts are the same as with no replacement

#### Scenario: The named exception is recorded

- **WHEN** a photo's picture is still being read (a slow PNG within the budget) and the visitor picks another for it, or removes the item, in a fresh context
- **THEN** the test records at most one more fetch of each file of the read set, and nothing else, and the case is named in the design as the exception
