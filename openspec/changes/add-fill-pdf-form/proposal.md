# Proposal

## Why

Phase 2 is being built before the Phase 1 gate, by the owner's decision of 23 Nov 2026 (`CLAUDE.md`, "Phase 2 starts before the Phase 1 gate"), browser tools first, in catalogue order. Every browser row of "Organise pages", "Make smaller and fix", "Convert to PDF" (HEIC left out by the owner) and "Convert from PDF" up to Extract images is merged and archived. The next browser row is **Fill a form** (`/fill-pdf-form`, "Edit and sign", Browser, Phase 2, the first Phase 2 row of its group, after Sign PDF). It serves the visit `SPEC.md` "What we are building" describes: a form arrives as a PDF and must go back filled in, often from a phone.

**The owner decided its scope on 1 Dec 2026** (`CLAUDE.md: Owner decisions, 1 Dec 2026`, two entries):

- **"A plain list":** each field an ordinary input in the page's one column, labelled by the field's own tooltip or name, in page order with its page number. Filling on top of the page picture can come later.
- **"Text, ticks, choices":** text boxes, check boxes, radio buttons and drop-down or list choices are filled; signature fields and fields that run scripts are listed but left as they are, and the page says so.
- **"Keep the form":** the filled file keeps a working form, so answers can be changed later in any reader.
- **"Western European only":** typed answers accept only the standard font's Western European characters, other letters refused with a sentence until issue #20.
- **"List, leave for now":** text boxes of several lines, combs, centred or right-aligned text and list boxes, which qpdf draws wrongly, are listed with a sentence saying this tool cannot fill them yet; our own drawing for them comes in the next change.
- **"qpdf":** fields are filled and redrawn with qpdf, only changed fields redrawn and every other field kept byte for byte, departing from `SPEC.md`'s pdf-lib for form filling.

This plan measured qpdf on crafted forms and on five real public forms (four IRS forms and the US OPM's SF 2809; design, "Measurements"). With the value set by a JSON update and `--generate-appearances`, qpdf draws a one-line, left-aligned field exactly, creating its drawing when it has none (the common case: 263 of 361 real text fields had none), and setting the fields the visitor did not change aside for that one call leaves them byte for byte. On the real forms the rules below fill 90 of 361 text fields and all 128 check boxes and radio buttons; 145 text fields are centred or right-aligned (owner's "list, leave for now"), and 4 of the 5 forms are also made with XFA.

## What Changes

- **A new page, `/fill-pdf-form`,** from a new registry entry under "Edit and sign", after Sign PDF. One PDF, listed as one row (first page's thumbnail, name, pages, size).
- **The form's fields as a plain list** below the row, once the file is read: a heading "Fields in this form", then the fields grouped under "Page 1", "Page 2" and so on, in page order, each field once at the first page it appears on, labelled by its tooltip, else its full name. Each shows what it holds now: a text box as a one-line text field (up to the field's own most characters, at most 1,000); a check box; a radio group as radio buttons under the field's label, each named by the form's own word for it; a drop-down as a drop-down of its choices.
- **Listed but left as they are, each with its reason and the next step:** signature fields and fields that run scripts (owner); fields of several lines, letter boxes (combs), centred or right-aligned text and list boxes (owner, "list, leave for now"); and, by this plan, fields set not to be changed, password fields, rich text, a current value that cannot be read exactly or is longer than the field takes, a drawing this tool cannot check, and the font and drop-down cases of O1b and O1c. Push buttons and hidden fields are not listed.
- **The main button, "Fill in and download",** waits until at least one answer differs from the file. Answers are checked in the page and again in the engine: typed answers take the standard font's Western European characters on one line (owner), or plain ASCII in a field whose font is not WinAnsi (owner, "English characters only"), without `'` and `` ` `` where qpdf would curl them (owner, 2 Dec 2026, "Refuse them there"), and no more than the field's limit.
- **What the new file holds:** each changed field's value, drawn into its box so it shows in every reader; check boxes and radio buttons in the chosen state; every other field, comment, link, bookmark, attachment, tag and the document's details exactly as they were. The form still works (owner). A form also made with Adobe's XFA has that part removed, so every reader shows the new answers (owner, "Remove the XFA part").
- **No password and no restrictions** on the new file, as for the page tools, including a restriction on filling in forms. A digital signature already in the file stops being valid; the page says so.
- **A file with no fields to fill** says so when read and holds the main button. A form made with XFA alone, a file with more than 2,000 fields, or one whose parts are too large to check is turned away, each with its own sentence and numbers.
- **Output** `report-filled.pdf`; progress "Reading the file", then writing, with Cancel.
- **The "Edit and sign" hub words** gain filling in a form.
- **The Privacy page draft** gains a Fill a form paragraph: what is read and shown, what happens to typed answers, what the new file holds, and what the request count can tell.

