# Design

## Context

See proposal.md, "Why" and "Links or a handover". The owner chose "Plain links now" and "Keep, say so" on 7 Dec 2026. What the code holds today:

- **The result.** `src/components/Result/Result.tsx` draws the heading (an `h2` that takes focus), an optional sentence and advice, the file's name and detail, a Download link styled as the main button, the tool's notes, an optional "Go back to your file", and "Start again". `ToolWorkspace` renders it in three places: no new file (`words.noSmaller`), a result measured against a page's target (`words.sizeTarget`), and every other result.
- **The result's type is already known.** `useToolRun` works it out when the job finishes: `named = downloadExtension(extension, output, zipped)`, one of `outputExtensions` (`pdf`, `jpg`, `png`, `txt`) or `zip`. It gives it to `outputType` for the Blob and to `outputName` for the name. It is not kept in `ResultInfo` (`src/widget/state.ts`), which holds name, size, pages, parts and was. A run with one output is never zipped (`zipped = parts > 1`), so Split PDF, PDF to JPG and PNG and Extract images can each give a single file.
- **The model to follow.** The damaged notice's link to Repair PDF (`add-repair-pdf`):
  - `repairLink(tools, tool, base)` in `src/tools/queries.ts` builds a plain address at build time from the registry;
  - `[slug].astro` passes it as `repairHref` to `ToolWidget`, which passes it to `ToolWorkspace`;
  - the link is an ordinary `<a>` in the same tab;
  - `tests/e2e/repair-link.ts` checks it on every PDF tool: origin, path, no query, no fragment, no `target`, at least 44px tall, after the button in page order.
- **Related tools.** Each `Tool` names four to six `related` catalogue slugs. `relatedItems(tools, tool, base, current)` keeps the published ones and never the page being built, and `ToolShell` lists them below the tool.
- **What rules out storage.** Two existing requirements:
  - `privacy`, "No page stores anything in the browser" (`expectNothingStored` on every page);
  - `tool-page`, "Handover between tools".

  On `pagehide`, `useToolRun` calls `clear('all')`, which forgets the files and passwords and revokes the result's `blob:` address. `ToolWidget`'s own `pagehide` listener only drops the listed files and its message.
- **The no-upload watcher and file lists.** `tests/e2e/no-upload.ts` (`watch`, `violations(seen, siteOrigin, secrets, allowedFiles)`) and `tests/e2e/tool-files.ts`: `toolFiles(toolId).all` gives what a tool fetches after a pick; `pageFiles(slug)` gives what a page fetches before one.
- **Harness tools** (`src/harness/tools.ts`) are typed as tools. `src/harness/page.astro` renders them with no related tools and no `repairHref`.

## Goals / Non-Goals

**Goals:**

- Every result that gives one PDF offers up to three next steps, chosen in the registry, as plain links that hold nothing of the file.
- No request, no storage, no script outside the existing island, and no new built file. Page weight stays within the stop points below.
- One rule, tested once, decides which links a result shows.
- One e2e link check serves the Repair link and the next steps.

**Non-Goals:**

- The in-memory handover (`add-tool-handover`). The list of steps is data the result already holds, so a later change can turn each link into a handover without changing the registry or the rule.
- Next steps for a zip (owner, 12 Nov 2026) or for text.
- Changing related tools, hub pages or the text below the tool.

## Decisions

### 1. Plain links now; the handover later (owner, 7 Dec 2026)

The options, each weighed against the existing spec's ban on cookies, local storage, session storage, IndexedDB, `window.name` and the URL:

