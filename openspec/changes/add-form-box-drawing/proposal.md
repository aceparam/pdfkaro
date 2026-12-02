# Proposal

## Why

This is a change to a shipped tool, Fill a form (`/fill-pdf-form`, Phase 2, "Edit and sign", after Sign PDF; `CLAUDE.md` entry 43), not a new tool. It takes no catalogue position. It is the drawing the owner put "straight after" Fill a form: "Ship now, draw next: … our own drawing for centred, right-aligned, comb and multi-line boxes follows straight after" (`CLAUDE.md`: Owner decisions, 1 Dec 2026). Its place in the order is the owner's, set twice on 2 Dec 2026 with it third, after the shared thumbnail cap (the owner's chosen options in quotes, then the order as `CLAUDE.md` records it):

- "Fix both first" (`CLAUDE.md`: Owner decisions, "Two fixes before the box drawing (2 Dec 2026)"): "after Fill a form, Flatten PDF's full-name limit, then a shared cap on what a thumbnail may unpack, then the drawing of several-line, comb, centred and right-aligned boxes".
- "Box drawing next" (`CLAUDE.md`: Owner decisions, "What the thumbnail cap reaches, and the order after it (2 Dec 2026)"): "after the cap comes the drawing of several-line, comb, centred and right-aligned boxes, and `fix-field-drawing-reads` … waits until after it".

The full-name fix is merged and archived (`fix-flatten-full-names`, PR #56, 8719d52, entry 44). The cap (`add-thumbnail-cap`) is not built. Asked on 2 Dec 2026 whether the box drawing may be built and merged before the cap if the cap is still waiting, the owner chose "Yes, build it now" (`CLAUDE.md`: Owner decisions, "What the thumbnail cap reaches, and the order after it (2 Dec 2026)"), so this change's build no longer waits for the cap (task 0.1). The owner's order is otherwise unchanged: `fix-field-drawing-reads` still comes after this change. It refines `SPEC.md` "Definition of done", "Each tool" ("Produces a correct result for every file in the test set"; "form fields … stay intact") and "What we are building", rule 4 ("Honest about limits").

qpdf draws a field's answer without font metrics: its drawing code says so ("This code does not take quadding into consideration because doing so requires font metric information"). So Fill a form lists and leaves, with "This tool cannot fill this kind of field yet.", every text box that is centred (`/Q 1`), right-aligned (`/Q 2`), a comb (letter boxes, `/Ff` bit 25 with `/MaxLen`) or of several lines (`/Ff` bit 13). Measured again while writing this proposal (this branch, Node, the engine's own reading) on the five real forms of `add-fill-pdf-form`'s survey (IRS 1040, W-9, W-4, 8822 and US OPM SF 2809; fetched into a scratch folder, never committed):

