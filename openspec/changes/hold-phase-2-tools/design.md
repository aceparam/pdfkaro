# Design

## Context

See proposal.md, Why. What the code does today, read on `claude/fervent-curie-3if62o` at 430c349:

- `src/tools/registry.ts` is data only ("Keep every import an `import type` line"), imported straight into Node by `scripts/check-seo.mjs`. Its `tools` array is commented "A tool is published when it has an entry here". Every entry already has `phase: 1 | 2 | 3`; 14 tools are Phase 1 (17 pages) and 11 are Phase 2 (16 pages).
- `src/tools/queries.ts` turns a tool list into everything the site shows: `allPages`, `groupsWithItems`, `hubPages`, `relatedItems` and `nextStepItems` (both through `publishedPages`, which keeps only slugs found in the list given), and `repairLink` (undefined when no entry with id `repair-pdf` is in the list given). None of them reads the registry itself: each takes `tools` as an argument.
- Only four files pass the registry's `tools` to those functions at build time: `src/pages/[slug].astro` (tool pages, hub pages, related links, next steps, the Repair address, JSON-LD), `src/pages/index.astro` (the home list, through `ToolDirectory`'s props), `src/pages/sitemap.xml.ts`, and in Node `scripts/check-seo.mjs`. Components import only types and `filter` from `src/tools/` (lint), and no engine or worker file imports the registry.
- The worker finds engines with `import.meta.glob('../engines/tools/*.ts')`, so which engine files are built does not depend on the registry. Shared chunks (`zlib-*.js`, `decode-*.js`, `content-*.js`, `fields-*.js`, `picture-pages-*.js`, `ccitt-*.js`, `marks-*.js` and the rest) are split by how many engines import them, held engines included.
- A separate test build already exists: `PDFKARO_HARNESS=1` (`npm run build:harness`) is defined as a constant in `astro.config.mjs`, writes `dist-harness/`, is served by Playwright on port 4392 with its own projects, and is built in CI after the published build, never beside it.
- Phase 1 tools name no held tool as a next step; Compress PDF is the only Phase 1 tool naming a held page as a related tool (`compress-pdf-to-200kb`; it keeps five). Five groups' words name held jobs (Organise pages: crop, resize; Make smaller and fix: grey, repaired, flattened, upload limit; Convert to PDF: WebP, TIFF; Convert from PDF: text, pictures inside; Edit and sign: text, rectangles, form). The `add-search-basics` versions of those five groups' words, in git, name only Phase 1 jobs.
- The Privacy draft (`src/pages/privacy.astro`) has about 20 paragraphs or sentences that name held tools, form answers, placed items, whiteout or the Repair link.
- The specs already say "published" in most places (`tool-page` "Once Repair PDF is published"; "A page SHALL link only to related tools that are published"); a few scenarios equate published with "has a registry entry" (`tool-page`, `merge-pdf`, `split-pdf`).

## Goals / Non-Goals

**Goals:**

- One mark per tool and one rule decide what a build publishes; releasing a tool is deleting one line.
- The Phase 1 pages' requests, files and weights stay as they are, apart from the island props that named held tools.
- Every held tool keeps every test it has today, run in CI against a build that publishes it.

**Non-Goals:**

