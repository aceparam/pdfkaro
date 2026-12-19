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

- **Each cross-reference stream:** 16 units per unpacked byte, times its predictor weight, plus 64 units for each entry it holds (security S4: W40).
- **Each object stream that qpdf can unpack** (by the rules of decision 4):
  - 16 units per unpacked byte, times its predictor weight;
  - 400 a token;
  - 600 more for a dictionary key;
  - 7,000 more for a key the same dictionary already holds;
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

**Bounds first.** A stream's bound is its packed length × its filter ratio × the densest charge for an unpacked byte (2,200 units, a repeated key in its shortest form `/a/a`) × its weight, plus its fixed charges. If every stream's bound fits the budget together, nothing is unpacked. With the densest charge in the bound, this skips unpacking only for files with almost no packed object-stream data. Otherwise streams are unpacked largest bound first, a few KiB at a time with nothing kept. The count stops with `'over'` as soon as what it has charged passes the budget, or with `'within'` once what it has charged plus the bounds left fit.

**A stream that fails to unpack** (security, low):

- When the decompressor fails, the stream is unpacked a second time, its failing kilobyte one byte at a time. That counts exactly the output both decoders give before the error.
- Junk after a clean end is the end, as qpdf treats it. Both decoders are zlib, so they stop at the same byte.
- This costs one more pass over that one stream, only on error.
- The planned "output plus the bound of what was not accepted" would have turned away ordinary files with a stray line end after their data.

### 3. The budget: 128 Mi units + 2,560 units per byte of file, per opening

Each opening of the visitor's bytes may charge **134,217,728 + 2,560 × the file's size** units. Past it, the reading's outcome is unsupported, too large inside to check (TreeState `'packed'`), with the existing too-many-parts words and no Repair link, and qpdf is not asked to open the file.

**Ordinary files** (`units.py`; the hard stop is 75%):

| File | Units | Budget | Share | Plain | ns a unit |
| --- | --- | --- | --- | --- | --- |
| 120,000-page file, packed | 2,102 M | 3,234 M | **65%** | 2,091 ms | 0.99 |
| the 585,000-dictionary file | 4,461 M | 11,579 M | 39% | 3,734 ms | 0.84 |
| UDICT4 (ready on `main`) | 727 M | 2,841 M | 26% | 710 ms | 0.98 |
| P1 (1 million tiny objects) | 2,669 M | 16,720 M | 16% | 2,140 ms | 0.80 |
| B1 (100,000 small streams) | 2,446 M | 38,894 M | 6% | 2,255 ms | 0.92 |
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
| W40 | 3,200 M | 2,937 M | 1.09 × |

The ns-per-unit column is at most about 1 on every dense shape. So at its budget a crafted file costs qpdf at most about **0.13 s + 2.6 s per MB of file for one opening in Node**, against 1.7 s per MB for the packed 120,000-page file on `main`. W40 is turned away only just; it is a timed test, and its entry charge is the first figure to move if the build finds it under.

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
2. When it cannot read the chain, one linear scan of the file finds every stream dictionary that could be a cross-reference or object stream: `/Type /XRef` or `/Type /ObjStm` in any spelling, or `/N` with `/First`, or a dictionary that does not itself read. Each is counted as the walk counts a stream, largest bound first, against the same budget.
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

**On `needs-key`**, `inspect.ts` (or a counting job) makes one call on the reading's own qpdf instance:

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

