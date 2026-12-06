# Tasks

This is a shared piece with no published page, so it has no tool registry entry, engine, page text or published end-to-end test; its order follows `openspec/config.yaml` with the harness tool standing in for each (the `quality-gates` harness rule).

## 0. Before building

- [x] 0.1 Record `npm run weigh`, `npm run check:worker` and `npm run check:harness` output on `main` (page sizes, `ToolWorkspace-*.js`, `PagePlacer-*.js`/`.css`, most fetched after a pick), and save every published island's props for the diff in 6.3; verify the figures are written into design.md "Page weight" under a "Measured" line.

## 1. Registry types and the harness entry

- [x] 1.1 Add `PlacementKind` (with its optional `note`), `kinds`, `contentsKey`, `kindLabel` and the required `itemWithArticle` to `PlacementOption` in `src/tools/registry.ts` (types only), give both existing harness tools `itemWithArticle: 'a box'`, and add the `harness-placement-kinds` entry to `src/harness/tools.ts` with test words; verify `npm run check` passes.
- [x] 1.2 Extend `tests/unit/registry.test.ts` with every check of the tool-registry delta, each with a failing case, including a contents key of `passwords` and of each key the page's items send (`cuts`, `pages`, `turns`, `order`), and run the three harness entries through them; verify `npm test -- registry` passes and each failing case fails without its check.

## 2. Rules and the engine-side check

- [x] 2.1 Move `acceptedPlacements`, `placeLimits`, `layerHundredths` and `PlacementRefused` from `src/widget/option-values.ts` into `src/engines/places.ts` unchanged in behaviour, and update the harness engine's and the tests' imports (`options`, `messages`, `preview`, `placement`, `harness-engine`); verify `npm test` passes with no test changed beyond import lines, and `npm run build && npm run check:harness` passes.
- [x] 2.2 Add `PlacementKindRule`, `PlacementRule.kinds` and the type `PlacedContent` to `option-values.ts`, `acceptedContents` to `places.ts` (design decision 2), and the third harness line under the harness flag; verify `tests/unit/options.test.ts` covers every case of the tool-engines delta, including read order (throwing getters) and a 1 MB text refused before `cleanText` is called.
- [x] 2.3 Add the `check:worker` rule that `option-values-*.js` holds no placement check (the sentence "The placement was refused." and `acceptedContents`' fixed words); verify it passes on the build and fails when a stand-in published engine imports a check from `option-values.ts` (recorded in the pull request, not committed).
- [x] 2.4 Make `src/harness/engine.ts` call `acceptedContents` for a placement with kinds and report kinds and text lengths, never words; verify `tests/unit/harness-engine.test.ts` passes, including a report checked to hold no typed word.

## 3. State, holding and sending

- [x] 3.1 Widen `State.choices` and `placement-set` to carry contents in one action, with the light shape check, keeping and clearing contents at each placement moment (design decision 3); verify `tests/unit/state.test.ts` pins every moment for both keys, `pagehide` included, and a list of objects under an unrelated key cleared with them (the shape rule named in Risks).
- [x] 3.2 Add contents to `optionsToSend`, the item-words holds to `optionsHold` (naming the item's page) and the small `heldItemName` copy to `src/widget/options.ts` (design decision 5); verify `tests/unit/options.test.ts` covers hold order, shown and hidden placements, the page in each sentence, and sentences that never quote the text.
- [x] 3.3 Add the kind-aware words, `itemNumber`, the short box name and its fit rule, `withArticle` in `tooSmallSentence`, and a kind's starting size in `added` to `src/widget/placement.ts`; verify `tests/unit/placement.test.ts` covers each, including renumbering after removals, "an image", the fit rule at each side, and `heldItemName` checked against `itemNumber` and `legendFor` over a seeded set.

## 4. The placer and the workspace

- [x] 4.1 In `PagePlacer`, add the drop-down, focus to it once read, the add row before the chosen item's group when there are kinds, contents kept in step on add and remove, `onChoose`, the kind's note under the legend tied to the box's `aria-describedby`, the `itemFields(index, focus)` slot with focus to a new item's text field, kind-aware names and the short name only where it fits (design decision 4), importing nothing from the workspace's chunk; verify `npm run check:worker` (placer imports only React, the JSX runtime and the runtime chunk) and `tests/unit/components.test.tsx` (drop-down, row order with and without kinds, note id, slot position, short name `aria-hidden`).
- [x] 4.2 Add the short name's styles to `PagePlacer.css` (`pp-` prefix, the two fixed tokens, clipped, no transition) and extend `tests/unit/palette.test.ts` for its colour pair at 4.5 to 1; verify both tests pass.
- [x] 4.3 Add `enter: 'button' | 'value'` to `TextField` (default unchanged, `'value'` sets `enterkeyhint="done"` and takes the value only), fill the slot in `ToolWorkspace` with it (focus through `focusRef` when asked), and keep the chosen index from `onChoose` in component state; verify the component test (the slot's field still has `autocomplete="off"` and `spellcheck="false"`), that every published text field's markup is unchanged, and the new `check:worker` rule that `ToolWorkspace-*.js` holds none of `placement.ts`'s own sentences.

## 5. End-to-end tests in the harness

- [x] 5.1 Add the third harness route to the harness integration in `astro.config.mjs` and its words and slug to `scripts/check-harness.mjs`; verify `npm run build && npm run check:harness` and `npm run build:harness` pass, with the guard's positive control listing the harness engine.
- [x] 5.2 Write `tests/e2e/harness/placement-kinds.spec.ts` for every scenario of the tool-page delta at 360px and 1280px (including the add row's place, focus after adding, the note, the thin box with no short name, and no item restored after `pagehide`), the pointer and keyboard cases also in Firefox; verify it passes in the harness projects.
- [x] 5.3 Add the no-upload case of the privacy delta (typed words as secrets, the report checked for lengths only) to the same spec; verify it passes.
- [x] 5.4 Add the 100-item, 200-character typing case to `tests/e2e/harness/performance.spec.ts`; verify no own task over 100 ms at CPU ×4.
- [ ] 5.5 Run the existing harness specs and every published e2e spec unchanged; verify they pass.

## 6. Checks and screenshots

- [ ] 6.1 Take the screenshots in design.md "Tests" at 360px and 1280px into `.github/pr-screenshots/add-placement-contents/`, and check the harness page against "Banned patterns"; verify the files exist.
- [ ] 6.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run check:base`, `npm run e2e -- --trace off` and `npm run spec`; verify all pass, that `package.json` and `LICENSES.md` are unchanged, and record the measured page weights (including `option-values-*.js` unchanged) in design.md.
- [ ] 6.3 Diff every published island's props against 0.1; verify they are byte-identical.

## 7. Review

- [ ] 7.1 Run the review panel, stage 2 (the `review-panel` skill), fix every must-fix finding behind a failing-first test, and put the verdicts in the pull request description; verify every reviewer approves.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive` and add its entry to `CLAUDE.md` "Where the project stands".
- Then build `add-edit-pdf`, which depends on this change.
