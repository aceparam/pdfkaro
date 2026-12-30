## ADDED Requirements

### Requirement: The details of a file are shown and can be changed

The tool at `/edit-pdf-metadata` SHALL take one PDF and list its title, author, subject and keywords in boxes holding what the file has now, up to 1,000 characters of any script. Emptying a box SHALL remove that detail. A detail that is too long or not text SHALL be listed and left. The main button SHALL wait until one detail differs. (SPEC.md: Tool catalogue, Edit and sign)

#### Scenario: A title in Hindi

- **WHEN** a visitor types "वार्षिक रिपोर्ट" as the title and presses the main button
- **THEN** the new file's title reads "वार्षिक रिपोर्ट", in the information dictionary and in the XMP record

#### Scenario: An emptied box

- **WHEN** the author is emptied
- **THEN** the new file has no author in either place, and the other three details are as they were

#### Scenario: Characters that cannot be used

- **WHEN** a detail holds a control character or a mark that turns text round
- **THEN** the main button waits and a sentence by the box says so

### Requirement: Both places agree and the rest stays

The new file SHALL hold the four details in its information dictionary and in one new XMP record that replaces the old one whole. Dates, program names, pages, links, form fields, bookmarks and attached files SHALL stay. It SHALL have no password and no restrictions. The page SHALL say so, and that a PDF/A mark is lost. (SPEC.md: Definition of done, The result)

#### Scenario: A protected file

- **WHEN** a file is opened with its password and its title changed
- **THEN** the new file opens with no password, passes `qpdf --check` and has the new title

#### Scenario: A damaged details entry

- **WHEN** the file's details entry points at another object, such as a page
- **THEN** that object is not changed

### Requirement: Nothing of the details is sent

No request SHALL carry the file, its name, its password, its details or what is typed. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the end-to-end test changes a protected file's title and watches every request
- **THEN** only the site's own files are fetched, and none of those words is in a request, the address, the title, the console or browser storage
