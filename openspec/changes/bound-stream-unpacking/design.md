# Design

## Context

`bound-final-check` replaced every `qpdf --check` with a structural check that unpacks nothing (CLAUDE.md entry 67). Its decision 7 left the writes that unpack streams and pack them again.

### Measured (Node, qpdf 12.2)

These come from the proposal's runs and from stage 1 security, whose scripts are in the session scratchpad `sec1/`.

| Shape | Default write | `--decode-level=none` | `--stream-data=preserve` | Lossless |
| --- | --- | --- | --- | --- |
| `/FlateDecode`, 64 MiB | 14 ms | 2 ms | 1 ms | 395 ms |
| `[/FlateDecode]`, 64 MiB | 301 ms | 301 ms | 1 ms | 373 ms |
| `[/Fl]`, 64 MiB | 346 ms | 378 ms | 1 ms | 406 ms |
| `[/ASCIIHexDecode /FlateDecode]`, 64 MiB | 446 ms | 444 ms | 1 ms | 452 ms |
| `/FlateDecode`, `/Predictor 2`, 1 bit, 64 MiB | 1 ms | 1 ms | 1 ms | 8,900 ms |

The per-MiB cost of the default write on a counted stream depends on its shape:

| Shape | ms per MiB | Times plain Flate |
| --- | --- | --- |
| plain Flate | about 5.8 | 1 |
| PNG predictors, wide rows | 7.6 | 1.3 |
| PNG predictors, 1-byte rows | 27 | 4.7 |
| `/Predictor 2`, 16 bit | 54 | 9.3 |
| `/Predictor 2`, 2 bit | 102 | 17.6 |
| `/Predictor 2`, 1 bit | 138–153 | up to 26.4 |
| ASCII85 output | about 15.5 | about 2.7 |

What qpdf's default write unpacks and packs again (a `--qdf` probe, and security's runs):

- **Unpacked:** ASCIIHex, ASCII85, LZW, Flate arrays and the `/Fl` spelling, Flate with predictor parameters in array form, and `[/Crypt /FlateDecode]`.
- **Left packed:** RunLength and DCT, alone or in an array.
- **The catalog's `/Metadata`:** written **unpacked** when the output is not encrypted, even as the single name `/FlateDecode`. In a 522 KB file, 512 MiB took 3.5 s and gave a 537 MB plain copy (+2.2 GB RSS). A page's or form's metadata is left alone.

LZW stops with exit 2 when its table fills without a clear code. With clear codes, a 50,860 B stream gave 64 MiB (a ratio of about 1,320).

### Two facts that shape the design

1. **`--decode-level=none` does not help while qpdf compresses streams.** Only `--stream-data=preserve` or `--compress-streams=n` stops the unpacking.
   - Either one would leave uncompressed streams uncompressed. That changes outputs: the stamp tools' layers, and fixtures made by `make.mjs`.
   - It would also need a flag through every writer.
2. **After `plainCopy`, every counted stream except the catalog's metadata is packed as plain `/FlateDecode`.** So later writes in a page tool's job do not unpack it again. Each job unpacks each counted stream once per write from the visitor's bytes:

   | Tool | Writes from the visitor's bytes |
   | --- | --- |
   | Every page tool | 1 (`plainCopy`) |
   | Protect | 1 |
   | Remove a password | 1 |
   | Merge | 1 per file |
   | Repair | its rewrites, at most 3 |
   | Compress PDF | 1 |
   | Compress to a target size | up to 3 |

   The catalog's metadata stays unpacked in every later write, so its cost is held separately as memory (decision 3).

So bounding the weighted work of the counted streams once, at reading, bounds every default write by a small constant times the budget.

## Goals / Non-Goals

**Goals**

- Every qpdf write in every job spends at most a work budget linear in the file's size on every shape decision 7 named, in time as well as bytes.
- Ordinary files, including scan-shaped files and real producers' Flate arrays and ASCII85 chains, keep their reading outcomes and byte-for-byte outputs.
- No qpdf instance or request is added.

**Non-goals**

- Object streams, which are unpacked when a file is opened. That is `bound-object-streams`, which blocks launch.
- The JPG scan cap (`bound-jpeg-scans`).
- Own pruning (`bound-own-pruning`).
- PDF.js.

## Decisions

### 1. Count at reading, not in each job

The reading already lists every stream dictionary (`listBounded`) and runs the filter check (`filterProblem`). A new pass, `repackProblem` in `src/engines/repack.ts`, runs after the filter check. Past a budget it gives the shared too-many-parts outcome (`unsupported`/`too-many-parts`, TreeState `'packed'`, no Repair link). A re-pack refusal wins over a failed tree, as the filter check's does.

Jobs reach the visitor's bytes through a reading:

