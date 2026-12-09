# Proposal

## Why

This is a shared fix for every tool that reads PDFs, not a new tool, and it takes no catalogue position. Since `fix-page-tree-counts` (`CLAUDE.md` entry 59) every PDF tool lists a file's dictionaries once when it reads it, and turns the file away as "too many parts to check" when that listing passes 64 MiB. It finds out only by letting qpdf write the listing until the capped file refuses it. qpdf writes its JSON at about 150 ns a byte, so a crafted file of 140 KB (`tests/fixtures/compress-json-bomb.pdf`, a listing of 70,428,375 bytes) holds the page on "Getting ready" for about 10–11 s in Node and 3.9 s in Chromium (about 35 s at a phone estimate) before it is turned away, on every PDF tool. The same wait makes the unit test "readPdf gives inspectPdf's outcome for compress-json-bomb.pdf" in `tests/unit/unlock-pdf.test.ts` take 55–66 s in CI against its 60 s limit, so CI fails on changes that do not touch reading.

The owner decided on 9 Dec 2026:

- **"Build early estimate first"**: before the page-tree listing asks qpdf for every dictionary as JSON (`listDictionaries` through `listBounded` in `src/engines/qpdf-dicts.ts`), our own code reads the file's packed object streams and gives `'over'` (the existing too-many-parts words) at once when the listing must pass 64 MiB. Ordinary files are unchanged. This change is merged before PR #74.
- **"Yes, accept"**: a crafted file whose strings pass 64 MiB but which qpdf would also find damaged part-way says "too many parts" instead of "damaged".

It refines `SPEC.md` "Privacy, limits and security" (browser tools and hostile files), "States every tool handles" (Engine loading: "never a blank screen"; Too large), "Definition of done", Each tool ("Never blocks the page for more than 100 ms. Progress is visible": a long "Getting ready" on a tiny file is the gap), and "Rules for the code" 2 to 4.

## What Changes

- **An early estimate before the listing.** Wherever `listBounded` lists a file's own bytes and the qpdf call before it on the same qpdf read the file with no warning and no password, a new pure step reads the file's cross-reference sections and object streams itself and works out a guaranteed lower bound on the size of qpdf's JSON listing. When the bound passes the listing's limit (64 MiB), `listBounded` gives `'over'` without asking qpdf for the listing: the same outcome the listing would give, reached in well under a second on `compress-json-bomb.pdf` instead of about 10 s.
- **What the bound counts.** Only objects the cross-reference sections place in an object stream (only at the index they name, and only when the stream's own header gives that object number there), and of each only its strings: the decoded length of each literal string (escapes decoded, a backslash before a line end counting nothing), of each hex string (two digits a byte); for a string starting with a UTF-16 mark, one for each character qpdf keeps (measured: qpdf drops unpaired surrogates, so the first sketch's "half the length" was not a lower bound); and nothing for a string starting with a UTF-8 mark. qpdf writes at least one JSON byte for every byte counted, so the sum is never more than qpdf's listing. Everything else counts nothing, which keeps the bound true however qpdf writes names, numbers or dictionaries (it leaves out a dictionary entry whose value is `null`, for one). The crafted file's strings alone come to 70,000,034 bytes, over the 67,108,864-byte limit.
- **Any doubt runs today's listing.** The estimate gives no answer, and the listing runs exactly as today, for: a password or an encrypted file; a file that does not start with `%PDF-`; a cross-reference section it does not read in full (a hybrid file, a damaged table, an unusual xref stream shape, a loop or more than 64 sections); an object stream with any filter but one Flate, with decode parameters, with a stated length that is not a direct whole number, not followed by `endstream`, whose data does not unpack cleanly to its end (zlib header, checksum and end checked), or whose header does not read; objects that overlap; a dictionary with a repeated key; nesting deeper than 64; anything inside an object it does not read. A file with no object streams, or whose packed object-stream data could not unpack past the limit even at deflate's largest ratio, is never unpacked at all.
- **Bounded on hostile input.** The packed data is unpacked a few kilobytes at a time and never held whole; the scan is one linear pass with no recursion; total unpacked bytes are held to a work budget (256 MiB), past which the estimate gives no answer and the listing runs; the estimate stops as soon as the bound passes the limit, and stops early when what is left could no longer pass it.
- **Unpacking with the browser's own decompressor** (the agent's choice, the plainer for page weight; owner question 1): the worker hands engines a way to start the browser's `DecompressionStream` through `tools`, as it hands them the browser's picture decoder, so no library and no built file is added to any page's reading. The alternative, fflate's `Inflate`, would add fflate (6.3 KB) and the shared zlib file (2.2 KB) to the reading of up to 19 tool pages, and change their recorded request lists (design decision 3).
- **Callers.** Every PDF tool's reading (`readPdf` in `inspect.ts`), and through it the PDF to JPG and PNG and PDF to text jobs; Repair PDF's "nothing to repair" listing after a clean `qpdf --check`. Repair's listing after a check refused its memory gets no estimate (qpdf did not read the file cleanly), and neither does its final listing of the result, which is qpdf's own output after its check (stage 1). Each caller gives the same outcome as before for every file but the crafted ones the owner accepted.
- **Tests.** A property test: over every fixture and seeded random files, whenever the estimate gives an answer it is no more than the length of qpdf's real listing, and it calls a file over only when qpdf's listing is over. Every fixture's reading outcome and every engine's output unchanged. `compress-json-bomb.pdf` turned away with no JSON asked of qpdf, timed against a reference measured in the same run (`CLAUDE.md` entries 53 and 54); the failing unit test passes without being loosened.

