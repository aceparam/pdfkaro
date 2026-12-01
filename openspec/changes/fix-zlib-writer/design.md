# Design

## Context

See proposal.md, "Why". Four shipped tools deflate data with fflate 0.8.3's streaming `Deflate` and no dictionary: `zlibDeflate` (`src/engines/zlib.ts`, level 9, pushed in 1 MiB pieces, header `78 DA`) for Compress PDF and Compress to a target size (`encodeLossless` in `shrink.ts`), Grayscale PDF (edited drawing instructions, `grayscale-pdf.ts` line 892) and WebP and TIFF to PDF (colour profiles, soft masks and lossless canvas pictures); and `deflateBands` (`webp-tiff-to-pdf.ts`, level 6, header `78 9C`, its own Adler-32) for WebP and TIFF to PDF's lossless TIFF pages, pushed in bands of about 4 MiB (`tiffBounds.bandBytes`). Extract images' `PngWriter` (`png.ts`, level 1, header `78 01`, pieces of at least 64 KiB) already stores its first 32 KiB and hands them to fflate as its dictionary (`add-extract-images` design decision 7). Image to PDF and Sign PDF only inflate; zips use fflate's one-shot `deflateSync`; pdf-lib's own streams use pako.

### Why the fault happens (fflate 0.8.3, `esm/index.mjs`)

The streaming class starts with a 98,304-byte buffer whose first 32,768 bytes are zeros and its state at `{ i: 32768, w: 32768, z: 32768 }` (data starts at buffer index 32,768). `dflt` caps a match's distance at `maxd = Math.min(32767, i)`, where `i` is the buffer index, not the data index, so for data positions below 32,767 a match may reach into the zeros before the data. The hash tables start at zero, and the "rarest 2-byte sequence" jump (`pimod = ti`, then `dif += imod - pimod & 32767`) can follow an unset `prev` entry into that region; where the data there would also be zero, the match is accepted. Once the buffer has wrapped (`this.b.set(this.b.subarray(-32768))`), the 32 KiB before any position are real data, so positions from 32,767 on are safe. With a full 32 KiB `dictionary`, the constructor copies it into those first 32,768 bytes, so every reachable byte is data the reader has already seen. The one-shot `deflateSync` indexes from the data's start (`maxd = min(32767, i)` with `i` a data index), so it cannot fault.

