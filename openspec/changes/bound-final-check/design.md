# Design

## Context

Every PDF tool reads a file with qpdf (`readPdf`): it counts the pages, lists the dictionaries (capped), runs the filter check (`fix-filter-chains`), then walks the page tree. A job then hands the file to qpdf again:

- `plainCopy`;
- one of the writes (`--pages`, `--rotate`, a JSON update, `rewrite`);
- a final `qpdf --check` on the result.

`CLAUDE.md` entry 66 recorded that those later calls have no bound of their own, and made bounding them a launch item. This change bounds the calls that read pages' drawings:

- the final check, and the input checks in Protect, Remove a password and Repair;
- page selection.

The calls that unpack and pack streams again (`plainCopy`, the rewrites, Merge's write, Compress's `--recompress-flate`) are the next change, `bound-stream-unpacking` (decision 7).

## Measurements

All in Node, qpdf 12.2 WebAssembly, the site's own wrapper, one fresh instance per call. Files were built in the test with `page-tree-helpers.ts`; stage 1 security's probes are in the session scratchpad (`p1`–`p12.mjs`).

| Shape (file size) | Call | Time, memory |
| --- | --- | --- |
| 4 pages × 10 references to one 16 MiB stream of `0 0 m `, shared `/Resources` (≈ 8 KB) | `--check` | 168 s |
| same, unshared | `--check` | 161 s |
| same | `--pages . 1-2 --` | 89.7 s (shared); 3 ms (unshared) |
| same | `--remove-unreferenced-resources=no --pages . 1-2 --` | 3 ms |
| same | `--decode-level=none --stream-data=preserve in /dev/null` | 2–3 ms |
| same | `--rotate`, `plainCopy`, `losslessOptions`, `--flatten-annotations=print --generate-appearances` | 2–116 ms |
| root `/Pages` with `/Resources << >>`, pages with own direct `/Resources` and `/Contents [7 0 R ×10]`, 4 MiB stream (7 KB) | `--pages . 1-2 --`: `auto`; `no`; without the root `/Resources` | 18.7 s, 129 MB; 3 ms; 20 ms (security) |
| 4 pages × 10 × 16 MiB of spaces, shared | `--decrypt --pages . 1-z` (Merge) | 6.9 s |
| 5 × 10 × 16 MiB of spaces | `--check`; with `--decode-level=none` | 14.7 s, +448 MB; 13.2 s |
| 8 pages, own 2 MiB `0 0 m ` drawing each, shared `/Resources` | `--pages . 1 --`; `--pages . 1-8 --` | 0.50 s; 4.0 s (only selected pages are parsed) |
| Content parse rate, worst tokens (`q `, `a `, `0 0 m `) | `auto` pruning | 3.6–3.7 MiB/s (security) |
| One qpdf: JSON listing, then the structural check, then the check again; or the check, then JSON | | all exit 0: a write to `/dev/null` and JSON work in either order |
| Every fixture (34) | structural check vs `--check` | same exit codes (2 on the damaged, not-a-PDF and password-without-password files, 3 on `warning.pdf`, 0 elsewhere); never notably slower (`compress-json-bomb.pdf` 5.08 vs 4.88 s, `pages-500.pdf` 43 vs 86 ms, `compress-scans.pdf` 3 vs 463 ms) |
| `compress-bomb-attachment.pdf` | `--decode-level=generalized --compress-streams=n` to `/dev/null` | `bad_alloc` after 2.2 s (rejected variant) |
| Every fixture, pages 1–4 one at a time | `--pages` with `auto` vs `no` | same sizes on every fixture but `page-tree-lies.pdf` (2,931 vs 3,095 B) |

`qpdf --check` unpacks every stream whatever `--decode-level` says (measured in `fix-filter-chains`). It parses every page's drawing once per reference, and decodes JPGs.

The structural check reads and writes every object without unpacking anything. qpdf still checks the header, the cross-reference table, the trailer, every object's syntax, the encryption and the password, and warns (exit 3) when it recovers anything.

## Goals / Non-Goals

**Goals:**

- No check and no page selection in a job reads a page's drawing beyond a bound we set.
- Ordinary files give the same outputs, outcomes and words.
- Outputs are still proven sound by real `qpdf --check` in tests.
- The site's own files fetched stay the same for every file.

**Non-Goals:**

