# Design

## Context

See `proposal.md` for why. What the code does today:

- `readPdf` in `src/engines/inspect.ts` is every PDF tool's reading step (directly, or through `inspectPdf`, `inspectPdfNamingCertificates` and the `makeInspect` of Flatten PDF, Fill a form and Repair PDF). It makes one qpdf instance and calls `--show-npages`, which prints the root's `/Count` as stored.
- `plainCopy` (every page tool) counts pages the same way on the plain copy.
- `readPages` in `src/engines/pages.ts` (Add page numbers, Watermark, Sign PDF, Edit PDF, Crop PDF, Resize pages, Grayscale PDF, Extract images, Flatten PDF, Fill a form) reads qpdf's page list and every dictionary (`readDictionaries`, 64 MB cap) on one fresh instance, on the plain copy.
- The reading worker keeps one PDF.js document open per file (`keptFor` in `worker-core.ts`, `openDocument` in `thumbnail.ts`) for thumbnails and the placement preview. PDF to JPG and PNG and PDF to text open the visitor's bytes in PDF.js in a fresh job worker that loads PDF.js only; Crop PDF opens the plain copy in PDF.js beside `readPages`.
- PDF.js 6.5.438 (guarded build, `scripts/pdfjs-guard.mjs`, 61 places) trusts a file's linearization dictionary for its page count, first page and first cross-reference table.
- Repair PDF judges "nothing to repair" by `qpdf --check` and the file's ends; its qpdf route writes a plain copy, sweeps it and writes it again. Only its pdf-lib route sets `/Count` (`walkPages`).

## Measurements

Node 22, the site's qpdf WebAssembly and PDF.js builds, hand-made four-page files (pages draw "one" to "four"). The planning runs and security's probe (`scratchpad/probe/probe.mjs`); the build repeats them as unit tests.