### Scope

- **One tool, on one shared change merged first.** The list of a file's fields is data found when the file is read, not options fixed in the registry. Showing it, holding its answers and sending them is a new shared piece, so by `SPEC.md` "Build phases" rule 3 and `openspec/config.yaml` it comes first in its own change and pull request: **`add-form-fields`**, to be proposed after this plan passes stage 1. Design decision 2b lists what this change needs from it, including the shared limits file. This change is not built until it is merged.
- **A pure move before the build** (task 0.1, its own pull request, as entries 27, 29, 33 and 36 of `CLAUDE.md`): Flatten PDF's field rules, `resolverFor` and `measureDrawings` into `src/engines/fields.ts`, and PDF to text's mark cleaning into `src/widget/marks.ts`, with Flatten PDF and PDF to text byte-identical; `fields.ts` imports no tokenizer.
- **Out of scope:** filling on top of the page picture (owner); drawing fields of several lines, combs, centred or right-aligned text and list boxes (owner, "Ship now, draw next": the next change, straight after); letters outside Western European ones (issue #20); running scripts; signing a signature field; typing one's own words into an editable drop-down; saving, importing or exporting answers; flattening (Flatten PDF); the change of Flatten PDF's font lookup to the measured order (its own OpenSpec change, `fix-flatten-font-lookup`, after this tool and the drawing change; design decision 4); next steps after the result.

### `SPEC.md` sections

- "Tool catalogue": Fill a form, `/fill-pdf-form`, Browser, Phase 2, under "Edit and sign" after Sign PDF; scoped by the owner's decisions of 1 Dec 2026.
- "What we are building": rules 4 (honest about limits) and 5 (works on a phone).
- "Architecture and tech stack": the drawing row names `@cantoo/pdf-lib` for form filling; the owner chose qpdf on 1 Dec 2026 (the `tool-engines` delta). "Rules for the code" 1 to 4.
- "Tool page anatomy": parts 1 to 7; every state in "States every tool handles".
- "Details that apply everywhere": output names; nothing downloads on its own.
- "SEO": "Every tool page"; "Site-wide" (hub words).
- "Privacy, limits and security": "Browser tools"; "Whole site".
- "Build phases": Phase 2, with the owner's decision of 23 Nov 2026; rule 3 (the shared piece first).
- "Definition of done": "The test set" (a fillable form, the multilingual file); "Each tool": form fields and text stay intact apart from the answers changed, keyboard and screen reader, the no-upload test.

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, the file name, a field's name, label, value or answer, or a password. The tool declares `loads: { read: ['qpdf'], job: ['qpdf'] }`: after a pick the page fetches the read set (qpdf and its WebAssembly) and the draw set (PDF.js), whatever the file holds; the job's fresh worker loads the job set. No dependency is added. The engine imports `fields.ts` and, in its own file, `content.ts`, so its reading and its job fetch `fields-*.js` (new once Flatten PDF and this tool share it, task 0.1; Flatten PDF fetches no `content-*.js` for it) and `content-*.js` (already built); the field list adds to the workspace chunk every tool page fetches after a pick (measured and named, task 4.2).

**Request differences named** (owner question 9): the qpdf instance count at read time tells only a damaged file or one waiting for its password (one to three) from every other file (five), whatever its fields; every job that writes starts seven, whatever was changed, and a job refused before writing starts four. Starting a job tells GitHub that the file had a field to fill and that the visitor changed one.

## Owner decisions and questions

**Decided by the owner** (`CLAUDE.md: Owner decisions, 1 Dec 2026`, three entries): "A plain list"; "Text, ticks, choices", signature and script fields listed and left; "Keep the form"; "Western European only"; "List, leave for now" (several-line, comb, centred or right-aligned text and list boxes listed and left); "qpdf". Shown the real-form survey: **"Ship now, draw next"** (the hard kinds listed now, our own drawing for them straight after); **"English characters only"** (fields whose font is not WinAnsi are filled but accept only plain ASCII, with a sentence: 59 of 361 real text fields, all on SF 2809, where qpdf draws every accented letter and € as "?"); and **"Remove the XFA part"** (on forms made with both XFA and ordinary fields, 4 of the 5 real forms, the XFA part is removed so every reader shows the answers, and the page says so; forms made with XFA alone are turned away). Nothing blocks planning; the build waits for `add-form-fields`.

**Going ahead on defaults** (listed in the pull request and added to "Questions waiting for the owner"):

- **O1b. Fonts embedded whole** (the 59 SF 2809 fields: Arial and Times, 774 KB and 836 KB): accepted, as every letter qpdf is asked for is in them; a font embedded as a subset (none on the real forms) is left, as letters may be missing. Default: accept.
- **O1d. A drawing that unpacks to 1 GiB** is left as "cannot-check", but qpdf decodes it in its own memory before the capped file refuses it, so the job peaks at 1.25 GB in Node, over the 1.19 GB ceiling, and in Chromium the page reaches 3.09 GB over its baseline within 40 s of the pick (Merge PDF and Flatten PDF reach 2.08 GB with the same file, from PDF.js drawing the drawing for the thumbnail, on every PDF tool page); Flatten PDF's measuring call and every tool's `qpdf --check` have the same exposure. Avoiding it means inflating the raw data ourselves, adding `fflate` to this tool's loads. Default: accept for now.
- **O1e. One sentence for every "too large to check" cause** (parts past the 64 MB reading cap, more than 100,000 boxes, or 1 MiB of field names): "This form is too large for this tool to check. Open it in a PDF reader to fill it in.", replacing the draft that named only 64 MB. Default: keep, for the owner's text review.
- **O1c. Drop-downs whose stored and shown words differ** (none on the real forms; qpdf draws the stored word, "FR" for "France"): left as they are. Default: leave.

1. **Other fields left as they are,** each listed with its reason: set not to be changed; password fields; rich text; a current value that cannot be read exactly, holds a line break or a character the page would have to replace, or is longer than the field takes; a drawing that holds no single text part, holds text or a picture outside it, or is too large to check; a value set on a field's box rather than the field. Default: leave and say so.
2. **Passwords and restrictions dropped,** as for the page tools (13 Nov 2026), including a restriction on filling in forms; the page asks visitors to fill only forms they may. Default: drop, and say so.
3. **The main button waits** until an answer is changed (added to "Waiting main buttons"). Default: waits.
4. **Bounds:** at most 2,000 fields listed (more turns the file away), 1 MiB of full field names as qpdf builds them (more turns the file away as too large to check; task 2.4's stop), 200 shown at a time, 500 choices in one field, 1,000 characters in one answer, and Flatten PDF's bounds on widget entries, `/DA` and field text work. Default: keep.
5. **Names and words:** "Fill a form", heading "Fill in a PDF form", "Fill in and download", `report-filled.pdf`, the reasons, result notes and hub words. For the owner's text review.
6. **Labels:** the tooltip, else the full name (`address.line1`); a radio button by the form's export word, else its state name as written; no label at all becomes "Field 12". Default: keep.
7. **Required fields** are marked "(required)" in their label and not enforced; readers check them when a form is sent. Default: keep.
8. **Typed answers in memory:** kept through Cancel, a failure, "Go back to your file" and after the result; forgotten on "Start again", when the file is removed or replaced and when the page is left; never stored by the site. The page asks the browser not to remember or suggest answers (`autocomplete="off"`), but some browsers may still offer saved details, which may be copied to the browser account. Default: keep.
9. **Uniform requests:** the differences above. Default: accept, and say so on the Privacy draft.
10. **Signed files:** filling writes the file afresh, so a digital signature stops being valid; signature fields are left; signature data (`/Perms`, `/DSS`) stays. The page says so (the existing "Signed files" question). Default: say so.
11. **Editable drop-downs** offer only their listed choices. Default: keep.
12. **Scripts and submit buttons stay** in the file, so a reader that runs them can still send the form's answers where the form says; the page and the Privacy draft say so. Default: keep, and say so.

**Touched, not changed:** fonts for other scripts (issue #20); signed files; waiting main buttons; shared pieces in tool pull requests (this one splits, as the rule asks); the 20,000-page and 100 MB notices; licence, server host, money, analytics and AI tools are not touched. No open decision in `SPEC.md` needs more than its assumed default.

## Capabilities

### New Capabilities

- `fill-pdf-form`: what the Fill a form tool at `/fill-pdf-form` does: choosing one file, passwords, which fields are listed and how they are labelled, which can be filled and which are left as they are, the answers it takes, what the new file holds, files with no fields or turned away, bounds on hostile files, every state, nothing uploaded, which requests can differ, keyboard and screen reader, and the words on the page and the Privacy draft.

### Modified Capabilities

- `tool-engines`: "The library for each job". Filling a form uses qpdf's own field drawing, by the owner's decision of 1 Dec 2026, with our own steps before and after it, and no pdf-lib; the drawing scenario no longer names form filling.

## Impact

- **Before this change (not part of it):** task 0.1's pure move (Flatten PDF and PDF to text byte-identical); the shared change `add-form-fields` (the outcome and its guard, the shared limits file, widget state, the field list component, its words, sending answers, the `answer-refused` failure, reason-specific turned-away words).
- **New code:** `src/engines/tools/fill-pdf-form.ts` (reading the form, the plan, the two updates); `src/content/tools/fill-pdf-form.md`; `tests/unit/fill-pdf-form.test.ts`, `tests/unit/fill-helpers.ts`; `tests/e2e/fill-pdf-form.spec.ts`; fixtures from `make.mjs` section 21 (`fill-kinds.pdf`, `fill-xfa.pdf`).
- **Changed code:** `src/tools/registry.ts` (the entry, the "Edit and sign" hub words) and `tests/unit/registry.test.ts`; `src/engines/fields.ts` (field identity, full names, `actions`, the measured font lookup, `readDrawings`) and `tests/unit/fields.test.ts`; `src/pages/privacy.astro` and `tests/unit/privacy-page.test.ts`; `tests/fixtures/make.mjs` and `README.md`; `tests/e2e/uniform-requests.spec.ts`, `tool-files.ts`, `performance.spec.ts`; other tools' no-upload forbidden lists (`/fill-pdf-form-/`); an `engine-loads` shard.
- **Reused, not copied:** `plainCopy` (`plain.ts`); `readPages`, `pageUpdateWriter`, `writePageUpdate` (`pages.ts`); `widgetSettingsReader`, `reachedFields`, the moved rules and `resolverFor` (`fields.ts`); the strict tokenizer (`content.ts`); `opening`, `entryText`, `callWithArgumentFile` (`qpdf-json.ts`); `cappedWrite`, `oneFileLimit`, `OutputLimit` (`qpdf.ts`); `readPdf` (`inspect.ts`); `characterRules['standard-font']`, `cleanText`, `textProblem` (`option-values.ts`). Not used: pdf-lib, PDF.js in the job.
- **Every other tool:** no change in behaviour; Flatten PDF may fetch one more built file (`fields-*.js`, and possibly `marks-*.js` with PDF to text), and every tool page's workspace chunk grows by the field list's code, both named.
