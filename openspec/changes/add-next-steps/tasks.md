# Tasks

The build waits for the owner's answer to proposal question 1 (plain links now, the handover later). If the owner chooses the handover first, stop: this change is replaced by `add-tool-handover` and these tasks are not started.

## 0. Before the build

- [ ] 0.1 Record the owner's answer to question 1 (and any answers to questions 2 to 7) in `CLAUDE.md` "Owner decisions" and in this change's proposal; verify the proposal no longer says the build waits.
- [ ] 0.2 Measure the baseline: run `npm ci`, `npm run build` and `npm run weigh`, and record each tool page's weight and the workspace chunk's and stylesheet's gzip sizes in design "Page weight", for the stops in task 4.4.

## 1. Registry entries

- [ ] 1.1 Add `nextSteps: CatalogueSlug[]` to `Tool` in `src/tools/registry.ts` with a comment naming this change, and fill each of the 25 published tools' lists from design decision 4 (drafts for the owner); add `nextSteps: []` to every harness tool in `src/harness/tools.ts`; verify `npm run check` passes.
- [ ] 1.2 Add the registry checks of design decision 6 to `tests/unit/registry.test.ts` (at most three, none repeated, none of the tool's own pages, each published step accepts a type the tool gives, at least one published step when another published page takes that type), each shown failing first on a changed copy of the registry; verify `npm test -- registry` passes.

## 2. The rule and the query (no engine changes)

- [ ] 2.1 Add `nextStepItems(tools, tool, base, current)` to `src/tools/queries.ts` (published pages only, in order, none of the tool's own pages, `{ name, href, accepts }` through `toListItem` and `acceptsFor`), with tests in `tests/unit/queries.test.ts` (published only, own pages left out, a sub-path base, order kept); verify they pass.
- [ ] 2.2 Add `src/widget/next-steps.ts` (`resultType`, `nextStepsFor`, the heading and sentence as exported draft constants, types only imported) and `tests/unit/next-steps.test.ts` (pdf, jpg, png, upper case, zip, txt, no extension, unknown, at most three, order kept); verify they pass and that lint allows the file under `src/widget/`.
- [ ] 2.3 Run the tool against every file in `tests/fixtures/`: this change touches no engine, so run the full unit suite (`npm test`), whose engine loops run every engine over every fixture, and record in design "Tests" that every engine's outputs are unchanged and which result kind (PDF, one picture, zip, text, no new file) each tool gives, matching decision 4.
- [ ] 2.4 Confirm no dependency is added (`package.json` and `package-lock.json` unchanged), so no `LICENSES.md` line is needed; record it in the pull request.

## 3. Wiring through the island (no worker changes)

- [ ] 3.1 Pass `nextStepItems(...)` from `src/pages/[slug].astro` to `ToolWidget` as `nextSteps`, and on from `ToolWidget` to `ToolWorkspace` (optional, empty by default, so `src/harness/page.astro` is unchanged); verify `npm run build` and `npm run check:worker` pass with the same list of built files.
- [ ] 3.2 In `ToolWorkspace`, compute `nextStepsFor(nextSteps, state.result.name)` for the ordinary result and the result measured against a target, pass none for the no-new-file result, and give the links to `Result`; verify with `npm run check` and `npm run lint`.

## 4. The result and the page text

- [ ] 4.1 Draw the next steps in `Result` (design decision 5: `h3`, the sentence, `ul role="list"` named by the heading, `a.tap` links, after the notes and before "Go back to your file" and "Start again"), with styles in `Result.module.css` from the tokens only; verify at 360px (also with text at 200%) and 1280px that nothing scrolls sideways and each link is at least 44px tall.
- [ ] 4.2 Add the Privacy draft paragraph of design decision 7 to `src/pages/privacy.astro` after the Repair paragraph, with a draft comment naming this change and its test, and extend `tests/unit/privacy-page.test.ts` (the paragraph present while any tool names next steps, absent otherwise, no banned word or absolute claim); verify `npm test -- privacy-page` and `npm run check:seo` pass.
- [ ] 4.3 Bring `design/screens/merge-pdf-done.html` in line (the sentence under the heading, the list inside the result box, Tool workspace look not redrawn per `design/README.md`) and replace its 360px and 1280px screenshots; verify the README's table still names the right spec requirements.
- [ ] 4.4 Run `npm run build` and `npm run weigh` and compare with task 0.2: stop and ask the owner if any page grows by more than 0.3 KB before a pick, the workspace chunk by more than 1.0 KB, or its stylesheet by more than 0.15 KB; record the figures in design "Page weight".

## 5. End-to-end tests

- [ ] 5.1 Add `tests/e2e/next-steps.ts` with `expectNextSteps(page, names)` and `expectNoNextSteps(page)` as design decision 10 sets out (words, names and order, addresses, no `target`, 44px, page order, focus still on the result heading, no request for one second); verify it fails on a result with a link given a query or a fragment.
- [ ] 5.2 Call the helper in every tool's existing result test (all 25 tools; each page of the multi-page tools at least once), including the cases with none (Split's zip, PDF to JPG on a long file, Extract images with several pictures, PDF to text, Compress PDF's no new file) and the single-file cases (Split of one page, PDF to JPG and PDF to PNG of one page, Extract images with one picture, Compress to a target size over its target); verify `npm run e2e -- --trace off` passes at 360px and 1280px.
- [ ] 5.3 Add the following test to `tests/e2e/merge-pdf.spec.ts` (keyboard from Download to "Compress PDF", the new page empty at its plain address, the marker name nowhere, `expectNothingStored`, Back shows Merge PDF's empty picker); verify it passes in Chromium and in Firefox.

## 6. No-upload test

- [ ] 6.1 Extend Merge PDF's no-upload test through following "Compress PDF" with the watcher running, and add the helper's address check to every tool's no-upload result step; verify `npm run e2e -- --trace off no-upload` and each tool's no-upload test pass, and that the uniform-requests spec passes unchanged.

## 7. Screenshots and checks

- [ ] 7.1 Take screenshots at 360px and 1280px of Merge PDF's result with next steps (light and dark), PDF to JPG's single-picture result, and Split PDF's zip result with none; check each against "Banned patterns" in `SPEC.md` and the Tool workspace look, and attach them to the pull request.
- [ ] 7.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run check:harness`, `npm run e2e -- --trace off` and `npm run spec`; verify every one passes and record the real output in the pull request.
- [ ] 7.3 Add the hand checks to issue #7 (VoiceOver and NVDA reading the list; Safari, iOS Safari and Android Chrome following a link) and record them in `CLAUDE.md`'s entry for this change as not yet done.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (`.claude/skills/review-panel/SKILL.md`), fix every must-fix finding behind a failing-first test where it is a bug, and put the verdicts and the owner questions with their defaults in the pull request description.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive` and add its entry to `CLAUDE.md` "Where the project stands", removing "next steps after the result" from each tool's "Not yet done" list (zips excepted by the owner's 12 Nov 2026 decision).
- The handover (`add-tool-handover`) stays a later shared change; record it under "Left for later".