- Removing, moving or renaming any held tool's code, tests, text or fixtures.
- Changing any engine, the worker, the widget or a component.
- Deciding when a held tool is released (the owner's word, each in its own small change).
- The Phase 1 gate's own open items (hand checks, page text review, About page).

## Decisions

### 1. The mark: `held?: true` on the registry entry

Each held entry gets one line, `held: true,` beside `phase: 2,`, with the type documented on `Tool`: "Held back from the published build (owner, 11 Dec 2026, `hold-phase-2-tools`): no page, listing, link or sitemap entry; built and tested only by the full test build. Delete this line to release the tool." The `tools` array's comment becomes "A tool is published when it has an entry here and is not held." The registry stays data only.

*Alternatives.* (a) A rule on the existing `phase` field, "publish phases up to `releasedPhase`", is one constant, but cannot release one tool alone (the owner may want Repair PDF or Compress to a target size first), and `phase` is the catalogue's phase, which a release should not rewrite. (b) A list of held ids in one file is one line to release too, but separates the hold from the declaration it qualifies, which the registry's "one place a tool is declared" rule argues against. (c) Deleting the entries and keeping them on a branch would lose CI coverage and make release a large merge.

### 2. The rule: `toolsInBuild(tools, allTools)` in `queries.ts`, read once in `src/tools/published.ts`

`queries.ts` gains a plain function, `toolsInBuild(tools: Tool[], allTools: boolean): Tool[]`, returning `tools` with held entries left out unless `allTools` is true, in registry order. A new module, `src/tools/published.ts`, is the one place a page file takes the build's tools:

```ts
export const declaredTools = tools;            // every entry, for words that depend on what is held
export const publishedTools = toolsInBuild(tools, import.meta.env.PDFKARO_ALL_TOOLS);
```

The four page files (`[slug].astro`, `index.astro`, `sitemap.xml.ts`, `privacy.astro`) import `publishedTools` (and `declaredTools` where hub words need it) instead of the registry's `tools`. Every list and link then follows from the functions that already take a tool list: `allPages`, `groupsWithItems`, `relatedItems`, `nextStepItems` and `repairLink` need no change of their own. `scripts/check-seo.mjs` works out its expectations with its own code (its stated design), filtering `!tool.held || all` from `process.env.PDFKARO_ALL_TOOLS === '1'`.

`published.ts` is the only route: a `no-restricted-imports` lint rule refuses the value `tools` from `src/tools/registry` in `src/pages/**`, `src/layouts/**` and `src/components/**` (type imports stay allowed), so a page file cannot bypass the rule. Two small plain functions sit beside `toolsInBuild` in `queries.ts`, unit-tested: `showsTool(published, id)` (whether a tool is published in this build) and `joinNames(names)` ("A", "A and B", "A, B and C"), used by the Privacy page.

*Alternative.* Filtering inside `registry.ts` (exporting a filtered `tools`) would put logic and a build setting into the data file Node imports without a build, and would hide held entries from the unit tests that must still check them.

### 3. The setting: `PDFKARO_ALL_TOOLS=1`, a constant like the harness flag

`astro.config.mjs` reads `process.env.PDFKARO_ALL_TOOLS`, refuses any value but unset or `'1'` (as it refuses a bad `SITE_BASE`), defines `import.meta.env.PDFKARO_ALL_TOOLS` as a boolean constant, and with the flag writes to `./dist-all` (as the harness build writes to `./dist-harness`). `src/env.d.ts` declares it; `vitest.config.ts` defines it as `false`. `package.json` gains `"build:all": "PDFKARO_ALL_TOOLS=1 astro build"`. The two flags are separate: the harness build is the published registry plus harness pages. `astro.config.mjs` throws when `PDFKARO_HARNESS` and `PDFKARO_ALL_TOOLS` are both set.

The full build writes its absolute addresses for where it is served. With the flag and no `SITE_ORIGIN`, the default origin is `allToolsOrigin`, `http://localhost:4393`, written once in `src/site.ts` beside `defaultOrigin` (architect, stage 1 round 2); `astro.config.mjs` and `scripts/check-seo.mjs` choose it under `PDFKARO_ALL_TOOLS`, and `playwright.config.ts`'s `ALL_PORT` default is derived from it, the port Playwright serves `dist-all/` on (`ALL_PORT` must equal it, as `E2E_PORT` must equal the published build's origin), so the canonical and `og:url` checks in `site.spec.ts` hold for `@held` pages too. The preview's full build sets `SITE_ORIGIN` to the Pages origin and `SITE_BASE=/pdfkaro/all` (decision 8).

The flag is read only in Astro's build-time frontmatter and in Node scripts; no client bundle reads it, so no shipped file changes with it.

### 4. Held engines stay in `dist/` as unlinked files (owner question 2, default)

