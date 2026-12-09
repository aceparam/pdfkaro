# Tasks

Unit tests are run one file at a time with `npx vitest run <file> --maxWorkers=2`. The build, `check:*`, `weigh` and the end-to-end tests run in a scratchpad worktree of this branch, never beside another build, with `E2E_PORT` set to a free port from 4391 to 4397 and `npm run e2e -- --trace off`.

## 1. Registry words

- [ ] 1.1 Add the required `overBudgetSentence` to `PictureOption` in `src/tools/registry.ts` and Sign PDF's draft words (design decision 4), and a registry test that every picture option has a non-empty one ending with a full stop; verify `npx vitest run tests/unit/registry.test.ts --maxWorkers=2` passes and fails when Sign PDF's words are emptied.

## 2. The counter and the engine

- [ ] 2.1 Failing first, in `tests/unit/sign-pdf.test.ts`: `inspectPicture('picture', bomb.png)` (from `tests/fixtures/item-pictures/`) answers `{ kind: 'over-budget', work: 34_358_756_359 }` within 50 ms with an `Inflate` spy never constructed (30 s timeout); a 12,000 × 12,000 RGBA PNG of zeros written to the test's temporary folder answers `over-budget` the same way; `run` with either throws `PictureRefused` within 1 s with no `Inflate` constructed and no qpdf instance made. Verify on today's code that each fails (record the times: about 24 s and ready for `bomb.png`).
- [ ] 2.2 Move `pictureWork` and its private constants unchanged from `src/engines/item-pictures.ts` into a new `src/engines/picture-work.ts` with `workProblem` (design decision 1); make `item-pictures.ts` import them; verify `git diff` shows `pictureWork`'s body unchanged and `npx vitest run tests/unit/item-pictures.test.ts --maxWorkers=2` passes with only its import lines changed.
- [ ] 2.3 In `src/engines/tools/sign-pdf.ts`, count with `workProblem` in `inspectPicture` after the rule check and in `chosenSignature` before `acceptedPicture` (design decisions 2 and 3); verify 2.1's tests pass.
- [ ] 2.4 In `tests/unit/sign-pdf.test.ts`, also check: every picture in `tests/fixtures/pictures/` gives the same `inspectPicture` outcome as `pictureOutcome` gave before (a table recorded from `main`); `huge.png` and `photo.jpg` are ready and sign; a PNG of 11,000 × 12,000 RGBA (just within) is ready; `empty-blocks.png` (made in the temporary folder as in `item-pictures.test.ts`) and headers with colour type 5, depth 3 or interlace 2 are damaged with no inflate; the engine refuses a damaged-header PNG before reading the file; and each check fails when its line in `sign-pdf.ts` is removed. Verify `npx vitest run tests/unit/sign-pdf.test.ts --maxWorkers=2` passes.
- [ ] 2.5 Run Sign PDF over every file in `tests/fixtures/` (the existing loops in `sign-pdf.test.ts`) and every picture in `tests/fixtures/pictures/` and `item-pictures/`, and record each outcome in design.md "As built"; verify no PDF fixture's outcome changed.

## 3. Worker and messages

- [ ] 3.1 Verify, with a test in `tests/unit/worker-core.test.ts`, that an `inspect-picture` for Sign PDF with `bomb.png` posts `over-budget` with its work and that `isFromWorker` accepts it, with no change to `messages.ts`, `worker-core.ts` or `client.ts` (`git diff --exit-code` on those three).

## 4. The page

- [ ] 4.1 In `src/widget/state.ts` and `src/widget/options.ts`: `PictureStatus` and `HoldKind` gain `over-budget`, `picture-read` keeps it, and `pictureSentence` returns `${name} ${overBudgetSentence}` (design decision 4); tests in `tests/unit/options.test.ts`: the reducer keeps the status, the hold names it with the sentence, `picturePicked` is true, "Choose another file" keeps it, "Start again" and removing the only file forget it, and a later ready pick replaces it. Verify `npx vitest run tests/unit/options.test.ts --maxWorkers=2` passes and the old `damaged` mapping test is changed, not deleted.
- [ ] 4.2 Update `scripts/check-worker.mjs` (design decision 6) and verify, after a build in the scratchpad worktree, that `npm run check:worker` passes, and fails when `picture.ts` is made to import `picture-work.ts` and when the `over-budget` check is removed from Sign PDF's engine.

## 5. End to end, no upload, weights, screenshots

- [ ] 5.1 Build in the scratchpad worktree and record against `main`'s build: the gzip sizes of `sign-pdf-*.js`, `ToolWorkspace-*.js`, `picture-*.js` and the `/sign-pdf` page, and `npm run weigh`'s heaviest page and most fetched after a pick; verify the design's stop (workspace chunk at most +0.2 KB, `picture-*.js` at most +20 B, no other file changed beyond import names) holds, or stop and report.
- [ ] 5.2 In `tests/e2e/sign-pdf.spec.ts`, a test at 360px and 1280px: choose "Use a picture of it" and `bomb.png`; within a second the sentence shows between the label and the button, the status region says it once, the main button's description is the sentence and a press starts no job (no job worker started); the button reads "Choose another picture"; then `alpha.png` makes the main button work and signs. Verify it passes.
- [ ] 5.3 Extend Sign PDF's no-upload test with `bomb.png` before `alpha.png` (both names and a marker in their bytes as secrets) and check the requests after the refused pick match those after `broken.png`; verify it passes.
- [ ] 5.4 Take screenshots of the refused state at 360px and 1280px (light, and dark at 360px) for the pull request, and check the page against "Banned patterns" in `SPEC.md`.
- [ ] 5.5 Run every check in the scratchpad worktree: `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness` (after `npm run build:harness`), `npm run e2e -- --trace off` and `npm run spec`; verify each passes and record the real output.

## 6. Review

- [ ] 6.1 Run the review panel, stage 2 (`.claude/skills/review-panel/SKILL.md`), resolve every must-fix finding with a failing-first test where it is a bug, record the verdicts for the pull request description, and verify `npx openspec validate fix-sign-picture-budget --strict` passes.

## Workflow follow-up

- After the pull request is merged: archive the change and add its entry to "Where the project stands" in `CLAUDE.md`.
- No new dependency, so no `LICENSES.md` line.
