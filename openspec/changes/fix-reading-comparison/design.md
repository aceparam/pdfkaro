# Design

## Context

`src/workers/worker-core.ts` reads a file for a tool (`inspect` message). For a PDF engine whose reading gives a ready outcome with walked page ids (`splitWalked`), it keeps the ids in `walkedFor` and calls `pdfjsAgrees`, which returns `'unknown'` at once unless `postedPrepared` is true, that is unless the pick set (the engine, its read set and PDF.js's draw set) has already settled in this worker. When it has, `pdfjsAgrees` opens the file in PDF.js on the drawing chain (`oneAtATime`), compares the count and the first and last page objects with the walk, closes the document and answers `'same'`, `'differs'` or `'unknown'`; `'differs'` turns the outcome into `damaged`.

A reading failure already waits for the set: `if (phase === 'read') await settledOrHeld();` before posting `failed`, held to `settleHoldMs` (60 s, `src/workers/messages.ts`), so the page never ends a worker while the set's files are still arriving. The page asks for no thumbnail while a reading is waiting on the worker, and `WorkerClient.inspect` has no time limit of its own.

Thumbnails and previews drawn later in the reading worker are compared page by page (`samePage`), posting `tree-mismatch`; a restarted worker has no walk.

## Goals / Non-Goals

**Goals:**

- One behaviour every time: every ready reading with a walk is compared before its outcome is posted, whatever arrives first.
- Close the restarted-worker gap for the page count and the first and last pages, for every reading that settles within the hold and PDF.js can compare. Middle pages drawn in a fresh worker stay uncompared (Risks; owner question 2).
- No request, message, page, word or engine change.

**Non-Goals:**

- Comparing pages other than the first and last at reading.
- Keeping walks across worker restarts.
- Changing the hold, the thumbnail limit or any bound.

## Decisions

1. **Compare at reading, after the set settles (held).** `pdfjsAgrees` first awaits `settledOrHeld()`, which answers `'settled'` or `'held'` (security, optional: branch on its answer, not on `postedPrepared`'s timing); on `'held'` it answers `'unknown'`; otherwise it compares exactly as today. The reading's outcome is posted once, after it.
   *Alternative: always compare only at the first drawing.* Readings would never wait for PDF.js, but a reading worker ended before its first drawing (a thumbnail past its 10 s limit, Cancel, a job) leaves the file never compared, and a mismatch found at drawing would turn a posted ready file damaged afterwards. Closing that would need a second qpdf reading in the new worker. Rejected as weaker and larger.
   *Alternative: wait without a hold.* A link that never delivers PDF.js would leave the row on "Getting ready" forever; the failure path's hold already answers this, so the same hold is used.

2. **One hold per worker, shared with reading failures.** Today `settledOrHeld()` starts a new 60 s timer at each call, which only reading failures meet. With every ready reading waiting, a several-file tool (Merge PDF reads files one after another) or a password typed again would wait 60 s each on a link that never delivers PDF.js (architect, stage 1). So the worker gets one deadline, started at its first wait: once it has passed, a latched flag makes every later reading and failure in that worker post at once, uncompared, decided by the qpdf check; drawings stay compared (decision 4). `settledOrHeld()` is this one shared step for both paths.
   `WorkerClient.inspect` has no limit of its own, so for an accepted file this worker hold is the only bound, as intended. The page's own 60 s hold (`prepare(settleHoldMs)` at the pick) acts only on a wrong-kind pick and on thumbnails and previews; the two timers start at different moments, so a reading can post up to its reading time plus 60 s after the pick, and after a held-out reading the first thumbnail waits up to the page's hold and is then dropped, as today.

3. **Unknown stays unknown.** A set that fails to load (the thumbnail code refused), a file PDF.js cannot open within its bounds, or a page it cannot find: the qpdf check alone decides, as today.

4. **Drawings unchanged.** `samePage` and `tree-mismatch` stay for pages drawn later in the reading worker, so pages other than the first and last are compared as drawn, and a reading past the hold still has its drawings compared.

## Effect on weight, WebAssembly and requests

- Tool worker: a few bytes. No built file added or removed. Page weights unchanged.
- When WebAssembly is fetched: unchanged (qpdf's at the pick, through the read set and the spare instance).
- Requests: the same files, in the same order, after every pick: PDF.js's set is already started at every pick on a PDF page (`add-uniform-requests`); this change only waits for it before posting. The uniform-requests and no-upload tests must pass unchanged.

## Threats considered

- **Malicious PDF built to show other pages than are written** (decoy linearization, lying counts, kids PDF.js and qpdf read differently): now compared at every reading that settles, not only when PDF.js happened to arrive first, so the count and both ends are checked for every such file. Not closed: a middle page PDF.js reads differently (a broken cross-reference table PDF.js recovers) drawn in a fresh worker, reached after a job and "Go back to your file", Cancel, a new read stopping a drawing, or a thumbnail past its limit; a known limit (Risks).
- **A page PDF.js finds but with no object of its own** gives `'unknown'` from `samePage` (and `pageRef`), so at reading `'same'` plus `'unknown'` lets the file through, as today. qpdf's walk refuses direct pages, so this means the readers disagree; telling "found, no object" from a cap refusal needs `pageRef` to say which, left for later (security, optional).
- **A slow-to-open crafted file on a several-file tool** (within the cap's bounds) holds the later rows' readings behind it on the drawing chain; there is no page-side reading limit. Only the visitor's own tab is affected.
- **Passwords:** a password reading now always gives the password to PDF.js's worker for the comparison, as it already did whenever PDF.js was ready; the Privacy draft already says both workers get it.
- **A `forget` or a second read of the same file during the wait** makes that comparison `'unknown'`; harmless, as the page shows only the latest reading (`useToolRun` tickets).
- **A file built to make the comparison slow:** the open and the two page lookups run under the thumbnail cap's bounds (`add-thumbnail-cap`), as the comparison does today; the reading waits for them. A file refused at opening is `'unknown'`.
- **Oversized file:** opening a 110 MB file in PDF.js takes about 0.5 s (measured in `fix-listing-estimate`); it is held in the worker's memory only while compared and closed again, as today.
- **Hostile file name:** not touched; no name reaches the worker's comparison.
- **A slow or failing link:** the hold bounds the wait to 60 s, after which the qpdf check decides and drawings are compared.

## Risks / Trade-offs

- **Middle pages in a fresh worker are not compared** (security M1, stated not closed): see Threats and owner question 2.

- **First pick over a slow link waits for PDF.js.** The row stays on "Getting ready" until PDF.js's set arrives as well as qpdf's. Both are fetched at once after the pick, so the extra wait is the difference in their arrival; measured at build with a throttled link and recorded. Later picks find both cached. This reverses `fix-page-tree-counts`' "a reading never waits for PDF.js" (owner question 1).
- **Every ready reading now opens the file in PDF.js** where before only some did (when PDF.js happened to be ready); on Merge PDF's many files each is opened in turn. Today's comparison already does this whenever PDF.js is ready, which on a cached second pick is nearly always.
- **Merge PDF opens each file in PDF.js twice:** once to compare at reading (closing any kept document first), and again for its first thumbnail. About 0.5 s more on a 110 MB file; measured on about 20 files in task 3.2. Keeping the compared document for drawing is left for later (architect, optional).
- **A thumbnail still drawing can hold up a reading.** A thumbnail started before a second pick on a several-file tool can still be on the drawing chain when the new reading's comparison queues behind it; past the thumbnail's 10 s limit the page ends the worker, and the waiting reading fails as the worker's end does today (the row shows the shared failure for an ended reading and can be read again). This already happens today whenever PDF.js is ready; now every reading is exposed to it.
- **The 110 MB file's row** shows about 0.5 s after its reading, every time, as the owner accepted on 11 Dec 2026.

## Owner questions

2. Middle pages drawn in a restarted worker are not compared with the walk (count and ends are). Close it in a later change by having the page hold the walked object numbers and send them with each drawing (object numbers only, no file content), or accept as a known limit? Default: a later change, after privacy review (the agent's choice).

1. Readings now wait for PDF.js's set (held to 60 s) so the page-count comparison is made every time; the first pick over a slow link shows its row later by the difference in arrival (measured at build). Accept? Default: yes (the agent's choice under the owner's 11 Dec standing instruction).

## As built

(Filled in at the end of the build.)
