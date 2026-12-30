# Spec Delta

## ADDED Requirements

### Requirement: PDF.js works where newer built-in functions are missing

The tool worker and PDF.js's own worker SHALL add the built-in functions PDF.js calls that the browser lacks, before PDF.js runs, and SHALL leave those the browser has as they are. (SPEC.md: Definition of done)

#### Scenario: An older browser

- **WHEN** a browser lacks these functions and a PDF is chosen
- **THEN** its page previews are drawn as in a newer browser

### Requirement: A page's words beside its preview

Only an engine that declares it reads words SHALL have a page's words read and sent with its preview, within a fixed length that the page checks. (SPEC.md: Rules for the code)

#### Scenario: Another tool's preview

- **WHEN** a tool that does not read words asks for a preview
- **THEN** no text is read or sent
