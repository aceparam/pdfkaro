# Design

## Context

See proposal.md, "Why" and "The question this change has to settle". What the code holds today:

- **The result.** `src/components/Result/Result.tsx` draws the heading (an `h2` that takes focus), an optional sentence and advice, the file's name and detail, a Download link styled as the main button, the tool's notes, an optional "Go back to your file" and "Start again". `ToolWorkspace` renders it in three places: no new file (`words.noSmaller`), a result measured against a page's target (`words.sizeTarget`), and every other result. The result's file name (`state.result.name`) is built by `outputName` or the zip naming in `useToolRun`, so its extension is always one of `pdf`, `jpg`, `png`, `txt` or `zip` (`outputExtensions` in `src/widget/format.ts`, plus `zip`; Extract images names `.jpg` or `.png` by first bytes). A run with one output is never zipped (`useToolRun`: `zipped = parts > 1`), so Split PDF, PDF to JPG and PNG and Extract images can each give a single file.
- **The model to follow.** The damaged notice's link to Repair PDF (`add-repair-pdf`): `repairLink(tools, tool, base)` in `src/tools/queries.ts` builds a plain address at build time from the registry; `[slug].astro` passes it as `repairHref` to `ToolWidget`, which passes it to `ToolWorkspace`; the link is an ordinary `<a>` in the same tab, checked by `tests/e2e/repair-link.ts` on every PDF tool (origin, path, no query, no fragment, no `target`, at least 44px, after the button in page order).
- **Related tools.** Each `Tool` names four to six `related` catalogue slugs; `relatedItems` keeps the published ones and never the page being built, and `ToolShell` lists them below the tool. Next steps are a different list: what to do with the new file, not pages like this one (design decision 2).
- **What rules out storage.** `privacy`, "No page stores anything in the browser" (checked on every page by `expectNothingStored`), and `tool-page`, "Handover between tools" ("cookies, local storage, session storage, IndexedDB, `window.name` and the URL hold no part of the file"). `ToolWidget` forgets the files on `pagehide`.
- **Harness tools** (`src/harness/tools.ts`) are typed as tools and rendered by `src/harness/page.astro` with no related tools and no `repairHref`.

## Goals / Non-Goals

**Goals:**

- Every result that gives one file of a kind another published tool takes offers up to three next steps, chosen in the registry, as plain links that hold nothing of the file.
- No request, no storage, no script outside the existing island, no new built file; page weight within the stops below.
- One rule, tested once, decides which links a result shows; one e2e helper checks them on every tool.

**Non-Goals:**

- The in-memory handover (`add-tool-handover`). This design leaves room for it: the list of steps is data the result already holds, so a later change can turn each link into a handover without changing the registry or the rule.
- Next steps for a zip (owner, 12 Nov 2026) or for text.
- Changing related tools, hub pages or the text below the tool.

## Decisions

### 1. Plain links now; the handover later (owner question 1)

Options weighed, all against the existing spec's ban on cookies, local storage, session storage, IndexedDB, `window.name` and the URL:

| Option | Keeps the file in memory? | Cost and risk |
| --- | --- | --- |
| (a) Plain link, same tab, "Download the file first" | No: the visitor chooses the downloaded file again | Small; the same as the Repair link the owner chose on 28 Nov 2026 |
| (b1) Switch tools inside the same document | Yes: the page fetches the next tool's page (a fixed same-origin `GET`), swaps heading, sentence, text below, title, canonical, JSON-LD and the island's props, and changes the address with `history.pushState` | A client-side router on every page: a new script before a pick (page budget), Content Security Policy hashes for swapped inline blocks, Back and reload behaviour, focus and announcement on the swap, search tags that must stay right for a page that was never loaded; a shared piece larger than most tools |
| (b2) Open the next tool in a new tab that asks its opener for the file by `postMessage` | Yes, across two tabs | A second tab (poor on a phone, against the plainer option); the receiving page must accept a file only from its own opener on its own origin, which on GitHub Pages is shared by every site of the account; the old tab keeps the file until closed, which the Privacy page must say |
| `sessionStorage`, IndexedDB, Cache API, `window.name`, a fragment or query | Stored, not in memory | Refused by the spec and the `expectNothingStored` check |
| A `blob:` address passed to the next page | No: revoked when the page that made it unloads | Does not work across a same-tab navigation |
| A service worker holding the bytes | In a worker the browser may stop at any time | No service worker ships yet (offline support is a later Phase 2 item); fragile |
| `BroadcastChannel` | Only while both pages are open | Same as (b2) |

