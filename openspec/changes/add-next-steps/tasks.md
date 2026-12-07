# Tasks

The owner decided this change's two blocking questions on 7 Dec 2026, so the build can start:

- **"Plain links now":** next steps are plain links, and the visitor downloads the file and chooses it on the next page. The in-memory handover waits for `add-tool-handover`.
- **"Keep, say so":** links stay ordinary links, and the Privacy page says what following one can tell GitHub. This also answers Repair question 11.

- **"Link Image to PDF":** when PDF to JPG and PNG or Extract images gives a single picture, the result lists `/image-to-pdf`. This settles question 4. A zip still shows none (12 Nov 2026).

Questions 2, 3, 5 and 7 have defaults and do not block the build.

## 0. Before the build

- [x] 0.1 Check that `CLAUDE.md` "Owner decisions" records the 7 Dec 2026 "Plain links now", "Keep, say so" and "Link Image to PDF" decisions, and that the proposal, design and spec citations name them. Verify that no artifact says the build waits on the owner.
- [x] 0.2 Record any owner answers to questions 2, 3, 5 and 7 in the proposal and design. Run Image to PDF's engine on every single-picture output kind PDF to JPG and PNG and Extract images give, over `tests/fixtures/`, and record any exceptions in design decision 4. The output kinds are: PDF to JPG and PDF to PNG; Extract images' JPGs, including CMYK and Adobe JPGs; and 1-bit, palette and 16-bit PNGs. If any kind is refused, stop and say so, so the change can be updated before task 1.1.
- [x] 0.3 Measure the baseline. Run `npm ci`, `npm run build` and `npm run weigh`. Record in design "Page weight" each tool page's weight and the gzip sizes of the workspace chunk and its stylesheet, for the stop points in task 4.5.

## 1. Registry entries

- [x] 1.1 Add `nextSteps: CatalogueSlug[]` to `Tool` in `src/tools/registry.ts`, with a comment naming this change. Fill each of the 25 published tools' lists from design decision 4 (drafts for the owner), and add `nextSteps: []` to every harness tool in `src/harness/tools.ts`. Verify `npm run check` passes.
- [x] 1.2 Add the per-page registry checks of design decision 6 to `tests/unit/registry.test.ts`. Show each check failing first on a changed copy of the registry: a fourth step, a repeat, an own page, a step a page's output cannot reach (for example a JPG-only step on `/pdf-to-png`), a PDF page with no published step, and a picture page that does not name Image to PDF. Verify `npm test -- registry` passes.

## 2. The rule, the result's extension and the query (no engine changes)

- [ ] 2.1 Add the private "published pages for slugs, in order" helper and `nextStepItems(tools, tool, base)` to `src/tools/queries.ts`, and move `relatedItems` onto the helper. Test in `tests/unit/queries.test.ts`: published pages only, every page of the tool left out, a sub-path base, order kept, and `relatedItems`' existing tests unchanged. Verify they pass.
- [ ] 2.2 Add `extension: OutputExtension | 'zip'` to `ResultInfo` in `src/widget/state.ts`, set from `named` in `useToolRun`, and update the state tests. Verify `npm run check` and `npm test -- state` pass.
- [ ] 2.3 Add `src/widget/next-steps.ts`: `nextStepsFor(steps, extension)` built on `outputType` from `format.ts`, plus the heading and sentence as exported draft constants. Add `tests/unit/next-steps.test.ts`: each of `outputExtensions` and `zip`, at most three, order kept, filtering by `accepts`. Verify they pass and that lint allows the file under `src/widget/`.
- [ ] 2.4 Run the tool against every file in `tests/fixtures/`. This change touches no engine, so run the full unit suite (`npm test`), whose engine loops run every engine over every fixture. Record in design "Tests" that every engine's outputs are unchanged, and which result kind each tool gives (PDF, one picture, zip, text, no new file), matching decision 4.
- [ ] 2.5 Confirm that no dependency is added (`package.json` and `package-lock.json` unchanged), so no `LICENSES.md` line is needed. Record it in the pull request.

## 3. Wiring through the island (no worker changes)

- [ ] 3.1 Pass `nextStepItems(...)` from `src/pages/[slug].astro` to `ToolWidget` as `nextSteps`, and on from `ToolWidget` to `ToolWorkspace`. Make the prop optional and empty by default, so `src/harness/page.astro` is unchanged. Verify `npm run build` and `npm run check:worker` pass with the same list of built files.
- [ ] 3.2 In `ToolWorkspace`, compute `nextStepsFor(nextSteps, state.result.extension)` for the ordinary result and for the result measured against a target. Pass none for the no-new-file result, and give the links to `Result`. Verify with `npm run check` and `npm run lint`.

## 4. The result and the page text

- [ ] 4.1 Draw the next steps in `Result` as design decision 5 sets out: an `h3` at 1rem bold with no new colour, line or box; the sentence; a `ul role="list"` with no `aria-labelledby`; `a.tap` links. Place them after the notes and before "Go back to your file" and "Start again". Style from the tokens only, in `Result.module.css`. Verify at 360px (also with text at 200%) and at 1280px:
  - nothing scrolls sideways;
  - each link is at least 44px tall;
  - adjacent links have a visible gap and do not overlap;
  - the first link stands at least 1rem clear of Download.
