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

The encrypted fixtures were not measured by the script; they are small and are measured by the build (task 3.4).

## Goals / Non-Goals

**Goals:**

- No small file makes qpdf unpack more than a fixed amount plus a few times its own size each time a tool opens it, at reading or in a job.
- Bound how many times a reading or a job opens a file whose openings cost anything.
- Every ordinary file (the fixtures, the five real forms, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file) reads and converts exactly as on `main`.
- No request, qpdf instance or page word added.

**Non-Goals:**

- Bounding PDF.js's or pdf-lib's own reading of object streams (each has its own guard).
- Making ordinary object-dense files faster.
- Changing what any tool writes.

## Decisions

### 1. Count before qpdf opens the file, in our own code

The count runs in `readPdf` on the visitor's bytes before the first qpdf call on them (today `--show-npages`), and in the jobs of decision 6 before their first call. It is our own walk, because no qpdf call that reads a file can stop before unpacking its cross-reference streams, and qpdf's only calls that skip object streams (`--show-xref`, `--show-object`) unpack every cross-reference stream first (X2: 10.6 s).

Alternatives considered:

- **Lowering the growth budget, or giving every call one:** it bounds memory, and A5 and X2 never grow.
- **One `--show-object --raw-stream-data` call per object stream:** each call reads the whole cross-reference chain, so 100,000 streams take 100,000 openings, and the wrapper's stdout capture loses binary bytes.
- **Folding the count into the early estimate:** the estimate gives no answer on doubt and runs after `--show-npages`; the opening count must give an answer on every file and run first. The two share readers (decision 7). If the two passes together cost more than the stop rule allows on ordinary files, the build merges them so each object stream is unpacked once (a Build decision).

### 2. What is charged, and the weights

The walk starts at the last `startxref` in the file's last 1,024 bytes, as qpdf does and as `listing-estimate.ts` already reads it, and follows `/Prev` and `/XRefStm` (at most 64 sections, each once). It charges, in units:

- **each cross-reference stream:** its unpacked bytes (it must be unpacked anyway to find the entries);
- **each object stream named by a newest type-2 entry** whose own place is a newest type-1 entry: its unpacked bytes. A stream named by no entry, or whose place is missing or free, costs nothing, as qpdf never unpacks it;
- **times the stream's weight:** 1 with no predictor; with `/Predictor` 10 to 15 (PNG) 6; with `/Predictor` 2 (TIFF) 12 at 8 bits a component or more, 32 under 8 bits (from the predictor table: 5.4, 10.6 and 28.2, rounded up). LZW, ASCII85 and ASCIIHex are counted with the re-pack count's counters at its weights (ASCII85 3); RunLength by its own count of output. A filter qpdf does not unpack for object streams (DCT, JPX, JBIG2, CCITT, Crypt with an unknown name) costs its packed size; the build pins with a test that qpdf refuses to read objects from such a stream (task 3.2);
- **plus 1,024 units a stream**, for qpdf's own work per stream (B1: about 22 µs a stream).

Each stream is charged at most once per walk, by its object number and generation, however many entries name it.

