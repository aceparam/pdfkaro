# Tasks

A change to a shipped tool's engine and page text, not a new tool: no registry entry, component, option, built file or dependency (one registry comment is brought up to date). Run vitest one file at a time with `--maxWorkers=2`; never run a build while an end-to-end spec runs (`CLAUDE.md` entry 25). Real forms are fetched into a scratch folder for measuring only, never committed.

## 0. Order

- [ ] 0.1 Start the build now that `fix-flatten-full-names` (PR #56) is merged and archived (8719d52). It no longer waits for `add-thumbnail-cap`: asked on 2 Dec 2026 whether the box drawing may be built and merged before the cap if the cap is still waiting, the owner chose "Yes, build it now" (`CLAUDE.md`: Owner decisions, "What the thumbnail cap reaches, and the order after it (2 Dec 2026)"). Rebase this branch on `main` first (and on `add-thumbnail-cap` if it has merged by then, re-running its checks). Verify `git merge-base --is-ancestor <PR #56 merge commit> HEAD`, that `openspec/changes/archive/` holds `fix-flatten-full-names`, that `CLAUDE.md` records "Yes, build it now", and that `npx openspec validate --all --strict` passes after the rebase (this change modifies other `fill-pdf-form` requirements than "Bounded work on hostile files").

## 1. Registry entry

- [ ] 1.1 Confirm no registry change beyond one comment: no tool, page, option, failure kind or word in `src/tools/` changes; the comment above `id: 'fill-pdf-form'` in `src/tools/registry.ts`, which says several-line, comb, centred and right-aligned boxes are "listed and left for now", is brought up to date (only list boxes are left; drop-downs drawn by qpdf as before). Verify `git diff main -- src/tools/` shows only that comment, and `git diff main -- src/components/ src/widget/ src/workers/ src/hooks/` is empty at the end of the work.

## 2. The engine

- [ ] 2.1 Failing first: add `tests/unit/text-box.test.ts` and `tests/unit/standard-widths.test.ts` with the cases of design "Tests" (codes, widths and refusals, each layout's numbers worked by hand, automatic size at its edges and the 4 pt floor, a 2 pt one-line box and a comb with zero widths, wrapping with room 0 or less and with every glyph wider than the room (one character a line, lines ≤ characters), the full text state inside `BT` and `0 g` with no `/DA` colour, the number writer refusing `NaN` and `Infinity`, escaping of `(`, `)`, `\`, `€`, `ÿ`, written bytes read back by `content.ts`' tokenizer as one `/Tx` part, no exponent, `NaN` or `Infinity` for random bounded inputs including those edges, the table against `@cantoo/pdf-lib/standard-fonts` and its header holding Adobe's paragraph verbatim). Verify they fail because the modules do not exist.
- [ ] 2.2 Write `scripts/standard-widths.mjs`, reading only the public `@cantoo/pdf-lib/standard-fonts` export (no deep `src/packages/` path), and generate `src/engines/standard-widths.ts` (design decision 8: 8 tables of WinAnsi codes 32 to 255, Courier as 600; the header holds Adobe's copyright notice, Adobe's ReadMe paragraph verbatim and a line saying how the file was derived: widths only, which codes, which script, which pdf-lib version). No AFM file is copied into the repo. Verify `standard-widths.test.ts` passes and the file is about 1.1 KB by gzip.
- [ ] 2.3 Write `src/engines/text-box.ts` (design decisions 3 and 4): `fontWidths`, the WinAnsi code table, `daParts`, the one-line, comb and several-line layouts (every line at least one character), automatic size (a width of 0 at 1 pt sets no width limit), a number writer that throws a fixed sentence on a non-finite number, escaping, and the `/Tx` part's content with the full text state, each a pure function counting its work. Verify `text-box.test.ts` passes.
- [ ] 2.4 Failing first in `tests/unit/fill-pdf-form.test.ts`: every row of design decision 2 at its edge and one past it; `fill-kinds.pdf`'s `lines`, `comb`, `centred` and `right` listed as text fields and filled (value; drawing outside the `/Tx` part byte for byte; `Old` gone; PDF.js text extraction finds each answer, its position within 0.01 pt of decision 4's numbers); the list box still left; the crafted forms of design "Tests", built in memory in `tests/unit/fill-helpers.ts`, never committed (a `/Widths` font, `/MissingWidth`, an unmeasurable font, comb without `/MaxLen`, comb and several-line together, `/MK /R 90` with no drawing, a drawing of lines only, an unbalanced inside, a centred drop-down, a several-line value holding a line break, a field with a centred widget and a left-aligned one (engine draws the centred, qpdf redraws the left exactly as on `main`), a lines-only drawing with unbalanced `q` (left), bytes before the `/Tx` part leaving `BT` open (left), an old drawing setting `3 Tr 5 Tc` before its part, a centred drop-down still drawn by qpdf byte for byte as on `main`, a several-line value holding a line break left with `cannot-check` while another several-line field is filled, a `/DR`-only font over 1,000 drawn widgets whose resources hold 1,000,000 font keys (one resources object per pair; time linear, not 10⁹), automatic size per kind, a centred pair sharing one drawing); a drawn box kept byte for byte through qpdf's call; every untouched field byte for byte; text work at the bound and one past it (`OutputLimit`, no file); instance counts 5 / 7 / 4; no thrown message holding a field name, label, value or answer. Verify each new case fails on the current engine for the right reason.
- [ ] 2.5 In `src/engines/tools/fill-pdf-form.ts`: the judge (decision 2, per widget; the four kinds no longer `cannot-fill-yet`; list boxes still are; a several-line value with a line break is `cannot-check`; drop-downs unchanged); the drawing checks in `finish` (`q`, `Q`, `BT`, `ET` read in the same pass; one `/Tx` part with balanced insides and no text object open before it, or a balanced drawing that shows nothing, wrapped in `q … Q`); `changesFor` writing each drawn widget's stream (decision 5) and leaving only that widget out of `redrawn`, with one resources object per (source resources, font) pair and a direct `/DR` font written once; the text work and `budgetFor` (decision 7). Verify tasks 2.1 to 2.4 pass, and every existing test in `fill-pdf-form.test.ts`, `fields.test.ts` and `form-answers.test.ts` passes with only the `fill-kinds.pdf` expectations for these four fields changed (each such change listed in the pull request).
- [ ] 2.6 Add the `check:worker` rules: no engine but `fill-pdf-form` imports `text-box.ts`; only `text-box.ts` imports `standard-widths.ts`; neither imports qpdf, `content.ts` or page code; both are found inside `fill-pdf-form-*.js` in the build. Build and record `fill-pdf-form-*.js` gzip size beside `main`, the same list of built files, and `fields-*.js` byte for byte. Verify `npm run check:worker` and `npm run weigh` pass.

## 3. Measurements

- [ ] 3.1 Before wiring the engine's drawing into `changesFor`, measure per-widget drawing on a crafted field with one centred and one left-aligned widget: the centred widget set aside with its own `/AP`, the left one left on `/Annots` and redrawn by `--generate-appearances`. Record that qpdf redraws the left widget as `main` does and leaves the set-aside widget byte for byte; if it does not, stop and update design decision 1. Then, on the five real forms (scratch folder): the field counts by kind and reason before and after (expected 90 then 257 fillable text boxes); fill every hard box with the sample answers of design "Measurements" through the engine, and compare word positions with poppler's own drawing (`pdftotext -bbox`) and PDF.js's text positions; record the figures in design "As built". Stop and update the design if any form's horizontal offset passes 2 pt or baseline 3 pt.
- [ ] 3.2 Time and Node maxRSS, each in its own process: the 110 MB form's job with a centred box changed (against `main`'s job changing a left box); the crafted form at the text-work bound; Chromium job time on the same. Stop if the 110 MB job's peak passes `add-fill-pdf-form`'s recorded 1.14 GB by more than 20 MB.

