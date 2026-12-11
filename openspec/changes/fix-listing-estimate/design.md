# Design

## Context

See `proposal.md` for why. What the code does today:

- `readPdf` in `src/engines/inspect.ts` is every PDF tool's reading step. On one qpdf instance it calls `--show-npages` (memory held to `maxListingGrowth`, 384 MiB), then `listBounded`, which runs `listDictionaries`: `--json=2 --json-key=qpdf --json-stream-data=none` into `/dicts.json`, a file in qpdf's memory capped at `maxDictionaryJson` (64 MiB). A refused write, or a file past the limit, gives `'over'`, which `readPdf` turns into `unsupported`, `too-many-parts`. PDF to JPG and PNG and PDF to text run `readPdf` in their jobs too.
- Repair PDF calls `listBounded` in `qpdfReads` (after a clean `qpdf --check`, and after a check refused its memory) and on its result (after the final `--check`). `'over'` there is `RepairFailed` or `OutputLimit`.
- qpdf 12.2's JSON writer is the cost: about 150 ns a byte. qpdf already stops at the first refused write (9,893 of 9,900 ms is spent writing), so nothing is gained inside qpdf.
- Engines get libraries only through `tools`; a key marked `'always'` in `src/workers/libraries.ts` (`canvas`, `decodePicture`) runs inside the worker and fetches nothing. Lint keeps engines off page and network globals and off the browser's picture decoders.
- `inspect-*.js` (2,697 B gzip on `main`) holds `inspect.ts`, `qpdf-dicts.ts` and `page-tree.ts`; it is fetched after every pick on every PDF tool page.

## Measurements

Node 22.23, the site's qpdf 12.2 WebAssembly build, planning runs (the build repeats them as tests and records them under "As built"):

| What | Figure |
| --- | --- |
| `compress-json-bomb.pdf`: size, listing | 140,759 B; 70,428,375 B (`maxDictionaryJson` is 67,108,864) |
| Its listing to `'over'` through `listBounded` | 10–11 s (Node), 3.9 s (Chromium, entry 59) |
| Its `--show-npages` | 68 ms |
| Its object streams | 51, all `/FlateDecode` alone, behind one xref stream (`/Predictor 12`, `/W [1 3 1]`, 5,059 entries, one section) |
| Unpacking all 51 and a naive byte scan, browser decompressor (`DecompressionStream`, Node), 4 KiB pieces | 70,119,268 bytes unpacked, 70,005,036 bytes inside parentheses, 308 ms (1 KiB pieces 442 ms) |
| The same with fflate's streaming `Inflate`, 1 KiB pieces | 523 ms |
| String bytes the bound counts (earlier investigation) | 70,000,034, above the limit by 4.3% |
| 4.4 MB file of 585,000 small dictionaries in object streams (the worst listing under the cap) | 5,851 object streams, 21,158,762 bytes unpacked, no strings: 640 ms with the browser decompressor, 436 ms with fflate (the per-stream cost of the stream object dominates); its reading today is about 6.2 s |
| `qpdf --show-xref` (rejected, decision 2) | 96–127 ms on the bomb, but 2.1 s on the 120,000-page file and 8.7 s on the 585,000-dictionary file (qpdf prints every entry through the per-byte output capture) |
| 120,000-page file, `pages-500.pdf`, `multilingual.pdf`, the 110 MB file | classic table and no object streams; xref stream with 2 objects in object streams; classic table; 8 objects in object streams |

What qpdf 12.2's listing writes for strings (measured with hand-made files, the reason for decision 5):

