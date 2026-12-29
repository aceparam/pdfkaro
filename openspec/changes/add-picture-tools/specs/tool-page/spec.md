# Spec Delta

## ADDED Requirements

### Requirement: A viewer in place of a job

A tool whose words say it is a viewer SHALL show the page viewer once its file is read, with a way to choose another file, and SHALL show no main button, result, download or next step. (SPEC.md: Tool page anatomy)

#### Scenario: A file is chosen

- **WHEN** the file has been read
- **THEN** focus is on its first page

### Requirement: A camera button on a touch screen

A tool that names a camera button SHALL offer it beside the picker where the screen takes touch, opening the phone's own camera. (SPEC.md: Tool page anatomy)

#### Scenario: On a phone

- **WHEN** the page is opened on a touch screen
- **THEN** the button is at least 44 pixels tall and the photo taken is listed as a chosen picture is

### Requirement: Focus stays with a list of files

In a tool that takes several files, choosing files SHALL NOT move focus to its options. (SPEC.md: Definition of done)

#### Scenario: A second picture

- **WHEN** a visitor adds a second picture to Scan to PDF
- **THEN** focus is not moved to the choice of look
