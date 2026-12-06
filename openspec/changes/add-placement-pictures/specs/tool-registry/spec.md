# Spec Delta

## ADDED Requirements

### Requirement: Pictures for placed items are declared in the registry

A placement kind that holds a picture SHALL declare its picture's words in the registry only, and its rule (the picture types and the notice sizes) SHALL be written once, inside the placement's line in the plain module its engine reads. A placement with such a kind SHALL declare the key its pictures are sent under, and its engine SHALL read pictures and load fflate both when it reads files and in its job. (SPEC.md: Rules for the code, 1 and 2)

#### Scenario: The registry test checks picture kinds

- **WHEN** the registry test checks a placement whose kinds hold pictures
- **THEN** it fails unless a kind declares picture words exactly when its rule holds a picture rule; no kind holds both words and a picture; every picture word is plain, not empty and has no exclamation mark; the types are one or both of JPG and PNG with no repeat; the notice sizes are a whole number of megabytes from 1 to 50 and a whole number of millions of pixels from 1 to 100; a hint naming a size in MB names the kind's notice size; the placement's most items is at most the shared item cap; and the tool's engine has a picture reader, `fflate` in its read set and `fflate` in its job set; each with a failing case

#### Scenario: The pictures key is checked like an option key

- **WHEN** the registry test checks a placement's pictures key
- **THEN** it fails unless the key is given exactly when a kind holds a picture, is a plain word, and is not `passwords`, not a key the page's items send (`cuts`, `pages`, `turns`, `order`), not the placement's own key or contents key, and is used by no preset, no other option and no form key, each with a failing case

#### Scenario: Only the harness uses it

- **WHEN** the registry of this change is built
- **THEN** no published tool has a kind that holds a picture, the fourth harness tool's entry is checked by importing it directly, and every published page's words and props are unchanged
