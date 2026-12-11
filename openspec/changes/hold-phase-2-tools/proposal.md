# Proposal

## Why

On 11 Dec 2026 the owner said: "Accept all the defaults and hold back Phase 2 tools". The first version of the site (launch) ships only the Phase 1 tools, as `SPEC.md` "Tool catalogue" first planned ("Seventeen ship at launch"). Eleven Phase 2 browser tools have been built and merged since 23 Nov 2026 (CLAUDE.md entries 26 to 56), and today every one of them is published as soon as it has a registry entry (`src/tools/registry.ts`: "A tool is published when it has an entry here"). Their pages, hub listings, related links, sitemap entries, the Repair link in every PDF tool's damaged notice and their Privacy paragraphs would all go out at launch.

The same instruction answers, with its default, every waiting question under CLAUDE.md "Questions waiting for the owner" that has one. That list has grown to about sixty entries; most are settled by it, and only the questions no default can settle should stay.

## What Changes

### Hold back the Phase 2 tools

- A registry entry gains an optional mark that holds the tool back from the published build. The eleven built Phase 2 tools carry it: Crop PDF, Resize pages to A4 or Letter, Compress to a target size (5 pages), Grayscale PDF, Repair PDF, Flatten PDF, WebP and TIFF to PDF (2 pages), PDF to text, Extract images, Fill a form and Edit PDF (16 pages in all). Bringing one back is deleting that one line.
- One rule, applied at build time, decides which declared tools a build publishes. The published build (`npm run build`, `dist/`) publishes only tools that are not held; a full test build (`PDFKARO_ALL_TOOLS=1`, `npm run build:all`, `dist-all/`) publishes every declared tool. Held tools' code, engines, tests, page text and registry entries stay in the repository and keep being built and tested in CI.
- In the published build a held tool has no page, and appears nowhere: not on the home page, a hub page, the sitemap, another page's related tools or next steps, or in JSON-LD. Its address answers with the 404 page.
- Repair PDF is held, so the damaged notice on every launch page that takes PDFs (14 of the 17) returns to its words before `add-repair-pdf` ("<name> is damaged and cannot be read." and the button to carry on), with no Repair sentence or link, as the existing "Repair PDF is not published" scenarios already require. This departs from `SPEC.md`'s "Damaged file" row ("a link that opens the file in Repair PDF"), by the owner's "hold back Phase 2 tools"; the plainer option is taken, and the owner's page text review (issue #7) gains the option "If you have another copy of the file, try that one."
- A group whose tools are partly held shows its hub words from before its first held tool (the `add-search-basics` drafts, which name only Phase 1 jobs), kept in the registry beside the full words, so nothing on a hub page describes a tool it does not list. When the group has no held tool left in a build, its full words show.
- The Privacy page draft shows its paragraphs and phrases about a tool only in a build that publishes that tool; the launch build's draft describes the 17 launch pages only, and gains one site-wide draft sentence: starting a job tells GitHub the file was not turned away, and nothing of its contents, name or size goes with it. Its guards judge each build's rendered text.
- CI keeps building and checking both: the published build gets every existing check; the full build is built after it and gets the page-weight, worker, policy, search and harness checks, and the end-to-end tests of held pages (each held tool's spec and each held page's runs of the shared specs: uniform requests, no-upload, policy, performance and the others). A new search check and an end-to-end test fail if the published build holds, links to or lists any held page.
- The public preview shows both, by the owner's answer of 11 Dec 2026 ("Both"): the launch build at `/pdfkaro/`, and the full build, every tool, at `/pdfkaro/all/`, with `noindex`, so the issue #7 hand checks of held tools stay possible there.

### Record "accept all defaults"

- CLAUDE.md gains the owner decisions "Hold back Phase 2 tools for the first version", "Every waiting question answered with its default", "The preview shows both builds" and "The agent decides and ships" (all 11 Dec 2026), and "How work flows" and the Open decisions rule say that a question the agent would ask is decided, recorded and carried on, except the three kinds the owner kept.
- "Questions waiting for the owner" is rewritten, by one rule, to keep only the questions no default settles: approving the Privacy draft; the licence and whether the repo is public; hosting for launch; the working doc's look-and-feel rows and "Preact islands"; and this change's question on held engine files (default applied). The ux-designer agent's wording and the social image were settled by the owner on 11 Dec 2026 (787d552); which pushes publish the preview is settled as built.
- The three "Needed from the owner before launch" items of `add-search-basics` are settled as built (hub addresses as listed, unwritten footer pages out of the sitemap with `noindex`, no "Read and check" hub until its first tool), and the Phase 1 status paragraph says so.

### Scope

