# Spec Delta

## ADDED Requirements

### Requirement: Item contents are checked by the engine

An engine sent a placement with kinds SHALL take its contents only when they are a plain list exactly as long as the accepted places, each entry a plain object holding exactly its kind and, only when that kind holds words, a text the kind's text field would take, cleaned; otherwise it SHALL refuse before reading the file, with a fixed error that never holds a value sent. (SPEC.md: Rules for the code, 2; Privacy, limits and security)

#### Scenario: Good contents

- **WHEN** the harness engine is sent two places and the contents box, then label with "Paid"
- **THEN** it accepts both and its report lists a box and a label holding 4 characters, with each place

#### Scenario: Contents that do not match

- **WHEN** the contents are not an array, a subclass or typed array, one entry short or long, hold a hole, an entry with an unknown or missing key, `__proto__` as an own key, a prototype other than Object's, a kind not declared, a text on a kind with no words, no text on a kind with words, a text that is not a string, a text with a refused character, or a text over its limit
- **THEN** the engine refuses before reading the file, the error is the placement's fixed refusal, and the list's length is checked before any entry is read

#### Scenario: A placement with no kinds

- **WHEN** an engine with a placement that declares no kinds is sent contents
- **THEN** it ignores them and reads the places alone, as before

#### Scenario: The checks are not in the file every tool fetches

- **WHEN** the site is built and checked
- **THEN** the placement and contents checks and their fixed refusal are in no file that every tool fetches after a pick, and the check of the built site fails if they are
