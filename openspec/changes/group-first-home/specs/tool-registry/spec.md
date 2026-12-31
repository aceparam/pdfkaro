## ADDED Requirements

### Requirement: A group's few words

Each group SHALL declare `intro`, the few words the home page shows under its link: one plain sentence of at most 45 characters that names jobs its published tools do and says nothing about where files go. (CLAUDE.md: Owner decisions, 31 Dec 2026)

#### Scenario: The words are checked

- **WHEN** a group's `intro` is empty, longer than 45 characters, has an exclamation mark, or matches `/device|browser|upload|never leaves|not sent/i`
- **THEN** the registry test fails and names the group
