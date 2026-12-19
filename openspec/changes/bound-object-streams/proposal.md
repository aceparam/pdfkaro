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

So a 5 MB file holds a PDF tool on "Getting ready" for over 20 s in Node (a phone is three to four times slower), and each job opening adds about 2 s per MB of file. The time grows with the file's packed size times deflate's ratio (up to about 1,032), times up to 28 for a 1-bit predictor; memory stays bounded, as qpdf lets each stream go once read.

Ordinary files are far from this: unpacked object-stream and cross-reference data is at most 1.47 times the file's size in the test set and the five real forms, and 12.2 times in the most packed file we could make (qpdf's own object streams over the 120,000-page file).

This keeps `SPEC.md` "Definition of done, Each tool" ("Progress is visible and Cancel works", "Handles a damaged file and a protected file with clear messages") true on crafted files, and follows "Privacy, limits and security". It is a shared fix, not a tool, so it has no catalogue position.

## What Changes

- **An opening count before qpdf sees a file** (`src/engines/opening.ts`, built into the shared reading file `inspect-*.js`). Every PDF tool's reading runs it on the visitor's bytes before its first qpdf call on them. It walks the cross-reference chain as qpdf reads it (the last `startxref`, `/Prev`, `/XRefStm`), and charges every cross-reference stream and every object stream that a newest entry names:
  - unpacked bytes, through the browser's decompressor (the existing `inflateStream` key, which fetches nothing) and the re-pack count's counters for LZW, ASCII85 and ASCIIHex;
  - times a predictor weight measured per kind (PNG 6, TIFF of 8 bits or more 12, TIFF under 8 bits 32);
  - plus 1 KiB a stream.

  A stream whose packed size times 1,032 times its weight cannot pass what is left is charged that bound without being unpacked; the largest are unpacked first, and the count stops as soon as it passes the budget.
- **The budget: 32 MiB + 16 × the file's size per opening.** Past it, the file is turned away with the existing too-many-parts words (TreeState `'packed'`, no Repair link), before qpdf opens it. The most packed ordinary shape found (12.2) passes with room.
- **Doubt in the walk is read as qpdf reads it.** This qpdf build rebuilds no cross-reference table, so a cross-reference chain it cannot read fails at once with no stream unpacked. The walk is written to accept what qpdf accepts on the test set, the real forms and Repair PDF's damaged kinds; where it still cannot read the chain, the reading's outcome is damaged with the Repair link, as qpdf would give, without asking qpdf. A stream whose length, filter or data is in doubt is charged its bound.
- **Encrypted files are counted too.** Cross-reference streams are never encrypted and are counted first. Then one call on the reading's own qpdf, `--json=2 --json-key=encrypt --show-encryption-key` with the visitor's password (measured at 24 ms on the 5 MB crafted file: it unpacks no object stream), gives the method and file key; our own code decrypts each object stream (RC4 and MD5 in our code, AES-CBC through a new `'always'` tools key backed by the browser's Web Crypto, which fetches nothing) and counts it. The key stays in the tool worker and is let go after the count; qpdf's `recovereduserpassword` is never read. A wrong or missing password, or a handler qpdf cannot open, leaves the count at the cross-reference streams, because qpdf then unpacks no object stream either.
- **Openings are bounded across a reading and a job.** Each later qpdf call on the visitor's bytes costs the file's count again. A reading may spend 4 budgets in all; past that its re-pack raw reads stop and the file is judged as the re-pack count judges an unread stream (`'packed'`). Engines whose job opens the visitor's bytes more than 4 times (Compress PDF and Compress to a target size for certain; others found by the build) count the file again at job start and may spend 8 budgets; past that Compress PDF and Compress to a target size stop fetching picture batches and keep the rest as they were, with the existing kept note.
- **Guards:** a capture test that no qpdf call on a visitor's bytes is made before the count in any reading or counted job; lint and `check:worker` keep the count and the crypto steps inside `inspect-*.js` and refuse Web Crypto used directly in engines; a scanner test that `recovereduserpassword` and the key are never put in a message, error or log.
- **Timed tests** on the crafted shapes, failing first against `main`, judged against a same-run reference, with absolute ceilings in the `timed` Vitest project.
- **No page words change.** The too-many-parts and damaged words exist already.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: every PDF tool counts the object streams and cross-reference streams qpdf would unpack when it opens a file, before qpdf opens it, and bounds how often a reading or a job opens it.
- `compress-pdf`: the job counts its openings of the visitor's file and keeps the remaining pictures as they were past its allowance.
- `compress-to-target`: the same, for its plan's raw reads and its writes.

## Impact

- **Code:**
  - New: `src/engines/opening.ts` (the walk, the count, the decryption steps).
  - `src/engines/listing-estimate.ts`: readers it already has exported for the walk (no behaviour change).
  - `src/engines/inspect.ts` (`readPdf`): the count before the first qpdf call; the opening allowance passed to the re-pack raw reads.
  - `src/engines/repack.ts` and `src/engines/qpdf-dicts.ts` (`readRawHere`): stop on the allowance.
  - `src/engines/types.ts`, `src/workers/libraries.ts`, `src/workers/tool.worker.ts`: the `'always'` key for AES-CBC.
  - `src/engines/tools/compress-pdf.ts`, `compress-to-target.ts`, and any engine the build finds opening the visitor's bytes more than 4 times.
  - `eslint.config.js`, `scripts/check-worker.mjs`, `vitest.config.ts` (the `timed` project).
  - Tests: new `opening.test.ts`, `opening-timed-*.test.ts`, the capture guard; updated inspect and compress tests.
- **Tools:** every tool that reads PDFs (published and held). No tool's outcome changes on an ordinary file.
- **Where files are processed:** in the browser, in the tool worker. No network request is added and no page's request list changes: the decompressor and Web Crypto are the browser's own, and the code is built into `inspect-*.js`, which every PDF page already fetches after a pick. No new qpdf instance is started.
- **Page weight:** `inspect-*.js` grows, estimated 4 to 6 KB gzip, fetched after every pick on every PDF tool page. Pages before a pick are unchanged. No built file is added.

## Out of scope

- PDF.js reading object streams for thumbnails and the picture and text jobs: bounded by the thumbnail cap's reading units (entry 48).
- pdf-lib reading object streams in Repair PDF: bounded by Repair's own guards (entry 34).
- `bound-jpeg-scans`, `bound-own-pruning`, `bound-raw-read-copy` (not launch blockers, entry 68).
- qpdf's own handling of a file once opened; this change only decides whether it is opened.

## Owner decisions and open questions

- No Open decision in `SPEC.md` is touched.
- Every choice is the agent's under "The agent decides and ships" (11 Dec 2026), recorded in the design: the budget and weights, reading doubt in the chain as damaged, counting encrypted files with qpdf's file key, the opening allowances, and the departures from `SPEC.md` (a work limit against "There is no fixed size limit"; the too-many-parts words with no limit or size, as the owner accepted on 7 Dec 2026). No question is left for the owner.
