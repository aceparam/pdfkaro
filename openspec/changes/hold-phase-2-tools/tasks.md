# Tasks

Not a tool: no engine, no worker change and no new dependency. The order follows the project's task rule where it applies (registry, then rule, then pages and text, then end-to-end and no-upload tests, then screenshots), with the CLAUDE.md record and the review panel last.

## 0. Before building

- [ ] 0.1 Record the baseline on this branch before any edit: `npm run build`, then save `npm run weigh` output, the sorted list of `dist/_astro/*` files with their SHA-256, `dist/sitemap.xml`, and the e2e test count per project (`npx playwright test --list | tail -1` with `dist-harness/` built). Verify the four files exist in the scratchpad for the comparisons in 4.4 and 6.6.

## 1. Registry: the mark and the launch words

- [ ] 1.1 In `src/tools/registry.ts`, add `held?: true` to `Tool` with the comment of design decision 1, change the `tools` array's comment to "A tool is published when it has an entry here and is not held (hold-phase-2-tools).", and add `held: true,` after `phase: 2,` in the eleven entries `crop-pdf`, `resize-pdf`, `compress-to-target`, `grayscale-pdf`, `repair-pdf`, `flatten-pdf`, `webp-tiff-to-pdf`, `pdf-to-text`, `extract-images`, `fill-pdf-form`, `edit-pdf`. Verify `npm run check` passes and `grep -c "held: true," src/tools/registry.ts` prints 11.
- [ ] 1.2 Add `launchWords?: { title: string; description: string; sentence: string }` to `Group` with the comment of design decision 5, and the launch words of its table on `organise`, `smaller`, `to-pdf`, `from-pdf` and `edit`, each with a comment naming `add-search-basics` as their source and the page text review. Verify `npm run check` passes.
- [ ] 1.3 In `tests/unit/registry.test.ts`, add tests that fail first: one fixed guard, a test entry marking a Phase 1 tool held fails with its id (no test pins the held set); every group with at least one held and one published tool declares launch words; launch titles under 60 characters ending with the brand, descriptions under 155, the device rule applied to launch words; every tool page and hub title and description unique across both sets of hub words; each published (launch) page that can give a PDF has at least one next step that is published in the launch build. Verify each new test fails when its rule is broken on purpose and `npm test -- registry` passes.

## 2. The rule and the setting

- [ ] 2.1 Add `toolsInBuild(tools, allTools)`, `showsTool(published, id)` and `joinNames(names)` to `src/tools/queries.ts`, and give `hubPages` the declared tools (`hubPages(groups, published, declared, base)`), choosing launch words as design decision 5 says. Update every caller. Verify `npm run check` passes.
- [ ] 2.2 Add `src/tools/published.ts` (design decision 2), and in `astro.config.mjs` read `PDFKARO_ALL_TOOLS` (unset or `'1'`, anything else throws naming the value), define `import.meta.env.PDFKARO_ALL_TOOLS` as a boolean constant, and with the flag set `outDir: './dist-all'`. Throw when `PDFKARO_HARNESS` and `PDFKARO_ALL_TOOLS` are both set; with the flag and no `SITE_ORIGIN`, default the origin to `http://localhost:4393` (design decision 3). Declare it in `src/env.d.ts`, define it `false` in `vitest.config.ts`, and add `"build:all": "PDFKARO_ALL_TOOLS=1 astro build"` to `package.json`. Add `dist-all/` to `.gitignore` beside `dist-harness/`. Verify `PDFKARO_ALL_TOOLS=yes npm run build` and `PDFKARO_ALL_TOOLS=1 PDFKARO_HARNESS=1 npm run build` each fail with a message, `dist-all/merge-pdf.html`'s canonical starts `http://localhost:4393/`, and `npm run lint` and `npm run check` pass.
- [ ] 2.3 In `tests/unit/queries.test.ts`, test `toolsInBuild` both ways (17 pages and 33 pages, registry order), `hubPages` choosing launch words only while a group has a held tool out of the build, `repairLink` undefined on every PDF tool with Repair held and defined in the full set, and the release case: a copy of the registry with `held` removed from `repair-pdf` publishes `/repair-pdf`, lists it on the "Make smaller and fix" hub and gives every other PDF tool its Repair address, with no other edit; `showsTool` both ways; `joinNames` with zero, one, two and four names. Verify `npm test -- queries` passes.
- [ ] 2.4 In `eslint.config.js`, add a `no-restricted-imports` rule refusing the value `tools` from `src/tools/registry` in `src/pages/**`, `src/layouts/**` and `src/components/**` (type imports allowed), saying to use `src/tools/published.ts`. Verify `npm run lint` fails on a test line importing it in a page file, and passes once the page files use `published.ts`.

