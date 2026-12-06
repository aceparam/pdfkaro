# Spec Delta

## ADDED Requirements

### Requirement: Placed items' pictures stay in the browser

A picture chosen for a placed item SHALL go only to the tool worker. Its bytes MUST NOT be held in the widget's state or read on the page beyond its first bytes; neither they nor its name SHALL be sent in a request or written to browser storage, the page address, the title or the console; the page MUST NOT make an address for it; and the page SHALL forget it whenever its item is forgotten. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries an item's picture

- **WHEN** the harness page is used to pick a file, add a box and two photos, choose a picture with a marked name and marked bytes for each photo, run the job and download its report, with every request recorded and the file's name, a word from its page text, both picture names and both byte markers as the secrets
- **THEN** every request after the pick passes the shared no-upload rules for the harness build's files, none holds a secret, no cookie, storage entry or address change is made, no `blob:` address is made for a picture, the console holds no picture name, and the report holds each picture's type and shown size and no name or byte marker

#### Scenario: The picking code

- **WHEN** the source of the item picture slot and of the page's item-picture picking code is checked by a unit test
- **THEN** neither calls `URL.createObjectURL`, reads a picture past its first bytes, or writes to storage

#### Scenario: Forgotten with its item

- **WHEN** an item holding a picture is removed, its picture is replaced by a new pick, or the file is replaced, removed or read again, "Start again" is pressed or the page is left
- **THEN** the page no longer holds the old picture, and a read of it still running in the worker is ended once its files have settled, so it is never read again

### Requirement: A placement tool's requests do not depend on its pictures

Which site files a placement tool with a picture kind fetches SHALL not depend on the pictures chosen for its items. (SPEC.md: Privacy, limits and security, Browser tools; owner decision of 22 Nov 2026, requests must not depend on the file)

#### Scenario: The same files whatever the pictures

- **WHEN** the harness tool with a picture kind is picked with the same PDF five times, and its photo items are given no picture, a JPG, a PNG, a damaged picture and a file of the wrong type, each run to the job where it can start
- **THEN** the site files fetched after the pick and before the job are the same list in every case, reading a picture fetches nothing, and every job fetches the same list
