# Add a Cloudflare Pages target

## Why

The site is published only as a GitHub Pages preview. On 22 Dec 2026 the owner asked for PDFkaro to be prepared for deployment on Cloudflare, as a build that can be uploaded by hand, "without connecting GitHub or granting new OAuth access", with nothing deployed, bought or installed. This settles "Hosting for launch" in `CLAUDE.md` as Cloudflare. It implements `SPEC.md` "Hosting" (a static site on any CDN host), "Whole site" (a Content Security Policy and a true Privacy page) and "Build phases", phase 1.

## What Changes

- A new command, `npm run build:cloudflare`, builds the launch site for one real `https` address, checks it, and writes one zip for the Cloudflare dashboard's Direct Upload. It refuses to run without that address, under a sub-path, or with test pages. With `-- --all-tools`, which the owner asked for on 30 Dec 2026, it packs every tool, held ones included, under another zip name.
- The upload carries a `_headers` file: no framing, no type guessing, long caching for files whose names change with their contents, and `noindex` on every `pages.dev` address.
- The Privacy draft names the host the build is for. The GitHub Pages preview keeps its words; the Cloudflare build names Cloudflare and describes its caching.
- A local stand-in for the host, written from Cloudflare's published rules, runs the launch end-to-end tests on the uploaded files, and a read-only check looks at a published address after the owner uploads.
- `DEPLOY.md` gives the owner the exact steps.

## Capabilities

### New Capabilities

- `deployment`: what the Cloudflare upload holds, what it refuses, its headers and how it is checked.

### Modified Capabilities

- `look-and-feel`: the footer links only the site pages that have been written or drafted.
- `quality-gates`: the Privacy draft's paragraphs are checked by unit tests while the page is not built.
- `privacy`: three requirements that name GitHub, or its cache lifetime, now name the host the build is for.

## Impact

- No tool, page layout, script, engine or dependency changes. No request is added. Every file is still processed in the browser.
- Page text: the Privacy draft's sentences about the host, in the Cloudflare build only (listed in `design.md`). The draft still waits for the owner.
- The work stays local. A push to a `claude/` branch publishes the GitHub preview and makes CI install packages, so nothing is pushed until the owner says so, and the CI edit is recorded as not run. Only packages and browsers already on the machine are used; a missing one is reported, not installed.
- About holds the owner's own words (23 Dec 2026) and is linked. The site pages nobody has written (Changes, Known problems, Contact) and the Privacy draft, which the owner has not approved, are hidden in every build: not linked and not built (owner, 22 Dec 2026).
- An upload to a `pages.dev` address is a trial. It is `noindex` there. Being found in search needs the owner's own domain and a new build for it.
- Out of scope: deploying, a Cloudflare account setting, a domain, a workflow that deploys, Wrangler or any other package, the Changes, Known problems and Contact pages.
- Owner questions touched: hosting (settled by the request), domain (not bought; the owner gave `https://pdfkaro-cen.pages.dev` on 22 Dec 2026 as the target), the Privacy draft (still a draft).
