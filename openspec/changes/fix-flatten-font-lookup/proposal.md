# Proposal

## Why

This is a fix to a shipped tool, Flatten PDF (`/flatten-pdf`, Phase 2, "Make smaller and fix", after Repair PDF; `CLAUDE.md` entry 35), not a new tool, and it takes no catalogue position. It is the last item of the owner's order of 2 Dec 2026 recorded in `CLAUDE.md` entry 43 ("…then the drawing of several-line, comb, centred and right-aligned boxes, then `fix-flatten-font-lookup`"); the box drawing (`add-form-box-drawing`, entry 45) and the thumbnail cap (entry 47) are merged and archived. `add-fill-pdf-form` design decision 4 and entry 41 name it.

When qpdf draws a field itself (`--generate-appearances`, which Flatten PDF runs when the form asks readers to draw its fields or a value has no drawing), it takes the font the field's `/DA` names from the widget's own `/AP /N` drawing's `/Resources /Font` first, and only when that list does not hold the name from `/AcroForm /DR /Font`. Flatten PDF judges whether a field can be drawn against the font in `/AcroForm /DR` only. So it judges a font qpdf may not draw with:

- **Turned away, though qpdf would draw it right.** A field asking to be drawn whose font is only in its own drawing's resources is turned away as "a font the form lacks": measured, a WinAnsi Helvetica there with no `/DR` font, value `it's`, is turned away today, and qpdf draws it as typed.
- **Drawn wrongly, though it should be turned away.** A field whose own drawing names `/Helv` as Symbol while `/AcroForm /DR` names `/Helv` as WinAnsi Helvetica is flattened today and its `abc` comes out as `αβχ`; with a Helvetica of no encoding in the drawing, `it's` comes out as `it’s` (qpdf draws `'` as a curly quote there, which Flatten's own rule refuses in such a font). Flatten judged the `/DR` font; qpdf drew with the drawing's.

No fixture or measured real form changes verdict (design "Which files change"): `form.pdf`, `tagged.pdf` and `flatten-kinds.pdf` hold their field fonts only in the fields' drawings, but they do not ask qpdf to draw (and `form.pdf` has no value), so no font is judged; the text fields of the IRS 1040, W-9, W-4 and 8822 have no drawing, so both lookups find `/DR`. Every fixture's output stays byte for byte; the change is proven on files written in the tests.

Measured while writing this proposal with the qpdf the browser uses (`--flatten-annotations=print --generate-appearances`, design "Measurements"): qpdf drew with the drawing's font in each of these cases; it ignored a field's or widget's own `/DR`; and when the drawing's font list held the name with something that is not a font (a number, a stream), qpdf drew with that entry and did not look in `/AcroForm /DR`, while Fill a form's shared lookup (`fieldFont`) and its copy (`fontPlace`) fall through to `/AcroForm /DR` there. `SPEC.md` "What we are building" rule 4 and Flatten PDF's spec ("Fields this tool cannot draw as a reader shows them") ask that no file is given back with letters drawn other than as a reader shows them.

## What Changes

- **One font lookup, in qpdf's order, shared by both form tools.** `fontPlace` moves from `src/engines/tools/fill-pdf-form.ts` into `src/engines/fields.ts` and becomes the one lookup; `fieldFont` is removed (its one caller takes `fontPlace(…)?.dict`), so the test that held the two equal goes. The lookup reads the widget's own `/AP /N` drawing's `/Resources /Font`, then `/AcroForm /DR /Font`, and nothing else.
- **An entry that is there but is not a font stops the lookup, as in qpdf.** When the drawing's font list holds the name with a value that is neither `null` nor a reference to a missing object, that value is the font qpdf uses; if it is not a dictionary there is no font to judge, so Flatten PDF turns the file away and Fill a form leaves the field as it is ("This field cannot be filled here."), never falling back to `/AcroForm /DR`. A `null` entry or a missing object is skipped, as qpdf skips it. This is the one change to Fill a form (already shipped), on crafted files only: no fixture or measured real form has such an entry.
- **Flatten PDF judges the font from that lookup.** For each widget qpdf would draw, Flatten passes the widget's drawing (when it has one) to the shared lookup and judges the font found with its existing rule; `fontDraws` takes the found font's dictionary instead of a `/Font` list and a name. Flatten keeps its own character rule (`fontDraws` and `drawable`: Type 1 or TrueType, not Symbol or Dingbats, no encoding or a standard one, the Western European set only with WinAnsi, plain ASCII without `'` and `` ` `` otherwise); only where the font is found changes.
- **Nothing on the page changes.** No words, notice, failure kind, option, built file or request. Flatten PDF's page text already says letters outside Western European ones and "a few rarer kinds" are turned away; it names no font place. The qpdf instance count at read time and in a job is unchanged for both tools: the lookup reads the dictionaries already read.
- **The `/Tx` editing stays in Fill a form.** Entry 45 noted that this change "must change `fontPlace` with `fieldFont` and move the `/Tx` editing into a shared file". This change does the first and leaves the second to the change that makes Flatten PDF draw centred, right-aligned, comb and several-line boxes (design decision 4): moving it now would give a shared file one importer and no behaviour, and `SPEC.md` "Build phases" 3 puts a shared piece in its own pull request before the tool that needs it, which is that later change, not this fix.