- [ ] 4.2 Add the Privacy draft's next-steps paragraph (design decision 7) to `src/pages/privacy.astro` after the Repair paragraph, with a draft comment naming this change and its tests. Reword the Repair paragraph to say "for example through the address your browser sends", and that leaving the address out would not stop requests being linked by IP address and timing. Extend `tests/unit/privacy-page.test.ts` with one guard per statement:
  - only when a job gave one file, never a zip, text or no new file;
  - Split PDF's one page;
  - Compress to a target size's links shown whether or not the target was reached;
  - the request time;
  - "for example through the address";
  - noreferrer would not stop linking by IP address and timing;
  - nothing of the file goes with it;
  - the single-picture sentence (one picture on PDF to JPG and PNG means one page; on Extract images, exactly one picture this tool copies; the same link for a JPG and a PNG), present while either tool names a step;
  - the paragraph removed when no tool names next steps.

  Each guard also checks for no absolute claim and no banned word. Verify `npm test -- privacy-page` and `npm run check:seo` pass.
- [ ] 4.3 Bring `design/screens/merge-pdf-done.html` in line: the sentence under the heading, and the list inside the result box. Do not redraw the Tool workspace look, per `design/README.md`. Replace its 360px and 1280px screenshots, and verify the README's table still names the right spec requirements.
- [ ] 4.4 Read the result with each tool's own words, and check the heading, sentence and links against "Banned patterns" and "How the words should read" in `SPEC.md`. Record in the pull request that the words are drafts for issue #7.
- [ ] 4.5 Run `npm run build` and `npm run weigh` and compare with task 0.3. Stop and ask the owner if any page grows by more than 0.3 KB before a pick, the workspace chunk by more than 1.0 KB, or its stylesheet by more than 0.15 KB. Record the figures in design "Page weight".

## 5. End-to-end tests

- [ ] 5.1 Add `tests/e2e/plain-link.ts` with `expectPlainLink(page, link, { after })`, and move `tests/e2e/repair-link.ts` onto it with no change in what it checks. Verify every spec that calls `expectRepairLink` still passes.
- [ ] 5.2 Add `tests/e2e/next-steps.ts` with `expectNextSteps(page, names)` and `expectNoNextSteps(page)`, as design decision 10 sets out. The checks include: the heading straight before the sentence and list, the gaps, focus kept, and no request while the pointer rests on each link. Verify it fails on a link given a query or a fragment, and on an extra element between the heading and the list.
- [ ] 5.3 Call the helper in every tool's existing result test: all 25 tools, and each page of the multi-page tools at least once.
  - Cases with none: Split's zip, PDF to JPG's zip, Extract images with several pictures, PDF to text, and Compress PDF's no new file.
  - Single-picture cases, each listing Image to PDF: a one-page PDF to JPG and PDF to PNG, and Extract images with one picture.
  - Single-PDF cases: Split of a one-page file, and Compress to a target size over its target.

  Verify `npm run e2e -- --trace off` passes at 360px and 1280px.
- [ ] 5.4 Add the following test to `tests/e2e/merge-pdf.spec.ts`, as design decision 10 sets out:
  - Tab from Download to "Compress PDF" and press Enter.
  - The navigation request has no body, no query and no `Sec-Purpose` or `Purpose` header, and its `Referer` is Merge PDF's plain address.
  - The new page is empty at its plain address, with the marker in neither its title nor its HTML, and `expectNothingStored` passes.
  - After Back, Merge PDF shows its empty picker and the result's `blob:` address gives nothing. Check this with the back-forward cache allowed, and again with it disabled.

  Verify it passes in Chromium and in Firefox.

## 6. No-upload test

- [ ] 6.1 Extend Merge PDF's no-upload test through following "Compress PDF" with the watcher running. Judge it by `violations` against `toolFiles('merge-pdf').all` plus `pageFiles('compress-pdf')`, with the marker name as a secret. Add the helper's address check to every tool's no-upload result step. Verify that each tool's no-upload test and `no-upload.spec.ts` pass, and that `uniform-requests.spec.ts` passes unchanged.

## 7. Screenshots and checks

- [ ] 7.1 Take screenshots at 360px and 1280px of three results: Merge PDF with next steps (light and dark), PDF to JPG's single picture with Image to PDF, and Split PDF's zip with none. Check each against "Banned patterns" in `SPEC.md` and the Tool workspace look, and attach them to the pull request.
- [ ] 7.2 Run these and verify every one passes, recording the real output in the pull request:
  - `npm run lint`, `npm run check`, `npm test`;
  - `npm run build`, `npm run weigh`;
  - `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run check:harness`;
  - `npm run e2e -- --trace off`;
  - `npm run spec`.
- [ ] 7.3 Add the hand checks to issue #7: VoiceOver and NVDA reading the list, and following a link in Safari, iOS Safari and Android Chrome. Record them in `CLAUDE.md`'s entry for this change as not yet done.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (`.claude/skills/review-panel/SKILL.md`). Fix every must-fix finding, behind a failing-first test where it is a bug. Put the verdicts, and the owner questions with their defaults, in the pull request description.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive`. Add its entry to `CLAUDE.md` "Where the project stands", and remove "next steps after the result" from each tool's "Not yet done" list. Zips are excepted by the owner's 12 Nov 2026 decision. For PDF to JPG and PNG, also remove "next steps after a single picture".
- In `CLAUDE.md`, remove question 11 from "Repair PDF defaults", which the owner answered on 7 Dec 2026, and note that the Privacy draft now covers next-step links and the reworded Repair paragraph.
- The handover (`add-tool-handover`) stays a later shared change. Record it under "Left for later".