- PDF to JPG and PNG and PDF to text call `readPdf` in their job.
- Page tools re-check the plain copy, which by then holds only plain Flate.

An engine run straight on an unread crafted file, which the page never does, still writes once.

**Rejected:**

- *Counting in every job:* a listing in every job, +3.5 s on 120,000 pages.
- *`--stream-data=preserve` everywhere:* changes outputs, and the flag spreads through every writer.
- *Turning away every counted shape:* real producers write Flate arrays and `[/ASCII85Decode /FlateDecode]` (ReportLab's default).

### 2. Which streams count

The set is exactly what the pin test (task 1.1) finds qpdf's default write unpacks. `plainCopy`'s own arguments are written on every shape listed in that task. The design lists the shapes found by probing:

- a filter holding `/FlateDecode`, `/Fl`, `/LZWDecode`, `/LZW`, `/ASCII85Decode`, `/A85`, `/ASCIIHexDecode` or `/AHx`;
- except exactly the name `/FlateDecode`, and any filter holding a step qpdf leaves packed (`/RunLengthDecode`, `/RL`, `/DCTDecode`, `/DCT`, `/JPXDecode`, `/JBIG2Decode`, `/CCITTFaxDecode`, `/CCF`, including `[/FlateDecode /DCTDecode]`);
- `/Crypt` steps are skipped;
- plus the stream the trailer's `/Root /Metadata` names, whenever its filter holds a counted step, the plain name included.

The single name `/Fl` counts or not as the pin test finds. Filter and parameter values are resolved through the walk `stream-filters.ts` now exports (`resolve`, `stepsOf`): each value once, 32 references deep, no recursion. A qpdf upgrade that changes the set fails the pin test.

### 3. Work units, weights and budgets

A counted stream's work is the sum, over its steps, of each step's output bytes times a weight:

| Step output | Weight |
| --- | --- |
| Flate or LZW with predictor parameters | 32, above the worst measured 26.4 |
| ASCII85 | 3, against a measured 2.7 |
| everything else | 1 |

Each counted stream also costs 4 KiB, against qpdf's measured 32 µs a stream.

**The work budget:** 32 MiB + 64 × the file's size, in units.

- About 6 ms of qpdf time a unit-MiB.
- A 1 MB file costs at most about 0.6 s a write; a 10 MB file about 4 s.
- The 64 is the agent's starting value. Task 4.2 measures it against scan-shaped files (mostly white 1-bit and grey scans stored as `[/FlateDecode]` at 300 and 600 ppi) and real-producer files. The value is raised until they read as ready, but not past 256 (about 15 s a write for a 10 MB file). Past 256 the agent records which real files are refused. The chosen value is recorded with its cost in seconds per MB per write, on desktop and at the ×3.5 phone estimate, beside the real files that needed it. At 256 that is about 1.5 s per MB per write, so a crafted 100 MB file could cost about 150 s a write and about 7 minutes in Repair or Compress to a target size (three writes each). At 256, Compress to a target size's three writes on a 10 MB file reach about 45 s.
- The `--recompress-flate` budget holds per write. Compress to a target size counts every kept picture again before each of its at most three writes, so its `--recompress-flate` work across a job is bounded at three times `recompressBudget`, not once (stage 2 security, round 2).

**The metadata budget:** 16 MiB + the file's size, in unpacked bytes. The catalog's metadata also counts in the work budget, with the same weights (32 when its Flate has predictor parameters, as qpdf runs the predictor when it writes the stream unpacked).

- qpdf holds the catalog's metadata unpacked in the plain copy and in every later write, so this is a memory bound.
- Real XMP is kilobytes.

### 4. The dictionary bound, then counting on the reading's own qpdf

Each counted stream's bound is its raw length times its steps' largest ratios:

| Step | Largest ratio |
| --- | --- |
| Flate | 1,032 |
| LZW | 4,096 |
| ASCII85 | 4/5, or 4 with `z` |
| ASCIIHex | 1/2 |

Weights are applied, plus 4 KiB a stream. The raw length is the direct `/Length`, or one resolved from the listing.

The bound is used only when the listing call finished with exit 0 and printed nothing. A wrong `/Length` makes the listing fail (stage 1 security measured "expected endstream" and "lacks /Length"). A file whose cross-reference table qpdf rebuilds prints a warning, so it never takes the shortcut.

When the work bound and the metadata bound are both within budget, nothing is read. Otherwise the raw data is read and counted:

- **When:** after the listing is let go. Only `(id, steps, parameters, length)` are kept.
- **Where:** on the same qpdf instance, by a raw reader in `qpdf-dicts.ts` (`--json=2 --json-key=qpdf --json-object=… --json-stream-data=file --decode-level=none` with a file prefix). Each call passes `{ growth: maxListingGrowth }`, so the instance's one growth budget covers the listing and every raw read.
- **Batches:** each read is capped at 32 MiB of raw data and 2,000 ids, written through an argument file. At most 64 calls; past them, the file is too many parts. That caps a count at 128,000 counted streams. No real file is expected to reach it, and task 4.2's ReportLab-shaped file is also made at 2,000 pages to check.
- **Largest first:** streams are counted from the largest bound down. Counting stops once the count plus the remaining bounds fits the budget, or once the count passes it.
- **As a pipeline:**
  - ASCIIHex and ASCII85 are decoded in a small loop and fed on.
  - LZW runs through a counter that keeps only string lengths. It honours `/EarlyChange` and stops where qpdf stops: a full table with no clear code, or a code out of range.
  - Flate goes through the browser's `DecompressionStream` (`listing-estimate.ts`'s exported `unpack`, 4 KiB writes).
  - Predictors are weighted, not run.