## 4. Every fixture

- [ ] 4.1 Run Fill a form on every file in `tests/fixtures/` before and after: every read outcome and every output byte for byte the same except `fill-kinds.pdf`'s list (the four fields now fillable, so its form key changes) and jobs that change those four. Update `tests/fixtures/README.md`'s `fill-kinds.pdf` row (which fields are filled and which left). Verify the fixture loop in `fill-pdf-form.test.ts` passes.

## 5. Worker wiring

- [ ] 5.1 Confirm no worker change: the outcomes, messages and failure kinds are the existing ones. Verify `git diff main -- src/workers/` is empty and the `engine-loads` shard for `fill-pdf-form` passes (still `qpdf` only).

## 6. Page and page text

- [ ] 6.1 Update `src/content/tools/fill-pdf-form.md` (design decision 10): "Which fields can I fill in?" ("Text boxes, check boxes, radio buttons and drop-down lists." and the one-line sentence for several-line boxes; no list of kinds), "Why can some fields not be filled?" (only what is still left) and the new "What if my answer is longer than its box?" (saved whole; the box shows and prints only what fits; some boxes make the text smaller; check before printing or sending; no claim about clicking into the field), marked as a draft, 250 to 500 words. Verify the page-text test and `npm run check:seo` pass, and the page passes "Banned patterns" (no banned word, no capitals for emphasis, no exclamation mark).
- [ ] 6.2 Confirm the Privacy draft needs no change (no new data leaves the page or the worker). Verify `privacy-page.test.ts` passes unchanged.