| Shape | `--show-npages` | qpdf's pages | PDF.js shows | `qpdf --check` | Today |
| --- | --- | --- | --- | --- | --- |
| Inner counts 1 and 2 for 2 and 1 pages, root 4 | 4 | one, two, three, four | one, three, four, four | clean | Delete page 1 gives "two, three, four"; Repair "no damage" |
| Root count 3 / 6 | 3 / 6 | 4 pages | one, two, three / one, two, three, four | clean | Delete fails, exit 2; Repair "no damage" |
| First inner node `/Count 0`; inner `/Count (x)` | 4 | 4 pages | one, two, three, four (PDF.js falls back to walking) | clean | works |
| Root lists one node twice | 4 | fails: loop | one, two, one, two | exit 2 | jobs fail "qpdf could not read the file." |
| Page typed `/Page` with `/Kids` | 4 | 4 pages, warning | four, four | warning | works |
| In-place page dictionary in `/Kids`; page with no `/Type` | 4 | 4 pages, warning | one, two, three, four | warning | works |
| One page object listed twice | 4 | 4 pages, warning (a copy) | one, two, one, four | warning | works, keeps the copy |
| Linearized, `/O` a decoy page, `/P 1` | 4 | 4 pages | one, DECOY, three, four | clean | the preview shows a page qpdf never writes |
| Linearized, `/O` page 3, `/P 0`, `/N 2` | 4 | 4 pages | 2 pages: three, two | clean | page counts differ |
| Linearized, first table rooting a decoy catalog | 4 | 4 pages | 2 pages: DECOY, error | clean | the preview shows another document |
| `/Parent` of page 2 names a node with other resources | 4 | 4 pages | one, harmless, three, four | clean | after `--pages . 1-z --`: one, SECRET, three, four |
| A `/Pages`-typed leaf with `/Kids null` or a missing `/Kids` object | 4 | 4 pages (qpdf's listing drops the key) | 2 pages: one, error | clean | counts differ |
| An object defined twice, `startxref` broken | qpdf exit 2 | — | one, DECOY, three, four | exit 2 | refused as damaged by qpdf already |

- `qpdf ... --pages . 1-z --` refuses a wrong root count (exit 2) but keeps wrong inner counts and copies values down from the root, not up from `/Parent`.
- `readDictionaries` without `--json-key=pages` gives the raw tree (a page listed twice appears twice), but drops keys whose value is null or a missing object. A plain copy keeps every count but has qpdf's own fixes (in-place kids made indirect, `/Type` set, a page listed twice copied).
- **The check's prototype, with every rule of decision 3,** passes all 30 readable fixtures with their page counts and refuses every lying shape above. Extra time and peak memory of the listing and walk at reading (Node, each file in its own process, `maxRSS` against `--show-npages` alone):

| File | Size | Listing | Time | Peak |
| --- | --- | --- | --- | --- |
| `pages-500.pdf` | 198 KB | 0.3 MB | +37 ms | — |
| the 110 MB file (one page, an attachment) | 110 MB | small | +43 ms | — |
| 120,000 pages, flat (`make-many-pages.mjs`) | 16.6 MB | 36.7 MB | +2.4 s | 422 MB (177 without) |
| 120,000 pages, balanced (3,873 nodes) | 15.3 MB | 34.5 MB | +2.4 s | 422 MB (149 without) |
| 600,000 tiny dictionaries in object streams, the worst shape under the cap | 4.7 MB | 64.9 MB | +4.7 s | 771 MB (235 without) |
| `compress-json-bomb.pdf` (passes the cap) | 141 KB | refused at 64 MB | +7.5 s | 400 MB (114 without) |

  Of the worst shape's +536 MB, about +290 MB is qpdf writing the listing in its own memory (measured without parsing: 521 MB) and about +250 MB the parse into objects. At a phone estimate (×3.5, as entries 49 and 51 use) its reading takes about 19 s.
- Ways to read only the tree, measured on the 120,000-page files: one `--json-object` call costs 1.8–2.0 s whatever it asks for (a level-by-level read took 5.5 s flat and 42 s balanced); qpdf's own page list takes 3.7–4.0 s and holds no parents; `--show-object` is fast (48–209 ms) but prints PDF syntax, one object a call.

## Goals / Non-Goals

**Goals:**

- On every PDF tool, a file is listed as ready only when PDF.js and qpdf find the same page object for every page number and inherit along the same path, and its page count is the pages both find.
- Such files are fixed by Repair PDF, and Repair never gives a file the other tools turn away for its tree.
- No added qpdf instance or page weight before a pick on any page tool; work linear in the file's listing.

**Non-Goals:**

- Rewriting a lying tree silently in other tools (decision 2).
- Making the two programs read the same contents for one object number when the cross-reference table itself is read differently (Risks).
- Checking inherited values themselves; the `/Parent` rule makes PDF.js, `readPages` and qpdf inherit from the same nodes.

## Decisions

### 1. Where the check runs: on the reading instance, from one listing

`readPdf` keeps its one qpdf instance and its `--show-npages` call. When that call says the file is ready, the same instance lists every dictionary once (decision 7's `listDictionaries`, the existing 64 MB cap, written into a capped file, never to standard output) and `pageTree` (decision 3) walks the tree. `--show-npages` writes no file, so the instance may still write JSON (a unit test, as in the planning run).

Alternatives (measured above): qpdf's page list (slower and holds no tree); level-by-level `--json-object` reads (42 s on a balanced tree); `--show-object` (our own parser of PDF syntax, one call a node); a second qpdf instance (a WebAssembly request on every pick, against uniform requests).

### 2. A tree that fails is refused as damaged, not rewritten (owner, 7 Dec)

The existing damaged notice and the link to Repair PDF, which fixes it (decision 9). Rewriting in each tool was rejected: the thumbnails and preview are drawn from the visitor's own bytes before any job, so a corrected copy in the job would still leave the preview showing other pages; giving PDF.js a corrected copy would mean a qpdf write of every picked file at reading.

### 3. What passes

The walk mirrors qpdf's (`getAllPages`: a kid with `/Kids` is a node, any other kid a page, and a dictionary written inside a `/Kids` array is followed like any other kid) and refuses every shape where PDF.js's lookup or inheritance could differ, or qpdf cannot list the pages. By the owner's 7 Dec "Turn them away too", it also refuses malformed shapes the two programs read alike today: a page with no `/Type`, a page dictionary written inside its parent's `/Kids`, a page listed by two different parents, and a `/Parent` that names another node. Each is damaged with the Repair link on every tool, and Repair PDF fixes it (decision 9). The one exception is too many repeated page listings (the last row), which is turned away as too many parts to check on every tool, with no Repair link (decision 6).

| Rule | Why |
| --- | --- |
| The catalog's `/Pages` is an indirect reference to a dictionary with no `/Parent` | PDF.js and `readPages` climb `/Parent` past the root for inherited values; qpdf starts at the root |
| Every node's `/Count` is a whole number equal to the pages found below it | PDF.js skips subtrees by it |
| No node, and no indirect `/Kids` array, is reached twice | qpdf reports a loop; PDF.js shows pages twice; a shared array would make the walk quadratic |
| Every `/Kids` entry is an indirect reference to a dictionary | PDF.js errors on non-dictionaries; qpdf ignores them, or makes a dictionary written in place into an object and walks it |
| Every kid's `/Parent` is an indirect reference to the node listing it | PDF.js and `readPages` inherit up `/Parent`, qpdf down `/Kids` (security item 2) |
| No page object is listed twice (as built: the plan allowed a page listed twice by the same node) | qpdf copies a page listed again; PDF.js's last-page check and its page lookup keep a set of the objects met, so a page met again is refused as a loop in some layouts and not others: a file whose page 3 is page 2 listed again counted 6 pages in PDF.js and 7 in qpdf (the agreement test, seed 80) |
| A kid with `/Kids`, and the root, has no `/Type` or a direct name other than `/Page`; every page (a kid without `/Kids` in the listing) is typed with the direct name `/Page` | PDF.js treats a `/Page` with `/Kids` as a page; qpdf's listing drops a null or missing-object `/Kids`, so only the type tells a page from a node PDF.js would walk (security item 4); PDF.js resolves an indirect `/Type`, so one naming `/Page` makes a node a page to PDF.js only (stage 2, security M1, departure 19) |
| At most 64 levels below the root | `treeDepthLimit`, the depth inherited values are followed; past it, too many parts to check on every tool, as Repair PDF could not fix it (stage 2, departure 20) |
| Page listings beyond the distinct pages: at most 1,000 in all (each is already a fault by the rule above; this row decides only which notice) | both programs show a repeated page alike, but qpdf copies it once per listing (entry 34's 900,000 copies, 2.8 GB); past the allowance the file is turned away as too many parts to check on every tool, Repair PDF included, with no Repair link, since Repair could only turn it away again (decisions 6 and 9; the agent's choice, owner question 3) |

Each rule has a fixed problem code (`catalog`, `count`, `repeat`, `kid`, `parent`, `shape`, `depth`, `repeats`); no text of the file is in it. The walk does not stop at the first problem (security M1, round 2): it records the first problem and carries on, so it makes one pass over every reachable `/Kids` entry, each node entered once and each indirect array looked at once, at any depth (past 64 levels it records `depth` and still goes down, with its explicit stack). A node or array reached again is not entered again. The walk follows what qpdf's `getAllPages` follows (security, round 3): an entry that is an indirect dictionary is entered as today; a dictionary written in place inside a `/Kids` array is recorded as `kid` but, when it has its own `/Kids`, is still walked as a node, and its own written-in-place kids the same way, at any depth, so the page listings below it are counted (qpdf makes each such dictionary an object, walks its `/Kids` and copies every repeated page below it); a dictionary written in place with no `/Kids` is one page listing, as qpdf makes it a page of its own. Any other entry (a number, a missing object, a reference to something that is not a dictionary) is recorded and not followed, as qpdf does not follow it. This stays linear: a dictionary written in place belongs to the one array that holds it, so it can be reached twice only through that array being reached twice, and an indirect array is looked at once (qpdf refuses a shared array as a loop); a `/Kids` array written in place inside it is reached only with it. Without this, a node written in place hid its repeats: the walk recorded `kid`, Repair read the file as `fails`, and `pagesQpdfWrites` let qpdf build every copy (a 34 KB file made 5,000 copies; a 304 KB file ran out of memory). The repeat count therefore covers every page listing qpdf would copy, whatever other fault sits before it (a lying `/Parent` on page 1, a wrong earlier `/Count`, a root with a `/Parent`, a node written in place above the repeats), and when it passes the allowance the problem given is `repeats`, which wins over any other. Without this, a second fault stopped the walk before the repeats were counted, Repair read the file as `fails` and `pagesQpdfWrites` let qpdf copy every listing. `pageTree(listing): { pages: string[] } | { problem }` gives the page ids in order (repeats kept), and `pageTreeCounts` the same walk returning each node's pages for Repair. The step lives in `src/engines/page-tree.ts`, which defines `treeDepthLimit` (`pages.ts` imports it from there) and imports only `qpdf-dicts.ts` and types (decision 7).

Agreement is proven by tests: for every file the check passes (fixtures, crafted shapes, and 300 seeded random files with random trees, counts right or wrong, repeated pages and nodes, shared arrays, lying `/Parent`s, nodes and pages written in place inside `/Kids` (in place inside each other too), null and missing-object `/Kids`, linearization dictionaries pointing anywhere, a second cross-reference table, duplicate object numbers in an object stream's header and generation numbers that do not match), PDF.js's page N and qpdf's page N are the same object and draw the same text, through the guarded worker as shipped; and for every random file, whatever the check says, the walk's count of page listings is at least the pages qpdf writes, so no repeat qpdf would copy goes uncounted. This pins PDF.js 6.5.438 and qpdf 12.2; the upgrade steps in `scripts/pdfjs-guard.mjs`'s header name it.

### 4. The walk is linear and cannot overflow

An explicit stack, sets of nodes entered, arrays named and pages listed (each page's listing node kept for the `/Parent` rule); each node entered once and each array entry looked at once, so the work is linear in the listing, which the cap bounds. A node written in place is entered only from the one array entry that holds it (decision 3), so it adds no second visit. Carrying on past a problem (decision 3) does not change this: the same sets decide what is entered. Spec "Linear work on hostile trees" times it against the listing in the same run, as entries 53 and 54 do.

### 5. PDF.js reads pages as qpdf does, and the two are compared

- **Linearization off.** One more place in `scripts/pdfjs-guard.mjs` makes PDF.js's `get linearization()` give `null`, in the modern and legacy builds, found exactly once each like every other place. PDF.js then reads the cross-reference table at the end, takes its page count from the catalog and never treats `/O` or `/P` as page 1, as qpdf does. PDF.js uses linearization only to show a first page before a file has fully arrived; the site always gives it the whole file. The owner chose this on 7 Dec 2026 ("Yes, ignore it"), beyond the 2 Dec "Yes, modify it" (bounds and behaviour written into PDF.js at build time, re-checked on upgrade); `LICENSES.md`'s changed-file note names it.
- **At reading,** after the tree passes, the reading worker opens the file's PDF.js document (the one it keeps for thumbnails, `keptFor`) and requires `numPages` to equal the walked count and pages 1 and N to be the walked page objects (`KeptDocument.pageRef(n)`, `N G R`); a difference makes the reading outcome damaged. The walked ids reach the worker through an internal field of the inspector's result, named by one exported key constant with a named type in `src/engines/types.ts` (architect), that the worker removes before it checks and posts the outcome; they never reach the page. The reading worker's order is: qpdf lists and walks, keeps only the page ids, and lets the listing and its qpdf instance go before it opens or asks the kept PDF.js document anything. A document PDF.js cannot open within its bounds (the thumbnail cap) shows no preview, so there is nothing to compare: the qpdf check alone decides.
- **While drawing,** every thumbnail and preview checks that page N's object is walked id N; a difference gives no picture, and the worker sends a new message, `tree-mismatch` (file id only, guarded as every message), on which the page shows that file's damaged notice, as `file-damaged` does after a job.
- **In jobs:** Crop PDF compares each page it measures with `readPages`' ids on the same plain copy and stops with "The pages could not be read." on a difference; PDF to JPG and PNG and PDF to text gain `qpdf` in their job set (owner, 7 Dec, "Accept"), run the walk on the file (no page tool's job gains an instance), and compare `numPages` and each page drawn, stopping the same way. Their job lists dictionaries and walks first, keeps only the page ids, and lets the listing and the qpdf instance go before PDF.js opens the file, so the two never hold memory at once (architect). The page count a job draws is always the walked one.

### 6. Past the 64 MB cap, or past the repeat allowance: turned away (owner, 7 Dec, "Turn away")

(Since stage 2 the same reason, with the same words, also covers a listing that would grow qpdf's memory past 384 MiB and a tree deeper than 64 levels: departures 16 and 20.)

When the listing passes the cap, the tree cannot be checked; letting it through would let any lying file pass by padding (`compress-json-bomb.pdf` is 141 KB). The file is `unsupported` with a new reason, `too-many-parts`. A file whose page listings pass the 1,000 repeated-listing allowance (decision 3) gets the same reason on every tool, with no Repair link: Repair PDF would only turn it away again (decision 9), so sending the visitor there would be a dead end (the agent's choice, the plainer option; owner question 3). The words give the cause and what to try, not the file's size (SPEC "Too large" also asks for the limit; leaving it out is a departure, see the next paragraph): heading "<name> has too many parts inside for this tool to check.", advice "Open it in a PDF reader, print it to a new PDF, and choose the new file.", file row "Too many parts to check" (drafts for the owner, shown beside Fill a form's "This form is too large for this tool to check. Open it in a PDF reader to fill it in."). They replace the tool's own unsupported heading, advice and row words (`detailFor`'s place), so Remove a password never shows its certificate advice for it; there is no Repair link. On Fill a form the heading and row are the shared ones but the advice is Fill a form's own, "Open it in a PDF reader to fill it in." (UX), because printing to a new PDF removes the fields it is there to fill. That advice is an optional registry word, `formFields.treeAdvice` (architect), which the registry test requires whenever a tool's engine declares `'form-fields'`; `failures.ts` uses a tool's `treeAdvice` when it is there and the shared printing advice otherwise, and never compares a tool id. The reason's string goes beside `turnedAwayReasons` in `src/widget/form-limits.ts`, the no-import file `messages.ts` already reads for `unsupported` reasons at run time (architect), as its own exported list `treeReasons = ['too-many-parts']`, so the tool worker gains only the string. It is a sibling list, not an entry of `turnedAwayReasons`, because that list is form-only: the worker lets only engines that declare `'form-fields'` give one, and the registry asks each form tool for words for every entry. `isInspectOutcome` accepts an `unsupported` reason from either list with exactly `kind` and `reason`; the form gate stays on `turnedAwayReasons`, and the worker accepts a `treeReasons` reason only from engines whose `loads.read` includes `qpdf`. `form-limits.ts`'s header comment and a doc comment on `treeReasons` say why the list lives there (the one no-import file the worker's message guard reads at run time). Engines import only its type (through `src/engines/types.ts`); the words stay in `src/widget/failures.ts`, with Fill a form's advice taken from its registry words.

The words give no limit and no file size, by the owner's 7 Dec "Accept": this departs from `SPEC.md` "States every tool handles", Too large row ("the limit, the cause, what to try"), because the limit is on the file's internal listing, which a visitor cannot see or change, not on its size. On Split PDF "parts" could be read as the parts it cuts; the alternative "<name> is built in too complex a way inside for this tool to check." is in owner question 2.

This departs from `SPEC.md` "There is no fixed size limit", as the 30 Nov (WebP and TIFF) and 1 Dec (Extract images) limits did: it is a limit on a file's internal listing against hostile files, not on file size. Genuine files reach it at roughly 200,000 simple pages (300 B of listing a page) or 600,000 small objects. The tools that read every page already stopped such files in the job ("The pages could not be read.", after about 15 s); it is new for Merge, Split, Extract, Delete, Reorder, Rotate, Compress PDF, Protect with a password, Remove a password, PDF to JPG and PNG and PDF to text.

### 7. A small dictionary reader, and why a listing failed

`Dict`, `isRef`, `isDict`, `idOfKey` with its private `objectKey` pattern, `callWithPassword`, `longestNumber`, `maxDictionaryJson` (the 64 MB cap, so `qpdf-dicts.ts` does not import `qpdf-json.ts`), `ObjectEntry`, `Dictionaries` and `readDictionaries` move into a new `src/engines/qpdf-dicts.ts`; `qpdf-json.ts` re-exports them, so no caller changes. `inspect.ts` and `page-tree.ts` import only `qpdf-dicts.ts`, so Merge, PDF to JPG and PNG and PDF to text do not fetch qpdf's update-writing steps (about 2.3 KB, architect's estimate; real figures at task 8.2). A `check:worker` rule: the built file holding `inspect.ts` contains neither `--update-from-json=` nor `--json-stream-prefix=`; `page-tree.ts` holds a marker sentence only it holds and is in `lateSources`; so is `qpdf-dicts.ts`, by the marker `--json-stream-data=none`, which only `readDictionaries` writes.

`readDictionaries` returns `null` for four causes (refused at the cap, past it after writing, qpdf failed, the JSON not what was expected). A new `listDictionaries` returns `'over' | 'failed' | Dictionaries`, and `readDictionaries` becomes `listDictionaries` with both failures as `null`, so its callers are unchanged. `over` is judged from the capped file, not from qpdf's exit code (architect), and before the exit code or any parsing: it is `over` when `qpdf.refused('/dicts.json')`, when the file is past the limit, or when `capFile` made the file and qpdf's printed text says no space was left (as `cappedWrite` judges); anything else that did not give a listing is `failed`. qpdf can finish with exit 0 after a refused write, so a unit test uses a stand-in qpdf that refuses a write and still exits 0, and gets `over`. At reading, `over` is `too-many-parts`; `failed` (qpdf could not write a listing of a file it counted, or wrote something else) is damaged, with the Repair link; each has a unit test.

### 8. `readPdf` reports the tree's state; callers keep their code

`readPdf` returns `{ outcome, printed, tree, pageIds }`: `tree` is `'sound' | 'fails' | 'repeats' | 'over' | undefined` (undefined when qpdf did not read the file as ready), `outcome` already maps it (`fails` → damaged, `repeats` and `over` → `unsupported`/`too-many-parts`, `sound` → ready with the walked count), and `pageIds` (sound only) is what the worker compares with PDF.js (decision 5). `inspectPdf`, `inspectPdfNamingCertificates` and Flatten PDF's and Fill a form's `makeInspect` keep their code and pass `pageIds` on in the internal field (decision 5's named type and key constant). A protected file is checked once its password is given. Flatten PDF and Fill a form list dictionaries once more at reading on their own instances; on 120,000 pages that is about 2.4–4 s more for them (task 8.1 measures both). Sharing one listing between the check and their plans is left for later.

### 9. Repair PDF reads and fixes such files

- **Reading** (since stage 2 also `deep` and the memory bound's `over` with `repeats`; an `unlisted` file the repair way, departures 20 and 22): the walk's `repeats` is looked at first: a file past the allowance of repeated listings is `too-many-parts` on Repair, as on every tool, with the shared words and no Repair link (UX, round 2: Repair's own damaged words, "No pages could be found…", would be untrue, as its pages can be found), before `pagesQpdfWrites` or any plain copy, which would make the copies. Because the walk counts repeats past every other fault and below nodes written in place (decision 3), neither a second fault nor a node written in place can send such a file down the `fails` route. Then `tree` `fails` is read as ready with the pages qpdf will write (`pagesQpdfWrites`, as today); a loop makes that count fail and the file is read the repair way, as today. `over`, on a file qpdf reads, is `too-many-parts`, as on every tool (UX, PM): Repair could not check or fix such a file, and must never call it sound.
- **Nothing to repair:** `qpdfReads` gives `sound` only when, besides today's rules, the tree passes, listed on the checker instance after `--check` (instance count unchanged).
- **The sweep** (both routes end there, on a plain copy) adds to its update, from `pageTreeCounts`, every node whose `/Count` differs and every kid whose `/Parent` is not the node listing it. On the plain copy qpdf has already made in-place kids indirect, set types and copied repeated pages; a loop never reaches the qpdf route; the pdf-lib route's `walkPages` already drops repeated nodes, including those met through a shared indirect `/Kids` array (tested on the qpdf route too). qpdf writes no linearization dictionary (tested: the result carries no `/Linearized`).
- **Before giving the file,** the final instance that runs `qpdf --check` lists the result and runs `pageTree`; a failure is `RepairFailed` ("too damaged"). If task 8.1 finds the 110 MB damaged file or 120,000 pages over the Node ceiling of 1.19 GB, the result's tree is checked after its bytes are read off and the listing let go before `--check`.
- Repair's own walk `pagesOf` is unchanged, so outputs of files whose tree passes stay byte for byte.

### 10. In the job: `readPages` and the tidied copy

`readPages` runs `pageTree` on the listing and trailer it holds and requires the pages to equal qpdf's list in order; a difference is "The pages could not be read." No qpdf call is added. This sees only qpdf's tidied plain copy (repeats copied, in-place kids made indirect), so it is a second line, not the protection: that rests on the reading check and decision 5's PDF.js comparison. `plainCopy` keeps its count: adding a listing there would cost every page tool's job about 2.5 s on 120,000 pages for no new protection, since the job runs on the bytes the reading checked and the page sends a job only for files read as ready.

### 11. A fixture and the shared test set

`tests/fixtures/make.mjs` gains `page-tree-lies.pdf` (shape 1). Every engine test that loops over the fixtures and names the damaged ones gains it; `README.md` gets its rows, and `compress-json-bomb.pdf`'s rows change to "too many parts to check" on every tool.

### 12. Requests, built files and weight

No qpdf instance is added at reading or in a page tool's job, so those requests are unchanged and still depend on the tool only; the extra call and the PDF.js comparison happen only on a ready file, and calls are not requests. PDF to JPG and PNG and PDF to text jobs fetch qpdf's script and WebAssembly (one request more a job, the same for every file; owner, 7 Dec, "Accept"), named in `tests/e2e/tool-files.ts` and in the Privacy draft's request paragraphs; task 8.2 records their job start time on a small file beside the bytes. Weight before a pick is unchanged; after a pick the reading code and words grow (task 8.2). Reading a file of very many objects keeps "Getting ready" up for seconds longer with no other sign; nothing is added to the page (UX).

## Threats

- **A crafted tree, linearization or `/Parent`:** refused at reading on every tool; PDF.js's view compared at reading and while drawing; refused again in the job where a listing is held; repaired by Repair.
- **Repeated pages to make qpdf copy:** at most 1,000 extra listings, counted over every reachable entry (below nodes written in place too) whatever other fault the file has, before any plain copy on every tool, Repair included; past that, too many parts to check.
- **A tree built to make the walk slow:** linear (decision 4).
- **A file padded past the cap:** turned away (decision 6).
- **An object stream that unpacks to gigabytes** (stage 2, security S1): qpdf unpacks each object stream whole while it lists, whatever `--json-stream-data` says, so a file under 1 MB could add about 1 GB at reading on every PDF page. qpdf's memory may grow by at most 384 MiB during the listing (departure 16); past it the file is too many parts to check, on the reading's one qpdf. Measured: the 256 MiB and 480 MiB shapes peak at 331 MB in Node (about +230 MB), against 589 MB and 1,094 MB before; the 1 GiB and 2 GiB shapes, which made qpdf fail at about 1.1 GB and read as damaged, are now too many parts at the same 331 MB.
- **Memory at reading:** the listing is held to 64 MB and qpdf's growth while listing to 384 MiB; worst measured shape +645 MB in Node (as built); task 8.1 measures Chromium, several files read one after another on Merge, and a phone estimate, against the ceilings (1.19 GB Node; the shared Chromium ceilings), and stops before building on if over.
- **An oversized file:** no new size limit; the cap is on the listing.
- **A hostile file name:** not used by the check; shown only as text.
- **Passwords:** only in qpdf's `--password=` argument on the existing instance; walked ids stay in the worker; nothing of the tree, the password or qpdf's printed text goes into an outcome, an error or the console.

## Risks / Trade-offs

- [Real files with wrong counts, types or parents are turned away] → they go to Repair, which fixes them (owner, 7 Dec). This includes shapes the two programs read alike today (a page with no `/Type`, a page written inside its parent's list, a page listed by two parents, a lying `/Parent`), turned away by the owner's 7 Dec "Turn them away too"; files some old writers made this way now need a trip through Repair.
- [A file with many repeated listings and a second fault] → the walk counts every reachable entry, so `repeats` wins (decision 3); unit tests with a lying `/Parent` on page 1, a wrong earlier `/Count`, a root with a `/Parent`, and the repeats below a node written in place (and one written in place inside another).
- [Reading takes seconds and hundreds of MB on files of very many objects] → measured; open owner question; if Chromium passes a ceiling, the listing can be indexed and only the tree's objects parsed (measured: saves up to about 250 MB of the worst +536 MB), named as the fallback at task 8.1.
- [One object number read with different contents by the two programs, from a broken or repeated cross-reference, or a table PDF.js rebuilds in its recovery reading] → in the shapes measured qpdf refused the file; the PDF.js comparison catches a different page object, not one object read differently; recorded. Turning off PDF.js's recovery reading is left for later.
- [The rules drift from PDF.js or qpdf after an upgrade] → the random-file agreement test fails; the upgrade steps name it.
- [A genuine file with more than 64 MB of listing is turned away] → owner's 7 Dec decision; the sentence says what to do.

## Migration Plan

None: one pull request; rolling back is reverting it.

## Alternatives considered

- A1. Rewrite counts in each tool's job, or give PDF.js a corrected copy (decision 2).
- A2. Read only the tree with targeted qpdf calls (decision 1).
- A3. Let files past the cap through (decision 6).
- A4. Check in `plainCopy` too (decision 10).
- A5. Compare every page object with PDF.js at reading (120,000 page lookups through PDF.js's worker); chosen instead: count, first and last at reading, and every page as it is drawn.
- A6. Sign PDF's picture work budget in this change: a separate change, next (owner, 7 Dec, "Yes, next change").

## As built

Built on branch `claude/page-count-plan` (8 Dec 2026). Departures from the plan above, then the measurements of tasks 8.1 and 8.2.

### Departures

1. **A page object listed twice is a fault wherever it is** (decision 3's table, the tool-engines delta and the proposal updated). The agreement test (task 2.3) found that PDF.js 6.5.438 refuses a page object met twice as a loop in some layouts and not others: its last-page check and its page lookup each keep a set of the objects met, and its fallback walk (`getAllPageDicts`) stops at the first repeat. Seed 80 (one page listed three times in an inner node) counted 6 pages in PDF.js and 7 in qpdf, so the plan's "a page listed twice by the same node passes" broke the agreement. Now any repeated listing is `repeat` (damaged, with the Repair link; Repair copies the page), and more than 1,000 repeated listings are still `repeats` (too many parts). A file of 1,001 listings of one page is damaged, not ready.
2. **The `inspect` message carries the page's own id for the file** (`documentKey`, optional, `f` and up to nine digits, the same key thumbnails carry), so the worker can keep each file's walk and compare every page PDF.js draws. The walk stays in the worker that read the file: a reading worker started afresh (after a job, a thumbnail's time limit or Cancel) has no walk for files it did not read, so its drawings are not compared; the comparison at reading has already been made for each file. Closing this gap would need a qpdf instance in that worker (a request) or the ids on the page (refused by the spec).
3. **The comparison at reading opens a PDF.js document of its own and closes it**, on the drawing chain, rather than keeping it as the thumbnail document, so the page's record of which document the worker keeps stays true. Each PDF is therefore opened by PDF.js once more per reading. It is made only once the thumbnail code has settled: a reading never waits for PDF.js (the full end-to-end run found that waiting held the main button while PDF.js was held back, `thumbnails.spec.ts`), so on a first pick over a slow link the reading is decided by the qpdf check and each page drawn later is compared. A document PDF.js cannot open, or a page it cannot find, leaves the decision to the qpdf check. Every PDF tool makes this comparison, Compress PDF, Protect with a password, Remove a password and Fill a form included, because every PDF tool's page draws each listed file's first page as a thumbnail with PDF.js; only the picture tools (whose thumbnails are pictures) do not, and the comment in `worker-core.ts` now says so. The walk a worker keeps for a file is forgotten when the page lets the file go: a `forget` message carrying only the page's id for the file, sent when a file is removed or replaced (not the last, which ends the worker) and when a drawing finds it damaged (`page-tree-worker.test.ts`).
4. **Repair's sweep also types pages** (`/Type /Page`) and untypes nodes typed `/Page`, beside `/Count` and `/Parent`, as a page with no type would otherwise fail the final check; it changes nothing on a tree that already passes, so those outputs are byte for byte as before. A clean file whose listing passes the cap, or whose pages are listed too many times, sent straight to Repair's job stops as too damaged (never "no damage").
5. **Extract images** turns every page-reading failure into `output-too-large` (its own rule), so a lying plain copy given straight to its job stops that way, not with "The pages could not be read." (direct job only; the page reads such a file as damaged).
6. **Task 4.4's list** named the linearized decoy among the damaged files; by the spec ("the file reads as ready with 4 pages") it reads as ready with qpdf's four pages, and the test says so.
7. **The crafted linearized files** written for the tests fail `qpdf --check` on their hint stream (the table above records "clean" for the planning files); PDF.js reads them as measured, and nothing here depends on the check.
8. **The worst listing under the cap** (`make-large.mjs --dictionaries`) holds 585,000 dictionaries (`<< /K 1 /N next 0 R >>`, a chain from the catalog, packed by qpdf), a 4.4 MB file whose listing is 66,740,226 bytes, 99.45% of the cap.
9. **PDF.js's opening counts** in `thumbnail-cap-edges.test.ts` are 40 reading units lower (five cases, measured again by bisection), as PDF.js no longer parses a file's first object as a linearization dictionary.
10. **Fill a form at reading** makes one qpdf instance for a file too large inside to check (it made five for `compress-json-bomb.pdf`), as for a damaged file; the Privacy draft's Fill a form sentence says so.
11. **Flatten PDF's depth test**: a tree deeper than 64 levels now stops in the shared page reading, so Flatten's own depth cut is no longer reached from such a file.
12. **The PDF to JPG and PNG and PDF to text jobs on 120,000 pages** were not run to the end (PDF to text takes about 36 minutes): PDF to JPG and PNG stops at once there (more pages than one zip holds) and was measured to that stop; PDF to text was measured over its first 2,000 pages.
13. **The thumbnail cap's 2-million-dictionary page tree** (`thumbnail-cap.spec.ts`, Rotate PDF) now reads as too many parts to check (its listing is about 256 MB): the browser test asserts that, and since stage 2 a smaller shape (three pages, the middle one holding 2 million empty dictionaries, a listing of about 26 MB) reads as ready and keeps PDF.js's reading-unit bound tested in the browser (page 2 gets no picture). `fill-pdf-form.spec.ts` and `flatten-pdf.spec.ts` say the shared too-many-parts words for `compress-json-bomb.pdf`.
14. **The tool worker grows by 514 B gzip** at stage 1 (545 B in all, see Weight), not "only by the new reason's string" as task 8.2 planned: the comparison with PDF.js (decision 5), the walks it keeps and the `tree-mismatch` message are worker code. Recorded under Weight; owner question 6.

Stage 2 review (8 Dec 2026), fixes that changed behaviour or a figure:

15. **Repair's final check on a result too large inside to list** (`'over'` from the bounded listing) stops with the shared output-limit sentence ("The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it."), not "too damaged". The too-many-parts words are a reading outcome (`unsupported`), and a job has no failure kind for them; adding one for a result no test file reaches was not judged worth a new kind. A result that fails the walk, or that qpdf cannot list, is still `RepairFailed`.
16. **qpdf's memory is bounded while it lists a file's own bytes** (`listBounded`, security S1), instead of charging object streams with the strict decoder as the review suggested. qpdf unpacks a whole object stream into its memory to read any object in it, even with `--json-stream-data=none`, so a file under 1 MB added about 1 GB at reading. Measured while planning the fix: qpdf cannot give an object stream's raw data without first reading every object (`--json-object` reads them all, which is the bomb itself: 589 MB on the 256 MiB shape, 3.8 s on the worst genuine listing), so the decoder could not be fed without the very unpacking it was to bound; `--show-object` costs one qpdf call per object stream (5,850 on the worst genuine file); and an encrypted file's object streams cannot be decoded without qpdf. Instead, during the one listing call, WebAssembly memory may grow by at most 384 MiB (`maxListingGrowth`, about 1.8 times the 214 MiB the worst genuine listing under the cap needs; 124 MiB for 120,000 pages; none for the 110 MB file): `call(args, { growth })` in `qpdf.ts` refuses a larger `WebAssembly.Memory.prototype.grow` for the call's duration (qpdf runs synchronously, so no other memory grows meanwhile on that thread; the browser's own `grow` is put back whatever happens), qpdf's allocation fails, and the listing is `'over'`, too many parts to check. It bounds every shape the listing could be made to hold, encrypted or not, at no added work; no qpdf instance or request is added. It applies at reading (so PDF to JPG and PNG and PDF to text jobs, which read through `readPdf`), to Repair's "nothing to repair" check and to its final check. Listings of plain copies (`readPages`, Repair's sweep) are left unbounded: a plain copy holds no object streams, and its file passed the bounded reading. Test stand-ins that wrap `qpdf.call` must pass its options on (`recordingTools` and the page-tree job test now do).
17. **Running out of memory while listing is thrown**, not given as `'failed'` (code review): `listDictionaries` rethrows when `outOfMemoryHere(error)`, a copy of `outOfMemory` in `src/widget/memory.ts` held to the same answers by a test, because that file is built into the tool worker and the reading must not import from the worker's file (decision 7's rule, and departure 18's).
18. **The walked-pages key is a type only** (`WalkedPagesKey = 'walkedPages'`, architect): as a run-time constant in `types.ts` it made `inspect-*.js` import from `tool.worker-*.js` for one string. The literal is written where it is used (`inspect.ts`, `fill-pdf-form.ts`, `worker-core.ts`'s `splitWalked`), and `check:worker` refuses any `tool.worker` import in the reading's file.
19. **A `/Type` that is not a direct name fails the tree** (security M1): in qpdf's JSON an indirect `/Type` is the string `N G R`, which the walk took for "not `/Page`", while PDF.js 6.5.438's `getPageDict` resolves it and shows such a node as a page (a node over two pages, with its own drawing, showed "DECOY" in their place). A node's or the root's `/Type` must be absent or a direct name other than `/Page`; a page's must be the direct `/Page`. Repair's sweep sets every node's `/Type` to `/Pages`. The random agreement test gains indirect `/Type`s and the crafted shapes the decoy.
20. **A tree deeper than 64 levels is too many parts to check on every tool**, not damaged (code review): Repair PDF could not fix it without moving pages to other nodes, which changes what they inherit, so the damaged notice's Repair link would lead to a dead end, as for too many repeats (decision 6). The walk gives `depth` over every problem but `repeats`; `readPdf` reports the tree as `deep`.
21. **Repair's sweep and walk fix the other shapes the tools send it** (code review): the root's `/Parent` is removed, `/Kids` entries that are not indirect dictionaries (a missing object, a number) are dropped, and a `/Kids` that is not an array becomes `[]` (its node's `/Count` 0), in the qpdf route's sweep and in the pdf-lib route's `walkPages` (qpdf refuses to write a root with a `/Parent` or a missing kid, so those files take the pdf-lib route). Outputs of files whose tree passed are unchanged.
22. **A file qpdf counts but cannot list** is `unlisted` in `readPdf` (still damaged on every other tool), and Repair reads it the repair way without asking qpdf for the pages it will write (security L1), since its repeated listings are not known. The job's qpdf route is unchanged (Left for later).
23. **A thumbnail or page preview gets its address only once the list is shown** (`useToolRun`, `addressesShown` in `src/widget/thumbnails.ts`; a gap already on `main`, found here). The full end-to-end runs failed twice on `sign-pdf.spec.ts`'s "after Start again … never given an address" (32 targeted runs passed): a thumbnail whose reply reached the page just before the main button was pressed got its `blob:` address in the reply's promise, but React drew it only in a later task, by when the list was held hidden for the job (`KeptAsWas`); the result then took the list's place and "Start again" revoked the address unshown. The page never used the bytes, but an address was made for a picture it did not show. Now the bytes wait in a ref with no address, and a layout effect gives them their address after a commit with the list shown, so the picture is drawn in the same task and no press can come between; a picture that arrives as a job starts waits in memory only and gets its address if the list is shown again (Cancel, a failure), and is dropped by "Start again", removing or replacing its file, a tree mismatch, leaving and unmount, as before. The placement preview follows the same rule. A failing-first test (`sign-pdf.spec.ts`, "a thumbnail that arrives as the main button is pressed …") holds the thumbnail's reply until the main button is ready, lets it through and presses after the reply's promise has settled but before the next task; it failed 5 of 5 on this branch before the fix and 3 of 3 on `main` (9cdac2a), and passes 5 of 5 after; it also checks every earlier address no longer loads after "Start again". Whether this change widened the window was not shown: from the reading's answer to the first thumbnail on `text.pdf` took 105–194 ms on `main` and 84–169 ms here (eight runs each, desktop, unloaded). The window between the address and React's drawing is a few milliseconds unloaded and longer under three workers. Weight: `ToolWorkspace-*.js` 39,339 → 39,570 B gzip (+198 B for this rule, +33 B for the `forget` message of departure 3), the tool worker 8,721 → 8,746 B; most fetched after a pick 2,127.8 KB; nothing before a pick changes.

### Measurements (task 8.1)

Node: each step in a Vitest fork of its own (`maxRSS`; the fork alone holds about 104 MB), `main` against this branch. Chromium: the built pages on two preview servers, the resident memory of the launched browser's own processes added up every 0.2 s, over its level just before the pick (reading) or the pick and the job. Phone estimate: Node time × 3.5.

| Step | File | Node, main | Node, this branch | Chromium, main | Chromium, this branch |
| --- | --- | --- | --- | --- | --- |
| Reading (Merge PDF in Chromium) | `pages-500.pdf` | 0.03 s, 112 MB | 0.07 s, 121 MB | 0.5 s, +25 MB | 0.7 s, +62 MB |
| | 110 MB file | 0.12 s, 432 MB | 0.10 s, 431 MB | 0.9 s, +317 MB | 0.8 s, +252 MB |
| | 120,000 pages, flat | 0.36 s, 184 MB | 3.84 s, 455 MB | 1.1 s, +112 MB | 3.8 s, +540 MB |
| | 120,000 pages, balanced (3,872 nodes) | 0.09 s, 155 MB | 2.79 s, 369 MB | 0.6 s, +94 MB | 2.6 s, +333 MB |
| | 585,000 dictionaries (worst under the cap) | 0.28 s, 162 MB | 6.22 s, 807 MB | 0.8 s, +108 MB | 5.1 s, +664 MB |
| | the same, three read one after another | | | 1.7 s, +136 MB | 14.5 s, +708 MB |
| | `compress-json-bomb.pdf` | 0.08 s, 125 MB | 9.97 s, 346 MB (too many parts) | 0.7 s, +56 MB | 3.9 s, +379 MB |
| Flatten PDF reading | 120,000 pages | 12.1 s, 637 MB | 15.5 s, 681 MB | 9.7 s, +476 MB | 11.7 s, +472 MB |
| Fill a form reading | 120,000 pages | 12.1 s, 634 MB | 14.8 s, 634 MB | 10.3 s, +448 MB | 11.7 s, +679 MB |
| PDF to JPG job (stops: more pages than one zip) | 120,000 flat | 1.5 s, 359 MB | 5.0 s, 632 MB | 2.8 s, +249 MB | 8.2 s, +587 MB |
| | 120,000 balanced | 0.4 s, 200 MB | 2.9 s, 410 MB | 2.0 s, +129 MB | 5.5 s, +322 MB |
| PDF to JPG job | 585,000 dictionaries | 0.6 s, 244 MB | 6.6 s, 808 MB | 2.0 s, +154 MB | 10.0 s, +704 MB |
| PDF to text job, first 2,000 pages | 120,000 flat | 33.2 s, 926 MB (page 1 at 1.5 s) | 36.8 s, 951 MB (page 1 at 5.1 s) | 19.9 s, +561 MB | 26.2 s, +788 MB |
| | 120,000 balanced | 2.1 s, 293 MB | 4.4 s, 511 MB | 3.7 s, +259 MB | 7.7 s, +453 MB |
| PDF to text job | 585,000 dictionaries | 0.5 s, 227 MB | 6.7 s, 813 MB | 2.2 s, +146 MB | 11.0 s, +688 MB |
| Repair PDF reading | 110 MB damaged | 0.3 s, 451 MB | 0.4 s, 448 MB | | |
| Repair PDF job | 110 MB damaged | 4.5 s, 1,326 MB | 4.6 s, 1,310 MB | 9.8 s, +1,824 MB (reading and job) | 9.3 s, +1,821 MB |
| Repair PDF reading | 120,000 pages | 4.5 s, 426 MB | 7.6 s, 490 MB | | |
| Repair PDF job (no damage) | 120,000 pages | 4.4 s, 328 MB | 7.1 s, 503 MB | 8.4 s, +370 MB | 11.8 s, +548 MB |

Against the ceilings (1.19 GB Node, 1.36 GB Chromium): every new peak is under them but Repair's 110 MB damaged job, which is over in this harness on `main` too and lower on this branch (its peak comes before the final tree check, so the fallback named in decision 9 was not needed). The reading's own worst cost is the worst listing under the cap: +645 MB and 6.2 s in Node (about 22 s at the phone estimate), +664 MB and 5.1 s in Chromium; three such files on Merge PDF reach +708 MB in Chromium, as each reading lets go of its listing. `compress-json-bomb.pdf` takes about 10 s in Node before it is turned away (about 35 s at the phone estimate).

### Re-measured after stage 2 (departure 16)

Node, the reading (`readPdf`) alone, each file in a Vitest fork of its own (`maxRSS`; this harness's fork alone holds about 86 MB), this branch before and after the stage 2 fixes (f40124e against the fix), two or three runs each:

| File | Before the fix | After the fix |
| --- | --- | --- |
| `pages-500.pdf` | 0.10 s, 87 MB | 0.07 s, 86 MB |
| 110 MB file | 0.15 s, 388 MB | 0.16 s, 391 MB |
| 120,000 pages, flat | 3.8–4.0 s, 412–413 MB | 3.7–4.5 s, 410–446 MB |
| 585,000 dictionaries | 7.1–7.4 s, 746–778 MB | 6.4–7.3 s, 769–836 MB |
| `compress-json-bomb.pdf` | 10.5 s, 310 MB (too many parts) | 10.1 s, 309 MB (too many parts) |
| object-stream bomb, 256 MiB of padding (261 KB) | 1.2 s, 587 MB, ready | 0.8 s, 331 MB, too many parts |
| the same, 480 MiB (490 KB) | 2.1 s, 1,069 MB, ready | 0.5 s, 333 MB, too many parts |
| the same, 1 GiB (1.0 MB) | 2.3 s, 1,104 MB, damaged (qpdf ran out) | 0.7 s, 334 MB, too many parts |
| the same, 2 GiB (2.0 MB) | 2.5 s, 1,108 MB, damaged (review's run) | 0.8 s, 341 MB, too many parts |

The bound adds no work: ordinary files are within run-to-run noise, so the figures above (task 8.1) stand. qpdf's own growth while listing (WebAssembly memory, measured by wrapping `grow`): 214 MiB for the 585,000 dictionaries, 124 MiB for 120,000 pages, none for the 110 MB file or `pages-500.pdf`, 496 MiB for the 256 MiB bomb. Chromium was not measured again: the bound acts inside qpdf's call, the same code in both.

### Weight (task 8.2)

No built file is added, moved or removed (70 files). Gzip, level 9, `main` → this branch:

- `inspect-*.js` 447 → 2,396 B (+1,949): the page-tree check and the dictionary reader now live with the shared reading; `plain-*.js` 4,001 → 3,531 B (−470), as the dictionary reader left it.
- `tool.worker-*.js` 8,186 → 8,700 B (+514): the comparison with PDF.js, the walks kept, the new message and the reason's string. The plan said the worker would grow only by the reason's string; the comparison (decision 5) is worker code.
- `ToolWorkspace-*.js` 38,854 → 39,167 B (+313): the notice and row words and the tree-mismatch handling.
- `pdf.worker.min-*.mjs` 371,886 → 371,519 B (−367): the linearization reader is no longer reached.
- Engines: `repair-pdf` +294, `pdf-to-images` +75, `pdf-to-text` +47, `crop-pdf` +21, `fill-pdf-form` +13; `thumbnail` +69, `pages` +62, `fields` +36, `stamp` +20; the rest within ±10 B.

Fetched after a pick, every PDF page: +2.0 to +2.1 KB (Merge PDF +2,485 B, PDF to JPG and PNG +2,561 B and PDF to text +2,528 B, as they did not fetch `plain-*.js` before; Repair PDF +2,307 B); the two picture tools +828 B (the worker and the workspace only). The plan expected well under 1 KB; the move of the dictionary reader into the reading's file is most of it. Most fetched after a pick: 2,124.8 → 2,127.3 KB (56 files, with the WebAssembly). The job sets of PDF to JPG and PNG (`qpdf`, `fflate`, `pdfjs`) and PDF to text (`qpdf`, `pdfjs`) now hold qpdf: no new file (qpdf is fetched at the pick), one more WebAssembly request a job; their job start on a small file is within noise in Node (`text.pdf`, two runs each: page 1 reached at 0.29 to 0.31 s against 0.26 to 0.35 s on `main`; in the browser the job also asks for qpdf's WebAssembly), and the walk adds about 3.5 s on 120,000 pages before PDF.js opens. Weight before a pick: every page within ±0.1 KB (hashed file names); every island's props byte-identical but Fill a form's, which carry its new `treeAdvice` word.

After the stage 2 fixes (gzip, level 9, against the figures above): `inspect-*.js` 2,396 → 2,669 B (+273: `listBounded` and the copy of the out-of-memory words, departures 16 and 17); `tool.worker-*.js` 8,700 → 8,708 B (the walked-pages key written as a literal, departure 18); `qpdf-*.js` (the wrapper, fetched after every pick on every PDF page) now 1,641 B with the memory bound; `repair-pdf-*.js` 9,441 B (its sweep and walk fixes, departures 15, 21 and 22). Most fetched after a pick 2,127.3 → 2,128.1 KB; still 70 built files; weight before a pick unchanged.

Final, after the stage 2 fixes and the address rule (departure 23), against `main` at 9cdac2a (gzip, level 9, measured on the built branch at 4e88d91): `inspect-*.js` 447 → 2,669 B (+2,222); `tool.worker-*.js` 8,186 → 8,731 B (+545: the comparison, the walks kept, the `tree-mismatch` and `forget` messages); `ToolWorkspace-*.js` 39,033 → 39,570 B (+537: the notice and row words, the tree-mismatch handling, the address rule and the `forget` message); `pdf.worker.min-*.mjs` −367 B. Most fetched after a pick 2,125.1 → 2,128.4 KB (`npm run weigh`); still 70 built files; weight before a pick unchanged. These are the figures owner question 6 and the pull request quote.

### Checks

Byte for byte (`Date.now` fixed, trailer `/ID` aside, encrypted outputs compared decrypted): every engine on every fixture, 1,486 of 1,518 reading outcomes and outputs as on `main`; the 32 that differ are `compress-json-bomb.pdf` (too many parts at reading on every tool, and its PDF to JPG and PNG, PDF to text and Repair jobs now stop) and the PDF to JPG and PNG and PDF to text jobs on `damaged-xref.pdf`, `damaged-cut.pdf` and `not-a-pdf.pdf` (now "The pages could not be read." before PDF.js). Repair on the 36 damaged kinds: 36 of 36 identical.

Failing first: the page-tree tests against a stub (19 of 25 fail), a walk that stops at the first problem (4 fail) and one that does not follow kids written in place (2 fail); the agreement test without the count rule, the `/Parent` rule (once per-node marks inherited through `/Parent` were drawn), the linearization place or the in-place walk; the linear-work test with shared arrays walked again (a `RangeError` after 35 s); the linearization tests against today's guard; every PDF tool's reading against `main`'s `inspect.ts`; Repair's page-tree tests against `main`'s `inspect.ts` and `repair-pdf.ts` (4 of 7) and without the sweep's fixes; the shared page reading without its check; the two `check:worker` rules.

## Owner questions

Decided on 7 Dec 2026: turning away a file past the 64 MB listing on every PDF tool ("Turn away"); refusing lying trees as damaged with the Repair link; Repair fixing the counts; Sign PDF's picture budget as the next change.

Decided on 7 Dec 2026 at stage 1 (`CLAUDE.md`, "Page-tree check: …"):

- **"Yes, ignore it":** the shipped PDF.js worker ignores a file's linearization dictionary (decision 5, task 3.1), beyond the 2 Dec "Yes, modify it", re-checked on each PDF.js upgrade.
- **"Turn them away too":** a page with no type, a page written inside its parent's list, a page listed by two parents and a page whose `/Parent` points elsewhere are damaged with the Repair link, and Repair PDF fixes them (decision 3, Risks).
- **"Accept":** the too-many-parts words give no limit or file size, a departure from `SPEC.md`'s Too large row (decision 6).
- **"Accept":** PDF to JPG, PDF to PNG and PDF to text jobs load qpdf to check the page tree, the same for every file (decisions 5 and 12; task 8.2 records the job start time).

Still open (defaults used; none blocks the build):

1. **Reading time and memory on files of very many objects** (as built): in Node +3.5 s and +271 MB on 120,000 flat pages, +2.7 s and +214 MB on 120,000 balanced; at the worst listing under the cap (585,000 dictionaries) +5.9 s and +645 MB, 6.22 s in all (about 22 s at a phone estimate); in Chromium +664 MB and 5.1 s there, and three such files read one after another on Merge PDF take 14.5 s (+708 MB, was 1.7 s); `compress-json-bomb.pdf` is turned away after about 10 s in Node (about 35 s at the phone estimate) and 3.9 s in Chromium, where it took 0.08 s before; PDF to text reaches the first page of 120,000 pages at 5.1 s, was 1.5 s; Flatten PDF and Fill a form list twice, 2.7–3.4 s more on 120,000 pages. The stage 2 memory bound changes none of these (re-measured, As built, Measurements). Default accept.
2. **The draft words** for a file too large inside to check, for the owner's text review: "<name> has too many parts inside for this tool to check.", "Open it in a PDF reader, print it to a new PDF, and choose the new file." (Fill a form: "Open it in a PDF reader to fill it in."), row "Too many parts to check"; beside Fill a form's own "This form is too large for this tool to check. Open it in a PDF reader to fill it in." On Split PDF "parts" may be read as its cuts; the alternative is "<name> is built in too complex a way inside for this tool to check." Default as drafted.
3. **1,000 repeated page listings** allowed before a file is turned away, and how (both the agent's choices): past the allowance the file gets the too-many-parts notice on every tool, with no Repair link, because Repair PDF would turn it away too (the plainer option, no dead end). The alternative is the damaged notice with the Repair link on other tools, leading to Repair's too-many-parts notice. Default as built (keep 1,000; too many parts, no Repair link).
4. **PDF.js's recovery reading:** when a file's cross-reference table is broken, PDF.js rebuilds it by scanning and can read an object differently from qpdf. The comparisons at reading and while drawing still catch a different page object; a different non-page object (one picture or font) is the remaining gap (Risks). Switching recovery off would change which files get previews, so it is not done here (Left for later). Default: leave it for later.

5. **Repeated page listings** (as built, departure 1): any page object listed twice is damaged with the Repair link, as PDF.js can count or show other pages; more than 1,000 extra listings stay too many parts to check. Default as built.
6. **Weight after a pick**: about +2.5 to +3.1 KB on every PDF page (+545 B in the tool worker and +537 B in the workspace chunk, which the picture tools also fetch; most fetched after a pick 2,125.1 → 2,128.4 KB), against "well under 1 KB" planned (As built, Weight). Default accept.
7. **Drawings in a fresh reading worker are not compared** (departure 2), and each PDF is opened once more by PDF.js at reading (departure 3). Default accept for now.
8. **The words below Compress PDF and other tools** still say "There is no fixed limit" on size, which stays true for a file's size; the too-many-parts limit is on its internal listing (page text review). Default leave as is.
9. **The 384 MiB bound on qpdf's memory while listing** (stage 2, departure 16): about 1.8 times the worst genuine listing measured; a file needing more is too many parts to check. Default keep.
10. **Repair's final check on a result too large inside to list** gives the shared output-limit sentence ("…far larger than expected…"), not the too-many-parts words, which a job cannot give (departure 15). Default keep.
11. **A page tree deeper than 64 levels** gets the too-many-parts notice on every tool, with no Repair link, rather than the damaged notice with the link (stage 2, departure 20; the agent's choice, for the same reason as question 3: Repair PDF could fix it only by moving pages to other nodes, which changes what they inherit). No genuine file is expected this deep. Default keep.
12. **The thumbnail and preview address rule** (departure 23), a fix for a gap already on `main`, rides along in this change (+198 B in the workspace chunk after a pick on every tool, and Edit PDF's placement preview): fine here, or should such fixes have their own pull request in future (part of "Shared pieces in tool pull requests")? Default fine.

## Found, not changed

- `plainCopy`'s and `readPdf`'s count comes from `--show-npages`; after this change it is checked against the walk at reading.
- Repair's `pagesOf` and the shared walk differ on shapes the plain copy settles.
- Focus falls to `<body>` after a file is turned away or found damaged (entry 43, shared), unchanged here.

## Left for later

- One listing shared by the check and Flatten PDF's and Fill a form's plans (they list twice at reading).
- Repair PDF draws thumbnails of a lying file (it reads such files as ready) without the PDF.js comparison, as there is no walk that passed to compare with (privacy, stage 2, item 5); its result is compared once chosen on any other tool.
- The comparison at reading is best effort (architect, stage 2): it is made only when PDF.js has settled and in the worker that read the file (departures 2 and 3); the protection rests on the qpdf check and the linearization place.
- Repair's job, for a file whose listing qpdf could not write at reading, still takes the qpdf route when qpdf can write it (departure 22); only the reading avoids asking qpdf for its pages.
- The listings of plain copies (`readPages`, Repair's sweep) are not held to the memory bound (departure 16).
- PDF.js's recovery reading (`loadDocument(true)`, which rebuilds a cross-reference table by scanning and can find other objects than qpdf; security, low): turning it off changes what files open in a preview, which needs an owner decision, so it is not in this change. The comparisons at reading and while drawing (decision 5) still catch a different page object; one object read with other contents is named under Risks.