- **If the decompressor fails:** the stream counts what came out plus 1,032 times the raw bytes the decompressor had not yet accepted, counted from the last write that finished. qpdf keeps the whole output on trailing junk and a missing checksum, and the first member of concatenated data. In those three shapes the failure comes after the output, so the count matches; each is tested against qpdf.
- **A needed count with no `inflateStream`** fails closed: too many parts. `readPdf` makes the decompressor available whenever a count is needed, password files included.

Nothing of the file goes into an error, an answer or the console.

**If the same-instance pin test fails (task 0.1).** The raw reader instead uses one qpdf instance always started at reading, for every PDF file. Requests then stay independent of the file, and the pull request names the added request and time. Before building that way, the proposal and the `tool-engines` delta ("No qpdf instance, request or page word SHALL be added") are updated first ("How work flows" step 3), and the added request is named for `uniform-requests.spec.ts` and the Privacy draft's request sentences.

**Weight:**

- `repack.ts` sits in `inspect-*.js`.
- It imports only `qpdf-dicts`, `stream-filters` and `listing-estimate`. It never imports `qpdf-json`, `pages`, `page-resources`, `zlib`, `decode`, `shrink`, `tools/` or fflate.
- `check:worker` enforces this, and keeps its marker in `inspect-*.js` only.

### 5. Repair PDF

Repair runs `repackProblem` wherever it runs `filterProblem`:

- **On qpdf's view in its job** (`judgedTree`), before any check or rewrite, on that listing's instance.
- **On pdf-lib's view** (`pdflibFilterSource`). The raw contents come from pdf-lib's raw streams, already read under the guards, so there is no qpdf call.

A damaged Flate stream on pdf-lib's view counts by decision 4's failure rule, so slightly damaged data costs what it gave. Repair's sweep, which runs after, is unchanged.

### 6. Merge's total

Each file is read with its own budget, so the write spends at most the sum over files of (32 MiB + 64 × size) units, plus each file's metadata budget. 100 tiny crafted files cost about 3.2 GiB of units, about 20 s. The agent accepts this as linear in what the visitor chose. A Merge-wide sum would need a number past the reading's message guard.

### 7. Compress's `--recompress-flate`

`--recompress-flate` unpacks every Flate stream, plain names included, and runs predictors at up to 26 times plain cost. Compress PDF and Compress to a target size therefore count before their first write:

- **What:** every Flate stream that is not a picture the plan replaces, with decision 3's weights and the dictionary bound first.
- **Where:** on the qpdf instance `readDictionaries` already makes, after its listing, with decision 4's raw reader. No instance is added.
- **Budget:** 256 MiB + 32 × the file's size, in units. The plan was to measure default and level-9 packing on slow data at task 4.2 and lower the budget if a unit cost more than 6 ms. That rule was replaced at the build: slow data costs far more than 6 ms (up to 6,870 ms a unit-MiB at level 9), and a budget low enough to bound it (about 0.2 MiB + 0.03 × size) would leave `--recompress-flate` off nearly every real file and change fixture outputs. The cost depends on the data's shape, not on how much is unpacked, so it is not a counting question: the budget stays, and the packing cost goes to `bound-level9-packing`, which blocks launch ("As built", What a unit costs).

The raw reads on that instance pass `{ growth: maxListingGrowth }`; a refused growth counts as past the budget, never as a failed job.

Past it, or when `readDictionaries` gives nothing (its JSON over the cap; today such a file is still written with the option), every write in the job uses `losslessOptions` without `--recompress-flate`. Pictures are still made smaller, uncompressed streams are still compressed, and Flate streams are kept as packed.

The result then shows, first among its notes: "Some parts of this file were left as they were, because compressing them again would take too long." This is a draft for the owner's page text review. It shows:

- on a result;
- on Compress to a target size's over-target result;
- after the "could not be made smaller" advice when no file is given.

