# Spec Delta

## ADDED Requirements

### Requirement: Item contents stay in the browser

The words and kinds of placed items SHALL be kept only in the page's memory and sent only to the tool worker with the job. They SHALL never be stored, put in the address or title, logged, or sent in any request, and the harness engine's report SHALL never hold an item's words. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries an item's words

- **WHEN** the harness page is used to pick a file, add a box and a label, type "Jq5label Vx2word" in the label, run the job and download its report, with every request recorded and the file's name, a word from its page text and both typed words as the secrets
- **THEN** every request after the pick passes the shared no-upload rules for the harness build's files, none holds a secret, no cookie, storage entry or address change is made, the console holds no typed word, and the downloaded report holds the label's length and no typed word
