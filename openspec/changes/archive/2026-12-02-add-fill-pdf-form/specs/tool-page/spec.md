# Spec Delta

## MODIFIED Requirements

### Requirement: Long forms are shown in batches

At most 200 fields SHALL be shown at first, with a button naming how many more it adds, which moves focus to the first field it added. Each batch SHALL be drawn over several frames, paced by time: about 8 ms of the page's own work a frame, at least one row a frame, the button shown once the batch is drawn. Typing in one field SHALL draw only that field again. (SPEC.md: What we are building, rule 5; Definition of done, Each tool, 100 ms)

#### Scenario: A long form

- **WHEN** a form of 2,000 fields has been read
- **THEN** 200 fields are shown, then the button "Show the next 200 fields"; pressing it shows 200 more, moves focus to the first field it added, says "Showing 400 of 2,000 fields", and a page whose fields run past a batch keeps one heading; typing in one field draws only that field again

#### Scenario: Rows over several frames

- **WHEN** a batch of 200 fields is shown at CPU ×4 (Fill a form's task 6.3)
- **THEN** its rows appear over several frames, as many a frame as about 8 ms of the page's own work allows and at least one (heavy rows one or two, ordinary rows many), focus moves to the first added field once it is drawn, "Showing N of M fields" is said once the batch is complete, and no task of the page's own code takes more than 100 ms
