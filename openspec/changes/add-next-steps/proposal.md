# Proposal

## Why

`SPEC.md` "Tool page anatomy", part 6, gives every result "a short list of next steps that carry the file into another tool". "Rules for the code", rule 5, says "After a result, 'do something else with this file' opens the next tool with the file already loaded." No tool's result has next steps today. Every entry in `CLAUDE.md` "Where the project stands", from Merge PDF on, lists "next steps after the result" as not yet done, and every Phase 1 tool needs them to pass "Definition of done". On 6 Dec 2026 the owner chose "Launch items first", which makes the agent-side launch items next. This is the first of them.

## Links or a handover: settled by the owner

A static site loads a new HTML document for each tool page, so anything in the page's memory is gone when the visitor follows a link in the same tab. The existing specs also rule out every place a browser keeps data across pages:

- `tool-page`, "Handover between tools": "cookies, local storage, session storage, IndexedDB, `window.name` and the URL hold no part of the file".
- `privacy`, "No page stores anything in the browser": the build fails if any page writes to those stores.

That leaves two ways to give a result its next steps. Design decision 1 has the full comparison.

- **(a) Plain links.** Each next step is a plain link, from the registry, to another published tool that takes the result's kind of file, with a sentence saying to download the file first and choose it there. This is how the Repair link has worked since 28 Nov 2026.
- **(b) A shared file handover first (`add-tool-handover`).** It is possible in two ways. One is switching tools inside the same document, which is a client-side router on every page. The other is a new tab that asks its opener for the file by `postMessage`. Either is a shared piece larger than most tools, and either would hold up launch.

**The owner chose (a), "Plain links now" (7 Dec 2026).** Each result lists up to three next tools as plain links, saying to download the file and choose it there. This departs for now from `SPEC.md`'s "with the file already loaded", until `add-tool-handover` is built. The owner also chose **"Keep, say so" (7 Dec 2026)**:

- next-step links and the Repair link stay ordinary links;
- the Privacy page says what following one can tell GitHub;
- this also answers Repair question 11.

This change builds (a). The in-memory handover scenarios stay in the `tool-page` spec, conditioned on the handover existing, as the Repair link's are.

## What Changes

- **Next steps in the result.** When a job gives one file of a kind another published tool takes, the result shows a short list after its notes and before "Go back to your file" and "Start again":
  - a small heading, "Do something else with this file";
  - the sentence "Download the file first. Then open one of these tools and choose the file there.";
  - up to three links, each the registry name of a published tool page that takes the result's kind of file.

  The words are drafts for the owner's review. Each link is a plain address under the site's base path, with no query or fragment, opened in the same tab, and at least 44px tall.
- **Chosen in the registry.** Each tool names its next steps (`nextSteps`, at most three catalogue slugs, in order), as it names its related tools. A page links only to steps that are published, never to a page of its own tool, and only to pages whose accepted types include the kind of file the job gave. The registry test checks each page of each tool:
  - at most three steps, no duplicates, and none of the tool's own pages;
  - each published step accepts a kind of file that page can give;
  - a page that can give a PDF names at least one published step;
  - a page that can give a picture lists Image to PDF.
- **By the kind of file the job gave.**
  - A PDF result lists PDF tools.
  - A single JPG or PNG lists Image to PDF, at `/image-to-pdf`, which takes both (owner, 7 Dec 2026, "Link Image to PDF"). That covers PDF to JPG and PNG on a one-page file and Extract images with one picture.
  - A text file lists none: no published tool takes text.
  - **A zip lists none** (owner, 12 Nov 2026, "A zip result shows no next steps for now").
  - A job that gave no new file lists none.
  - A result still over a page's target size lists its next steps, since it is a file.
- **The first lists, drafts for the owner.** Design decision 4 has the table for all 25 published tools. Two examples:
  - Merge PDF lists Compress PDF, Add page numbers and Protect with a password, as `design/screens/merge-pdf-done.html` draws it.
  - Protect with a password lists only Compress PDF. Of the tools that keep a password, Compress PDF and Compress to a target size, Compress PDF needs no target chosen.
- **Once a handover exists** (`add-tool-handover`), the links open the next tool with the file loaded and the "Download the file first" sentence goes.
- **The Privacy draft** gains one paragraph, marked as a draft, about what following a next step can tell GitHub:
  - A link shows only when a job gave one file: never for a zip, text or no new file.
  - On Split PDF, one file means the file had one page.
  - On PDF to JPG and PNG, one picture means the file had one page; on Extract images, it means the file held exactly one picture this tool copies. Extract images uses the same link for a JPG and a PNG.
  - On a Compress to a target size page, the links show whether or not the target was reached.
  - The time of the request tells roughly when the job finished.
  - What GitHub learns, it learns for example through the address the browser sends. Dropping that header (`rel="noreferrer"`) would not stop requests being linked by IP address and timing.
  - Nothing of the file goes with it.

  The existing Repair paragraph is reworded the same way. Each statement has a unit guard.

### Scope

- **Shared code only:**
  - the registry type and each published tool's `nextSteps`;
  - a query in `src/tools/queries.ts` that builds a page's list at build time, sharing one private helper with `relatedItems`;
  - the result's extension added to `ResultInfo` in `src/widget/state.ts`;
  - a plain rule in `src/widget/next-steps.ts` that picks, from the page's list, the links that take that extension;
  - `ToolWidget` and `ToolWorkspace` passing the list on, and `Result` drawing it;
  - the two Privacy draft paragraphs;
  - `design/screens/merge-pdf-done.html` brought in line;
  - tests, including one shared e2e link check (`expectPlainLink`) used by the Repair link's helper and the new one.
