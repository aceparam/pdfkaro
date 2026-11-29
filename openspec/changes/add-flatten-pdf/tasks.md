# Tasks

## 0. The owner's answers

- [x] 0.1 Record the owner's answers. **Answered by the owner on 28 and 29 Nov 2026** (`CLAUDE.md: Owner decisions, 28 and 29 Nov 2026`): "Forms and comments" (a to g as recommended, f = as printed); "Turn it away"; "Keep and say so" (comments with no drawing keep their words and author); "Remove it" (signature data removed, only the look kept). The proposal, spec and design are revised to match; questions 3 to 11 go ahead on defaults.

## 1. Registry entry

- [x] 1.1 Add the `flatten-pdf` entry to `src/tools/registry.ts` as design decision 10 gives it, right after `repair-pdf`, and the `smaller` hub's new description (under 155 characters) and sentence. Add the optional word `unsupportedHeading` to `ToolWidgetWords` in `src/tools/registry.ts` and use it in `unreadableNotice` (`src/widget/failures.ts`) when set (design decision 11), every other tool unchanged. Verify: `tests/unit/registry.test.ts` (entry, order, hub words, lengths, related slugs exist) and `tests/unit/failures.test.ts` (both headings) pass.

## 2. Engine

- [x] 2.1 Extend `src/engines/pages.ts`: `readPages(…, { objects: true })` also returns the trailer; `writePageUpdate` takes optional extra qpdf options and an object-stream mode, byte-identical for today's callers. Verify: `tests/unit/pages.test.ts` covers both, and Crop, Resize and the stamp tools' tests pass unchanged.
- [x] 2.2 Write `src/engines/fields.ts` (`readWidgets`) as a self-contained pure function, and `plan` in `src/engines/tools/flatten-pdf.ts`, as design decisions 3 and 8 give them: catalog only through trailer `/Root`; every `/Annots` entry counted, set-aside and flattening entries against their bounds, stopping at the first bound passed; every widget on every page judged up its own `/Parent` chain (memoised, depth 32) then `/AcroForm`; reachability from `/Fields`; every doubt rule including password fields, `/Ff` range, strict `/DA` grammar and 256 bytes, `/Opt` strings, `b:` and broken UTF-16; the field-text and `/Opt` bounds. Check qpdf's character tables for `/MacRomanEncoding` and `/StandardEncoding` fonts and widen decision 3 only where exact, recording it in `design.md`. Verify: `tests/unit/fields.test.ts` and the `plan` tests of task 3.1.
- [x] 2.3 Write `loads`, `inspect` and `run` as design decisions 4 to 9 give them, importing only `plain`, `pages`, `fields`, `qpdf`, `qpdf-json`, `inspect` and `src/widget/option-values`: the first update (one set-aside pair per distinct `/Annots` array, `/PDFkaroKept`, wrappers for every `/OC`, `/NeedAppearances` when needed, a planted key deleted) with `--flatten-annotations=print --generate-appearances --object-streams=disable` through `writePageUpdate`; the plain copy and first object map let go before the second read; the clean-up update (set-aside restored, stray widgets and popups removed, `/AcroForm`, `/Perms`, `/DSS` removed from trailer `/Root`, every field, widget, signature and removed annotation object (by `/Type /Annot` or a listed annotation `/Subtype` only) nulled in one pass, tag pointers removed and emptied tags' `/Alt`, `/ActualText`, `/E` dropped) with the final write and `--check`; every update's size estimated before it is built. Check and record in `design.md`: a wrapper draws pixel for pixel like its original and stays hidden in PDF.js with its layer off; `qpdf --check` passes with nulled references from a kept link's action and a reply's `/IRT`. Verify: the engine tests of task 3.1.
- [x] 2.4 Stop condition: if any problem in the design's measurement tables cannot be answered by these steps, or a hostile case of the threats table does not finish in time proportional to its size, stop and take it back to the owner, as the qpdf route would then be in question. Verify: recorded in `design.md` either way.

## 3. Engine unit tests

- [x] 3.1 Write `tests/unit/fields.test.ts`, `tests/unit/flatten-pdf.test.ts` and `tests/unit/flatten-helpers.ts` as the design's Tests list them, including P1 and P2 with `SECRETPWKIDS` and `SECRETORPHAN` never drawn, the 5,000-repeat square refused at read in under a second, 120,000 pages sharing 500 links refused before any update, the `/Opt`, `/DA` and text-work bounds at their edges, reply `/IRT`, submit and hide actions, 70-deep tags, the signed file with signer name and certificate bytes absent, every drawn form object still a stream, an attachment annotation's popup kept, and no thrown message holding a field name or value, comment, password or file name. Verify: `npm test` passes.
- [x] 3.2 Add section 19 to `tests/fixtures/make.mjs` making `flatten-kinds.pdf` and `flatten-cannot-draw.pdf` with their `SECRET-` markers (design decision 14), and describe them in `tests/fixtures/README.md`. Verify: running `make.mjs` twice gives the same bytes for both, and the other unencrypted fixtures are unchanged.
- [x] 3.3 Run the tool against every file in `tests/fixtures/` and record each outcome in `tests/fixtures/README.md` under "Flatten PDF" (new file, no new file, turned away, damaged, password); for each output, list which `SECRET-` markers remain and why (drawn text, text under a mark, comments with no drawing). Add `flatten-pdf` to an `engine-loads` shard (`qpdf` reading and in the job). Verify: the README table matches the design, and the shard passes.
- [x] 3.4 Measure and record in `design.md`: the job (with the share of each `--check`) and the read (time to ready) on the 110 MB file, 120,000 pages and 100 pages of 1,000 fields, time and peak memory in Node and in Chromium against the shared ceilings. If the read is material, judge the input in one instance with its password (`readPages` taking password arguments) and record the change in decision 7. Verify: the figures are in "Measurements".

## 4. Worker wiring

- [x] 4.1 Confirm the worker gives the engine `qpdf` in both steps, that `[]` reaches the page as `noSmaller`, `unsupported` from `inspect` as the tool's notice with `unsupportedHeading` and "Choose another file", and `OutputLimit` as `output-limit`. Verify: `tests/unit/engines-match-registry.test.ts` and `client.test.ts` pass, and the e2e test of 6.1.
- [x] 4.2 Build, then confirm with `npm run check:worker` that `flatten-pdf-*.js` is its own file loaded late and that no new shared built file appears; if one does, name it in the pull request and add it to the other tools' expectations. Verify: `check:worker` passes.

## 5. Page and page text

- [x] 5.1 Check the built `/flatten-pdf` page: title, description, heading, sentence, the row once `form.pdf` is read, the main button, the status line. Verify: the e2e test in 6.1.
- [x] 5.2 Write `src/content/tools/flatten-pdf.md` as design decision 12 gives it, 250 to 500 words, marked as a draft. Add the Flatten paragraph and request sentences (design decision 13) to `src/pages/privacy.astro`, guarded in `tests/unit/privacy-page.test.ts`. Verify: `npm test` and `npm run check:seo` pass; a word count is between 250 and 500.

## 6. End-to-end test

- [x] 6.1 Write `tests/e2e/flatten-pdf.spec.ts`, importing `test` from `tests/e2e/fixtures.ts`, at 360px and 1280px: the page; "Getting ready"; two files dropped; not a PDF; `form.pdf` listed and flattened with the result notes and a downloaded file with no form; `password.pdf` with a wrong and the right password; `damaged-xref.pdf` with "Choose another file" and the Repair link; `flatten-cannot-draw.pdf` turned away with its heading, advice and "Choose another file"; `text.pdf` giving no new file; Cancel; keyboard only; the status announcements. Verify: `npm run e2e -- --trace off tests/e2e/flatten-pdf.spec.ts` passes.
- [x] 6.2 Add "Flatten PDF: flattening a 500-page file of 50 fields a page blocks the page for no more than 100 ms at a time" to `tests/e2e/performance.spec.ts`. Verify: it passes five times in a row in Chromium.

## 7. No-upload and uniform-requests tests

- [x] 7.1 Write the no-upload tests in the same spec: `qz7form.pdf` (a protected form with `SECRET-` field names and values, a drawn note, a reply, a link and a bookmark) flattened with its password; `qz7away.pdf` (turned away, field names and values in Hindi and with `SECRET-` markers) and `qz7plain.pdf` (nothing to flatten) picked; every file name and stem, the password, field names and values (plain, non-Latin and URL-encoded), the drawn note's words and the reply's words in the secret list. Add `/flatten-pdf-/` to other tools' forbidden lists. Verify: the spec and every other tool's no-upload test pass.
- [x] 7.2 Add `/flatten-pdf` to `tests/e2e/uniform-requests.spec.ts` and `tool-files.ts` with `form.pdf`, `flatten-kinds.pdf`, `text.pdf` (`expect: 'no-file'`), `flatten-cannot-draw.pdf`, `damaged-xref.pdf` and `password.pdf`, recording the named instance-count differences (no failing-job row: design, "As built"). Verify: the spec passes.

## 8. Screenshots

- [x] 8.1 Take screenshots of `/flatten-pdf` at 360px and 1280px, light and dark, of: empty; a file read; password field; working; result with its notes; nothing to flatten; turned away; damaged. Check each against "Banned patterns" in `SPEC.md`. Verify: the screenshots are attached to the pull request.

## 9. Checks and review

- [x] 9.1 `LICENSES.md`: confirm no new line is needed (no dependency added). Verify: `git diff LICENSES.md` is empty.
- [x] 9.2 Run lint, the type check, unit tests, the build, `weigh` (the page stays about 79 KB), `check:worker`, `check:base`, `check:csp`, `check:seo`, end-to-end tests, `npm audit` and `npm run spec`. Verify: each passes.
- [x] 9.3 Write this tool's hand checks for issue #7 (`issue-7-hand-checks.md` in this change): flattened `form.pdf`, `flatten-kinds.pdf` and a real filled form opened in Chrome, Firefox, Adobe Reader and macOS Preview (values in place; the layered square hidden while its layer is off; links working; attachment icon opening its file; no form or signature panel left; print-only marks now on screen); printing; browsers and phones; keyboard and screen reader, including a tagged file; the multilingual file. Verify: the file exists and lists each check.
- [ ] 9.4 When the pull request opens, name in it: the measurements and the stage 1 findings with their answers; the owner's decisions of 28 and 29 Nov 2026; questions 3 to 11 with their defaults; the two riders (`unsupportedHeading`, `pages.ts`); the request differences at read time, job start and job; and the hand checks waiting in issue #7. Verify: the pull request description holds each.
- [ ] 9.5 Run the review panel (see the review-panel skill), stage 2, and resolve its findings. Verify: the panel's verdicts are in the pull request description, using `.github/pull_request_template.md`.

## 10. Stage 2 review fixes

- [x] 10.1 Bound qpdf's work before it runs: resource names on flattened pages (1,000,000 names, 20,000,000 entries × names, names counted once per dictionary), radio-group kids walked when fields are drawn (20,000,000), and the most a replaced field drawing unpacks to, counted into the 32 MiB text work (other filters turned away). Verify: `tests/unit/flatten-stage2.test.ts` at each bound and one past it, and the timings in design "As built: stage 2".
- [x] 10.2 Let out-of-memory errors through `makeInspect`; turn away a check box whose `/V` would change its shown `/AS`; walk long arrays without spreading them; drop tag pointers to anything but kept annotations and streams, null parent fields' names and tooltips, and clear a changed tag's descriptions. Verify: the failing-first tests in `flatten-stage2.test.ts`.
- [x] 10.3 Make the turned-away words true for every reason ("cannot be flattened by this tool", row "Cannot be flattened by this tool", advice naming a file too large to check); say what redaction marks keep in a result note, the page text and the Privacy draft; report the re-read as writing progress. Verify: registry, failures and privacy-page tests; the end-to-end test, including `compress-json-bomb.pdf`.
- [x] 10.4 Export `pageUpdateWriter` from `pages.ts` and rename the in-between write's option `intermediate: true`. Verify: `tests/unit/pages.test.ts`.
- [x] 10.5 Test every layer branch, a shared `/Annots` list with kept entries, and resolve a choice field's `/V` items; re-measure memory the shared way and update owner question 11. Verify: `flatten-stage2.test.ts`; design "As built: stage 2" 12.
- [x] 10.6 Run lint, the type check, unit tests, spec, the build, `weigh`, the `check:*` scripts and the Flatten, uniform-requests and performance end-to-end specs; retake the screenshots. Verify: each passes.

- [x] 10.7 Round 2: keep thread beads (a field node needs a string `/T` or a `/TU`); count widget entries × `/AcroForm /DR` names into the name work; measure redrawn fields' Flate drawings (capped qpdf decode) when their guess passes the text work, instead of turning ordinary forms away; turn away a check box whose `/V` other than `/Off` would choose another state, and a radio group whose widgets disagree. Verify: the failing-first tests in `flatten-stage2.test.ts`; times in design "As built: stage 2, round 2".

- [x] 10.8 Round 3: measure every field drawing in one qpdf call, with one qpdf started to judge every file so the instance count does not follow the file; turn away more than 50 widget entries redrawn over one shared drawing; update owner question 10 and the Privacy draft. Verify: the failing-first round 3 tests in `flatten-stage2.test.ts` (100,000 entries in one instance; 20 pages of 1,000 fields growing linearly; one instance on every path; 50, 51 and 200 sharing one drawing); the privacy-page guard; times in design "As built: stage 2, round 3".

## Workflow follow-up

- After the pull request is merged, run `/opsx:archive`, add the entry to "Where the project stands" in `CLAUDE.md`, and add questions 3 to 11 to "Questions waiting for the owner".
