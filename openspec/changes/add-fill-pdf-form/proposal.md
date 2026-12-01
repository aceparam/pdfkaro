# Proposal

## Why

Phase 2 is being built before the Phase 1 gate, by the owner's decision of 23 Nov 2026 (`CLAUDE.md`, "Phase 2 starts before the Phase 1 gate"), browser tools first, in catalogue order. Every browser row of "Organise pages", "Make smaller and fix", "Convert to PDF" (HEIC left out by the owner) and "Convert from PDF" up to Extract images is merged and archived. The next browser row is **Fill a form** (`/fill-pdf-form`, "Edit and sign", Browser, Phase 2, the first Phase 2 row of its group, after Sign PDF). People need it for the job in `SPEC.md` "What we are building": a form arrives as a PDF, and it must go back filled in, often from a phone.

`SPEC.md` names the tool and puts "form filling" in the drawing row of the tech stack. **The owner decided its scope on 1 Dec 2026** (`CLAUDE.md: Owner decisions, 1 Dec 2026`):

- **"A plain list":** each field an ordinary input in the page's one column, labelled by the field's own tooltip or name, in page order with its page number. Filling on top of the page picture can come later.
- **"Text, ticks, choices":** text boxes, check boxes, radio buttons and drop-down or list choices are filled; signature fields and fields that run scripts are listed but left as they are, and the page says so.
- **"Keep the form":** the filled file keeps a working form, so answers can be changed later in any reader.
- **"Western European only":** typed answers accept only the standard font's Western European characters, other letters refused with a sentence until issue #20.

This plan measured what our qpdf build does when a form is filled (design, "Measurements"): with a JSON update setting each field's value and `--generate-appearances`, qpdf draws a one-line, left-aligned text field and a drop-down exactly, keeps the field's border and background, keeps the form, and passes `--check`. It also redraws **every** text and choice field on the pages, drawing multi-line, comb, centred and right-aligned fields wrongly, a drop-down by its stored word rather than its shown word, and a list box over its old selection. Setting aside the fields the visitor did not change, as Flatten PDF sets links aside, leaves them exactly as they were drawn (measured).

## What Changes

