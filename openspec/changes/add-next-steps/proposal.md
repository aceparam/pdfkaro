# Proposal

## Why

`SPEC.md` "Tool page anatomy", part 6, gives every result "a short list of next steps that carry the file into another tool", and "Rules for the code", rule 5, says "After a result, 'do something else with this file' opens the next tool with the file already loaded." No tool's result has next steps today: every entry in `CLAUDE.md` "Where the project stands" from Merge PDF on lists "next steps after the result" as not yet done, and every Phase 1 tool needs them to pass "Definition of done". The owner chose on 6 Dec 2026 ("Launch items first") to do the agent-side launch items next, and this is the first of them.

## The question this change has to settle: links, or a handover

A static site loads a new HTML document for each tool page, so whatever is in the page's memory is gone when the visitor follows a link in the same tab. The existing spec (`tool-page`, "Handover between tools") also rules out every place a browser keeps data across pages: "cookies, local storage, session storage, IndexedDB, `window.name` and the URL hold no part of the file", and `privacy`, "No page stores anything in the browser", fails the build if any page writes to those stores. So there are two ways to give the result next steps:

- **(a) Plain links now (recommended).** Each next step is a plain link, from the registry, to another published tool that takes the result's kind of file, with a sentence saying to download the file first and choose it there. This is what the owner chose for the damaged notice's link to Repair PDF on 28 Nov 2026 ("Plain link now … until a shared file handover between tools is built"), and it is built the same way: same tab, nothing of the file in the address. Small, no new request, no new script, no storage, ready for launch.
- **(b) A shared file handover first (`add-tool-handover`).** The only ways to keep the bytes in memory without the banned stores are (b1) switching tools inside the same document (fetch the next tool's page, swap the heading, text, title, canonical and island, change the address with `history.pushState`: a client-side router on every page, with Content Security Policy, structured data, Back button, reload and page-weight consequences), or (b2) opening the next tool in a new tab that asks its opener for the file by `postMessage` (same-origin checks against an origin GitHub Pages shares with every site of the account, a second tab on a phone, the old tab keeping the file). Either is a shared piece larger than most tools, needs its own privacy and security review, and would hold up launch.

This change plans (a) in full and leaves (b) for `add-tool-handover`. Because (a) does not open the next tool "with the file already loaded", it departs from `SPEC.md` rule 5 and part 6 and from the `tool-page` requirement "Handover between tools", for every tool, not only for the damaged notice. **That is owner question 1, and the build waits for the owner's answer** (default: (a), with the handover scenarios kept for later, as the Repair link's are).

## What Changes