The worker's `import.meta.glob` keeps building every engine. So the worker file, every engine file and every shared chunk are byte for byte what the full build has, and what Phase 1 pages fetch after a pick does not change. `check:worker`, `weigh`'s `loadedLater` list and `check:harness` need no new rule. The cost: about 11 engine files and the shared chunks only they use (for example `fields-*.js`, `decode-*.js`, Repair's pre-pass) sit in `dist/`, linked from no page, fetched by no Phase 1 page, at hashed addresses. They are the same reviewed code that ships when a tool is released, and the site's policy (`script-src 'self'`) lets no other origin load them into a page.

*Alternative.* Fold held engines out of the published worker with the flag (as the harness engine is folded). The bundler would then split shared chunks differently (for example `zlib-*.js` and `decode-*.js` have held importers), changing files Phase 1 pages fetch after a pick, the request records in `uniform-requests.spec.ts`, `check:worker`'s chunk rules and every recorded weight, and a release would change Phase 1 files again. Named for the owner, not chosen.

### 5. Hub words: `launchWords` on a group, chosen per build

`Group` gains optional `launchWords?: { title: string; description: string; sentence: string }`, documented as "the hub words while any of this group's tools is held back from the build: they name only what its published tools do". `hubPages(groups, published, declared, base)` uses a group's launch words when any declared tool of the group is not in `published`, else its own words. Five groups get launch words, restored from the `add-search-basics` drafts in git (each named only Phase 1 jobs then):

| Group | Launch title | Launch description | Launch sentence |
| --- | --- | --- | --- |
| Organise pages | Organise PDF pages - PDFkaro | Combine, split, copy out, remove, reorder and turn the pages of a PDF, in your browser. Files stay on your device and are not uploaded. | Tools that combine, split and reorder the pages of a PDF. |
| Make smaller and fix | Make a PDF smaller - PDFkaro | Make a PDF file smaller by shrinking its pictures, in your browser. The file stays on your device and is not uploaded. | A tool that makes a PDF file smaller. |
| Convert to PDF | Convert pictures to PDF - PDFkaro | Turn JPG and PNG pictures into one PDF, in your browser. The pictures stay on your device and are not uploaded. | Tools that turn JPG and PNG pictures into a PDF. |
| Convert from PDF | Convert a PDF to pictures - PDFkaro | Turn each page of a PDF into a JPG or PNG picture, in your browser. The file stays on your device and is not uploaded. | Tools that turn the pages of a PDF into JPG or PNG pictures. |
| Edit and sign | Edit and sign a PDF - PDFkaro | Add page numbers, a watermark or a signature to a PDF, in your browser. The file stays on your device and is not uploaded. | Tools that add page numbers, a watermark or a signature to a PDF. |

The `add-search-basics` sentence for "Make smaller and fix" was "Tools that make a PDF file smaller."; with one launch tool it becomes "A tool that makes a PDF file smaller." (UX, stage 1), and the group's name, whose "and fix" names no launch tool, goes to the owner's page text review (issue #7) with the launch words. Launch words are required only for a group with at least one held and at least one published tool in the published build (a group whose tools are all held has no hub page at all); Protect and Read and check have no held tool and get none. Each launch title must differ from every tool page title and every other hub's title in both builds (checked: "Convert a PDF to pictures - PDFkaro" is no tool page's title). All five claim the device, as their groups already declare. They are drafts for the owner's page text review (issue #7), as the hub words already are.

A tool released alone in a group that still has held tools keeps the group's launch words, which stay true though they do not name it; its release change may update the launch words, as the existing rule asks of a tool joining a hub, but nothing breaks if it does not. When a group's last held tool is released, its own words show with no edit.

*Alternatives.* (a) Rewrite each group's words to the launch set now, and have each release restore them: true, but a release is then more than one line. (b) Words built from the published tools' names: plainer to keep in step, but loses the hand-edited sentences `SPEC.md` asks for.

### 6. The Repair link

No code change: `repairLink(publishedTools, tool, base)` already returns undefined when Repair PDF is not in the list, and the widget then shows the damaged notice as before `add-repair-pdf` (the notice's words, button and status announcement are unchanged; only the sentence and link after the button go). The specs that equated "published" with "has a registry entry" are modified (`tool-page` "Damaged file state" and the page-tree damaged notice; the `merge-pdf` and `split-pdf` "Repair PDF is not published" scenarios), and a new `tool-registry` requirement defines published per build for every other place a spec says it, such as `tool-engines`' page-tree scenarios "damaged, with the link to Repair PDF", which describe the reading outcome and are read through that definition rather than rewritten.

**A departure from `SPEC.md`, named.** `SPEC.md` "States every tool handles" gives the damaged file "a link that opens the file in Repair PDF". With Repair PDF held, every launch page that takes PDFs (14 of the 17; the three picture pages never had the link) loses the Repair link and shows the damaged notice as it shipped through Phase 0 and Phase 1: the heading naming the file and the button to carry on without it, with no "what next". This follows the owner's "hold back Phase 2 tools". The plainer option is taken: no new words now; the owner's page text review in issue #7 gains the option of adding "If you have another copy of the file, try that one." to the damaged notice's advice. The pull request names the departure.

### 7. The Privacy draft follows the build

`privacy.astro` imports `publishedTools` and wraps each paragraph, sentence or phrase about a held tool in a condition on that tool's id (`shows('crop-pdf') && …`). Lists inside one sentence are built from the published tools' registry names with one small joiner ("A, B and C"), so the next-steps sentence reads "On Compress PDF and Remove a password, a job gives a new file only when …" in the published build and its current form in the full build. The "In short" list's "form answer" and "or where you place things on a page" show only where Fill a form and Edit PDF are published. Paragraphs left in the launch draft: what happens to a file (without the Repair and compress-to-target sentences), the kept-details paragraph, PDF to JPG and PNG and Image to PDF details, how long the page holds a file (without Edit PDF's preview paragraph and with "or one page large to place things on it" only where Edit PDF is published), both password sections, Watermark and Sign PDF's text, drawings and pictures, scripts, the browser, the policy, who serves the site, the uniform-requests paragraph and the next-steps paragraph. Each held paragraph returns with its tool.

Also conditional: "a text file" in the next-steps paragraph ("No link is shown for a zip, a text file or a job that gave no new file") shows only where PDF to text is published.

The in-sentence lists keep today's order in the full build: each is a fixed list of tool ids, in the order the sentence has today, filtered by `showsTool` (not registry order).

**A site-wide sentence for the launch draft (privacy, stage 1).** Today the fact that starting a job tells GitHub the file was not turned away is said only on held tools' paragraphs (Flatten PDF, Fill a form, WebP and TIFF to PDF). It is true of every tool: a file that cannot be used when chosen starts no job. The draft gains one sentence under "Who serves the site", shown in both builds: "On every tool page, a file that cannot be used when you choose it starts no job, so when a job's programs are fetched, GitHub can tell that your file was not turned away. Nothing of the file's contents, name or size goes with them." This takes the default of `add-heic-webp-tiff-to-pdf` question 11 ("one site-wide Privacy sentence"), answered by "Accept all the defaults"; the held tools' own sentences stay in the full build. Its claim: the widget starts no job for a file read as damaged, unsupported, too large or waiting for its password, and `uniform-requests.spec.ts` shows job requests come only after the main button.

**Guards judge each build's rendered text.** Of the two ways stage 1 offered, the Astro container is chosen: the page's body moves into `src/components/PrivacyDraft/PrivacyDraft.astro` (no script; `privacy.astro` renders it with `publishedTools`), and `tests/unit/privacy-page.test.ts` renders it in Vitest with Astro's container API twice, with `toolsInBuild(tools, false)` and with `toolsInBuild(tools, true)`, and runs every guard on each rendered text against that list. `nextStepsProblem`, `namesProblem` and `pictureSentences` take the build's published tools, never the registry's `tools`; the something-to-change list the guard expects is built by the same rule the page uses (`widget.noSmaller && nextSteps.length > 0 && !ownSentence`), filtered to published tools. One table, `tests/unit/privacy-phrases.ts`, lists per held tool id the phrases that describe it: its names and page names, and held-only features (Fill a form: "form answer", "field names"; Edit PDF: "where you place things", "whiteout", "each item"; Repair PDF: "the program that reads damaged files", "link to Repair PDF"; PDF to text: "a text file"; Compress to a target size: "100 KB, 200 KB, 500 KB"; and so on for each). A guard fails if any phrase of an unpublished tool appears in a build's text, and if the full build's text lacks any. If the container cannot render the component in Vitest, the fallback is the same guard functions run on the built `dist/privacy.html` and `dist-all/privacy.html` in CI after both builds (`npm run check:privacy`); either way the guards read what each build ships. The claim tables of earlier changes stay true: no sentence changes words in the full build.

### 8. CI and the preview: a full build after the published and harness builds, published at `/pdfkaro/all/`

`.github/workflows/ci.yml`, after "Harness build": `npm run build:all`, then `node scripts/page-weight.mjs dist-all`, `node scripts/check-worker.mjs dist-all`, `npm run check:csp -- dist-all`, `PDFKARO_ALL_TOOLS=1 npm run check:seo -- dist-all`, `npm run check:harness -- dist-all`. `page-weight.mjs` and `check-worker.mjs` take an optional folder argument (default `dist`), as `check-csp`, `check-seo` and `check-harness` already do. `check:base` runs on both: as today on the published build, and with the flag on the full build under a nested base (`SITE_BASE=/pdfkaro/all`, its own folder `dist-base-all/`). The cost is small: the build and its checks take about 25 to 30 s; the real cost is the end-to-end job, which gains a third server and the `all-*` projects (the same tests, moved, plus a few site tests).

**The preview shows both (owner, 11 Dec 2026, "Both").** `pages.yml`'s build job: `npm run build` with `SITE_BASE=/pdfkaro` into `dist/`; then `npm run build:all` with `SITE_BASE=/pdfkaro/all` and the same Pages `SITE_ORIGIN` into `dist-all/`; then `check:seo` (no flag) and `check:harness` on `dist/`, and `PDFKARO_ALL_TOOLS=1 check:seo`, `check:csp` and `check:harness` on `dist-all/`, all before any copy; then `cp -r dist-all dist/all` as the last step before upload. The checks run before the copy because `dist/all/` would otherwise look like extra pages to the launch checks. Every step that reads `dist-all/` carries a step-level `SITE_BASE: /${{ github.event.repository.name }}/all`, so the checks that compare addresses with the base (`check:seo`, `check:harness`, `check:csp`) judge the full build under the base it was built for (architect, stage 1 round 2). What this gives:

- The launch build at `https://aceparam.github.io/pdfkaro/`, and every tool at `https://aceparam.github.io/pdfkaro/all/`, so the issue #7 hand checks of held tools stay possible. Cost, named: those hand checks happen under `/pdfkaro/all/`, whose pages differ from a release's only in their base path and in what they list.
- Every page under `/pdfkaro/all/` carries `noindex`, because `Base.astro` writes it on every page not built at the site's root (`!atRoot`); `check:seo` requires it for a sub-path build.
- The launch `sitemap.xml` lists no `/all/` address: it is built from the launch set under `/pdfkaro`; `dist-all`'s own `sitemap.xml` and `robots.txt` sit under `/pdfkaro/all/`, where no crawler reads a `robots.txt`, and its pages carry `noindex` anyway. A new search check (task 4.1) fails if the launch sitemap names an address under `/all/`.
- The Content Security Policy: `'self'` is the origin, `https://aceparam.github.io`, so it covers `/pdfkaro/all/_astro/` as it covers `/pdfkaro/_astro/`; the meta tag and its hashes are per page, and `check:csp` checks `dist-all/`. The worker start (`workerFromBlob` in `src/workers/start-worker.ts`) refuses only another origin and imports an absolute address built from `import.meta.url`, so a nested base changes nothing; `check:base` on the nested build checks that no link, stylesheet or script breaks there, and runs its policy check too.
- The two builds share no file: `/pdfkaro/all/_astro/` holds its own copy of each chunk. The artifact roughly doubles, within Pages' limits.
- A missing address under `/pdfkaro/all/` is answered by GitHub Pages with the root `404.html`, the launch build's 404 page, since Pages serves only the site root's `404.html`; `dist-all`'s own `404.html` is reached only at `/pdfkaro/all/404`.

### 9. End-to-end tests split by build, by tags derived from the registry

- `playwright.config.ts` adds, like the harness, a third server for `dist-all/` on `ALL_PORT` (default 4393), started with `PDFKARO_ALL_TOOLS: '1'` so `astro preview` serves `dist-all/`, and projects `all-phone` (`grep: /@held/`, `grepInvert: /@desktop/`), `all-desktop`, `all-performance` (and `all-firefox` with the Firefox project's `testMatch`), each `grep: /@held/`, with `metadata: { build: 'all' }`. The existing phone, desktop, performance and Firefox projects add `@held` to their `grepInvert` and carry `metadata: { build: 'published' }`. Timing runs last and alone: `performance` depends on `phone`, `desktop`, `firefox`, `all-phone`, `all-desktop` and `all-firefox`, and `all-performance` depends on `performance`. In CI the full build always exists; elsewhere its projects run only where `dist-all/` is built. Every `dependencies` list is built only from projects present on the machine (`firefox` only where Firefox is installed, `all-*` only where `dist-all/` exists), as `otherEngines` and `harnessProjects` are filtered today, so a missing project never breaks the run (architect, stage 1 round 2).
- `tests/e2e/pages.ts` gains `buildFolder(testInfo)` (`dist` or `dist-all`, from the project's metadata), passed to every helper that reads built files: `startHostLog`, `builtFiles`, `assetsOf`/`built` in `tool-files.ts`, and `builtPaths`. `extract-images.spec.ts`'s hand-built `../../dist/_astro` path uses it too.
- `tests/e2e/pages.ts` gains `heldTag(toolId)`, giving `{ tag: '@held' }` for a held tool and `{}` otherwise, read from the registry, so releasing a tool moves its tests to the published build with no test edit. Each held tool's spec puts its tests in one `test.describe` with its tool's tag; each per-page test in the shared specs (`uniform-requests`, `no-upload`, `csp`, `thumbnails`, `page-tree`, `listing-estimate`, `thumbnail-cap`, `performance`, `site`) takes its page's tool's tag. Site-level tests that compare whole lists (home, hubs, sitemap) derive what they expect from `toolsInBuild` for the project's build, never from fixed counts.
- The Repair link helper (`tests/e2e/repair-link.ts`) checks, by the project's build and the registry, that the link is shown where Repair PDF is published and absent otherwise; Phase 1 specs keep calling it. Merge PDF's handover test ("nothing of the file goes with the link") takes Repair PDF's tag, so it runs where Repair PDF is published.
- New tests: in the published build, `/repair-pdf` and each held address give the 404 page, home, hubs and sitemap list the pages of `toolsInBuild(tools, false)` (today 17), the launch Privacy page names no held tool (judged by the per-held-tool phrase table, `tests/unit/privacy-phrases.ts`); in the full build (tagged `@held`), home, hubs and sitemap list the pages of `toolsInBuild(tools, true)` (today 33), never pinned counts, Merge PDF's damaged notice shows the Repair link, and `/privacy` shows every paragraph.
- No test is skipped: each runs in exactly one build's projects.

### 10. Unit tests

Unit tests keep importing every declared tool: engines, fixtures, words and per-tool rules are checked for held tools as before. New or changed: `registry.test.ts` (one fixed guard, no Phase 1 tool is held; no page slug is `all`, so a page never collides with the preview's `/all/` folder; every group with at least one held and one published tool has launch words; launch words meet the hub rules and the device rule; titles unique across both builds; a PDF page's next steps include at least one tool published in the published build), `queries.test.ts` (`toolsInBuild` both ways; `hubPages` with launch words and own words; `repairLink` undefined with Repair held; a copy of a held entry with the mark removed is published with no other edit), `seo.test.ts` (the sitemap paths derived from `toolsInBuild` for each build; today 24 and 40), `check-seo.test.ts` (a held page, link or sitemap entry in a no-flag build fails; the full build passes with the flag), `privacy-page.test.ts` (decision 7), and tests of `showsTool` and `joinNames`. No test pins the held set, so a release edits one line of code (and the `tool-registry` scenario that records today's set). `page-text-length.test.ts` (from `fix-launch-audit`, if merged first) keeps checking every declared page's text.

### 11. Page weight and requests on Phase 1 pages

Expected, to be measured in the build: the `_astro/` folder of the published build has the same files with the same bytes as today's (decision 4; no page-specific chunk belongs to a held page, since every tool page uses the same island). Phase 1 tool pages' HTML loses the Repair address from each PDF tool's island props (about 40 bytes), Compress PDF one related link, and the home page the held items from `ToolDirectory`'s props; every page is the same size or smaller by `npm run weigh`. Requests before and after a pick on every Phase 1 page are unchanged (`uniform-requests.spec.ts` runs them against the published build). Any other difference found is named in the pull request.

### 12. Threats considered

This change handles no file. Considered: (a) a held page reaching the launch address by a mis-set flag, closed by `astro.config.mjs` refusing odd values and both flags together, and `check:seo` with no flag failing on any held page, run on the preview's launch build before the copy and upload (held pages are public by design under `/pdfkaro/all/`, with `noindex`); (b) held engine files in `dist/` (decision 4): the same reviewed code that ships on release, fetched by no page, loadable by no other origin under the policy; (c) a released tool shipping untested on the published build, closed because its tests move with its tag; (d) the 16 held addresses were public on the preview with `noindex`; at the launch address they now answer with the 404 page, and they live on under `/pdfkaro/all/`; none was ever in a launch sitemap, so "A published URL never changes" is not broken; (e) the Privacy draft saying less than the full build does, by design: the launch draft must describe only what launch ships.

## The waiting questions (owner, 11 Dec 2026, "Accept all the defaults")

One rule for every row: a question is settled by its stated default, or else by what is built; it is kept only when its answer needs an action only the owner can take (outside the repo, or in files agents may not change on their own word), or a decision `SPEC.md` reserves to the owner whose default would be hard to undo or cost money. Each question under CLAUDE.md "Questions waiting for the owner" before this change, in its order there, and what it becomes:

| # | Question | Becomes |
| --- | --- | --- |
| 1 | Tagged fields, notes and links of left-out pages | Settled as built: tags kept whole, the pages say so |
| 2 | Tagged reading order after Reorder pages | Settled as built: tags keep the old order, the page says so |
| 3 | Waiting main buttons | Settled as built: kept as they are |
| 4 | Signed files | Settled as built: saying so is enough |
| 5 | Redoing a signature | Settled as built: no "Go back to your file" on Sign PDF's result for now |
| 6 | Signature font | Settled as built: Times Italic |
| 7 | Tagging the signature | Settled as built: not tagged |
| 8 | Large signature pictures at job time | Settled: keep the stop (default) |
| 9 | Password characters | Settled as built: printable ASCII |
| 10 | Shortest password | Settled as built: one character |
| 11 | Password manager and the note | Settled as built: `autocomplete="new-password"`, the long note, the file-password words as they are |
| 12 | Typed twice | Settled as built: two hidden fields; "listed" |
| 13 | Protect drops old restrictions | Settled as built: dropped, the page says so |
| 14 | Where the short-password warning goes | Settled as built: hint and text below the tool |
| 15 | Social image and tagline | Settled: keep for now (default); the tagline guard still stops the first server tool |
| 16 | Hub link words | Settled as built: "All tools in <group>" |
| 17 | Home group headings as links | Settled as built: plain headings |
| 18 | The Privacy page draft | **Kept**: approval is the owner's own judgement of words. Its sub-questions take their defaults (no error-report sentence, longer password wording, nothing on donations or contact); naming GitHub Pages follows question 60 |
| 19 | Uniform requests, three questions | Settled: all yes (default) |
| 20–28 | Crop PDF, Resize pages, Compress to a target size, Grayscale PDF, Repair PDF, Flatten PDF, WebP and TIFF to PDF, PDF to text, Extract images defaults | Settled: each default (keep / accept / yes); they apply when each held tool is released |
| 29 | Files already downloaded and the zlib fix | Settled: no agent text on Changes; yes / accept / accept |
| 30–35 | Fill a form defaults, Flatten full-name bound, box drawing, thumbnail cap, font lookup, field drawing reads | Settled: each default; the thumbnail cap's apply to Phase 1 pages now |
| 36–39 | Drag-and-place, item kinds and words, Edit PDF defaults, item pictures | Settled: each default (the 3.0 KB, 981 B and 2.5 KB after a pick on every tool stay accepted) |
| 40 | Next steps | Settled: as drafted |
| 41 | Page-tree check | Settled: accept / keep / as drafted |
| 42 | Sign PDF picture budget | Settled: as drafted (the words stay in the page text review) |
| 43 | Early listing estimate | Settled: yes / accept / keep / accept |
| 44 | Image to PDF page size and margin | Settled as built: A4, no margin, no options |
| 45 | Picture details | Settled as built: none copied |
| 46 | Image to PDF's group | Settled as built: Convert to PDF |
| 47 | Very large PNGs | Settled as built: a notice, not a refusal |
| 48 | Compress PDF keeps passwords | Settled as built: kept |
| 49 | Grey scans as colour JPGs | Settled as built |
| 50 | Shared pieces in tool pull requests | Settled as the practice has stood since entry 10: a shared piece in its own change first where it can be, small riders named |
| 51 | Character maps for PDF to JPG and PNG | Settled: keep the fixed set and say so (default) |
| 52 | Resolution and page choice for PDF to JPG and PNG | Settled as built: 150 ppi, every page |
| 53 | The 1 GB stop | Settled: keep |
| 54 | Licence | **Kept**: `SPEC.md` gives defaults (AGPL-3.0, source public), but the AGPL default rested on Ghostscript, which the owner dropped on 13 Nov 2026, and the Source code default would make the repo public, which is the owner's to decide and hard to undo |
| 55 | Working doc's Look and feel | **Kept**, merged with 58: an action only the owner can take (the working doc is outside the repo) |
| 56 | The ux-designer agent's wording | Settled by the owner on 11 Dec 2026 (787d552): the agent file names the Tool workspace look |
| 57 | Social image background | Settled by the owner on 11 Dec 2026 (787d552): remade on `#f4f5f7` |
| 58 | Working doc ("Preact islands") | **Kept**, merged with 55 |
| 59 | Which pushes publish to the preview | Settled as built: every push to `main` or a `claude/` branch that passes the checks publishes |
| 60 | Pages for previews only, or for launch too? | **Kept**, as "Hosting for launch": a launch host and domain can cost money and are the owner's ("The agent decides and ships" leaves them to the owner) |

Row 18 is kept under the same rule: the Privacy page speaks for the person who runs the site, and its spec makes approval the owner's word (`privacy`, "The Privacy draft is marked and kept from search engines").

The page text review and hand checks in issue #7 are checks a tool must pass ("Definition of done"), not questions, and stay. The three before-launch questions of `add-search-basics` are settled as built (proposal). Questions that still read as owner questions in archived changes' designs are answered by the same decision.

## Owner questions (this change)

1. **What does the public preview show? Answered by the owner on 11 Dec 2026: "Both".** The launch build stays at the usual preview address, `https://aceparam.github.io/pdfkaro/`, and the full build (every tool) is published at `https://aceparam.github.io/pdfkaro/all/`, so the issue #7 hand checks of held tools stay possible (decision 8). Cost: those hand checks happen under `/pdfkaro/all/`; one more build in the preview workflow; the artifact about doubles. Recorded as an owner decision in CLAUDE.md (task 8.3).
2. **Held engines in the published build.** Default, applied: they stay as unlinked files (decision 4), so Phase 1 pages' requests and weights do not change now or on release. Alternative: fold them out, re-measuring every Phase 1 page and changing its files again at each release. Listed in CLAUDE.md as its own one-line question.

## The agent decides and ships (owner, 11 Dec 2026)

The owner also said, for running Claude sessions: "if Claude asks anything take decision ur self and get things shipped". Task 8.3 records it as an owner decision, and tasks 8.8 and 8.9 change CLAUDE.md's "How work flows" step 2 and the Open decisions rule so "blocked on the owner" means decide, record and continue, except for the three kinds the owner kept (making the repo public and its licence; a domain or anything that costs money; anything outside the repo that cannot be undone), which are listed at the end of the agent's reports instead of pausing work. `.claude/skills/review-panel/SKILL.md` and the agent files under `.claude/agents/` still say to stop and ask the owner; they are not edited (agent and skill files change only on the owner's word), and this CLAUDE.md decision governs where they differ. The kept questions in CLAUDE.md stay listed: the licence and hosting are the owner's under that decision; the others are reminders the agent may decide, and record, when work needs an answer first.

## Risks / Trade-offs

- [The end-to-end split drops a test by mistake] → each project's grep is the inverse of the other's on one tag, a test lists which projects ran each spec file, and the pull request compares the total test count with `main` (every test present once, plus the new site tests).
- [CI time] → one more Astro build and its checks, about 25 to 30 s, plus `check:base` on the nested build; the real cost is the end-to-end job's third server and its `all-*` projects (the same tests, moved, plus a few site tests), measured in the pull request.
- [The preview's two builds in one artifact] → checks run on each build before the copy; the launch sitemap check refuses `/all/` addresses; `/all/` pages carry `noindex`.
- [Two builds share `node_modules/.vite`] → `build:all` runs after the other builds, never beside them, as the harness build does (CLAUDE.md entry 25's lesson).
- [Launch words drift from what a partly released group holds] → they stay true, only incomplete; the release change is reminded by the existing group-words rule.
- [Spec scenarios still read "has a registry entry"] → the new `tool-registry` definition of published covers them; the ones that would contradict it are modified here.
- [Scenario names kept for history] → two modified scenarios keep their names ("The hub rules rest on open owner questions", "The sitemap item rests on an open owner question") because OpenSpec refuses to drop a scenario from a MODIFIED block; their text now says the questions are answered.

## As built: departures and stage 2 fixes

- **Build flags outside `import.meta.env` (stage 2, security).** Decision 3's `import.meta.env.PDFKARO_ALL_TOOLS` could be replaced by Astro's env plugin from a `.env` file, as text, past `astro.config.mjs`'s checks. Both build flags are now Vite defines named `__PDFKARO_ALL_TOOLS__` and `__PDFKARO_HARNESS__` (declared in `src/env.d.ts`), made by `buildFlags(harness, allTools)` in `astro.config.mjs`, which refuses anything but booleans; `tests/unit/build-flags.test.ts` holds them to JSON booleans and refuses any `import.meta.env.PDFKARO_` read under `src/`. `check:worker`'s harness rule reads the new name. Built files are byte-identical to the baseline in both builds.
- **Vitest projects (decision 7).** Rendering `PrivacyDraft.astro` needs Astro's Vite settings, so `vitest.config.ts` holds two projects: `unit` (as before, with the build flags) and `astro` (`vitest.astro.config.ts`, `configFile: false`, the same flag values), which runs `privacy-page.test.ts`. A tool's own Privacy guards are registered only in a build that publishes the tool, so none is reported as skipped.
- **Lint (decision 2, stage 2, architect).** The rule also matches `**/tools/registry.*`, and a `no-restricted-syntax` selector refuses `import()` of the registry in pages and layouts; `PrivacyDraft` may import `src/tools/queries.ts`.
- **End-to-end (decision 9).** The 11 held specs are wrapped in one tagged `describe` without re-indenting, so multi-line strings keep their bytes. The title and 44px site tests, and the look-and-rules loop over the full build's home, hubs and Privacy page, also run tagged `@held` against `dist-all/` (stage 2, code), so the full build's own words are checked. Helpers that read built files take the running test's build folder by default (`tests/e2e/build-folder.ts`).
- **Owner questions settled on 11 Dec 2026 (787d552).** The ux-designer agent's wording and the social image (rows 56 and 57) were settled by the owner before this change merged; the kept list in CLAUDE.md drops them.

## Migration Plan

Merging publishes the launch set at the preview's address and every tool under `/pdfkaro/all/` at the next push (owner question 1). Rollback is reverting the change. Releasing a tool later: delete its `held: true` line in its own small change, update its group's launch words if wanted, run the review panel, and the tool's page, links, sitemap entry, Privacy paragraphs and tests follow.