- Streams qpdf unpacks and packs again (decision 7).
- The browser's JPG decoding in the compress tools.
- PDF.js, which the thumbnail cap bounds.
- Fill a form's and Flatten PDF's own qpdf drawing calls, already counted.
- A time bound on qpdf itself: WebAssembly runs synchronously and cannot be stopped from inside.

## Decisions

### 1. One structural check replaces every in-job `qpdf --check`

`checkWritten(qpdf, path, passwordArgs = [])` in `src/engines/qpdf.ts`:

- It calls `[...passwordArgs, '--decode-level=none', '--stream-data=preserve', path, '/dev/null']` and returns qpdf's result. Every caller judges it with `finished`, as before.
- A password goes in memory as `--password=…`, as `rewrite` already passes it. A password with a line break is refused, as `callWithArgumentFile` refuses one (stage 1, architect). `qpdf.ts` cannot import `qpdf-json.ts`.

The ten call sites:

- `writePages`, `writeTurned` (`plain.ts`);
- `writePageUpdate` (`pages.ts`);
- `writeUpdate` (`qpdf-json.ts`);
- Split's parts;
- Protect's two;
- Remove a password's;
- Repair's two.

Rejected alternatives:

- `--check` with `--decode-level=none` still unpacks and parses (13.2 s above).
- Writing with `--decode-level=generalized --compress-streams=n` buffers decoded data (`bad_alloc`).
- Dropping the check would lose the recovery warning and the password test that Protect and Remove a password need.

Exit 3 (warnings) stays accepted, as `finished` does today.

**Call order on each instance.** A write to `/dev/null` and a JSON call work on one instance in either order (measured). The orders after this change, each pinned by a test:

| Instance | Order |
| --- | --- |
| Protect's `verify` | JSON, then the check with the password, then without it |
| Remove a password's `verify` | JSON, then the check |
| `qpdfReads` | listing JSON, then the check, then possibly `--show-npages` |
| Repair's final | the check, then the listing |

**What is lost** is the check that stream data unpacks and drawings parse:

- For our own writes, which change stream data only through our own capped encoders, the fixture loops cover it with real `qpdf --check` (quality-gates).
- A visitor's damaged stream data passes through as it came, as qpdf's own rewrite keeps it. Before, `--check` gave exit 3 on it, which `finished` already accepted.

A guard test scans `src/engines` and allows no `'--check'` outside comments.

### 2. Page selection

**Merge PDF and Reorder pages** keep every page, so pruning only drops names no page uses. They always pass `--remove-unreferenced-resources=no`. A fixture whose resources hold names no page uses would change; task 3.1's byte-for-byte check is the stop for that (stage 1, program manager).

**Split PDF, Extract pages and Delete pages** import `pruneMode(tools, plain)` from `src/engines/page-resources.ts`, and pass the mode to `writePages` and `keepPages` or to Split's part calls. It is not in `plain.ts`, which twenty engines fetch (stage 1, architect). It runs once per job, before the writes, and every job starts the same two qpdf instances.

1. **Listing.** `readDictionaries` lists a fresh qpdf on the plain copy (64 MiB cap). Past the cap: `no`.
2. **qpdf's test, copied exactly** (stage 1, security). This is `QPDFJob::shouldRemoveUnreferencedResources`: a queue from the root `/Pages`, with each object taken once.
   - Any node with `/Kids` and a non-null `/Resources` means shared.
   - For a page or a form: an indirect `/Resources` already seen means shared, and so does an indirect `/XObject` dictionary already seen. One seen-set holds both kinds of id.
   - Each `/XObject` entry whose `/Subtype` is `/Form` goes on the queue.
   - Nothing shared: `auto`. qpdf then parses nothing (3 to 20 ms above).
   - A queue past 1,000,000 entries or 64 levels: `no`.