(a) is recommended: it gives every result its next steps now, matches the owner's own choice for the Repair link, adds no request or script, and leaves (b1) or (b2) to a change that can be reviewed for privacy and security on its own. It departs from `SPEC.md` rule 5 and part 6 for every tool, so the owner decides before the build. The departure is written into `tool-page`, "Handover between tools", as the Repair link's is in "Damaged file state": the in-memory scenarios stay, conditioned on the handover existing, and one scenario says what the result does until then.

### 2. An explicit `nextSteps` list in the registry, not one derived from `related`

`Tool` gains `nextSteps: CatalogueSlug[]` (required, possibly empty), beside `related`. Deriving the list from `related` filtered by what each page accepts was tried on paper and gives poor answers: Merge PDF's related tools filtered to those taking PDFs are Split, Reorder and Rotate, while the design screen and common sense give Compress, Add page numbers and Protect. Related tools are pages like this one, for search and for a visitor who came to the wrong page; next steps are what is done with the new file. An explicit list is plainer, reviewed with the page text, and checked by the registry test (decision 6). Required, so a new tool must decide; empty is allowed only when no published tool takes its output (the registry test).

### 3. Built at build time, picked on the page by the result's file type

- `nextStepItems(tools, tool, base, current)` in `src/tools/queries.ts` (beside `relatedItems` and `repairLink`) returns the published pages the tool names, in its order, none of the tool's own pages, each as `{ name, href, accepts }`: the page's registry name, its address through `toListItem` (`withBase`), and `acceptsFor` of that page. It is the build's only knowledge of other tools that the island receives.
- `[slug].astro` passes it to `ToolWidget` as `nextSteps`; `ToolWidget` passes it on to `ToolWorkspace` unchanged, as it does `repairHref`. The prop is optional with an empty default, so the harness page needs no change.
- A plain rule, `src/widget/next-steps.ts`, with no imports beyond types: `resultType(name)` maps the result's extension to a type (`pdf` → `application/pdf`, `jpg` → `image/jpeg`, `png` → `image/png`; `zip`, `txt` and anything else → none), and `nextStepsFor(steps, name)` returns `{ name, href }` for the steps whose `accepts` include that type, at most three. A zip gives none (owner, 12 Nov 2026), as does text.
- `ToolWorkspace` calls it for the two results with a file (the ordinary one and the one measured against a target) and passes the links to `Result` as a new optional prop; the no-new-file result passes none.
- Because the type comes from the name the page itself built, no file content is read for this, and nothing new goes to or from the worker.

Alternative rejected: passing every published page's words to every tool page and choosing at run time. It would add several kilobytes before a pick on every page for no gain.

### 4. The first lists (drafts, owner question 2)

At most three, the most likely next job first. Only published pages are linked; each list is checked against what the tool gives.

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
| Protect with a password | PDF (protected) | Compress PDF (the one tool that keeps its password; owner question 5) |
| Remove a password | PDF | Compress PDF, Merge PDF, Split PDF |

Names are each page's registry `name` as it stands ("Add page numbers", "Protect with a password", "Resize pages to A4 or Letter", "Reorder pages", "Image to PDF"); the build reads them, so a renamed page renames its link. A picture result links to `/image-to-pdf`, which takes both JPG and PNG, rather than `/jpg-to-pdf` or `/png-to-pdf`, so the address followed does not say which kind of picture the job gave (decision 7). Compress to a target size lists no PDF tool that could grow the file past its target, such as Merge PDF; its list fits the forms and portals its pages are written for.

### 5. Place, words and markup

Inside `Result`, after the notes and before "Go back to your file" and "Start again" (`design/screens/merge-pdf-done.html` draws the list after Download and before "Start again"). Markup, all in the existing section:

