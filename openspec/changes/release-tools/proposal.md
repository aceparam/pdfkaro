# Release the held tools and show the Privacy page

## Why

On 30 Dec 2026 the owner, shown a list of what was left (approve the Privacy page or change it; release the tools at once or one by one, keeping Pages per sheet and Booklet back; merge pull request 95), answered through their other Claude session: "u just do everything urself and let me know when we are ready to update cloudflare". This change does what that answer covers inside the repository. The owner still uploads the site.

It releases tools of `SPEC.md` "Tool catalogue", phases 2 and 3, and meets "Whole site": "The Privacy page says in plain words what happens to a file for each kind of tool".

## What Changes

- 27 tools on 33 pages lose their `held` mark. The published site has 41 tools on 50 pages, and a "Read and check" group.
- Pages per sheet and Booklet stay held, as the owner was told: they hold the whole plain copy of a file for the job.
- Insert blank pages and Interleave two scans let their copies go before the last write. Before that they used more memory than any other tool.
- The Privacy page is finished, built, linked in the footer and in the sitemap. The draft line goes.
- "Organise pages" shows words that name neither held job. The other groups' launch words go, as nothing in them is held.

## Not in this change

Offline support, adverts, accounts and any server tool stay off. Changes, Known problems and Contact stay hidden. No other tool's code changes.

## Capabilities

### Modified Capabilities

- `tool-registry`: which tools are held.
- `look-and-feel`: the Privacy page is one of the site's pages.
- `privacy`: what the page may claim about checks not yet made.

## Impact

`src/tools/registry.ts`, `src/site.ts`, `src/pages/privacy.astro`, the Privacy text, tests, `DEPLOY.md`. Two engines let memory go sooner, with the same output. No dependency or request changes. Every file is still processed in the browser.
