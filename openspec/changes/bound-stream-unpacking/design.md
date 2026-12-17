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
- **Budget:** 256 MiB + 32 × the file's size, in units. Task 4.2 measures default and level-9 packing on data that is slow for deflate (long hash chains), and lowers the budget if a unit costs more than 6 ms.

The raw reads on that instance pass `{ growth: maxListingGrowth }`; a refused growth counts as past the budget, never as a failed job.

Past it, or when `readDictionaries` gives nothing (its JSON over the cap; today such a file is still written with the option), every write in the job uses `losslessOptions` without `--recompress-flate`. Pictures are still made smaller, uncompressed streams are still compressed, and Flate streams are kept as packed.

The result then shows, first among its notes: "Some parts of this file were left as they were, because compressing them again would take too long." This is a draft for the owner's page text review. It shows:

- on a result;
- on Compress to a target size's over-target result;
- after the "could not be made smaller" advice when no file is given.

How the note reaches the page (added at the build, task 3.2; the design named the note but no way for an engine to say it):

- The engine says it through its progress callback, `onProgress({ stage: 'kept' })`, a new `Progress` variant only the two compress engines send. The `Engine` type and every other engine are unchanged.
- The worker never posts it as progress. It remembers it for the job and adds `kept: true` to that job's `done` message, with or without outputs. The message guard accepts `kept` only as `true`, only on `done`.
- The client passes it on with the outputs; the widget state keeps it on the result, the no-new-file result included.
- `ToolWidgetWords` gains an optional `keptNote`, given only by the two compress tools. `Result` shows it first among the notes, and after the advice when no file is given.
- Nothing of the file goes with it: one fixed flag.

Stop rule (task 4.2): if Compress PDF's job on the 110 MB file grows more than 25%, only streams whose bound passes 1 MiB, or which carry a predictor, are counted. The agent records it.

### 8. The kept-resources guard

A unit test reads the three pages' text and the Privacy draft as built for the published tools. It fails, naming the page, if the kept-shared-resources sentence is missing from any of them while the three tools are published. Own pruning is deferred to `bound-own-pruning`, which does not block launch (proposal, "Out of scope").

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
