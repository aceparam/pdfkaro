# privacy

## ADDED Requirements

### Requirement: Form answers stay in the browser

A form's labels, values and choice words, and the visitor's answers, SHALL be held only in the page's memory and the tool's worker. Answers SHALL go to the tool's worker only with the job, never to PDF.js's worker. They MUST NOT be written to browser storage, the address, the title, the console or an HTML `value` attribute, or be sent with a form, and the page SHALL ask the browser not to remember them. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The list's markup

- **WHEN** a test entry's form is drawn
- **THEN** no text field, check box or drop-down has a `name`, each radio group's buttons share only a page-local name made from the widget id and the field number, no control sits in a form, every control has `autocomplete="off"`, and text fields have `spellcheck="false"` and no `value` attribute

#### Scenario: Where answers go

- **WHEN** a test entry's answers are sent through the real client with a fake worker
- **THEN** they appear once, in the run message's options, and in no thumbnail, close, prepare or inspect message

#### Scenario: Leaving the page

- **WHEN** the page is left by `pagehide`
- **THEN** the state no longer holds the form's fields or any answer

#### Scenario: A form tool is tested

- **WHEN** the no-upload test of a tool that lists form fields types a marked answer and runs the job on a form with marked labels and values
- **THEN** no marked string is in any request, header, address, title, console message or browser storage

### Requirement: Sentences about an answer hold nothing of it

A problem sentence, shown or read out, MAY name up to three refused characters and the answer's length, never the answer or any word of it; the failure sentence SHALL hold nothing of it. A form tool's no-upload test SHALL treat labels, values and answers as secrets. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: Sentences about an answer

- **WHEN** a marked answer is typed that is too long, or holds refused characters, and when the engine refuses the answers
- **THEN** the field's sentence, the status line and the main button's tied sentence hold at most three refused characters and the answer's length, and no other part of the answer; the failure sentence holds none of it
