# Design

## Context

See `proposal.md` for why. What the code does today:

- `readPdf` in `src/engines/inspect.ts` is every PDF tool's reading step (directly, or through `inspectPdf`, `inspectPdfNamingCertificates` and the `makeInspect` of Flatten PDF, Fill a form and Repair PDF). It makes one qpdf instance and calls `--show-npages`, which prints the root's `/Count` as stored, not the pages qpdf would walk.
- `plainCopy` in `src/engines/plain.ts` (every page tool) counts pages the same way on the plain copy, so a wrong root count reaches the job too.
- `readPages` in `src/engines/pages.ts` (Add page numbers, Watermark, Sign PDF, Edit PDF, Crop PDF, Resize pages, Grayscale PDF, Extract images, Flatten PDF, Fill a form) already reads qpdf's own page list (`--json-key=pages`) and every object's dictionary (`readDictionaries`, 64 MB cap) on one fresh instance.
- The thumbnail step, the placement preview, PDF to JPG and PNG, PDF to text and Crop PDF's measuring open the visitor's own bytes in PDF.js (6.5.438, guarded build), which takes `numPages` from the root's `/Count`, finds page N by skipping subtrees by `/Count` (only whole numbers from 0), and walks every node only when the last page cannot be found that way.
- Repair PDF judges "nothing to repair" by `qpdf --check` and the file's ends; its qpdf route writes a plain copy, sweeps it (one `readDictionaries`, its own page walk `pagesOf`) and writes it again. Only its pdf-lib route sets `/Count` (`walkPages`).

## Measurements

Node 22, the site's qpdf WebAssembly and PDF.js builds, hand-made four-page files (pages draw "one" to "four"). Taken while planning; the build repeats them as unit tests.