```
<h3 id={headingId} class={styles.nextHeading}>Do something else with this file</h3>
<p class={styles.note}>Download the file first. Then open one of these pages and choose it there.</p>
<ul class={styles.nextList} role="list" aria-labelledby={headingId}>
  <li><a class="tap" href="/compress-pdf">Compress PDF</a></li> …
</ul>
```

- An `h3`, as the result's heading is an `h2`; no icon, no arrow, no card; links underlined as every link is; each `li` on its own line with `a.tap` (at least 44px). `role="list"` because `list-style: none` makes Safari drop the list role (as `ToolList` does).
- The words live in `src/widget/next-steps.ts` as two exported constants, so the e2e helper and the unit tests read the same words; marked there as drafts for the owner.
- The sentence is said before the links because following a link in the same tab leaves the result (owner question 3); it is not tied to any control and not announced, so the result's announcement stays as it is.
- No new focus move: focus still goes to the result's heading. Tab order is the page order: Download, the links, "Go back to your file", "Start again".
- Styles: a few lines in `Result.module.css` (heading size as the result's own heading's scale below it, no list padding, list gap); colours and type from the tokens. At 360px and with text at 200% the words wrap; the links never truncate.

### 6. Registry checks

`tests/unit/registry.test.ts` gains, for every tool: at most three next steps, none repeated, none a page of the same tool; each named page that is published accepts at least one type the tool can give; and, when any other published page accepts a type the tool can give, at least one named page is published. What a tool can give is read from its words: `outputExtension` (default `pdf`), each page's own `outputExtension` in `words`, `'picture'` as JPG and PNG. The types of a zip are not counted (a zip gets no next steps). Harness tools carry `nextSteps: []`.

### 7. Requests, storage and what GitHub can tell