3. **Counting, with sharing.** The work counted is:
   - the unpacked length of every page's `/Contents` streams, once per reference;
   - every form named through the page's resources, once per page, whether or not the form has resources of its own; forms' own resources are followed to 64 levels.

   A page's resources are found as qpdf finds them: its own `/Resources`, else the nearest ancestor's, climbing `/Parent` at most 64 levels as Flatten's page-copy count does (past it: `no`). qpdf parses forms named only in an ancestor's resources: an 8 MiB form named from the root's `/Resources`, pages with none, took 1,955 ms for one page (stage 1 security, round 2).
   
   qpdf parses only the selected pages (measured), so counting every page bounds every selection, and Split's parts together parse each page once.

   Raw data comes from one capped call on the second instance (`--decode-level=none`, ids in an argument file). If more than 2,000 distinct streams are needed, or their stated `/Length`s add up to more than the budget, the answer is `no` without the call. Raw bytes are at most what they unpack to for unfiltered data and only fractionally more for incompressible Flate, so a raw sum past the budget is already past it unpacked.

   Each stream is measured as follows:
   - unfiltered: its length;
   - `/FlateDecode` or `/Fl` with no predictor: the browser's decompressor, counted with a stop;
   - anything else, or a stated length that is not a whole number: `no`.
   
   The work stops at a fixed 24 MiB. That is about 6.5 s of parsing at the worst measured rate (3.6 MiB/s). It is fixed, not grown with the plain copy, which a crafted file can make large for free (stage 1, security).
4. **Doubt.** These give `no`: a listing failure, no decompressor, a missing id in the raw read, or a failed call.

`no` is always correct: parts keep the shared resources as they are, and can be larger. `auto` is today's behaviour. On every fixture the two give the same sizes (above).

### 3. Repair PDF's "nothing to repair"

`qpdfReads` uses the structural check on the same instance and memory budget. Its answer `'sound'` becomes `'clean'`: a candidate, not a result.

Every readable file runs the same steps: the plain copy, the sweep, the final write and the final check. A clean file gives no new file when all of these hold:

- the plain copy finished with exit 0, which `rewrite` reports through a new option, `onCode`; its return type is unchanged (stage 1, architect);
- the sweep made no update entry and no replacement;
- the tree was not fixed.

The sweep returns whether it changed anything. The final write still runs for a clean file, so the instance count does not tell whether the sweep changed anything (repair-pdf privacy scenario, stage 1 program manager). The final check, then the listing, stay under `maxListingGrowth`.

Effects:

- A file with only damaged Flate data is still repaired.
- A file whose only fault is a corrupt JPG, which `--check` decoded and flagged, is now "nothing to repair". The sweep never judges `/DCTDecode`, and this is named in the delta (stage 1, architect).
- A sound file now pays a plain copy, a sweep and a final write before "nothing to repair". Repair PDF is held.

### 4. Protect and Remove a password

- **Protect** checks the result with `checkWritten(qpdf, '/in.pdf', ['--password=P'])`, which must finish. Then, on the same instance, it checks with no password, which must fail with qpdf's invalid-password words. The `encrypt` JSON check, first on that instance, stays.
- **Remove a password** reads `encryptedIn` as today, then runs `checkWritten` with no password.

### 5. Tests stay on `qpdf --check`

Every engine's fixture loop keeps running real `qpdf --check` on its outputs in Node (quality-gates). A new test asserts that no engine source passes `'--check'`.

### 6. Requests

- The reading is unchanged.
- Split, Extract and Delete jobs always start the listing and raw instances, so their count does not depend on the file.
- Repair's job makes a repair's instances for every readable file.
- The browser's decompressor fetches nothing. If the build splits `page-resources.ts` into a file of its own, it is a new built file fetched after every pick on `/split-pdf`, `/extract-pdf-pages` and `/delete-pdf-pages`, the same for every file; "As built" records it and its weight (stage 1, architect).

### 7. What moves to `bound-stream-unpacking`

Stage 1 security measured these shapes against `plainCopy`, the rewrites, Merge's `--decrypt --pages` and Compress's `losslessOptions`. They need their own cost model, request plan and review:

- **One-step Flate arrays** (`[/FlateDecode]`, `[/Fl]`, behind `/ASCIIHexDecode` or `/ASCII85Decode`): 1.7–2.5 s per 261 KB.
- **`/Crypt` steps beside Flate,** which qpdf strips before unpacking: 1.7–2.0 s per 256 MiB.
- **LZW.**
- **Predictor costs.** Predictors are 4 to 24 times slower per byte than plain Flate (7 ms per MiB; `/Predictor 2` at 1 bit per component, 167 ms per MiB).
- **ASCII85's `z`**, 4 bytes per character.
- **Compress's `--recompress-flate`,** which unpacks every Flate stream: 4 × 256 MiB in a 1 MB file took 7.4 s; with a predictor, 18.4 s per 261 KB.
- **Merge's total across files.**
- **Repair's pdf-lib route.**

