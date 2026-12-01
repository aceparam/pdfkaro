# Proposal

## Why

This is a fix to shipped behaviour, not a tool, as `add-content-reader` was a shared piece and not a tool. It takes no catalogue position and starts no phase work; it was named as the next change in `add-extract-images` ("Found, not changed"; `CLAUDE.md` entry 39, "Left for later").

fflate 0.8.3's streaming `Deflate`, with no dictionary, starts with 32 KiB of zeros in its buffer before the data and lets a match reach back up to 32,767 bytes from any position, so for data in the first 32 KiB a match can point before the data's start. A strict zlib reader refuses such data ("invalid distance too far back"). PDF.js reads it, filling the missing bytes with zeros, so every test that draws an output with PDF.js passed. `add-extract-images` found it in its PNG writer and worked around it there (design decision 7). Two shipped writers still stream through the same `Deflate` with no dictionary:

- `zlibDeflate` in `src/engines/zlib.ts` (level 9), called by Compress PDF and Compress to a target size (scaled lossless pictures, through `encodeLossless` in `shrink.ts`), Grayscale PDF (edited drawing instructions) and WebP and TIFF to PDF (lossless canvas pictures, soft masks and colour profiles);
- `deflateBands` in `src/engines/tools/webp-tiff-to-pdf.ts` (level 6, its own Adler-32), WebP and TIFF to PDF's lossless TIFF pages.

Measured in this change through each real caller, every output inflated with Node's zlib (design, "Measured fault rates"):

| Tool | What reached the visitor | Measured |
| --- | --- | --- |
| WebP and TIFF to PDF | A PDF whose picture a strict reader refuses; no error anywhere (pdf-lib writes the stream as given, and `qpdf --check` does not decode pictures) | 512 by 512 black-and-white TIFF pages 13 of 30 files; RGBA TIFFs with a two-value alpha 13 of 30; lossless black-and-white WebPs 22 of 30; WebPs with a two-value alpha 25 of 30; the committed fixture `rgba-associated.tif` every time; document-like pages 0 of 30 |
| Compress PDF | The job fails: qpdf's `--recompress-flate` decodes the new picture with zlib and stops with exit 2, "qpdf could not write the new file (exit 2)." | 834 by 834 black-and-white scans scaled 2 to 1, grey and RGB, 25 of 30 each; a document-like scan 2 of 30 |
| Compress to a target size | The same failure | 1668 by 1668 black-and-white scans at 100 KB and 500 KB, 25 of 30 each (51 of 180 encodes faulty) |
| Grayscale PDF | None measured | 0 of 30 on drawing instructions, binary character codes and an inline black-and-white picture; the fault was seen only on data two-valued from its first bytes, which a drawing stream never is (it starts with an operator) |

The exposure is real for every tool but Grayscale, and that tool shares the same code. `SPEC.md` "Definition of done", "Each tool" asks that output "opens without warnings in Chrome, Firefox, Adobe Reader and macOS Preview", and "What we are building", rule 4, that a tool not produce a broken result.

## What Changes