| Option | Keeps the file in memory? | Cost and risk |
| --- | --- | --- |
| (a) Plain link, same tab, "Download the file first" | No: the visitor chooses the downloaded file again | Small. The same as the Repair link (28 Nov 2026) |
| (b1) Switch tools inside the same document | Yes. The page fetches the next tool's page (a fixed same-origin `GET`), swaps heading, sentence, text below, title, canonical, JSON-LD and the island's props, and changes the address with `history.pushState` | A client-side router on every page: a new script before a pick, Content Security Policy hashes for swapped inline blocks, Back and reload behaviour, focus and announcement on the swap, and search tags |
| (b2) Open the next tool in a new tab that asks its opener for the file by `postMessage` | Yes, across two tabs | A second tab, poor on a phone. The receiving page must accept a file only from its own opener on an origin GitHub Pages shares with every site of the account. The old tab keeps the file |
| `sessionStorage`, IndexedDB, Cache API, `window.name`, a fragment or query | Stored, not in memory | Refused by the spec and by `expectNothingStored` |
| A `blob:` address passed to the next page | No: revoked when the page that made it unloads | Does not work across a same-tab navigation |
| A service worker holding the bytes | Only in a worker the browser may stop at any time | No service worker ships yet, and it is fragile |
| `BroadcastChannel` | Only while both pages are open | Same as (b2) |

The owner chose (a). The departure from `SPEC.md` rule 5 and part 6 is written into `tool-page`, "Handover between tools", as the Repair link's is in "Damaged file state". The in-memory scenarios stay, conditioned on the handover existing, and one scenario says what the result does until then.

### 2. An explicit `nextSteps` list in the registry, not one derived from `related`

`Tool` gains `nextSteps: CatalogueSlug[]`, required and possibly empty, beside `related`. Deriving the list from `related` gives poor answers: Merge PDF's related tools filtered to those taking PDFs are Split, Reorder and Rotate. The design screen gives Compress, Add page numbers and Protect.

Related tools are pages like this one, for search and for a visitor who came to the wrong page. Next steps are what is done with the new file. An explicit list is plainer, is reviewed with the page text, and is checked by the registry test (decision 6). The field is required, so every new tool must decide.

### 3. Built at build time, picked on the page by the result's extension

- **A private helper in `src/tools/queries.ts`** gives the published pages for a list of slugs, in order: one lookup of `allPages`, slugs with no page dropped.
  - `relatedItems` uses it and then leaves out `current`.
  - The new `nextStepItems(tools, tool, base)` uses it and then leaves out every page of `tool`. It needs no `current`, because the tool's own pages are always left out.
  - Each item is `{ name, href, accepts }`: the page's registry name, its address through `toListItem` (`withBase`), and `acceptsFor` of that page.
- **Passed on unchanged.** `[slug].astro` passes the list to `ToolWidget` as `nextSteps`, and `ToolWidget` passes it to `ToolWorkspace`, as it does `repairHref`. The prop is optional with an empty default, so the harness page needs no change.
- **The extension goes on the result.** `ResultInfo` gains `extension: OutputExtension | 'zip'`. `useToolRun` sets it from the `named` it already works out. No second extension table is written; the name is never parsed.
- **A plain rule, `src/widget/next-steps.ts`.** It imports `outputType` from `format.ts` and types from the registry and state.
  - `nextStepsFor(steps, extension)` returns `{ name, href }` for the steps whose `accepts` include `outputType(extension)`, at most three.
  - It returns none for `zip` (owner, 12 Nov 2026).
  - `txt` gets none naturally: `outputType('txt')` is `text/plain;charset=utf-8`, which no page accepts.
  - The heading and sentence are exported draft constants.
- **Where it is called.** `ToolWorkspace` calls the rule for the two results with a file: the ordinary one and the one measured against a target. It passes the links to `Result` as a new optional prop. The no-new-file result passes none.
- Nothing is read from the file for this, and nothing new goes to or from the worker.

Rejected: passing every published page's words to every tool page and choosing at run time. It adds several kilobytes before a pick on every page for no gain.

### 4. The first lists (drafts, owner questions 2 and 5; single pictures settled by the owner, 7 Dec 2026)

At most three per tool, the most likely next job first. Only published pages are linked.