Each is linear in the file's size, with flat memory, inside the worker that Cancel ends. `CLAUDE.md` keeps it as a launch item that blocks launch.

## Risks / Trade-offs

- **Damaged stream data in our output goes unnoticed in the browser.** Our writers are tested with real `qpdf --check` over every fixture, and a visitor's own damaged streams passed through before too.
- **Larger parts.** Split, Extract and Delete parts can be larger for files whose pages share resources past the 24 MiB budget. The output is still correct.
- **Job time.** Split, Extract and Delete jobs pay a listing, which is +3.5 s on the 120,000-page file at reading (entry 59). Measured in task 6.1.
- **Repair on sound files** costs more. It is held, and the answer is found only after the main button either way.

## Threats considered

- **Repeated references to one stream.** The structural check never unpacks them, `pruneMode` counts every reference, and `--pages` with `no` never parses.
- **qpdf's sharing test.** Copied exactly, root `/Resources` and `/XObject` ids included. Each shape is timed against `auto` in a test, so a mismatch shows as time.
- **Forms.** Nested through resources: walked once per page, 64 levels.
- **Progressive JPGs.** No check decodes DCT now, and `plainCopy` and the rewrites leave `/DCTDecode` alone at the default level (pinned).
- **A crafted large plain copy.** It cannot raise the budget, which is fixed.

## Weight and loading

- `page-resources.ts` sits in the Split, Extract and Delete engine files, or in a shared file of its own fetched after every pick on those three pages (engines load on every pick). No other page fetches it.
- `check:worker` gains:
  - `page-resources.ts` imports nothing under `tools/`;
  - it is imported only by those three engines;
  - its marker is in no file `plain-*.js` holds.

## As built

What was built follows decisions 1 to 6, with these departures and findings.

**Departures**