- Drawing the result makes no request: the links are anchors with plain addresses, no `rel="prefetch"` or `prerender`, no speculation rules (Astro's prefetch is not enabled in `astro.config.mjs`; the change adds none). Nothing is stored.
- Following a link is an ordinary navigation, a `GET` for a built page, as every link on the site is; the Content Security Policy does not stop navigation and is not changed. The page's own address goes in the `Referer` header under the browser's default policy (same origin: the whole address, which never holds anything of a file).
- What it can tell GitHub, to be said in the Privacy draft (one paragraph after the Repair one, marked as a draft): that a job on that tool page gave one file (a zip, text or no-new-file result shows no links), and for PDF to JPG and PNG and Extract images that it gave one picture. Linking pictures to `/image-to-pdf` keeps which kind of picture out of it. This is a request the visitor chooses, not one the page makes, so it is not covered by the 22 Nov 2026 uniform-requests rule, but it is named as the Repair link's is. Owner question 6 asks whether to add `rel="noreferrer"` (to hide which tool page) here and on the Repair link together.
- Draft words: "Under some results there are links to other tools. Following one asks GitHub for that tool's page, like any link. It can tell GitHub that your job gave one file, and, through the address your browser sends with the request, on which tool page. Nothing of your file goes with it: not its contents, not its name and not a password. You choose the downloaded file again on the new page."

### 8. Page weight

- **Before a pick:** each tool page's island props grow by its list (up to three items of name, address and accepted types). Estimated +0.05 to +0.15 KB by gzip per tool page; hub, home and text pages unchanged. Stop and ask the owner if any page grows by more than 0.3 KB or passes 100 KB (`npm run weigh`; the heaviest is about 80.9 KB).
- **After a pick:** `ToolWorkspace`'s chunk gains the rule and the drawing code, and its stylesheet (linked before a pick on every tool and hub page, entry 42) the few lines for the list. Estimated +0.2 to +0.4 KB JS and under 0.1 KB CSS. Stop and ask the owner past 1.0 KB after a pick or 0.15 KB of CSS.
- No new built file, no engine file changes, so `check:worker`'s lists and "most fetched after a pick" change only by the workspace chunk.
- When WebAssembly is fetched does not change.

### 9. Threats considered

- **Hostile file name.** The result's name is used only for its extension, through a fixed table; it never reaches an address or the next page. React escapes everything shown. A name like `x.pdf.zip` gives a zip only because the page named it so; the extension is the page's own.
- **Malicious or oversized PDF.** Not touched: no engine, worker or reading code changes. A failed job shows no result and so no links.
- **Open redirect or injected address.** Addresses are built at build time from the registry through `withBase`; none is read from the file, the URL or the worker. The e2e helper checks origin, path, no query and no fragment.
- **Content Security Policy.** No inline script or style, no new `src` or `href` kind; `check:csp` unchanged.
- **Leaving the page.** Following a link fires `pagehide`, which already forgets the files, the result's address and passwords; the existing tests of that keep holding.
- Server threats (SSRF, macros) do not apply: no server tool.

### 10. Tests

- **Unit:** `next-steps.test.ts` (each extension, upper case extensions, a name with no extension, zip and text give none, at most three, order kept, `accepts` filtering); `queries.test.ts` for `nextStepItems` (published only, never the tool's own pages, under a sub-path base, in order); `registry.test.ts` (decision 6, with a failing-first copy of the registry for each rule); `privacy-page.test.ts` (the paragraph, and the guard that it goes when no tool names next steps).
- **e2e:** a shared helper `tests/e2e/next-steps.ts` (like `repair-link.ts`): `expectNextSteps(page, names)` checks the heading and sentence, the links' names and order, each address (site origin, the page's path under the base, no query, no fragment, no `target`), height at least 44px, the list after Download and the last note and before "Start again" in page order, that the focus is still on the result's heading, and that no request is made for one second; `expectNoNextSteps(page)` checks neither heading nor links exist. Every tool's spec calls one of them in its existing result test, and in the cases with none: Split's zip, PDF to JPG on a long file, Extract images with several pictures, PDF to text, and one no-new-file case (Compress PDF). Single-file cases: Split of a one-page file, PDF to JPG and PDF to PNG of a one-page file, Extract images with one picture, and a Compress to a target size result over its target.
- **Following one:** in `merge-pdf.spec.ts`, after a merge of a file renamed with a marker name, press Download, then Tab from Download to "Compress PDF" and press Enter: the page is `/compress-pdf` under the base with no query or fragment, the picker is shown with no file listed, the marker name is nowhere in the page, `expectNothingStored` passes, and Back shows Merge PDF's empty picker.
- **No-upload:** Merge PDF's no-upload test continues through following the link with the watcher running (only `GET`s with no body for built files; the marker name in no address); every no-upload test's result step calls the helper's address check.
- **Keyboard and screen reader:** the Tab order and the list's accessible name are checked in the helper; a screen reader check by hand (VoiceOver and NVDA) goes to issue #7 with the other hand checks.
- **Look:** screenshots at 360px and 1280px of Merge PDF's result with next steps (light and dark), PDF to JPG's single picture, and Split's zip with none; banned-pattern pass on the result.

## Risks / Trade-offs

- [A visitor follows a link before downloading and loses the result] → The sentence before the links says to download first; Download comes first in the page and in Tab order; owner question 3 offers a new tab instead. The handover change removes the problem.
- [Plain links fall short of `SPEC.md` rule 5] → Owner question 1, asked before the build; the handover scenarios stay in the spec; `add-tool-handover` is named as the follow-up.
- [Linking a tool page that later changes what it accepts] → The registry test runs on every build and fails when a published next step no longer takes the tool's output.
- [Following a link tells GitHub the job gave one file] → Said in the Privacy draft; owner question 6 (`rel="noreferrer"`); picture results link one address for both kinds.
- [Protect's result offering Compress PDF asks for the password again there] → Compress PDF already asks for it with its note that the password stays in the browser; owner question 5.
- [Lists drift from what visitors need] → Drafts for the owner's page text review in issue #7.

## Migration Plan

None: the site has no stored state and no published result changes beyond gaining the list. To roll back, revert the pull request; no address, file or setting changes.

## Open Questions

None that change the specs, the approach or the tasks once owner question 1 is answered. The words and lists (owner questions 2, 4, 5, 7) can change in review without changing the design.
