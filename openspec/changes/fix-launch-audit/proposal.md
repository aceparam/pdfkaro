# Proposal

## Why

The last agent-side launch item (the owner's "Launch items first" of 6 Dec 2026: Lighthouse, the speed targets and a full banned-pattern pass) was audited on 9 Dec 2026. The audit found one deduction and three small gaps, all fixed here with no change in what any tool does:

1. **Every page logged a console error** for the missing `/favicon.ico`, Lighthouse's only Best Practices deduction (96). `SPEC.md` "Icons: None by default" rules out a visible icon. The owner chose "Blank icon file" (9 Dec 2026): an empty icon of the site's own is linked, so no icon shows and nothing is asked for that is not there.
2. **Sign PDF's text under the tool was 514 words**, over `SPEC.md`'s 250 to 500. No test checked every page's length; only Edit PDF's and Extract images' own tests did.
3. **Seven one-file tools said "Files stay on your device."** (Split PDF, Extract pages, Delete pages, PDF to JPG, PDF to PNG, PDF to text, Extract images), left for later since `add-delete-pdf-pages` (CLAUDE.md entry 4). The other one-file tools already say "Your file stays on your device."
4. **Extract pages and PDF to JPG had no own-task 100 ms check** in `performance.spec.ts`, unlike PDF to PNG, Split PDF and the others.

### Audit results (9 Dec 2026, recorded here, not changed by this change)

- **Lighthouse 12.8.2, mobile emulation**, on `/`, `/privacy`, `/organise-pages`, `/merge-pdf`, `/sign-pdf`, `/jpg-to-pdf`, `/pdf-to-text`, `/edit-pdf`, `/fill-pdf-form` and `/compress-pdf`: Performance 99 to 100; Accessibility 100; Best Practices 96 before the icon, 100 after (checked again on `/` and `/merge-pdf` on this branch, `errors-in-console` passing with no items); SEO 100 except `/privacy`, which carries `noindex` on purpose while it is a draft.
- **Speed:** LCP 0.9 to 1.8 s on Lighthouse's simulated mid-range mobile, CLS 0, TBT 0. This is Lighthouse's emulation, not a real mid-range Android phone; a check on a real phone is added to issue #7.
- **Page weight (`npm run weigh`):** heaviest `/sign-pdf` at 81.1 KB gzip, under the 100 KB budget. The icon link adds about 21 to 28 B gzip to each page; the icon itself (1,150 B, fetched once and cached) is not counted, as the weigh script counts scripts and stylesheets.
- **Performance project:** 21 of 21 own-task checks passed, plus the two added here.
- **Banned-pattern pass** over every page at 360 px and 1280 px: nothing found.

## What Changes

- `public/favicon.ico`: a 16 by 16, 32-bit ICO whose every pixel is fully see-through (1,150 bytes), linked from `src/layouts/Base.astro` on every page, the 404 page included, through `withBase`. A 0-byte file also passed Lighthouse in Chromium; the valid icon was chosen so no browser meets an icon it cannot decode.
- `src/content/tools/sign-pdf.md` trimmed from 514 to 499 words without losing a fact (repetition in the upload and password answers), still marked as a draft.
- A shared unit test, `tests/unit/page-text-length.test.ts`: one text file per published page, each 250 to 500 words, counted as the per-tool tests count. All 33 pass.
- The seven one-file pages say "Your file stays on your device."; a registry test ties the clause to the picker's own rule (`multiple`) on every browser tool page.
- `performance.spec.ts`: own-task 100 ms checks for PDF to JPG (list and convert the 500-page file) and Extract pages (list, take three pages, extract).

### Scope

- **Changed:** `public/favicon.ico` (new), `src/layouts/Base.astro`, `src/tools/registry.ts` (seven sentences), `src/content/tools/sign-pdf.md`, tests (`registry.test.ts`, `page-text-length.test.ts`, `site.spec.ts`, `performance.spec.ts`, and the sentence in `pdf-to-text.spec.ts`, `pdf-to-images.spec.ts`, `extract-images.spec.ts`), and spec deltas for `pdf-to-images`, `pdf-to-text`, `extract-images`, `look-and-feel` and `tool-page`.
- **Out of scope:** any engine, worker or widget behaviour; the 27 sentences over 35 words found in the page texts (for the owner's text review, issue #7); the About page and the owner's launch steps.
- **Processing and requests:** browser tools as before. One request is added on every page: the browser's own fetch of the linked icon from the site, which replaces its fetch of the missing `/favicon.ico`. It carries nothing of any file and does not depend on one. No request is added after a pick.

### `SPEC.md` sections

"Look and feel" (What to build: Icons), "Tool page anatomy" 2 (one sentence), "SEO" (Every tool page: text under the tool), "Performance", "Banned patterns" and "Definition of done, The site". Not a tool; no phase or catalogue position.

### Owner decisions and questions touched

- **"Blank icon file" (owner, 9 Dec 2026):** followed as given.
- **Page text review (issue #7):** the Sign PDF trim and the 27 long sentences go to the owner's review.
- No Open decision is touched.

### Follow-ups (not in this change)

- Two fixed-limit performance checks near their limits under CI load (`/jpg-to-pdf`'s 200 pictures, Repair PDF's 500-page file): judge them against a same-run reference, as entries 53 and 54 did, in their own fix.
- Field Web Vitals (real visitors' LCP, CLS, INP) can only be measured after launch; a real mid-range Android phone check goes to issue #7.
- 27 sentences over 35 words in the page texts, listed for the owner's text review.
