# Tasks

This is a shared piece with no published page, so it has no tool registry entry, engine, page text or published end-to-end test; its order follows `openspec/config.yaml` with the harness tool standing in for each (the `quality-gates` harness rule).

## 0. Before building

- [ ] 0.1 Record `npm run weigh`, `npm run check:worker` and `npm run check:harness` output on `main` (page sizes, `ToolWorkspace-*.js`, `PagePlacer-*.js`/`.css`, most fetched after a pick), and save every published island's props for the diff in 6.3; verify the figures are written into design.md "Page weight" under a "Measured" line.

## 1. Registry types and the harness entry

- [ ] 1.1 Add `PlacementKind`, `kinds`, `contentsKey`, `kindLabel` and the required `itemWithArticle` to `PlacementOption` in `src/tools/registry.ts` (types only), give both existing harness tools `itemWithArticle: 'a box'`, and add the `harness-placement-kinds` entry to `src/harness/tools.ts` with test words; verify `npm run check` passes.
- [ ] 1.2 Extend `tests/unit/registry.test.ts` with every check of the tool-registry delta, each with a failing case, and run the three harness entries through them; verify `npm test -- registry` passes and each failing case fails without its check.

## 2. Rules and the engine-side check

- [ ] 2.1 Add `PlacementKindRule`, `PlacementRule.kinds`, `PlacedContent` and `acceptedContents` to `src/widget/option-values.ts` (design decision 2), and the third harness line under the harness flag; verify `tests/unit/options.test.ts` covers every case of the tool-engines delta, including read order (throwing getters) and a 1 MB text refused before `cleanText` is called.
- [ ] 2.2 Make `src/harness/engine.ts` call `acceptedContents` for a placement with kinds and report kinds and text lengths, never words; verify `tests/unit/harness-engine.test.ts` passes, including a report checked to hold no typed word.

## 3. State, holding and sending

- [ ] 3.1 Widen `State.choices` and `placement-set` to carry contents in one action, with the light shape check, keeping and clearing contents at each placement moment (design decision 3); verify `tests/unit/state.test.ts` pins every moment for both keys.
- [ ] 3.2 Add contents to `optionsToSend` and the item-words holds to `optionsHold` in `src/widget/options.ts` (design decision 5); verify `tests/unit/options.test.ts` covers hold order, shown and hidden placements, and sentences that never quote the text.
- [ ] 3.3 Add the kind-aware words, `itemNumber`, the short box name, `withArticle` in `tooSmallSentence`, and a kind's starting size in `added` to `src/widget/placement.ts`; verify `tests/unit/placement.test.ts` covers each, including renumbering after removals and "an image".

## 4. The placer and the workspace

- [ ] 4.1 In `PagePlacer`, add the drop-down, focus to it once read, contents kept in step on add and remove, the `itemFields` slot in the chosen item's fieldset, kind-aware names and the short name inside each box (design decision 4), importing nothing from the workspace's chunk; verify `npm run check:worker` (placer imports no engine) and `tests/unit/components.test.tsx` (drop-down, slot position, short name `aria-hidden`).
- [ ] 4.2 Add the short name's styles to `PagePlacer.css` (`pp-` prefix, the two fixed tokens, clipped, no transition) and extend `tests/unit/palette.test.ts` for its colour pair at 4.5 to 1; verify both tests pass.
- [ ] 4.3 Add `enter: 'button' | 'value'` to `TextField` (default unchanged, `'value'` sets `enterkeyhint="done"` and takes the value only), and fill the slot in `ToolWorkspace` with it; verify the component test and that every published text field's markup is unchanged.

## 5. End-to-end tests in the harness

- [ ] 5.1 Add the third harness route to the harness integration in `astro.config.mjs` and its words and slug to `scripts/check-harness.mjs`; verify `npm run build && npm run check:harness` and `npm run build:harness` pass, with the guard's positive control listing the harness engine.
- [ ] 5.2 Write `tests/e2e/harness/placement-kinds.spec.ts` for every scenario of the tool-page delta at 360px and 1280px, the pointer and keyboard cases also in Firefox; verify it passes in the harness projects.
- [ ] 5.3 Add the no-upload case of the privacy delta (typed words as secrets, the report checked for lengths only) to the same spec; verify it passes.
- [ ] 5.4 Add the 100-item, 200-character typing case to `tests/e2e/harness/performance.spec.ts`; verify no own task over 100 ms at CPU ×4.
- [ ] 5.5 Run the existing harness specs and every published e2e spec unchanged; verify they pass.

## 6. Checks and screenshots

- [ ] 6.1 Take the screenshots in design.md "Tests" at 360px and 1280px into `.github/pr-screenshots/add-placement-contents/`, and check the harness page against "Banned patterns"; verify the files exist.
- [ ] 6.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run check:base`, `npm run e2e -- --trace off` and `npm run spec`; verify all pass and record the measured page weights in design.md.
- [ ] 6.3 Diff every published island's props against 0.1; verify they are byte-identical.

## 7. Review

- [ ] 7.1 Run the review panel, stage 2 (the `review-panel` skill), fix every must-fix finding behind a failing-first test, and put the verdicts in the pull request description; verify every reviewer approves.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive` and add its entry to `CLAUDE.md` "Where the project stands".
- Then build `add-edit-pdf`, which depends on this change.