## 7. End-to-end and no-upload

- [ ] 7.1 Add to `tests/e2e/fill-pdf-form.spec.ts`, at 360px and 1280px: `fill-kinds.pdf`'s four boxes listed as text fields with their limits, filled by keyboard (Enter in the several-line field moves to the next control), downloaded and read back (values and drawn text). Verify the whole spec passes.
- [ ] 7.2 Run the no-upload test (with `SECRET-ANSWER` typed into a centred and a several-line box) and the `/fill-pdf-form` part of `uniform-requests.spec.ts`; both pass with no change to their allowlists or request sets.

## 8. Screenshots

- [ ] 8.1 Screenshots at 360px and 1280px, light and dark: `/fill-pdf-form` with `fill-kinds.pdf` read (the four boxes now as fields) and its result. At 360px, light and dark: `fill-kinds.pdf` read showing the several-line box that holds a line break with its reason, and a comb box with a too-long answer refused beside it. Then comparison images, each labelled "PDFkaro's drawing" or "poppler's own drawing": the filled boxes drawn by PDF.js (the site's PDF to PNG in Chromium) and by poppler for `fill-kinds.pdf` and the five real forms, beside poppler's own drawing of the same values, including at least one form with a right-aligned box; real forms' images are kept out of the repo and attached to the pull request only.

## 9. Licences

- [ ] 9.1 Add the `LICENSES.md` line for the width table: Adobe's Core 14 AFM metrics, "Adobe Core 14 AFM licence (permissive, keep notices, note changes)", read through `@cantoo/pdf-lib/standard-fonts`, inlined into `fill-pdf-form-*.js`; the generated file keeps Adobe's copyright notice and paragraph verbatim and notes how it was derived; no AFM file distributed. Verify `git diff main -- package.json package-lock.json` is empty.

## 10. Checks

- [ ] 10.1 Run `npm run lint`, `npm run check`, `npm test` (one file at a time where memory needs it), the build, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run e2e -- --trace off` (nothing building meanwhile) and `npm run spec`. All pass, with no test skipped, disabled or loosened.
- [ ] 10.2 Write the hand checks for issue #7 (the four kinds in Acrobat Reader, Preview, Chrome, Firefox and when printed, on `fill-kinds.pdf` and the five real forms; automatic size; a box clicked and edited in Acrobat afterwards; in each reader, what clicking into a box whose answer was cut shows, recorded, as the page makes no claim about it) and the `CLAUDE.md` "Where the project stands" line for when this is merged. Do not edit the archived `add-fill-pdf-form` artifacts.

## 11. Review

- [ ] 11.1 Run the review panel, stage 2 (`review-panel` skill), settle every must-fix finding with failing-first tests, and put the verdicts, the three owner questions (proposal; defaults; none blocking) and the agent's choices of design decision 11 in the pull request description, with the owner's "Yes, build it now" quoted as the basis for building before the cap.

## Workflow follow-up

- Archive the change once the pull request is merged and Fill a form passes "Definition of done".