PDF.js fills missing history with zeros and reads the data as meant; zlib (Node, qpdf, and by their code Adobe Reader, Preview and Chrome's pdfium) refuses it. fflate's own `Inflate` refuses it too (error 3, "invalid distance"): measured 209 of 209 faulty streams refused, the most output before the refusal 5,540 bytes.

### Measured fault rates

All in Node with the engines' own code and every Flate stream of every output inflated by Node's zlib (scratch harness, not committed; the failing-first tests in tasks group 2 make these permanent).

**Through each real caller, before the fix** (30 seeds each):

| Caller | Input | Outcome before | Faulty |
| --- | --- | --- | --- |
| WebP and TIFF to PDF, `deflateBands` level 6 | 512×512 8-bit grey TIFF, random black and white pixels | refused picture in the PDF | 13 of 30 |
| same, colour and alpha bands | 512×512 RGBA TIFF, noise colour, alpha 0 or 255 | refused picture or mask | 13 of 30 |
| same | 512×512 document-like page (white, black word boxes) | — | 0 of 30 |
| WebP and TIFF to PDF, `zlibDeflate` level 9 | lossless WebP, black and white pixels | refused picture | 22 of 30 |
| same, soft mask | lossy WebP, alpha 0 or 255 | refused mask | 25 of 30 |
| same | lossless WebP document-like page | — | 0 of 30 |
| same, committed fixtures | `rgba-associated.tif` | refused soft mask, every run | 1 of 14 fixtures tried |
| Compress PDF, `encodeLossless` | 834×834 grey, black and white 2-pixel blocks, stored uncompressed, scaled 2 to 1 on a 200-point page | job fails, qpdf exit 2 | 25 of 30 |
| same | the same in RGB | job fails | 25 of 30 |
| same | 834×834 document-like grey scan | job fails | 2 of 30 |
| same | 1024×1024 grey 4-pixel blocks, Node-deflated at level 9 | 2 of 30 encodes faulty but not smaller than the original, so dropped; no failure | 0 of 30 |
| Compress to a target size, 100 KB and 500 KB | 1668×1668 grey 4-pixel blocks | job fails | 25 of 30 each (51 of 180 encodes) |
| same | the same in RGB | job fails | 25 of 30 each (50 of 180) |
| Grayscale PDF | 64 KiB of drawing instructions; of text with two-byte binary codes (high byte 0); with a 128×128 black-and-white inline picture | — | 0 of 30 each |

qpdf's `--check` passes a PDF whose picture zlib refuses (exit 0: it does not decode pictures), so WebP and TIFF to PDF's bad files reach the visitor silently. Compress PDF and Compress to a target size write with `--recompress-flate`, so qpdf decodes the new picture, refuses it and stops with exit 2: the visitor sees the job fail.

**Direct, `Deflate` alone, 64 KiB, 100 trials:** two-valued 0/255 data L1 6, L6 42, L9 62; one leading `A` then two-valued 0 (level 9); one leading 255 then two-valued L1 9, L6 29, L9 28; a leading 0 then two-valued L6 10, L9 9; PNG rows of two values (filter byte 0) 64 wide L6 17, L9 20; noise, photo-like, plain letters, 10% zeros among letters, four grey values, 3,000 zero bytes then noise or two values: 0 at every level. In a 32 MiB benchmark, document-like data (5% zeros among 255) faulted once at level 9. So the fault needs data that is close to two-valued from its first bytes; drawing instructions start with an operator, which is why Grayscale PDF showed none, but the code is the same and is fixed with the rest.

## Goals / Non-Goals

**Goals:** no engine ever hands out zlib data a strict reader refuses; one copy of the fix; every output that was readable stays byte for byte as it was; tests that read every Flate output with a strict reader.

**Non-Goals:** changing compression levels or piece sizes; any change to how fflate is loaded or which files a page fetches; a qpdf check that decodes every picture (see Risks); fixing files already downloaded (owner question F1).

## Decisions

### 1. Check fflate's output, and store the first 32 KiB only when it faulted

The planned fix was to always write the first 32 KiB as a stored block and give them to fflate as its dictionary, as the PNG writer does. It was built in the scratch tree and measured on every fixture (each tool's output size before and after):

| Tool | Always stored | Check, then store only on a fault (chosen) |
| --- | --- | --- |
| WebP and TIFF to PDF | +31.9% over 82 outputs; small pages from about 880 B to 10,038 B; `scan-g4.tif` 1,051 to 33,713 B; `g4-a4-600dpi.tif` +32 KB | 81 of 82 byte for byte; `rgba-associated.tif` 3,885 to 12,868 B (its mask faulted) |
| Grayscale PDF | +5.7%; `text.pdf` 3,826 to 23,223 B (every small drawing stream stored whole); `multilingual.pdf` +38%; `pages-500.pdf` +8% | 23 of 23 the same apart from the trailer `/ID` |
| Compress PDF | +7.4%: `compress-lossless.pdf` +70%, `compress-scans.pdf` +10%, because a new picture now looked larger than the old and was dropped | 21 of 21 the same apart from `/ID` |
| Compress to a target size | +13.8%: `compress-scans.pdf` at 100 KB went from 80,107 B (reached) to 109,678 B (missed), the estimates each 32 KiB larger | 4 of 4 the same apart from `/ID` |
| Extract images | unchanged (already stored) | 9 of 41 byte for byte, 32 smaller: 1,198,208 to 827,835 B in all (−31%); e.g. `scanned.pdf`'s pictures 35,246 to 2,467 B |

Always storing breaks "Leaves alone what it was not asked to change", the owner's Grayscale decision that the file "stays about the same size", and Compress to a target size's results. So the writer runs fflate's streaming `Deflate` as today, checks its output with fflate's own `Inflate` against the input until the first 32 KiB are confirmed, and only then hands anything on. On a refusal or a difference, everything held is dropped and the stream is written again with the first 32 KiB stored and given to fflate as its dictionary, the PNG writer's fix moved here. Output differs from today only where today's was unreadable, plus Extract images' PNGs, which no longer pay for a stored block they did not need.

Alternatives considered:
- **fflate's one-shot `deflateSync`:** correct by construction, but it allocates an output buffer the size of the input (up to 3 × 64 MiB for a Grayscale drawing stream, whose Node peak is already at the 1.19 GB ceiling, `CLAUDE.md` entry 32), and it cannot serve the PNG writer or `deflateBands`, which never hold a whole picture. A second code path for small inputs only would leave two fixes.
- **A newer fflate:** none; 0.8.3 is `latest` (checked 1 Dec 2026).
- **Patching or vendoring fflate** (cap `maxd` at the data's start): changes a dependency's code against its lockfile hash, needs a patch step in the build and a `LICENSES.md` note, and must be redone on every upgrade. Not proposed; an upstream report is for later.
- **The browser's `CompressionStream`:** asynchronous, its output differs between browsers, and Node's would be tested instead of the visitor's.
- **Checking the whole stream at run time:** see decision 3.

### 2. Only the first 32 KiB can fault

From the source (Context): a match made at data position `p` reaches at most `p − 32767` in data terms only while `p < 32767`; past that, and after any buffer wrap, the 32 KiB before are data. Measured: in 209 faulty 200,000-byte streams fflate's `Inflate` refused after at most 5,540 bytes of output; data whose two-valued part starts after 30,000 or 33,000 bytes of other data never faulted in 400 trials. A unit test pins `fflate`'s version at 0.8.3 (`node_modules/fflate/package.json`), so any upgrade fails a test whose message says to re-read this decision and run the strict-reader trials again before changing the pin.

### 3. What the writer holds, checks and gives

`ZlibWriter(fflate: { Inflate, Deflate }, level: 1 | 6 | 9, ondata: (piece) => void)` in `zlib.ts`, with `push(data, final = false)` and `finish()`:

- **Trying:** each push goes to fflate's `Deflate` (no dictionary). Each piece fflate gives is held and pushed into fflate's `Inflate` (the checker), whose output is compared byte for byte with the input pushed so far. The input is referred to while the push runs and copied only if the check is still open when `push` returns (callers reuse their buffers: the PNG writer's gather buffer), so in the usual case, where the first push already holds 32 KiB and fflate flushes it within that push, nothing is copied.
- **Confirmed:** once the checker has given back at least 32,768 matching bytes, or the stream has ended and the checker reached its final block with exactly the input's length, the zlib header (`78 01`, `78 9C` or `78 DA` by level, as each caller writes today) and the held pieces go to `ondata` in order, the checker and held data are let go, and fflate's later pieces go straight to `ondata`. The checker is not run past that point (decision 2); checking the whole stream at run time was measured to add 3% to 38% of deflate time at levels 6 and 9 and up to 82% at level 1 (Extract images' level, chosen against hostile data), so whole-stream checking is done by the tests (decision 6), not on visitors' machines.
- **Fallen back:** on a refusal, a difference, or an end where the checker did not finish, the held pieces and the first `Deflate` are dropped and the held input is written again: one stored block of the first 32 KiB (the final block if that is all the data), then a new `Deflate` with those 32 KiB as `dictionary` for the rest, its pieces straight to `ondata`. When fewer than 32 KiB have come and the stream has not ended, the writer keeps gathering until it has 32 KiB or the end, so the dictionary is always the full window (a shorter one would sit after zeros again).
- **End:** the Adler-32 of all input (the rolling `Adler32` already in `zlib.ts`) as the last piece. A push after the end throws the module's new fixed sentence, "A zlib stream was given more data after its end."; the checker's own errors never leave the writer.
- **Memory:** the copied input and held pieces are bounded by the first pushes until 32 KiB are confirmed: at most one 1 MiB piece for `zlibDeflate`, one 64 KiB piece for the PNG writer, one band of about 4 MiB for each of `deflateBands`' two writers. A fallback deflates at most those bytes again.
- **Limits:** callers count what `ondata` gives, as today (`deflateBands`' `OutputLimit`, the PNG writer's room). Held pieces are counted when released, which can be up to one push later than today; the limit itself is unchanged and is still checked before any piece is kept.

### 4. Correctness without byte identity in general

Outputs are byte for byte today's wherever fflate did not fault (measured on every fixture; table in decision 1); where it faulted they differ, and Extract images' PNGs differ. Correctness is shown by: (a) every output Flate stream inflated by Node's zlib equals the input, over many seeds and levels and push sizes for the writer alone, and through each real caller; (b) the existing tests of each tool (pixels drawn by PDF.js, samples compared with qpdf's decoding, Extract images' sample-for-sample checks) passing unchanged; (c) the fixture comparison re-run on the built branch and recorded in the pull request.

### 5. Call sites

- `zlibDeflate(data, fflate)` builds on the writer at level 9 with 1 MiB pushes and joins the pieces (unchanged result where fflate did not fault).
- `deflateBands(fflate, limit)` builds on it at level 6; its own Adler-32 and the `Level6` cast go (`DeflateClass` names level 6).
- `PngWriter(shape, fflate, room)` builds on it at level 1; its own stored-block code, `first` flag, `windowBytes` export and header framing go; each piece becomes an `IDAT` as before; `faxPng` takes fflate.
- `encodeLossless(decoded, size, fflate)` in `shrink.ts`; `compress-to-target.ts` passes `fflate` to `lossless.encode`; `grayscale-pdf.ts` passes `{ Inflate, Deflate }`; `webp-tiff-to-pdf.ts` passes `writer.fflate`; `extract-images.ts` passes `fflate`. Every engine already receives fflate's `Inflate` and `Deflate` from the worker, so `src/workers/` does not change.

### 6. Tests

- **Failing first, through each real caller,** committed before the fix with the faulty outcomes they show (WebP and TIFF to PDF on `rgba-associated.tif` and on made black-and-white and alpha pictures; Compress PDF and Compress to a target size on made black-and-white scans, which fail with qpdf exit 2; the writer alone on two-valued data at levels 1, 6 and 9). Grayscale PDF has no failing case; its test checks every edited stream strictly on made two-valued drawing data and the fixtures.
- **A shared helper, `tests/unit/strict-flate.ts`:** every `/FlateDecode` stream in a PDF inflated by Node's zlib, giving the count and any refusal; and the same for PNG `IDAT` data. Every engine test that loops over `tests/fixtures/` for the five tools calls it, so a refused stream fails the fixture loop, which it did not before (the WebP and TIFF loop drew `rgba-associated.tif` with PDF.js only).
- **The writer:** strict-readable output equal to the input over at least 300 seeds of two-valued data at each level and push size (1 byte, 1,000 bytes, 64 KiB, 1 MiB, one push); byte-identical to fflate's own output plus header and Adler-32 when it did not fault; the fallback's stored block and full 32 KiB dictionary when fewer than 32 KiB came before a fault; empty data; pieces never handed on before confirmation; a push after the end; the fixed sentence; the version pin.
- **A browser test:** `tests/e2e/webp-tiff-to-pdf.spec.ts` converts `rgba-associated.tif` in the built site and inflates every Flate stream of the download with Node's zlib, so the worker's built code is checked, not only the source.

### 7. The worker and late loading

No change: the writer lives in `zlib.ts`, already its own built file (`zlib-*.js`), fetched after a pick by the same pages as before; `check:worker` keeps it out of the worker file by its fixed sentences, and the new sentence is added to that list. No WebAssembly timing changes.

### 8. Built files, page weight and requests

Measured with the scratch build (production build, gzip −9): `zlib-*.js` 2,066 → 4,512 B (1,020 → 1,863 B gzip, +843 B); `webp-tiff-to-pdf-*.js` 10,983 → 10,871 B gzip; `extract-images-*.js` 7,522 → 7,304 B gzip; the most fetched after a pick 2,084.4 → 2,084.9 KB. The same seven built files import `zlib-*.js` before and after (the picture reader, the picture steps, the content reader, Grayscale PDF, Repair PDF, Extract images and WebP and TIFF to PDF), so every page fetches the same list of files; page weight before a pick is unchanged (no island changes). `scripts/page-weight.mjs`' description of `zlib` gains WebP and TIFF to PDF, which already fetches it.

### 9. Time

Benchmarks in Node, best of three, old `zlibDeflate` against the writer: 4 MiB photo-like 54.6 → 48.7 ms, document-like 129.1 → 130.3 ms, drawing-like text 1,297 → 1,349 ms; 32 MiB 254 → 266, 1,113 → 1,068, 10,880 → 11,159 ms; 64 KiB 3–15 ms, up to about +3 ms a stream. A fallback costs one more deflate of the first push (two-valued 4 MiB 380 → 460 ms). Over every fixture, total engine time changed within noise: Compress PDF 34.8 → 31.0 s, Compress to a target size 58.4 → 56.6 s, Grayscale PDF 18.4 → 18.1 s (`pages-500.pdf` 647 → 643 ms, 500 drawing streams), Extract images 17.4 → 17.2 s, WebP and TIFF to PDF 22.0 → 20.7 s. Task 4.2 measures the largest files against their recorded times and memory ceilings.

## Threats considered

- **A hostile file shaped to make fflate fault** (two-valued pictures, masks): each stream falls back at most once, redoing at most its first push; no new unbounded memory or time.
- **A hostile file making many small streams:** the writer's fixed cost per stream (a checker and at most one held piece) adds about 3 ms at worst per 64 KiB stream and was within noise over 500 drawing streams; every tool's existing caps on stream counts still apply.
- **Oversized files:** the limits each caller counts are unchanged; held data is bounded by one push (decision 3).
- **Hostile file names, passwords, contents in errors:** the writer sees only bytes an engine made; its one error is a fixed sentence; no request, no console output.
- **A future fflate that faults elsewhere:** the version pin and the strict checks in every fixture loop.

## Risks / Trade-offs

- **Byte identity is not general:** a stream that faulted, and Extract images' PNGs, change → the fixture comparison and the tools' own pixel and sample tests show the decoded data is unchanged.
- **Files already downloaded** from WebP and TIFF to PDF may hold a refused picture → owner question F1; the site has not launched, so only the preview could have made them.
- **`qpdf --check` does not decode pictures,** so a writing tool's own check would not have caught this → covered here by tests for these writers; a strict decode check of every written stream in every writing tool is for later, with the `--check` cost question (`CLAUDE.md` entries 32, 34).
- **The check costs a little time on every stream** (decision 9) → within noise on the fixtures; the largest files are measured in task 4.2.
- **The readers are named from their code, not opened:** Adobe Reader, Preview and Chrome's pdfium use zlib; the hand checks in issue #7 confirm the old file is refused and the new one opens.

## Migration Plan

None: engines are loaded fresh by each page; there is no stored state. Rollback is reverting the pull request.
