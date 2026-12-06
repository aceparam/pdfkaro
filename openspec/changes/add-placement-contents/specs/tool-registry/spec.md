# Spec Delta

## ADDED Requirements

### Requirement: Kinds of item are declared in the registry

A placement's kinds SHALL be declared in its registry entry by their words only (an optional note among them), with the key their contents are sent under; each kind's rule (whether it holds words, their limit and character rule, its own starting size) SHALL be written once, in the plain module its engine reads, inside the placement's line. Every placement SHALL give its item name with its article. (SPEC.md: Rules for the code, 1 and 2)

#### Scenario: The registry test checks kinds

- **WHEN** the registry test checks a placement with kinds
- **THEN** it fails unless every kind's words are plain, not empty and have no exclamation mark; kind values are unique lower-case words; the kinds in the registry and in the module's line are the same set; a kind holds a text field's words exactly when its rule holds a text rule, whose limit is from 1 to 1,000 and whose character rule is a known one; a kind's own starting size is no smaller than the placement's smallest side; a kind's note, when given, is plain and not empty; and the contents key is not `passwords` (the key the worker sends), not a key the page's items send (`cuts`, `pages`, `turns`, `order`), and is used by no preset, no other option and no form key, each with a failing case

#### Scenario: A placement with no kinds

- **WHEN** the registry test checks a placement that declares no kinds
- **THEN** it fails if the placement gives a contents key or its module line gives kinds, and passes with its item name with an article

#### Scenario: Only harness tools use it

- **WHEN** the registry of this change is built
- **THEN** no published tool has a placement, the third harness tool's entry is checked by importing it directly, and every published page's words and props are unchanged
