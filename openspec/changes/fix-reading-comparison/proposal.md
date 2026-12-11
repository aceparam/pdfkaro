# Proposal

## Why

This is a shared fix for every tool that reads PDFs, not a new tool, and it takes no catalogue position. Since `fix-page-tree-counts` (`CLAUDE.md` entry 59) the tool worker compares PDF.js's page count and its first and last pages with qpdf's walk of the page tree, so the pages a visitor sees are the pages written. It makes that comparison at reading only when PDF.js's set has already arrived in that worker (`pdfjsAgrees` in `src/workers/worker-core.ts`, `!postedPrepared` → `'unknown'`). When the reading finishes first, the reading is posted with no comparison, and only the pages drawn later in that same worker are compared.

So which happens depends on a race between the reading and PDF.js's 1.3 MB arriving:

- **Time.** With `fix-listing-estimate` the 110 MB file's row shows about 533 ms later in Chromium on localhost (798 → 1,331 ms), because the estimate's 18 ms moved the reading from just before PDF.js to just after. On a real link the order depends on the link and the file. The owner chose "Accept, fix later" (11 Dec 2026): a small change so one behaviour holds every time, never posting an outcome and then taking it back (architect).
- **A gap.** When the reading wins, nothing is compared until a page is drawn in that worker. A reading worker is started again after a job, after a thumbnail passes its 10 s limit and after Cancel; the new worker has no walk, so its drawings are not compared (spec scenario "A reading worker started afresh", which says the comparison at reading "has already been made", true only when PDF.js had arrived). A crafted file whose first thumbnail runs past its limit can then be shown with pages PDF.js finds but qpdf does not write.

It refines `SPEC.md` "Privacy, limits and security" (hostile files) and "States every tool handles" (Damaged), and the 7 Dec 2026 owner decisions on the page-tree check.

## What Changes

- **Always compare at reading.** A reading whose outcome is ready with a walk waits for the pick set to settle, held to the same limit (`settleHoldMs`, 60 s) a reading failure already waits for, and then compares, before the outcome is posted. Same, unknown (PDF.js could not open the file within its bounds, or a page could not be found, or PDF.js's set failed to load) and different behave exactly as the comparison does today: different makes the outcome damaged, with the Repair link.
- **The reading's comparison never changes a posted outcome.** The outcome is posted once, after the comparison. Separately, as since `fix-page-tree-counts`, a page drawn later in that worker is still compared (`tree-mismatch`) and can still mark the file damaged: that can happen for a page other than the first and last, or, past the hold, for any page, the one case where the first and last pages are compared only at drawing.
- **One hold per worker.** The wait is held to one 60 s deadline for the whole worker, shared with reading failures, so a several-file tool or a password typed again never waits a second hold.
- **Past the hold** (PDF.js's set not settled within 60 s, a very slow link) the outcome is posted uncompared, decided by the qpdf check, and drawings in that worker are compared as today: a named rare case, the same one the reading-failure path already has.
- **Tests.** `tests/unit/page-tree-worker.test.ts`'s "a reading never waits for PDF.js" becomes "a reading waits for PDF.js's set, held to the limit": posted only after the set arrives, compared; posted uncompared after the hold. The existing comparison cases keep their outcomes. Every fixture's reading outcome is unchanged.

Out of scope, each with its reason:

- **Comparing every page at reading:** opening every page costs time on long files; first, last and the count are what the check was built on, and drawings are compared as they are drawn.
- **A walk in a restarted worker:** it would need a second qpdf reading; with the comparison always made at reading, a restarted worker never shows a file whose count, first or last page PDF.js reads differently, for every reading that settles within the hold and that PDF.js can compare. **Middle pages drawn in a fresh worker are still not compared** (after a job and "Go back to your file", Cancel, a new read stopping a drawing, or a thumbnail past its limit): a file whose count and ends agree but whose middle page PDF.js reads differently (the recovery reading of a broken cross-reference table, left for later in `fix-page-tree-counts`) can still be previewed wrongly there. Closing it (the page holding the walked object numbers and sending them with drawings) needs its own change with privacy review; recorded as a known limit and owner question 2 (security, stage 1).
- **The page side:** no message, word, state or component changes. The row stays on "Getting ready" until the outcome is posted, as today.
- Any change to what the walk checks, the bounds, the words, or which files are turned away.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: "PDF.js finds pages as qpdf does" — the comparison is made at every ready reading, after the pick set settles (held to the limit), instead of only when PDF.js happens to be ready; the "not yet ready" and "started afresh" scenarios follow.

## Impact

- **Code:** `src/workers/worker-core.ts` (`pdfjsAgrees` waits for `settledOrHeld()` and compares when settled; its comment); `tests/unit/page-tree-worker.test.ts`. No engine, page, message or registry change.
- **Where files are processed:** in the browser, in the tool worker. No network request is added, removed or moved: the same set is fetched after every pick in the same order; only when the reading's answer is posted changes.
- **Time:** a ready PDF reading is posted once PDF.js's set has arrived and the file has been opened in PDF.js (about 0.5 s on the 110 MB file, a few milliseconds on small files). On a first pick over a slow link, the row waits for PDF.js's set as well as qpdf's; both are fetched at once after the pick, so the wait is the difference in their arrival, measured at build. Later picks find both cached.
- **Built files and weight:** no new built file; the tool worker changes by a few bytes.
- **Page words:** none. **Privacy:** nothing changes; the Privacy draft needs no new sentence.
- **Owner decisions used:** "Accept, fix later" (11 Dec 2026), and the owner's standing instruction of 11 Dec 2026 to decide such questions and ship. **Assumed default used, recorded as an owner question:** compare at reading (waiting for PDF.js) rather than only at the first drawing, because the drawing route cannot close the restarted-worker gap without a second qpdf reading.
