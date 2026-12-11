# Proposal

## Why

This is a shared fix for every tool that reads PDFs, not a new tool, and it takes no catalogue position. Since `fix-page-tree-counts` (`CLAUDE.md` entry 59) the tool worker compares PDF.js's page count and its first and last pages with qpdf's walk of the page tree, so the pages a visitor sees are the pages written. It makes that comparison at reading only when PDF.js's set has already arrived in that worker (`pdfjsAgrees` in `src/workers/worker-core.ts`, `!postedPrepared` → `'unknown'`). When the reading finishes first, the reading is posted with no comparison, and only the pages drawn later in that worker are compared, page by page.

So which happens depends on a race between the reading and PDF.js's 1.3 MB arriving. With `fix-listing-estimate` the 110 MB file's row shows about 533 ms later in Chromium on localhost (798 → 1,331 ms), because the estimate's 18 ms moved the reading from just before PDF.js to just after; on a real link the order depends on the link and the file. The owner chose "Accept, fix later" (11 Dec 2026): a small change so one behaviour holds every time (always compare at reading, or always at the first drawing), never posting an outcome and then taking it back (architect).

The first plan chose "always at reading", waiting for PDF.js. The browser checks showed that this breaks the tool-page requirement "A thumbnail never holds up the job" (SPEC.md "States every tool handles"; "Each tool, never blocks the page"): with PDF.js held back, Merge PDF's main button waited for it (three `thumbnails.spec.ts` checks and others failed). By the panel's rule the requirement citing `SPEC.md` wins, so this change takes the other route.

It refines `SPEC.md` "Privacy, limits and security" (hostile files) and "States every tool handles" (Damaged), and the 7 Dec 2026 owner decisions on the page-tree check.

## What Changes

- **A reading never waits for PDF.js and is never changed by it.** The reading's outcome is decided by the qpdf check alone and posted at once, every time; the walked ids are kept in the worker.
- **Always compare at the first drawing.** The first time a file is drawn in the worker that read it (a thumbnail or Edit PDF's preview, of any page), PDF.js's page count and its first and last pages are compared with the walk, on the document the drawing has opened anyway, before the page itself. A difference gives no picture and shows the file's damaged notice with the Repair link (`tree-mismatch`, as since `fix-page-tree-counts`). Later drawings compare the page drawn, as today. A new reading of the file compares again.
- **One hold per worker for reading failures.** `settledOrHeld()` started a new 60 s timer at each call, so several damaged files on a link that never delivers PDF.js each waited 60 s (architect and security, stage 1). It now has one deadline per worker, latched once passed.
- **Tests.** `tests/unit/page-tree-worker.test.ts`: the reading posts at once and opens nothing in PDF.js, even when PDF.js would count other pages; the first drawing compares the ends once and then the page; differences at the first drawing (count, first, last; thumbnail and preview) give `tree-mismatch`; a document PDF.js cannot open leaves the qpdf check to decide; a new reading compares again; one hold for failures. The tests fail against `main`'s worker first.

Out of scope, each with its reason:

- **Comparing every page:** opening every page costs time on long files; drawings compare the page they draw.
- **A walk in a restarted worker:** it would need a second qpdf reading, or the page holding the walked object numbers (privacy review). A worker started afresh (after a job and "Go back to your file", Cancel, a new read stopping a drawing, or a thumbnail past its limit) compares nothing, as today; a file first drawn there is not compared at all (owner question 2).
- **The page side:** no message, word, state or component changes.
- Any change to what the walk checks, the bounds, the words, or which files are turned away.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: "PDF.js finds pages as qpdf does": the comparison of the count and the first and last pages moves from "at reading, when PDF.js is ready" to "before the file's first drawing in the worker that read it", every time; one hold per worker for reading failures.

## Impact

- **Code:** `src/workers/worker-core.ts` (`pdfjsAgrees` removed; `sameTree` before each drawing; `comparedEnds`; `settledOrHeld` with one deadline); `tests/unit/page-tree-worker.test.ts`. No engine, page, message or registry change.
- **Where files are processed:** in the browser, in the tool worker. No network request is added, removed or moved.
- **Time:** a reading is posted as soon as the qpdf check is done, every time (the 110 MB file's row back to about 0.8 s on localhost); the first drawing of each file asks PDF.js for two more page objects, on a document it has opened anyway; Merge PDF no longer opens each file twice when PDF.js was ready at reading.
- **Built files and weight:** no new built file; the tool worker changes by a few bytes.
- **Page words:** none. **Privacy:** nothing changes; the Privacy draft needs no new sentence.
- **Owner decisions used:** "Accept, fix later" (11 Dec 2026), and the owner's standing instruction of 11 Dec 2026 to decide such questions and ship. **Recorded as owner questions:** (1) a damaged notice can now follow a ready row once the first thumbnail is drawn, for crafted files only, as it already could for later pages; (2) a file first drawn in a restarted worker is not compared.