How the note reaches the page (added at the build, task 3.2; the design named the note but no way for an engine to say it):

- The engine says it through its callback, `onProgress({ stage: 'kept' })`. Since stage 2 (task 7.4, architect) this is its own signal, not progress: the callback takes `EngineSignal = Progress | { stage: 'kept' }` from `types.ts`, and `Progress`, `FromWorker.progress` and `format.ts`'s `progressLine` and `progressFraction` are as on `main`. Only the two compress engines send it; every other engine's code is unchanged (tests that feed signals to the progress functions filter `kept` out first, as the worker does, through `tests/unit/signals.ts`).
- The worker never posts it as progress. It remembers it for the job and adds `kept: true` to that job's `done` message, with or without outputs. The message guard accepts `kept` only as `true`, only on `done`.
- The client passes it on with the outputs; the widget state keeps it on the result, the no-new-file result included.
- `ToolWidgetWords` gains an optional `keptNote`, given only by the two compress tools. `Result` shows it first among the notes, and after the advice when no file is given.
- Nothing of the file goes with it: one fixed flag.

Stop rule (task 4.2): if Compress PDF's job on the 110 MB file grows more than 25%, only streams whose bound passes 1 MiB, or which carry a predictor, are counted. The agent records it.

### 8. The kept-resources guard

A unit test reads the three pages' text and the Privacy draft as built for the published tools. It fails, naming the page, if the kept-shared-resources sentence is missing from any of them while the three tools are published. Own pruning is deferred to `bound-own-pruning`, which does not block launch (proposal, "Out of scope").

### 9. Streams that overlap (stage 2, task 7.1)

Stage 2 security found that the cross-reference table can place stream objects inside one another's data, every `/Length` right. qpdf's listing is then clean, the dictionary bound trusts each length, and qpdf copies, packs or unpacks the same bytes once per object. Measured by security on this branch before the fix: 1,000 nested plain-Flate objects over 1 MB (a 1.1 MB file) read as ready and `plainCopy` wrote 1.04 GB in 8.4 s at 3.27 GB RSS; 200 nested unfiltered objects over 1 MB of two-letter data took 47 s in `plainCopy`; 2,100 nested ASCIIHex objects made the reading itself run all 64 raw reads, about 2 GiB in 6.9 s, and still read as ready.

**The rule.** At reading, after the filter check and before the tree walk or any raw read, `overlapProblem` in `repack.ts` adds up the stated `/Length` of every stream in the listing, counted or not. Past the file's size plus `overlapSlack`, the file is too many parts (TreeState `'packed'`, no Repair link). Repair PDF runs it on qpdf's view in its job (`judgedListing`), where it makes the plan `'packed'`, so the job stops as too damaged before any check or rewrite. The compress tools' `--recompress-flate` count runs it too, as one more doubt.

**Lengths.** A `/Length` given by reference is resolved as `listingSource` resolves it. One that is not a whole number from 0 up counts as past. Probed for this fix: our qpdf build fails the whole listing (exit 2) on a stated length that is too long, too short, a real number, negative, or a reference to a missing or wrong object. It does not recover lengths, so a listing that comes back holds only lengths qpdf read the stream by, clean or not, and "the dictionary may still show the old wrong length" cannot happen in this build. The rule is the same for clean and unclean listings, so a crafted file cannot avoid it by adding a warning.

**The slack: 4 KiB** (`overlapSlack`, one stream charge). Stream data cannot overlap other bytes in a genuine file, so its stated lengths add up to less than its size by at least every object header, every `stream` and `endstream`, the cross-reference table and the trailer. An encrypted stream's IV and padding are inside its stated length and inside the file. Incremental updates, hybrid references and linearized files list each object once. No genuine file needs slack; 4 KiB keeps the rule off an exact edge and lets a crafted file overlap by at most 4 KiB.

**pdf-lib's view in Repair** is not checked this way: Repair's pre-pass rebuilds a damaged file linearly and records each object's end, so pdf-lib holds the outer object only, and its saved bytes, which qpdf then reads, overlap nothing (a damaged copy of 300 nested objects over 1 MB repairs to 615 bytes in 93 ms).

**Checked after the stage 2 fixes (18 Dec 2026, Node).** Every engine on every fixture, 782 rows, against `main` run the same day: reading outcomes, qpdf instances at reading and in the job, and outputs identical, with the trailer `/ID` aside and `Date.now` fixed. The three encrypted Compress PDF outputs differ in bytes on every run (fresh AES salts); decrypted with `--static-id` they are identical to `main`'s. The five real forms (IRS 1040, W-9, W-4, 8822, OPM SF 2809), 115 rows on every engine, read as ready and give the same outputs and instance counts as on `main`. The 110 MB file reads in 77–92 ms against `main`'s 81–94 ms: the overlap sum costs nothing measurable. Crafted nested files are turned away at reading in 16–80 ms (the ASCIIHex shape took 6.9 s before the fix).

