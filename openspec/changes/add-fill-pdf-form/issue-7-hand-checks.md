# Fill a form: hand checks for issue #7

Checks a person must make; the automated tests cannot. Each names what to look for. Real forms: IRS 1040, 8822, W-4 and W-9, and US OPM SF 2809, fetched from their publishers (never committed).

## The filled file in readers
- [ ] `form.pdf`, `fill-kinds.pdf` and each real form, filled on the page, opened in Chrome, Firefox, Adobe Acrobat Reader and macOS Preview: each answer drawn in its own box, in the box's font and colour; every field left as it is unchanged (the centred, letter-box, several-line, list-box and script fields of `fill-kinds.pdf`; the other field sharing `shareA`'s drawing shows no answer).
- [ ] The answers can be changed again in each reader (the form still works), and Adobe Acrobat Reader asks to save only after a change, not on closing an untouched filled file.
- [ ] Check boxes and radio buttons show the chosen state in each reader; the radio group's other button is off.
- [ ] `fill-xfa.pdf` and a filled IRS form in Adobe Acrobat Reader: the answers show (no XFA view of the old answers), with no message about a damaged form.
- [ ] A form marked for readers to draw its fields (`/NeedAppearances`), filled: each reader still shows every field and the new answers.
- [ ] A signed form filled: Adobe Acrobat Reader says the signature is no longer valid; the signature field is unchanged.
- [ ] Printing a filled form from each reader: the answers print in their boxes.

## On the page
- [ ] Firefox, Safari and Edge on a computer; Android Chrome and iOS Safari at phone size: a long form (the 2,000-field form) scrolls with no sideways scroll; "Show the next 200 fields" adds rows over a few frames and moves focus to the first added field.
- [ ] Phone keyboards: Enter (or "Next") in a text field moves to the next field, never starts the job; Enter while a word is composed is left alone.
- [ ] A native drop-down on Android and iOS lists the choices, including a 200-character one, with no sideways scroll.
- [ ] Typing with iPhone smart punctuation on into a plain-letter box (`plain`) and a no-quotes box (`noquotes`): curly quotes and long dashes are refused with the marks sentence, never silently changed.
- [ ] Chrome's and Safari's autofill: no saved details are offered into the fields (the page asks the browser not to); if a browser offers anyway, note which.
- [ ] Session restore in Chrome and Safari (closing and reopening the tab) and in Firefox after a crash or restart: no answer comes back in a text field or check box.

## Keyboard and screen reader
- [ ] Keyboard only: Tab reaches every control in order; Space ticks a check box; arrow keys move through a radio group; the focus outline is visible at each step.
- [ ] VoiceOver, NVDA and TalkBack: "Fields in this form" and each page heading are read; each control with its label, its limit and "Also on page …" where it has it, and its state; each radio group by its name; each left field's reason read as text; a refused answer's sentence read with its field; "Showing 400 of 2,000 fields" said once the batch is complete.

## The multilingual file
- [ ] `multilingual.pdf` shows "has no form fields to fill." in every browser above.
