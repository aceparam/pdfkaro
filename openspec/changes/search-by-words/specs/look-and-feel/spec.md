## MODIFIED Requirements

### Requirement: Home page

The home page SHALL hold the site name, one sentence, a plain text box that filters the list ("What do you need to do?"), and every tool as a text link under the seven group headings, each with a one-line description. It SHALL hold nothing else. The box SHALL look for the phrase as typed and, only when no tool holds it, for tools where every typed word begins a word of the name or description, in any order. (SPEC.md: What to build)

#### Scenario: A visitor filters the list

- **WHEN** a visitor types "merge" in the box
- **THEN** only tools matching "merge" remain listed

#### Scenario: Words that are not side by side

- **WHEN** a visitor types "remove password"
- **THEN** only "Remove a password" remains listed

#### Scenario: A phrase found as typed

- **WHEN** a visitor types "pdf to jpg"
- **THEN** only "PDF to JPG" remains listed

#### Scenario: The served page is read

- **WHEN** the home page is fetched and no script is run
- **THEN** every tool is listed as a link in the response