**With no `crypto.subtle`** (privacy P-S4), the key is not filled. A stream that must be decrypted is charged its bound, so an encrypted file that bounds cannot settle is turned away as too many parts. Every browser the site supports gives Web Crypto in a worker on an `https` page; Safari and iOS Safari are hand checks (issue #7, PM3). It is tested with the key left empty.

### 6. Openings are counted across a reading and a job (security S6, PM1, architect 2: DECIDED)

**One `OpeningAllowance` per reading or job**, modelled on `PackAllowance` (`pack.ts`):

- It is passed as a parameter and never put in `EngineTools`.
- `readPdf` creates it from the count and returns it, so engine readings spend from the same allowance.
- Each qpdf call that opens the visitor's bytes spends W, the file's count. A file with W = 0 (no cross-reference or object streams, such as the 110 MB file) spends nothing and is never limited.

**A reading** may spend 4 budgets:

- `--show-npages`, the encryption call and the listing each spend W.
- So do the re-pack count's raw reads (`readRawHere`).
- So do the openings engines make at reading: Flatten PDF's and Fill a form's `plainCopy`, and Repair PDF's `pagesQpdfWrites`.
- When the next call would pass the allowance, it is not made. The raw reads' unread streams count as past, so the file is turned away as too many parts. Any other reading opening that cannot be made gives the same outcome.

**Every job counts at its start.** Every job that opens the visitor's bytes runs the walk at its start (cheap: it reuses no reading state) and never relies on its reading.

- On `over`, or on `unreadable` with tiered doubt over, the job stops with the shared too-many-parts failure before any qpdf call.
- Otherwise it gets an allowance of 8 budgets.
- Compress PDF and Compress to a target size hold one opening back for each write they will make. Past the allowance they fetch no more picture batches or raw reads, keep the rest as they were, and give the existing kept note. Other jobs open the bytes at most a few times (the capture records each), so they never reach 8.

**Repair PDF's job** (PM2):

- `within`: qpdf is used as now.
- `unreadable` with nothing large found: qpdf as now (it fails and Repair takes its pdf-lib route, as today).
- `unreadable` with tiered doubt over: straight to the pdf-lib route, with no qpdf call on the bytes.
- `over`: stops as too damaged.

pdf-lib's saved bytes hold no object streams (Repair saves without them), so the bytes Repair hands to qpdf after the pre-pass are not counted again. The plan's claim that the pre-pass hands the visitor's own bytes to qpdf was wrong and is dropped.

**Output openings are not counted, but are recorded** (PM6). A job's own output, opened again by `checkWritten` or a re-read, holds only objects qpdf already parsed from the counted file, or comes from the plain copy with object streams disabled. So its parsing is bounded by the openings already counted and by the output caps. The capture guard lists these openings too (decision 8).

### 7. Where the code lives, and what it loads

- **`src/engines/xref.ts`** (task 0.1): the chain walk, used by `listing-estimate.ts` and `opening.ts`.
- **`src/engines/opening.ts`:** the charges, the tokenizer, the bound-first order, tiered doubt, MD5, RC4 and the resume step. It imports `xref.ts`, `listing-estimate.ts` (`unpack`, `undoPredictor`), `stream-filters.ts` (the filter rule) and `repack.ts`'s counters for LZW, ASCII85 and ASCIIHex.
- **`src/engines/encrypt-json.ts`:** the narrow reader.
- **`src/engines/types.ts`:** `decryptAesCbc` on `EngineTools`, and `OpeningAllowance` as a type.
- **`src/workers/libraries.ts`:** `decryptAesCbc` as `'always'` beside `inflateStream`, fetching nothing.

All of these are imported by `inspect.ts` and by engines that already import `inspect.ts`. So they should be inlined into `inspect-*.js`, and the build checks it. A new built file is a stop rule: if one splits, the code moves into `inspect.ts`.

No qpdf instance is started for any of this.

### 8. Guards

- **Capture guard** (security S6, privacy P-M1, PM6): for every engine's reading and job, on every fixture and crafted shape, it lists every qpdf instance and every call that opens the visitor's bytes or an output. It checks that:
  - the first opening of the visitor's bytes comes after the count;
  - none comes after `'over'`;
  - every opening spends from the allowance;
  - the number of reading instances on the crafted shapes and on an unreadable chain equals today's (1).

  It records each engine's openings in `record.md`. It fails if an engine opens the visitor's bytes in a way the allowance does not see. Flatten PDF's and Fill a form's instance-count tests pass unchanged.
- **Behavioural key tests** (privacy P-M2):
  - **Files:** RC4 R 3 and AESV2 R 4 copies opened with the owner password, and an AES-256 R 6 copy, each large enough that bounds cannot settle it.
  - **Capture:** the key call ran.
  - **Nowhere:** neither the recovered user password nor the key (hex or raw bytes) appears in the outcome, `readPdf`'s returned `printed`, any thrown error's message or stack, any worker post, or the console.
- **Scanner tests:**
  - `recovereduserpassword` appears nowhere under `src/` but `encrypt-json.ts`'s comment.
  - `--show-encryption-key` appears only in `inspect.ts` and the counting jobs' calls.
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

- **Readings turned away:** A5, X2, E3, A6, DICT4, ARR8, F30, W40, T1p256 and the encrypted A5 (AES-256 and RC4, with the password).
  - Bound: 1.5 × a same-run reference + 0.2 s. The reference is the count alone on the same bytes plus `--show-npages` on `text.pdf`.
  - Ceiling: 3 s in Node.
- **Readings that stay ready or ask for a password:** B1, P1, UDICT4 and the encrypted A5 without its password.
  - Bound: within 1.5 × `main`'s path timed in the same run + the count's reference.
  - Ceiling: 10 s.
- **At the bound:** a crafted dense file (repeated keys) built to just under its budget, at 64 KB and at 1 MB.
  - Bound: one opening under 0.3 s + 3 s per MB in Node.
- **Jobs:** Compress PDF and Compress to a target size on a near-budget file with 2,000 candidate pictures. Under 30 s, with the kept note.

**Hard stops:**

- An ordinary file turned away, given another outcome, or counting more than 75% of its budget. The budget may be raised; no ordinary file may ever be refused.
- An ordinary protected file turned away (PM3).
- A file `main` reads as ready that tiered doubt turns away.

**Stop and decide (recorded under Build decisions):**

- A crafted shape at its budget whose one opening takes more than 0.3 s + 3 s per MB in Node.
  - The charges move, within the hard stops.
  - If no figures hold both, the change goes back to planning.
- The count adding more than 50 ms to the reading of a fixture, a real form, the 110 MB file or the 120,000-page file, or more than 15% to the 585,000-dictionary file or the packed 120,000-page file. The passes then merge (decision 1).
- The count's own time on any crafted shape over 1.5 s in Node.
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

The file key never leaves the tool worker. The Privacy draft is unchanged: it already says passwords are used only in the page and its workers, and the key is derived from the password inside qpdf and handled the same way.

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
- **Compress PDF** (`SPEC.md` catalogue: pictures scaled down): past the job's opening allowance, the remaining pictures are kept as they were, with the kept note, as entry 70 does past its work budget.

All are the agent's calls under "The agent decides and ships" (11 Dec 2026), or the coordinator's where marked DECIDED.

## Stage 1, round 1

The program manager, architect, security and privacy reviewers each asked for changes. Each finding and how it was settled:

**Security:**

- **S1 (high), `/Encrypt` or `/ID` in an object stream:** turned away as too many parts with no qpdf call (DECIDED; decision 4). T1b, T1p256, T1p64 and T1id64, and a no-password run, are in tasks 3.1, 3.3 and 3.4.
- **S2 (high), filter chains:** the filter check's two-step rule, product ratios, abbreviated names and `maxPredictorRow` in the walk (decision 2). F10 and F30 are timed.
- **S3 (high), parse density:** charged per token, key and repeated key in `take` (option (a)), with the budget re-measured on the densest ordinary file (decisions 2 and 3; Context, stage 1 measurements). Option (b) alone cannot work: weighting object-stream bytes enough to stop DICT4 (about 1,700 units a byte) would put the packed 120,000-page file at about 25 times its budget. ARR8, DICT4, DICT10x3, UDICT4 and DEEP8 are in tasks 3.1 and 3.4.
  - Figures holding both exist: the ordinary set at 65% or less, and every crafted shape turned away. So no stop.
  - The bound it gives grows with size (about 2.6 s per MB an opening), recorded as a departure.
- **S4 (medium), entries:** 64 units an entry, typed arrays, `/W` totalling 0 unreadable (decisions 2 and 4). W40 is timed.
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

## Risks / Trade-offs

- **Our walk and qpdf's reader disagree.** This is mitigated by qpdf's precedence, by charging every place an object stream could be read from, by tiered doubt, and by the hard stops on every known file.
- **Charges are calibrated in Node.** Chromium and phones are slower by about the same factor for qpdf and for our count, so shares hold. Absolute times are recorded for Chromium in task 6.1.
- **More code after every pick** (estimated 5 to 7 KB gzip on every PDF page).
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
- Many entries (W1, W40) and widths totalling 0 (W0).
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
- Counting output openings, if a later change makes outputs that hold object streams parsed from something other than a counted file.
- The listing's own time on object-dense files (P1, B1), which is qpdf's parsing, not unpacking.
- Known problems candidates for the owner:
  - crafted files with `/Encrypt` in an object stream are turned away;
  - very object-dense files can take a few seconds a MB to read.

## Build decisions

None yet.