| Tool | Gives | Next steps |
| --- | --- | --- |
| Merge PDF | PDF | Compress PDF, Add page numbers, Protect with a password |
| Split PDF | zip, or one PDF | Compress PDF, Merge PDF, Rotate PDF (one PDF only) |
| Extract pages | PDF | Compress PDF, Merge PDF, Rotate PDF |
| Delete pages | PDF | Compress PDF, Add page numbers, Merge PDF |
| Reorder pages | PDF | Add page numbers, Compress PDF, Merge PDF |
| Rotate PDF | PDF | Compress PDF, Merge PDF, Reorder pages |
| Crop PDF | PDF | Resize pages to A4 or Letter, Compress PDF, Merge PDF |
| Resize pages | PDF | Add page numbers, Compress PDF, Merge PDF |
| Image to PDF (3 pages) | PDF | Compress PDF, Merge PDF, Add page numbers |
| Compress PDF | PDF | Merge PDF, Split PDF, Protect with a password |
| Compress to a target size (5 pages) | PDF | Fill a form, Sign PDF, Protect with a password |
| Grayscale PDF | PDF | Compress PDF, Merge PDF, Protect with a password |
| Repair PDF | PDF | Compress PDF, Merge PDF, Split PDF |
| Flatten PDF | PDF | Compress PDF, Merge PDF, Protect with a password |
| WebP and TIFF to PDF (2 pages) | PDF | Compress PDF, Merge PDF, Add page numbers |
| PDF to JPG and PNG (2 pages) | zip, or one JPG or PNG | Image to PDF (one picture only) |
| PDF to text | text | none |
| Extract images | zip, or one JPG or PNG | Image to PDF (one picture only) |
| Add page numbers | PDF | Compress PDF, Protect with a password, Sign PDF |
| Watermark | PDF | Compress PDF, Protect with a password, Add page numbers |
| Sign PDF | PDF | Compress PDF, Protect with a password, Merge PDF |
| Fill a form | PDF | Sign PDF, Flatten PDF, Compress PDF |
| Edit PDF | PDF | Sign PDF, Compress PDF, Protect with a password |
| Protect with a password | PDF (protected) | Compress PDF |
| Remove a password | PDF | Compress PDF, Merge PDF, Split PDF |

That is 25 tools.

- **Names** are each page's registry `name`, read by the build, so a renamed page renames its link.
- **Compress to a target size** lists the tools its pages' visitors meet next: forms and upload portals. A signed, filled or protected file can pass the target again. Signing or filling first and compressing last is the usual order. The result gives no warning (owner question 2).
- **Protect with a password** lists Compress PDF alone. Compress PDF and Compress to a target size are the tools that keep a password; every other tool gives back a file with none. Compress PDF needs no target chosen (owner question 5).
- **Single pictures** list Image to PDF at `/image-to-pdf`, which takes both JPG and PNG (owner, 7 Dec 2026, "Link Image to PDF", as `SPEC.md` "Tool page anatomy" part 6 asks). It is the only published tool that takes pictures. A zip from these tools still shows none (12 Nov 2026). Task 0.2 checks that Image to PDF takes every kind of single picture these tools give; any exception is recorded here.
- **Task 0.2, measured (7 Dec 2026):** no exception. Over every PDF in `tests/fixtures/`, page 1 of PDF to JPG and of PDF to PNG (standing for any one-page file) and every picture Extract images gives (the JPGs, including the CMYK and Adobe JPGs of `extract-kinds.pdf` and `compress-kinds.pdf`, and the 1-bit, palette, grey, mask and 16-bit PNGs) were checked by Image to PDF's page check (`looksAccepted` on the first bytes), read by its `inspect` and converted by its `run`: 101 pictures (36 JPGs from PDF to JPG, 36 PNGs from PDF to PNG, 29 from Extract images), every one accepted, read as ready and converted. The files no tool reads (`damaged-cut.pdf`, `not-a-pdf.pdf`, and `damaged-xref.pdf` and `compress-json-bomb.pdf` for Extract images) give no picture. No owner answer to questions 2, 3, 5 or 7 had come by the build, so their defaults stand.