**Bound first.** A stream's bound is its packed length times 1,032 (deflate's largest ratio; LZW 4,096, ASCII85 4, ASCIIHex ½, as in `repack.ts`) times its weight, plus 1,024. If the sum of every stream's bound fits the budget, nothing is unpacked. Otherwise streams are unpacked largest bound first, and the count stops with `'over'` as soon as what it has counted passes the budget, or with `'within'` as soon as what it has counted plus the bounds left fit. Unpacking goes through `listing-estimate.ts`'s `unpack` (the browser's decompressor, a few KiB at a time, nothing kept), so the count's own time is at most about one budget of unpacking.

A data error part-way charges what was unpacked plus the bound of the packed bytes not yet accepted, as the re-pack count does.

### 3. The budget: 32 MiB + 16 × the file's size per opening

Per opening of the visitor's bytes, the count may reach **32 MiB + 16 × the file's size** in units. Past it, the reading's outcome is unsupported, too large inside to check (TreeState `'packed'`), with the existing too-many-parts words and no Repair link, and qpdf is never asked to open the file.

- The base covers small genuine files: at 9 ms a MiB, 32 MiB is about 0.3 s an opening in Node.
- The growth, 16, is above the most packed ordinary shape found (12.2, the 120,000-page file's packed copy, whose count is about 18 MiB against a budget of about 51 MiB). The 585,000-dictionary file counts about 42 MiB (its cross-reference data times 6, plus its object streams) against about 104 MiB.
- At the bound, one opening costs about 0.3 s + 0.15 s per MB of file in Node (16 units a byte at about 9 ms a MiB). A5 counts about 128 MiB in its first stream against 115 MiB and is turned away; X2 the same in its newest section; E3 counts 2 GiB of units against 33 MiB.

The stop rules (decision 9) bound the choice: no ordinary file may be turned away or come within 25% of its budget, and no crafted shape at its budget may pass the time ceiling.

### 4. Doubt is read as qpdf reads it

**In the cross-reference chain.** This qpdf build rebuilds no table: when it cannot read a section, it fails at once, having unpacked at most the sections it read before. So the walk accepts what qpdf's reader accepts (whitespace, comments and line ends between tokens, `xref` tables with short or long line ends, subsections of zero entries, a `/Prev` to a section already read counted once, a hybrid file's `/XRefStm`, cross-reference streams with a PNG predictor, `/W` widths of 0 to 8, a missing `/Index`), checked on the fixtures, the real forms, their packed copies and Repair PDF's 36 damaged kinds (task 3.2). Where it still cannot read the chain:

- the reading's outcome is damaged, with the Repair link, as qpdf gives for a chain it cannot read, and qpdf is not asked;
- Repair PDF goes its own way for a file qpdf cannot read (its pre-pass and pdf-lib's reader, entry 34), and counts again the bytes its pre-pass hands to qpdf before qpdf opens them;
- the stop rule: on every file in the test set, every real form and every damaged kind, the outcome is the one `main` gives. A file `main` reads as ready that the walk cannot read stops the build (a hard stop).

A crafted file whose chain qpdf reads but the walk does not is called damaged (a departure, decision 11).

**In a stream.** A stream whose stated `/Length` is not a direct whole number, or is not followed by `endstream`, is charged from its data's start to the next `endstream` keyword, as qpdf recovers a length, or to the file's end when there is none, at its bound (packed length times 1,032 times its weight). A stream whose dictionary does not read, or whose filter or parameters are not plain names and dictionaries, is charged its bound with the largest weight (32). A stream inside another's data is charged like any other: overlapping data is not refused here (the re-pack count's `overlapProblem` judges the listing later).

### 5. Encrypted files

Cross-reference streams are never encrypted, so they are counted first, as for any file. If what they leave for object streams can be judged on bounds alone, nothing more is done. Otherwise:

- The reading's own qpdf instance is asked `--json=2 --json-key=encrypt --show-encryption-key`, with the visitor's password if one is given (a password only through `passwordArgsFor`, as every call does). It opens the file and reads the cross-reference chain, already counted, and unpacks no object stream (24 ms on A5). Of its answer only `encrypt.encrypted`, `encrypt.parameters.method`, `streammethod`, `V`, `R`, `bits` and `key` are read; `recovereduserpassword` and everything else are never read. The call costs one opening of the allowance (decision 6).
- If the call fails (a password is needed or wrong, or the handler is not `/Standard`), the count ends with the cross-reference streams only: qpdf cannot open the file's objects either, so it unpacks no object stream, and the reading goes on to `--show-npages` as on `main`, which gives the password or unsupported outcome. The build pins this with tests on `password.pdf`, a wrong password, and a file with a certificate handler (task 3.3).
- With the key, each object stream is decrypted in our code before it is unpacked: RC4 (V 1 to 4) with the per-object MD5 key; AES-128 (V 4, AESV2) with the per-object key and `sAlT`; AES-256 (V 5, AESV3) with the file key. MD5 and RC4 are short functions in `opening.ts`. AES-CBC is a new `'always'` tools key, `decryptAesCbc(key, iv, data)`, which the tool worker fills with Web Crypto (`crypto.subtle`), fetching nothing; Node tests fill it with `node:crypto`. A stream whose padding or length does not decrypt is charged its bound. `/StmF /Identity` and `streammethod` `none` count as not encrypted.
- The key lives in one local variable of the count, never in a message, state, error or log, and is let go when the count ends; a scanner test refuses `recovereduserpassword` anywhere under `src/` and checks the key is never passed to anything but the decryption steps (task 3.6).

Alternative considered: deriving the key from the password in our own code (SHA-256, SHA-384, SHA-512 and AES for R 6, MD5 and RC4 for R 2 to 4). It avoids the qpdf call but adds about 1.5 KB of code that must match qpdf's password rules exactly. qpdf's own answer is exact and costs 24 ms.

### 6. Openings are bounded across a reading and a job

Each later call on the visitor's bytes unpacks the same streams again. Let W be the file's count and B its budget.

- **A reading** may spend 4 B in all. `--show-npages`, the encryption call and the listing each spend W. The re-pack count's raw reads (`readRawHere`, up to 64 calls, entry 68) each spend W; when the next would pass 4 B, no more raw reads are made and every stream not yet read counts as past, as the re-pack count already judges an unread stream: the file is turned away as too many parts. For a file with W = 0 (no cross-reference or object streams, such as the 110 MB file) nothing changes.
- **A job** relies on its reading, as the filter check's jobs do, when it opens the visitor's bytes at most 4 times. The build lists every engine's calls on the visitor's bytes with a capture test (task 3.5). Engines that open them more than 4 times count the file again at job start (one walk, the same rules) and may spend 8 B: Compress PDF and Compress to a target size for certain (their listing, raw batches of 200 ids, the `--recompress-flate` count's raw reads, and their writes), and Repair PDF if the capture finds it. When the next batch would pass the allowance, Compress PDF and Compress to a target size fetch no more batches, keep the remaining pictures as they were, and give the existing kept note ("Some parts of this file were left as they were, because compressing them again would take too long."); their final write is always allowed, as one opening is held back for it. Repair PDF, if counted, stops its sweep as it does past its listing cap (entry 67).
- A job that writes a file and opens its own output again (`checkWritten`, the output's re-read) is not counted: the output was written by qpdf from our plain copy or with object streams qpdf generated, so its count is bounded by the output caps already in place.

### 7. Where the code lives, and what it loads

- `src/engines/opening.ts`: the walk, the charges, the bound-first order, MD5, RC4 and the decryption steps. It imports `listing-estimate.ts` (the section and object readers, `unpack`, now exported where they are not) and `repack.ts`'s counters, which `inspect.ts` already imports. It is imported by `inspect.ts` and by the counted jobs, so it is inlined into `inspect-*.js` while it has the one importer at build time; if a job's import makes it split into its own file, the build records the file and its `loadedLater` entry (no request list may change, a stop rule).
- `listing-estimate.ts` behaves exactly as before: its exports grow, nothing else.
- `src/engines/types.ts` gains `decryptAesCbc` on `EngineTools`; `src/workers/libraries.ts` lists it with `inflateStream` as `'always'`, fetching nothing; `tool.worker.ts` fills it with `crypto.subtle.importKey` and `decrypt` (AES-CBC). Lint refuses `crypto` in engines, as it refuses `DecompressionStream`.
- No qpdf instance is started: the count runs in our code, and the encryption call uses the reading's own instance (or, in a counted job, the instance that job already starts first).

### 8. Guards

- A capture test over every reading engine and every counted job, on every fixture and crafted shape: the first qpdf call on the visitor's bytes comes after the count, and none comes after `'over'`.
- A capture test listing every engine's qpdf calls on the visitor's bytes in a job, which fails if a job opens them more than 4 times without counting (so a later change that adds openings must count them).
- `check:worker`: `opening.ts`'s marker sentence is in `inspect-*.js` only; no `opening-*.js`; no engine file holds `crypto.subtle`.
- A scanner test: `recovereduserpassword` appears nowhere under `src/`; `--show-encryption-key` appears only in `opening.ts`; the existing guards forbidding `--show-encryption` in Protect, Remove a password and the shared rewrite steps pass unchanged (they test those files and the job's arguments, which never carry it).
- Each guard has a positive control.

### 9. Ordinary files, timed tests and stop rules

**Ordinary files.** Every tool reads every fixture, the five real forms, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file and qpdf's packed copies of `pages-500.pdf`, W-4 and SF 2809 with the outcome and page count `main` gives; every engine on every fixture gives `main`'s output (trailer `/ID` aside, `Date.now` fixed). Each file's count and budget are recorded.

**Timed tests**, each in its own `tests/unit/opening-timed-*.test.ts`, in the `timed` Vitest project (one file at a time), each failing first against `main`:

- A5, X2, E3, A6 and a 1-bit TIFF object stream at exactly its budget: the reading is turned away (or, at the budget, ready) within 1.5 × a same-run reference plus 0.2 s, the reference being the count alone timed on the same bytes plus `--show-npages` on an ordinary file of the same size; each under an absolute ceiling of 3 s in Node;
- B1 and P1: the reading's time within 1.5 × `main`'s same-run time plus the count's own reference (the count adds no more than its walk), under 10 s;
- Compress PDF on a crafted file within the budget whose count is near B, with 2,000 candidate pictures: its job stops fetching batches at 8 B and ends within a same-run bound under 30 s, with the kept note;
- an encrypted A5 (AES-256 and RC4), with and without the password: turned away with the password within the same bound as A5; without it, the password outcome, as on `main`, in under 1 s.

**Stop rules (stop and decide, recorded under Build decisions):**

- any ordinary file above turned away, given another outcome, or counting more than 75% of its budget (a hard stop: the budget may be raised, never an ordinary file refused);
- any file `main` reads as ready that the walk cannot read (a hard stop, decision 4);
- any crafted shape at its budget whose single opening takes more than 0.6 s + 0.3 s per MB of file in Node (about twice the estimate of decision 3): the weights or the budget move, within the first rule, else the change goes back to planning;
- the count adding more than 50 ms to the reading of a fixture, a real form, the 110 MB file or the 120,000-page file, or more than 15% to the 585,000-dictionary file (then the passes merge, decision 1);
- any engine output changing on a fixture;
- any page's request list changing, or a new built file, or a new qpdf instance;
- `inspect-*.js` growing more than 7 KB gzip.

**Recorded, not a stop:** B1 and P1 staying ready with their times (linear in the file, as genuine object-dense files are); the count's own time on each shape; the unit suite's time.

### 10. Requests and privacy

No request list changes: the decompressor and Web Crypto are the browser's own, the code is inside `inspect-*.js`, which every PDF page fetches after any pick, and no new qpdf instance starts. The uniform-requests and no-upload tests run on every PDF tool page with A5, the encrypted A5 and an ordinary file. The file key never leaves the tool worker; the Privacy draft is unchanged, as it already says passwords are used only in the page and its workers (the key is derived from the password inside qpdf and handled the same way).

### 11. Departures from `SPEC.md`

- **"There is no fixed size limit"** ("Privacy, limits and security"): a file whose packed object and cross-reference streams pass 32 MiB + 16 × its size of unpacking work is turned away. It is a limit on work against crafted files, not on file size, as the owner accepted for WebP and TIFF (30 Nov), Extract images (1 Dec), item pictures (6 Dec), Sign PDF (8 and 9 Dec) and the listing cap (7 Dec).
- **"Too large" row** ("States every tool handles": "The limit, the file's size, and what to try"): the too-many-parts words give no limit or size, as the owner accepted on 7 Dec 2026 for the listing.
- **"Damaged file" row:** a crafted file whose cross-reference chain qpdf would read but our walk does not is called damaged (decision 4); no file in the test set is.
- **Compress PDF** (`SPEC.md` catalogue: pictures scaled down): past the job's opening allowance, remaining pictures are kept as they were, with the kept note, as entry 70 does past its work budget.

All are the agent's calls under "The agent decides and ships" (11 Dec 2026).

## Risks / Trade-offs

- **Our walk and qpdf's reader disagree.** Mitigated by reading the chain as qpdf does, the hard stop on every known file, and a fixed outcome (damaged) where they still disagree. A crafted disagreement can only make us refuse, never let qpdf unpack more than counted, because every stream qpdf could reach is reached through the chain we read.
- **Our count stops short of what qpdf unpacks.** qpdf might unpack a stream the walk does not charge (an object stream named only through an `/Extends` chain or reached by a superseded entry). The build checks this by instrumenting the measurement: on every crafted shape, qpdf's own unpacked total for one opening (from timing against the count) is never more than the count (task 3.4); C1 and C2 showed `/Extends` costs nothing.
- **More code after every pick** (estimated 4 to 6 KB gzip on every PDF page).
- **Object-dense files stay slow** (B1, P1): bounded in line with their size, as genuine files of that shape are.

## Threats considered

- Many large object streams (A5), chained cross-reference streams (X2), predictors (E3), large single streams (A6), streams named by many entries (D3), overlapping objects (D1, D2), `/Extends` chains and loops (C1, C2), lying `/N` (D4), many small streams (B1) and objects (P1, P2), encrypted copies of A5, lengths that lie, padding that does not decrypt, a cross-reference chain of more than 64 sections, a `/Prev` loop, and a key that is never let go (the scanner and the test that no message carries it).

## Migration Plan

None: the count is added in front of the first qpdf call; removing it restores `main`.

## Open Questions

None. Every choice above is the agent's under "The agent decides and ships".

## Left for later

- One unpacking pass shared by the early estimate and the opening count, if the stop rule does not already force it.
- Counting jobs that open the visitor's bytes 4 times or fewer, if a later change adds openings (the capture guard will say so).
- The listing's own time on object-dense files (P1, B1), which is qpdf's parsing, not unpacking.

## Build decisions

None yet.