## 3. Pages and page text

- [ ] 3.1 Switch `src/pages/[slug].astro`, `src/pages/index.astro` and `src/pages/sitemap.xml.ts` to `publishedTools` (and `declaredTools` for `hubPages`). Verify `npm run build` writes 17 tool pages and 6 hub pages, `dist/repair-pdf.html` and every other held page do not exist, and `dist/sitemap.xml` has 24 `loc` entries; verify `npm run build:all` writes 33 tool pages into `dist-all/` and a sitemap of 40.
- [ ] 3.2 Move the Privacy page's body into `src/components/PrivacyDraft/PrivacyDraft.astro` taking the published tools as a prop, rendered by `src/pages/privacy.astro` with `publishedTools`, and make it follow the build (design decision 7): wrap each held tool's paragraph, sentence or phrase, and "a text file" (PDF to text), in a condition on its id (`showsTool`); build each in-sentence list from a fixed id list in today's order, filtered by `showsTool` and joined by `joinNames`; add the site-wide draft sentence under "Who serves the site"; add a comment naming this change. Verify the built `dist/privacy.html` contains no phrase of `tests/unit/privacy-phrases.ts` for a held tool, has no empty element, stray comma or doubled space where words were left out, and `dist-all/privacy.html`'s text equals today's `dist/privacy.html` text plus only the site-wide sentence.
- [ ] 3.3 Add `tests/unit/privacy-phrases.ts`, one table per held tool id of the phrases that describe it (names, page names, and held-only words: "form answer", "where you place things", "whiteout", "the program that reads damaged files", "link to Repair PDF", "a text file", the target sizes, and the rest). In `tests/unit/privacy-page.test.ts`, render `PrivacyDraft` with Astro's container API twice (`toolsInBuild(tools, false)` and `toolsInBuild(tools, true)`) and run every guard on each text against that build's published tools: `nextStepsProblem`, `namesProblem` and `pictureSentences` take them, never `registryTools`, and the something-to-change list is built by `widget.noSmaller && nextSteps.length > 0 && !ownSentence` filtered to published tools; a phrase of an unpublished tool fails, and so does a phrase missing from the full build; the site-wide sentence is required in both. If the container cannot render the component, run the same guard functions on the built files instead (`npm run check:privacy` on `dist/` and `dist-all/`, added to CI after both builds) and say so in the pull request. Verify each guard fails when broken on purpose (a held paragraph's condition removed; "a text file" left unconditional), and `npm test -- privacy-page` passes.
- [ ] 3.4 Update `tests/unit/seo.test.ts` (24 sitemap paths for the launch set, 40 for every declared tool, no written footer page) and any other unit test that counted published pages or hubs from `tools`. Verify `npm test` passes in full.

## 4. Build checks

- [ ] 4.1 In `scripts/check-seo.mjs`, read `PDFKARO_ALL_TOOLS` in `settings`, filter tools with its own code (`!tool.held || all`), and add a check that, with no flag, fails on any built page at a held address, any link in a page's `main` or island props to one, and any sitemap entry for one, or any launch sitemap entry under `all/`. In `tests/unit/check-seo.test.ts`, test each failure with a crafted file set, and that the full build passes with the flag. Verify `npm run check:seo` passes on `dist/` and `PDFKARO_ALL_TOOLS=1 npm run check:seo -- dist-all` passes, and `npm run check:seo -- dist-all` with no flag fails naming `/repair-pdf`.
- [ ] 4.2 Give `scripts/page-weight.mjs` and `scripts/check-worker.mjs` an optional folder argument (default `dist`), as `check-csp.mjs` takes. Verify `node scripts/page-weight.mjs dist-all` and `node scripts/check-worker.mjs dist-all` pass, with every page under 100 KB.
- [ ] 4.3 Make `scripts/check-base.mjs` also check the full build under a nested base when run with the flag (`PDFKARO_ALL_TOOLS=1`, `SITE_BASE=/pdfkaro/all`, folder `dist-base-all/`, added to `.gitignore`), including its policy check. Run `npm run check:csp -- dist-all`, `npm run check:harness -- dist-all`, `npm run check:base` and `PDFKARO_ALL_TOOLS=1 npm run check:base`. Verify all pass and every page in `dist-base-all/` carries `noindex`.
- [ ] 4.4 Compare with the baseline of 0.1: the `dist/_astro/` file list and hashes are identical (expected by design decision 4); each Phase 1 page's `weigh` figure is equal or smaller; the home page and every PDF tool page smaller by their props. Record the figures, and name in the pull request any file that differs and why. If any `_astro` file differs, stop and explain before going on.

## 5. CI

- [ ] 5.1 In `.github/workflows/ci.yml`, after "Harness build", add "Full test build, with the held tools" (`npm run build:all`) and one step each for `node scripts/page-weight.mjs dist-all`, `node scripts/check-worker.mjs dist-all`, `npm run check:csp -- dist-all`, `PDFKARO_ALL_TOOLS=1 npm run check:seo -- dist-all` and `npm run check:harness -- dist-all`, with a comment that it runs after the other builds and never beside them. Add `PDFKARO_ALL_TOOLS=1 npm run check:base` after `npm run check:base`. Verify the CI run on the pull request shows the new steps green.
- [ ] 5.2 In `.github/workflows/pages.yml` (owner, "Both"; design decision 8): keep `npm run build` with `SITE_BASE=/pdfkaro`; add `npm run build:all` with `SITE_BASE: /${{ github.event.repository.name }}/all` and the same `SITE_ORIGIN`; run `check:seo` and `check:harness` on `dist/`, and `PDFKARO_ALL_TOOLS=1 npm run check:seo -- dist-all`, `npm run check:csp -- dist-all` and `npm run check:harness -- dist-all`, all before any copy; then `cp -r dist-all dist/all` as the last step before "Upload the built site"; update the header comment to say the preview shows the launch build and, under `all/`, every tool. Verify on the pull request's preview run that `https://aceparam.github.io/pdfkaro/repair-pdf` gives the 404 page, `https://aceparam.github.io/pdfkaro/all/repair-pdf` works with `noindex` and repairs `damaged-xref.pdf` with no policy violation in the console, and `https://aceparam.github.io/pdfkaro/sitemap.xml` names no `/all/` address.

## 6. End-to-end tests

- [ ] 6.1 In `playwright.config.ts`, add the full build's server (`ALL_PORT`, default 4393, `PDFKARO_ALL_TOOLS: '1'`, url its `/merge-pdf`) and the `all-phone` (with `grepInvert: /@desktop/`), `all-desktop`, `all-performance` and `all-firefox` projects (`grep: /@held/`, `metadata: { build: 'all' }`), and `@held` in the existing projects' `grepInvert` with `metadata: { build: 'published' }`, present in CI always and elsewhere only where `dist-all/` exists. `performance` depends on `phone`, `desktop`, `firefox`, `all-phone`, `all-desktop` and `all-firefox`; `all-performance` depends on `performance`. Verify `npx playwright test --list` lists every test exactly once across all projects of the same kind.
- [ ] 6.2 In `tests/e2e/pages.ts`, add `heldTag(toolId)` from the registry, `buildFolder(testInfo)` from the project's metadata, and build the page lists by build (`toolsInBuild`, never fixed counts); pass `buildFolder` to `startHostLog`, `builtFiles`, `assetsOf`/`built` and `builtPaths`, and replace `extract-images.spec.ts`'s hand-built `../../dist/_astro` path with it; in each held tool's spec (`crop-pdf`, `resize-pdf`, `compress-to-target`, `grayscale-pdf`, `repair-pdf`, `flatten-pdf`, `webp-tiff-to-pdf`, `pdf-to-text`, `extract-images`, `fill-pdf-form`, `edit-pdf`) put the tests in one `test.describe` with its tool's tag; in `uniform-requests`, `no-upload`, `csp`, `thumbnails`, `page-tree`, `listing-estimate`, `thumbnail-cap`, `performance` and `site`, tag each per-page test with its page's tool's tag (and `tool-files.ts`, `next-steps.ts`, `listing-estimate.spec.ts` and `compress-to-target.spec.ts`, which read the registry, follow the same lists). Verify the total test count per kind of project equals the baseline of 0.1, plus only the new tests of 6.4.
- [ ] 6.3 Make `tests/e2e/repair-link.ts` check the link where Repair PDF is published in the project's build and its absence otherwise (no sentence, no link, Tab from the button to the next control), and give Merge PDF's handover test ("nothing of the file goes with the link") Repair PDF's tag. Verify the Phase 1 specs pass against `dist/` with no Repair link and the tagged test passes against `dist-all/`.
- [ ] 6.4 Add the site tests of design decision 9: in the published build, `/repair-pdf` and each held address give the 404 page, home, hubs and sitemap list exactly the 17 Phase 1 pages with the launch hub words, and `/privacy` names no held tool; in the full build (tagged `@held`), home, hubs and sitemap list all 33 pages with the groups' own words, Merge PDF's damaged notice shows the Repair link, and `/privacy` shows every paragraph. Verify each fails when its rule is broken on purpose (a held page built, a Repair link shown in the published build).
- [ ] 6.5 The no-upload tests: verify every tool's no-upload test still runs once, in the build that publishes it (held tools against `dist-all/`), and passes.
- [ ] 6.6 Run `npm run build && npm run build:harness && npm run build:all`, then `npm run e2e -- --trace off`. Verify every project passes, no test is skipped, and the count matches 6.2.

## 7. Fixtures and screenshots

- [ ] 7.1 No engine changes: verify the `engine-loads` unit shards and every engine's fixture tests pass unchanged (every engine against every file in `tests/fixtures/`), and record that no fixture outcome changed.
- [ ] 7.2 No dependency is added: verify `package.json`'s `dependencies` and `devDependencies` and `LICENSES.md` are unchanged.
- [ ] 7.3 Take screenshots at 360px and 1280px, in light and dark mode, of the published build's home page, the "Organise pages", "Make smaller and fix", "Convert to PDF", "Convert from PDF" and "Edit and sign" hub pages, `/privacy`, `/compress-pdf` (related tools), Merge PDF's damaged notice, and `/repair-pdf` showing the 404 page, and check each against "Banned patterns" in `SPEC.md`. Verify the images are attached to the pull request.
- [ ] 7.4 Add to issue #7, through `gh api` (a comment), the page text review items this change raises: the five groups' launch hub words; the "Make smaller and fix" group name with one launch tool; the damaged notice at launch, with the option of adding "If you have another copy of the file, try that one."; the Privacy draft's site-wide sentence; and the held tools' hand checks, now done under `https://aceparam.github.io/pdfkaro/all/`. Verify the comment's address is in the pull request.

## 8. CLAUDE.md

Apply these edits exactly. Verify with `git diff CLAUDE.md` that only these lines change. Do not edit `.claude/skills/` or `.claude/agents/` (design, "The agent decides and ships").

- [ ] 8.1 In "Where the project stands", replace the paragraph that begins "**Every Phase 1 tool is now built. The Phase 1 gate is not passed:**" with:

  ```markdown
  **Every Phase 1 tool is now built. The Phase 1 gate is not passed:** it still needs every Phase 1 tool to pass "Definition of done" (the hand checks, including those on the multilingual test file (entry 25), and page text reviews in issue #7) and the owner's About page. The Phase 1 search work (entry 22) and the Privacy page draft (entry 23, waiting for the owner's approval, still `noindex`) are merged, and the uniform-requests change (entry 24) is merged, so every Phase 1 item the agent can do is done. **Launch ships the Phase 1 tools only** (owner, 11 Dec 2026, `hold-phase-2-tools`): every Phase 2 tool built so far is held back from the published build and kept in the repository. The three before-launch questions of `add-search-basics` (PR #32) are settled as built by the owner's "Accept all the defaults" of 11 Dec 2026: the hub addresses `/organise-pages`, `/make-smaller-and-fix`, `/convert-to-pdf`, `/convert-from-pdf`, `/edit-and-sign`, `/protect` (later `/read-and-check`), fixed once launched; unwritten footer pages stay out of the sitemap with `noindex`; and "Read and check" gets no hub page until its first tool. The sitemap and hub items of "Definition of done, The site" are judged on the published build by `check:seo`. Lighthouse, the speed targets and a full banned-pattern pass are also launch items. Owner launch steps: set `SITE_ORIGIN` for the domain; register in Search Console and Bing and submit the sitemap, verifying without Google Analytics or Tag Manager; run the Rich Results Test; check link previews.
  ```

- [ ] 8.2 Replace the paragraph that begins "**Phase 2 has started** before the Phase 1 gate" with:

  ```markdown
  **Phase 2 has started** before the Phase 1 gate, by the owner's decision of 23 Nov 2026 (owner decisions below). Its tools are built in catalogue order, browser tools first; a server tool waits for the owner's server host and budget decision. **Since 11 Dec 2026 every Phase 2 tool is held back from the first version** (`held: true` in its registry entry, `hold-phase-2-tools`): it has no page, listing, link or sitemap entry in the published build (the preview's launch address), is built, linked and tested only in the full test build (`npm run build:all`, published on the preview under `/pdfkaro/all/`), and is released later, at the owner's word, by deleting that line. Built so far:
  ```

- [ ] 8.3 In "Owner decisions since the last SPEC.md export", insert after the bullet "**The 110 MB reading order (11 Dec 2026).**" and before "**React, not Preact (10 Nov 2026).**":

  ```markdown
  - **Hold back Phase 2 tools for the first version (11 Dec 2026).** The owner said: "Accept all the defaults and hold back Phase 2 tools". The first version (launch) ships only the Phase 1 tools. The Phase 2 tools already built (Crop PDF, Resize pages to A4 or Letter, Compress to a target size, Grayscale PDF, Repair PDF, Flatten PDF, WebP and TIFF to PDF, PDF to text, Extract images, Fill a form and Edit PDF) keep their code, tests, page text and registry entries, marked `held: true`: the published build has no page for them and lists or links them nowhere (so no damaged notice links to Repair PDF, a departure from `SPEC.md`'s "Damaged file" row, and the hub and Privacy words describe the Phase 1 tools only), and CI builds and tests them in a full test build, which the preview shows under `/pdfkaro/all/`. A tool built during the hold is held too. Releasing one is deleting its `held: true` line, at the owner's word. This narrows the 23 Nov 2026 decision: Phase 2 tools may still be built before the Phase 1 gate, but they do not ship at launch (`hold-phase-2-tools`).
  - **Every waiting question answered with its default (11 Dec 2026).** In the same words, every question under "Questions waiting for the owner" that stated a default, or whose current build was the plain default, is answered by that default: what is built stays as built. This covers the defaults listed by each change (Crop PDF to the early listing estimate), the Privacy draft's sub-questions, the uniform-requests questions and the three before-launch questions of `add-search-basics`; the defaults about held tools apply when each is released. Only the questions no default settles stay listed below. The design of `hold-phase-2-tools` lists each question and what it became.
  - **The preview shows both builds (11 Dec 2026).** Asked what the public preview shows once Phase 2 tools are held, the owner chose "Both": the launch build at the usual preview address, `https://aceparam.github.io/pdfkaro/`, and the full build, every tool, at `https://aceparam.github.io/pdfkaro/all/`, both with `noindex`, so the hand checks of held tools in issue #7 stay possible. Those checks happen under `/pdfkaro/all/` (`hold-phase-2-tools`).
  - **The agent decides and ships (11 Dec 2026).** The owner said: "for my Claude sessions that are running if Claude asks anything take decision ur self and get things shipped". Where the agent would ask the owner, it makes the call itself, records the choice and why in CLAUDE.md (or the change's design), and carries on. Left to the owner: making the repo public and choosing its licence; buying or setting up a domain or anything else that costs money; anything outside the repo that cannot be undone. These are listed at the end of the agent's reports instead of pausing work.
  ```

- [ ] 8.4 Replace the whole "Questions waiting for the owner" section, from its heading up to (not including) "## Commands", with:

  ```markdown
  ## Questions waiting for the owner

  Every other question that was listed here was answered with its default, or as built, by the owner's "Accept all the defaults" of 11 Dec 2026 (owner decisions above). The owner's page text review and hand checks in issue #7 still stand: they are checks a tool must pass, not questions. Under "The agent decides and ships", the agent decides any of these that work needs answered first, and records it, except the licence and public repo, and hosting or a domain, which stay the owner's.

  - **The Privacy page draft** (`add-privacy-draft`, PR #33, issue #7). Approve or correct its words; it stays `noindex` and out of the sitemap until approved. Since `hold-phase-2-tools` the published build's draft describes the Phase 1 tools only; the paragraphs about held tools show only in the full test build and return with each tool. Its sub-questions took their defaults on 11 Dec 2026: no "No error reports are sent anywhere." sentence, the longer password-manager wording, nothing on analytics, adverts, donations or a contact beyond what it says, and the uniform-requests sentences kept. Whether it names GitHub Pages as the host follows the hosting question below. Its uniform-requests paragraphs are not to be approved before the Firefox/Safari check in issue #7.
  - **Licence.** `SPEC.md` gives defaults (AGPL-3.0, source public), but the AGPL default rested on Ghostscript, which the owner dropped on 13 Nov 2026, and the Source code default would make the repo public, which is the owner's to decide and hard to undo. The repo's licence, and whether it is public, stay the owner's ("Source code" in Open decisions). Add no `LICENSE` file until then.
  - **Hosting for launch: GitHub Pages or elsewhere?** Hosting on GitHub Pages means GitHub serves every page and logs each visitor's IP address, and the address shows the owner's account name. The Privacy page will have to say so if the site launches there. Also, GitHub Pages sends no headers, so the Content Security Policy stays a meta tag with no `frame-ancestors` (any site may frame a page) and no violation reports, and `'self'` covers every Pages site on the `aceparam.github.io` origin (`add-content-security-policy`).
  - **Working doc.** Please update the working doc's "Look and feel", "What to build" Layout and colour rows (background, text, lines and borders) to the Tool workspace look of 4 Dec 2026, and change "Preact islands" to React, so the next export of `SPEC.md` matches the site and the code.
  - **The ux-designer agent's wording.** `.claude/agents/ux-designer.md` still names the 44rem column and the old colours. Agent files are not changed without the owner: update it to the Tool workspace look?
  - **Held tools' engine files in the published build** (`hold-phase-2-tools`, default applied): kept as files no page links or fetches, so the Phase 1 pages' requests and weights do not change now or on a release; leaving them out would change files the Phase 1 pages fetch.

  ```

- [ ] 8.5 In "How the code is laid out", replace "- `src/tools/registry.ts` is the one place a tool is declared. `catalogue.ts` beside it is a type only." with:

  ```markdown
  - `src/tools/registry.ts` is the one place a tool is declared. `catalogue.ts` beside it is a type only. An entry marked `held: true` is published only by the full test build; `src/tools/published.ts` gives the page files the tools a build publishes, by one rule (`toolsInBuild` in `queries.ts`), and a group's `launchWords` show on its hub page while any of its tools is held.
  ```

- [ ] 8.6 In "Rules", add after "- Build tools in catalogue order within a phase.":

  ```markdown
  - While launch ships the Phase 1 tools only (owner, 11 Dec 2026), a tool of a later phase is declared with `held: true` until the owner asks for it to be released.
  ```

- [ ] 8.7 In "Commands", add after "- `npm run build` builds the static site into `dist/`.":

  ```markdown
  - `npm run build:all` builds every declared tool, held ones included, into `dist-all/` (`PDFKARO_ALL_TOOLS=1`), for CI's checks and end-to-end tests of held tools. Run it after the other builds, never beside them or a running e2e server. The published build never sets it; the preview workflow builds it a second time under `SITE_BASE=/pdfkaro/all` and publishes it under `all/`.
  ```

  and replace the `npm run e2e` line with:

  ```markdown
  - `npm run e2e` runs the end-to-end tests (Playwright) against the built site, at 360px and 1280px. Run it after a build, and add `-- --trace off` unless a trace is wanted. Tests of held tools are tagged `@held` from the registry and run in the `all-*` projects against `dist-all/`, which run only where it is built (always in CI).
  ```

- [ ] 8.8 In "How work flows", replace step 2's last sentence "If an agent says the change is blocked on the owner, stop and ask." with:

  ```markdown
  If an agent says the change is blocked on the owner, decide it yourself, record the choice and why in the change's design (and in CLAUDE.md when it is lasting), and continue (owner, 11 Dec 2026, "The agent decides and ships"); only making the repo public or choosing its licence, a domain or anything that costs money, and anything outside the repo that cannot be undone wait for the owner, listed at the end of the report instead of pausing work. Where `.claude/skills/review-panel/SKILL.md` or an agent file still says to stop and ask, this rule governs.
  ```

- [ ] 8.9 In "Rules", replace "- Anything under "Open decisions" in `SPEC.md` belongs to the owner. Use the assumed default from that table, and ask before going beyond it." with:

  ```markdown
  - Anything under "Open decisions" in `SPEC.md` belongs to the owner. Use the assumed default from that table. Where work needs more than the default, decide, record and continue (owner, 11 Dec 2026), except the licence and making the repo public, a domain or anything that costs money, and anything outside the repo that cannot be undone, which wait for the owner and are listed at the end of the report.
  ```

## 9. Review

- [ ] 9.1 Run `npm run lint`, `npm run check`, `npm test`, `npm run spec` and the full CI sequence locally. Verify all pass.
- [ ] 9.2 Run the review panel, stage 2 (`.claude/skills/review-panel/SKILL.md`), fix every must-fix finding, and put its verdicts, the figures of 4.4, the test counts of 6.2, the screenshots of 7.3 and the preview addresses of 5.2 in the pull request description with the owner question of design.md, and name there the departure from `SPEC.md`'s "Damaged file" row: holding Repair PDF removes the Repair link from every launch page that takes PDFs, by the owner's "hold back Phase 2 tools". End the report with the items left to the owner (licence and public repo; hosting and a domain). Verify the description follows `.github/pull_request_template.md`.

## Workflow follow-up

- After the pull request is merged, archive the change (`/opsx:archive`) and add its entry to "Where the project stands" in CLAUDE.md as entry 63, as earlier changes did.
- Releasing a held tool later is its own small change: delete its `held: true` line, update its group's launch words if wanted, and run the review panel.