### 5. Place, words and markup

The next steps sit inside `Result`, after the notes and before "Go back to your file" and "Start again". `design/screens/merge-pdf-done.html` draws the list after Download and before "Start again". The markup, all inside the existing section:

```
<h3 class={styles.nextHeading}>Do something else with this file</h3>
<p class={styles.note}>Download the file first. Then open one of these tools and choose the file there.</p>
<ul class={styles.nextList} role="list">
  <li><a class="tap" href="/compress-pdf">Compress PDF</a></li> …
</ul>
```

- **The heading** is an `h3`, as the result's own heading is an `h2`. It is bold at the body size, with no new colour, line or box. As built, the body size is 1.0625rem (17px), not 1rem: the site's own `h3` rule (`font-size: 1em`) gives it, so `Result.module.css` sets only its margin.
- **The list** is a `ul` with `role="list"`, because `list-style: none` makes Safari drop the list role, as in `ToolList`. It has no `aria-labelledby`; the heading comes straight before it in the page.
- **The links** have no icon, arrow or card, and are underlined as every link is. Each `li` is on its own line, and each link uses `a.tap` (at least 44px tall). The list has a gap of at least 0.5rem between links and stands at least 1rem clear of Download, so links never touch at 360px.
- **The words** are two exported constants in `src/widget/next-steps.ts`, so the e2e helper and the unit tests read the same words. They are marked there as drafts.
- **The sentence** comes before the links because a link followed in the same tab leaves the result. It is not tied to any control and not announced.
- **Focus** still goes to the result's heading. Tab order is the page order: Download, the links, "Go back to your file", "Start again".
- **Styles** are a few lines in `Result.module.css`, from the tokens only. At 360px and with text at 200% the words wrap and no link is cut short.

### 6. Registry checks, page by page

`tests/unit/registry.test.ts` gains these checks:

- **For every tool:** at most three next steps, none repeated, and none a page of the same tool.
- **For every page of every tool:** what the page can give is read from its own output extension, through `pageWords(tool, page).outputExtension`. The default is `pdf`, and `'picture'` means JPG and PNG. Then:
  - each named page that is published must accept at least one of those types;
  - a page that can give a PDF must have at least one published next step;
  - a page that can give a picture must name Image to PDF (`image-to-pdf`);
  - a page that gives only text may have none.
- The types of a zip are not counted, since a zip gets no next steps.
- Each rule is shown failing first on a changed copy of the registry.
- Harness tools carry `nextSteps: []`.

### 7. Requests, storage and what GitHub can tell