Out of scope, each with its reason:

- **Crafted files that take the doubt path** (encrypted object streams, filter chains, predictors, hybrid xrefs, a damaged xref, overlapping objects, repeated keys, large strings stored outside object streams): they still reach today's listing and are turned away by it, in about the same time as today (owner question 2). Strings outside object streams cannot grow the listing past the file's own size.
- **Listings large from names, numbers, keys or many small dictionaries rather than strings:** the estimate counts only strings, so it gives no early answer and today's listing turns such a file away as before (owner question 2). Those tokens cannot be counted surely: qpdf leaves out a dictionary entry whose value is `null`, so no token is sure to be written.
- **A browser without `DecompressionStream`, or a decompressor that fails:** no answer, and the listing runs as today.
- **Repair PDF's full `qpdf --check`** before its listing (about 3.8 s on the crafted file): the check is Repair's own judgement, not the listing.
- **Job-time listings that are not `listBounded`** (`readDictionaries`, `readPages`): a file whose listing passes the cap is turned away at reading, so no job reaches them from the page.
- Any change to the cap, the memory bound, the words, or which files are turned away.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: an early, guaranteed-low estimate of the listing's size, its doubt rules and bounds, which reading steps run it, and that it changes no outcome but the accepted crafted case and no request.

## Impact

- **Code:** new `src/engines/listing-estimate.ts` (pure: the cross-reference reader, the object-stream scan and the bound); `src/engines/qpdf-dicts.ts` (`listBounded` runs it first and becomes async); `src/engines/inspect.ts` and `src/engines/tools/repair-pdf.ts` (pass the file and the decompressor when their qpdf read was clean); `src/engines/types.ts` and `src/workers/libraries.ts` (a new `'always'` key for the browser's decompressor, which fetches nothing); `src/workers/tool.worker.ts`; `eslint.config.js` (engines may not use `DecompressionStream` or `CompressionStream` themselves); `scripts/check-worker.mjs`; `tests/unit/` (the property test, the timing test, the shared test tools); `tests/fixtures/README.md` (the crafted file's timing).
- **Where files are processed:** in the browser, in the tool worker. No network request is added; no request carries file contents, names or passwords.
- **Built files and weight:** no new built file and no new library request on any page; before a pick nothing changes; after a pick every PDF tool page fetches the estimate's code inside `inspect-*.js` (expected 2.5 to 3.5 KB gzip, measured at build, stop over 4 KB). When WebAssembly is fetched is unchanged. qpdf instances are unchanged.
- **Dependencies:** none. `DecompressionStream` is part of current Chrome, Firefox, Safari (16.4 and later) and Edge, and of Node 18 and later.
- **Page words:** none changed. **Privacy:** nothing changes; the Privacy draft needs no new sentence.
- **Owner decisions used** (9 Dec 2026): "Build early estimate first"; "Yes, accept". **Still open** (design "Owner questions"): (1) the browser's own decompressor rather than fflate; (2) crafted files on the doubt path keep today's time; (3) the extra reading time on files of very many object streams (measured at build); (4) the work budget of 256 MiB.
