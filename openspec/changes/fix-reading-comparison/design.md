# Design

## Context

`src/workers/worker-core.ts` reads a file for a tool (`inspect` message). For a PDF engine whose reading gives a ready outcome with walked page ids (`splitWalked`), it keeps the ids in `walkedFor` and calls `pdfjsAgrees`, which returns `'unknown'` at once unless `postedPrepared` is true, that is unless the pick set (the engine, its read set and PDF.js's draw set) has already settled in this worker. When it has, `pdfjsAgrees` opens the file in PDF.js on the drawing chain (`oneAtATime`), compares the count and the first and last page objects with the walk, closes the document and answers `'same'`, `'differs'` or `'unknown'`; `'differs'` turns the outcome into `damaged`.

A reading failure already waits for the set: `if (phase === 'read') await settledOrHeld();` before posting `failed`, held to `settleHoldMs` (60 s, `src/workers/messages.ts`), so the page never ends a worker while the set's files are still arriving. The page asks for no thumbnail while a reading is waiting on the worker, and `WorkerClient.inspect` has no time limit of its own.

Thumbnails and previews drawn later in the reading worker are compared page by page (`samePage`), posting `tree-mismatch`; a restarted worker has no walk.

## Goals / Non-Goals

**Goals:**

- One behaviour every time: every ready reading with a walk is compared before its outcome is posted, whatever arrives first.
- Close the restarted-worker gap for every reading that settles within the hold.
- No request, message, page, word or engine change.

**Non-Goals:**

- Comparing pages other than the first and last at reading.
- Keeping walks across worker restarts.
- Changing the hold, the thumbnail limit or any bound.

## Decisions

1. **Compare at reading, after the set settles (held).** `pdfjsAgrees` first awaits `settledOrHeld()`; if the set has still not settled (`!postedPrepared`) it answers `'unknown'`, as today; otherwise it compares exactly as today. The reading's outcome is posted once, after it.
   *Alternative: always compare only at the first drawing.* Readings would never wait for PDF.js, but a reading worker ended before its first drawing (a thumbnail past its 10 s limit, Cancel, a job) leaves the file never compared, and a mismatch found at drawing would turn a posted ready file damaged afterwards. Closing that would need a second qpdf reading in the new worker. Rejected as weaker and larger.
   *Alternative: wait without a hold.* A link that never delivers PDF.js would leave the row on "Getting ready" forever; the failure path's hold already answers this, so the same hold is used.

2. **The same hold as reading failures.** `settledOrHeld()` is reused, so a reading waits at most as long as a failure does, and the page's own 60 s hold for a never-settling set (`useToolRun`, `WorkerClient.whenSettled`) lines up with it.

3. **Unknown stays unknown.** A set that fails to load (the thumbnail code refused), a file PDF.js cannot open within its bounds, or a page it cannot find: the qpdf check alone decides, as today.

4. **Drawings unchanged.** `samePage` and `tree-mismatch` stay for pages drawn later in the reading worker, so pages other than the first and last are compared as drawn, and a reading past the hold still has its drawings compared.

## Effect on weight, WebAssembly and requests

- Tool worker: a few bytes. No built file added or removed. Page weights unchanged.
- When WebAssembly is fetched: unchanged (qpdf's at the pick, through the read set and the spare instance).
- Requests: the same files, in the same order, after every pick: PDF.js's set is already started at every pick on a PDF page (`add-uniform-requests`); this change only waits for it before posting. The uniform-requests and no-upload tests must pass unchanged.

## Threats considered

- **Malicious PDF built to show other pages than are written** (decoy linearization, lying counts, kids PDF.js and qpdf read differently): now compared at every reading that settles, not only when PDF.js happened to arrive first; closes the restarted-worker gap below the hold.
- **A file built to make the comparison slow:** the open and the two page lookups run under the thumbnail cap's bounds (`add-thumbnail-cap`), as the comparison does today; the reading waits for them. A file refused at opening is `'unknown'`.
- **Oversized file:** opening a 110 MB file in PDF.js takes about 0.5 s (measured in `fix-listing-estimate`); it is held in the worker's memory only while compared and closed again, as today.
- **Hostile file name:** not touched; no name reaches the worker's comparison.
- **A slow or failing link:** the hold bounds the wait to 60 s, after which the qpdf check decides and drawings are compared.

## Risks / Trade-offs

- **First pick over a slow link waits for PDF.js.** The row stays on "Getting ready" until PDF.js's set arrives as well as qpdf's. Both are fetched at once after the pick, so the extra wait is the difference in their arrival; measured at build with a throttled link and recorded. Later picks find both cached. This reverses `fix-page-tree-counts`' "a reading never waits for PDF.js" (owner question 1).
- **Every ready reading now opens the file in PDF.js** where before only some did (when PDF.js happened to be ready); on Merge PDF's many files each is opened in turn. Today's comparison already does this whenever PDF.js is ready, which on a cached second pick is nearly always.
- **The 110 MB file's row** shows about 0.5 s after its reading, every time, as the owner accepted on 11 Dec 2026.

## Owner questions

1. Readings now wait for PDF.js's set (held to 60 s) so the page-count comparison is made every time; the first pick over a slow link shows its row later by the difference in arrival (measured at build). Accept? Default: yes (the agent's choice under the owner's 11 Dec standing instruction).

## As built

(Filled in at the end of the build.)