1. **A password with a line break works; it is not refused** (decision 1). `checkWritten` passes the password only in qpdf's in-memory argument list, never in an argument file, so the line break needs no refusal. Refusing it would stop Protect's and Remove a password's checks on a file whose own password holds one, which every other step accepts. Tested in `bounded-check-steps.test.ts` (task 2.3).
2. **Repair PDF, past the listing cap, keeps a damaged stream as it was** (`repair-pdf` delta, "How a file is repaired"). This departs from `SPEC.md` "Definition of done", "Output passes `qpdf --check`", for visitor files outside the test set: running `--check` again would reopen the unbounded unpacking this change removes, so the bound wins and every test-set output still passes `--check`. With no listing there is no sweep, and the structural check does not unpack streams, so a damaged Flate drawing in such a file is given as read, never called sound (`sweep` reports an unlisted copy as changed). Before, qpdf's `--check` unpacked every stream and called the file too damaged. Files past the cap have about 400,000 objects or more. A file within the cap is still cut back by the sweep and passes the full `qpdf --check` (tested).
3. **Repair PDF judges fast web view itself** (`repair-pdf` delta, "A file with nothing to repair"). qpdf's `--check` read a linearized file's hint stream; the structural check does not. Only linearization dictionaries whose `/L` is the file's length count, as in qpdf's `isLinearized` (a file appended to since, an incremental update, is not linearized, and stays "nothing to repair"). None counting is fine; exactly one must agree with the walked tree (`/N` the page count, `/O` the first page); two or more are never called sound. Otherwise the file is repaired, which writes it without fast web view. Nothing is unpacked. Found by `page-tree-repair.test.ts`'s "linearized, lying" shape.
4. **Repair PDF sweeps every readable file**, so a sound file whose one page's drawing unpacks past the sweep's 64 MiB page cap stops naming the page, where `--check` once called it sound at 100 MiB (new scenario in the delta; `page-tree-repair.test.ts`).
5. **A file's own damaged picture data no longer fails a job,** a second departure from `SPEC.md` "Definition of done", "Output passes `qpdf --check`", for visitor files outside the test set, for the same reason as 2: decoding every picture in a job is the unbounded work this change removes. qpdf's `--check` decoded pictures and failed on a JPG whose data disagrees with its dictionary (`compress-pdf.test.ts`), so Compress PDF failed with "did not pass qpdf's check". The structural check decodes nothing, so the picture goes into the new file as stored, as in the input. Readers draw it as they drew the input's.
6. **Crop PDF is judged on qpdf's share in task 2.2.** Crop measures each page with PDF.js, about 2 s a page on the repeated-drawing shape (11.4 s for four pages, qpdf 21 ms). That work is bounded by the thumbnail cap's reading units, not by this change; heavy operator lists are the known limit `fix-operator-list-weight` (CLAUDE.md entry 48).
7. **`Removal` is declared in `plain.ts`** and re-exported by `page-resources.ts`, so `check:worker` can require that only the Split, Extract and Delete engines import `page-resources.ts`.
8. **Fill a form in task 2.2** gets one empty text field on page 1 of the crafted file and its own reading's outcome, so its job runs.
9. **Page words change** (proposal, "No change to"). Under `no`, a Split, Extract or Delete part keeps the shared resources whole, so it can hold pictures, fonts and drawings only left-out pages showed; a program can find and copy them, with any text inside. This happens on large files and on any the tool cannot measure, not only crafted ones (stage 2, privacy 1). The three pages and the Privacy draft now say so in one sentence each, tied to the test "keeps, under no, a picture that only a deleted page showed". To keep each page within 500 words, Split's cut and password answers and Extract's order example were shortened with the same meaning (Delete 498, Extract 497, Split 499 words). Our own bounded pruning, which would drop them, is left for `bound-stream-unpacking`.
10. **Task 2.2 asserts time and that each output opens,** not memory or real `qpdf --check`, on a 4 MiB drawing named ten times on each of four pages (the delta's scenario says so). Real `--check` on that output would read the 160 MiB again, the minute this change removes; every fixture output is still checked with real `--check` in each engine's loop. Memory was measured by hand (Results).
11. **Repair's two checks go through `checkWritten`,** which takes `call`'s options (Repair's memory budget) as a fourth argument; no check's arguments are built anywhere else.

**Results**

- Every engine's reading and job on every fixture (782 rows, `Date.now` fixed), against `main` at aaf826c: every reading's outcome and page count unchanged; every output byte for byte apart from the trailer `/ID`, with Compress PDF's three encrypted outputs compared decrypted with `--static-id` (identical). One exception: Merge PDF given `page-tree-lies.pdf` straight to its job writes 23 bytes more, an unused resource kept under `no`; the reading turns that file away as damaged.
- qpdf instances: Split, Extract and Delete start two more on every file (`pruneMode`'s lister and reader, whatever the file). Repair PDF on a file it calls sound now starts a repair's instances (5 or 6 more than `main`'s one), so the count tells nothing. Every other tool unchanged.
- Requests: `uniform-requests.spec.ts` passes for `/split-pdf` (with the shared-resources file), `/extract-pdf-pages` and `/delete-pdf-pages`.
- Weight (first build; see "Stage 2" for the final figures): a new built file `page-resources-*.js`, 1,379 B gzip, fetched by Split, Extract and Delete only (71 built files). `split-pdf-*.js` 1,026 → 1,076 B, `extract-pdf-pages-*.js` 336 → 373 B, `delete-pdf-pages-*.js` 446 → 483 B, `plain-*.js` 3,555 → 3,610 B (every PDF page), `repair-pdf-*.js` 9,914 → 9,990 B. Most fetched after a pick 2,136.8 → 2,137.2 KB. Every built page before a pick unchanged (compared with hashes and island ids set aside).
- The crafted file: Rotate PDF's job about 40 s on `main` → under 1 s in Node; the e2e download in 3.7 to 3.9 s at phone and desktop width. Every engine of task 2.2 finishes both shapes in under 5 s.
- Timings (task 6.1), in Node, shortest of two runs, `main` → this change:

  | File | Rotate PDF | Protect | Split PDF | Extract pages |
  | --- | --- | --- | --- | --- |
  | `pages-500.pdf` | 167 → 144 ms | 163 → 158 ms | 353 → 421 ms | 169 → 240 ms |
  | the 110 MB file | 1,309 → 1,093 ms | 4,423 → 3,589 ms | one page, not split | 1,179 → 1,346 ms |
  | the 120,000-page file | 12,060 → 10,969 ms | 8,495 → 6,665 ms | not timed | not timed |

  Rotate PDF and Protect are faster everywhere, so the stop rule is not met. Split's and Extract's added time is `pruneMode`'s listing: 68 ms on `pages-500.pdf`, 165 ms on the 110 MB file and 3.1 s on the 120,000-page file (each `auto`). On the 120,000-page file their own `--pages` selections ran over 20 minutes on `main` before the run was stopped; this change leaves those selections as they were, so they were not timed again.

**Stage 2**

The panel's first round (code, security, privacy, architect, program manager) asked for changes; each fix below has a test in `bounded-check-steps.test.ts` that fails on the first build and passes now, unless it says otherwise.

- **Forms counted once per naming key** (security H1). qpdf's `forEachXObject` walks each resources dictionary once per page but parses a form for every key that names it; `drawingCounts` now counts each key, walking each dictionary once. Ten keys naming one 3 MiB form on two shared pages give `no`; one key gives `auto`.
- **A `/Subtype` given by reference answers `no`** (security H2, code 1). qpdf's `isFormXObject` follows it; `formKind` does not, so any /XObject stream whose `/Subtype` is not a direct name stops both walks. The code reviewer's shape (four pages, two 8 MiB forms sharing resources, `/Subtype 3 0 R`) was `auto` with nothing read.
- **The browser's decompressor through `unpack`** (security H3, architect 2). `listing-estimate.ts` exports its `unpack` (4 KiB written at a time, the reader read alongside); any decompressor failure gives `no`, as Chromium's refuses some damaged data only after giving 128 KiB of output. Tested with a stand-in that does exactly that, and that every write is at most 4,096 bytes.
- **`/Contents` items charged** (security M1). Each item of a page's `/Contents` counts against `pruneQueue`, so 20,000 pages sharing one 20,000-entry array give `no` within 1.5 × a same-run reference + 200 ms (51.9 s on the first build).
- **The reading instance starts after the listing is let go** (architect 1, code 5). `planFrom` reads the listing, walks it and keeps only each counted stream's id, count, stated length and filter; `fresh()` for the reader is always called after, so instance counts are unchanged. Measured on a 110 MB two-page file whose pages share resources (so the reader runs): Node maxRSS Extract 1.25 → 1.26 GB, Delete 1.15 → 1.26 GB (`main` → this change, two runs each, the same both times); Chromium growth over six runs each, medians, Extract +1,445 → +1,269 MB, Delete +1,447 → +1,409 MB (ranges +829 to +1,596 MB on both builds). On the 110 MB one-page file, Extract 1.43 → 1.24 GB in Node.
- **`checkWritten` takes `call`'s options** (architect 4); `checkArgs` is no longer exported, and Repair's two checks go through it (departure 11).
- **Fast web view** (code 3, security L1, architect 5, program manager 6): departure 3 as reworded. A linearized `text.pdf` with one incremental update gives no file (it gave one on the first build); with one added dictionary claiming the whole file and agreeing, no file; with two, a file.
- **Page words** (privacy 1): departure 9. The test shows Delete keeping a picture only page 2 showed under `no`; it passes on both builds, as it records the behaviour the words describe.
- **Rotate's e2e test** also checks storage, title, address and console for the file name (privacy 2).
- **Compress PDF's corrupt JPG test** asserts its outcome every time: a new file is given and keeps the bad JPG (program manager 5).
- **Records** (program manager 1 to 4, 7; code 2, 4): departures 2, 5, 10 and 11; the delta scenarios now say what is tested (4 MiB, opens in qpdf), name Merge's `page-tree-lies.pdf` exception and the past-cap case, and a new scenario lists the doubt shapes.
- **Weight, final build:** `page-resources-*.js` 1,418 B (gzip -9), `split-pdf-*.js` 1,026 → 1,080 B, `extract-pdf-pages-*.js` 336 → 376 B, `delete-pdf-pages-*.js` 446 → 486 B, `plain-*.js` 3,555 → 3,601 B, `repair-pdf-*.js` 9,914 → 10,107 B, `inspect-*.js` 10,165 → 10,167 B; most fetched after a pick (`npm run weigh`) 2,136.8 → 2,138.7 KB.

**Left for later**

- Our own bounded pruning for Split, Extract and Delete under `no`, so shared resources only left-out pages used are dropped: with `bound-stream-unpacking`, which still blocks launch.
- Split's and Extract's `--pages` selection on the 120,000-page file ran over 20 minutes on `main` too; not changed here.