- **No request when the result is drawn.** The links are anchors with plain addresses. The site asks for no prefetch: no `rel="prefetch"` or `prerender` and no speculation rules (Astro's prefetch is not enabled in `astro.config.mjs`). Hovering a link or holding the pointer on it fetches nothing. Nothing is stored.
- **Following a link** is an ordinary navigation. It starts a `GET` for a built page, then only that page's own files before a pick. The Content Security Policy does not stop navigation and is not changed.
  - Under the browser's default policy for same-origin requests, the `Referer` header holds the page's own address. That address never holds anything of a file.
  - Navigating away fires `pagehide`, which already forgets the files, passwords and the result's `blob:` address.
- **What it can tell GitHub,** for the Privacy draft. It is one paragraph after the Repair paragraph, marked as a draft, worded as the owner chose ("Keep, say so", 7 Dec 2026). Draft words:

  > Under the result of a job that gave one file, some tools link to other tools. No link is shown for a zip, a text file or a job that gave no new file. Following one asks GitHub for that tool's page, like any link. GitHub can tell, for example through the address your browser sends with the request, that a job on that tool page gave one file, and from the time of the request, roughly when the job finished. On Split PDF, one file means your file had one page. On the Compress PDF to 100 KB, 200 KB, 500 KB, 1 MB and 2 MB pages the links show whether or not the file reached that size, so following one says nothing about that. Your browser could leave out the address it sends, but GitHub could still link the requests by your IP address and their timing. Nothing of your file goes with it: not its contents, not its name and not a password. You choose the downloaded file again on the new page.

  Since PDF to JPG and PNG and Extract images name Image to PDF, the paragraph also holds this sentence, always present while either tool names a step:

  > On PDF to JPG and PNG, one picture means your file had one page. On Extract images, it means your file held exactly one picture this tool copies; the link is the same for a JPG and a PNG.

  A unit test fails if either tool names a step and the sentence is missing.

  Since Compress PDF, Crop PDF, Resize pages, Grayscale PDF, Repair PDF, Flatten PDF and Remove a password give no new file when there is nothing to change, and each names steps, the paragraph also holds this sentence (stage 2 privacy follow-up):

  > On Compress PDF, Crop PDF, Resize pages to A4 or Letter, Grayscale PDF, Repair PDF, Flatten PDF and Remove a password, a job gives a new file only when there was something to change, so following a link there can tell GitHub that your file had something to change; on Remove a password, that it had a password or restrictions.

  A unit test fails if any tool with a "nothing to change" outcome (`widget.noSmaller`) names a step and the sentence does not name its page, or if Remove a password names a step and the password clause is missing. Extract images and the Compress to a target size pages are left out of this rule, as their own sentences already say what one file means there.
- **The Repair paragraph** in `src/pages/privacy.astro` is reworded the same way: "for example through the address your browser sends", and that leaving the address out would not stop the requests being linked by IP address and timing.
- **The uniform-requests rule.** This is a request the visitor chooses, not one the page makes, so the 22 Nov 2026 rule does not cover it. It is named as the Repair link's is.

### 8. Page weight

- **Before a pick.** Each tool page's island props grow by its list: up to three items of name, address and accepted types. The estimate is +0.05 to +0.15 KB by gzip per tool page. Hub, home and text pages are unchanged.
  - Stop and ask the owner if any page grows by more than 0.3 KB, or passes 100 KB (`npm run weigh`; the heaviest is about 80.9 KB).
- **After a pick.** `ToolWorkspace`'s chunk gains the rule and the drawing code. Its stylesheet gains the few lines for the list; that stylesheet is linked before a pick on every tool and hub page (entry 42). The estimate is +0.2 to +0.4 KB of JS and under 0.1 KB of CSS.
  - Stop and ask past 1.0 KB of JS or 0.15 KB of CSS.
- No new built file and no engine file change.
- When WebAssembly is fetched does not change.
- **Baseline (task 0.3, head 6576712, `npm run weigh`):** tool pages 79.7 KB (`/merge-pdf`) to 81.0 KB (`/sign-pdf`) by gzip, home 75.5 KB; every other tool page 80.0 to 80.9 KB. Exact gzip -9 bytes: `ToolWorkspace-*.js` 38,787 B, `ToolWorkspace-*.css` 2,058 B, `merge-pdf.html` 4,931 B (every page's HTML is recorded in the build's scratch notes for the comparison in task 4.5). Most fetched after a pick: 2,124.8 KB (56 files, with the WebAssembly).

### 9. Threats considered

- **Hostile file name.** The extension comes from the page's own `named`, never from the name. React escapes everything shown. Nothing of the name reaches an address or the next page.
- **Malicious or oversized PDF.** Not touched: no engine, worker or reading code changes. A failed job shows no result and so no links.
- **Open redirect or injected address.** Addresses are built at build time from the registry through `withBase`. None is read from the file, the URL or the worker. The shared e2e check holds each to the site's origin and path, with no query and no fragment.
- **Content Security Policy.** No inline script or style is added, and no new `src` or `href` kind; `check:csp` is unchanged.
- **Leaving the page.** `pagehide` already forgets everything. The new tests check that the `blob:` address is dead after following and coming Back, including after a restore from the back-forward cache.
- **Server threats** (SSRF, macros) do not apply: no server tool.

### 10. Tests

- **Unit tests:**
  - `next-steps.test.ts`: each extension of `outputExtensions` and `zip`, at most three, order kept, filtering by `accepts`.
  - `queries.test.ts`: `nextStepItems` (published only, never the tool's own pages, under a sub-path base, order kept), and `relatedItems` unchanged through the shared helper.
  - `registry.test.ts`: decision 6.
  - `privacy-page.test.ts`: each statement of the next-steps paragraph, the reworded Repair paragraph, the single-picture sentence, and the guard that removes the paragraph when no tool names next steps.
- **One shared link check.** `expectPlainLink(page, link, { after })` goes in a new `tests/e2e/plain-link.ts`. It checks:
  - the address: site origin, a path under the base, no query, no fragment, no `target`;
  - the link stands at least 44px tall;
  - it comes after a given element in page order.

  `repair-link.ts` is moved onto it with no change in what it checks.
- **The next-steps helper, `tests/e2e/next-steps.ts`.**
  - `expectNextSteps(page, names)` checks:
    - the heading, then the sentence, then the list;
    - the links' names and order, each through `expectPlainLink`;
    - the list after Download and the last note, and before "Start again";
    - adjacent links do not overlap, and the first link stands clear of Download;
    - focus is still on the result's heading;
    - no request for one second while the pointer rests on each link in turn.
  - `expectNoNextSteps(page)` checks that neither the heading nor the links exist.
  - Every tool's spec calls one of them in its existing result test.
  - Cases with none: Split's zip, PDF to JPG's and Extract images' zips, PDF to text, and Compress PDF's no new file.
  - Single-picture cases, each listing Image to PDF: a one-page file on PDF to JPG and on PDF to PNG, and Extract images with one picture.
  - Single-PDF cases: Split of a one-page file, and a Compress to a target size result over its target.
- **Following a link,** in `merge-pdf.spec.ts`:
  - Merge a file renamed with a marker name, press Download, Tab from Download to "Compress PDF" and press Enter.
  - The navigation request has no body, no query and no `Sec-Purpose` or `Purpose` header. Its `Referer` is Merge PDF's plain address.
  - Only Compress PDF's page files follow, judged by `violations` against `toolFiles('merge-pdf').all` plus `pageFiles('compress-pdf')`.
  - The page is `/compress-pdf` under the base, with the picker shown and no file listed. The marker is in neither the title nor the HTML, and `expectNothingStored` passes.
  - After Back, Merge PDF shows its empty picker and the result's `blob:` address gives nothing. This is checked with the back-forward cache allowed, and again with it disabled.
- **No-upload.** Merge PDF's no-upload test continues through following the link with the watcher running. Every no-upload test's result step calls the address check.
- **Keyboard and screen reader.** The helper checks Tab order and the heading coming straight before the list. A VoiceOver and NVDA check by hand goes to issue #7.
- **Look.** Screenshots at 360px and 1280px of three results:
  - Merge PDF with next steps, light and dark;
  - PDF to JPG's single picture, with Image to PDF;
  - Split's zip, with none.

  Plus a banned-pattern pass on the result.

### As built (7 Dec 2026)

- **Page weight (task 4.5), exact gzip -9 bytes against the baseline:** every tool page's HTML grows by 11 B (`/pdf-to-text`, an empty list) to 87 B (`/jpg-to-pdf`); `ToolWorkspace-*.css`, linked before a pick on every tool and hub page, 2,058 → 2,095 B (+37 B); so the most any tool page grows before a pick is about 124 B, under the 0.3 KB stop. `ToolWorkspace-*.js` 38,787 → 39,033 B (+246 B, under the 1.0 KB stop). The Privacy page's HTML +283 B (text). `npm run weigh`: `/merge-pdf` 79.7 → 79.8 KB, `/sign-pdf` 81.0 → 81.1 KB (heaviest), most fetched after a pick 2,124.8 → 2,125.1 KB (56 files). The same 70 built files; no engine or worker file changes.
- **Stage 2 follow-ups (8 Dec 2026):** the Privacy draft's "something to change" sentence (decision 7) adds about 95 B by gzip to the Privacy page's HTML (`/privacy` 7.7 KB in `npm run weigh`); no tool page, chunk or worker file changes (`/merge-pdf` 79.8 KB, `/sign-pdf` 81.1 KB, most fetched after a pick 2,125.1 KB, 56 files). Each no-upload test now names the links its result must show (none for a zip or a text file), so a result that draws none where some are due fails (this found that Fill a form's and Flatten PDF's no-upload tests ended on a file turned away or with no new file, so their links had never been checked: both now check the links at the filled or flattened result and that the last state shows none); the registry's picture rule requires Image to PDF's page to be published; the Firefox arms of the two following tests carry a comment that CI's firefox project does not run them.
- **Tests (task 2.4):** no engine, worker or library changed, and the full unit suite (`npm test`, 119 files, 4,141 tests, every engine over every fixture) passed at the commit that added the rule, so every engine's outputs are as before. Result kinds by tool, as decision 4 lists: one PDF for every tool but these; Split PDF one PDF for a one-page file, else a zip; PDF to JPG and PNG one JPG or PNG for a one-page file, else a zip; Extract images one JPG or PNG for one picture, else a zip, or no file; PDF to text a text file or no file; no new file possible on Compress PDF, Compress to a target size, Crop PDF, Resize pages, Grayscale PDF, Repair PDF, Flatten PDF and Remove a password.
- **The heading's size:** see decision 5; it takes the site's `h3` rule, 1.0625rem.
- **The shared link check:** `expectPlainLink` also checks the path sits under the base path and the raw `href` holds no `?` or `#`; the Repair link's helper gains those two checks and keeps its own "on its own line, below the button" check.
- **Next steps in each tool's spec:** each spec's helper that presses the main button and Download takes an optional `atResult` step run once the result shows, before Download, so the focus check sees the result's heading. The 1 MB and 2 MB pages of Compress to a target size had no result test; one test per page was added for them. The 500 KB keyboard test now tabs through the three links, each with a focus outline, before "Start again".
- **Following a link (task 5.4):** the back-forward cache case starts Chromium as the full browser (`channel: 'chromium'`) without Playwright's `--disable-back-forward-cache`, because the headless shell never keeps a page in that cache; the test then requires that Merge PDF was restored from it. Back waits for the address only (`waitUntil: 'commit'`), since a restored page fires no load event. Both following tests run in their own context with the policy bypassed, as "Start again stops the download…" does, to fetch the result's `blob:` address. Checked in Chromium (restored, and loaded afresh) and, by hand with a temporary config, in Firefox (both pass; Playwright's Firefox loaded the page afresh in both).

## Risks / Trade-offs

- [A visitor follows a link before downloading and loses the result] → The sentence before the links says to download first. Download comes first in page order and in Tab order. Owner question 3 offers a new tab instead, and the handover change removes the problem.
- [A tool page later changes what it accepts] → The registry test runs on every build and fails when a published next step no longer takes a page's output.
- [Following a link tells GitHub the job gave one file, and roughly when it finished] → Said in the Privacy draft, as the owner chose (7 Dec 2026).
- [Protect's result offers Compress PDF, which asks for the password again] → Compress PDF already asks for it, with its note that the password stays in the browser (owner question 5).
- [A file compressed to a target and then signed can pass the target again] → No warning in the result. Owner question 2 names the usual order.
- [The lists drift from what visitors need] → They are drafts for the owner's page text review in issue #7.

## Migration Plan

None. The site has no stored state, and no published result changes beyond gaining the list. To roll back, revert the pull request; no address, file or setting changes.

## Open Questions

None that change the specs, the approach or the tasks. The words and lists (owner questions 2, 3, 5 and 7) can change in review without changing the design. Question 4 was settled by the owner on 7 Dec 2026 ("Link Image to PDF").
