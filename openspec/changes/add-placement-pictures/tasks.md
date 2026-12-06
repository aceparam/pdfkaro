# Tasks

This is a shared piece with no published page, so it has no tool registry entry, published engine, page text or published end-to-end test; its order follows `openspec/config.yaml` with the harness tool standing in for each (the `quality-gates` harness rule).

## 0. Before building

- [ ] 0.1 On the build branch, record `npm run weigh`, `npm run check:worker` and `npm run check:harness` output and the gzip -9 sizes and hashes of `ToolWorkspace-*.js`/`.css`, `PagePlacer-*.js`/`.css`, `tool.worker-*.js`, `option-values-*.js`, `picture-*.js`, `edit-pdf-*.js`, `sign-pdf-*.js`, `images-to-pdf-*.js` and `FilePicker-*.js`, and save every published island's props and Sign PDF's `PictureField` markup for tasks 4.1 and 6.3; verify the figures are written into design.md "Page weight" under a "Measured on the build branch" line.

## 1. Registry types and the harness entry

- [ ] 1.1 Add `PlacementKind.picture` and `PlacementOption.picturesKey` to `src/tools/registry.ts`, and `PlacementKindRule.picture` and `PlacedContent.picture` to `src/widget/option-values.ts` (types only), add the `harness-placement-pictures` entry to `src/harness/tools.ts` with test words and its line under the harness flag in `optionPlacements` (design decision 10); verify `npm run check` passes and `option-values-*.js` is the same file and hash after `npm run build`.
- [ ] 1.2 Extend `tests/unit/registry.test.ts` and `tests/unit/engines-match-registry.test.ts` with every check of the tool-registry delta, each with a failing case (a kind with both words and a picture, a pictures key of `passwords`, of `items`, of the contents key, of a preset key; a picture kind whose engine has no `inspectPicture` or no `fflate` in its read set), and run the four harness entries through them; verify `npm test -- registry engines-match` passes and each failing case fails without its check.

## 2. The engine-side reader and check

- [ ] 2.1 Write `src/engines/item-pictures.ts` (`kindPictureRule`, `itemPictureOutcome`, `acceptedItemPictures`; design decisions 3 and 7) and add optional `width`/`height` to `PictureOutcome` and the optional `kind` argument to `EngineModule.inspectPicture` in `src/engines/types.ts`; verify `src/engines/picture.ts` is unchanged (`git diff --exit-code`).
- [ ] 2.2 Write `tests/unit/item-pictures.test.ts` for every case in design.md "Tests" and the tool-engines delta, read order pinned with throwing getters; verify it passes, and that each refusal case fails when its check is removed.
- [ ] 2.3 Make `src/harness/engine.ts` export `inspectPicture` for the new tool, call `acceptedItemPictures` after `acceptedContents`, declare `loads.read: ['qpdf', 'fflate']` for it, and report each photo item's type and shown size; verify `tests/unit/harness-engine.test.ts` passes, including a report checked to hold no picture name or byte marker.
- [ ] 2.4 Add the `check:worker` rules: `places.ts` imports neither `picture.ts` nor `item-pictures.ts`; `edit-pdf-*.js` imports no `picture-*.js`; `picture-*.js`, `sign-pdf-*.js` and `images-to-pdf-*.js` hold no item-picture code; verify `npm run build && npm run check:worker` passes, and that each rule fails on a stand-in import (recorded in the pull request, not committed).

## 3. Worker wiring

- [ ] 3.1 Add `kind` to `inspect-picture`, `itemPictures` to `run`, and the outcome's `width`/`height` to `src/workers/messages.ts`; pass them through `src/workers/client.ts`, `src/hooks/run-job.ts` and `src/workers/worker-core.ts` (bytes read once, under the key, before `passwords`; `kind` to `inspectPicture`); verify `messages.test.ts`, `client.test.ts` and `worker-core.test.ts` cover each case in design.md "Tests", and `run-job.test.ts` still passes.

## 4. State, rules, the slot and the placer