- **Next steps in the result.** When a job gives one file, the result shows, after its notes and before "Go back to your file" and "Start again", a small heading "Do something else with this file", the sentence "Download the file first. Then open one of these pages and choose it there.", and up to three links, each the registry name of a published tool page that takes the result's kind of file (draft words for the owner's review). Each link is a plain address under the site's base path with no query or fragment, opened in the same tab, at least 44px tall.
- **Chosen in the registry.** Each tool names its next steps (`nextSteps`, at most three catalogue slugs, in order), as it names its related tools. A page links only to those that are published, never to a page of its own tool, and only to pages whose accepted types include the kind of file the job gave. The registry test checks the list (at most three, no duplicates, none of the tool's own pages, each published one accepts a kind the tool can give, and a tool must name at least one when some other published tool takes its output).
- **By the kind of file the job gave.** A PDF result lists PDF tools; a single JPG or PNG (PDF to JPG or PNG on a one-page file, Extract images with one picture) lists Image to PDF (`/image-to-pdf`, which takes both, so the link does not say which kind it was); a text file (PDF to text) lists none, as no published tool takes text. **A zip lists none** (owner, 12 Nov 2026, "A zip result shows no next steps for now"). A job that gave no new file lists none. A result still over a page's target size lists its next steps, since it is a file.
- **The first lists, drafts for the owner** (design decision 4 has the table): for example Merge PDF lists Compress PDF, Add page numbers and Protect with a password, as `design/screens/merge-pdf-done.html` draws it; Protect with a password lists only Compress PDF, the one tool that keeps its password.
- **Once a handover exists** (`add-tool-handover`), the links open the next tool with the file loaded and the "Download the file first" sentence goes; the scenarios for that stay in the spec, as the Repair link's do.
- **The Privacy draft** gains one paragraph, marked as a draft: following a next step asks GitHub for that tool's page like any link, which can tell GitHub that the job gave one file (and, from the address the browser sends, on which tool page); nothing of the file goes with it.

### Scope

- **Shared code only:** the registry type and each published tool's `nextSteps`; a query in `src/tools/queries.ts` that builds a page's list at build time; a plain rule in `src/widget/next-steps.ts` that picks, from the page's list, the links that take the file the job gave; `ToolWidget` and `ToolWorkspace` passing the list on; `Result` drawing it; the Privacy draft paragraph; `design/screens/merge-pdf-done.html` brought in line; tests.
- **Out of scope:** the in-memory handover (`add-tool-handover`, owner question 1); next steps for a zip (owner, 12 Nov 2026); a tool that takes text; opening the next tool in a new tab (owner question 3); any change to engines, the worker, the page text below the tool, related tools or hub pages; the other launch items (the three missing privacy lines, Lighthouse, speed targets, the banned-pattern pass, the page-count check).

### `SPEC.md` sections

- "Tool page anatomy", part 6 (Result); "States every tool handles", Done.
- "Rules for the code", 1 (one registry) and 5 (handover; departed from for now, owner question 1).
- "Architecture and tech stack", Rules for the code, 1: next steps come from the registry, as related tools do.
- "Privacy, limits and security", Browser tools and Whole site (no request carries the file; nothing stored).
- "Look and feel", the 4 Dec 2026 Tool workspace look, "How the words should read", "Banned patterns".
- "Definition of done", Each tool (keyboard alone, screen reader, the no-upload test) and The site (page weight).

This is not a tool and has no catalogue position; it is a shared piece every tool's "Definition of done" needs, and a launch item (owner, 6 Dec 2026).

## Where files are processed, and new requests

Nothing about where files are processed changes; no engine, worker or library changes. No request is added: the links are drawn from words already in the page, no page is prefetched, and nothing is fetched until the visitor follows a link, which is an ordinary page request the visitor chooses, carrying no file contents, file name or password. Which of the site's files a page fetches still never depends on the file (owner, 22 Nov 2026). Before a pick each tool page grows only by its list in the island's props (about 0.1 KB by gzip); after a pick the workspace chunk grows by the drawing code (design "Page weight").

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **A zip result shows no next steps for now (12 Nov 2026).**
- **Repair PDF: a plain link for now (28 Nov 2026),** the model for the links and their words, until a shared file handover between tools is built.
- **Requests must not depend on the file (22 Nov 2026).**
- **Tool workspace look (4 Dec 2026).**
- **Launch items first (6 Dec 2026):** "next steps after each result" is the first agent-side launch item named.

### Owner questions still waiting, touched here (defaults used)

- **Repair PDF question 11** (following "Go to Repair PDF" can tell GitHub a damaged file was picked; accept and say so, or add `rel="noreferrer"`): the same question for next steps is question 6 below, and its answer should be the same for both.
- **Image to PDF's group** and the other open naming questions are not touched; links use registry names as they stand.

### New questions for the owner

1. **Plain links now, the handover later? (blocks the build).** Each next step is a plain link and the visitor downloads the file and chooses it again on the next page, departing from `SPEC.md` rule 5 ("opens the next tool with the file already loaded"), part 6 and the `tool-page` requirement "Handover between tools" until `add-tool-handover` is built; or build the handover first and hold next steps (and launch) until then. Default: plain links now.
2. **Which next steps each tool lists.** The table in design decision 4, at most three each, reviewed with the page text. Default: as drafted.
3. **Same tab or new tab.** Following a link in the same tab leaves the result page, so a visitor who has not downloaded loses the result (the sentence says to download first). A new tab keeps the result but opens a tab, which `SPEC.md`'s plainer-option rule and phone use argue against. Default: same tab, as the Repair link.
4. **After a single picture, "Image to PDF".** PDF to JPG and PNG on a one-page file and Extract images with one picture list Image to PDF, the only published tool that takes pictures; or list none. Default: list it.
5. **Protect with a password lists only Compress PDF,** because every other tool gives back a file with no password. Default: yes.
6. **What following a link tells GitHub.** Following a next step can tell GitHub that the job gave one file and, through the address the browser sends, on which tool page; the Privacy draft says so. Keep it so, or add `rel="noreferrer"` (with Repair question 11)? Default: keep and say so.
7. **Words.** "Do something else with this file" and "Download the file first. Then open one of these pages and choose it there." Default: as drafted, reviewed with the page text in issue #7.

Questions 2 to 7 do not block the build; question 1 does, because it departs from `SPEC.md` for every tool.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`: the result block names its next steps as plain links for now; "Handover between tools" keeps the in-memory handover for when `add-tool-handover` is built and says what the result offers until then; new requirements for the next steps' choice by kind of file, their words and place, keyboard and screen reader use, and the cases with none.
- `tool-registry`: next steps are chosen in the registry, with the checks the registry test makes.
- `privacy`: next steps carry nothing of the file and add no request before they are followed; the Privacy draft says what following one tells GitHub.

## Impact

- `src/tools/registry.ts` (type and 26 tool entries), `src/tools/queries.ts`, a new `src/widget/next-steps.ts`, `src/pages/[slug].astro`, `src/components/ToolWidget/`, `src/components/ToolWorkspace/`, `src/components/Result/`, `src/pages/privacy.astro`, `design/screens/merge-pdf-done.html` and its two screenshots.
- Tests: `tests/unit/registry.test.ts`, `queries.test.ts`, a new `next-steps.test.ts`, `privacy-page.test.ts`; a shared e2e helper `tests/e2e/next-steps.ts` called from every tool's result test; one following test and one no-upload check in `merge-pdf.spec.ts`; a no-request check in the shared helper.
- No dependency, engine, worker, built engine file or `check:worker` rule changes.