| Shape | `--show-npages` | qpdf's pages (JSON) | PDF.js shows | `qpdf --check` | Delete page 1 today | Repair today |
| --- | --- | --- | --- | --- | --- | --- |
| Inner counts 1 and 2 for 2 and 1 pages, root 4 (`add-edit-pdf`'s file) | 4 | one, two, three, four | one, three, four, four | clean | two, three, four (preview showed other pages) | no file ("no damage") |
| Root count 3 | 3 | 4 pages | one, two, three | clean | fails, exit 2 | no file |
| Root count 6 | 6 | 4 pages | one, two, three, four (falls back to walking) | clean | fails, exit 2 | no file |
| First inner node `/Count 0` over two pages | 4 | 4 pages | one, two, three, four (falls back) | clean | works | no file |
| Inner `/Count (x)` | 4 | 4 pages | one, two, three, four (walks that node) | clean | works | no file |
| Root lists one `/Pages` node twice | 4 | fails: "Loop detected in /Pages structure" | one, two, one, two | exit 2 | "qpdf could not read the file." | repaired, 2 pages |
| Page typed `/Page` with `/Kids` | 4 | 4 pages, warning | four, four | warning | works (plain copy fixed it) | repaired |
| A page dictionary written in place in `/Kids` | 4 | 4 pages, warning (made indirect) | one, two, three, four | warning | works | repaired |
| One page object listed twice | 4 | 4 pages, warning (a copy made) | one, two, one, four | warning | works, keeps the copy | repaired, same pages |
| Page with no `/Type` | 4 | 4 pages, warning | one, two, three, four | warning | works | repaired |

- `qpdf ... --pages . 1-z --` refuses a wrong root count ("/Count is wrong after flattening pages tree", exit 2) but accepts wrong inner counts and keeps them.
- `readDictionaries` without `--json-key=pages` gives the raw tree (a page listed twice appears twice), the tree PDF.js reads. A plain copy (`--decrypt --object-streams=disable`) keeps every count, but already has qpdf's own fixes: in-place kids made indirect, `/Type` set, a page listed twice copied.
- The check's prototype (the rules of decision 3 over `readDictionaries` on the reading instance) passes all 30 readable fixtures with their page counts, and refuses every lying shape above. Time of the extra call plus parse and walk: `pages-500.pdf` 36 ms; the 110 MB file 48 ms; the 120,000-page flat file 3.9 s (35 MB of JSON; `--show-npages` alone 0.24 s); a 120,000-page balanced tree (3,873 nodes, fan-out 32) 4.7 s; `compress-json-bomb.pdf` 7.7 s until the cap refuses the JSON. Test-process resident memory peaked at 534 MB on the balanced file (about 100 MB of it Vitest).
- Ways to read only the tree, measured on the 120,000-page files: one `--json-object` call takes 1.8–2.0 s whatever it asks for (a level-by-level read took 5.5 s flat and 42 s balanced); qpdf's own page list (`--json-key=pages`) takes 3.7–4.0 s and holds no parents; `--show-object` is fast (48–209 ms) but prints PDF syntax, one object a call.

## Goals / Non-Goals

**Goals:**

- On every PDF tool, a file is listed as ready only when PDF.js and qpdf find the same page for every page number, and its page count is the pages both find.
- Such files are fixed by Repair PDF, and Repair never gives a file the other tools would turn away for its tree.
- No added qpdf instance, request or page weight before a pick; work linear in the file's dictionaries.

**Non-Goals:**

- Rewriting a lying tree silently in other tools (decision 2).
- Changing how PDF.js or qpdf read trees.
- Checking anything in the tree beyond what makes the two programs disagree (inherited attributes, `/Parent` back-pointers, `/Type` on pages are left as they are; `readPages` already reads inherited values its own way).

## Decisions

### 1. Where the check runs: on the reading instance, from one listing of dictionaries

`readPdf` keeps its one qpdf instance and its `--show-npages` call. When that call says the file is ready, the same instance lists every dictionary once with `readDictionaries(qpdf, passwordArgs)` (its existing 64 MB cap, written into a capped file, never to standard output), and the new pure step (decision 3) walks the tree. `--show-npages` writes no file, so the instance may still write JSON (checked by a test, as the planning run did).

Alternatives: qpdf's page list (`--json-key=pages`, slower and holds no tree, so it could only catch a wrong root count); level-by-level `--json-object` reads (each call costs a full JSON pass, 42 s on a balanced tree); `--show-object` (our own parser of PDF syntax, one call a node); asking PDF.js for each page's object id and comparing (120,000 round trips through PDF.js's worker and a page object kept per page); a second qpdf instance (adds a WebAssembly request on every pick, against uniform requests). One listing is the cheapest exact read, and its cap is the one every page tool's job already depends on.

### 2. A tree that fails is refused as damaged, not rewritten

The file is shown with the existing damaged notice and the link to Repair PDF, which fixes it (decision 8). Rewriting counts in each tool was considered and rejected: the thumbnails, the placement preview and Crop's measuring are drawn from the visitor's own bytes at read time, before any job, so a corrected copy in the job would still leave the preview showing other pages; giving PDF.js a corrected copy instead would mean a qpdf write of every picked file at read time (doubling memory on 100 MB files, adding seconds) and would change the input of every PDF.js tool. Using the walked count while keeping the lying tree was rejected too: PDF.js would still show other pages.

Cost: a file whose only fault is a wrong count, which readers that walk the tree open fine, is turned away by every tool but Repair (owner question 1). ISO 32000 requires each node's `/Count` to be the number of leaves below it, so such a file is malformed; Repair's result is accepted everywhere.

### 3. What passes: the rules where the two programs agree

The walk mirrors qpdf's (`getAllPages`: a kid with `/Kids` is a node, any other kid a page) and refuses every shape where PDF.js's lookup (a kid typed `/Page` or without `/Kids` is a page; subtrees skipped by whole-number `/Count`; a node met twice is an error) could find another page, or where qpdf cannot list the pages:

| Rule | Why |
| --- | --- |
| The catalog's `/Pages` is an indirect reference to a dictionary | ISO 32000; PDF.js needs a dictionary |
| Every node's `/Count` is a whole number (a JSON number equal to its integer) equal to the pages found below it | PDF.js skips by it; a missing or non-whole count happens to agree today only because PDF.js then walks, kept strict so Repair writes it |
| No node is reached twice | qpdf reports a loop; PDF.js shows pages twice |
| Every `/Kids` entry is an indirect reference to a dictionary | PDF.js errors on non-dictionaries and treats in-place dictionaries its own way; qpdf ignores or converts them |
| A kid with `/Kids` is not typed `/Page` | PDF.js treats it as a page, qpdf as a node |
| `/Kids` is an array (direct, or one indirect array) and no indirect array is named by two nodes | the second naming would list the same kids again (a node or quadratic work) |
| At most 64 levels below the root | `treeDepthLimit`, the depth `readPages` follows for inherited boxes and resources; deeper pages would be read with the wrong box anyway |
| A page object listed twice passes | both programs show the same page (measured); qpdf copies it in the plain copy |
| An empty node (`/Kids []`, `/Count 0`) passes | both agree |

The pages found are counted from the walk and returned as the page count. The step lives in a new `src/engines/page-tree.ts`: `pageTree(objects, trailer): { pages: string[] } | { problem: PageTreeProblem }`, where `pages` are the page ids in walk order (repeats kept) and `PageTreeProblem` is a fixed code (`count`, `repeat`, `kid`, `shape`, `depth`, `catalog`); no text of the file is in it. It imports only types from `qpdf-json.ts`.

Agreement is proven by tests, not assumed: for every file the check passes (fixtures, crafted shapes, 300 seeded random trees with random fan-out, depth, counts right or wrong, repeats and shared kids), PDF.js's page N and qpdf's page N draw the same text, and the random trees the check refuses are each reported with a code (spec "Every file the check passes reads alike"). This test pins the behaviour of PDF.js 6.5.438 and qpdf 12.2; an upgrade of either re-runs it (a line added to the upgrade steps in `scripts/pdfjs-guard.mjs`'s header).

### 4. The walk is linear and cannot overflow

An explicit stack (no recursion), a set of node ids entered and a set of indirect `/Kids` arrays named; each node is entered once and each array entry looked at once, so the work is linear in the dictionaries listed, which the 64 MB cap bounds. Counts are compared when a node is left. A deep chain stops at 65 levels.

### 5. Past the 64 MB cap: turned away, with a reason of its own

When `readDictionaries` gives nothing (the JSON passed the cap, or could not be parsed), the tree cannot be checked. Letting the file through would let any lying file pass by padding: `compress-json-bomb.pdf` is 140 KB and passes the cap. So the file is `unsupported` with a new reason, `too-many-parts`, worded once in `src/widget/failures.ts`: "<name> has too many parts for this tool to check." and "Try another copy of it." (drafts). The reason's words replace the tool's own unsupported heading and advice, so Remove a password never shows its certificate advice for it; there is no Repair link. Every engine may give the reason (`worker-core.ts`'s declared check allows it without an `outcomes` entry; today any other `unsupported` reason needs `form-fields`); `isInspectOutcome` accepts it with exactly the keys `kind` and `reason`.

Alternatives: damaged with the Repair link (Repair, past the same cap, would say "no damage", a loop); a higher cap (the parse at read time is the memory cost; 64 MB is what `readPages` and Repair's sweep already allow); fail open (bypassable as above). Every page tool that reads every page already stops on such a file in its job ("The pages could not be read." after about 15 s); this moves the stop to reading for them, and is new for the tools that never read dictionaries (Merge, Split, Extract, Delete, Reorder, Rotate, Compress, Protect, Remove a password, PDF to JPG and PNG, PDF to text): owner question 2.

### 6. In the job: `readPages` checks for free; `plainCopy` does not

`readPages` already holds every dictionary, the trailer and qpdf's page list: it runs `pageTree` and also requires its `pages` to equal qpdf's list in order. On a plain copy qpdf has already copied repeated pages, so the lists are equal on every file that passed at read time; any difference is "The pages could not be read." (its existing failure). No qpdf call is added.

`plainCopy` keeps its count. Adding the listing there would add one JSON pass to every job of the page tools that do not read every page (about 4 s on 120,000 pages) for no new protection: the job runs on the same bytes the reading checked, and the page sends a job only for files read as ready. The tools that do not read every page (Split, Extract, Delete, Reorder, Rotate, Merge, the compress tools, Protect, Remove a password, PDF to JPG and PNG, PDF to text) rely on the reading check, as they rely on it for passwords and damage today.

### 7. `readPdf` reports the tree's state; callers keep their code

`readPdf` returns `{ outcome, printed, tree }`, `tree` being `'sound' | 'fails' | 'unchecked' | undefined` (undefined when qpdf did not read the file as ready). `outcome` already holds the mapping (`fails` → damaged, `unchecked` → `unsupported`/`too-many-parts`, `sound` → ready with the walked count), so `inspectPdf`, `inspectPdfNamingCertificates`, Flatten PDF's and Fill a form's `makeInspect` keep their code. Repair alone looks at `tree` (decision 8). A protected file is checked once its password is given; before, `needs-password` is unchanged.

### 8. Repair PDF reads and fixes such files

- **Reading:** when `tree` is `fails` or `unchecked`, Repair treats the qpdf outcome as ready and counts the pages qpdf will write (`pagesQpdfWrites`, as today); a loop makes that count fail and the file is read the repair way, as today.
- **Nothing to repair:** `qpdfReads` gives `sound` only when, besides today's rules, the tree passes or is unchecked. The listing runs on the checker instance after `--check`, so the instance count is unchanged.
- **The sweep** already lists the plain copy's dictionaries; it runs `pageTree`'s walk with counting (`pageTreeCounts`, the same walk returning each node's pages found) and adds to its update every node whose `/Count` differs, with the new count. On the plain copy, in-place kids, wrong types and repeated pages are already fixed by qpdf (measured), and a loop never reaches the qpdf route; the pdf-lib route's `walkPages` already drops repeated nodes, and the sweep runs after both routes.
- **Before giving the file,** the final instance that runs `qpdf --check` also lists the result's dictionaries and runs `pageTree`; a failure is `RepairFailed` ("too damaged"). Past the cap, it is not checked, as decision 5's tools would refuse it anyway.
- Repair's own walk `pagesOf` is unchanged, so outputs of files the check passes stay byte for byte.

### 9. A fixture and the shared test set

`tests/fixtures/make.mjs` gains `page-tree-lies.pdf`, the `add-edit-pdf` test's four-page shape (inner counts 1 and 2, a fourth page on the root). Every engine test that loops over the fixtures and names the damaged ones gains it (damaged on every tool, repaired on Repair); `tests/fixtures/README.md` gets its rows. `compress-json-bomb.pdf`'s rows change to "too many parts to check" on every tool but Repair.

### 10. Requests, built files and weight

No qpdf instance is added at reading or in any job, so the WebAssembly requests are unchanged and still depend on the tool only; the extra call happens only on a ready file, and calls are not requests. `inspect.ts` gains imports of `qpdf-json.ts` (`readDictionaries`, already shipped) and `page-tree.ts`; Merge, PDF to JPG and PNG and PDF to text did not import `qpdf-json.ts` before. Any built file added or moved is fetched after every pick on every PDF page, the same for every file, and is named in `tests/e2e/tool-files.ts`; the build records the gzip sizes after a pick (expected well under 1 KB of new code; the new words add to the workspace chunk). Weight before a pick is unchanged on every page. When WebAssembly is fetched is unchanged.

## Threats

- **A crafted tree** (every shape in the measurements): refused at reading on every tool, before any thumbnail is trusted for a job; refused again by `readPages` in the job; repaired by Repair.
- **A tree built to make the walk slow:** each node once, each array once, shared indirect arrays refused, 64 levels; work linear in the capped listing (spec "Linear work on hostile trees", timed against the listing in the same run).
- **A file padded to pass the cap:** turned away (decision 5).
- **Memory at reading:** the listing is held to 64 MB and parsed once; 534 MB test-process peak on 120,000 pages in Node; the build measures Chromium's peak on the 120,000-page and 110 MB files against the shared ceilings.
- **An oversized file:** no new size limit; the cap is on dictionaries, as for every page tool's job.
- **A hostile file name:** not used by the check; shown only as text in the notice.
- **Passwords:** passed only as qpdf's `--password=` argument on the existing instance; nothing of the tree, the password or qpdf's printed text goes into an outcome, an error or the console.

## Risks / Trade-offs

- [Real files with wrong counts are turned away] → they go to Repair, which fixes them; owner question 1.
- [Reading takes seconds on files of very many objects] → measured and recorded (+3.9 s and +4.7 s on 120,000 pages in Node); the 20,000-page notice already warns; owner question 3.
- [The rules drift from PDF.js or qpdf after an upgrade] → the random-tree agreement test fails on a difference; upgrade steps name it.
- [A genuine file with more than 64 MB of dictionaries is turned away by tools that worked on it] → owner question 2; every page tool's job already refused it.
- [Repair's sweep cannot fix a tree past the cap] → such a file is turned away elsewhere as too large to check, not as damaged, so no loop.

## Migration Plan

None: the change ships in one pull request. Rolling back is reverting it; no stored state or file format depends on it.

## Alternatives considered

- A1. Rewrite counts in each tool's job (decision 2).
- A2. Give PDF.js a corrected copy at reading (decision 2).
- A3. Read only the tree with targeted qpdf calls (decision 1, measured).
- A4. Let files past the cap through (decision 5).
- A5. Check in `plainCopy` too (decision 6).
- A6. **One change with Sign PDF's picture work budget, or two.** Recommended: two. Sign PDF's budget (move `pictureWork` from `src/engines/item-pictures.ts` into `src/engines/picture.ts` so one header reader serves both, then count Sign PDF's picture against it at reading and in the job) shares no code with this change, changes Sign PDF's behaviour and words, and needs the owner to extend the 6 Dec "Work budget, refuse" exception (item pictures only) to Sign PDF's picture, departing from the 21 Nov "notice, not a refusal". As its own change, `fix-sign-picture-budget`, built next, each pull request keeps one subject for the panel and rolls back alone, and both still land with the launch security fixes, the owner's default for question "Item pictures" (8).

## Owner questions

Defaults are used for the build; none blocks it.

1. **Turn away files whose only fault is a wrong page count?** Every tool but Repair shows them as damaged with the Repair link, and Repair fixes them. Default yes.
2. **Turn away a file whose dictionaries pass 64 MB** ("<name> has too many parts for this tool to check." / "Try another copy of it.", draft words) on every tool but Repair, including tools that never needed the listing? Default yes.
3. **Reading time on files of very many objects** (about +4 to +5 s on 120,000 pages in Node, more on a phone; tens of milliseconds on ordinary files). Default accept.
4. **Repair rewrites the counts** of such files and keeps everything else. Default yes.
5. **Sign PDF's picture budget as the next change** (`fix-sign-picture-budget`), with a refusal for crafted pictures past the budget, as for item pictures. Default yes, next.

## Found, not changed

- `plainCopy`'s and `readPdf`'s page count comes from `--show-npages`, the root's stored `/Count`; after this change it is checked to equal the walked count at reading, so it stays as it is.
- Repair's `pagesOf` and the shared walk differ on shapes the plain copy already settles; one walk could serve both later.
- The `readPages` gap for a shared `/XObject` dictionary (entry 56) is unchanged.