| Form | Text boxes | Filled now | Left as "cannot fill yet" | Filled once drawn (engine with that rule lifted) |
| --- | --- | --- | --- | --- |
| f1040 | 131 | 34 | 97 | 128 (131 with decision 5's cell-border rule) |
| f8822 | 22 | 15 | 7 | 22 |
| fw4 | 43 | 4 | 39 | 43 |
| fw9 | 15 | 4 | 11 | 15 |
| SF 2809 | 59 | 33 | 13 | 46 (13 run scripts) |
| **All** | **270** | **90** | **167** | **254, 257 with decision 5** |

(The archived survey's total row says 361 text boxes; its five rows add to 270, which this count matches.) The W-4 can be filled in 4 of its 43 text boxes today. Every one of the 167 has a fixed font size (8 or 9 pt), a font with its own `/Widths` (`HelveticaLTStd-Bold`, Type 1, WinAnsi, not embedded; `Arial` and `TimesNewRoman`, TrueType, embedded whole, Mac Roman base), no rotation, and no border settings except three IRS comb boxes whose own drawing holds the cell lines and no `/Tx` part.

A prototype of the drawing below (scratch only), applied to all 170 hard boxes of the five forms and compared with poppler drawing the same values itself (`/NeedAppearances`): all 238 words placed by both matched; horizontal offsets within 1.0 pt (the right inset is qpdf's 1 pt where poppler uses 2), baselines the same in the median, at most 2.8 pt apart on later lines of several-line boxes.

## What Changes

- **Fill a form draws four kinds of text box itself:** centred, right-aligned, comb and several-line. Each changed widget of these kinds gets a drawing made by the engine: the answer measured with the font's own widths, placed by the box's alignment, combs one character to a cell, several-line answers wrapped at spaces within the box. qpdf still draws every other changed widget exactly as now, including a left-aligned widget of the same field; widgets drawn by the engine are kept out of qpdf's drawing call, as untouched widgets already are, so qpdf never rewrites them.
- **Measuring:** a font's `/Widths` when it has them; otherwise the 12 standard Latin fonts (Helvetica, Times and Courier families) by a width table generated once from the standard metrics already shipped inside `@cantoo/pdf-lib` and checked against them by a test. A box whose font cannot be measured for every character its rule allows is left as it is, with the existing "This field cannot be filled here." No library is added, and pdf-lib is not loaded by this tool.
- **Automatic size** (`/DA` size 0): one-line and comb boxes use qpdf's own automatic size, 11 pt, made smaller to fit the box's height and the answer's width; several-line boxes use the largest size from 11 pt down to 4 pt, in half points, at which the wrapped lines fit. Never below 4 pt; past that the box cuts the answer, as it cuts a long answer in a box qpdf draws today.
- **What stays exactly as now:** the page, its controls, words and limits (a several-line box is typed on one line and wrapped in the box; a comb box takes up to its `/MaxLen`, as its limit already says); the character rules (Western European in a WinAnsi font, plain ASCII otherwise, without straight quotes where the font would curl them); every untouched field byte for byte; outside a box's `/Tx` part, its old drawing byte for byte; the request set and the qpdf instance counts (five at read, seven in a writing job, four in one refused before writing).
- **Still listed and left:** list boxes, with "This tool cannot fill this kind of field yet." as now; and a several-line box whose current value already holds a line break, with the existing "This field cannot be filled here." (the page's text field takes one line, so filling it would lose the break; it is a doubt about this one value, not a kind of field the tool cannot fill, and its several-line siblings are filled).
- **Bounds:** every byte the engine draws, and each wrapping pass, counts against Fill a form's existing 32 MiB of text work before anything is written; past it the job stops with the shared output-limit sentence, as now.
- **Page text and notes:** "Which fields can I fill in?" names text boxes without listing kinds and says a several-line answer is typed on one line and split to fit; "Why can some fields not be filled?" names only what is still left; a new "What if my answer is longer than its box?" says the whole answer is saved, the box shows and prints only what fits, and to check the new file. The Privacy draft is unchanged (no new data flow). One comment in `src/tools/registry.ts`, above Fill a form's entry, is brought up to date; no word or setting there changes.

Out of scope:

- **List boxes.** The owner's "List, leave for now" (1 Dec 2026) named them among the kinds the next change draws, but "Ship now, draw next" (1 Dec 2026) and both of the owner's 2 Dec 2026 statements of the order ("Two fixes before the box drawing", "Box drawing next") name only the four text kinds: "several-line, comb, centred and right-aligned boxes". This change follows the later, narrower words. None is on the five real forms, and a list box's drawing needs a scroll position (`/TI`), a highlight and `/I` that readers treat differently. Left for a later change; owner question 1, not blocking.
- **Centred and right-aligned drop-downs.** They are filled today and drawn by qpdf at the left (the same metric gap). Redrawing them would change shipped output for fields the owner did not name, so they stay exactly as qpdf draws them; left for later.
- **Flatten PDF.** It turns these kinds away because qpdf's flattening draws them wrongly. Using this drawing there is its own later change, after `fix-flatten-font-lookup` (both tools must find the same font first); that change moves the shared parts into engine files both tools import (design decision 9).
- Typing line breaks into a several-line box and borders or backgrounds from `/MK` for a box with no drawing of its own (the agent's choices, design decision 11); a warning beside a field when an answer is wider than its box (owner question 2); other scripts (issue #20); filling on the page picture.
- The shared thumbnail cap (`add-thumbnail-cap`) and `fix-field-drawing-reads` (their own changes).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `fill-pdf-form`: centred, right-aligned, comb and several-line text boxes become fillable with the tool's own drawing; the "Fields listed but left as they are" and "What each kind of field shows" requirements change, and new requirements say how such boxes are drawn, measured, sized and bounded. "Page text and the Privacy draft" gains the new question. "Bounded work on hostile files" (which `fix-flatten-full-names` modified, now archived) is not modified here; this change adds its own bound requirement.

## Impact

- Code: a new `src/engines/text-box.ts` (pure: a font's widths for a character rule, the `/DA` parts, layout, wrapping, automatic size, escaping, the `/Tx` part's content; no qpdf, no tokenizer, no page or network) and a generated `src/engines/standard-widths.ts` (width table, about 1.1 KB by gzip); `src/engines/fields.ts` is not changed, so Flatten PDF's `fields-*.js` stays byte for byte; `src/engines/tools/fill-pdf-form.ts` (the judge, the drawn widgets' streams in update 1, the text work, the size budget); `scripts/standard-widths.mjs` (makes the table, reading `@cantoo/pdf-lib/standard-fonts`, the package's public export); `scripts/check-worker.mjs` (two import rules); one comment in `src/tools/registry.ts`; `tests/fixtures/README.md` (fill-kinds rows); `src/content/tools/fill-pdf-form.md`.
- Tests: `tests/unit/text-box.test.ts` (new, failing first), `tests/unit/standard-widths.test.ts` (new), `tests/unit/fill-pdf-form.test.ts` (added to), `tests/e2e/fill-pdf-form.spec.ts` (the four kinds filled and read back).
- Where the file is processed: in the browser, in the tool worker, as now. No network request is added and no request carries file contents, file names, field data, answers or passwords. No built file is added or removed: both new modules have one importer and are inlined into `fill-pdf-form-*.js`, which grows by about 3 KB by gzip (measured in task 2.6).
- Page budget: unchanged before a pick (the engine loads late). WebAssembly: fetched after a pick, as now.
- Dependencies: none added. The widths are Adobe's Core 14 AFM metrics, under Adobe's own terms (the ReadMe shipped beside them in `@cantoo/pdf-lib`: use, copy and distribute with or without changes, keeping every copyright notice, noting changes in the changed file, keeping Adobe's paragraph unmodified, and never distributing the AFM files without the ReadMe; no AFM file is shipped). `LICENSES.md` gains one line naming "Adobe Core 14 AFM licence (permissive, keep notices, note changes)"; the generated file carries Adobe's paragraph verbatim, Adobe's copyright notice and a line saying how it was derived.
- Order: planned on `claude/box-drawing-plan`, rebased onto c5dac24 of `claude/fervent-curie-3if62o` (PR #56 merged and archived, the owner's "Yes, build it now" recorded); rebased on `main` before the build (task 0.1). `add-thumbnail-cap` touches none of these files and may land before or after, by the owner's answer.

## Decided by the owner

- **"Yes, build it now"** (2 Dec 2026, `CLAUDE.md`: Owner decisions, "What the thumbnail cap reaches, and the order after it"): the box drawing may be built and merged before the thumbnail cap if the cap is still waiting. Task 0.1 starts the build on that answer, with `fix-flatten-full-names` merged and archived.
- **"Ship now, draw next"** (1 Dec 2026) and **"Fix both first"**, **"Box drawing next"** (2 Dec 2026): this is that drawing, for the four text kinds those decisions name.

## Open decisions and owner questions touched

- **"List, leave for now"** (`CLAUDE.md`: Owner decisions, 1 Dec 2026): list boxes stay listed and left (question 1).
- **"qpdf" as the library** (1 Dec 2026): qpdf still writes the file, sets values and draws every other widget; the engine writes these widgets' drawings through the same qpdf update. pdf-lib is not used (the archived design's option of pdf-lib measuring on a scratch document is not needed: the forms' own `/Widths` and a 1.1 KB table cover every measured case).
- **"English characters only"**, **"Western European only"** and **"Refuse them there"** (1 and 2 Dec 2026): unchanged; the same character rules apply to the drawn boxes.
- **"Waiting main buttons"**, **"Signed files"**: unchanged.
- **"There is no fixed size limit"** (`SPEC.md`): no new limit; the existing 32 MiB of text work now also counts the engine's drawing.
- `SPEC.md` "What we are building", rule 4 ("Honest about limits"): question 2.

Questions for the owner, for the pull request. None blocks the plan or the build; each has a default this plan builds to:

1. **List boxes:** draw them in a later change (default), or in this one? The basis for leaving them is above (the owner's 1 and 2 Dec words name only the four text kinds); none is on the five real forms.
2. **An answer wider than its box** is saved whole as the field's value, while the box shows and prints only what fits (automatic-size boxes make the text smaller first, down to 4 pt), as for boxes qpdf draws today. `SPEC.md` rule 4 asks the site to be honest about limits. Is the FAQ line under "What if my answer is longer than its box?" enough (default), or should the result also say, in one sentence, when the engine actually cut an answer? Never a warning beside each field (that would need the page to measure text).
3. **Optional: the letter-box hint.** A comb field says "Up to 5 characters." as every limited field does. Say "Up to 5 characters, one in each box." for comb fields? This touches the shared field-list words (`add-form-fields`). Default: leave as it is.

Choices the agent made, recorded in design decision 11 and open to the owner: a several-line box is typed on one line and split to fit (a text area would change the shared field list and its Enter key); a box with no drawing of its own gets no border or background from `/MK`, as qpdf does for every other box.
