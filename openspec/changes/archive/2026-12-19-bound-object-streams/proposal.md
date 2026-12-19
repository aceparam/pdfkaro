# Proposal

## Why

`bound-stream-unpacking` (CLAUDE.md entry 68) left one way for a small file to make qpdf work without bound, and it is the last item blocking launch: **qpdf unpacks a file's cross-reference streams and object streams every time it opens the file**, before any of our counts run. Every PDF tool opens the visitor's file with qpdf at reading (`--show-npages`, the listing, up to 64 raw reads), and every job opens it again (`plainCopy`, the rewrites, Compress PDF's batches). Our filter check (entry 66), re-pack count (entry 68) and packing bounds (entries 69 to 71) all judge the listing, which qpdf can only write after it has unpacked every object stream.

Measured on `main`'s code in Node 22 (design, Context), one opening each:

| Crafted file | Size | Reading on `main` | One job opening (`plainCopy`) |
| --- | --- | --- | --- |
| 40 object streams of 128 MiB of zeros each | 5.2 MB | 11.2 s, ready | 10.4 s |
| 40 cross-reference streams of 128 MiB each, chained by `/Prev` | 5.2 MB | 21.2 s, ready | 10.5 s |
| one object stream of 64 MiB behind a 1-bit TIFF predictor | 66 KB | 7.9 s, then damaged | 7.7 s |
| one object stream of 128 MiB | 131 KB | 0.6 s, ready | 0.4 s, 328 MB |
| 100,000 small object streams | 15.1 MB | 4.7 s, ready | 2.3 s |
| one dictionary of a repeated key, 4 MiB unpacked | 6.6 KB | 5.0 s | 6.0 s |
| `/Encrypt` inside a 256 MiB object stream | 262 KB | 21.8 s (`--show-npages` 31.4 s) | |

So a 5 MB file holds a PDF tool on "Getting ready" for over 20 s in Node (a phone is three to four times slower), and each job opening adds about 2 s per MB of file. The time grows with the file's packed size times deflate's ratio (up to about 1,032), times up to 28 for a 1-bit predictor; memory stays bounded, as qpdf lets each stream go once read.

What qpdf parses matters as much as what it unpacks: a repeated dictionary key costs about 6.5 µs, against about 2 to 4 ns a byte for unpacking. The densest ordinary file, the 120,000-page file packed by qpdf, costs about 1.7 s per MB for one opening, and it must still be read.

This keeps `SPEC.md` "Definition of done, Each tool" ("Progress is visible and Cancel works", "Handles a damaged file and a protected file with clear messages") true on crafted files, and follows "Privacy, limits and security". It is a shared fix, not a tool, so it has no catalogue position.

## What Changes

- **A walk moved, with no change in behaviour (task 0.1).** The cross-reference chain reader moves out of `listing-estimate.ts` into `src/engines/xref.ts`: one walk that reads what qpdf reads, with qpdf's precedence. The early estimate keeps its own refusals and gives the same answers.
- **An opening count before qpdf opens a file** (`src/engines/opening.ts`, a pure count with no qpdf and no password, built into `inspect-*.js`). It runs before the first qpdf call that opens the visitor's bytes, at every reading and at the start of every job. It charges, in units of about a nanosecond of qpdf's work in Node:
  - every cross-reference stream: 16 a byte unpacked, times a predictor weight (PNG 6, TIFF 12, TIFF under 8 bits 32), plus 200 an entry, free ones included, with at most 1,048,576 + the file's size ÷ 2 entries in all;
  - every object stream qpdf can unpack: the same per byte, plus 400 a token, 600 more a dictionary key, 10,500 more a repeated key (7,000 as first proposed; design Build decision 49), and 1,000 an object, counted by a small tokenizer on each unpacked piece;
  - 20,000 a stream.

  Filter chains of two unpacking steps and predictor rows past 4 MiB are over at once. A stream that fails part-way is charged the bound of what it did not accept, unless junk after a clean zlib end is proven by a clean close (fail closed).
- **The budget: 134,217,728 units + 2,560 units per byte of file, per opening.** Past it, the file is turned away with the existing too-many-parts words (no Repair link), and qpdf never opens it.
  - The densest ordinary file, the 120,000-page file packed by qpdf, uses 66% of its budget.
  - Every crafted shape the review found is turned away: dense arrays, repeated keys, large and many object streams, chained cross-reference streams, filter chains, predictors and many entries.
  - At its bound, a crafted file costs qpdf at most about 0.13 s + 2.6 s per MB for one opening in Node, about what the densest ordinary file costs.
- **The chain is read as qpdf reads it, with tiered doubt.** Sections are read newest first; within a section the first entry wins; a classic table comes before its `/XRefStm`. Every place any section gives for an object stream is charged. Where the walk cannot read the chain, a scan of the raw bytes everywhere counts every stream that could be a cross-reference or object stream, ciphertext with no key at its bound. When those fit, qpdf decides as today.
- **`/Encrypt` or `/ID` inside an object stream** is turned away as too many parts before any qpdf call. ISO 32000 forbids it, and qpdf unpacks that stream before it checks the password: 31 s on a 262 KB file.
- **Encrypted files are counted too.**
  - Cross-reference streams are counted first.
  - Per-stream `/Crypt` filters are read as qpdf reads them.
  - When bounds cannot settle the file, one call, through one shared helper `countOpening` in `inspect.ts`, on a qpdf instance the reading or job already starts (`--json=2 --json-key=encrypt --show-encryption-key`) gives the method and key, read by one shared narrow reader that never reads `recovereduserpassword`.
  - Each object stream is decrypted in turn: RC4 and MD5 in our code, AES-CBC through a new `'always'` tools key backed by Web Crypto with a non-extractable key.
  - A missing or wrong password, or no Web Crypto, falls back as the design says.
- **Openings are bounded.** One `OpeningAllowance` per reading or job, passed as a parameter. Every qpdf call that opens the visitor's bytes spends the file's count from it, including Flatten PDF's, Fill a form's and Repair PDF's openings at reading.
  - A reading may spend 4 budgets, a job 8.
  - Every job counts at its start and never relies on its reading; one past its budget stops with the existing `output-limit` failure (Repair PDF as too damaged). PDF to JPG and PNG and PDF to text pass their job's allowance to `readPdf`, so they count once.
  - The key call can now run in Protect's and Remove a password's jobs on large protected files, a named departure guarded so no write carries it.
  - Compress PDF and Compress to a target size keep remaining pictures as they were past their allowance, with the existing kept note.
  - Repair PDF's job takes its pdf-lib route when the chain cannot be read and a stream there is too large.
- **Guards:**
  - a capture of every opening in every engine's reading and job;
  - behavioural tests that the key and recovered password reach no outcome, error, message or console;
  - scanner tests, lint on every spelling of `crypto`, and `check:worker` rules.
- **Timed tests** on every crafted shape, failing first against `main`, judged against a same-run reference, with ceilings, in the `timed` Vitest project.
- **No page words change.**

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: every PDF tool counts the work qpdf would do on a file's cross-reference and object streams before qpdf opens it, and bounds how often a reading or a job opens it.
- `compress-pdf`: the job counts the file and keeps the remaining pictures as they were past its allowance.
- `compress-to-target`: the same, for its plan's raw reads and its writes.
- `repair-pdf`: the job counts the file first and chooses its route by the answer.

## Impact

- **Code:**
  - New: `src/engines/xref.ts` (moved walk), `src/engines/opening.ts`, `src/engines/encrypt-json.ts`.
  - `src/engines/listing-estimate.ts` (uses `xref.ts`, same answers).
  - `src/engines/inspect.ts` (count, key call, allowance).
  - `src/engines/repack.ts` and `src/engines/qpdf-dicts.ts` (raw reads spend the allowance).
  - `src/engines/types.ts`, `src/workers/libraries.ts` and `src/workers/tool.worker.ts` (`decryptAesCbc`).
  - Every engine that opens the visitor's bytes in its job or reading: the count at job start and spending the allowance, with Compress PDF, Compress to a target size, Repair PDF, Flatten PDF and Fill a form named.
  - Unlock and Protect, if the narrow reader changes nothing for them.
  - `eslint.config.js`, `scripts/check-worker.mjs`, `vitest.config.ts`.
  - Tests: new `xref.test.ts`, `opening.test.ts`, `opening-timed-*.test.ts`, the capture guard, the key tests; updated inspect, compress and repair tests.
- **Tools:** every tool that reads PDFs (published and held). No tool's outcome changes on an ordinary file, protected ones included.
- **Where files are processed:** in the browser, in the tool worker. The site files fetched after a pick do not change on any page, and a reading starts the same qpdf instances as today. The decompressor and Web Crypto are the browser's own, and the code is built into `inspect-*.js`.
- **Page weight:** `inspect-*.js` grows, estimated 5 to 7 KB gzip, fetched after every pick on every PDF tool page. Pages before a pick are unchanged. No built file is added.

## Out of scope

- PDF.js reading object streams for thumbnails and the picture and text jobs: bounded by the thumbnail cap's reading units (entry 48).
- pdf-lib reading object streams in Repair PDF: bounded by Repair's own guards (entry 34).
- `bound-jpeg-scans`, `bound-own-pruning`, `bound-raw-read-copy` (not launch blockers, entry 68).
- qpdf's own handling of a file once opened; this change only decides whether it is opened.

## Owner decisions and open questions

- No Open decision in `SPEC.md` is touched.
- Every choice is the agent's under "The agent decides and ships" (11 Dec 2026), or the coordinator's at stage 1 where the design marks it DECIDED. They are recorded in the design: the units and budget, tiered doubt, turning away encryption values in object streams, counting encrypted files with qpdf's file key, the opening allowances, and the departures from `SPEC.md` and earlier decisions (design decision 11). No question is left for the owner.
