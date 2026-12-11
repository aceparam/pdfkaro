# Design

## Context

`src/workers/worker-core.ts` reads a file for a tool (`inspect` message). For a PDF engine whose reading gives a ready outcome with walked page ids (`splitWalked`), it keeps the ids in `walkedFor`. On `main` it then calls `pdfjsAgrees`, which returns `'unknown'` at once unless the pick set (the engine, its read set and PDF.js's draw set) has already settled in this worker; when it has, it opens the file in PDF.js, compares the count and the first and last page objects with the walk, and closes the document, so `'differs'` turns the outcome into `damaged`. Thumbnails and previews drawn later in that worker compare the page drawn (`samePage`) and post `tree-mismatch`, which the page shows as the file's damaged notice (tool-page, "A page tree that fails the check"). A restarted worker has no walk.

A reading failure waits for the set, `if (phase === 'read') await settledOrHeld();`, held to `settleHoldMs` (60 s), with a new timer at each call.

The tool-page requirement "A thumbnail never holds up the job" (SPEC.md "States every tool handles"; "Each tool, never blocks the page") wants the main button usable as soon as every file is read, whether or not thumbnails can be drawn.

## Goals / Non-Goals

**Goals:**

- One behaviour every time: the reading's outcome never depends on whether PDF.js arrived first, and is never changed afterwards.
- The count and first and last pages compared for every file that is drawn in the worker that read it, before any of its pages is shown.
- No request, message, page, word or engine change; nothing waits for PDF.js that did not before.

**Non-Goals:**

- Comparing pages other than the first, the last and the page drawn.
- Keeping walks across worker restarts.
- Changing the hold, the thumbnail limit or any bound.

## Decisions

1. **Compare at the first drawing, not at reading.** `pdfjsAgrees` is removed. Before every drawing (thumbnail or preview), on the drawing chain, after `keptFor` has opened the document, `sameTree` compares, the first time this file is drawn in this worker, page 1 and the last page (and through `samePage` the count) with the walk; then the page drawn. `comparedEnds` records the files whose ends both agreed (an end PDF.js could not give is asked again at the next drawing; security, optional); a new reading of the file, or `forget`, clears it.
   *Alternative tried first: always compare at reading, waiting for PDF.js (held to 60 s).* Built and run: Merge PDF's main button then waited for PDF.js when it was held back, failing `thumbnails.spec.ts` "with PDF.js held back, Merge and download merges at once" and others, against tool-page "A thumbnail never holds up the job". That requirement cites `SPEC.md`; by the panel's rule it wins over the architect's preference, so this route was taken instead.
   *What the owner's "never taking back" means here:* the reading's outcome is never changed. A mismatch found at drawing is a separate message, `tree-mismatch`, already shown for later pages since `fix-page-tree-counts`; on a crafted file a ready row can now become the damaged notice once its first thumbnail is drawn, before any picture of it is shown (owner question 1).

2. **On the document the drawing opened.** The comparison uses the kept document (`keptFor`), so no second open: Merge PDF on `main`, when PDF.js was ready at reading, opened each file once to compare and again for its thumbnail.

3. **Unknown stays unknown.** A document PDF.js cannot open within its bounds, or an end it cannot find: no picture or a picture as before, and the qpdf check alone decides, as today.

4. **One hold per worker for reading failures.** `settledOrHeld()` gets one deadline per worker, started at its first call and latched once passed, answering `'settled'` or `'held'`; later failures in that worker post at once (architect and security, stage 1, found the per-call timer; it matters now only for failures, which several damaged files on a slow link could meet one after another).

## Effect on weight, WebAssembly and requests

- Tool worker: a few bytes. No built file added or removed. Page weights unchanged.
- When WebAssembly is fetched: unchanged.
- Requests: unchanged in kind and order; nothing new waits for PDF.js. The uniform-requests and no-upload tests must pass unchanged.

## Threats considered

- **Malicious PDF built to show other pages than are written** (decoy linearization, lying counts, kids PDF.js and qpdf read differently): the count and both ends are compared for every file drawn in its reading worker, before any page of it is shown, whatever arrived first; on `main` this happened only when PDF.js was ready at reading.
- **Not closed, and wider than on `main` (security, re-review):** on `main` a file read after PDF.js had settled (the usual case on a cached or fast link) had its count and ends compared at reading, so a later restarted worker drawing it was covered for those. Now a file first drawn in a worker started afresh (after a job and "Go back to your file", Cancel, a new read stopping a drawing, or a thumbnail past its limit, including a crafted page made slow on purpose) has no walk there and is not compared; neither is a middle page PDF.js reads differently (a broken cross-reference table PDF.js recovers) once the ends agree. For example on Merge PDF, a file whose page is crafted to pass the thumbnail time limit ends the worker, and a decoy file listed after it is then drawn uncompared in the new worker: a misleading picture, with nothing leaked, and the merged file holds qpdf's pages. Owner question 2, to be weighed when the later change sends the walked ids with each drawing.
- **A page PDF.js finds but with no object of its own** gives `'unknown'` from `samePage`, as today; telling this from a cap refusal needs `pageRef` to say which, left for later (security, stage 1 optional).
- **A file built to make the comparison slow:** two page lookups on an open document, under the thumbnail cap's bounds and the thumbnail's own time limit; past the limit the worker is ended and the box stays blank.
- **Oversized file:** no extra open; the reading no longer opens a 110 MB file in PDF.js.
- **Hostile file name:** not touched.
- **Passwords:** PDF.js's worker gets a protected file's password only when it draws the file, as for every thumbnail; it no longer gets it at reading. The Privacy draft's sentence (both workers get it) stays true.

## Risks / Trade-offs

- **A damaged notice after a ready row, on crafted files:** see decision 1 and owner question 1. Ordinary files are never affected: their trees pass and PDF.js agrees (every fixture checked).
- **The first drawing of each file asks for two more page objects:** small next to drawing the page.
- **A tool page that draws no thumbnail** (none today: every PDF tool draws each listed file's first page) would compare nothing; jobs that draw with PDF.js compare on their own (unchanged).

## Owner questions

1. On a crafted file whose page tree PDF.js reads differently, the row first shows as ready and becomes the damaged notice when its first thumbnail is drawn (before any picture of it is shown), instead of being damaged at reading only when PDF.js happened to be ready. Accept? Default: yes (the agent's choice under the 11 Dec standing instruction; waiting for PDF.js at reading would hold the main button, against "A thumbnail never holds up the job").
2. A file first drawn in a restarted worker, and middle pages PDF.js reads differently once the ends agree, are not compared; the first is wider than on `main`, where files read after PDF.js arrived were compared at reading. Close it in a later change (the page holding the walked object numbers and sending them with each drawing, after privacy review), or accept as a known limit? Default: a later change (the agent's choice).

## As built

- **Route.** The first route (every ready reading waits for the pick set, held, then compares) was built and dropped: the browser checks failed eight tests, among them `thumbnails.spec.ts` "with PDF.js held back, Merge and download merges at once", against tool-page "A thumbnail never holds up the job", which cites `SPEC.md` and so wins over this change's first wording. The second route, comparing at the first drawing, is what ships (decision 1).
- **Worker.** `pdfjsAgrees` removed. A ready reading only records the walked ids and posts its outcome at once; it opens nothing. Before every thumbnail and preview, `sameTree` compares the count and the first and last pages once per file on the kept document (`comparedEnds`, marked only when both ends are `same`, so an unknown end is asked again at the next drawing; cleared by a new reading of that file and by `forget`), then the page drawn as before. `settledOrHeld()` keeps one deadline per worker (`holding`), used only on the reading-failure path.
- **Scenario titles.** The spec delta keeps the old scenario titles "PDF.js counts other pages at reading" and "PDF.js not yet ready at reading", with new bodies, because `openspec validate --strict` refuses a MODIFIED requirement that drops a scenario name; a rename was also refused.
- **Failing first.** `tests/unit/page-tree-worker.test.ts` has 22 tests; run against `main`'s `worker-core.ts`, 8 fail (the reading opening PDF.js and posting late, the ends compared once, a first or last page difference at the first drawing of page 2, the preview, the ends re-asked when unknown, the ends compared again after a new reading) and the one-hold test fails (each reading restarted the 60 s hold).
- **Readings unchanged.** The `engine-loads` shards run every PDF engine against every fixture through the worker's outcome path; all pass with no changed outcome.
- **Checks.** Lint, type check, build, `weigh`, `check:worker`, `check:csp`, `check:seo` and `npm run spec` pass. Full unit suite 133 files, 4,389 tests passed. Browser checks (`page-tree`, `uniform-requests`, `no-upload`, `thumbnails`, `merge-pdf`, `edit-pdf`, phone and desktop) 207 passed. `uniform-requests.spec.ts` `/compress-pdf-to-2mb` ("the same files after every pick and every job") failed in one earlier run; repeated four times it failed 2 of 4 on this branch and 2 of 4 on `main`'s build alike, the known gap of CLAUDE.md entry 37; it passed in the full run.
- **Timings** (Chromium, localhost, cached, best/median/worst of three, from the pick to the row's text; the wait polls in about 0.5 s steps, so differences under that do not show): `text.pdf` on Delete pages main 816/822/830 ms, branch 823/823/824; the 110 MB file main 823/824/831, branch 819/819/823; the 110 MB file with PDF.js held 3 s main 820/824/827, branch 814/822/825 (no reading waits for PDF.js on either build in this run; on `main` the late order of `fix-listing-estimate`'s record did not recur); Merge PDF with 20 files main 829/830/1,342, branch 821/824/837; with 50 files main 1,844/1,845/1,846, branch 1,336/1,344/1,347 (one wait step quicker: no reading opens PDF.js). First pick on Fast 3G: `text.pdf` main 14,444, branch 14,421; Merge 50 main 14,441, branch 14,945 (one run each, one wait step, network noise).
- **Size.** Tool worker 8,785 → 8,709 B gzip; most fetched after a pick 2,135.8 KB (56 files); no built file added or removed; before a pick unchanged.
