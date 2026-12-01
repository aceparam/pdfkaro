# privacy

## ADDED Requirements

### Requirement: Form answers stay in the browser

A form's labels, values and choice words, and the visitor's answers, SHALL be held only in the page's memory and the tool's worker. Answers SHALL go to the tool's worker only with the job, never to PDF.js's worker. They MUST NOT be written to browser storage, the address, the title or the console, or be sent with a form, and the page SHALL ask the browser not to remember them. A form tool's no-upload test SHALL treat them as secrets. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The list's markup

- **WHEN** a test entry's form is drawn
- **THEN** no control has a `name` or sits in a form, every control has `autocomplete="off"`, and text fields have `spellcheck="false"`

#### Scenario: Where answers go

- **WHEN** a test entry's answers are sent through the real client with a fake worker
- **THEN** they appear once, in the run message's options, and in no thumbnail, close, prepare or inspect message

#### Scenario: Leaving the page

- **WHEN** the page is left by `pagehide`
- **THEN** the state no longer holds the form's fields or any answer

#### Scenario: A form tool is tested

- **WHEN** the no-upload test of a tool that lists form fields types a marked answer and runs the job on a form with marked labels and values
- **THEN** no marked string is in any request, header, address, title, console message or browser storage
