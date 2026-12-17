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

(Filled in after the build.)
