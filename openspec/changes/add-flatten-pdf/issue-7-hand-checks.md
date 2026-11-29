# Flatten PDF: hand checks for issue #7

Draft, to be posted to issue #7 when the pull request opens (task 9.3 of `add-flatten-pdf`). Each check is done by
hand on a real device; none can be automated here. Files: `tests/fixtures/form.pdf`, `tests/fixtures/flatten-kinds.pdf`,
`tests/fixtures/tagged.pdf`, `tests/fixtures/multilingual.pdf` with a highlight added (as in `tests/unit/flatten-pdf.test.ts`),
and one real filled form (a government or bank form filled in Acrobat Reader, and one filled in Chrome's viewer).

## Opening the flattened files

In Chrome, Firefox, Adobe Reader (desktop) and macOS Preview, for each flattened file:

- [ ] The filled values, ticks and choices show in their places, at the same size and colour as before; nothing can be typed into them.
- [ ] No form, field list or signature panel is left (Acrobat: Prepare Form and the Signatures panel show nothing).
- [ ] `flatten-kinds.pdf`: the highlight, blue square, stamp, drawn note icon and the magenta print-only square show; the cyan screen-only, green hidden and olive invisible squares do not.
- [ ] `flatten-kinds.pdf`: the red square in the layer "Off layer" does not show while the layer is off, and shows when it is turned on in the reader's layers panel (Acrobat, Firefox; Chrome and Preview have no layers panel: it must stay hidden).
- [ ] A square whose own layer (A) is on and whose drawing's layer (B) is off, as in `tests/unit/flatten-stage2.test.ts`: PDF.js shows it before flattening and hides it after (the drawing is placed with both layers, `/AllOn`); check what Acrobat, Firefox and Preview show before and after.
- [ ] `flatten-kinds.pdf`: both plain links and the drawn link open their addresses; the attachment icon opens `kept.txt`; the note and the reply with no drawing still open with their words and author; the redaction mark is still a redaction mark, not applied.
- [ ] `flatten-kinds.pdf`: the signature's line is drawn; Acrobat does not show the document as signed or certified.
- [ ] `flatten-kinds.pdf` page 2 (turned a quarter): the highlight and the note's icon sit where they did before flattening.
- [ ] Searching finds "Drawn value", "SECRET-UNDER" (under the black box and the redaction mark) and "SECRET-LONG-TAIL" (the part the field's box hid), as the page says.
- [ ] The real filled forms: every value in place; any field the reader drew with a border or background now drawn without it is noted for the owner (design, Risks).
- [ ] Each file prints, with what shows on screen.

## The multilingual file

- [ ] `multilingual.pdf` with a highlight added and flattened: a reader of each script (Hindi, Telugu, Arabic, Chinese) confirms the text is unchanged in Chrome, Firefox, Adobe Reader and Preview.
- [ ] A form with a Hindi value in its own drawing, not asking readers to draw it (made as in the unit test): flattened, the Hindi value shows as before.

## Browsers, phones and access

- [ ] The page in Firefox, Safari and Edge, and on Android Chrome and iOS Safari at phone size: pick, password, flatten, download, nothing to flatten, turned away.
- [ ] Keyboard alone: pick, the password, the main button, the result and Download.
- [ ] Screen reader (VoiceOver on macOS and iOS, NVDA on Windows): the row, progress, the result heading and notes, the no-new-file heading and advice, and the turned-away heading and advice are read.
- [ ] A tagged file flattened (`tagged.pdf`): in Acrobat's tags panel and a screen reader, the tags are kept, the note and link are read, and the drawn field value is not read (as the page says).
- [ ] Text contrast of the turned-away notice at least 4.5 to 1 in light and dark.

## Words

- [ ] The owner reviews the page text, the result notes, the turned-away advice, the no-new-file words and the hub words (owner question 3).