- An unreferenced object that the cross-reference places in an object stream is listed; an object present in the stream's data but marked free in the cross-reference is not.
- An unmarked string is `"u:…"` when it reads as PDFDocEncoding, each byte one character of at least one UTF-8 byte (JSON escapes are longer), and `"b:…"` (two hex digits a byte) otherwise: at least one byte for each decoded byte either way.
- A string starting with `FE FF` or `FF FE` is read as UTF-16 and written as UTF-8: each code unit outside the surrogate range and each valid surrogate pair gives at least one byte, but **unpaired surrogates are dropped** (`<FEFF` followed by fifty `D83D` units `>` lists as `"u:"`). So "half the length" is not a lower bound for marked strings; the bound counts units instead (60 random UTF-16 strings in both byte orders, every one at or above the unit count).
- A string starting with `EF BB BF` is written in ways not yet pinned down (invalid sequences become replacement characters or the whole string is read as PDFDocEncoding), so it counts nothing.
- A literal `\` before a line end gives nothing, CR LF inside a literal gives one LF, an odd hex digit is padded.

## Goals / Non-Goals

**Goals:**

- A lower bound on qpdf's listing that is sure, so `'over'` from the estimate is always `'over'` from qpdf (the owner's one accepted exception aside).
- `compress-json-bomb.pdf` turned away in well under a second on every PDF tool.
- No library, built file or request added; ordinary files' outcomes and outputs unchanged; their reading time barely changed.

**Non-Goals:**

- Catching every crafted shape: anything uncertain runs today's listing, which is already bounded (cap and memory) and only slow.
- An estimate of uncompressed objects: their strings cannot make the listing larger than about the file itself.
- Changing the cap, the memory bound, the outcomes' words, Repair's check, or job-time listings that are not `listBounded`.

## Decisions

### 1. Where it runs: inside `listBounded`, only after a clean qpdf read

`listBounded(qpdf, passwordArgs, limit, early?)` gains an optional `early: { file: Uint8Array; start: InflateStart }` and becomes async. When `early` is given and `passwordArgs` is empty, it runs `estimateListing(early.file, limit, early.start)` first; `'over'` from it is returned as `'over'` with no qpdf call; anything else falls through to `listDictionaries` unchanged.

**Every failure of the estimate is no answer** (stage 1, architect and security): `listBounded` wraps the call; an error for which `outOfMemoryHere` is true is thrown on, as `listDictionaries` throws it; any other error (a `ReferenceError` from a browser with no `DecompressionStream`, a start that throws, a write or read that rejects, a bug) is no answer, and the listing runs as today. The estimate itself catches nothing. A caller with no `inflateStream` in its tools (a test that builds its own tools, or an engine that was given none) passes no `early`, so no estimate is made. Callers pass `early` only when the qpdf call just before it on that qpdf printed nothing but its own answer:

- `readPdf`: after `--show-npages` finished, when `printed` holds only the digits line (no warning, so qpdf read the cross-reference as written and did not rebuild it; a rebuilt table can place objects differently from the file's own sections) and no password was given.
- Repair PDF `qpdfReads`: the listing after a clean check (`onlyCheckLines`, exit 0) gets `early`; the listing after a check refused its memory does not.
- Repair PDF's final listing of the result gets no `early` (stage 1, architect): the result is qpdf's own output after `--check`, a crafted listing cannot arise there from what the reading let through, and it saves measuring a second path.

**The new await in `readPdf`** is one more `await` in a function that already awaits (`qpdfFrom`); worker-core's tickets and its one reading at a time judge a reading by its ticket when it ends, so a reading that takes longer, or shorter, is handled as any reading is. Task 3.1 confirms it with the existing race tests.
Alternatives: running the estimate before `--show-npages` (saves 68 ms on the bomb, but the clean-read signal is what makes our cross-reference reading safe to trust); estimating inside `listDictionaries` for every caller (its other callers read plain copies inside jobs that the reading already let through, and `readDictionaries` treats `'over'` and `'failed'` alike, so nothing would change for visitors).

### 2. Our own cross-reference reader, not `qpdf --show-xref`

`--show-xref` gives the right map but costs seconds on ordinary large files (Measurements), because qpdf prints through the per-byte output capture. The estimate reads the sections itself, strictly, and gives no answer at the first doubt:

- The file starts with `%PDF-`. The **last** `startxref` in the last 1,024 bytes is used, as qpdf uses it (stage 1, security; task 0.2 confirms it with a file holding two); after its whole number only whitespace and `%%EOF` (and whitespace) may follow; an offset at or past the end of the file gives no answer.
- Each section is a classic table (`xref`, subsections of 20-byte entries, `trailer` and its dictionary) or an xref stream (`N 0 obj`, a dictionary with `/Type /XRef`, `/Size`, `/W` of three whole numbers from 0 to 8 with the first at least 1, optional `/Index` pairs, `/Filter /FlateDecode` alone or none, `/DecodeParms` with `/Predictor` 10 to 15, `/Columns` equal to the sum of `/W`, `/Colors` 1 and `/BitsPerComponent` 8 or none, a direct whole `/Length`, `stream`, data, `endstream`).
- `/Prev` chains are followed newest first, at most 64 sections, no offset twice; an entry for an object number already seen in a newer section is ignored (the first seen wins, as qpdf inserts entries). Any `/XRefStm` (a hybrid file), any `/Encrypt` in any trailer, an entry type other than 0, 1 or 2, an object number at or past its section's `/Size`, an object number given twice in one section (overlapping subsections or `/Index` pairs), a type 2 entry for object 0 or at or past the newest trailer's `/Size`, an object number past 8,388,608 (as built, departure 10), a classic-table offset past 2^32 − 1, an in-use offset at or past the file's end or a generation past 65,535 (stage 2, departure 16), more than 65,536 subsections and `/Index` pairs across all sections (departure 17), or more than 4,194,304 entries in all gives no answer. Arrays are sized from the entries actually read, never from `/Size` or `/Index` (stage 1, security).
- A chain of classic tables only cannot place anything in an object stream, so the estimate stops there at once with no answer (the 120,000-page and multilingual files cost one tail search and one table header).
- Xref stream rows are undone one row at a time (PNG predictors with one byte a pixel), so no stream is held whole; the predictor step is a few lines in this file rather than an import of `decode.ts`, which would add `decode-*.js` (2,764 B) to every PDF page's reading. A unit test holds it to `decodeContent`'s output on every fixture's xref streams and on random rows. This is a deliberate copy of the rule in `decode.ts` (named, stage 1, architect).

### 3. The browser's own decompressor, handed through `tools`

The estimate unpacks with `DecompressionStream('deflate')`, which the worker hands to engines as a new `'always'` key under the tools contract (stage 1, architect): `inflateStream: async () => ({ start: () => new DecompressionStream('deflate') })`, like `decodePicture`, loaded (awaited) once where the estimate runs, in `readPdf`, by reading `tools.inflateStream` directly and awaiting it, as `qpdfFrom` in `qpdf.ts` does (there is no shared loading helper in `inspect.ts`, and `need` in `shrink.ts` must not be imported: it would pull `shrink.ts` into `inspect-*.js`; `check:worker` asserts `inspect-*.js` holds no shrink code). `InflateStart` (a function giving a `{ readable, writable }` pair of byte streams) is a type only, in `types.ts`. Tests pass Node's global of the same name the same way. Lint adds `DecompressionStream`, `CompressionStream`, `Response` and `Request` (both can unpack or fetch) to the globals engines may not use.

- **Why not fflate:** fflate is the site's own inflater and is synchronous, but it is not in the reading set of 19 PDF tool pages (only Fill a form, Flatten PDF, Sign PDF and, through pdf-lib, Repair PDF have it), and `pushPieces` and `Adler32` live in `zlib.ts`, its own built file on 15 of those pages. Using them adds about 6.3 KB and 2.2 KB after a pick and one or two requests per page, and changes the "with no `fflate`" request lists recorded in the Crop, Delete, Extract, Reorder, Resize and Rotate specs. The browser decompressor adds nothing to fetch. Its cost is the per-stream start (the 585,000-dictionary file: 640 ms against fflate's 436 ms), checked against decision 8's stop rule. Owner question 1.
- **Clean data only:** the browser's decompressor checks the zlib header, the Adler-32 checksum at its exact place and the end of the data, and fails on a cut or damaged stream. Any failure leaves the estimate with no answer, so a stream counts only when zlib (qpdf's own) unpacks the same bytes without error. A stream that unpacks cleanly but that qpdf would still read as damaged part-way (for example a header naming objects past the data) is the owner's accepted case. "Unpacks cleanly to its end" applies only to data read before the bound passes: once the bound passes the limit the estimate stops reading, so a bad Adler-32 or a garbage tail after that point is never seen. qpdf still lists the decoded data of such a stream (it warns on the checksum or the tail, after the count), so its listing passes the cap too and the outcomes agree (stage 2).
- **Bounded output:** packed data is written 4 KiB at a time, each write only after `writer.ready`, with reading running alongside (never "await the write, then read", which can stall on back-pressure); the next piece is written only when everything already unpacked has been read and scanned, so at most about 4 MiB (deflate's largest ratio, about 1,032 to 1) is held at once. Every unpacked byte is counted against the work budget (decision 6).
- **Stopping cleanly:** on every early stop (`'over'`, the budget, the ratio rule, a doubt, an error) the reader is cancelled and the writer aborted, with both promises handled, so no rejection is left unhandled (entry 57's lesson); a test checks for unhandled rejections on each stop and with no decompressor.
- **Browsers differ** on data after the checksum (Chromium refuses it; others may not). Any refusal is no answer, so for crafted trailing-data shapes the time to turn a file away may differ by browser; the outcome does not (the listing gives it then). The e2e runs one such shape in Chromium and Firefox (task 5.1).
- **Async:** `listBounded`, `readPdf` (already async) and Repair's `qpdfReads` become async; every caller already runs in an async engine step.

### 4. What is read in an object stream

For each object-stream number the cross-reference names (as the stream of a type 2 entry), its own entry must be type 1, generation 0, at an offset where `N 0 obj` starts, with a dictionary holding `/Type /ObjStm`, a whole `/N` from 1 to 1,000,000, a whole `/First` from 0 to 16 MiB, `/Filter /FlateDecode` as a direct name, no `/DecodeParms`, `/DP`, `/F`, `/FFilter` or `/FDecodeParms`, a direct whole `/Length`, `stream` and one line end, data of that length, an optional line end and `endstream`. `/Extends` is ignored, as qpdf ignores it for this.

The unpacked stream is read in one forward pass:

- The first `/First` bytes hold exactly `/N` pairs of whole numbers (object number, offset); anything else there gives no answer. An object number given twice in one header gives no answer, and offsets must rise strictly in header order (stage 1, security; no sorting, and task 0.2 confirms how qpdf reads such headers). Pairs are kept as they are read, never allocated from `/N` or `/First`.
- An object whose parse ends past the next object's offset or the stream's end gives no answer (qpdf reads each object from its offset; with no overlap, qpdf's reading and ours agree whether or not qpdf bounds an object by the next offset).
- An object counts only when the cross-reference's type 2 entry for its number names this stream and its index. Other objects are passed over byte by byte, uncounted.
- A counted object is read as one PDF value: numbers, names, `true`, `false`, `null`, references, arrays, dictionaries, literal and hex strings, nesting at most 64. A keyword other than these (`stream`, `obj`, `endobj` inside the value), a dictionary key that is not a name, a repeated key in one dictionary, or a dictionary with more than 1,000,000 keys open at once gives no answer (qpdf keeps one value for a repeated key, so a string under it might not be listed). Keys are remembered as 32-bit hashes of their bytes; two keys with the same hash are taken as repeated, which can only give no answer. Bytes after the value, up to the next object, are ignored, as qpdf ignores them. A counted object whose value is a lone number, name, boolean or `null` counts nothing (only strings count).

### 5. What a string counts

Each string inside a counted object counts:

- unmarked: its decoded length (escapes `\n \r \t \b \f \( \) \\` and `\ddd` one byte each, a `\` before CR, LF or CR LF nothing, any other escaped character itself, a raw CR LF one byte; hex digits two to a byte, an odd last digit padded, whitespace inside skipped);
- starting with `FE FF` or `FF FE`: one for each code unit after the mark outside D800–DFFF and one for each high surrogate followed by a low one; nothing for an unpaired surrogate or an odd last byte;
- starting with `EF BB BF`: nothing.

Nothing else counts: not names, numbers, keys, brackets, quotes, the `u:` or `b:` prefix or the JSON layout, all of which qpdf writes and which only make the real listing larger. The bound is the sum. When it passes `limit` (the listing gives `'over'` once its file passes `limit`), the estimate gives `'over'` and stops.

Reading literal-string escapes overlaps `content.ts`'s tokenizer; it is a deliberate copy (that file is not in the reading's chunk), and its oracle is qpdf's real listing, not `content.ts` (stage 1, architect). A `%` outside a string (a comment) and any byte other than a hex digit or whitespace inside a hex string give no answer (stage 1, security).

The task's first sketch counted "half the length" for strings with a UTF-16 or UTF-8 mark and one byte for every other token; both were dropped after measuring (unpaired surrogates are dropped; qpdf drops dictionary entries whose value is `null`, so tokens are not sure to be written).

### 6. Bounds on hostile input

- Work budget `estimateWork` 256 MiB of unpacked bytes for the whole estimate (xref streams and object streams), counted as they come; past it, no answer. Each object stream and xref stream is also charged a fixed 16 KiB when it is started (stage 1, security), so about 300,000 tiny streams cannot make the estimate take tens of seconds through per-stream starts: at most 16,384 streams fit the budget. The bomb needs about 67 MiB (and 51 starts) before it passes the limit; the 585,000-dictionary file's 5,851 streams cost about 91 MiB of the budget. Header pairs, key hashes and cross-reference entries are counted as read, against their own caps.
- The worst doubt-path cost is the full budget, about 1 to 1.5 s on a desktop and 4 to 5 s at a phone estimate, before today's listing runs (owner question 4).
- Early stops: `'over'` as soon as the bound passes the limit; and no answer as soon as the bound, plus 1,032 times the packed bytes not yet written (the current stream's included), plus the bytes already unpacked but not yet scanned, cannot pass it (each counted byte uses at least one unpacked byte once objects cannot overlap). The same rule before any unpacking means a file whose object streams hold under about 65 KB of packed data is never unpacked.
- Memory: one 4 KiB piece in, at most about 4 MiB out at a time, the scanner's state (a stack of at most 64 levels, the key hashes of open dictionaries, at most 1,000,000), the header pairs of one stream (at most 1,000,000), and the cross-reference entries in typed arrays sized to the entries listed (at most 4,194,304, about 50 MB at that size). Nothing is held whole.
- Time: every byte is looked at once; nothing is sorted (decision 4); no recursion.
- Running out of memory inside the estimate is thrown on by `listBounded` (decision 1), as `listDictionaries` throws it (`outOfMemoryHere`), never turned into `'failed'`; every other error is no answer.

### 7. Requests, built files and weight

- `src/engines/listing-estimate.ts` is imported only by `qpdf-dicts.ts`, so it is built into `inspect-*.js`; `check:worker` gains rules that its marker sentence is in `inspect-*.js` only (not in `tool.worker-*.js` or any engine chunk), that it imports nothing at run time, and that `inspect-*.js` imports no `zlib-`, `decode-` or `fflate-` chunk.
- No library is added to any read or job set, and no built file is added: the uniform-requests e2e and every page's exact request list stay as they are.
- Weight after a pick: the estimate's code in `inspect-*.js`, expected 2.5 to 3.5 KB gzip; stop and ask the owner over 4 KB. Before a pick: unchanged. qpdf instances: unchanged (the estimate makes none).

### 8. How it is proven

- **Lower bound, by property:** the running sum (exposed for tests with the ratio stop turned off, so the full bound is compared) of `estimateListing` against the length of `listDictionaries`' real listing (a large limit, with `numbers` off) on every fixture with no password, and on seeded random files from a new helper (`tests/unit/listing-estimate-helpers.ts`): object streams of random literal, escaped, hex, UTF-16 (both orders, random surrogates) and UTF-8-marked strings in arrays and dictionaries; classic and stream sections, with and without predictors; updates that replace objects in old object streams; free entries; objects in a stream that no entry names; object-stream headers with a repeated object number or offsets out of order; two `startxref` in the tail; and seeded byte changes. Whenever the estimate gives a number it is at most the listing's length, and it gives `'over'` only when qpdf's listing passes the limit (checked on a few files just above and just below the limit, which take seconds each).
- **Doubt shapes:** each doubt rule of decisions 2, 4 and 5 with a file built to hit it gives no answer, and the reading outcome is today's; also tools with no `inflateStream`, a start that throws, and a write that rejects (no answer, listing runs, no unhandled rejection).
- **The crafted file:** `readPdf` on `compress-json-bomb.pdf` gives `too-many-parts` with no `--json=2` call made (the qpdf calls are recorded), timed against a reference in the same run: the reference is `--show-npages` on the file in a fresh qpdf plus one full unpacking of its object streams with the same decompressor; the reading must take at most 1.5 times the reference plus 200 ms, shortest of two rounds, both under a 10 s ceiling (entries 53 and 54). Failing first: with the estimate removed the test fails (about 10 s against well under 1 s).
- **The failing test:** `tests/unit/unlock-pdf.test.ts`'s fixture loop passes the decompressor in its tools, as the worker does, and keeps its 60 s limit; its comment is brought up to date.
- **Unchanged:** every fixture's reading outcome on every PDF tool and every engine's output byte for byte (trailer `/ID` aside, `Date.now` fixed), the `engine-loads` shards, the uniform-requests e2e and the no-upload tests.
- **Ordinary cost:** reading time with and without the estimate on `pages-500.pdf`, `multilingual.pdf`, the 110 MB file, the 120,000-page file, the 585,000-dictionary file, and the 120,000-page and 110 MB files rewritten with `--object-streams=generate` (as Compress PDF writes them, so they take the costly path; stage 1, architect), in Node and in Chromium. Stop rule: more than 50 ms on any of the first four, or more than 15% of the reading on the last three, and the build stops and asks.
- **Many streams:** a file of about 300,000 tiny object streams ends with no answer at the per-stream charge, timed in Node and in Chromium with CPU ×4.

## Threats

- **A malicious PDF built to make the estimate lie upward** (call a small listing over): every counted byte is a byte qpdf is measured and tested to write; objects qpdf would not list (not placed by the cross-reference, free, superseded, mismatched header, overlapping, repeated keys, marked strings that qpdf drops) count nothing or stop the estimate; a cross-reference qpdf rebuilt (a warning) gets no estimate. The property test checks it against qpdf itself.
- **A malicious PDF built to make the estimate slow or large:** decisions 3 and 6 (pieces, budget, early stops, caps on entries, pairs, keys and depth, linear pass). A file built to land on the doubt path costs at most the estimate's budget and then today's listing, which is already capped.
- **The browser's decompressor on hostile data:** it runs in the tool worker, on data the site already hands to qpdf's zlib; output is read piece by piece and counted. A failure is no answer.
- **Oversized file:** the estimate reads the file already held, never copies it whole, and stops at the classic-table check on files with no object streams.
- **Hostile file name:** the estimate never sees it.
- **Information leaks:** nothing of the file goes into an error, a log or a message; the estimate gives only `'over'` or nothing.

## Risks / Trade-offs

- [qpdf writes a string shorter than counted in a case not measured] → the property test over random strings and fixtures; the UTF-8-marked rule counts nothing; a new qpdf version is caught by the same test (the qpdf build is pinned).
- [Our cross-reference reading differs from qpdf's on a file qpdf reads without warning] → strict shapes only, first-seen-wins as qpdf, no hybrids or encryption, seeded mutations in the property test; a difference can only make the estimate count objects qpdf also lists (an object placed in a stream at a matching header) or count nothing.
- [Crafted files on the doubt path stay slow] → named; owner question 2.
- [The per-stream start of the browser decompressor on files of thousands of object streams] → measured, stop rule in decision 8; fflate is the fallback (owner question 1).
- [Browsers differ on data after the checksum] → any error is no answer; a browser that accepts such data unpacks exactly what zlib does up to the checksum, which zlib also accepts.

## Migration Plan

None: one shared step, no stored state. Rolling back is removing the `early` argument at its three callers.

## Alternatives considered

- **`qpdf --show-xref` for the map** (decision 2): seconds on ordinary large files.
- **qpdf's JSON of only the object streams' objects, with stream data to a file** (earlier investigation): 2.2–2.8 s on the bomb.
- **fflate** (decision 3): synchronous and the site's own, but more page weight and request changes on 19 pages.
- **A cap on the number of objects or on the file's packing ratio instead of an estimate:** would turn away genuine files the cap lets through today (the 585,000-dictionary file).
- **Shrinking the listing** (asking qpdf for fewer keys): the page-tree walk needs every dictionary.

## Owner questions

1. The browser's own decompressor (`DecompressionStream`) for the estimate, adding nothing to fetch, rather than fflate (about 6.3 to 8.5 KB and one or two more requests after a pick on 19 PDF tool pages, and their recorded request lists changed)? Default: the browser's.
2. Crafted files that take the doubt path (encrypted object streams, filter chains, predictors on object streams, hybrid files, a damaged cross-reference, overlapping objects, repeated keys, strings in UTF-8 with a mark or outside object streams), or whose listing is large from names, numbers or dictionaries rather than strings, are still turned away by today's listing (about 10 s in Node, 3.9 s in Chromium, about 35 s at a phone estimate): accept for now, widen later? Default: accept. Names, numbers and dictionaries count nothing because qpdf leaves out a dictionary entry whose value is `null`, so no such token is sure to be written.
3. Folded into question 7 below, with the as-built figures.
4. The work budget of 256 MiB of unpacked bytes (and 16 KiB charged per stream) before the estimate gives up: keep? As built, the costliest doubt shape is about 300,000 tiny object streams: the estimate alone takes 3.3–4.6 s in Node and 1.2–1.45 s in Chromium before it gives up at the per-stream charge (about 4.2–5.1 s at a phone estimate), and on the page in Chromium the file is turned away about 1 s later than on `main` (5,359 → 6,334 ms) with about 210 MB more memory growth (+506 → +716 MB). The full byte budget itself (256 MiB of spaces) costs 0.7–0.9 s in Node and 0.14–0.2 s in Chromium. Default: keep.

## As built

**The build stopped at the weight stop (decision 7), resolved by the owner on 11 Dec 2026 ("Accept 6.7 KB", owner question 5): the estimate is kept as built.** `inspect-*.js` is 9,429 B gzip (2,697 B on `main`): the estimate adds about 6.7 KB after every pick on every PDF tool page, against 2.5 to 3.5 KB expected and the 4 KB stop. Shortening every property name to one letter in the built file saves only about 420 B, so the weight is the logic itself (the strict cross-reference reader, the dictionary reader for trailers and stream dictionaries, the object-stream scanner, the string rules), not its spelling. The most fetched after a pick is 2,135.8 KB (2,129.1 KB before); before a pick every page is unchanged (`/merge-pdf` 79.8 KB, `/sign-pdf` 81.2 KB). Tasks 5.x, 6.x and the full check run were done after that answer (below).

### Task 0.2: qpdf 12.2 re-measured

All as in "Measurements": the crafted file's listing to the cap 9.5 s, in full 11.1 s (70,428,375 B), its page count 65 ms; unpaired surrogates dropped (`"u:"`); a UTF-8-marked string decoded, invalid bytes as replacement characters; a `null` dictionary value left out; an unreferenced object the cross-reference places listed; an object marked free, or named by no entry, not listed. Found besides:

- **Repeated header numbers:** qpdf finds an object by its number in the header and takes the last pair of a repeated number; it ignores the index its entry names (an entry naming index 0 for a number the header gives at index 1 is listed from index 1).
- **Offsets out of order:** a warning, and the out-of-order object listed as `null`.
- **Two `startxref`:** the last is used; a last one pointing nowhere fails the file (`xref not found`).
- **The header is not bounded by `/First`:** a header number touching `/First` goes on into the data (`5 1` then `2(…` reads as offset 12).
- **Unknown tokens** inside an object (`foo`, a bare `R`) are listed as strings with a warning; a stray `#` in a name is kept with a warning; `#00` in a key makes a `/QPDFFake` key.

### Departures

1. **Counted only once an object is read in full.** The plan's "stops as soon as the bound passes the limit" was unsound inside an object: a later byte of the same object (a repeated key, an unknown word, a string left open, nesting past 64) can mean qpdf lists less of it. The tests caught it (failing first); what an object counts is now added to the sum only when its value has closed within its bounds, and the stop is checked then.
2. **Every header pair is checked before anything in the stream is counted:** a pair whose number's entry names this stream at another index gives no answer (this also catches a repeated number that matters, as qpdf takes the last pair). A repeated number whose entry does not name this stream is harmless (qpdf lists none of them from it) and is not refused.
3. **A header number touching `/First` followed by a regular byte gives no answer** (qpdf reads on into the data).
4. **An octal escape above 255 among a string's first bytes, or anywhere in a UTF-16 string, gives no answer** (it could change the mark or a unit qpdf reads).
5. **Every in-use entry that applies is checked to point at its own `N G obj`** (in mixed chains too), so a table qpdf would read differently from ours (such as the off-by-one first subsection some writers produce) gives no answer.
6. **The ratio rule inside a stream** uses the stream's own ceiling, 1,032 times its packed length less what was read, rather than counting packed bytes in flight; the same bound with no need to know what the decompressor holds.
7. **A failure of the decompressor is thrown** by the estimate (it catches nothing) and turned into no answer by `listBounded`; structural doubts give `undefined`.
8. **Memory of the cross-reference table at its cap** (4,194,304 entries): 13 bytes an entry in growing typed arrays plus a 4-byte index of up to 8,388,608 slots (since departure 10, one slot per object number up to the highest), about 88 MB, not the 50 MB written; reached only by a file whose cross-reference qpdf already held within its own bound at the page count.
9. **The tool worker's `inflateStream` is read in `inspect.ts` by `inflateFrom`** (exported for Repair PDF), as `qpdfFrom` reads qpdf, never through `shrink.ts`'s `need`.
10. **The cross-reference index is addressed by object number** (built after the owner's answer, 11 Dec 2026). The first build kept entries in an open-addressing table keyed by `Math.imul(num, 0x9e3779b1) & mask`, whose slot depends only on a number's low bits: 64,512 free entries placed to land in 1,024 neighbouring slots made one cluster every lookup walked, 5.8 s against 7 ms for as many ordinary numbers (about 25 minutes extrapolated to a million entries, with qpdf counting such a file cleanly once its `/Size` is right). Now an object number past `maxNumber` (8,388,608, twice `maxEntries`) gives no answer, and the index is an `Int32Array` of the highest number plus one (at most 32 MiB, the same cap as before), so no choice of numbers can make a lookup walk. Test "object numbers chosen to land together in a hash table take time in line with ordinary numbers" (failing first: 5,795 ms against 7 ms), and doubt case "an object number past 8,388,608". Every fixture's bound and every engine's reading are unchanged (below).
11. **A header number past 2^31 − 1 gives no answer.** The header's pairs are kept in `Uint32Array`s, so a number of 10 digits was cut to 32 bits: a header naming 4,294,967,301 read as object 5, and an offset of 4,294,967,296 as 0, and the estimate counted object 5's strings where qpdf's listing fails ("integer out of range … to a 4-byte signed type", exit 2, so the reading says damaged). Doubt cases "a header object number past 32 bits" and "a header offset past 32 bits", each failing first. A gap in the build up to the weight stop, found while fixing departure 10.
12. **Predictor rows are copied byte by byte, and the row handed on is one view made once** (`RowUndo`, and the rows of an xref stream with no predictor), instead of two `subarray` views a row. The test "a stream of a million objects … time in line with their bytes" failed on this machine (estimate 510–752 ms against plain unpacking 133–192 ms; the bound is 1.5 × reference + 200 ms): about a quarter of the estimate was garbage collection of those views, and much of the rest the scattered table lookups of departure 10. After both: 316 ms against 191 ms. The reference (plain unpacking) is unchanged.
13. **The e2e reference line.** `listing-estimate.spec.ts` looked for a ready file only as a row of the file list, which the one-file page tools (Split, Extract, Delete, Reorder, Rotate) do not show; it now also takes the shown file line above their pages (never the hidden status line). Its bound is unchanged.
14. **CPU ×4 in Chromium is not measurable for this work.** `Emulation.setCPUThrottlingRate` throttles only the page: sent to the tool worker's and PDF.js worker's own targets it answers "Operation is only supported for pages, not workers", and the estimate, qpdf and the listing all run in the tool worker. The phone figures below are the project's estimate instead: the Chromium (or Node) time × 3.5.
15. **Firefox was not run on this machine** (only Chromium is installed here, and Playwright browsers are not installed by the agent); `listing-estimate.spec.ts`'s Firefox project runs in CI, which installs Firefox.

16. **Classic-table offsets and generations are bounded** (stage 2, code review and security review). A classic table's offset has ten digits and was kept in a `Uint32Array`, so 2^32 plus an object's real offset read as that offset: the entry passed the `N G obj` check, and a file qpdf lists as damaged (exit 2, "expected n n obj") came out too many parts. Now an offset past 2^32 − 1, an in-use offset at or past the file's end, or a generation past 65,535 gives no answer. Doubt cases "a classic table offset past 32 bits" and "a classic table generation past 65,535", each failing first.
17. **Subsections and `/Index` pairs are counted** (stage 2). Each classic-table subsection header was kept as an array and counted against nothing, so empty subsections (`4 0`) escaped `maxEntries`: 5,000,000 of them (20 MB) took 618 ms and about 415 MiB. Now at most `maxSubsections` (65,536) subsections and `/Index` pairs are kept across all sections; past it, no answer (12 ms, no growth). Test "very many empty classic-table subsections stop at the subsection cap, with little memory", failing first. The clustered-numbers test of departure 10 (about 64,500 `/Index` pairs) still fits.
18. **Dictionaries are read in one pass, at most 4,096 keys each** (stage 2). `dictAt` (trailers and stream dictionaries) found the last key and value by copying every key and value of the dictionary after each value, so a trailer of 80,000 keys took about 18 s (0.4 s on `main`), and 25 nested dictionaries of 4,086 keys each 699 ms against 6 ms for the same bytes in one string. Each open dictionary now keeps its last key and value, and a dictionary past `maxDictKeys` (4,096) gives no answer: 1 ms and 34 ms. Test "dictionaries of very many keys take time in line with their bytes, and one past the key cap gives no answer", both shapes failing first.
19. **Task 5.1's browser check is a spec of its own,** `tests/e2e/listing-estimate.spec.ts` (also in the Firefox project), rather than a check inside `uniform-requests.spec.ts`, which gained only the slow-mode pair. Its trailing-data and console tests now also watch the requests (no-upload), with the files' names as secrets (stage 2).
20. **Smaller stage 2 changes:** the predictor test also feeds random rows through `RowUndo` in pieces of random sizes (`undoPredictor`'s optional `pieces`); `endWord` compares a word with `true`, `false` and `null` without making an array a token; `check:worker` no longer bans the words `Response` and `Request` in engine files by text (lint's globals rule keeps them out and tells a property from a global), and keeps its ban on `DecompressionStream` and `CompressionStream`.
21. **The linear-time test is judged against itself at a quarter of the size** (CI on PR #75, run 48721354878: a million objects 684 ms against a bound of 628 ms from plain unpacking). Plain unpacking reads no cross-reference entries and parses no objects, so the estimate sat at 1.6–2.4 times it by its nature and went over under CI's load. Task 2.4's test now times the same shape at 250,000 and 1,000,000 objects (and 10,000 and 40,000 nested units) back to back in three rounds, shortest of each, large ≤ 1.5 × (4 × small) + 200 ms, with the 10 s ceiling kept; the figures above against plain unpacking are the earlier measure. Quadratic variants fail it (a growing copy per object: 14.4 s against a bound of 8.2 s; a growing allocation per nesting level: 11.7 s against 10.7 s). The real code takes 3.1–3.9 times the quarter size alone and under load beside two other test files, and the full parallel `npm test` passes (4,379 tests). The estimate itself is unchanged.

### Measurements before the weight stop (Node 22.23, the earlier machine)

| What | Figure |
| --- | --- |
| `compress-json-bomb.pdf`, `readPdf` with the estimate | 319–353 ms against a same-run reference (page count on a fresh qpdf and one unpacking of its object streams) of 346–422 ms; no `--json=2` call. Before: 10–11 s |
| The same in `unlock-pdf.test.ts`'s fixture loop | 1,180 ms (27,969 ms before on this machine; 55–66 s under CI load) |
| Bound against qpdf's listing | 70,000,096 counted, listing 70,428,375 |
| 256 MiB of spaces in one stream | no answer in 0.7–0.9 s, about 32 MiB over the start (heap and array buffers) |
| A million objects in one stream | 690–1,143 ms against plain unpacking of the same streams 459–873 ms (within 1.5 × reference + 200 ms after removing per-lookup objects) |
| One object nested 64 deep, 5.4 MB | 188 ms against 30 ms plain unpacking (within the bound) |
| 300,000 tiny object streams | no answer at the per-stream charge, 3.3–4.6 s, 16,117 decompressors started; nearly all of it is the decompressor's own start (16,000 bare starts 1.95 s in Node), so the design's 1 to 1.5 s is about 2 s at the budget in Node (owner question 4) |

The million-object row is from before departures 10 and 12; on this machine the test now gives 316 ms against 191 ms.

### Measurements after the owner's answer (tasks 4.1, 6.1, 6.2; 11 Dec 2026, Node 22.23 and Playwright's Chromium on this machine)

**The crafted file.** `compress-json-bomb.pdf` is turned away as too many parts with no `--json=2` call on every PDF tool: reading 0.26–0.38 s in Node on each of the 25 engines that read PDFs (7.2–7.9 s on `main` on the same machine); given straight to a job, PDF to JPG and PNG 0.27 s and PDF to text 0.34 s ("The pages could not be read.", as before; 7.2 s and 8.7 s on `main`), Repair PDF 4.9 s ("too damaged", as before; 10.8 s on `main`, most of it qpdf's own `--check`, which comes first). In Chromium, on Merge PDF, from the pick to the notice: 803–817 ms against 3,329–4,350 ms on `main`, the same as a ready `text.pdf` takes to show (801–825 ms: the floor is the worker, qpdf and the pick set arriving); the estimate alone, timed in a Chromium page, 133–173 ms. Memory growth +74–76 MB against +360–374 MB. In the e2e spec on all 28 PDF tool pages, 809–844 ms against a ready file's 814–849 ms (Chromium; the trailing-data shape, which Chromium's decompressor refuses, takes today's listing and is turned away in 3.4–4.0 s, as the design expects). Phone estimate (Node × 3.5): about 1 to 1.3 s, against about 35 s before.

**Ordinary files, with and without the estimate (task 6.1, the stop rule of decision 8).**

| File | Node, without → with (best of 3, two runs each; `maxRSS`) | Node, interleaved medians of 8, and the estimate alone | Chromium, Merge PDF, `main` → this branch (best of 3) |
| --- | --- | --- | --- |
| `pages-500.pdf` | 51, 54 → 50, 47 ms; 91 MB both | | 801 → 803 ms |
| `multilingual.pdf` (classic table: no estimate) | 14, 16 → 23, 16 ms; 78–81 MB both | | 802 → 820 ms |
| 110 MB file | 77, 75 → 70, 71 ms; 492–494 MB both | | 798 → 1,331 ms; with PDF.js held back 3 s, 802 → 820 ms (see below) |
| 120,000 pages (classic table: no estimate) | 3,054, 2,919 → 3,111, 2,878 ms; 489–572 MB, noisy both ways | | 2,808 → 2,838 ms |
| 585,000 dictionaries (4.4 MB, 5,851 object streams) | 5,152, 5,112 → 5,868, 5,859 ms (+14.0% to +14.6%); 1,014–1,030 → 813–990 MB | 4,855 → 5,566 ms (+711 ms, +14.6%); estimate alone 777 ms (16.0% of the reading without it) | 4,371 → 4,314 ms; estimate alone in a Chromium page 413–481 ms (about 10% of the reading) |
| 120,000 pages, `--object-streams=generate` (1.1 MB) | 1,852, 2,408 → 2,430, 2,155 ms (noisy); 438–626 MB | 2,190 → 2,209 ms (+0.9%); estimate alone 251 ms (11.5%) | 2,314 → 2,305 ms; estimate alone 154–177 ms |
| 110 MB file, `--object-streams=generate` | 61, 62 → 57, 57 ms; 493–495 MB | 75 → 74 ms; estimate alone about 1 ms | 821 → 804 ms |

Against the stop rule (more than 50 ms on any of the first four, more than 15% of the reading on the last three): the first four are within noise in Node, and in Chromium within 18 ms except the 110 MB file's 533 ms, which crosses the rule and is explained below (owner question 6, answered). The 585,000-dictionary file, the worst listing under the cap, is the closest: +14.0% to +14.6% of the reading in Node by every comparison of readings, with the estimate's own time 16.0% of the reading without it; about 10% in Chromium, where the reading is not slower at all in this measurement. Nearly all of the Node figure is the start of 5,851 decompressors (16,000 bare starts take 1.95 s in Node, about 122 µs each). Owner question 3 already asks about this file; the figure to show is +0.7 s on about 5 s in Node (+0.4 to 0.5 s in Chromium).

**The 110 MB file in Chromium (+533 ms on the page, about 18 ms of it the estimate).** The estimate itself takes 0–1 ms on this file in a Chromium page, and with PDF.js's files held back 3 s the reading shows at 820 ms against `main`'s 802 ms. The rest is `pdfjsAgrees` (fix-page-tree-counts, design decision 5): when a reading ends after PDF.js's set has arrived, the worker opens the file in PDF.js to compare its page count and first and last pages before posting the outcome (about 0.5 s for 110 MB); when it ends first, the comparison is left to each page drawn later. On this machine and localhost both arrive at about 800 ms, so the estimate's few added milliseconds (its awaits and the xref stream's unpacking) move this file's reading from just before PDF.js to just after, every time. On a real link, where PDF.js's 1.3 MB arrives later than on localhost, the order depends on the link and the file, on `main` as on this branch. **The stop rule of decision 8 was crossed** (50 ms on the first four files): the file row shows 533 ms later on localhost, though the estimate's own cost is about 18 ms. That is why owner question 6 was asked before merge; the owner answered "Accept, fix later" (11 Dec 2026), and the follow-up is under "Left for later".

**Hostile shapes (task 6.2).** Chromium, Merge PDF, `main` → this branch, pick to outcome (best of 3), with the estimate alone in a Chromium page:

| Shape | `main` | This branch | Estimate alone, Chromium | Phone estimate of the estimate (× 3.5) |
| --- | --- | --- | --- | --- |
| About 300,000 tiny object streams (38 MB) | 5,359 ms, too many parts, +506 MB | 6,334 ms, too many parts, +716 MB | 1,201–1,446 ms, no answer at the per-stream charge | 4.2–5.1 s, then today's listing |
| 256 MiB of spaces in one stream (the full-budget doubt path) | 1,324 ms, too many parts | 1,308 ms, too many parts | 141–200 ms, no answer (the ratio rule ends it once what is left could not pass the cap; Node 0.7–0.9 s) | 0.5–0.7 s (Node × 3.5: 2.5–3.2 s) |
| A million objects in one stream | 5,324 ms, ready | 5,318 ms, ready | 205–219 ms, under the cap | 0.7–0.8 s |
| One object nested 64 deep | 1,323 ms, too many parts | 1,299 ms, too many parts | 0 ms: under the ratio rule, never unpacked | none |

The 300,000-stream shape costs about 1 s more on the page and +210 MB of memory growth (the decompressors' starts and their promises, let go after); it is the doubt path the design names (owner question 4). The CPU ×4 runs gave the same times as the unthrottled ones, because Chromium throttles only the page, not workers (departure 14).

**Every engine on every fixture (task 4.1).** The four `engine-loads` shards with `ENGINE_LOADS_REPORT`, on this branch after departures 10 to 12 and on `main` (a79090b): 3,054 rows each (1,962 readings), identical in engine, step, file, outcome and libraries asked for. The fixture bounds (task 4.2's table) are identical after departures 10 to 12, so no reading or job output that the first build compared byte for byte with `main` can have changed.

**Weight (task 7.2).** `inspect-*.js` 2,697 → 9,433 B (`gzip -9`), +6,736 B; `npm run weigh`'s most fetched after a pick 2,129.1 → 2,135.8 KB (56 files); departures 10 to 12 changed it by +4 B. Accepted by the owner (11 Dec 2026, owner question 5). Before a pick: every built HTML and CSS file is the same as `main`'s once the origin, Astro's island `uid` and the chunk file names are set aside; the chunk names that differ are those that reach the tool worker's new name (`ToolWidget`, `ToolWorkspace`, the engines), and the set of built files is the same. No page words changed, so no screenshots were taken and the banned-pattern check finds nothing new (task 7.4).

### Fixtures and random files (task 4.2)

| Fixture | Estimate (full sum, early stops off) | qpdf's listing (bytes) |
| --- | --- | --- |
| `chinese-unembedded.pdf` | no answer: classic cross-reference tables only | 2,598 |
| `compress-bomb-attachment.pdf` | no answer: classic cross-reference tables only | 2,546 |
| `compress-flate-bomb.pdf` | 103 counted | 2,872 |
| `compress-jpeg-mismatch.pdf` | 97 counted | 3,876 |
| `compress-json-bomb.pdf` | 70,000,096 counted | 70,428,375 |
| `compress-kinds.pdf` | 94 counted | 10,807 |
| `compress-lossless.pdf` | 90 counted | 2,868 |
| `compress-packed.pdf` | 91 counted | 8,687 |
| `compress-scans.pdf` | 89 counted | 5,053 |
| `compress-small-jpg.pdf` | 93 counted | 3,264 |
| `compress-text.pdf` | no answer: classic cross-reference tables only | 2,938 |
| `damaged-cut.pdf` | no answer: no `startxref` in its last 1,024 bytes | 0 (page count not clean: no estimate at reading) |
| `damaged-xref.pdf` | no answer: classic cross-reference tables only | 0 (page count not clean: no estimate at reading) |
| `extract-kinds.pdf` | no answer: classic cross-reference tables only | 31,587 |
| `fill-kinds.pdf` | no answer: classic cross-reference tables only | 50,500 |
| `fill-xfa.pdf` | no answer: classic cross-reference tables only | 2,688 |
| `flatten-cannot-draw.pdf` | no answer: classic cross-reference tables only | 7,994 |
| `flatten-kinds.pdf` | no answer: classic cross-reference tables only | 29,336 |
| `form.pdf` | 152 counted | 8,209 |
| `grey-only.pdf` | no answer: classic cross-reference tables only | 5,642 |
| `images.pdf` | 100 counted | 3,051 |
| `mixed.pdf` | 90 counted | 4,800 |
| `multilingual.pdf` | no answer: classic cross-reference tables only | 34,861 |
| `not-a-pdf.pdf` | no answer: does not start with `%PDF-` | 0 (page count not clean: no estimate at reading) |
| `page-tree-lies.pdf` | no answer: classic cross-reference tables only | 2,543 |
| `pages-500.pdf` | 85 counted | 335,818 |
| `restricted.pdf` | no answer: encrypted (`/Encrypt`) | 8,641 |
| `rich.pdf` | 159 counted | 5,360 |
| `scanned.pdf` | 84 counted | 3,876 |
| `tagged.pdf` | no answer: classic cross-reference tables only | 9,418 |
| `text.pdf` | no answer: classic cross-reference tables only | 7,452 |
| `warning.pdf` | no answer: classic cross-reference tables only | 7,423 (page count not clean: no estimate at reading) |
| `password.pdf`, `compress-password.pdf` | no answer: encrypted; at reading a password also means no estimate | not listed here |

On 300 seeded random files every bound is at most qpdf's listing, and all 300 get an answer; seeded byte changes give 6 copies that qpdf reads cleanly and that still get an answer, each within its listing. A builder with octal escapes up to `\777` stopped 64 of 300 at departure 4.

### Checks after the owner's answer (task 7.1, 11 Dec 2026)

- Unit tests, every file run alone with `--maxWorkers=2` (130 files, 4,245 tests): all passed but one, `listing-estimate.test.ts`'s "a stream of a million objects … time in line with their bytes" (estimate 510–752 ms against plain unpacking 133–192 ms, bound 1.5 × reference + 200 ms), fixed by departures 10 and 12 without changing the test; the file then passed whole (65 tests, four new), and `engine-loads-a` to `-d`, `unlock-pdf` (100, the crafted file 1.2 s inside its unchanged 60 s limit), `worker-core` (82), `qpdf-dicts`, every `page-tree*` file, `repair-pdf`, `repair-hostile` and `rebuild` passed again after the fix.
- `npm run lint`, `npm run check` (0 errors), `npm run build` (with `SITE_ORIGIN=http://localhost:4391`), `npm run weigh`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo` (with the same `SITE_ORIGIN`), `npm run check:harness`, `npm run build:harness`, `npm run check:base`, `npm run spec` (35 passed): all pass.
- `npm run e2e` in Chromium (`E2E_PORT=4391`, `SITE_ORIGIN=http://localhost:4391`, `HARNESS_PORT=4393`, `--trace off`), projects phone, desktop, harness-phone and harness-desktop: 1,569 passed, 2 skipped (the harness's touch test on desktop and one `@pointer` test on the harness phone, skipped by their own tags), 35.5 min. Then `--project=performance --no-deps`: 21 passed. Before that, `listing-estimate.spec.ts` alone: 5 of 30 failed on the reference line (departure 13), then 30 of 30 passed; `uniform-requests.spec.ts` on phone and desktop, the new slow-mode pair included: 41 passed. Firefox was not run here (departure 15); its project runs in CI.
- Task 5.2: the no-upload tests that pick `compress-json-bomb.pdf` or a damaged file pass unchanged in the full run, and "the worker says nothing on the crafted, a damaged and a ready file" passes in Chromium.

### Checks before the weight stop

`npm run lint`, `npm run check`, `npm run build`, `npm run weigh`, `npm run check:worker` (with the new rules), `npm run check:csp`, `npm run check:seo`, `npm run spec` pass. Unit files run one at a time: `listing-estimate` (61), `qpdf-dicts` (14), `qpdf-growth`, `qpdf-json`, `qpdf-stand-ins`, `qpdf`, `spare-qpdf`, `page-tree`, `page-tree-agreement`, `page-tree-jobs`, `page-tree-linear`, `page-tree-reading`, `page-tree-repair` (15), `page-tree-words`, `page-tree-worker` (16), `worker-core` (82), `unlock-pdf` (100). Every engine's reading of every fixture (782 readings: outcome and qpdf instance count, Fill a form's and Flatten PDF's included, unchanged) and the jobs that read through the shared step (PDF to JPG, PDF to PNG, PDF to text and Repair PDF on every fixture, 136 outputs byte for byte, `Date.now` fixed) are identical to `main` (a79090b), compared line for line.

### After the stage 2 fixes (departures 16 to 20, 11 Dec 2026)

- **Unit tests** run one file at a time with `--maxWorkers=2`: `listing-estimate` (69, four new), `qpdf-dicts` (14), `unlock-pdf` (100), `worker-core` (82), `engine-loads-a` to `-d` (8, 7, 7, 7), `repair-pdf` (33), `repair-hostile` (44), and every `page-tree*` file (3, 6, 3, 10, 15, 13, 16, 27): all pass. The fixture bounds are unchanged: the same 14 fixtures counted with the same sums and 18 with no answer.
- **Checks:** `lint`, `check` (0 errors), `build` (`SITE_ORIGIN=http://localhost:4391`), `weigh`, `check:worker`, `check:csp`, `check:seo` and `spec` (35 passed) pass.
- **E2E, Chromium, phone and desktop:** `listing-estimate.spec.ts` and `uniform-requests.spec.ts` gave 70 passed and 1 failed, the console test once it watched requests: the watch started before the page loaded, so it recorded the page's own files. It now watches from each pick on, as the other no-upload tests do; rerun, its three Merge PDF tests passed.
- **Weight:** `inspect-*.js` 9,433 → 9,535 B (`gzip -9`, +102 B; 2,697 on `main`, so +6,838 B in all); `weigh`'s most fetched after a pick 2,135.8 → 2,135.9 KB.
- **Re-measured:** `compress-json-bomb.pdf` reads in 234–313 ms in Node (too many parts, no listing) and 801–809 ms in Chromium (+76–80 MB); the 110 MB file 61–85 ms in Node, and in Chromium 803–804 ms, 818–819 ms with PDF.js held back 3 s. In this run the reading ended before PDF.js arrived, so the 533 ms of owner question 6 did not appear: the order is a race, as recorded there.

### Left for later

- **The `pdfjsAgrees` follow-up** (owner, 11 Dec 2026, "Accept, fix later"): a small change so the page-count comparison never holds a reading's outcome, choosing one behaviour every time (always compare at reading, or always at the first drawing), never posting an outcome and then taking it back.
- **Move the cross-reference reader into `xref.ts`** if a second caller appears.
- **A key cap across a whole dictionary tree** (security, stage 2 round 2, low): the 4,096-key cap is per dictionary, so a trailer holding many nested dictionaries of 4,095 keys builds about 4 to 6 bytes of map memory per file byte (1,000 of them, 36 MB: 1.4 s and +219 MB alone), linear and below qpdf's own reading of the same file. A 65,536 total across nested dictionaries would bound it; only `/DecodeParms` is a nested dictionary the estimate reads.
- **`const enum Stop` must become an object** if it is ever exported (a `const enum` does not survive a module boundary under isolated builds).

### Hand check for issue #7 (task 5.3, drafted here, to be posted after merge)

> **Early listing estimate (`fix-listing-estimate`): Safari and iOS Safari.** On one PDF tool page (Merge PDF), in Safari on a Mac and in Safari on an iPhone or iPad:
>
> 1. Choose `tests/fixtures/compress-json-bomb.pdf` (140 KB). It should be turned away with "compress-json-bomb.pdf has too many parts inside for this tool to check." within about two seconds on the Mac and a few seconds on the phone (before this change it took about 4 s on a desktop and about 35 s at a phone estimate).
> 2. Choose `tests/fixtures/text.pdf` and `tests/fixtures/pages-500.pdf`. Each should read as before: its page count shows, thumbnails draw, and Merge runs.
> 3. In Safari's Web Inspector (Develop menu), the console of the page and of its workers should show nothing for either file, and the Network tab should show no request carrying the file's name or contents.
>
> Why by hand: the estimate uses the browser's own `DecompressionStream`, and Playwright's WebKit is not run in CI (owner, 22 Nov 2026). If Safari's decompressor refuses the data, the file is still turned away, only as slowly as before; that would be worth recording.

## Owner questions (added by the build)

5. **Answered 11 Dec 2026: "Accept 6.7 KB"; the estimate is kept as built.** The estimate adds about 6.7 KB gzip after every pick on every PDF tool page (the design expected 2.5 to 3.5 KB and stops over 4 KB); a compact rewrite saves only about 0.4 KB. Accept 6.7 KB, or drop parts of the estimate (for example the classic-table reader, keeping xref streams only, or the dictionary reader's generality) to come nearer 4 KB, or not build it?
6. **Answered 11 Dec 2026: "Accept, fix later".** The 0.5 s is recorded here, and a separate small change follows so the `pdfjsAgrees` page-count comparison never holds a reading's outcome; the architect suggests it choose one behaviour every time (always compare at reading, or always at the first drawing), never post an outcome and then take it back. **The 110 MB file on the page in Chromium (found after the owner's answer).** The estimate adds about 18 ms to this file's reading, but on localhost that is enough to make its reading end just after PDF.js's files have arrived instead of just before, so the existing PDF.js page-count comparison (fix-page-tree-counts) runs before the file row shows: 798 ms on `main`, 1,331 ms here, every time. The stop rule (50 ms on the first four files) is not crossed by the estimate's own cost, and is crossed by the time the row takes to show on localhost. On a real link the order depends on the link and the file, on `main` too. Accept it as a timing-order effect, or ask for a change so the comparison never holds a reading's outcome (its own change, as it touches the page-tree check)? Default: accept.
7. **The extra reading time on files of very many object streams (question 3, with the as-built figures).** The 4.4 MB file of 585,000 dictionaries in 5,851 object streams, the worst listing under the cap, reads in about 5.1 → 5.9 s in Node with the estimate, +14.0% to +14.6% comparing reading with reading (+0.7 s), just under the 15% stop rule; the estimate's own time is 16% of the reading without it, which is over 15% by that measure. In Chromium it is about 10% (the estimate alone 0.41–0.48 s on a 4.3 s reading). Nearly all of it is the start of 5,851 decompressors. Accept? Default: accept.
