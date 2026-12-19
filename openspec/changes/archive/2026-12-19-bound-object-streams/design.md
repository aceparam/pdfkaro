# Design

## Context

qpdf (12.2, WebAssembly, `src/engines/qpdf.ts`) reads a file's whole cross-reference chain each time a call opens it, unpacking every cross-reference stream it meets. A call that resolves objects (the listing, `plainCopy`, every rewrite and write) also unpacks every object stream that holds one of them, once per call: each `call` is a fresh `QPDF` on `/in.pdf`, so nothing is kept between calls. None of this is counted today:

- `--show-npages` runs under the 384 MiB growth budget (entry 59), which bounds memory, not time; qpdf lets each stream go once read, so time grows while memory stays flat.
- The early estimate (`listing-estimate.ts`, entry 62) runs after `--show-npages`, counts only strings, gives no answer on doubt and has a 256 MiB work budget of its own.
- The filter check and the re-pack count (entries 66 and 68) judge the listing, which exists only after qpdf has unpacked every object stream.

### Measurements

Node 22 on this machine, `main`'s code (the branch's `src/` is `origin/main` at cecc89a), each run in a fresh Vitest fork; maxRSS is the fork's (baseline 57 to 90 MB). Scripts, files and raw results are in the session's scratchpad, `os/` (`gen.mjs`, `genx.mjs`, `genp.mjs`, `gene.mjs`, `gene2.mjs`, `t/m.test.ts`, `m.sh`, `r1.tsv`, `r2.tsv`, `r3.tsv`, `ratio.tsv`, `ratio2.tsv`). "Read" is `readPdf`; "plain" is `plainCopy`, the first step of almost every job; "rotate" is Rotate PDF's whole job.

**Few large object streams (zeros, one Flate step):**

| Shape | File | `--show-npages` | Read | Plain | Rotate |
| --- | --- | --- | --- | --- | --- |
| A6: one stream, 128 MiB | 131 KB | 19 ms | 612 ms, 358 MB, ready | 430 ms, 328 MB | |
| A7: one stream, 160 MiB | 164 KB | 19 ms | 683 ms, too many parts (growth) | 585 ms, 487 MB | |
| A1: one stream, 256 MiB | 262 KB | 21 ms | 950 ms, too many parts (growth) | 847 ms, 587 MB | 857 ms |
| A4: the catalog inside a 256 MiB stream | 262 KB | 809 ms, 578 MB | 415 ms, too many parts | 824 ms | 846 ms |
| A5: 40 streams of 128 MiB | 5.2 MB | 21 ms | **11,223 ms, 378 MB, ready** | **10,437 ms**, 347 MB | |

A1 and A7 are turned away at reading only because one stream passes the growth budget whole; A5's forty streams each fit it. So the cost is about 2 s per MB of file for each opening.

**Cross-reference streams (zeros padded after the entries; qpdf warns "Cross-reference stream data has the wrong size" and reads on):**

| Shape | File | `--show-npages` | Read | Plain |
| --- | --- | --- | --- | --- |
| X3: one, 128 MiB | 131 KB | 426 ms, 321 MB | 719 ms, ready | 434 ms |
| X1: one, 256 MiB | 262 KB | 841 ms, 580 MB | 413 ms, too many parts | 817 ms, 583 MB |
| X2: 40 chained by `/Prev`, 128 MiB each | 5.2 MB | **10,613 ms** | **21,157 ms, ready** | **10,546 ms** |

