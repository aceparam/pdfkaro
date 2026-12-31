# Groups first on the home page

## Why

With 41 tools published, the home page's group boxes hold 4 to 10 entries each. Every row of boxes is as tall as its tallest, so short boxes leave gaps and one stands alone. The owner noticed it on 31 December 2026, was shown eight layouts, and chose: "option 6 looks good" (seven groups first, tools on the next page).

## What Changes

- The home page shows the seven groups as boxes of one height in each row: the group's name as a link to its hub page, a few words, and how many tools it has. The whole box can be pressed.
- Typing in "What do you need to do?" lists the matching tools under their groups, as today, in place of the few words.
- Every tool stays in the served HTML as a link, hidden until something is typed. With no script, the group links reach every tool.
- Each group in the registry gains `intro`, its few words (drafts for the owner).
- The 404 page's link reads "See all tools".

It departs from `SPEC.md` "What to build" ("every tool as a text link under their seven group headings, each with a one-line description") on the owner's word.

## Impact

- Specs: `look-and-feel` (Boxes, Home page), `seo` (Home page links to every tool), `tool-registry` (a group's few words).
- Code: `src/components/ToolDirectory/`, `src/pages/index.astro`, `src/pages/404.astro`, `src/tools/registry.ts`, `queries.ts`, `filter.ts`. No engine, worker, dependency or request changes.
