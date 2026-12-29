# Spec Delta

## ADDED Requirements

### Requirement: A certificate and its password stay in the browser

A certificate file, its name, its password, its key and the names in it SHALL go only to the tool's worker, by message. They SHALL be in no request, address, storage, console line or page markup, except the file's name and what the page shows of an opened certificate. (SPEC.md: Privacy, limits and security)

#### Scenario: The no-upload test

- **WHEN** a PDF is signed with a certificate, after one wrong password
- **THEN** only the site's listed files were fetched, and no request, storage, title, address or console line holds the PDF's name, the certificate's name, either password or the names in the certificate

### Requirement: A certificate is forgotten when it is no longer needed

The page SHALL keep the certificate file and its password through Cancel, a failure and another PDF, and SHALL forget them when a job gives a file, on "Start again", when the PDF is removed, when the certificate is replaced or left out, and when the page is left. (SPEC.md: Privacy, limits and security)

#### Scenario: A job gives a file

- **WHEN** the signed file is ready and the visitor starts again with another PDF
- **THEN** the page asks for a certificate again

### Requirement: Requests do not depend on the certificate

The files `/digitally-sign-pdf` fetches SHALL be the same whatever PDF or certificate is chosen, and choosing or opening a certificate SHALL fetch nothing. Choosing another certificate while one is still being read MAY fetch the reading files again. (CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: Different certificates

- **WHEN** an RSA certificate, an old Triple DES file with an EC key, and a file that is no certificate are chosen in turn
- **THEN** the host receives nothing between the pick and the main button, and the same files for each job
