# Spec Delta

## Purpose

What the tool at `/digitally-sign-pdf` does: it adds a digital signature to one PDF, in the visitor's browser, with the visitor's own certificate file.

## ADDED Requirements

### Requirement: One PDF and one certificate give a signed file

The tool SHALL take one PDF and one `.p12` or `.pfx` file of the visitor's, and SHALL give back `report-signed.pdf` with one new signature: `adbe.pkcs7.detached`, SHA-256, whose byte range covers the whole file except the signature's own place. RSA, P-256 and P-384 keys SHALL work. The engine SHALL check the signature and the file before giving it back. (SPEC.md: Tool catalogue; Definition of done, The file)

#### Scenario: A file is signed

- **WHEN** a visitor signs `text.pdf` with an RSA, P-256 or P-384 certificate
- **THEN** `openssl cms -verify` accepts the signature over the bytes in its range, `qpdf --check` passes, and the pages are as they were

#### Scenario: A byte changes afterwards

- **WHEN** any signed byte of the result is changed
- **THEN** the signature is refused

### Requirement: The file's own bytes are kept

The signature SHALL be added after the end of the chosen file, whose bytes stay as they were, so an earlier signature still checks. A file that must be written again first, because it has a password or restrictions or cannot be added to, SHALL come back with no password and no restrictions, and the page SHALL say so. (SPEC.md: Definition of done, The file)

#### Scenario: A signed file is signed again

- **WHEN** a visitor signs a file that already has a signature
- **THEN** both signatures are accepted

#### Scenario: A protected file

- **WHEN** a visitor types the password of a protected PDF and signs it
- **THEN** the result opens with no password and its signature is accepted

#### Scenario: An earlier signature would break

- **WHEN** the chosen file's earlier signature allows no changes, or the file is signed and also protected
- **THEN** it is turned away when it is read, with a sentence, and no job runs

### Requirement: What the certificate says is shown before signing

Once opened, the certificate's name, issuer and last day SHALL be shown. A certificate that has expired or is not valid yet SHALL get a notice with its date and SHALL still sign. (SPEC.md: Principles; When something goes wrong)

#### Scenario: An expired certificate

- **WHEN** a visitor opens a certificate that was valid until 1 January 2025
- **THEN** the page says "This certificate has expired." with that date and that readers may show the signature as not valid, and "Sign and download" can be pressed

### Requirement: A certificate that cannot sign

A file that is no certificate, one with a key or protection the tool cannot read, one with no private key, and one not meant for signing SHALL each get a sentence naming the file and what to do, and SHALL hold the main button. No sentence SHALL hold the password. (SPEC.md: When something goes wrong)

#### Scenario: The wrong password

- **WHEN** a visitor types a wrong password
- **THEN** the page says "That password did not open the certificate. Check it and try again.", focus goes to the field, and nothing is signed

#### Scenario: A certificate with no key

- **WHEN** a visitor opens a file that holds a certificate and no private key
- **THEN** the page says it holds no private key that goes with its certificate, and the main button stays unavailable

### Requirement: Work on a certificate file is bounded

A certificate file over 1 MiB, nested deeper than 32 levels, holding more than 8 keys or 32 certificates, or asking for more key-stretching rounds than 2,000,000 (old scheme) or 10,000,000 (new) SHALL be refused before that work is done. (SPEC.md: Privacy, limits and security)

#### Scenario: A crafted file asks for a billion rounds

- **WHEN** a certificate file asks for more rounds than the limit
- **THEN** it is refused with a sentence at once

### Requirement: The page says what the signature does not do

The page SHALL say that nothing is drawn on the pages, that trust depends on who issued the certificate, that no timestamp server and no revocation check is used because each would send a request to another company, that the time is the device's, and that the certificate and the name in it become part of the file. (SPEC.md: Principles)

#### Scenario: The page is read

- **WHEN** the text below the tool and the result's notes are read
- **THEN** each of these is said
