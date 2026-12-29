# Spec Delta

## ADDED Requirements

### Requirement: The certificate library

Certificate files SHALL be read with `node-forge`, pinned, in a built file of its own that only Sign with a certificate fetches, after a pick. Web Crypto SHALL make every signature, with a key that cannot be exported. `check:worker` SHALL fail if another engine loads that file or if a source names node-forge's `estimateCores`, which starts workers. (SPEC.md: Architecture and tech stack; Definition of done, Speed)

#### Scenario: Another tool is used

- **WHEN** any other tool page is opened and a file is picked
- **THEN** the certificate library is not fetched
