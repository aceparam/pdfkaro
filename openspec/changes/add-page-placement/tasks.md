# Tasks

No published tool, page text or dependency changes in this change. The order follows `openspec/config.yaml` (registry, engine-side rules, their tests, worker, page, end to end, no-upload, screenshots), with the harness set up before its tests.

## 1. Registry type and the one rule for places

- [ ] 1.1 Add `PlacementOption` to `src/tools/registry.ts` and widen `ToolOption` (design decision 1); verify `npm run check` passes and every published entry is unchanged (`git diff` of the built `dist/` pages' island props is empty after task 7.1).
- [ ] 1.2 Add `Hundredths`, `Place`, `PlacementRule`, `PlacementTable`, `optionPlacements` (empty), `placementRule`, `layerHundredths`, `acceptedPlacements`, `fitPlace`, `placeToLayer` and `PlacementRefused` to `src/widget/option-values.ts` (decision 2); verify with the `acceptedPlacements`, `fitPlace` and `placeToLayer` cases of design "Tests" in `tests/unit/options.test.ts`, including the throwing getter that proves the length is read before any item.
- [ ] 1.3 Extend `tests/unit/registry.test.ts` with the tool-registry requirement's checks (words, table line and bounds, one PDF, PDF.js thumbnails, key unused), each with a failing test entry and table; verify the new cases fail on a broken entry and pass on the good one.

## 2. Pointer, keyboard and typing rules

- [ ] 2.1 Write `src/widget/placement.ts` (decision 3: `screenScale`, `dragged`, `resized`, `tappedAt`, `stepped`, `centred`, `typedMm`, `mmOf`, `hundredthsOf`, `fieldRange`, `placeWords`, `isTap`, `previewBox`, and the shared draft words marked for the owner); verify `tests/unit/placement.test.ts` covers every case listed in design "Tests" and passes (`npx vitest run tests/unit/placement.test.ts --maxWorkers=2`).

## 3. State, holding, sending and the failure

- [ ] 3.1 Widen `State.choices`, add `placement-set`, and clear placements on "Start again", remove, replace and a new reading while keeping them through Cancel, a failure and "Go back to your file" (decision 7); verify with new cases in `tests/unit/state.test.ts`.
- [ ] 3.2 Add `placedItems` and the placement branches of `optionsHold` and `optionsToSend` in `src/widget/options.ts`; verify in `tests/unit/options.test.ts` (shown, hidden by a condition, empty, filled).
- [ ] 3.3 Add the `placement-refused` failure kind to `state.ts`, `failures.ts`, `worker-core.ts` and `messages.ts`; verify `PlacementRefused` maps to the kind and the shared and own sentences in `tests/unit/messages.test.ts` and the failures tests.

## 4. The preview in the worker

- [ ] 4.1 Add `size(page)` to `OpenDocument` in `src/engines/thumbnail.ts` (viewport at scale 1, no drawing, inside the guard); verify in `tests/unit/preview.test.ts` for pages turned 0, 90, 180 and 270, a crop box and a user unit of 2, and that a page past the thumbnail cap still gives its size.
- [ ] 4.2 Add the `preview` message both ways to `src/workers/messages.ts` (`previewLimits`, the reply's `points` check), handle it in `worker-core.ts` through the kept document with `render`, and add it to `client.ts`; verify the guard cases (sides, pixels, extra keys) and a fake-worker round trip in `tests/unit/preview.test.ts` and `tests/unit/thumbnail-plumbing.test.ts`.
- [ ] 4.3 Give `src/widget/thumbnails.ts` the preview slot (first in `next`, latest page only, stale answers dropped); verify in `tests/unit/thumbnails.test.ts`.
- [ ] 4.4 Run the preview and the size rule over every file in `tests/fixtures/`: each page's viewport size against `readPages`' `PagePlace` within one hundredth of a point, and page 1 drawn at preview size or answered `null` without throwing; record the outcome per fixture in the pull request (expected: every readable page agrees; `damaged-*`, `not-a-pdf.pdf` and unopened `password.pdf` give no size).

## 5. The component and the workspace

- [ ] 5.1 Build `src/components/PagePlacer/` and its CSS Module (decision 4), with Previous and Next, the page field, the frame, boxes, the handle, the typed fields, add and remove, the count line and the status sentences; verify its markup, CSS (`touch-action: pinch-zoom` on box and handle only) and source checks in `tests/unit/components.test.tsx`.
- [ ] 5.2 Wire it in `ToolWorkspace` as a lazy chunk imported on mount when the tool has a placement (decision 8), and add `setPlacement` and the preview request, address keeping and revoking to `useToolRun`; verify `npm run check`, `npm run lint` and the existing unit tests pass unchanged.
- [ ] 5.3 Check the placer against "Banned patterns" in `SPEC.md` and the Tool workspace look (no shadow, no motion, 4px corners, two-line box edge, site tokens only); record the check in the pull request.

## 6. The harness

- [ ] 6.1 Add `PDFKARO_HARNESS` through Vite `define` in `astro.config.mjs`, `src/harness/tools.ts` (the `harness-placement` entry and its `keepShape` preset page, test words marked as such, its `optionPlacements` line) and `src/harness/engine.ts` (reads pages, `acceptedPlacements`, `fitPlace`, `placeToLayer`, gives `report.txt`), both reached only under the flag; add `npm run build:harness` into `dist-harness/`; verify `npm run build:harness` builds `/harness-placement` and `tests/unit/harness-engine.test.ts` passes on `text.pdf` and `mixed.pdf`, including a crafted list refused before the file is read.
- [ ] 6.2 Add `scripts/check-harness.mjs` (no harness word, page, engine sentence or sitemap entry under `dist/`), run it in CI and in `check:base`; verify it passes on `npm run build` and fails on `dist-harness/`.
- [ ] 6.3 Add the `harness` web server (port 4392) and the `harness-phone` and `harness-desktop` Playwright projects matching `tests/e2e/harness/`, and the harness build and test steps to the CI workflow; verify `npx playwright test --project=harness-desktop --list` lists the spec.

## 7. End-to-end tests

- [ ] 7.1 Build both outputs and run `npm run weigh`; verify every published page is within 0.05 KB of the figures in design "Page weight", the island props are unchanged, and record the workspace chunk, worker and after-pick totals.
- [ ] 7.2 Write `tests/e2e/harness/placement.spec.ts` with every case in design "Tests", phone with touch and desktop with mouse and keyboard; verify it passes in both projects with `--trace off`.
- [ ] 7.3 Add the CPU ×4 drag check (no own task over 100 ms for a two-second drag, one widget update at the end) to the `performance` project; verify 20 runs in 20 pass.
- [ ] 7.4 Run the whole existing suite: `npm run lint`, `npm run check`, `npm test` (one file at a time with `--maxWorkers=2` where run by hand), `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run e2e -- --trace off`; verify all pass with no test changed except those named in this list.

## 8. No-upload and request checks

- [ ] 8.1 In the harness spec, record every request while placing, typing, paging and running the job; verify none leaves after load, nothing is stored, the address does not change, and the old preview's `blob:` address no longer loads after Next and after removing the file.
- [ ] 8.2 In the harness spec, pick `text.pdf`, `damaged-xref.pdf`, `password.pdf` and `not-a-pdf.pdf` in turn; verify the placer's chunk and its CSS are fetched at each pick before the read, and the set of site files fetched is the same for all four (the uniform-requests judging rules in `tests/e2e/request-record.ts`).

## 9. Screenshots

- [ ] 9.1 Take the harness screenshots named in design "Tests" at 360px and 1280px into `openspec/changes/add-page-placement/screenshots/`, plus `/merge-pdf` and `/sign-pdf` at both widths to show published pages unchanged; verify each file exists and is linked in the pull request.

## 10. Dependencies and review

- [ ] 10.1 Confirm no dependency is added (`git diff package.json` shows only the `build:harness` script); `LICENSES.md` needs no line.
- [ ] 10.2 Run `npm run spec` (`openspec validate --all --strict`); verify it passes.
- [ ] 10.3 Run the review panel, stage 2 (`.claude/skills/review-panel/SKILL.md`), fix every must-fix finding behind a failing test first, and put the verdicts and the owner questions of proposal.md in the pull request description.

## Workflow follow-up

- Before building: the review panel, stage 1, on this plan, and the owner's answers or "use the defaults" for proposal.md's questions 1 to 6.
- After merge: `/opsx:archive`, and add the entry to "Where the project stands" in `CLAUDE.md`.
- Hand checks to add to issue #7: iOS Safari `touch-action: pinch-zoom`, Android Chrome drag and pinch, VoiceOver, NVDA and TalkBack with the box names and typed fields, a hardware keyboard on a tablet.
