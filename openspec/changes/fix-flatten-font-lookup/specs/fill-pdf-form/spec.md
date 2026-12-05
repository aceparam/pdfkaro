## MODIFIED Requirements

### Requirement: Fields listed but left as they are

Signature fields, fields that run scripts and list boxes SHALL be listed with their reason, as the owner decided. Fields set not to be changed and fields this tool cannot fill safely (a font it cannot measure, a several-line value with a line break, a drawing with marked content beside its text part, a drawing whose font list names the field's font with something that is not a font) SHALL be listed the same way. Each SHALL be left exactly as it is in the new file. A field's font SHALL be found where qpdf takes it when it draws: the field's own drawing's font list first, then the form's font list (`/AcroForm /DR`), the second only when the first has no entry of that name, an entry of `null` or a reference to a missing object counting as none. (CLAUDE.md: Owner decisions, 1 Dec 2026, "Text, ticks, choices", "List, leave for now" and "Ship now, draw next"; SPEC.md: What we are building, rule 4)

#### Scenario: The owner's reasons

- **WHEN** `fill-kinds.pdf` is read
- **THEN** its signature field says "A signature field. Left as it is. You can sign it in a PDF reader afterwards.", its field with a keystroke script "This field runs a script. Left as it is. You can fill it in a PDF reader afterwards.", and its list box "This tool cannot fill this kind of field yet. Left as it is. You can fill it in a PDF reader afterwards."

#### Scenario: A box of several lines holding a line break

- **WHEN** a several-line box's current value holds a line break
- **THEN** it says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", as the page's field takes one line, while a several-line box of the same form holding no line break is filled

#### Scenario: This tool's reasons

- **WHEN** `fill-kinds.pdf` is read
- **THEN** its read-only field says "The form does not allow changes to this field.", and its password, rich-text, subset-font and differing-words drop-down fields, the field whose drawing shows `SECRET-OLD`, a picture or an inline picture outside its text part, and the field whose box holds its own value each say "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards."

#### Scenario: Boxes the tool cannot measure or place

- **WHEN** a centred box's font has no widths and is not a standard font, a letter box has no `/MaxLen`, a right-aligned box with no drawing is turned a quarter by its settings, a box's alignment (`/Q`) is not 0, 1 or 2, a box's drawing leaves a text object open before its text part, or a letter box's drawing with no text part does not close what it opens
- **THEN** each says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards."

#### Scenario: A font entry that is not a font

- **WHEN** a text box's own drawing lists its font name with a number or a stream (direct, or a reference to a stream), while the form's font list names a Helvetica with WinAnsi encoding of the same name, for a left-aligned box qpdf would draw and for a centred box this tool would draw
- **THEN** each says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", and is left byte for byte, as qpdf would draw with that entry and not with the form's font; where the drawing lists the name as `null`, the form's Helvetica is used and the box can be filled as before

#### Scenario: Marked content beside the text part

- **WHEN** a text box's drawing wraps its text part in other marked content whose `/ActualText` holds its old value, or marks a part of its drawing for a layer
- **THEN** it says "This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.", whether this tool or qpdf would draw it, so the old value is never kept beside the answer

#### Scenario: Left exactly as they were

- **WHEN** a visitor fills one text box of `fill-kinds.pdf`
- **THEN** in the new file every other field holds its old value and its old drawing byte for byte, including the several-line, letter-box, centred and right-aligned fields and the other field sharing the filled field's drawing, which does not show the answer

#### Scenario: Nothing can be filled

- **WHEN** a form's every listed field is left as it is
- **THEN** the fields are listed with their reasons, and the main button cannot be used, with "None of these fields can be filled here."

#### Scenario: Fonts found the same way in every place

- **WHEN** a text box has no drawing of its own and its font is in the form's font list, or its drawing lists its font as a font
- **THEN** that font decides the field's characters and, for a box this tool draws, its widths, whichever of the field's checks and drawing steps uses it, so one field is never judged by one font and drawn with another
