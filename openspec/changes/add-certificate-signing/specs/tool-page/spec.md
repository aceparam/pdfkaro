# Spec Delta

## ADDED Requirements

### Requirement: A certificate a tool needs

A tool MAY ask for a certificate file beside the PDF. Its button SHALL sit with the options under a label and a hint. When the file needs a password, a password field naming the file SHALL appear below and take focus, with "Open the certificate" and "Leave this certificate out". The main button SHALL wait, saying why, until the certificate is open. (SPEC.md: Tool page anatomy, 4 and 5)

#### Scenario: Keyboard

- **WHEN** a visitor types the password and presses Enter
- **THEN** the certificate opens, focus goes to its button, no job starts, and Tab reaches the main button

#### Scenario: Screen reader

- **WHEN** a certificate opens, or is refused
- **THEN** its line or its sentence is announced once
