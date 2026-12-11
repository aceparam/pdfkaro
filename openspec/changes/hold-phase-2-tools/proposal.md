# Proposal

## Why

On 11 Dec 2026 the owner said: "Accept all the defaults and hold back Phase 2 tools". The first version of the site (launch) ships only the Phase 1 tools, as `SPEC.md` "Tool catalogue" first planned ("Seventeen ship at launch"). Eleven Phase 2 browser tools have been built and merged since 23 Nov 2026 (CLAUDE.md entries 26 to 56), and today every one of them is published as soon as it has a registry entry (`src/tools/registry.ts`: "A tool is published when it has an entry here"). Their pages, hub listings, related links, sitemap entries, the Repair link in every PDF tool's damaged notice and their Privacy paragraphs would all go out at launch.

The same instruction answers, with its default, every waiting question under CLAUDE.md "Questions waiting for the owner" that has one. That list has grown to about sixty entries; most are settled by it, and only the questions no default can settle should stay.

## What Changes

### Hold back the Phase 2 tools

- A registry entry gains an optional mark that holds the tool back from the published build. The eleven built Phase 2 tools carry it: Crop PDF, Resize pages to A4 or Letter, Compress to a target size (5 pages), Grayscale PDF, Repair PDF, Flatten PDF, WebP and TIFF to PDF (2 pages), PDF to text, Extract images, Fill a form and Edit PDF (16 pages in all). Bringing one back is deleting that one line.
- One rule, applied at build time, decides which declared tools a build publishes. The published build (`npm run build`, `dist/`) publishes only tools that are not held; a full test build (`PDFKARO_ALL_TOOLS=1`, `npm run build:all`, `dist-all/`) publishes every declared tool. Held tools' code, engines, tests, page text and registry entries stay in the repository and keep being built and tested in CI.
- In the published build a held tool has no page, and appears nowhere: not on the home page, a hub page, the sitemap, another page's related tools or next steps, or in JSON-LD. Its address answers with the 404 page.
- Repair PDF is held, so the damaged notice on every PDF tool returns to its words before `add-repair-pdf` ("<name> is damaged and cannot be read." and the button to carry on), with no Repair sentence or link, as the existing "Repair PDF is not published" scenarios already require.
- A group whose tools are partly held shows its hub words from before its first held tool (the `add-search-basics` drafts, which name only Phase 1 jobs), kept in the registry beside the full words, so nothing on a hub page describes a tool it does not list. When the group has no held tool left in a build, its full words show.
- The Privacy page draft shows its paragraphs and phrases about a tool only in a build that publishes that tool; the launch build's draft describes the 17 launch pages only.
- CI keeps building and checking both: the published build gets every existing check; the full build is built after it and gets the page-weight, worker, policy, search and harness checks, and the end-to-end tests of held pages (each held tool's spec and each held page's runs of the shared specs: uniform requests, no-upload, policy, performance and the others). A new search check and an end-to-end test fail if the published build holds, links to or lists any held page.
- The public preview publishes the published build, so what is checked is what ships (owner question 1 in design.md, default).

### Record "accept all defaults"

- CLAUDE.md gains the owner decisions "Hold back Phase 2 tools for the first version (11 Dec 2026)" and "Every waiting question answered with its default (11 Dec 2026)".
- "Questions waiting for the owner" is rewritten to keep only the questions no default settles: approving the Privacy draft; the licence and whether the repo is public; hosting for launch; the working doc's look-and-feel rows and "Preact islands"; `.claude/agents/ux-designer.md`; remaking the social image; which pushes publish the preview; and this change's own preview question.
- The three "Needed from the owner before launch" items of `add-search-basics` are settled as built (hub addresses as listed, unwritten footer pages out of the sitemap with `noindex`, no "Read and check" hub until its first tool), and the Phase 1 status paragraph says so.

### Scope

- **Changed:** `src/tools/registry.ts` (the hold mark on eleven entries, `launchWords` on five groups, comments), `src/tools/queries.ts` (the publishing rule and hub words), `src/tools/published.ts` (new: the one place a page file takes the build's tools), `src/pages/[slug].astro`, `index.astro`, `sitemap.xml.ts`, `privacy.astro`, `astro.config.mjs`, `src/env.d.ts`, `vitest.config.ts`, `package.json` (`build:all`), `playwright.config.ts`, `.github/workflows/ci.yml`, `scripts/check-seo.mjs`, `scripts/page-weight.mjs` and `check-worker.mjs` (a folder argument), tests (unit and e2e), `CLAUDE.md`, and spec deltas.
- **Out of scope:** any engine, worker, widget or component behaviour; deleting any held tool's code; the owner's hand checks and page text review in issue #7; the About page; the Phase 2 server tools; what the Phase 2 gate needs.
- **Processing and requests:** every tool still runs in the browser. No request is added or removed on any Phase 1 page, before or after a pick; the worker and every shared chunk are built as today. Phase 1 pages get slightly smaller (every PDF tool page loses the Repair address from its island's props; Compress PDF loses one related link, to Compress PDF to 200 KB). The held tools' engine files stay in `dist/`, linked from no page and fetched by none (owner question 2).

### `SPEC.md` sections

"Tool catalogue" (Phase column: "Seventeen ship at launch"), "Build phases" (Phase 1, launch), "SEO" (Site-wide: hub pages, sitemap; Every tool page: links), "Tool page anatomy" (part 6, next steps; damaged file), "Privacy, limits and security" (Whole site: the Privacy page matches the code), "Definition of done, The site". Not a tool; no phase or catalogue position.

### Owner decisions and questions touched

- **"Hold back Phase 2 tools" (owner, 11 Dec 2026):** followed. It narrows the 23 Nov 2026 "Phase 2 starts before the Phase 1 gate": Phase 2 tools may still be built, but launch ships only Phase 1.
- **"Accept all the defaults" (owner, 11 Dec 2026):** every waiting question with a stated default, or whose current build is the plain default, is settled by it; the full list and what stays are in design.md.
- **`add-search-basics` questions 1 to 3:** settled as built.
- **New owner questions (design.md):** (1) the public preview shows the launch set (default) or every tool; (2) held engines stay as unlinked files in the published build (default) or are left out of it. Both defaults are applied.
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
- **CI:** one more Astro build (`build:all`, into `dist-all/`, after the published build and the harness build, never beside them) and its checks; the end-to-end run splits by build, with no test dropped.
- **Pages:** 33 tool pages and 6 hub pages today; the published build has 17 tool pages, 6 hub pages and a sitemap of 24 addresses. The 16 held addresses, public on the preview until now with `noindex`, answer with the 404 page there.
- **Docs:** CLAUDE.md (two owner decisions, the status paragraphs, the questions section, the code layout and commands).
