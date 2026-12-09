## MODIFIED Requirements

### Requirement: Heading and sentence

The heading SHALL state the job in plain words. The sentence under it SHALL say what the tool does and where the file goes. For a browser tool it SHALL say the files stay on the device: "Your file stays on your device." on a page whose picker takes one file, and "Files stay on your device." on a page whose picker takes several. For a server tool it SHALL say "Your file is uploaded to convert it and deleted within an hour." (SPEC.md: Tool page anatomy, 1 and 2; CLAUDE.md, add-delete-pdf-pages "Left for later")

#### Scenario: A browser tool page is opened

- **WHEN** a visitor opens Merge PDF
- **THEN** the heading reads "Merge PDF files" and the sentence says files stay on the device

#### Scenario: A server tool page is opened

- **WHEN** a visitor opens a server tool
- **THEN** the sentence says the file is uploaded and deleted within an hour, and it is shown before any file is chosen

#### Scenario: A one-file browser tool page is opened

- **WHEN** a visitor opens Delete pages, Split PDF or any other browser tool whose picker takes one file
- **THEN** the sentence says "Your file stays on your device." and never "Files stay on your device.", as the registry test checks for every page from the picker's own rule