**Untrusted listings (task 7.2, security should-fix 4).** After a listing that was not clean, a counted stream the raw read did not give now counts as past the budget, not its stated bound.

### 10. Held pictures kept as they were (stage 2, tasks 7.3 and 7.5)

Stage 2 code review found that both compress tools leave out of the `--recompress-flate` count every candidate picture whose raw data they read (a "held" picture), because the picture step unpacks it under its own budget. A held picture the job then keeps as it was is unpacked again by `--recompress-flate`, and was never charged. Compress to a target size also skipped pictures under 4 KB raw without counting them.

**The rule.** `recompressProblem` remembers each held id with its listing entry. `countHeld` counts a held picture from its raw data, once (`charged`). After each pass, `chargeKept(count, replaced)` charges every held id neither replaced nor already counted at its dictionary bound (`boundOf`; `Infinity` with no known length, so a missing batch counts as past). Compress to a target size counts its under-4 KB pictures, charges after the measuring pass every picture no step makes smaller, and in each write counts a kept picture before the write, so a write never runs `--recompress-flate` over a picture left uncharged. This closes the gap stage 2 found in Compress to a target size: a write after a good measure, or a redo after a write over its budget, could keep a picture its measure had replaced, uncounted. Past the budget the job writes without the option and shows the kept note, once.

**Where it counts (task 7.5).** `listedAndCounted` is gone. Each tool lists on its own `freshQpdf` with `readDictionaries`, plans in plain code, then calls `recompressProblem` on that same qpdf. qpdf instances and requests are unchanged; `repack-compress.test.ts` now checks each job's qpdf calls against the reference run's.

**Tests, seen failing first.** In `repack-compress.test.ts`, for each tool: three 2,000-pixel predictor pictures on a 1,000-point page kept as they were (no `--recompress-flate`, kept note); the same on a 200-point page, where they are replaced (option kept, no note); a raw batch that gives nothing (no option, note); one noisy 1,000-pixel picture kept as it was, counted by its real work, which stays within the budget where its bound would not (option kept, no note); and for Compress to a target size 100 small AES pictures. On the code before this fix the missing-batch and AES tests failed; with `countHeld` disabled the two real-work tests failed; with `countHeld` and `chargeKept` both disabled five failed.

## Risks / Trade-offs

- **Real files past the budget are turned away.**
  - This covers scan-shaped Flate arrays past 64 times their size plus 32 MiB, and very large XMP.
  - Task 4.2 measures and raises the multiplier.
  - The words say the file has too many parts inside to check, which is how the owner accepted that notice (7 Dec 2026). Compress only gets less compression.
