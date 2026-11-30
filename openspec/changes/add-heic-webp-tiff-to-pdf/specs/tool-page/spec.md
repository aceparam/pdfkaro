## MODIFIED Requirements

### Requirement: Working state

While a job runs the page SHALL show progress in real units, such as "Page 14 of 120" or "Picture 3 of 40", with a Cancel button. While a single file is read before the work starts, the line SHALL say "Reading the file". Cancel SHALL stop the job until the job has made its file; once it has, Cancel SHALL do nothing and the result SHALL be shown, as the file exists and the job has already forgotten the passwords it used. (SPEC.md: States every tool handles; add-heic-webp-tiff-to-pdf design decision 17)

#### Scenario: A long job runs

- **WHEN** a 120-page job is running
- **THEN** the page shows which page of 120 is being worked on and a Cancel button

#### Scenario: Pictures are worked on

- **WHEN** a job works through 40 pictures
- **THEN** the page shows which picture of 40 is being worked on

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel during a job, before it has made its file
- **THEN** the job stops, no result is shown, and the visitor can start again with the same file

#### Scenario: Cancel is pressed after the file is made

- **WHEN** the visitor presses Cancel in the moment between the job making its file and the result being shown
- **THEN** nothing is cancelled and the result is shown, with its download

#### Scenario: Start again or leaving the page in that moment

- **WHEN** the visitor presses Start again, or leaves the page, between the job making its file and the result being shown
- **THEN** no result is shown and the file's download address is let go
