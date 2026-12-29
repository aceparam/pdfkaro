# Spec Delta

## ADDED Requirements

### Requirement: Certificates are declared in the registry

A certificate option SHALL be declared in the registry with words only: its label, button words, hint, waiting sentences, a sentence for each problem and a notice for each kind of date. It SHALL be the tool's first option, so a tool has at most one, and the tool's engine SHALL be one that reads certificates. (SPEC.md: Architecture and tech stack)

#### Scenario: A tool declares two

- **WHEN** a registry entry has two certificate options
- **THEN** the registry test fails