- **Reading time when a count is needed.**
  - Once counted streams total about 32 KB of Flate arrays (or 8 KB behind ASCII85), the bound passes and raw data is read. Real producers' arrays and ReportLab's chains will often be read.
  - The cost is a raw read (at most the file's size) plus the browser's native inflate, stopped by the largest-first rule.
  - Task 4.2 measures a 2 MB ReportLab-shaped file with a phone estimate (×3.5), and the 110 MB file rewritten with arrays, which must read as ready.
- **`inspect-*.js` weight:** estimated +2–3 KB, after every pick on every PDF page.
- **Same-instance calls:** at most 64, with argument files, under the instance's growth budget.

## Threats considered

| Threat | Answer |
| --- | --- |
| Lying, indirect or missing `/Length` | The listing exits 2, so the file is damaged. The shortcut needs a clean listing. A rebuilt cross-reference table warns, so no shortcut (tested). |
| Predictors | Weighted 32 in the bound and the count. The worst measured shape is 26.4. |
| Chains | Counted through every step, ASCII85 output weighted 3. |
| LZW out of step with qpdf | Differential tests against qpdf and `decode.ts` (`/EarlyChange` 0 and 1, table full, out-of-range codes): the count is never below qpdf's output. |
| Many tiny streams | 4 KiB a stream; 2,000 ids and 32 MiB a call; 64 calls. |
| Shared streams | Each object is counted once, and qpdf writes each object once. |
| Encrypted files | The raw read gives decrypted data (tested by inflating). `/Crypt` steps are skipped. |
| The catalog's metadata | Its own memory budget, the plain name included, and on pdf-lib's view in Repair. |
| Decompressor quirks | Decision 4's failure rule, tested on trailing junk, concatenated members and a missing checksum against qpdf. |

## Weight and loading

- `repack.ts` and the raw reader go into `inspect-*.js`.
- Compress reaches them through `shrink.ts`, whose every importer already imports `inspect-*.js`.
- No new built file and no new library.
- Loading the count late would make requests depend on the file, so the weight stop is recorded only.

## As built

### Task 0.1

The same-instance pin test passed: the raw reader runs on the reading's own qpdf, with no instance added. The fallback was not needed.

### Departures and additions

- **The single name `/Fl`** is left packed by qpdf's default write, as `/FlateDecode` is (pin test), so it is not counted.
- **The differential tests** (task 1.4) compare the counters with qpdf's unpacked length. `decode.ts` is not used there.
- **A rebuilt cross-reference table** is stood in by a file whose listing prints a warning. Our qpdf build rebuilds no table; the shortcut needs a clean listing either way (`Dictionaries.clean`).
- **Shared code:**
  - `unpack` in `listing-estimate.ts` takes an iterable of pieces and an `accepted` callback.
  - `stream-filters.ts` exports `resolverFor`, `stepsOf`, `TooDeep` and `Steps`.
  - `repack.ts` gains `countWork`, which gives the work as well as whether it passed; `countOver` calls it.
  - `readRawHere` is re-exported by `qpdf-json.ts`, for Repair PDF and `shrink.ts`.
- **`check:worker`:** the inspect file's forbidden marker `--json-stream-prefix=` became `/raw.json`, as the same-instance raw reader is now part of the reading.
- **Repair PDF:**
  - The 1 GB `/Metadata` bomb test in `repair-hostile.test.ts` now expects too many parts at reading and `RepairFailed` in the job (it was ready, then `OutputLimit` at save). pdf-lib's save guard is still tested, through a new export, `savedUnderGuards`, which `savedByPdflib` also uses.
  - pdf-lib's view takes its catalog through `doc.context.lookup(trailerInfo.Root)`, guarded, as a damaged file can have none.
- **Compress to a target size:** a picture kept as it is still counts towards `--recompress-flate` only where some planned step leaves it as it was, or measuring failed. Counting every kept picture put `compress-scans.pdf` (a predictor lossless scan, 835 M units) over its budget.
  - Gap: a redo that fails in a write after a successful measure is recompressed uncounted. The functions are the same ones in both passes, so this is not expected.
- **The compress tests' tools gain `inflateStream`,** as the worker always gives it. Without it the count fails closed and the file is written without `--recompress-flate`.
- **The kept note with no file:** `Result` shows a new optional `afterAdvice` after the advice. A no-file result still shows no notes, as an existing component test requires.
- **Timing references:**
  - The crafted readings (task 1.2) are judged against the same shape just within its budget. That reference is counted in full and reads as ready.
  - The two are timed back to back in three rounds; the bound (1.5 × reference + 200 ms, 10 s ceiling) is unchanged.
  - The first reference was an uncounted file. Under the full suite it failed once (225 against 216 ms), because the crafted file's own bounded count takes 100 to 200 ms.
  - The new reference does not notice a count that never stops, except on Flate arrays. A new test in `repack.test.ts` covers that instead: each shape stops soon after its room, and the test fails with the stop removed.

- **Compress PDF's Cancel test:** it cancelled during the write of `compress-bomb-attachment.pdf`'s 1 GB attachment. That attachment now passes the count, so the job ends in under a second: 9.4 s on `main` against 0.8 s here in Chromium, with the kept note after the advice. The test now cancels during the write of an 8 MiB stream stored unpacked whose bytes are each one of two letters, which qpdf packs slowly at level 9. The fixtures README row is updated.

### Fixtures (task 4.1)

Every engine on every fixture, 850 rows, is identical to `main`: reading outcomes, qpdf instances at reading and in the job, and outputs, with the trailer `/ID` aside and `Date.now` fixed.

### Measurements (task 4.2, Node 22 with qpdf 12.2 WebAssembly, and Chromium)

**The multiplier stays 64.**

The scan-shaped files below are made in the scratch tests: text-like blobs on white, letter pages, stored as `[/FlateDecode]` images. "Needs" is (counted work − 32 MiB) ÷ file size.

| File | Size | Counted work | Needs | Reading |
| --- | --- | --- | --- | --- |
| 1-bit, 300 ppi, clean, 10 pages | 0.43 MB | 10.1 Mi | 0 | ready |
| 1-bit, 300 ppi, speckled, 10 pages | 0.90 MB | 10.1 Mi | 0 | ready |
| 1-bit, 600 ppi, clean, 4 pages | 0.30 MB | 16.1 Mi | 0 | ready |
| grey, 300 ppi, clean, 4 pages | 0.52 MB | 32.1 Mi | 0.2 | ready |
| grey, 300 ppi, grain, 4 pages | 17.9 MB | 32.1 Mi | 0 | ready |
| grey, 600 ppi, clean, 2 pages | 0.89 MB | 64.2 Mi | 38.1 | ready |
| grey, 600 ppi, grain, 2 pages | 35.3 MB | 64.2 Mi | 1.0 | ready |
| 1-bit, 300 ppi, clean, PNG Up in the array, 10 pages | 0.69 MB | 322 Mi | 438 | too many parts |
| grey, 300 ppi, clean, PNG Up in the array, 4 pages | 0.37 MB | 1,028 Mi | 2,833 | too many parts |
| grey, 300 ppi, grain, PNG Up in the array, 4 pages | 20.0 MB | 1,028 Mi | 52 | ready |
| ReportLab-shaped, 200 pages, a photo every 10 pages | 1.58 MB | 5.8 Mi | 0 | ready |
| ReportLab-shaped, 2,000 pages | 7.67 MB | 33.3 Mi | 0.2 | ready |
| XMP, 10,000 Photoshop ancestors and a 256 KB thumbnail | 0.49 MB | metadata 0.9 MiB of 16.5 | | ready |
| XMP, 400,000 ancestors | 8.65 MB | metadata 23.3 MiB of 24.2 | | ready |
| XMP, 1,000,000 ancestors | 21.6 MB | metadata 58.2 MiB of 36.6 | | too many parts |

What the multiplier rests on:

- Flate arrays with no predictor need at most 38, so 64 is kept.
- Raising it would raise the cost of crafted high-ratio shapes without helping any of these files.
- Scans whose predictor sits in the array form are refused at any value up to 256. The weight of 32 is set by the 1-bit TIFF predictor, but qpdf's actual time on these files was 0.25 to 0.48 s a write.
- Producers that write predictors with the single name `/FlateDecode` are not counted.
- Every shape refused is synthetic: no genuine producer's file was tried that this change refuses. What reads as ready is what was tried: every fixture and the five real forms (IRS 1040, W-9, W-4, 8822, OPM SF 2809), on every reading engine, with the same outcomes as on `main`. The synthetic shapes refused, listed for the pull request and issue #7, are:
  - clean PNG-predicted scans in a Flate array;
  - XMP over 16 MiB plus the file's size (about a million Photoshop document ancestors).

**What a unit costs.** The design assumed about 6 ms a unit-MiB; slow data costs much more. qpdf's write of a 64 MiB stream:

| Data | Default write | Level 9 with `--recompress-flate` | Flate ratio at level 1 |
| --- | --- | --- | --- |
| zeros | 5.3 ms/MiB | 5.3 ms/MiB | about 1,000 |
| random | 35.8 | 33.2 | 1 |
| period 3, 1% changes | 14.1 | 173 | 17.9 |
| drawing text | 96.5 | 275 | 3.6 |
| four letters | 252 | 1,185 | 2.9 |
| two letters | 213 | 6,870 | 4.4 |

- **Default write, per MB of file:** about 0.94 s at worst (two letters: 213 ms × 4.4), and 0.34 s for zeros at the budget. That is about 3.3 s at the ×3.5 phone estimate. It is linear in the file's size; the design's 0.4 s assumed the 6 ms unit.
- **Compress's `--recompress-flate` at level 9:** two-letter data costs about 30 s per MB of file, well inside the 256 MiB + 32 × size budget. The same holds on `main`.
- **Uncompressed streams compressed at level 9** (`--compress-streams=y`) are never counted and cost up to 6.9 s per MB. Also on `main`.
- **Not lowered, the agent's call:** lowering the recompress budget enough to bound this (about 0.2 MiB + 0.03 × size) would leave `--recompress-flate` off nearly every real file and show the kept note on most results. It would also change fixture outputs, against task 4.1. The cost depends on the data's shape, not on how much there is.
- **Follow-up, `bound-level9-packing`, which blocks launch** (stage 2, program manager): about 6.9 s per MB of uncompressed two-letter streams at level 9 in every writing tool, and about 30 s per MB under `--recompress-flate` within the budget; Compress to a target size writes up to three times; all also on `main`. Its choices: drop to level 6, or weight uncompressed streams in the count. Compress PDF's Cancel test depends on this cost (it cancels during the level-9 write of an 8 MiB two-letter stream), so that change must give the test another write that takes long enough to cancel.

**Readings against `main`** (Node, Rotate PDF's reading, median of 5; 3 for the 120,000-page file):

| File | `main` | This change | Node maxRSS |
| --- | --- | --- | --- |
| `pages-500.pdf` | 76 ms | 59 ms | 129 → 130 MB |
| the 110 MB file | 162 ms | 139 ms | 843 MB both |
| the 120,000-page file | 3,179 ms | 3,195 ms | 586 → 581 MB |
| the 110 MB file with `[/FlateDecode]` | 157 ms | 2,817 ms, ready | 844 → 1,122 MB |
| ReportLab-shaped, 200 pages | 34 ms | 186 ms | 119 → 160 MB |
| ReportLab-shaped, 2,000 pages | 152 ms | 998 ms | 228 → 257 MB |
| grey 600 ppi, grain | 53 ms | 1,119 ms | 375 → 392 MB |

Node's `DecompressionStream` is slow on large data: 2,620 ms for the 105 MB stream, against 140 ms for `zlib.inflateSync`. So Chromium was measured too, from the pick to the row, after a warm-up pick:

| File | `main` | This change |
| --- | --- | --- |
| the 110 MB file with arrays | 842 ms, +359 MB | 1,857 ms, +786 MB, ready |
| the 110 MB file | 857 ms, +365 MB | 843 ms, +338 MB |
| ReportLab-shaped, 2,000 pages | 857 ms | 1,379 ms |
| ReportLab-shaped, 200 pages | 838 ms | 836 ms |
| grey 600 ppi, clean | 829 ms | 830 ms |

**The raw read holds its data twice (stage 2, task 7.6, architect).** The +786 MB against `main`'s +359 MB on the 110 MB file with arrays is mostly the raw read: qpdf writes the 105 MB stream into a file in its own memory, `qpdf.read` copies it into the worker, and both are held until `qpdf.remove` returns the first (and qpdf's memory, once grown, never shrinks). A read that hands the data over without a copy was looked at and left: this qpdf build's file system is minified (no `usedBytes` or `contents` to view), and a view would still hold qpdf's grown memory. Recorded as a follow-up, `bound-raw-read-copy`, which does not block launch: read large streams in pieces through the decompressor, or give qpdf the read's budget. Also left: a raw read that ends `'over'` or `'failed'` does not remove data files it already wrote, as `Qpdf` has no way to list a folder; they go when that qpdf instance is let go at the end of its step.

At the phone estimate (×3.5), the 200-page ReportLab-shaped file costs about +0.5 s in Node's figures and nothing visible in Chromium. The 2,000-page one costs about +1.8 s.

**Compress PDF's 110 MB job** (the one Flate stream qpdf recompresses, counted first):

- Chromium: 4,877 ms → 5,368 ms (+10%), with peak growth +860 to +904 MB → +918 to +1,090 MB.
- Node: 4,647 ms → 7,931 ms, maxRSS 1,193 → 1,339 MB, all in `DecompressionStream`.
- Judged in Chromium, where the site runs, the 25% stop rule is not met, so it is not applied. It would not help this file anyway: its one stream's bound passes 1 MiB.

**`main`'s `plainCopy` on the crafted shapes** (each 256 MiB unless named; 66 to 522 KB files):

| Shape | Time | Note |
| --- | --- | --- |
| `[/FlateDecode]` | 1.7 s | |
| `[/Fl]` | 1.6 s | |
| ASCIIHex over Flate | 1.7 s | |
| ASCII85 over Flate | 1.6 s | |
| Flate over ASCII85 | 4.0 s | |
| LZW | 1.2 s | |
| 1-bit predictor, 72 MiB | 9.5 s | |
| metadata, 512 MiB | 3.5 s | 2.67 GB maxRSS, a 537 MB plain copy |

Each is now turned away at reading in under 1.1 s.

### Weight (task 4.3)

gzip -9, `main` → this change:

| File | `main` | This change |
| --- | --- | --- |
| `inspect-*.js` | 10,166 B | 13,108 B (+2.9 KB after every PDF pick); 13,168 B after the stage 2 fixes |
| `compress-pdf-*.js` | 770 B | 863 B; 897 B after stage 2 |
| `shrink-*.js` | 2,857 B | 3,281 B; 3,292 B after stage 2 |
| `compress-to-target-*.js` (held) | 3,219 B | 3,300 B; 3,406 B after stage 2 |
| `repair-pdf-*.js` (held) | 10,105 B | 10,473 B; 10,498 B after stage 2 |
| the tool worker | 8,709 B | 8,746 B; 8,740 B after stage 2 |
| `ToolWorkspace-*.js` | 39,589 B | 39,693 B; 39,726 B after stage 2 (the kept note's id) |

- Pages before a pick are unchanged.
- The most fetched after a pick is 2,142.6 KB, against 2,138.6 KB; 2,142.8 KB after the stage 2 fixes (`npm run weigh`, 57 files with the WebAssembly).
- No built file was added.

### End to end (section 5)

- `repack.spec.ts`, phone and desktop:
  - Rotate PDF turns the Flate-array file away, then reads `text.pdf` as ready.
  - Compress PDF shows the kept note first.
  - Both pass, and both fail against `main`'s build.
- `uniform-requests.spec.ts` `/rotate-pdf` passes with the crafted file.
- The screenshots at 360 and 1280 px are in the pull request.