- **A new page, `/fill-pdf-form`,** from a new registry entry under "Edit and sign", after Sign PDF. One PDF, listed as one row (first page's thumbnail, name, pages, size).
- **The form's fields as a plain list** below the row, once the file is read: grouped under "Page 1", "Page 2" and so on, in page order, each field once at the first page it appears on, labelled by its tooltip, else its full name. Each shows what it holds now:
  - a text box as a one-line text field, holding the current answer, up to the field's own most characters (at most 1,000);
  - a check box as a check box;
  - a radio group as a group of radio buttons under the field's label, each named by the form's own word for it;
  - a drop-down as a drop-down of its choices.
- **Listed but left as they are, each with a short reason:** signature fields and fields that run scripts (owner, 1 Dec 2026); and, by this plan, fields set not to be changed, and fields this tool cannot draw as a reader shows them yet: several lines, letter boxes (combs), centred or right-aligned text and list boxes (owner question A, needed before the build), and password fields, rich text, drop-downs whose shown and stored words differ, and fields whose font or current value cannot be read exactly (owner question 2). Push buttons and hidden fields are not listed.
- **The main button, "Fill in and download",** waits until at least one answer is changed (owner question 5). Answers are checked in the page and again in the engine: typed answers take only the standard font's Western European characters on one line (owner, 1 Dec 2026), and no more than the field's limit.
- **What the new file holds:** each changed field's value, drawn into its box so it shows in every reader; check boxes and radio buttons set to the chosen state; every other field, comment, link, bookmark, attachment, tag and the document's details exactly as they were. The form still works, so every answer can be changed later in any reader (owner, 1 Dec 2026). A form also made with Adobe's XFA has that part removed, so every reader shows the new answers (owner question 4).
- **No password and no restrictions** on the new file, as for the page tools, including a restriction on filling in forms (owner question 3). A digital signature already in the file stops being valid; the page says so.
- **A file with no fields to fill** says so when read and holds the main button. A form made with XFA alone, a file with more than 2,000 fields, or one too large to check is turned away with the tool's sentence (owner question 6).
- **Output** `report-filled.pdf`; progress "Reading the file", then writing, with Cancel.
- **The "Edit and sign" hub words** gain filling in a form.
- **The Privacy page draft** gains a Fill a form paragraph: what happens to typed answers, and what the request count can tell.

### Scope

- **One tool, on one shared change merged first.** The list of a file's fields is data found when the file is read, not options fixed in the registry. Showing it, holding its answers and sending them is a new shared piece, so by `SPEC.md` "Build phases" rule 3 and `openspec/config.yaml` it comes first in its own change and pull request: **`add-form-fields`**, to be proposed next. Design decision 2 lists what this change needs from it. This change is not built until it is merged.
- **A move with no change in behaviour, before the build** (task 0.1, its own pull request, as for entries 27, 29, 33 and 36 of `CLAUDE.md`): Flatten PDF's field rules (the `/DA` grammar, the font and character checks, the flag bits) go into `src/engines/fields.ts`, and its drawing measurement into `src/engines/qpdf-json.ts`, because no engine under `src/engines/tools/` imports another. Flatten PDF stays byte-identical.
- **Out of scope:** filling on top of the page picture (owner, 1 Dec 2026); drawing fields of several lines, combs, centred or right-aligned text, list boxes and password fields (a later change could draw them with pdf-lib on a scratch document, as `stamp.ts` draws); letters outside Western European ones (issue #20); running a form's scripts; signing a signature field (Sign PDF and the phase 3 certificate tool); typing one's own words into an editable drop-down; saving or reusing answers; importing or exporting form data; flattening (Flatten PDF); next steps after the result.

### `SPEC.md` sections

- "Tool catalogue": Fill a form, `/fill-pdf-form`, Browser, Phase 2, under "Edit and sign" after Sign PDF; scoped by the owner's decisions of 1 Dec 2026.
- "What we are building": rules 4 (honest about limits) and 5 (works on a phone).
- "Architecture and tech stack": the drawing row names `@cantoo/pdf-lib` for form filling; this plan uses qpdf and justifies it (design decision 1, the `tool-engines` delta, owner question 1). "Rules for the code" 1 to 4.
- "Tool page anatomy": parts 1 to 7; every state in "States every tool handles".
- "Details that apply everywhere": output names; nothing downloads on its own.
- "SEO": "Every tool page"; "Site-wide" (hub words).
- "Privacy, limits and security": "Browser tools"; "Whole site".
- "Build phases": Phase 2, with the owner's decision of 23 Nov 2026; rule 3 (the shared piece first).
- "Definition of done": "The test set" (a fillable form, the multilingual file); "Each tool": form fields and text stay intact apart from the answers changed, keyboard and screen reader, the no-upload test.

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, the file name, a field's name, label, value or answer, or a password. The tool declares `loads: { read: ['qpdf'], job: ['qpdf'] }`: after a pick the page fetches the read set (qpdf and its WebAssembly) and the draw set (PDF.js), whatever the file holds; the job's fresh worker loads the job set. No dependency is added. One new shared built file is expected, `fields-*.js`, once `fields.ts` has two importers (Flatten PDF would then fetch it too; named, task 4.2).

**Request differences named** (owner question 11): as for Flatten PDF, the qpdf instance count at read time can tell whether a file was damaged or waiting for its password, or too large to check; it does not follow how many fields the file has or which can be filled. A job always runs the same steps (seven instances), whatever was changed. Starting a job tells GitHub that the file had a field to fill and that the visitor changed one.

## Owner decisions and questions

**Decided by the owner** (`CLAUDE.md: Owner decisions, 1 Dec 2026`): a plain list; text, ticks and choices filled, signature and script fields listed and left; the form kept; Western European letters only. Nothing blocks planning; the build waits for `add-form-fields` and for the owner's word on question A.

**Needs the owner's word before the build** (it narrows a decision of 1 Dec 2026, so it is not a default the agent may take alone):

A. **Text boxes and lists qpdf cannot draw.** "Text, ticks, choices" fills text boxes and list choices. qpdf draws only one-line, left-aligned text and drop-downs as a reader shows them (measured). Text boxes of several lines, letter boxes (combs) and centred or right-aligned text, and list boxes (one choice or several), would be drawn wrongly, so this plan lists them with a reason and leaves them as they are, as it does password fields, rich text and fields set not to be changed. These kinds are common on real forms (addresses, comb boxes for ID numbers). The other way: draw them ourselves in this change, with pdf-lib's text layout on a scratch document as `stamp.ts` draws, placed through the same update (design decision 1, alternative D; about a third more engine work, and the job also loads pdf-lib). Recommended default: leave them for now, listed with "This field cannot be filled here yet", and draw them in the next change.

**Going ahead on defaults** (listed in the pull request and added to "Questions waiting for the owner"):

1. **Library.** `SPEC.md`'s tech stack names `@cantoo/pdf-lib` for form filling. This plan uses qpdf's own field drawing with our steps around it, as Flatten PDF does, because pdf-lib would read and rewrite the visitor's whole file outside Repair PDF's guards and reads fields from the form's tree rather than each box's own parents. The `tool-engines` requirement allows a justified choice. Default: qpdf.
2. **Other fields left as they are:** set not to be changed (read-only); password fields; rich text; drop-downs whose shown and stored words differ; a font that is not a Western (WinAnsi) font, or a `/DA` that is not plain; a current value that cannot be read exactly; a drawing too large to check. Each is listed with its reason. Default: leave and say so.
3. **Passwords and restrictions dropped,** as for the page tools (13 Nov 2026), including a restriction on filling in forms; the page asks visitors to fill only forms they may. Default: drop, and say so.
4. **XFA.** A form made with both XFA and ordinary fields has its XFA part removed, so Adobe Reader shows the new answers instead of the old ones; a form made with XFA alone is turned away. Default: yes.
5. **The main button waits** until an answer is changed (added to "Waiting main buttons"). Default: waits.
6. **Bounds:** at most 2,000 fields listed (more turns the file away), 200 shown at a time with "Show the next fields", 500 choices in one field, 1,000 characters in one answer, and Flatten PDF's bounds on widget entries, `/DA`, field text work and shared drawings. Default: keep.
7. **Names and words:** "Fill a form", heading "Fill in a PDF form", "Fill in and download", `report-filled.pdf`, the result notes and hub words. For the owner's text review.
8. **Labels:** the tooltip, else the full name (`address.line1`); a radio button by the form's export word, else its state name as written; no label at all becomes "Field 12". Default: keep.
9. **Required fields** are marked "(required)" in their label and not enforced; readers check them when a form is sent. Default: keep.
10. **Typed answers in memory:** kept through Cancel, a failure and "Go back to your file"; forgotten on "Start again", when the file is removed or replaced and when the page is left; never stored. The browser's form memory is off (`autocomplete="off"`), as for every text field on the site. Default: keep.
11. **Uniform requests:** the differences above. Default: accept, and say so on the Privacy draft.
12. **Signed files:** filling writes the file afresh, so a digital signature in it stops being valid, and signature fields are left as they are. The page says so (the existing "Signed files" question). Default: say so.
13. **Editable drop-downs** offer only their listed choices. Default: keep.

**Touched, not changed:** fonts for other scripts (issue #20); signed files; waiting main buttons; shared pieces in tool pull requests (this one splits, as the rule asks); the 20,000-page and 100 MB notices; licence, server host, money, analytics and AI tools are not touched. No open decision in `SPEC.md` needs more than its assumed default.

## Capabilities

### New Capabilities

- `fill-pdf-form`: what the Fill a form tool at `/fill-pdf-form` does: choosing one file, passwords, which fields are listed and how they are labelled, which can be filled and which are left as they are, the answers it takes, what the new file holds, files with no fields or turned away, bounds on hostile files, every state, nothing uploaded, which requests can differ, keyboard and screen reader, and the words on the page and the Privacy draft.

### Modified Capabilities

- `tool-engines`: "The library for each job". Filling a form uses qpdf's own field drawing, with our own steps before and after it, and no pdf-lib; the drawing scenario no longer names form filling.

## Impact

- **Before this change (not part of it):** task 0.1's move (Flatten byte-identical); the shared change `add-form-fields` (widget state, the field list component, its words, the worker message guard, sending answers, a failure kind for a refused answer).
- **New code:** `src/engines/tools/fill-pdf-form.ts` (reading the form, the plan, the two updates); `src/content/tools/fill-pdf-form.md`; `tests/unit/fill-pdf-form.test.ts`, `tests/unit/fill-helpers.ts`; `tests/e2e/fill-pdf-form.spec.ts`; fixtures from `make.mjs` section 21 (`fill-kinds.pdf`, `fill-xfa.pdf`).
- **Changed code:** `src/tools/registry.ts` (the entry, the "Edit and sign" hub words) and `tests/unit/registry.test.ts`; `src/engines/fields.ts` (field identity and the fill rules beside the moved ones) and `tests/unit/fields.test.ts`; `src/pages/privacy.astro` and `tests/unit/privacy-page.test.ts`; `tests/fixtures/make.mjs` and `README.md`; `tests/e2e/uniform-requests.spec.ts`, `tool-files.ts`, `performance.spec.ts`; other tools' no-upload forbidden lists (`/fill-pdf-form-/`); an `engine-loads` shard.
- **Reused, not copied:** `plainCopy` (`plain.ts`); `readPages`, `pageUpdateWriter`, `writePageUpdate` (`pages.ts`); `widgetSettingsReader`, `reachedFields` and the moved rules (`fields.ts`); `measureDrawings`, `opening`, `entryText`, `callWithArgumentFile` (`qpdf-json.ts`); `cappedWrite`, `oneFileLimit`, `OutputLimit` (`qpdf.ts`); `readPdf` (`inspect.ts`); `characterRules['standard-font']`, `cleanText`, `textProblem` (`option-values.ts`). Not used: pdf-lib, PDF.js in the job, `content.ts`.
- **Every other tool:** no change in behaviour; Flatten PDF may fetch one more built file (`fields-*.js`), named.