- **Changed:** `src/tools/registry.ts` (the hold mark on eleven entries, `launchWords` on five groups, comments), `src/tools/queries.ts` (the publishing rule and hub words), `src/tools/published.ts` (new: the one place a page file takes the build's tools), `src/pages/[slug].astro`, `index.astro`, `sitemap.xml.ts`, `privacy.astro`, `astro.config.mjs`, `src/env.d.ts`, `vitest.config.ts`, `package.json` (`build:all`), `playwright.config.ts`, `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, `eslint.config.js`, `src/components/PrivacyDraft/` (new, the Privacy page's body), `scripts/check-seo.mjs`, `scripts/page-weight.mjs` and `check-worker.mjs` (a folder argument), tests (unit and e2e), `CLAUDE.md`, and spec deltas.
- **Out of scope:** any engine, worker, widget or component behaviour; deleting any held tool's code; the owner's hand checks and page text review in issue #7; the About page; the Phase 2 server tools; what the Phase 2 gate needs.
- **Processing and requests:** every tool still runs in the browser. No request is added or removed on any Phase 1 page, before or after a pick; the worker and every shared chunk are built as today. Phase 1 pages get slightly smaller (every PDF tool page loses the Repair address from its island's props; Compress PDF loses one related link, to Compress PDF to 200 KB). The held tools' engine files stay in `dist/`, linked from no page and fetched by none (owner question 2). The preview also serves the full build under `/pdfkaro/all/`, same origin, its own files.

### `SPEC.md` sections

"Tool catalogue" (Phase column: "Seventeen ship at launch"), "Build phases" (Phase 1, launch), "SEO" (Site-wide: hub pages, sitemap; Every tool page: links), "Tool page anatomy" (part 6, next steps; damaged file), "Privacy, limits and security" (Whole site: the Privacy page matches the code), "Definition of done, The site". Not a tool; no phase or catalogue position.

### Owner decisions and questions touched

- **"Hold back Phase 2 tools" (owner, 11 Dec 2026):** followed. It narrows the 23 Nov 2026 "Phase 2 starts before the Phase 1 gate": Phase 2 tools may still be built, but launch ships only Phase 1.
- **"Accept all the defaults" (owner, 11 Dec 2026):** every waiting question with a stated default, or whose current build is the plain default, is settled by it; the full list and what stays are in design.md.
- **`add-search-basics` questions 1 to 3:** settled as built.
- **Repair link departure:** holding Repair PDF removes the Repair link from the damaged notice of every launch page that takes PDFs, a departure from `SPEC.md` "States every tool handles", Damaged file; it follows the owner's "hold back Phase 2 tools" and is named in the pull request.
- **The preview (owner, 11 Dec 2026, "Both"):** launch at `/pdfkaro/`, every tool at `/pdfkaro/all/`; held tools' hand checks happen there.
- **"The agent decides and ships" (owner, 11 Dec 2026):** recorded; `.claude/skills/review-panel/SKILL.md` and agent files still say stop and ask, and are not edited; CLAUDE.md governs.
- **New owner question (design.md):** held engines stay as unlinked files in the published build (default, applied) or are left out of it.
- No Open decision in `SPEC.md` is touched.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-registry`: a declared tool can be held back from the published build; "published" means declared and not held in that build; the hub words of a partly held group; the `add-search-basics` hub questions settled.
- `tool-page`: the damaged notice links to Repair PDF only when Repair PDF is published in the build; the page-tree damaged notice the same.
- `merge-pdf`, `split-pdf`: the "Repair PDF is not published" scenarios name the build, not the registry.
- `privacy`: the Privacy draft names only tools published in its build; the next-steps paragraph and the test of what the host sees follow the build.
- `seo`: the search check refuses a held page in the published build.
- `quality-gates`: held tools keep being built and tested in a full test build; the sitemap question settled; the preview publishes the published build.

## Impact

- **Code:** registry data, one query function, the four page files that read the registry, the build setting in `astro.config.mjs`, the search check and two check scripts' folder argument. No engine, worker, widget or component change.
- **CI:** one more Astro build (`build:all`, into `dist-all/`, after the published build and the harness build, never beside them) and its checks, about 25 to 30 s; the end-to-end run splits by build, with no test dropped, and gains a third server. The preview workflow builds both and uploads the full build under `all/`.
- **Pages:** 33 tool pages and 6 hub pages today; the published build has 17 tool pages, 6 hub pages and a sitemap of 24 addresses. The 16 held addresses answer with the 404 page at the preview's launch address and are served under `/pdfkaro/all/`, with `noindex`.
- **Docs:** CLAUDE.md (two owner decisions, the status paragraphs, the questions section, the code layout and commands).
