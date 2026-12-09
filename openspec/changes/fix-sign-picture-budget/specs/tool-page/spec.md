## ADDED Requirements

### Requirement: A picture over a tool's work budget

When the worker answers that a picture chosen for an option is over its tool's work budget, the field SHALL show the tool's sentence for it, starting with the picture's name and its file size, between the label and the button, read with the button and tied to the main button, which SHALL do nothing when pressed. The picture SHALL stay named as tried, so the button reads "Choose another picture". (SPEC.md: States every tool handles, Too large; Tool page anatomy, 4 and 5)

#### Scenario: The worker answers over the budget

- **WHEN** a test entry's picture option is given an over-budget answer for `bomb.png` (10,486,209 bytes)
- **THEN** the field shows "bomb.png (10.0 MB) " followed by the tool's sentence, the status region says it once, the main button's description is that sentence, a press starts no job, and the button reads "Choose another picture"

#### Scenario: Kept and forgotten as other picture problems are

- **WHEN** the visitor presses "Choose another file", or "Start again", or removes the only file, after an over-budget answer
- **THEN** after "Choose another file" the picture and its sentence are kept; after "Start again" or removing the only file no picture is chosen and the sentence is gone

#### Scenario: How the sentence looks

- **WHEN** the sentence is shown at 360px, at 1280px, in dark mode or with text at 200%
- **THEN** it looks like the field's other problem sentences, a long file name wraps, and nothing overflows sideways