- [ ] 4.1 Change `PictureField`'s `option` prop to `words` and add its `focus` flag; verify Sign PDF's `PictureField` markup is byte for byte the saved copy of task 0.1 (component test).
- [ ] 4.2 Add `State.itemPictures`, `item-picture-chosen`, `item-picture-read` and `prunedItemPictures` to `src/widget/state.ts` (design decision 2); verify `tests/unit/state.test.ts` pins every keep and clear moment of the tool-page delta for item pictures, `pagehide` (`reset`) included, and pruning after each action that changes contents.
- [ ] 4.3 Add `itemHold` (renamed from `itemWordsHold`), `itemPicturesToSend`, the token dropped in `optionsToSend`, `pictureBox`, `itemPicturesNotice`, the item re-reads in `picturesToReread`, and the draft sentences to `src/widget/options.ts`; and `free` waiting on item pictures in `src/widget/thumbnails.ts`; verify `tests/unit/options.test.ts` and `thumbnails.test.ts` cover each case in design.md "Tests".
- [ ] 4.4 Add `itemRule` to `src/widget/placement.ts`, and in `PagePlacer` draw the slot and set the add focus for a kind with `picture`, using `itemRule` for the chosen item's handle and typed sizes; verify `placement.test.ts`, the placer's component test, and `check:worker`'s rule that the placer imports only React, the JSX runtime and the runtime chunk.
- [ ] 4.5 In `useToolRun`, add `pickItemPicture(key, index, file)` with its token counter and `itemSlots`, generalise `readChosenPicture`, `endReplacedRead`, `rereadPictures`, Cancel and `backToFiles` to slots, forget item `File`s whose token left the state (ending a read in flight for one), and send `itemPictures` from `start`; verify the privacy source test (no `URL.createObjectURL`, no read past `sniffLength`, no storage) and `npm test`.
- [ ] 4.6 In `ToolWorkspace`, fill the slot with `PictureField` for a picture kind (key by token, focus after add), say each item's line or problem once with its name, reshape the box once per token (`pictureBox`), show the item notice in the slot and the one notice above the main button tied to it; verify `npm run check:worker`'s rule that `ToolWorkspace-*.js` holds none of `placement.ts`'s own sentences, and `npm run lint && npm run check`.

## 5. End-to-end tests in the harness

- [ ] 5.1 Add the fourth harness route to `astro.config.mjs` and its slug and words to `scripts/check-harness.mjs`; verify `npm run build && npm run check:harness` and `npm run build:harness` pass, with the guard's positive control listing the harness engine.
- [ ] 5.2 Write `tests/e2e/harness/placement-pictures.spec.ts` for every scenario of the tool-page delta at 360px and 1280px (adding, choosing, the reshape for `wide.jpg`, `tall.jpg` and `turn-6.jpg`, each problem, follow on removal, Cancel, a failure from a crafted run, "Go back to your file", "Choose another file", "Start again", `pagehide`, notices), pointer and keyboard cases also in Firefox; verify it passes in the harness projects (ports 4391 to 4397 when run beside another build).
- [ ] 5.3 Add the no-upload case of the privacy delta (marked picture names, a byte marker in a JPG comment segment and a PNG text chunk, the report checked) and the request-uniformity case (no picture, JPG, PNG, damaged, wrong type) to the same spec; verify both pass.
- [ ] 5.4 Add the 100-photo-item picking case to `tests/e2e/harness/performance.spec.ts`; verify no own task over 100 ms at CPU ×4.
- [ ] 5.5 Run the existing harness specs and every published e2e spec unchanged (Sign PDF, Edit PDF and Image to PDF included); verify they pass.

## 6. Fixtures, checks and screenshots

- [ ] 6.1 Run the harness engine on every PDF in `tests/fixtures/` with a box and a photo holding `wide.jpg`, and on `mixed.pdf` with a photo holding each picture in `tests/fixtures/pictures/`; record the outcomes in `tests/fixtures/README.md`.
- [ ] 6.2 Take screenshots at 360px and 1280px (a photo item with no picture, ready after the reshape, damaged, with the large-picture notice) into `.github/pr-screenshots/add-placement-pictures/`, and check the harness page against "Banned patterns"; verify the files exist.
- [ ] 6.3 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run check:base`, `npm run e2e -- --trace off` and `npm run spec`; verify all pass, that `package.json`, `package-lock.json` and `LICENSES.md` are unchanged (no new dependency, so no `LICENSES.md` line), that every published island's props are byte-identical to task 0.1's, that `option-values-*.js`, `picture-*.js`, `edit-pdf-*.js`, `sign-pdf-*.js` and `images-to-pdf-*.js` keep their hashes, and record the measured sizes in design.md.

## 7. Review

- [ ] 7.1 Run the review panel, stage 2 (the `review-panel` skill), fix every must-fix finding behind a failing-first test, and put the verdicts and the owner questions in the pull request description; verify every reviewer approves.

## Workflow follow-up

- After the pull request is merged, archive the change with `/opsx:archive` and add its entry to `CLAUDE.md` "Where the project stands".
- Then plan `add-edit-pdf-images`, which depends on this change.