- **Out of scope:**
  - the in-memory handover (`add-tool-handover`);
  - next steps for a zip (owner, 12 Nov 2026) and for text;
  - opening the next tool in a new tab (owner question 3);
  - any change to engines, the worker, the page text below the tool, related tools or hub pages;
  - the other launch items.

### `SPEC.md` sections

- "Tool page anatomy", part 6 (Result); "States every tool handles", Done.
- "Rules for the code", 1 (one registry) and 5 (handover; departed from for now by the owner's 7 Dec 2026 "Plain links now").
- "Privacy, limits and security", Browser tools and Whole site (no request carries the file; nothing stored).
- "Look and feel", the 4 Dec 2026 Tool workspace look, "How the words should read", "Banned patterns".
- "Definition of done", Each tool (keyboard alone, screen reader, the no-upload test) and The site (page weight).

This is not a tool and has no catalogue position. It is a shared piece every tool's "Definition of done" needs, and a launch item (owner, 6 Dec 2026).

## Where files are processed, and new requests

Nothing about where files are processed changes. No engine, worker or library changes.

No request is added:

- The links are drawn from words already in the page.
- The site asks for no prefetch.
- Nothing is fetched until the visitor follows a link. That starts a `GET` for the next tool's page, then only the files that page loads before a pick. None of these requests carries file contents, a file name or a password.

Which of the site's files a page fetches still never depends on the file (owner, 22 Nov 2026).

Page weight:

- Before a pick, each tool page grows only by its list in the island's props, about 0.1 KB by gzip.
- After a pick, the workspace chunk grows by the drawing code.

Design "Page weight" has the figures and the points at which to stop and ask.

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Next steps as plain links, and "Keep, say so" (7 Dec 2026):** questions 1 and 6 of this change's first draft, and Repair question 11.
- **A single picture links Image to PDF (7 Dec 2026):** question 4 of this change's first draft, "Link Image to PDF". When PDF to JPG and PNG or Extract images gives one picture, the result lists `/image-to-pdf`.
- **A zip result shows no next steps for now (12 Nov 2026).**
- **Repair PDF: a plain link for now (28 Nov 2026):** the model for the links and their words.
- **Requests must not depend on the file (22 Nov 2026).**
- **Tool workspace look (4 Dec 2026).**
- **Launch items first (6 Dec 2026).**

### New questions for the owner (defaults used; none blocks the build)

Questions 1, 4 and 6 were answered on 7 Dec 2026, so the numbers below keep their first-draft order.

2. **Which next steps each tool lists.** The table in design decision 4, at most three each, reviewed with the page text. Compress to a target size lists Fill a form, Sign PDF and Protect with a password, for the forms and portals its pages are written for. A signed, filled or protected file can pass the target again: signing or filling first and compressing last is the usual order, and the result gives no warning. Default: as drafted.
3. **Same tab or new tab.** A link followed in the same tab leaves the result page, so a visitor who has not downloaded loses the result; the sentence says to download first. A new tab keeps the result but opens a tab, which `SPEC.md`'s plainer-option rule and phone use argue against. Default: same tab, as the Repair link.
5. **Protect with a password lists only Compress PDF.** Compress PDF and Compress to a target size both keep the password; every other tool gives back a file with no password. Keep Compress PDF alone, as it needs no target chosen, or also link one Compress to a target size page? Default: Compress PDF alone.
7. **Words.** "Do something else with this file" and "Download the file first. Then open one of these tools and choose the file there." Default: as drafted, reviewed with the page text in issue #7.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-page`:
  - the result block names its next steps;
  - "Handover between tools" keeps the in-memory handover for when `add-tool-handover` is built, and says what the result offers until then;
  - new requirements for the next steps' choice by kind of file, their words and place, keyboard and screen reader use, and the cases with none.
- `tool-registry`: next steps are chosen in the registry, with the per-page checks the registry test makes.
- `privacy`: next steps carry nothing of the file and add no request before they are followed. The Privacy draft says what following a next step or the Repair link can tell GitHub.

## Impact

- **Code:**
  - `src/tools/registry.ts` (the type and 25 tool entries) and `src/harness/tools.ts` (empty lists);
  - `src/tools/queries.ts`;
  - `src/widget/state.ts` and `src/hooks/useToolRun.ts` (the result's extension);
  - a new `src/widget/next-steps.ts`;
  - `src/pages/[slug].astro`, `src/components/ToolWidget/`, `src/components/ToolWorkspace/` and `src/components/Result/`;
  - `src/pages/privacy.astro`;
  - `design/screens/merge-pdf-done.html` and its two screenshots.
- **Tests:**
  - unit: `tests/unit/registry.test.ts`, `queries.test.ts`, a new `next-steps.test.ts`, `privacy-page.test.ts`;
  - e2e: a shared `tests/e2e/plain-link.ts` used by `repair-link.ts` and a new `next-steps.ts`, called from every tool's result test;
  - a following test and a no-upload check in `merge-pdf.spec.ts`.
- No dependency, engine, worker, built engine file or `check:worker` rule changes.