Out of scope:

- Flatten PDF drawing centred, right-aligned, comb and several-line boxes itself, and moving the `/Tx` editing (`drawingTextPart`, `drawnMode` and the part-replacing editor) out of `fill-pdf-form.ts` for it.
- Making Flatten PDF's character rule match Fill a form's `fontRule` (Fill leaves subset fonts and `/Differences` that remap 32 to 126; Flatten judges `/Encoding` only by name and turns away any encoding dictionary). Recorded in design "Found, not changed".
- A drawing with no `/Resources` dictionary whose font is found in `/AcroForm /DR`: qpdf then draws with that font's name but adds no resource for it, so the new file names a font it does not hold and each reader substitutes one (measured; PDF.js still finds the text). Already on `main` for both tools, unchanged here; owner question 2.
- `fix-field-drawing-reads` (unpacking field drawings with our own capped code), and qpdf's own drawing cost on many boxes sharing one large `/Font` dictionary.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `flatten-pdf`: "Fields this tool cannot draw as a reader shows them" judges the font qpdf draws with, found in the widget's own drawing's resources before `/AcroForm /DR`, with scenarios for both directions of change.
- `fill-pdf-form`: "Fields listed but left as they are" gains a scenario: a field whose drawing's font list names its font with something that is not a font is left as it is, as qpdf would draw with that entry.

## Impact

- Code: `src/engines/fields.ts` (`fontPlace` moved in as the one lookup, telling a stream from a missing object; `fieldFont` removed; `fontDraws` takes a font dictionary); `src/engines/tools/flatten-pdf.ts` (step 3 looks the font up per widget with its drawing; `dr` and `fonts` removed); `src/engines/tools/fill-pdf-form.ts` (imports `fontPlace`; its own copy removed). No other engine imports these.
- Tests: `tests/unit/fields.test.ts` (the lookup, both orders, every kind of entry), `tests/unit/flatten-pdf.test.ts` (failing-first files in both directions), `tests/unit/fill-pdf-form.test.ts` (the not-a-font entry; the equality test replaced), crafted-file helpers in `tests/unit/flatten-helpers.ts`. Every fixture byte for byte, both tools.
- Where the file is processed: in the browser, in the tool worker, as now. No network request is added; no request carries file contents, file names or passwords.
- Built files: `fields-*.js` grows and `fill-pdf-form-*.js` shrinks by about the size of the moved function; no file added or removed. Page budget and when WebAssembly is fetched: unchanged.
- Dependencies: none added; `LICENSES.md` unchanged.

## Open decisions and owner questions touched

- **Flatten PDF defaults, question (6)** (one sentence for every reason a file is turned away): unchanged; the files this change turns away hear the existing sentence.
- **Fill a form defaults, question (1)** (fields left with a reason): one more crafted case is left with the existing "This field cannot be filled here." sentence.
- **"Shared pieces in tool pull requests"**: none ride along; the one lookup is moved, not added.

Questions for the owner, put in the pull request as default questions; neither blocks the build:

1. When a field's own drawing lists its font with something that is not a font, qpdf draws with that entry. Both tools now refuse it (Flatten turns the file away, Fill a form leaves the field) instead of judging the `/AcroForm /DR` font qpdf does not use. Default: refuse in both, as built.
2. A field whose drawing has no resources list, with its font only in `/AcroForm /DR`, is drawn by qpdf with a font the new file does not hold, and readers substitute one (Flatten PDF and Fill a form, already on `main`; no fixture or measured real form has it). Default: leave it for a later change and record it; this change does not alter it.