**Predictors on 64 MiB (66 KB files; one Flate step; every row decoded through qpdf's JSON stream data, then judged damaged):**

| Predictor | Time | Against no predictor |
| --- | --- | --- |
| none | 262 ms | 1 |
| PNG, `/Columns 4096` | 288 ms | 1.1 |
| TIFF, 8 bits | 434 ms | 1.7 |
| PNG, `/Columns 1` | 1,412 ms | 5.4 |
| TIFF, 16 bits | 2,782 ms | 10.6 |
| TIFF, 1 bit | 7,382 ms | 28.2 |

The same 1-bit TIFF predictor as an object stream (E3): read 7,949 ms then damaged; plain 7,695 ms. So qpdf unpacks at about 4 ms per MiB with no predictor (about 9 ms per MiB when it also parses the result as objects) and at up to about 115 ms per MiB behind a 1-bit predictor.

**Many streams and many objects:**

| Shape | File | `--show-npages` | Read | Plain |
| --- | --- | --- | --- | --- |
| B1: 100,000 small object streams | 15.1 MB | 74 ms | 4,683 ms, 475 MB, ready | 2,255 ms (Rotate 2,248) |
| P1: 1,000,000 tiny objects in streams, unreferenced | 6.5 MB | 340 ms | 6,016 ms, 899 MB, ready | 2,140 ms |
| P2: 1,000,000 referenced, 100 a stream | 17.7 MB | 1,767 ms | 6,862 ms, too many parts (listing) | 6,682 ms, 801 MB |

These grow in line with the file's size (about 0.15 to 0.4 s per MB for one opening), as genuine object-dense files do: the 4.4 MB file of 585,000 small dictionaries (entry 62) reads in about 5.1 s.

**Shapes that are already bounded:**

| Shape | File | Read | Plain |
| --- | --- | --- | --- |
| D4: `/N 1,000,000` with one header pair | 645 B | 22 ms, damaged | |
| D1: 20,000 objects placed at one offset in a 64 KiB string | 225 KB | 234 ms, ready | 178 ms |
| D3: 2,000 entries into a 64 MiB stream whose header omits them | 85 KB | 250 ms, ready | 234 ms |
| C1: an `/Extends` chain of 10,000 | 1.7 MB | 1,105 ms, ready | 279 ms |
| C2: an `/Extends` loop over 2 × 64 MiB | 131 KB | 556 ms, ready | 364 ms |
| E1: `[/FlateDecode /FlateDecode]` to 1 GiB | 2.5 KB | 407 ms, too many parts | 1,453 ms, 1.09 GB, fails |
| E2: Flate with `/Predictor 12 /Columns 300000000` | 690 B | 25 ms, too many parts | 1,185 ms, 927 MB |

qpdf reads a missed or repeated entry without unpacking a stream again, and an `/Extends` chain costs nothing much. E1 and E2 are turned away at reading by the filter check; their job rows show what a job would do if reading did not.

**Calls that open a file without unpacking object streams** (on A5): `--show-xref` 23 ms, `--show-object=N --raw-stream-data` 29 ms, `--json=2 --json-key=encrypt --show-encryption-key` 24 ms. Any other `--json` call, even narrowed by `--json-object`, resolves every object: 10.6 s. A file whose `startxref` is broken fails in 20 ms: this build rebuilds no cross-reference table (entry 34).

**How packed ordinary files are** (unpacked object-stream and cross-reference bytes for each byte of file, `ratio.py`):

| File | Ratio |
| --- | --- |
| every fixture but the crafted `compress-json-bomb.pdf` | 1.07 or less |
| `compress-json-bomb.pdf` (turned away by the early estimate) | 498 |
| IRS 1040, W-9, W-4, 8822; OPM SF 2809 | 0.75, 0.57, 1.40, 0.53, 0.47 |
| the 110 MB file, the large picture files | no object streams |
| written again by qpdf with `--object-streams=generate`: the 120,000-page file (1.2 MB) | **12.20** (14.0 MB of object streams, 0.73 MB of cross-reference) |
| the same: `pages-500.pdf`, W-4, SF 2809, `multilingual.pdf`, `tagged.pdf` | 1.02, 1.47, 0.50, 0.31, 1.14 |
| the 585,000-dictionary file (4.47 MB) | 5.53 (3.5 MB of it cross-reference, PNG predictor) |

The encrypted fixtures were not measured by the script; they are small, and the build measures them (task 3.7).

### Measurements added at stage 1 (round 1)

The security reviewer's files and figures are in the scratchpad's `sec/` folder (generators `g*.mjs`, results `r*.tsv`, files `f/`). Further runs are in `r1/`: `tok.mjs` counts the tokens in each object stream, `stats.tsv` holds the counts, `units.py` gives the units, and `r.tsv`, `os/r4.tsv` and `os/r5.tsv` hold the timings.

**The density of what qpdf parses matters more than its size.** For one opening (`plainCopy`):

| Shape | File | Unpacked | Tokens | Keys (repeated) | Plain |
| --- | --- | --- | --- | --- | --- |
| ARR8: one array of 4.2 million `0`s | 8.7 KB | 8 MiB | 4.19 M | 0 | 1,389 ms (read 1,447 ms, ready) |
| UDICT4: one dictionary of unique keys | 1.06 MB | 4 MiB | 0.94 M | 0.47 M (0) | 710 ms |
| DICT4: one dictionary of `/a 0` repeated | 6.6 KB | 4 MiB | 1.68 M | 0.84 M (0.84 M) | 5,976 ms |
| DICT10x3: three such of 10 MiB | 47 KB | 30 MiB | | | 25,058 ms, 3.0 GB, fails |
| ARR10x3 on Rotate PDF | 31 KB | 30 MiB | | | Rotate 19,382 ms, 1.6 GB |
| DEEP8: 4 million nested `[` then `]` | 8.7 KB | 8 MiB | 8.4 M | 0 | 61 ms (qpdf stops nesting early) |

That works out to about 0.33 µs a token, about 0.85 µs more for each dictionary key, and about 6.5 µs more for each repeated key, against about 2 to 4 ns a byte for unpacking alone.

**Other shapes from the review:**

| Shape | File | On `main` |
| --- | --- | --- |
| T1p256: `/Encrypt` inside a 256 MiB object stream | 262 KB | `--show-npages` 31.4 s; read 21.8 s, too many parts |
| T1p64, T1id64: `/Encrypt` or `/ID` in a 64 MiB TIFF-predicted object stream | 66 KB | read 7.5 s and 7.9 s, damaged |
| T1b: `/Encrypt` in a 128 MiB object stream, no password | 131 KB | 0.42 s, asks for a password |
| F10, F30: filter chains on object streams | 7.8 KB, 15 KB | F10 plain 5.4 s; F30 read 6.6 s |
| W1, W40: one and 40 cross-reference streams of 1 million entries | 1.05 MB, 1.09 MB | W40 `--show-npages` 1.6 s, read 6.4 s |
| W0: `/W` widths adding to 0 | 1.06 MB | qpdf refuses it at once |
| DUPb: an object number placed twice in one section, the first naming a 256 MiB stream | 262 KB | read 0.42 s (growth), plain 0.84 s at 583 MB |
| LEN: a `/Length` that lies | 131 KB | damaged in 20 ms |

**Ordinary files, measured the same way** (`stats.tsv`, `units.py`; Node plain times):

| File | Size | Tokens | Keys | Objects | Plain |
| --- | --- | --- | --- | --- | --- |
| 120,000-page file, packed by qpdf | 1.21 MB | 3.24 M | 600 k | 120 k | 2,091 ms (read 2,287 ms) |
| the 585,000-dictionary file | 4.47 MB | 5.85 M | 1.17 M | 585 k | 3,734 ms (read 5,886 ms) |
| SF 2809, packed | 1.86 MB | 177 k | 28 k | 6.7 k | 178 ms |
| W-4, packed | 217 KB | 67 k | 14 k | 3.5 k | 79 ms |
| `pages-500.pdf`, packed | 103 KB | 23 k | 5 k | 504 | 66 ms |

No ordinary file holds a repeated key. The densest, the packed 120,000-page file, costs about 1.7 s per MB of file for one opening on `main`, and it has to be read as it is today. So the bound this change can give is set by that file: no crafted file may cost more per MB to open than about the densest ordinary one, plus a small fixed part.

### Measurements added at stage 1 (round 2)

Security's round 2 files are in the scratchpad's `sec/` folder (`g12.mjs` to `g14.mjs`, `r17.tsv` to `r20.tsv`); the agent's runs are in `r2/` (`units2.py`, `rate.mjs`).

| Shape | File | On `main` |
| --- | --- | --- |
| WT0: 40 cross-reference streams of 1 million free entries | 1.09 MB | `--show-npages` 3.66 s (2.3 × W40; about 92 ns an entry) |
| WT2: the same with type-2 entries | 1.09 MB | 1.47 s |
| WT3: entry type 3 | 1.09 MB | qpdf refuses it in 24 ms ("unknown xref stream entry type 3") |
| KNAME, KHEX, KSTR, KREAL, KTRUE: one 8 MiB array of names, hex strings, strings, reals or `true` | 8.7 to 12.8 KB | plain 0.75 to 1.18 s, 253 to 349 MB |
| KEA, KED: arrays of empty arrays and empty dictionaries | 8.7 KB | plain 1.79 s at 480 MB; 1.25 s at 293 MB |
| OVL1, OVL64: overlapping object streams | 1.1 KB, 2.8 KB | read 0.12 s, ready |

Every K shape is token-dense. Estimated from its token size, each is over its budget by about 5 times (KTRUE) to about 40 times (KEA) at 400 units a token, and qpdf's time on each is under 1 ns a unit (KTRUE, the slowest per token, about 0.45 µs a token and 0.93 ns a unit). So the token charge holds; the build records each shape's exact count.

**The count's own speed** (`rate.mjs`, Node's `DecompressionStream` plus a byte loop like the tokenizer's): 1.9 ns a byte unpacked on zeros, 2.1 on spaces, 2.5 on `0 ` repeated. A file just under its budget can make the count unpack at most budget ÷ 16 bytes, so the count's own time is at most about **0.02 s + 0.4 s per MB of file in Node**, about a seventh of what qpdf would spend opening the same file at its bound.

## Goals / Non-Goals

**Goals:**

- Each time a tool opens a file with qpdf, at reading or in a job, qpdf's work is bounded by a small fixed part plus an amount per MB of file. That amount is about what the densest ordinary file costs (decision 3).
- Bound how many times a reading or a job opens a file whose openings cost anything.
- Every ordinary file reads and converts exactly as on `main`. The ordinary files are the fixtures, the five real forms and their packed copies, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file, and the protected copies in decision 9.
- No request, qpdf instance or page word added.

**Non-Goals:**

- Bounding PDF.js's or pdf-lib's own reading of object streams (each has its own guard).
- Making ordinary object-dense files faster.
- Changing what any tool writes.

## Decisions

### 1. Count before qpdf opens the file, in our own code

The count runs on the visitor's bytes before the first qpdf call that opens them:

- in `readPdf`, before `--show-npages`;
- in every job that opens the visitor's bytes, at its start (decision 6).

**One shared helper holds it** (architect, round 2 A1): `countOpening(qpdf, bytes, passwordArgs, tools, allowance?)`, exported from `inspect.ts`. It runs the count, makes the one `--show-encryption-key` call when the count answers `needs-key`, runs the resume step, and gives back the answer and the `OpeningAllowance`. `readPdf` and every job's start call it; nothing else counts or asks for the key, and the scanner rule names that one function (decision 8).

It is our own code because no qpdf call that reads a file can stop before unpacking its cross-reference streams. qpdf's only calls that skip object streams (`--show-xref`, `--show-object`) still unpack every cross-reference stream first: X2 takes 10.6 s.

The reading's qpdf instance is still started and given the file (`qpdfFrom`, `write`) before the count, exactly as today. The count withholds calls only, so the number of qpdf instances never depends on the file (privacy P-M1).

Alternatives considered:

- **Lowering the growth budget, or giving every call one:** it bounds memory, and A5, X2 and DICT4 never grow much.
- **One `--show-object --raw-stream-data` call per object stream:** each call reads the whole chain, and the wrapper's stdout capture loses binary bytes.
- **Folding the count into the early estimate:** the estimate gives no answer on doubt and runs after `--show-npages`.
  - Instead, both now use one chain walk (decision 4, task 0.1).
  - If two passes over the object streams cost more than the stop rule allows, the build merges them (a Build decision).

### 2. What is charged, in units

A unit is meant as about a nanosecond of qpdf's work in Node on the densest shapes measured. Each stream is charged at most once per walk, by object number and generation, however many entries name it. The walk charges:

- **Each cross-reference stream:** 16 units per unpacked byte, times its predictor weight, plus **200 units for each entry it holds**, free entries included (security S4: W40; round 2 S-2: WT0, about 92 ns a free entry). Round 1's 64 units let WT0 through at 1.09 × its budget while it took 2.3 × W40's time.
- **Entries across all sections:** at most **1,048,576 + the file's size ÷ 2**. Past it the count gives `over` at once (S-2). At the cap, qpdf's work on entries is at most about 0.1 s + 46 ms per MB of file. The busiest ordinary file uses 23% of it (P1, 1 million objects in 6.5 MB); the packed 120,000-page file 7%.
- **An entry of type 3 or more** ends the walk: qpdf 12.2 refuses the file at once ("unknown xref stream entry type", WT3, 24 ms, pinned in task 3.2), so what has been read is charged and qpdf is left to refuse it as damaged.
- **Each object stream that qpdf can unpack** (by the rules of decision 4):
  - 16 units per unpacked byte, times its predictor weight;
  - 400 a token;
  - 600 more for a dictionary key;
  - 10,500 more for a key the same dictionary already holds (7,000 until Build decision 49);
  - 1,000 for each object in its header.

  The tokens come from a small tokenizer that runs on each unpacked piece in `take` (security S3, option (a)). It keeps no tokens and no keys, only a running count:
  - Each open dictionary keeps a set of the key hashes it has seen, up to 4,096 keys. Past that, every further key is charged as repeated.
  - Nesting past 64 levels charges the rest of that object as tokens of one byte each, which is more than qpdf, which stops early (DEEP8), would ever do.
- **Every stream:** 20,000 units, for qpdf's own work per stream (B1: about 19 µs a stream).

**Predictor weights**, measured against plain Flate (unchanged):

| Predictor | Weight |
| --- | --- |
| none | 1 |
| PNG (10 to 15) | 6 |
| TIFF (2), 8 bits or more | 12 |
| TIFF, under 8 bits | 32 |

A predictor row past 4 MiB (`maxPredictorRow`, the filter check's rule) is over at once (security S2).

**Filters** (security S2):

- An object or cross-reference stream whose filter array names two or more of `/FlateDecode`, `/LZWDecode`, `/RunLengthDecode`, `/Fl`, `/LZW`, `/RL` is over at once, by the filter check's rule (`stream-filters.ts`).
- Abbreviated names are read like their full names.
- Any other array's ratio is the product of its steps' ratios: Flate 1,032, LZW 4,096, RunLength 128, ASCII85 4, ASCIIHex ½.
- A filter qpdf does not unpack for object streams (DCT, JPX, JBIG2, CCITT, an unknown name) costs its packed size at 16 units a byte. A pin test checks that qpdf reads no objects from such a stream (task 3.2).

**Bounds first.** A stream's bound is its packed length × its filter ratio × the densest charge for an unpacked byte (5,966 units, worked out from the charges: empty names `////`, four tokens and two repeated keys in four bytes; 2,200 until Build decision 49, then 3,000 until Build decision 51) × its weight, plus its fixed charges. If every stream's bound fits the budget together, nothing is unpacked. With the densest charge in the bound, this skips unpacking only for files with almost no packed object-stream data. Otherwise streams are unpacked largest bound first, a few KiB at a time with nothing kept. The count stops with `'over'` as soon as what it has charged passes the budget, or with `'within'` once what it has charged plus the bounds left fit.

**A stream that fails to unpack** (security S-1, round 2; replaces round 1's rule):

- **By default it fails closed.** When the decompressor fails, the stream is charged what it has counted plus the bound of the packed bytes not yet accepted (ratio × densest charge × weight). Round 1 charged only the output before the error, which can count less than the work qpdf does on the same bytes, so it broke failing closed.
- **The one exception is junk after a clean zlib end,** which qpdf treats as the end, and only when it is proven:
  1. The stream is unpacked a second time, computing the Adler-32 of its output as it goes, to the same failure.
  2. Each place p in the packed data whose four bytes before p equal that Adler-32 is a candidate end; the first two, in order, are tried.
  3. A candidate is tried by feeding a fresh decompressor exactly the bytes before p and closing it. A clean close means the stream ended at p: that run's output is charged, and the bytes after p are junk.
  4. With no candidate that closes cleanly, the default applies.
- So a stray line end after an ordinary stream's data costs nothing extra, and nothing else is charged less than its bound.
- The Adler-32 is a private dozen lines in `opening.ts`: importing `zlib.ts`'s would add `zlib-*.js` to every PDF page's requests (decision 10).
- Cost: up to three passes over the one failing stream, each held to the budget, only on error.
- If a browser's decompressor does not hand over all its output before reporting the junk, the Adler-32 cannot match, and the stream is charged its bound: fail closed. Task 6.1 records what Chromium and Firefox do with an ordinary file that has a stray line end.

### 3. The budget: 128 Mi units + 2,560 units per byte of file, per opening

Each opening of the visitor's bytes may charge **134,217,728 + 2,560 × the file's size** units. Past it, the reading's outcome is unsupported, too large inside to check (TreeState `'packed'`), with the existing too-many-parts words and no Repair link, and qpdf is not asked to open the file.

**Ordinary files** (`r2/units2.py`, with 200 units an entry; the hard stop is 75%; round 1's figures at 64 an entry were 65%, 39%, 16% and 6%, so no ordinary file moves by more than one point):

| File | Units | Budget | Share | Plain | ns a unit |
| --- | --- | --- | --- | --- | --- |
| 120,000-page file, packed | 2,119 M | 3,234 M | **66%** | 2,091 ms | 0.99 |
| the 585,000-dictionary file | 4,541 M | 11,579 M | 39% | 3,734 ms | 0.82 |
| UDICT4 (ready on `main`) | 727 M | 2,841 M | 26% | 710 ms | 0.98 |
| P1 (1 million tiny objects) | 2,805 M | 16,720 M | 17% | 2,140 ms | 0.76 |
| B1 (100,000 small streams) | 2,473 M | 38,894 M | 6% | 2,255 ms | 0.91 |
| W-4, packed | 47 M | 690 M | 7% | 79 ms | |
| SF 2809, packed | 115 M | 4,900 M | 2% | 178 ms | |
| `pages-500.pdf`, packed | 15 M | 398 M | 4% | 66 ms | |
| the five real forms, every fixture | under 2% each (estimated from `ratio2.tsv`; the build records each) | | | | |

**Crafted files:**

| File | Units | Budget | Share |
| --- | --- | --- | --- |
| DICT4 | 7,114 M | 151 M | 47 × |
| ARR8 | 1,812 M | 156 M | 12 × |
| A5 | 85,900 M | 13,512 M | 6.4 × |
| E3 | 34,360 M | 303 M | 113 × |
| W40 | 8,640 M | 2,937 M | 2.9 ×, and 25 × the entry cap |
| WT0 | 8,640 M | 2,937 M | 2.9 ×, and 25 × the entry cap |

The ns-per-unit column is at most about 1 on every dense shape. So at its budget a crafted file costs qpdf at most about **0.13 s + 2.6 s per MB of file for one opening in Node**, against 1.7 s per MB for the packed 120,000-page file on `main`. W40 and WT0 are now turned away by both the entry charge and the entry cap. Built at the cap (1.6 M free entries in 1.09 MB), WT0 is within its budget and costs qpdf about 0.15 s; it is a timed test (decision 9).

**Choosing the figures:**

- The base, 128 Mi units (about 0.13 s), covers small files and qpdf's fixed cost per call (about 60 ms).
- The per-byte figure, 2,560, is the smallest round figure that keeps the packed 120,000-page file under the 75% hard stop.
- Units per unpacked byte (16) are four times what unpacking alone costs. This keeps the count's own scan of cheap bytes (long strings, white space) within a sixteenth of a unit a byte. Raising it to 32 would put the packed 120,000-page file at 73%, too close to the stop.

The plan's first budget (32 MiB + 16 × size, unpacked bytes only) is dropped. It let ARR8 and DICT4 through, because it counted bytes, not what qpdf parses in them (security S3).

### 4. One chain walk, qpdf's precedence, and tiered doubt

**Task 0.1 moves the walk, with no change in behaviour** (architect A1). The cross-reference chain reader moves out of `listing-estimate.ts` into `src/engines/xref.ts`: one walk, written to read what qpdf reads.

- It returns the sections, the newest-entry table and flags: `/XRefStm`, encryption, junk after `%%EOF`, an unusual cross-reference filter, a `/W` whose first width is 0.
- `estimate()` applies its own refusals to those flags, so its answers stay byte-identical on every fixture, pinned by the existing tests.
- `opening.ts` uses the same walk.
- `undoPredictor` and `unpack` are already exported, so nothing else is re-exported. `const enum Stop` stays where it is: it belongs to the estimate's object reader, which `opening.ts` does not use (it has its own counting tokenizer).

**Precedence, as qpdf reads it** (security S5, pinned by DUPb):

- Sections are read newest first: the last `startxref`, then `/Prev`.
- Within one section, the first entry for an object number in `/Index` order wins.
- A classic table is read before its own `/XRefStm`.
- A free entry deletes the object for older sections.
- The walk reads at most 64 sections, each once.
- `/W` widths that total 0 make the chain unreadable, as in qpdf (W0).
- Entries live in typed arrays indexed by object number, up to 8,388,608.

**Every place an object stream could be read from is charged.** For every object number that any type-2 entry names as its stream, the walk charges every distinct place that any type-1 entry in any section gives for that number. So a disagreement between our precedence and qpdf's can only cost more in our count, never less. On ordinary files each such number has one place.

**Tiered doubt** (architect A3; this replaces the plan's "damaged" departure):

1. When the walk reads the chain, it counts as above.
2. When it cannot read the chain, one linear scan of the file finds every stream dictionary that could be a cross-reference or object stream, and counts each as the walk counts a stream, largest bound first, against the same budget (security S-3, round 2):
   - The scan reads the raw bytes everywhere, including inside other streams' data, strings and comments. It never skips ahead by a `/Length`, so a dictionary hidden in another stream's data is still found.
   - Its net: a dictionary holding `/N` and `/First`, in any spelling (`#xx` escapes read), whatever their values, direct or indirect; or `/Type /XRef` or `/Type /ObjStm` in any spelling; or a dictionary that does not itself read.
   - Fail closed applies to the scan as to the walk (decision 2): a candidate that fails to unpack is charged its bound unless junk after a clean end is proven.
   - In an encrypted file (an `/Encrypt` key in any trailer dictionary the scan finds), every candidate but a cross-reference stream is ciphertext with no key known, and is charged its bound (S-1).
3. If there are none, or they fit, qpdf is asked as on `main`, and gives the outcome it gives today (usually damaged, with the Repair link).
4. Only if they pass the budget is the file turned away as too many parts.

Repair PDF is held at launch, so a damaged verdict from our walk alone would be a dead end on the published pages; tiered doubt keeps today's outcome on every damaged file that holds nothing large.

**A stream in doubt:**

- If its stated `/Length` is not a direct whole number followed by `endstream`, it is charged from its data's start to the next `endstream` keyword (as qpdf recovers a length), or to the file's end when there is none.
- If its dictionary or filter does not read, it is charged its bound at weight 32.

**`/Encrypt` and `/ID` in an object stream** (security S1, DECIDED by the coordinator): before any qpdf call, if the trailer's `/Encrypt` or `/ID`, or any value inside `/Encrypt`, resolves to a type-2 entry, the file is turned away as too many parts with no qpdf call.

- ISO 32000 forbids both, and qpdf unpacks that stream before it checks the password (T1p256: 31 s).
- T1b, which asked for a password on `main`, is now turned away as too many parts.

### 5. Encrypted files

**`opening.ts` is a pure count** (architect A4). It makes no qpdf call and takes no password. It returns one of:

- `within` (with its units);
- `over`;
- `unreadable`;
- `needs-key`, with a resume step that takes `{ method, V, R, bits, key }`.

Cross-reference streams are never encrypted, so they are counted first; bounds settle many files without the key.

**On `needs-key`**, the shared helper `countOpening` (decision 1) makes one call on a qpdf instance the reading or job already starts:

- The call is `--json=2 --json-key=encrypt --show-encryption-key`, with the password through `passwordArgsFor`. It costs one opening of the allowance. It opens the file and unpacks no object stream (24 ms on A5), because decision 4 has refused a file whose `/Encrypt` or `/ID` sits in one.
- Its answer is read by one shared narrow reader, `readEncryptAnswer` in `src/engines/encrypt-json.ts`:
  - It keeps only `encrypt.encrypted`, `parameters.method`, `streammethod`, `V`, `R`, `bits` and `key`.
  - It never reads `recovereduserpassword`.
  - It parses inside `try`/`catch`, drops the error, and gives fixed sentences only.
  - `out` and the parsed object are let go at once (references dropped, not wiped).
  - The call's `out` and `printed` are kept apart from the `printed` that `readPdf` returns (privacy P-S1).
- Unlock and Protect read the same JSON key today (Unlock's reading and check, Protect's `strongEncryption`). They move onto the same reader where their outcomes and arguments stay unchanged, pinned by their existing tests. Where one cannot, the build records why.
- `JSON.parse` reads the whole answer, so `recovereduserpassword` is briefly in memory for R 2 to 4 files opened with the owner password. Unlock's reading already parses the same answer today.

**If the call fails** (a password needed or wrong, or a handler that is not `/Standard`), the count ends with the cross-reference streams. qpdf then cannot open the file's objects either, so it unpacks no object stream, and the reading goes on to `--show-npages` as on `main`. Pinned with `password.pdf`, a wrong password, no password and a certificate handler (task 3.3).

**With the key, each object stream is decrypted one at a time,** each copy let go before the next (architect A5):

- RC4 (V 1 to 4) with the per-object MD5 key;
- AES-128 (V 4, AESV2) with the per-object key and `sAlT`;
- AES-256 (V 5, AESV3) with the file key.

MD5 and RC4 are short functions in `opening.ts`. AES-CBC goes through a new `'always'` tools key, `decryptAesCbc(key, iv, data)`:

- The tool worker fills it with `crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt'])` and `decrypt`. The key object is never stored (privacy P-S2).
- Node tests fill it with `node:crypto`.

**Padding:** Web Crypto refuses bad padding; qpdf warns and keeps the data. So a stream whose padding or length does not decrypt is charged its bound, at weight 32: fail closed. Ordinary files have sound padding (stop rule).

**`/StmF /Identity` and `streammethod` `none`** count as not encrypted.

**Per-stream crypt filters** (security S-1, round 2): an object stream whose `/Filter` names `/Crypt` is decrypted as qpdf 12.2 does. The crypt filter is the one its `/DecodeParms` `/Name` names (`/Identity` when there is none): `/Identity` means no decryption; any other name is looked up in `/Encrypt /CF`, and its `/CFM` chooses RC4 (`/V2`), AES-128 (`/AESV2`), AES-256 (`/AESV3`) or none (`/None`). Any other shape (`/Crypt` not first, two of them, a name missing from `/CF`, an unknown `/CFM`) is charged its bound: fail closed. qpdf's reading is pinned in task 3.2. An RC4 V 4 copy of A5 with `/Crypt /Identity` on every object stream is counted as plain data: over by its count, and within when built just under its budget (tasks 2.2 and 3.4), so a walk that decrypted it, or charged it as unreadable, fails the test.

**With no `crypto.subtle`** (privacy P-S4), the key is not filled. A stream that must be decrypted is charged its bound, so an encrypted file that bounds cannot settle is turned away as too many parts. Every browser the site supports gives Web Crypto in a worker on an `https` page; Safari and iOS Safari are hand checks (issue #7, PM3). It is tested with the key left empty.

### 6. Openings are counted across a reading and a job (security S6, PM1, architect 2: DECIDED)

**One `OpeningAllowance` per reading or job**, modelled on `PackAllowance` (`pack.ts`):

- It is passed as a parameter and never put in `EngineTools`. The class and its type live in `opening.ts` (architect, round 2 A2), as `PackAllowance` lives in `pack.ts`.
- `readPdf` creates it from the count (through `countOpening`) and returns it, so engine readings spend from the same allowance.
- `readPdf` also accepts an existing allowance. PDF to JPG and PNG and PDF to text call `readPdf` inside their jobs; they count at the job's start and pass that allowance in, so the file is counted once per job, not twice (A2).
- Each qpdf call that opens the visitor's bytes spends W, the file's count. A file with W = 0 (no cross-reference or object streams, such as the 110 MB file) spends nothing and is never limited.

**A reading** may spend 4 budgets:

- `--show-npages`, the encryption call and the listing each spend W.
- So do the re-pack count's raw reads (`readRawHere`).
- So do the openings engines make at reading: Flatten PDF's and Fill a form's `plainCopy`, and Repair PDF's `pagesQpdfWrites`.
- When the next call would pass the allowance, it is not made. The raw reads' unread streams count as past, so the file is turned away as too many parts. Any other reading opening that cannot be made gives the same outcome.

**Every job counts at its start.** Every job that opens the visitor's bytes runs the walk at its start (cheap: it reuses no reading state) and never relies on its reading.

- On `over`, or on `unreadable` with tiered doubt over, the job stops before any qpdf call on the file, with an existing failure kind and no new words (PM, round 2 P-A: too many parts is a reading outcome, not a failure kind):
  - every job but Repair PDF's: `output-limit`, with its shared sentence and advice ("The file may be damaged. Try another copy of it.");
  - Repair PDF: `RepairFailed`, which the page shows as `too-damaged`.
- On `needs-key`, the job makes the one key call through `countOpening`, on the first qpdf instance it already starts. This now includes Protect with a password and Remove a password on large protected files whose bounds cannot settle them (privacy, round 2 N1; a departure, decision 11). On files bounds settle, those two jobs make no key call, as today.
- Otherwise it gets an allowance of 8 budgets.
- Compress PDF and Compress to a target size hold one opening back for each write they will make. Past the allowance they fetch no more picture batches or raw reads, keep the rest as they were, and give the existing kept note. Other jobs open the bytes at most a few times (the capture records each), so they never reach 8.

**Repair PDF's job** (PM2):

- `within`: qpdf is used as now. Its first qpdf call on the visitor's bytes, after a reading that found the file damaged, is given the reading's 384 MiB growth limit (security S-Low-b), so memory on a dense shape within the budget is bounded there as it is at reading.
- `unreadable` with nothing large found: qpdf as now (it fails and Repair takes its pdf-lib route, as today).
- `unreadable` with tiered doubt over: straight to the pdf-lib route, with no qpdf call on the bytes.
- `over`: stops with `RepairFailed` (too damaged).

**Memory in jobs** (security S-Low-b): a job's openings have no growth limit of their own. On a dense shape within the budget, a job's memory is bounded because the reading opened the same bytes under the 384 MiB growth limit and qpdf parses them the same way each time. A job given a file it never read (the tests do this) is bounded by the count alone in time, not in memory; that is recorded as a risk.

pdf-lib's saved bytes hold no object streams (Repair saves without them), so the bytes Repair hands to qpdf after the pre-pass are not counted again. The plan's claim that the pre-pass hands the visitor's own bytes to qpdf was wrong and is dropped.

**Output openings are not counted, but are recorded** (PM6). A job's own output, opened again by `checkWritten` or a re-read, holds only objects qpdf already parsed from the counted file, or comes from the plain copy with object streams disabled. So its parsing is bounded by the openings already counted and by the output caps. The capture guard lists these openings too (decision 8).

### 7. Where the code lives, and what it loads

- **`src/engines/xref.ts`** (task 0.1): the chain walk, used by `listing-estimate.ts` and `opening.ts`.
- **`src/engines/opening.ts`:** the charges, the tokenizer, the bound-first order, tiered doubt, MD5, RC4 and the resume step. It imports `xref.ts`, `listing-estimate.ts` (`unpack`, `undoPredictor`), `stream-filters.ts` (the filter rule) and `repack.ts`'s counters for LZW, ASCII85 and ASCIIHex.
- **`src/engines/encrypt-json.ts`:** the narrow reader.
- **`src/engines/opening.ts`** also holds `OpeningAllowance` (the class and its type).
- **`src/engines/inspect.ts`:** `countOpening`, the one helper that counts, makes the key call and resumes (decision 1).
- **`src/engines/types.ts`:** `decryptAesCbc` on `EngineTools`.
- **`src/workers/libraries.ts`:** `decryptAesCbc` as `'always'` beside `inflateStream`, fetching nothing.

All of these are imported by `inspect.ts` and by engines that already import `inspect.ts`. So they should be inlined into `inspect-*.js`, and the build checks it. A new built file is a stop rule: if one splits, the code moves into `inspect.ts`.

No qpdf instance is started for any of this.

### 8. Guards

- **Capture guard** (security S6, privacy P-M1, PM6): for every engine's reading and job, on every fixture and crafted shape, it lists every qpdf instance and every call that opens the visitor's bytes or an output. It checks that:
  - the first opening of the visitor's bytes comes after the count;
  - none comes after `'over'`;
  - every opening spends from the allowance;
  - the number of reading instances on the crafted shapes and on an unreadable chain equals today's (1);
  - the count and the key call run on an instance the reading or job already starts, so job instance counts stay as today: Flatten PDF 7 or 4, and Fill a form 7, or 4 when refused before writing (privacy, round 2 S5).

  It records each engine's openings in `record.md`. It fails if an engine opens the visitor's bytes in a way the allowance does not see. Flatten PDF's and Fill a form's instance-count tests pass unchanged.
- **Behavioural key tests** (privacy P-M2, extended in round 2 N1):
  - **Files:** RC4 R 3 and AESV2 R 4 copies opened with the owner password, and an AES-256 R 6 copy, each large enough that bounds cannot settle it.
  - **Where:** readings on every PDF tool, and the jobs of Protect with a password, Remove a password and Compress PDF.
  - **Capture:** the key call ran, once per reading or job.
  - **Nowhere:** neither the recovered user password nor the key (hex or raw bytes) appears in the outcome, `readPdf`'s returned `printed`, any thrown error's message or stack, any worker post, any failure, or the console; and neither is in Remove a password's output bytes.
- **Large-file Protect and Remove a password guards** (N1): beside the existing small-file tests, which stay unchanged, a large-file variant runs each job on the three large encrypted copies. It checks that:
  - the key call is the only call carrying `--show-encryption-key`, and it carries no other option of the job's write;
  - no write, rewrite or `checkWritten` call carries any `--show-encryption` option;
  - the job's qpdf instance count and call order on the large file match a pinned list.
- **Scanner tests:**
  - `recovereduserpassword` appears nowhere under `src/` but `encrypt-json.ts`'s comment.
  - `--show-encryption-key` appears once under `src/`, in `countOpening` in `inspect.ts` (N1, A1).
  - `JSON.parse` of the key answer appears only in `encrypt-json.ts`.
  - The existing `--show-encryption` guards in Protect's and Remove a password's tests pass unchanged: they read those engines' files and arguments, which never carry it.
- **Lint** (architect A6): engines may not name `crypto`, `crypto.subtle`, `globalThis.crypto` or `self.crypto`, with a positive control.
- **`check:worker`:**
  - `opening.ts`'s marker sentence is only in `inspect-*.js`;
  - there is no `opening-*.js`, `xref-*.js` or `encrypt-json-*.js`;
  - `crypto.subtle` appears only in the tool worker's own file, where `decryptAesCbc` is filled (privacy P-S2).
- **Nothing stored:** `expectNothingStored` covers a page after an encrypted pick.
- Each guard has a positive control.

### 9. Ordinary files, timed tests and stop rules

**Ordinary files.** Every tool reads each of these with the outcome and page count `main` gives, and every engine on every fixture gives `main`'s output (trailer `/ID` aside, `Date.now` fixed):

- every fixture;
- the five real forms and their packed copies;
- the 110 MB file;
- the 120,000-page file and its packed copy;
- the 585,000-dictionary file;
- qpdf's packed copies of `pages-500.pdf` and `multilingual.pdf`;
- the protected set (PM3, A5):
  - Protect's outputs of `pages-500.pdf`, the 120,000-page file, `multilingual.pdf` and the five real forms (AES-256, with object streams);
  - RC4 and AES-128 copies of the same;
  - an encrypted copy of the 110 MB file, with time and peak memory;
  - the encrypted packed copy of the 120,000-page file.

Each file's count, budget and share are recorded.

**Timed tests**, each in its own `tests/unit/opening-timed-*.test.ts`. They run in the `timed` Vitest project, one file at a time, and are added to the unit project's `exclude` (PM5). Each fails first against `main`.

- **Readings turned away:** A5, X2, E3, A6, DICT4, ARR8, KEA, F30, W40, WT0, T1p256, the encrypted A5 (AES-256 and RC4, with the password) and the RC4 V 4 A5 with `/Crypt /Identity`.
  - Bound: 1.5 × a same-run reference + 0.2 s. The reference is the count alone on the same bytes plus `--show-npages` on `text.pdf`.
  - Ceiling: 3 s in Node.
- **Readings that stay ready or ask for a password:** B1, P1, UDICT4 and the encrypted A5 without its password.
  - Bound: within 1.5 × `main`'s path timed in the same run + the count's reference.
  - Ceiling: 10 s.
- **At the bound:** a crafted dense file (repeated keys) built to just under its budget, at 64 KB and at 1 MB; WT0 built at the entry cap (1.6 M free entries in 1.09 MB); and the RC4 V 4 `/Crypt /Identity` A5 built just under its budget.
  - Bound: one opening under 0.3 s + 3 s per MB in Node.
- **The count's own time** (security S-Low-a): an A5-style file of 20 to 50 MB built just under its budget. Its count's own time is recorded per MB in Node, and in Chromium in task 6.1, against the stop rule below.
- **Jobs:** Compress PDF and Compress to a target size on a near-budget file with 2,000 candidate pictures. Under 30 s, with the kept note.

**Hard stops:**

- An ordinary file turned away, given another outcome, or counting more than 75% of its budget. The budget may be raised; no ordinary file may ever be refused.
- An ordinary protected file turned away (PM3). Checked again in round 2 (S-1), because a damaged encrypted file holding object streams can now become too many parts: the protected set is not damaged, so the walk reads its chain and tiered doubt never runs on it. Each of Repair PDF's damaged kinds applied to Protect's output of `pages-500.pdf` is read too, and its outcome recorded against `main`'s; a change there is a recorded departure (decision 11), not a stop.
- A file `main` reads as ready that tiered doubt turns away.

**Stop and decide (recorded under Build decisions):**

- A crafted shape at its budget whose one opening takes more than 0.3 s + 3 s per MB in Node.
  - The charges move, within the hard stops.
  - If no figures hold both, the change goes back to planning.
- The count adding more than 50 ms to the reading of a fixture, a real form, the 110 MB file or the 120,000-page file, or more than 15% to the 585,000-dictionary file or the packed 120,000-page file. The passes then merge (decision 1).
- The count's own time over 0.1 s + 0.5 s per MB of file in Node on any shape, or over a fifth of qpdf's own opening of the same file (S-Low-a; the measured ceiling is about 0.02 s + 0.4 s per MB). Round 1's fixed 1.5 s cannot hold: the count may unpack up to budget ÷ 16 bytes, which grows with the file.
- Any engine output changing on a fixture.
- A page's request list changing, a new built file, or a new qpdf instance.
- `inspect-*.js` growing more than 8 KB gzip (the tokenizer and crypto make the plan's 7 KB tight).

**Recorded, not a stop:** B1, P1 and UDICT4 staying ready, with their times; the count's own time on each shape; the unit suite's time.

### 10. Requests and privacy

The site files fetched after a pick do not change on any page (privacy P-S3):

- The decompressor and Web Crypto are the browser's own.
- The code is inside `inspect-*.js`, which every PDF page fetches after any pick.

The qpdf instance count a reading starts does not depend on the file (decision 1). The compress tools' instance counts in a job already depend on the file (entry 30) and still do.

The no-upload test now also covers:

- an ordinary encrypted file with object streams (Protect's output of `pages-500.pdf`);
- A5 and its encrypted copy;

each on Compress PDF and Remove a password (P-M2).

The key is worked out by qpdf in the tool worker, used only by our count there, and dropped when the count ends (privacy, round 2). The Privacy draft is unchanged: it already says passwords are used only in the page and its workers.

### 11. Departures from `SPEC.md` and earlier decisions

- **"There is no fixed size limit"** ("Privacy, limits and security"): a file whose cross-reference and object streams charge more than 128 Mi units + 2,560 per byte for one opening is turned away. It is a limit on work against crafted files, not on file size, as accepted for WebP and TIFF (30 Nov), Extract images (1 Dec), item pictures (6 Dec), Sign PDF (8 and 9 Dec) and the listing cap (7 Dec).
- **The time a crafted file can take still grows with its size** (security, low). At its bound, one opening costs up to about 0.13 s + 2.6 s per MB in Node, and a reading up to four openings. That matches the densest ordinary file, which must still be read.
- **"Too large" row** ("States every tool handles": "The limit, the file's size, and what to try"): the too-many-parts words give no limit or size, as the owner accepted on 7 Dec 2026.
- **Crafted files that change outcome:**
  - T1b, T1p64 and T1id64 (`/Encrypt` or `/ID` in an object stream) change from asking for a password, or damaged, to too many parts.
  - So do DEEP8 (ready on `main`, nesting charged as tokens) and LEN-style files whose recovered stream passes the budget.
- **`--show-encryption-key` in shared reading code** (PM4). Entries 18, 19 and 21 say "never `--show-encryption`" for Protect and Remove a password, to keep keys out of their output and arguments.
  - Here the key is asked for only to count, is read by one narrow reader, never leaves the count, and is covered by the behavioural tests of decision 8.
  - The Protect and Remove a password guards stay as they are.
  - `JSON.parse` holds `recovereduserpassword` briefly in memory (decision 5).
- **The key call in jobs** (privacy, round 2 N1; a further departure from entries 18, 19 and 21). Every job that opens the visitor's bytes, Protect with a password and Remove a password included, makes the one key call when bounds cannot settle a large protected file, and only through `countOpening`. The large-file guards of decision 8 pin that no write carries it.
- **The entry cap** (S-2): more than 1,048,576 + size ÷ 2 cross-reference entries across all sections is over, a limit on entries, not size.
- **Damaged encrypted files** (S-1, as built in Build decisions 26 and 30): one whose chain our walk cannot read and that holds object streams asks for its password as on `main`; with it, each stream whose header and dictionary read is decrypted and counted, and one that does not read is charged its bound. Repair PDF now reads such files with their password; a stream past the budget turns the file away as too many parts where `main` said damaged. On the published build neither notice has a Repair link (Repair PDF is held).
- **Compress PDF** (`SPEC.md` catalogue: pictures scaled down): past the job's opening allowance, the remaining pictures are kept as they were, with the kept note, as entry 70 does past its work budget.

- **Gathered at stage 2** (each the agent's call; Known problems candidates where marked):
  - UDICT4 (470,000 unique keys in one dictionary) is turned away (Build decision 13).
  - `compress-json-bomb.pdf`'s jobs stop with `OutputLimit` before any qpdf call (Build decision 9).
  - Reading time on the densest ordinary files: +8% to +14% on the 585,000-dictionary file, +5% to +12% on the packed 120,000-page file and +15% to +33% on its AES-256 copy (Build decision 20), accepted; a Known problems candidate for very object-dense files.
  - The count's own time is not held to a fifth of qpdf's opening (Build decision 14); the per-MB ceiling is the rule.
  - Crafted shapes `main` read as ready and that are now too many parts: X3, C2, D4, LEN, DEEP8, ARR10x3 and DICT10x3 (Build decision 41). D4 is charged 1,000 units an object for its `/N` bound.
  - A browser with no `DecompressionStream` (Safari before 16.4, Firefox before 113) cannot count Flate cross-reference or object streams, so such files are charged their bounds and a large one is turned away as too many parts (Build decision 2: fail closed). Ordinary files with packed cross-reference streams and object streams are affected only when their bounds pass the budget. A Known problems candidate.

All are the agent's calls under "The agent decides and ships" (11 Dec 2026), or the coordinator's where marked DECIDED.

## Stage 1, round 1

The program manager, architect, security and privacy reviewers each asked for changes. Each finding and how it was settled:

**Security:**

- **S1 (high), `/Encrypt` or `/ID` in an object stream:** turned away as too many parts with no qpdf call (DECIDED; decision 4). T1b, T1p256, T1p64 and T1id64, and a no-password run, are in tasks 3.1, 3.3 and 3.4.
- **S2 (high), filter chains:** the filter check's two-step rule, product ratios, abbreviated names and `maxPredictorRow` in the walk (decision 2). F10 and F30 are timed.
- **S3 (high), parse density:** charged per token, key and repeated key in `take` (option (a)), with the budget re-measured on the densest ordinary file (decisions 2 and 3; Context, stage 1 measurements). Option (b) alone cannot work: weighting object-stream bytes enough to stop DICT4 (about 1,700 units a byte) would put the packed 120,000-page file at about 25 times its budget. ARR8, DICT4, DICT10x3, UDICT4 and DEEP8 are in tasks 3.1 and 3.4.
  - Figures holding both exist: the ordinary set at 65% or less, and every crafted shape turned away. So no stop.
  - The bound it gives grows with size (about 2.6 s per MB an opening), recorded as a departure.
- **S4 (medium), entries:** 64 units an entry (raised to 200 in round 2), typed arrays, `/W` totalling 0 unreadable (decisions 2 and 4). W40 is timed.
- **S5 (medium), precedence:** written into decision 4, with every place any type-1 entry gives charged. DUPb is pinned in task 3.2.
- **S6 (medium), openings outside the allowance** (with PM1 and architect 2): the `OpeningAllowance`, reading openings counted, every job counting at its start, Repair's three routes, and the capture listing every opening (DECIDED; decisions 6 and 8).
- **Low:**
  - Fixed sentences around the key parse, with references dropped at once (decision 5).
  - Junk after a clean end: settled by unpacking a failing stream again, its last kilobyte a byte at a time (decision 2), rather than with fflate's `Inflate`, which no PDF page loads at reading. Loading it there would change every PDF page's request list.
  - The size-growing bound is recorded as a departure (decision 11).

**Architect:**

- **A1:** task 0.1 moves the walk into `xref.ts`, with no change in behaviour (DECIDED). `Stop` need not be exported (decision 4).
- **A3:** tiered doubt replaces the "damaged" departure (DECIDED; decision 4).
- **A4:** `opening.ts` is pure, with a `needs-key` resume step, and one narrow reader is shared with Unlock and Protect where nothing changes (DECIDED; decision 5).
- **A5:**
  - Streams are decrypted one at a time.
  - Encrypted copies of the 110 MB file and of the packed 120,000-page file join the ordinary set.
  - Padding behaviour is stated (decisions 5 and 9).
- **A6:** lint names every spelling of `crypto` (decision 8). Task 2.7 says what a job does on each answer.

**Privacy:**

- **P-M1:** the reading's instance is started before the count, and a capture checks instance counts (decisions 1 and 8).
- **P-M2:** behavioural key tests and an encrypted no-upload run (decisions 8 and 10).
- **P-S1:** `out` and `printed` kept apart, the parse wrapped, and the wording "references dropped" (decision 5).
- **P-S2:** non-extractable `importKey`, `expectNothingStored`, and a `check:worker` rule (decisions 5 and 8).
- **P-S3:** decision 10 reworded.
- **P-S4:** with no Web Crypto, fail closed, tested and recorded (decision 5).

**Program manager:**

- **PM1:** settled with S6.
- **PM2:** Repair's routes, task 2.8, a failing-first test and a `repair-pdf` delta. The wrong claim about the pre-pass is dropped (decision 6).
- **PM3:** the protected ordinary set is a hard stop. There is a mid-size protected file in task 6.1 and a Safari hand check in issue #7 (decisions 5 and 9).
- **PM4:** the `--show-encryption-key` departure is named (decision 11).
- **PM5:** `opening-timed-*` goes in the unit project's `exclude` (task 3.4).
- **PM6:** the output-openings reason is restated and recorded (decision 6).
- **PM8:** task 11.1 is reworded.

Nothing forced a stop: the new figures hold both the ordinary set (65% at most) and every crafted shape named.

## Stage 1, round 2

The architect approved with three notes; the program manager, privacy and security reviewers asked for changes. Each finding and how it was settled:

**Architect:**

- **A1:** one exported helper, `countOpening` in `inspect.ts`, holds the count, the `--show-encryption-key` call and the resume step; `readPdf` and every job's start call it, and the scanner rule names it (decisions 1, 5 and 8).
- **A2:** `readPdf` accepts an existing allowance, so PDF to JPG and PNG and PDF to text count once per job; `OpeningAllowance` lives in `opening.ts` (decisions 6 and 7).
- **A3:** one shared lexer under the estimate's `ObjectStreamScan` and the new tokenizer, under Left for later.

**Program manager:**

- **P-A:** a job past its budget stops with `output-limit` (Repair PDF with `RepairFailed`, shown as too damaged), not a too-many-parts failure, which does not exist; no page words added (decision 6, task 2.7, the `tool-engines` delta).
- **P-B:** task 11.1 notes that a crafted 5 MB file just under its budget can hold a PDF page on "Getting ready" for about a minute or more on a phone: one opening about 13 s in Node, about 46 s at the × 3.5 phone estimate, and a reading may open it up to four times.

**Privacy:**

- **N1:** the key call in Protect's and Remove a password's jobs is a named departure (decision 11); large-file guards, key tests on those jobs and Compress PDF, and the scanner rule naming `countOpening` once (decision 8, task 3.6).
- **S5:** Flatten PDF's and Fill a form's job instance counts pinned; the count and key call use an instance the job already starts (decision 8, task 3.5).
- **Wording:** decision 10 reworded as asked.

**Security:**

- **S-1 (high):** fail closed by default; junk after a clean end only when proven by a clean close at an Adler-32 candidate (decision 2). Per-stream `/Crypt` read as qpdf reads it, pinned by an RC4 V 4 `/Identity` A5 over and within (decision 5). Ciphertext with no key under tiered doubt charged its bound (decision 4). The protected set checked again against the hard stop; damaged encrypted copies recorded (decision 9).
- **S-2 (medium):** 200 units an entry, the entry cap of 1,048,576 + size ÷ 2, WT0 and WT0 at the cap in the timed tests, type 3 left for qpdf to refuse (decision 2). Ordinary shares re-computed: the packed 120,000-page file 66% (was 65%), the 585,000-dictionary file 39%, P1 17% (was 16%), B1 6%; entries use at most 23% of the cap (decision 3). 200 is the top of the suggested range, chosen because it leaves WT0 at 2.9 × its budget even before the cap, and every ordinary file moves by at most one point.
- **S-3 (medium):** the tiered-doubt scan reads raw bytes everywhere, never skipping by `/Length`, with the `/N`-and-`/First` net in any spelling and fail closed (decision 4).
- **S-Low-a:** the count's own time is about 0.02 s + 0.4 s per MB at most (measured rate); a 20 to 50 MB file just under its budget is timed in Node and Chromium, and the stop rule is now 0.1 s + 0.5 s per MB or a fifth of qpdf's opening (decision 9).
- **S-Low-b:** job memory on dense shapes relies on the reading's growth limit, stated; Repair PDF's first qpdf call on the visitor's bytes in its `within` route gets the growth option (decision 6).

Nothing forced a stop: with 200 units an entry and the entry cap, the ordinary set stays at 66% at most and every crafted shape, the round 2 ones included, is turned away.

## Risks / Trade-offs

- **Our walk and qpdf's reader disagree.** This is mitigated by qpdf's precedence, by charging every place an object stream could be read from, by tiered doubt, and by the hard stops on every known file.
- **Charges are calibrated in Node.** Chromium and phones are slower by about the same factor for qpdf and for our count, so shares hold. Absolute times are recorded for Chromium in task 6.1.
- **More code after every pick** (estimated 5 to 7 KB gzip on every PDF page).
- **The entry cap could refuse a real file** with very many incremental updates that each write a full cross-reference table. None is known; the hard stop covers every file in the ordinary set, and P1, at 1 million objects, uses 23% of the cap.
- **A job given a file it never read** has no memory bound beyond the count's time bound (decision 6). Every visitor's job follows a reading, so this reaches tests only.
- **Object-dense crafted files still cost time in line with their size,** as the densest ordinary files do.
- **The tokenizer's charges are an approximation of qpdf.** A shape qpdf parses more slowly per token than measured (another kind of object) would exceed the bound. The timed tests cover the kinds measured, and new kinds found later move the charges.

## Threats considered

- Many large object streams (A5).
- Chained cross-reference streams (X2).
- Predictors (E3, E4 to E6, T1p64).
- Filter chains (F10, F30).
- Dense arrays (ARR8, ARR10x3).
- Repeated and unique keys (DICT4, DICT10x3, UDICT4).
- Deep nesting (DEEP8).
- Many entries (W1, W40), many free entries (WT0), entry type 3 (WT3) and widths totalling 0 (W0).
- Per-stream `/Crypt` filters, and ciphertext under tiered doubt.
- Dictionaries hidden in other streams' data, found by the tiered-doubt scan.
- Token-dense arrays of names, strings, reals, booleans, empty arrays and empty dictionaries (KNAME to KED).
- Duplicate entries in one section (DUPb).
- `/Encrypt` and `/ID` in object streams (T1b, T1p, T1id).
- Large single streams (A6).
- Streams named by many entries (D3).
- Overlapping objects (D1, D2).
- `/Extends` chains and loops (C1, C2).
- A `/N` that lies (D4).
- Many small streams (B1) and objects (P1, P2).
- Encrypted copies of A5, and padding that does not decrypt.
- A cross-reference chain of more than 64 sections, and a `/Prev` loop.
- A key that is never let go.

## Migration Plan

None: the count is added in front of the first qpdf call. Removing it restores `main`.

## Open Questions

None. Every choice above is the agent's under "The agent decides and ships", or the coordinator's where marked DECIDED.

## Left for later

- One unpacking pass shared by the early estimate and the opening count, if the stop rule does not already force it.
- One cross-reference reader for both callers: `opening.ts` keeps its own `startxrefOf`, `streamHere` and `dictionaryAt` (Build decision 1), which differ from the estimate's in last-value keys and length checks.
- One shared lexer under the estimate's `ObjectStreamScan` and the new counting tokenizer (architect, round 2 A3).
- One Adler-32 for `opening.ts` and `zlib.ts` once `zlib.ts` no longer splits into its own built file.
- Counting output openings, if a later change makes outputs that hold object streams parsed from something other than a counted file.
- The listing's own time on object-dense files (P1, B1), which is qpdf's parsing, not unpacking.
- Known problems candidates for the owner:
  - crafted files with `/Encrypt` in an object stream are turned away;
  - very object-dense files can take a few seconds a MB to read;
  - damaged encrypted files holding object streams are turned away as too many parts;
  - more than 1,048,576 + size ÷ 2 cross-reference entries is too many;
  - browsers without `DecompressionStream` turn away large files with packed cross-reference or object streams;
  - a crafted file of about 5 MB just under its budget holds a PDF page on "Getting ready" for about 3.3 s at the phone estimate (23 MB about 9.5 s; Build decision 27).

## Build decisions

Each is the agent's call under "The agent decides and ships" (owner, 11 Dec 2026), recorded here as task 0.1 to 10.1 were built.

1. **The low-level readers are shared, the walk is the count's.** The byte tables, `holds`, `skipSpace`, `wholeAt`, `dictAt`, `objHeaderAt`, `streamAt`, `Entries`, `sectionAt`, `lastStartxref` and `RowUndo` moved into `src/engines/xref.ts` with no change in behaviour; the estimate's answers are byte-identical on every fixture and seeded file (`listing-estimate.test.ts` unchanged). `undoPredictor` and `unpack` stay exported from `listing-estimate.ts`. `startxrefOf`, `streamHere` and `dictionaryAt` did not move: `opening.ts` keeps its own, because the count's `dictionaryAt` keeps every key's last value as qpdf does and its `streamHere` checks a length against `endstream` (stage 2, M1 and M2), which the estimate does not need (corrected at stage 2; one cross-reference reader for both callers is under "Left for later"). The walk with qpdf's precedence (`readChain`: newest section first, the first entry wins, free entries delete, a table before its `/XRefStm`) lives in `opening.ts`, because only the count needs every place each number is given; `xref.test.ts` pins it against qpdf's `--show-xref` on every fixture, DUPb and DUPs.
2. **Tools with no decompressor key make no count.** `countOpening` gives an `unreadable` allowance of the file's budgets when `tools` has no `inflateStream`, as the early estimate makes no estimate then. Only some Node test tool sets lack it: the worker's key is `'always'` and fetches nothing. A browser whose decompressor fails is counted fail-closed.
3. **Bounds first stops only within a quarter of the budget.** The count stops early as `within` when what it has charged plus every bound left fits within a quarter of the budget, so a file is never let through on bounds alone near its limit.
4. **The key answer goes to a capped file in qpdf's memory**, `/key.json` (`maxKeyAnswer`), read once by `readEncryptAnswer` and removed, not to standard output: on standard output the answer left this instance's later answers on its error stream (measured), and the reading's page count reads its own answer.
5. **Object streams with LZW, RunLength or ASCII filters, and predictors other than PNG on one byte a component, are charged their bound**, not unpacked: no ordinary file has them, and `repack.ts`'s counters are not imported (so `opening.ts` imports only `xref.ts`, `listing-estimate.ts` and `stream-filters.ts`).
6. **Every in-use entry must point at its own object's header**, or the chain counts as unread (tiered doubt): qpdf rebuilds a table it cannot trust by scanning the file, and may then find object streams no section names.
7. **PDF to JPG and PNG and PDF to text count once, through `readPdf`, with 4 budgets.** Their jobs call `readPdf`; its count (`readingOpenings`) is the job's count, so the file is counted once per job as decision 6 asks. Past it the job stops with `OutputLimit`. These two jobs open the bytes twice at most, so 4 budgets are enough.
8. **Protect with a password stays on its own encryption reader.** `strongEncryption` checks more fields than `readEncryptAnswer` keeps (permissions, the user and owner key lengths), so moving it would widen the narrow reader; Remove a password's reading and check moved onto `readEncryptAnswer`, its tests unchanged.
9. **`compress-json-bomb.pdf` is now turned away by the count.** The crafted fixture's object streams pass its budget, so every reading gives TreeState `'packed'` (it was already too many parts, from the listing) and every job stops with `OutputLimit` before any qpdf call (its job outcomes on `main`: some failed, some gave a file; all 22 rows are listed in the pull request). Tests that used it to reach later steps moved: `listing-estimate.test.ts` expects `'packed'`; Remove a password's, Compress PDF's and Compress to a target size's jobs on it expect `OutputLimit`; `repack-compress.test.ts`'s "cannot be listed" case uses a new plain file with a 34 MiB string, which reaches the listing cap without object streams.
10. **`rewrite`'s `opening` option is required.** Protect, Remove a password and Repair PDF pass the job's allowance, or `'output'` for Repair's openings of its own copies (decision 6, output openings), so no rewrite can open the visitor's bytes without naming what it spends.
11. **Repair PDF's first qpdf calls on the visitor's bytes are held to the reading's growth limit.** Corrected at stage 2: on `main` `pagesQpdfWrites` passed no growth limit (this record said it did). Both its calls now pass `{ growth: maxListingGrowth }` (384 MiB), and a refused growth gives `'over'`, the too-many-parts reading.
12. **Small object streams are counted 32 at a time.** Streams of at most 64 KiB packed are unpacked concurrently in groups of 32, each through its own decompressor, charging as each finishes; a group stops at a stream that needs a key when none is given. B1's count went from about 9 s to 5 to 6 s in Node; groups of 128 were slower.
13. **UDICT4 is turned away**, not ready as the plan expected: its dictionaries hold more than 4,096 keys, so past the key-hash cap every key is charged as repeated (7,000 units then, 10,500 since Build decision 49). It is crafted (470,000 unique keys in one dictionary); the timed test records it as `unsupported`. No ordinary file reaches the cap.
14. **The count's own time is not a fifth of qpdf's opening.** The count must unpack what qpdf unpacks, through the browser's decompressor, and tokenize it, so at the budget it takes about as long as qpdf's own opening: the 23.7 MB A5-style file just under its budget counts in 8.5 s against qpdf's 7.5 s, and B1 counts in about 6 s against qpdf's 3 s. The per-MB ceiling holds (8.5 s against 0.1 + 0.5 × 23.7 = 11.95 s; 0.36 s a MB). Since the count runs once per reading and once per job, and replaces qpdf's unbounded openings, the fifth is dropped; the per-MB ceiling stays the rule and is the timed test (`opening-timed-count.test.ts`).
15. **Byte loops read local copies of the shared tables** (`byteClass`, `hexValue`): Vitest's module runner reads imported bindings through getters, which made the tokenizer about 7 times slower under test than in the built file (A5 9.5 s against 1.9 s). No effect on the built file.
16. **`zlib.test.ts` exempts `opening.ts`'s private Adler-32** (decision 2's junk proof) from its rule that only `zlib.ts` computes one; the test also checks `opening.ts` holds exactly that one (two `65521`) and no writer or deflate.
17. **The timed tests are four files, not one a shape**: turned away, ready or asking for a password, at the bound, and the count's own time. Each runs one file at a time in the `timed` project, like the others.
18. **Not built** (as amended at stage 2, which built the first two items this decision first left out):
    - Built at stage 2: X2, W40, F30 and T1p256 are timed tests of their own (`opening-timed-turned-away.test.ts`), and the RC4 V 4 A5 with `/Crypt /Identity` is built, pinned against qpdf and timed (Build decision 34).
    - The pin that qpdf unpacks T1b with no password (task 3.2): T1b, T1p64 and T1id64 are instead pinned at reading, with and without a password, as too many parts with no qpdf call (`opening-engines.test.ts`).
    - The 2,000-picture Compress job as a timed test: it is a unit test (`opening-engines.test.ts`, "Compress PDF past its openings"), with a 30 s limit and every output checked with `qpdf --check`. 2,000 pictures in 10 batches, each opening costing 85% of its budget, stops reading batches and gives the kept note (failing first with the batch check removed); with a cheap object stream it reads all 10. Compress to a target size is run on the same file at stage 2 (Build decision 40).
19. **Repair PDF's failing-first against `main` was argued from code**, not run: on `main` its job passes A5 straight to qpdf, which unpacks every object stream (the shape's whole point); the new test shows no qpdf call on the visitor's bytes.
20. **The 15% reading-time stop tripped on the two densest ordinary files, and the passes were not merged.** Measured in Node on the built engine code, best of five, three rounds against `main` in the same run: the 585,000-dictionary file 4.83–5.04 s → 5.58–6.24 s (+16% to +24%), the packed 120,000-page file 2.02–2.11 s → 2.30–2.39 s (+11% to +18%). The count alone takes 0.66–0.74 s and 0.23–0.27 s on them; the rest is garbage collection after it. Merging it with the early estimate would save only the shared unpacking (about 0.15 s on the first file), not the tokenizer, the walk or the collection, so it would not bring both under 15%, and it would tie the estimate's doubt rules to the count's. One change was made instead: the walk keeps a number's extra places only when an older section gives a second one, not a set for every number (about 0.1 s less on the first file). Accepted: about 1 s on a 5 s reading of the most object-dense ordinary file known, which no fixture or real form comes near (every other file within 40 ms of `main`). The merge stays under "Left for later". Re-measured at stage 2 after M1 to M5 (best of five, two alternating rounds against `main`, Node, the bundled engine code): the 585,000-dictionary file 5,146–5,161 ms → 5,548–5,894 ms (+8% to +14%), the packed 120,000-page file 2,063–2,132 ms → 2,246–2,307 ms (+5% to +12%), and its AES-256 copy with the opening password 1,910–1,989 ms → 2,295–2,533 ms (+15% to +33%; the key call and the decryption). Every result is ready, as on `main`. The typed entry table (Build decision 32) did not slow them. Again after stage 2 round 2 (Build decisions 45 and 46), same method: the 585,000-dictionary file 5,233–5,243 → 5,763–5,765 ms (+10%), the packed 120,000-page file 2,063–2,098 → 2,262–2,294 ms (+8% to +11%), its AES-256 copy 1,883–1,958 → 2,373–2,436 ms (+21% to +29%); all ready.
21. **Every ordinary file reads as on `main`.** Task 3.7's figures: every fixture, the five real forms and their packed copies, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file, and the packed copies of `pages-500.pdf` and `multilingual.pdf` give `main`'s outcome and page count; the protected set (AES-256, AES-128 and RC4 copies of `pages-500.pdf`, the 120,000-page file, `multilingual.pdf` and the five real forms, the encrypted 110 MB file, each with the opening and the owner password) reads as ready. Highest share: the packed 120,000-page file 65.5% (its encrypted copies 64.0% to 65.5%), then the 585,000-dictionary file 39.2% and `compress-scans.pdf` 20.8%; every real form under 7.1%. Every engine on every fixture gives `main`'s output apart from `compress-json-bomb.pdf` (decision 9) and Compress PDF's three encrypted outputs, which differ in their encryption only (identical once decrypted with `--static-id`). Repair PDF's damaged kinds applied to Protect's output of `pages-500.pdf` (14 kinds, each with the user, owner and no password) give `main`'s outcome every time. The encrypted 110 MB copy reads in 100 ms on both, at the same peak (525 against 530 MB Node maxRSS). The key call adds 25 to 60 ms to an AES-256 reading that needs it (`compress-password.pdf` 49 → 75 ms).
22. **Three plan claims about qpdf were wrong; each leaves the walk on the safe side.** Pinned in `xref.test.ts`: qpdf reads 65 sections quietly (the plan said it fails), and a file with 250 bytes of junk before `%PDF` (qpdf moves every offset quietly); the walk sends both to tiered doubt, which scans every byte, so they are counted all the same. A trailer with no `/Root` is read by the walk while qpdf reads nothing at all. Every damaged kind the walk does read gives qpdf's table, as do qpdf's packed copies of every fixture.
23. **Task 3.5's record is `record.md`** beside this design: every PDF engine's reading and job on every fixture, captured below the qpdf wrapper. No reading opens the visitor's bytes more than 4 times and no job more than 5; qpdf instance counts equal `main`'s on every fixture but `compress-json-bomb.pdf`. The order check "none before the count" is by construction (`countOpening` runs before the first call in `readPdf` and `countJob` before a job's first). At stage 2 a capture guard was added (Build decision 39): it checks that every opening spends, with a positive control.
24. **The browser test's encrypted shape is not A5.** qpdf drops unnamed objects and an object stream's padding whenever it writes a file, so A5 protected with qpdf is a one-page 1 KB file that reads as ready (the first run of `opening.spec.ts` showed it). Remove a password's browser test uses the unit tests' encrypted over-count shape instead (the catalog names an array of a million numbers in an object stream, then Protect's AES-256): it asks for its password and is then too many parts. In Node the same shape is timed with AES-256 and RC4 128 (Build decision 38); the encrypted A5 that the timed test runs is the RC4 V 4 copy with `/Crypt /Identity`, which our helpers write themselves (Build decision 34). The test also looks for the file key (hex and base64) in every request. At stage 2 a job was added: Remove a password run on Protect's output of `pages-500.pdf` to its download, with the same checks (privacy).
25. **Four browser tests met crafted shapes the count now turns away at reading**, the change working as designed: the thumbnail cap's three-page file whose middle page holds 2 million empty dictionaries, and its page dictionary of 1.3 million (both packed in object streams), and Repair PDF's 2 GB object-stream bomb in a file with no table (pdf-lib's guard was reached only after the reading). The two thumbnail-cap tests now pick the packed shape first and see the too-many-parts notice, then the same shape written as plain objects (`pageDictionaries(…, { plain: true })`, `plainDictionaryPage`), which reads as ready and still reaches PDF.js's own bounds as before; Repair's test expects the too-many-parts notice for the bomb, and its second file (a stream inside an object stream) still proves pdf-lib's guard in the built worker, with the guard's unit tests.
26. **Two count fixes found by the full browser run** (failing first in Node, `opening-engines.test.ts`, "tiered doubt on a damaged file"). Repair PDF's no-upload test (a damaged AES-256 file with a field and bookmarks) was turned away as too many parts in Chromium and read as `needs-password` in Node. (a) In tiered doubt, a stream after the names `/N` and `/First` is taken for an object stream; this one was a field drawing's ciphertext. Chromium's decompressor rejects the write it fails on, so all 128 bytes were charged at 1,032 × 2,200 units a byte; Node's resolves the write first, so nothing was. Now a stream that gives no output before failing is charged in full in every browser (`unpackCounted`); a stream that fails after giving output is charged as before (Node may credit one 4 KiB piece more than Chromium there). (b) The scan marked a stream as ciphertext only when an `Encrypt` name came before it, though its comment said anywhere; with the rule fixed, every protected damaged file with such names would have been turned away. Now, once the whole file is scanned, a non-cross-reference stream of an encrypted file whose `N G obj` header and dictionary read is decrypted with the key from the reading's one key call (`needs-key`), as the walk decrypts its object streams; with no password, or a wrong one, qpdf opens none of the file's objects, so the count ends; one whose header or dictionary does not read is charged its bound. AES-256, AES-128 and RC4 damaged protected files ask for their password, and with it Repair PDF reads them.
27. **Browser figures (tasks 6.1 and 7.1, P-B), Chromium on this machine (desktop CPU; the phone project only narrows the window).** A5 (12 streams) turned away 966–1,030 ms after the pick, DICT4 108–268 ms, on Rotate PDF and Compress PDF, Chromium and Firefox; a stray line end after an object stream and `text.pdf` read as ready in both. Protect's output of the 120,000-page file reads as ready 1.8–2.4 s after its password (Chromium and Firefox). The A5-style file just under its budget, from the pick to the main button on Rotate PDF: 5.78 MB 869–946 ms (150–164 ms/MB), 23.1 MB 2,656–2,703 ms (115–117 ms/MB), against the count alone at 316 ms/MB and qpdf's plain copy at about the same in Node: the whole Chromium reading of that file (count, page count, listing and walk) takes less than the Node count alone. At the × 3.5 phone estimate the 5 MB file holds "Getting ready" for about 3.3 s and the 23 MB file about 9.5 s, not the minute P-B estimated from Node's figures; a real phone stays a hand check (issue #7, task 9.2). The no-upload checks of task 7.1 run inside `opening.spec.ts` (Rotate PDF and Compress PDF with A5, DICT4 and two ready files; Remove a password with the encrypted over-count file and Protect's 120,000-page output, each with its password), with `expectNothingStored`, an empty page and worker console, and the file names, password and keys looked for in every request. The uniform-requests test is unchanged: a file turned away by the count is turned away after the reading set has loaded, as `compress-json-bomb.pdf` already is in that test, which passes.

Stage 2, round 1 (security, code review, architect, privacy and PM findings), each fixed behind a test that fails on 9e5ec51 (`tests/unit/opening-bypass.test.ts`, 27 tests, 25 of them failing there; the other two are controls):

28. **A key given twice keeps its last value (M1).** The count's `dictionaryAt` kept the first `/Length` or `/Filter` given; qpdf keeps the last (pinned). A short first `/Length` let a large object stream be counted at a few bytes (D1). The count now reads every dictionary with the last value winning, and the walk's own rows do the same.
29. **A stream's length is trusted only when `endstream` follows it (M2).** An indirect `/Length` is resolved through the walk's own type-1 entry for that number, read as a whole number, and the bytes after the data must be optional white space then `endstream` (`verifiedLength`). Anything else (an indirect length the walk cannot resolve, a wrong length, a missing one) runs the data to the file's end, in doubt, so it is charged its bound. The scan of a chain the count cannot read uses the same rule. Before, an `endstream` inside the data cut the stream short (H1d).
30. **`/Encrypt` that is not a dictionary is no encryption, and the key call answers three ways (M3).** `/Encrypt null`, a reference to nothing, or an array no longer switch the count off: the file is counted as plain, as qpdf reads it. The reading's key call now tells apart a call that did not finish (refused growth gives `'over'`; any other failure leaves the streams that need a key uncounted, and qpdf decides as before because it will not open the file's objects without a key), qpdf saying the file is not encrypted (every stream counted as plain data, so a stray `Encrypt` name in a damaged file cannot hide a large stream), and a key. `countCandidates` counts the streams that need no key first, with the keyed ones' bounds still owed, so no key can leave a plain stream uncounted. Remove a password's private `isEncrypted` was removed; it reads `readEncryptAnswer`.
31. **Each object in an object stream is counted from its own offset (M4).** `ObjectStreamCounter` reads the header strictly (white space and whole numbers only, offsets strictly increasing, at most `maxObjectNumber` pairs), starts the tokenizer afresh at `First` plus each offset, and requires each object but the last to end cleanly before the next offset (`TokenCounter.endsCleanBefore`). Anything else is doubt and the stream is charged its bound. Before, a comment, an open literal string or an open hex string as the first object hid every later object from the tokenizer while qpdf parsed each from its offset (three failing-first tests, and a pin that qpdf parses object 12 from its offset).
32. **The entry table is two typed arrays, and object numbers stop at 8,388,608 (M5).** `readChain`'s `Map`s refused their 16,777,217th entry, which 17 million free entries reached, so the walk threw and the reading failed open. `EntryTable` holds a type and a field per number in typed arrays grown by doubling (8 MiB and 32 MiB at the cap); an entry past `maxObjectNumber` (8,388,608, the most ISO 32000 allows) is over; a file of 4 GiB or more is left to tiered doubt, as offsets are held in 32 bits. `unpackCounted` is exported and rethrows a throw from its `take`, so a fault in the count's own code is never charged as a decompressor failure. Reading times re-measured in Build decision 20.
33. **Cross-reference stream rows after the last listed number are charged, not parsed.** With 40 chained sections of 128 MiB of padding rows (X2) the walk parsed every padding row and took 3.66 s against a reference of 3.64 s. Once a section's `/Index` is used up, the remaining rows are charged 200 units each and skipped. X2 now reads in 2.18 s against 1.98 s, within the timed bound. A temporary mutation that ignored the cut made the just-under test fail, so the cut is pinned.
34. **The RC4 V 4 A5 with `/Crypt /Identity` is built and pinned (task 3.1, 3.2, S-1).** `opening-helpers.ts` writes the security handler qpdf itself writes for an empty user password with `--bits=128 --use-aes=n --force-V4` (its `/O`, `/P` and `/ID` copied from qpdf's output) and computes the key by algorithm 2. qpdf 12.2 is pinned on it: a stream with `/DecodeParms /Name /Identity` is not decrypted, one with `/StdCF` is, and one with no `/Crypt` is garbled by the file's RC4. 40 × 128 MiB is over with no qpdf call at all; built just under its budget it is within and ready; the `/StdCF` copy counts within 10,000 units of it.
35. **Repair PDF's reading spends from the allowance (code review SHOULD).** Its `pagesQpdfWrites` calls carry the growth limit (Build decision 11) and spend one opening each.
36. **The pure count is `countFile`** (renamed from `countOpening` in `opening.ts`, architect), so `countOpening` names only the helper in `inspect.ts` that counts, makes the key call and resumes.
37. **The key call's memory is measured, not bounded further.** On the encrypted packed 120,000-page file its qpdf grows less than 16 MiB, and on the encrypted 110 MB file less than 1 MiB, against the instance's 384 MiB growth budget (`maxListingGrowth`), which already holds it; memory is reused across later calls on the same instance. On Compress PDF's listing instance it is the same call.
38. **The timed test gained X2, W40, F30, T1p256, the RC4 V 4 A5 with `/Crypt /Identity`, and the encrypted over-count shape with AES-256 and RC4 128** (with the password within 1.5 × the twin's reading plus `--show-npages` on `text.pdf` plus 0.2 s, under 3 s; without it, asking for the password in under 1 s). On `main` X2 took 21.2 s, W40 6.4 s, F30 6.6 s and T1p256 21.8 s. Times on this machine: A5 1.57 s, X2 2.18 s, the RC4 A5 1.74 s, the encrypted shapes 36 and 20 ms, every other shape under 0.11 s.
39. **A capture guard checks that every opening spends** (`opening-capture.test.ts`, stage 2, PM and code review). It watches the paths that hold the visitor's bytes in each qpdf instance (argument files expanded) and counts one opening per distinct path a call names, then compares with the successful `OpeningAllowance.spend` calls, for every PDF engine's reading and job on `text.pdf`, `pages-500.pdf`, `fill-kinds.pdf`, `compress-password.pdf` (with its password) and `damaged-xref.pdf`. A stand-in job that opens the file once more without spending is caught (the positive control). 24 tests in 54 s. It is run on a subset of fixtures, not all; `record.md` covers all of them.
40. **Compress to a target size on the near-budget picture file reads no raw data.** Its plan takes only pictures of at least 4 KB stated length (`minPictureBytes`), so the 2,000 small pictures of the Compress PDF test are never candidates: the job spends at most 9 openings with at most 8 budgets, gives at most one file, which passes `qpdf --check`, in under 30 s. Its spec scenario was reworded to what is built; the kept note is not reached on that file.
41. **Every named shape has a generator.** `opening-shapes.test.ts` (22 tests, about 9 s) builds X3, X2, W0 (pinned: qpdf cannot read it either), W1, W40, WT2, F10, F30, KNAME, KHEX, KSTR, KREAL, KED, OVL1, OVL64 (qpdf reads the innermost `null`), LEN, D2, D4, C1, C2, ARR10x3, DICT10x3 and DEEP8; the rest were already in the timed and engine tests. Outcomes that differ from `main`'s are departures (decision 11).
42. **The job pins (M6).** `opening-key.test.ts` pins the instance counts and the exact call sequences, with the key call first and once, of Protect with a password (2 instances) and Remove a password (3), Flatten PDF (7 on `form.pdf`, 4 when turned away) and Fill a form (7 on `fill-kinds.pdf`, 4 when refused), each on RC4 R 3, AES-128 R 4 and AES-256 R 6 copies opened with the owner password and given a large title so bounds cannot settle them; and on the crafted over-count shape A6, Flatten PDF and Fill a form start one instance and make no call, with `OutputLimit`.
43. **Test changes riding along.** `compress-to-target.test.ts`'s damaged-file check expects `OutputLimit` on `compress-json-bomb.pdf` by name and keeps its original two sentences for every other file; `compress-pdf.test.ts` gains a plain file whose listing passes 64 MB from one 34 MiB string, which skips the pictures step and keeps its picture.
44. **The shared reading file passes the 8 KB stop by 60 bytes, accepted.** `inspect-*.js` is 13,180 B gzip on `main` and 21,432 B now (+8,252 B against the 8,192 B stop; +7,163 B at 9e5ec51). Round 1's must-fix code is the growth (the strict object-stream header, verified lengths, the typed entry table, the three-way key answer): about 1.1 KB, none of it optional. Splitting it into a file of its own would add a request after every PDF pick, which costs more than 60 bytes. Most fetched after a pick 2,155.8 → 2,156.9 KB. After stage 2 round 2 (Build decisions 45 and 46): 21,673 B (+8,493 B over `main`), most fetched after a pick 2,157.1 KB, 71 built files; under the coordinator's ceiling of about 22 KB. After stage 2 round 4 (Build decision 48's small inflater, about 1.06 KB): 22,735 B (+9,555 B over `main`), about 0.7 KB past that ceiling, accepted, because the small inflater is what keeps B1 inside its 10 s ceiling and a file of its own would add a request after every PDF pick; most fetched after a pick 2,158.2 KB, 71 built files. The agent's call under "The agent decides and ships".

Stage 2, round 2 (code review and architect), each behind a test that fails on round 1's code (9c91657):

45. **An object stream with an indirect `/Type`, `/N` or `/First` is charged its bound in doubt.** qpdf resolves each and still parses every object from its own offset; the count only read direct values and otherwise counted the stream as one run of tokens, so a comment or open string as the first object hid the rest. A 2.3 KB file with 400,000 hidden keys was counted at 25.6 M of 140 M units and read as ready in 4.6 to 5.6 s (`plainCopy` 3.1 to 5.1 s an opening). Now `countOne` counts object by object only a stream with `/Type /ObjStm`, `/N` and `/First` all direct whole numbers; a stream with no `/First` and a direct or missing `/Type` (a cross-reference stream) is counted as one run; any other stream is charged its bound in doubt (`inDoubt()`). Resolving them through the walk's entries, as `lengthOf` does, was not chosen: qpdf writes them direct, no fixture or real form has them, and doubt fails closed. Tests (`opening-bypass.test.ts`): indirect `/N`, `/First` and `/Type`, each after a `% ` and a `( ` lead, over (6 failing first); a qpdf pin that it reads object 12 from its own offset; and the direct twin with a clean first object counted object by object, within.
46. **The places older sections give are capped at 1,048,576 in all.** `readChain` kept every second place an older section gives for an in-use number in a `Map` of arrays, filled before any header was checked: a 34 MB file of two cross-reference streams listing the same 8,000,000 numbers at different offsets took 8.9 s at about 1 GB in Node. They are now (number, place) pairs in one typed array grown by doubling (`ExtraPlaces`, at most `maxExtraPlaces` 1,048,576 pairs, 8 MiB), read back by number through a sorted copy made once; past the cap the chain goes to tiered doubt, which scans every byte and counts what it finds. The shape now answers `unreadable` in 2.3 s at about +63 MB, against its same-offset twin's 2.7 s (both go to doubt: no entry points at a header). The test times the two in two rounds and holds the shape within 1.5 × the twin + 0.5 s and under 10 s; on 9c91657 it failed at 6.96 s against 4.26 s.
47. **Repeated places of one number are dropped in linear time** (stage 2 round 3, code review). `placesOf` dropped repeats with `includes`, quadratic in the places one number is given: one number placed 64,000 times by classic sections took 1.1 s, 256,000 times 18.9 s (about 5 minutes extrapolated to the cap, a 26 MB file), in our count before any qpdf call. `ExtraPlaces.of` returns places sorted, so a repeat is now dropped by comparing it with its neighbour and the applying entry's own place by one comparison. The test (`opening-bypass.test.ts`) times one number placed 32,000 and 128,000 times in two rounds and holds the larger within 6 × the smaller + 300 ms and under 10 s; on b418bba it failed at 4.39 s against 2.05 s, and the pair now takes 237 ms in all. Written by the main session, not the developer agent.
48. **A tiny Flate stream is unpacked by our own strict reader, with no decompressor** (stage 2 round 4, CI). CI's run on b418bba took 11,187 ms on B1 (100,000 tiny object streams) against the timed test's fixed 10 s ceiling; the count alone took 5.2 to 8.0 s here, almost all of it starting one `DecompressionStream` per stream (99,904 starts). `smallInflate` in `opening.ts` now reads a zlib stream of 6 to 4,096 bytes (`smallPacked`) whose output is at most 64 KiB, and gives output only when every rule holds: method 8, window at most 32 KiB, a valid header check, no preset dictionary; stored, fixed or dynamic blocks only, dynamic codes complete and not over-full; every distance within the output so far and the window the header names; and the Adler-32 (the existing `Adler` class) exactly the last 4 bytes, with nothing after it. Anything else gives no answer and the stream goes through `unpackCounted`'s decompressor as before, so junk after the end still goes through the proof, and crypt rules are unchanged (it reads only what was already decrypted). Tests (`opening-small-inflate.test.ts`): output equal to zlib's on 3,000 seeded streams at every level and strategy; on 60,000 damaged streams, whenever it gives output Node's strict inflater gives the same and uses every byte; the fallbacks named above; and `unpackCounted`'s answers (`done`, `stopped`, a throw from `take` rethrown). B1's count 5.2–8.0 s → 2.2–3.0 s with no decompressor started and the same units (7,986,047,336); the timed B1 reading 10,449 ms alone here (11,187 ms in CI) → 6,846 ms, of which `main`'s path is 4,583 ms. Failing first: CI's run on b418bba. No zlib writer code is added (the zlib scan's rules hold: `65521` twice, no packing words), and `check:worker` still finds no fflate, pdf-lib or decoder code in `inspect-*.js`: its fflate marker was the zlib standard's code-length order table, which any inflater holds, so it now looks for fflate's own error words (`invalid length/literal`, checked to be in fflate's file) and pdf-lib's sentence, beside the decoder's.
49. **A repeated key costs 10,500 units, and the densest byte 3,000** (stage 2 round 4, CI). In CI one opening of the dense 1 MB file took 3,502 ms against `opening-timed-bound.test.ts`'s 300 ms + 3 s per MB (3,449 ms); here it took 2,583 ms. What one opening's budget allows for repeated keys was too generous for qpdf's per-key time. `repeatedKeyUnits` 7,000 → 10,500, and `densestUnits` follows from it ((400 + 600 + 10,500 + 400) ÷ 4 + 16 = 2,991, rounded up to 3,000). The dense 1 MB opening now takes 1,879 ms here against its 3,447 ms bound (about 2.6 s at CI's ratio), 64 KB 266 → 201 ms. Every fixture, the five real forms, the 585,000-dictionary file, the packed 120,000-page file and the 110 MB file read with the same outcome as on `main`. Shares change only where repeated keys are counted, plus one reporting effect: `compress-scans.pdf` reports 58,680 units (0.003%) instead of 365,579,840 (20.8%), because with the larger densest charge its bounds no longer fit a quarter of the budget, so the count answers with what it charged instead of charged + bounds (the early "within" answer); its object streams read the same bytes either way. Not a bypass: the early answer still holds only when the bounds fit. Highest shares now: packed 120,000-page file 62.5%, 585,000-dictionary file 35.2%, `fw4.pdf` 6.6%, `f1040.pdf` 3.8%. Reading times (Build decision 20), Node, best of five in two alternating rounds: 585,000-dictionary file 5,283–5,515 → 5,674–5,774 ms, packed 120,000-page file 2,146–2,170 → 2,505–2,541 ms, its AES-256 copy 1,998–2,024 → 2,357–2,389 ms. The unit tests derive from the constants. Proposal and tool-engines delta updated.
50. **PDF.js's own worker is held by the loader from the moment it starts** (stage 2 round 4, CI; a fault on `main` too, not caused by the count). CI's Firefox run on 9d089bc failed `thumbnail-cap.spec.ts:104`: three cells, then no picture for page 1 within 10 s. The test changed in Build decision 25 to pick the packed shape first (turned away), then the plain one; that second pick reads in a fresh tool worker, which starts PDF.js's worker while the 26 MB listing is being read. Reproduced here in Firefox with six busy processes beside it: 5 of 12 rounds never drew page 1 (60 s). Message logs showed why: the nested PDF.js worker closed about 0.6 s after it started, during the reading, with no "ready" and no error, so the thumbnail set never settled, `prepared` was never posted, and the page's first thumbnail waited its 60 s hold and was then given up. Until "ready", `createPdfjsLoader` held that Worker object only in a cycle through its own message listener, so a garbage collection in the tool worker could take it, and Firefox then closes such a worker silently. The loader now keeps it in a set from the moment it starts, let go only when it is ended. Not the count's added reading time: page 1 draws 10 to 80 ms after the cells in every passing round, before and after. The test is unchanged, no timeout changed. Failing first: `pdfjs-loader-held.test.ts` (a nested worker reachable only through its listeners is collected by a forced garbage collection in Node) failed before and passes now; the stressed Firefox probe then passed 10 of 10 rounds.
51. **The densest charge is worked out from the charges: 5,966 units** (stage 2 round 5, code review must-fix, security low). Build decision 49 set `densestUnits` to 3,000 as `/a/a`'s cost, but that was not the densest run: measured through `TokenCounter` (units per byte with the byte charge), `//` costs 5,966, `/ /` 3,983 and `/a/` 3,967. Every `/` alone is an empty name, so four bytes `////` hold four tokens and two repeated keys. Where a bound is a stream's only charge (bounds first; filter arrays; `[/ASCIIHexDecode /FlateDecode]`, ratio 516) it could be about half what unpacking charges, so qpdf's work could pass the budget. `densestUnits` is now `(4 × tokenUnits + 2 × (keyUnits + repeatedKeyUnits)) ÷ 4 + byteUnits`, so it cannot drift from the charges. Failing first: `opening-densest.test.ts` feeds eleven shapes (`//`, `/ /`, `/a/`, `/a/a`, names with values, arrays, dictionaries, strings, numbers) to the counter and holds each at or under `densestUnits`, and `//` within 1% of it; the first three failed at 3,000. Every fixture, the five real forms, the 585,000-dictionary file, the packed 120,000-page file and the 110 MB file read with the same outcome as on `main`, and every share is the same as after round 4 (the packed 120,000-page file 62.5%, the 585,000-dictionary file 35.2%, `fw4.pdf` 6.6%; `compress-password.pdf` measured with its password). Reading times, Node, best of five in two rounds: the 585,000-dictionary file 5,466–5,474 → 5,787–6,023 ms, the packed 120,000-page file 2,052–2,167 → 2,384–2,389 ms, its AES-256 copy 1,979–1,986 → 2,485–2,536 ms.
52. **The small inflater and its Adler-32 are a source file of their own, `src/engines/small-inflate.ts`** (stage 2 round 5, architect). It imports nothing, opening.ts imports `Adler` and `smallInflate` from it, and it is inlined into `inspect-*.js` as before. `check:worker` now checks that opening.ts is its only importer, that it imports nothing, that no `small-inflate-*.js` file is built and that its code-length order table is in the shared reading's file; `zlib.test.ts`'s Adler-32 rule names `small-inflate.ts` instead of opening.ts and holds both files free of packing code. `inspect-*.js` is held at or under 22,735 B gzip -9 from here on. The move alone grew it by 42 B (the code sits apart from the count's in the built file, 22,778 B), so the length and distance tables are now built from their extra-bit counts by one loop (checked equal to the written tables, and by the 3,000-sample equality test): 22,672 B, 63 B under the ceiling; most fetched after a pick 2,158.1 KB.
53. **The PDF.js loader lets its worker go once PDF.js holds it** (stage 2 round 5, architect): `held.delete(port)` straight after `GlobalWorkerOptions.workerPort = port`, with a comment saying PDF.js holds it from there.