- **One shared streaming zlib writer in `src/engines/zlib.ts`** (`ZlibWriter`), taking fflate's `Inflate` and `Deflate` as arguments as the module does today, a level (1, 6 or 9) and a callback for each piece: the zlib header, then fflate's streaming output exactly as today, checked as it comes by fflate's own `Inflate` (which refuses a distance past the start, measured: 209 of 209 faulty streams) against the input it was given, until the first 32 KiB have been confirmed; on a refusal or a difference, the pieces held so far are dropped and the stream is written again with the first 32 KiB as one stored block given to fflate as its dictionary (the shipped PNG writer's fix, moved here); a rolling `Adler32` at the end. Nothing is handed on before the check passes, so no faulty piece ever leaves the writer. Only the first 32 KiB can hold a faulty match (design decision 2, from fflate's source and measured), so the check holds at most the first pushed pieces and is never longer than they are.
- **`zlibDeflate`, `deflateBands` and `PngWriter` all write through it,** so there is one copy of the fix. `deflateBands`' own Adler-32 and the PNG writer's own stored-block code are removed. Their signatures take fflate's `{ Inflate, Deflate }` instead of `Deflate` alone (callers already hold both: `shrink.ts`, `compress-to-target.ts`, `grayscale-pdf.ts`, `webp-tiff-to-pdf.ts`, `extract-images.ts`, `png.ts`). `DeflateClass` names level 6, so `deflateBands`' cast goes.
- **Outputs stay byte for byte as they were wherever fflate did not fault** (design decision 4): measured over every fixture, every Compress PDF, Compress to a target size, Grayscale PDF and WebP and TIFF to PDF output is identical (the trailer `/ID`, which qpdf writes afresh on every run, aside) except `rgba-associated.tif`, whose refused soft mask is now readable; Extract images' PNGs become smaller where the stored first block is no longer needed. Where fflate faulted, the stream costs at most 32 KiB more than fflate's own output would have.
- **Tests that would have caught it:** failing-first unit tests through each real caller (many seeds, data two-valued from its first bytes, alpha masks, black-and-white scans), each output inflated by Node's strict zlib; every engine test loop over `tests/fixtures/` that writes Flate data gains the same strict check of every Flate stream (`tests/unit/strict-flate.ts`, a shared helper); a unit test pins fflate's version, so an upgrade must re-read decision 2; the existing PNG test of 300 small pictures stays; a browser test checks that WebP and TIFF to PDF's built worker gives a strict-readable file for `rgba-associated.tif`.
- **Built files:** `zlib-*.js` grows by the writer (measured in a build, design decision 8); no other built file and no tool's list of fetched files changes; page weight before a pick does not change.
- **Hand checks owed in issue #7:** the outputs of Compress PDF, Compress to a target size, Grayscale PDF and WebP and TIFF to PDF (and an Extract images PNG) reopened in Adobe Reader, macOS Preview, Firefox and Chrome, including the before-and-after files of `rgba-associated.tif`.

### Scope

- **A fix to shared engine code,** with the call-site changes it needs. No tool, page, component, registry entry, option, failure kind, page text or dependency. No change to Image to PDF or Sign PDF (they only inflate). No request.
- **Out of scope:**
  - fflate itself: no newer release exists (0.8.3 is `latest`); patching or vendoring it is not proposed (design decision 1, alternatives);
  - fflate's one-shot `deflateSync`, used by `zipSync` for Split PDF's, PDF to JPG and PNG's and Extract images' zips: measured never to fault, and it reads the data whole, so it is left as it is;
  - pako inside pdf-lib (Image to PDF, Sign PDF, WebP and TIFF to PDF's page objects): a port of zlib, not affected;
  - the Changes and Known problems pages (the owner's to write; owner question F1);
  - a qpdf check that decodes pictures in every writing tool (named for later, design "Risks").

### `SPEC.md` sections

- "Definition of done", "Each tool": "Produces a correct result for every file in the test set", "Output passes `qpdf --check` and opens without warnings in Chrome, Firefox, Adobe Reader and macOS Preview", "Leaves alone what it was not asked to change", "Has unit tests for its engine".
- "What we are building", rule 4, "Honest about limits": no broken result.
- "Architecture and tech stack", "Rules for the code" 2 (engines are pure functions, unit tested in Node), 3 and 4 (the writer runs only inside engines in the worker, loaded late with fflate, which each affected tool already loads).
- "Repo layout": `src/engines/`, shared steps beside the tools.
- "Privacy, limits and security": "Browser tools" (no request; the writer's one new error has a fixed sentence holding nothing of the file).
- "Build phases": not a tool, so no catalogue position; done between Phase 2 tools, as `add-content-reader` and the refactors in entries 27, 29, 33 and 36 were.
- "States every tool handles", "Tool page anatomy", keyboard and screen reader use: do not apply, nothing on a page changes.

## Where files are processed, and new requests

Unchanged: in the tool worker, inside each engine, on bytes the engine already holds. fflate's `Inflate` is already in the fflate object every affected engine is given (`src/workers/tool.worker.ts`), so no library, worker message or request is added, and every page fetches the same files as before (design decision 8).

## Open decisions and owner questions touched

- **Already-downloaded files** (owner question F1, new): files made by WebP and TIFF to PDF since PR #49 (30 Nov 2026) may hold a picture that Adobe Reader or Preview refuses, and a Compress PDF or Compress to a target size job on such scans failed. The site has not launched; only the public, `noindex` preview could have made them. Should the Changes page (the owner's) say so once written? Default: nothing on any page from this change; the agent writes no Changes or Known problems text.
- **Hand checks** (issue #7): the four readers on each tool's output. Default: added to issue #7 as listed above; this change cannot say Adobe Reader and Preview refuse the old files until someone opens one (they are the readers most likely to, being zlib-based; Chrome's pdfium likewise; not checked by the agent).
- **"Leaves alone what it was not asked to change"**: every output is unchanged except where it was faulty, or, for Extract images, where a PNG no longer needs its stored first block (smaller, same pixels). No owner decision needed.
- **Shared pieces in tool pull requests** (waiting for the owner): this change is its own pull request, as `SPEC.md` prefers.
- **Uniform requests** (`add-uniform-requests`): no page's set of fetched files changes; `zlib-*.js` grows by the bytes in decision 8.
- **Licence, server host, money, analytics, AI tools, domain:** not touched. No dependency.
- **The agent's own choices,** named in the pull request: check-then-fall-back over always storing the first 32 KiB (measured costs in design decision 1); checking the first 32 KiB only, not the whole stream, at run time (decision 3); the version pin on fflate; the shared strict-check test helper.

No open decision needs more than its assumed default.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: a new requirement that every zlib stream an engine writes is read whole and alike by strict zlib readers, with scenarios through each tool that writes one; the "Shared zlib steps" requirement changed so deflating goes through one shared writer and outputs stay byte for byte where they were readable.

## Impact

- **Changed code:** `src/engines/zlib.ts` (`ZlibWriter`, `zlibDeflate` on it, `DeflateClass` level 6, one fixed sentence); `src/engines/png.ts` (`PngWriter` on the writer, its stored-block code and `windowBytes` removed, `faxPng` takes fflate); `src/engines/tools/webp-tiff-to-pdf.ts` (`deflateBands` on the writer, its Adler-32 and cast removed, call sites); `src/engines/shrink.ts` (`encodeLossless` takes fflate); `src/engines/tools/compress-to-target.ts`, `grayscale-pdf.ts`, `extract-images.ts` (call sites); `scripts/check-worker.mjs` (the writer's sentence among `zlib.ts`'s); `scripts/page-weight.mjs` (`zlib`'s description names WebP and TIFF to PDF if the build shows it fetches the file).
- **Tests:** `tests/unit/zlib.test.ts` (the writer: strict-readable over many seeds and levels, byte-identical to fflate's own output when it does not fault, fallback output, pieces and limits, every push size, empty data, the fixed sentence, the version pin); `tests/unit/strict-flate.ts` (new helper); the fixture loops in `compress-pdf.test.ts`, `compress-to-target.test.ts`, `grayscale-pdf.test.ts`, `webp-tiff-to-pdf.test.ts` and `extract-images` tests gain strict checks; new failing-first tests per caller; `png.test.ts`, `target-helpers.ts` and the `deflateBands` tests change in argument lines; `tests/e2e/webp-tiff-to-pdf.spec.ts` one strict-readable download.
- **Every other tool:** no change in behaviour, output or fetched files.
