## MODIFIED Requirements

### Requirement: Fields this tool cannot draw as a reader shows them

When qpdf would draw fields itself, every widget it would draw SHALL be judged as qpdf reads it, up the widget's own `/Parent` chain, and the file SHALL be turned away before the job, with the tool's notice, if any cannot be drawn as a reader shows it, or the form is drawn by XFA alone. Each widget's font SHALL be judged where qpdf takes it when it draws: from the widget's own drawing's font list first, and from the form's font list (`/AcroForm /DR`) only when the drawing has none of that name; an entry in the drawing's list that is there but is not a font SHALL count as a font that cannot draw. The engine SHALL judge again before writing. (CLAUDE.md: Owner decisions, 28 Nov 2026; SPEC.md: What we are building, rule 4)

#### Scenario: What cannot be drawn

- **WHEN** a widget qpdf would draw is a password field; holds a character outside the shared standard-font set or its font's encoding, in its value or any `/Opt` entry; has several lines, centring, right alignment or a comb; holds rich text or a script format; has a `/DA` that is not numbers, one font and size, and one grey, RGB or CMYK colour, or is over 256 bytes; names a font that neither its own drawing nor the form holds, or one not simple with a standard encoding; holds text that is not decoded exactly as qpdf decodes it; has an `/Ff` that is not a whole number from 0 to 4,294,967,295; is not reachable from `/Fields`, or has a looping or too-deep `/Parent` chain; or is a check box or radio button that is on with no drawing
- **THEN** the file is turned away, and no new file ever holds `?` in place of a field's letters or a password field's value

#### Scenario: A font only in the field's own drawing

- **WHEN** a form asks readers to draw its fields, and a text field holding `it's` names `/Helv`, which only the field's own drawing lists, as Helvetica with WinAnsi encoding (the form's font list has no `/Helv`)
- **THEN** the file is not turned away, and the new file draws `it's` in that font, found as typed by searching

#### Scenario: The drawing's font differs from the form's

- **WHEN** a form asks readers to draw its fields, the form's font list names `/Helv` as Helvetica with WinAnsi encoding, and a text field's own drawing names `/Helv` as Symbol (holding `abc`), or as Helvetica with no encoding (holding `it's`)
- **THEN** each file is turned away at read time and the job refuses it, so no new file shows `αβχ` or a curly quote in place of what the field holds

#### Scenario: An entry that is not a font

- **WHEN** a form asks readers to draw its fields, the form's font list names `/Helv` as Helvetica with WinAnsi encoding, and a text field's own drawing lists `/Helv` as a number or a stream
- **THEN** the file is turned away; but where the drawing lists `/Helv` as `null` or as a reference to an object the file lacks, the form's Helvetica is judged, as qpdf then takes it

#### Scenario: Fields whose fonts are only in the form's list

- **WHEN** a form asks readers to draw its fields and its text fields have no drawing of their own, their fonts in the form's font list
- **THEN** each field is judged with the form's font exactly as before this change

#### Scenario: Letters in other scripts

- **WHEN** a visitor chooses `flatten-cannot-draw.pdf`, a form that asks readers to draw its fields and holds Hindi, Telugu, Arabic and Chinese values
- **THEN** the file's row says "Cannot be flattened by this tool", and the page says "flatten-cannot-draw.pdf cannot be flattened by this tool." with the tool's advice (fields it cannot draw yet, too many comments on a page, or a file too large to check) and "Choose another file", and shows no main button

#### Scenario: A file too large to check

- **WHEN** a visitor chooses `compress-json-bomb.pdf`, whose dictionaries pass the shared 64 MB cap
- **THEN** it is turned away with the same row words, heading and advice, none of which claims the file has fields or comments

#### Scenario: Settings read through the widget's own parent

- **WHEN** a widget sits in field A's `/Kids` but its `/Parent` is field B, a password field holding `SECRETPWKIDS`; or `/Fields` is empty and an orphan text widget is a password field holding `SECRETORPHAN`
- **THEN** each file is turned away at read time and the job refuses it, and neither string is ever drawn

#### Scenario: Fields that already carry their drawing

- **WHEN** a form that does not ask readers to draw its fields holds a Hindi value in a field whose own drawing shows it
- **THEN** the file is not turned away, and the field's own drawing is drawn as it is

#### Scenario: Every fixture as before

- **WHEN** Flatten PDF is run on every file in `tests/fixtures/`
- **THEN** each read outcome is unchanged and each new file is byte for byte the same as before this change, because no fixture asks qpdf to draw a field whose font the two lookups find in different places
