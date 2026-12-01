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

| Tool | Always stored | Check, then store only on a fault (chosen, as revised at stage 1) |
| --- | --- | --- |
| WebP and TIFF to PDF | +31.9% over 82 outputs; small pages from about 880 B to 10,038 B; `scan-g4.tif` 1,051 to 33,713 B; `g4-a4-600dpi.tif` +32 KB | 79 of 82 byte for byte; `big-lossless.webp` 66,989 → 67,009 B and `g4-a4-600dpi.tif` 23,649 → 23,527 B with the same decoded data (their first piece is over 64 KiB, decision 3); `rgba-associated.tif` 3,885 → 12,868 B (its mask faulted) |
| Grayscale PDF | +5.7%; `text.pdf` 3,826 to 23,223 B (every small drawing stream stored whole); `multilingual.pdf` +38%; `pages-500.pdf` +8% | 23 of 23 the same apart from the trailer `/ID` |
| Compress PDF | +7.4%: `compress-lossless.pdf` +70%, `compress-scans.pdf` +10%, because a new picture now looked larger than the old and was dropped | 21 of 21 the same apart from `/ID` |
| Compress to a target size | +13.8%: `compress-scans.pdf` at 100 KB went from 80,107 B (reached) to 109,678 B (missed), the estimates each 32 KiB larger | 4 of 4 the same apart from `/ID` (151 runs give no file, before and after) |
| Extract images | unchanged (already stored) | 31 of 41 byte for byte (pictures of at most 32 KiB of rows stay one stored block, decision 5); 10 larger pictures smaller and different in bytes; 1,198,208 → 882,015 B in all (−26%) |

Always storing breaks "Leaves alone what it was not asked to change", the owner's Grayscale decision that the file "stays about the same size", and Compress to a target size's results. So the writer runs fflate's streaming `Deflate` as today, checks the first 32 KiB of its output with fflate's own `Inflate`, and hands nothing on until they are confirmed. On a refusal or a difference, the first attempt is dropped and the stream is written again from the data still in hand, with its first 32 KiB stored and given to fflate as its dictionary, the PNG writer's fix moved here. Output differs from today only where today's was unreadable, where a stream's first piece was over 64 KiB (same data, size within 0.6% on the fixtures), and for Extract images' PNGs over 32 KiB of rows, which no longer pay for a stored block they did not need.

Alternatives considered:
- **fflate's one-shot `deflateSync`:** correct by construction, but it allocates an output buffer the size of the input (up to 3 × 64 MiB for a Grayscale drawing stream, whose Node peak is already at the 1.19 GB ceiling, `CLAUDE.md` entry 32), and it cannot serve the PNG writer or `deflateBands`, which never hold a whole picture. A second code path for small inputs only would leave two fixes.
- **A newer fflate:** none; 0.8.3 is `latest` (checked 1 Dec 2026).
- **Patching or vendoring fflate** (cap `maxd` at the data's start): changes a dependency's code against its lockfile hash, needs a patch step in the build and a `LICENSES.md` note, and must be redone on every upgrade. Not proposed; an upstream report is for later.
- **The browser's `CompressionStream`:** asynchronous, its output differs between browsers, and Node's would be tested instead of the visitor's.
- **Checking the whole stream at run time:** adds 3% to 38% of deflate time at levels 6 and 9 and up to 82% at level 1 (measured), for no gain (decision 2); whole streams are checked by the tests (decision 6).
- **Checking the whole first push** (the first plan of this change): a fault wasted the deflate of the whole first push, up to a 4 MiB band; 16 two-valued 2048×2048 TIFF pages went from 16.2 s to 22.0 s. Dropped at stage 1 for decision 3's 64 KiB first try.

### 2. Only the first 32 KiB can fault

From the source (Context): a match made at data position `p` reaches at most `p − 32767` in data terms only while `p < 32767`; past that, and after any buffer wrap, the 32 KiB before are data. Measured: in 209 faulty 200,000-byte streams fflate's `Inflate` refused after at most 5,540 bytes of output; data whose two-valued part starts after 30,000 or 33,000 bytes of other data never faulted in 400 trials. A unit test pins `fflate`'s version at 0.8.3 (`node_modules/fflate/package.json`), so any upgrade fails a test whose message says to re-read this decision and run the strict-reader trials again before changing the pin.

### 3. What the writer holds, checks and gives

`ZlibWriter(fflate: Fflate, level: 1 | 6 | 9, ondata: (piece) => void, options?: { size?: number })` in `zlib.ts`, with `push(data, final = false)`, `finish()` and a read-only `fellBack` flag for tests. Constants: `windowBytes` 32,768; `tryBytes` 65,536; `checkSlice` 8,192.

- **Trying:** the first `windowBytes` of input are copied into the writer's own 32 KiB window, the only bytes the check compares against. fflate's `Deflate` (no dictionary) is given at most the first `tryBytes` of the first push; each piece it gives is held, and fed to fflate's `Inflate` (the checker) in slices of `checkSlice` bytes, whose output is compared with the window. The checker stops as soon as 32,768 matching bytes have come back; nothing past them is inflated or compared. Because fflate flushes once 8 KiB past its last flush, a first try of `tryBytes` always yields at least 32 KiB of output, so the check closes within it; a fault costs at most one deflate of 64 KiB.
- **Confirmed:** once 32,768 bytes match, or the stream ended and the checker reached its final block with exactly the input's length, the zlib header (`78 01`, `78 9C` or `78 DA` by level, as each caller writes today) and the held pieces go to `ondata` in order, the checker and copies are let go, the rest of the first push goes to the same `Deflate`, and later pieces go straight to `ondata` unchecked (decision 2). A stream whose first push is at most 64 KiB is therefore byte for byte what fflate wrote before; one whose first push is larger is split once at 64 KiB, which moves fflate's block boundaries but not the data.
- **Copy on return:** the caller's data is used in place while `push` runs; only if the check is still open when `push` returns (pushes shorter than about 40 KiB in all) is that push copied, as callers reuse their buffers (the PNG writer's gather buffer, the TIFF bands).
- **Fallen back:** on a refusal, a difference, or an end where the checker did not finish, the first `Deflate`, the checker and the held pieces are dropped, and the stream is written again from the data in hand (the copies and the current push): one stored block of the first 32 KiB (the final block if that is all the data), then a new `Deflate` with those 32 KiB as `dictionary` for the rest, its pieces straight to `ondata`. When fewer than 32 KiB have come and the stream has not ended, the writer keeps gathering until it has 32 KiB or the end, so the dictionary is always the full window (a shorter one would sit after zeros again). A stream of under 32 KiB that falls back is therefore stored whole: on the fault-shaped TIFF of 2,000 two-valued 128×128 pages, 808 pages fell back and the file grew from 6.4 MB (with 808 refused pictures) to 17.5 MB (decision 9).
- **Known small size:** a caller that knows its stream's whole length (`options.size`) and gives at most 32 KiB gets one stored block, with no compressor or checker, as the PNG writer does today. Only the PNG writer passes it (decision 5); the others would grow (an ICC profile, a small drawing stream).
- **End:** the Adler-32 of all input (the rolling `Adler32` already in `zlib.ts`) as the last piece. A push after the end throws the module's new fixed sentence, "A zlib stream was given more data after its end."; the checker's own errors never leave the writer.
- **Memory, per writer while the check is open:** the 32 KiB window; the copies of earlier pushes, under about 40 KiB; the held output of at most the first 64 KiB of input (about 64 KiB); fflate's `Deflate` buffers as before (98 KiB buffer, 64 KiB chain table, its hash table and a 100 KB symbol array per flush); and the checker's output buffer, which holds at most 32 KiB plus what one 8 KiB slice inflates to (about 8 MiB for an all-zero stream at deflate's 1,032-to-1 limit, about 40 KiB for real data). Once confirmed, only fflate's own buffers remain, as today. Measured peaks (decision 9) moved within run-to-run noise.
- **Limits:** callers count what `ondata` gives, as today (`deflateBands`' `OutputLimit`, the PNG writer's room). Held pieces are counted when released, at most 64 KiB of input later than today; the limit itself is unchanged.

### 4. Correctness without byte identity in general

Outputs are byte for byte today's wherever fflate did not fault and the first piece was at most 64 KiB, and the same data otherwise (table in decision 1). Correctness is shown by: (a) every output Flate stream inflated by Node's zlib equals the input, over many seeds, levels and push sizes for the writer alone (prototype: 0 refused of 2,160 two-valued streams at levels 1, 6 and 9 and nine push sizes, of which 856 fell back, with and without the 64 KiB first try; no fallback on data two-valued only after 40,000 bytes; 50 of 50 non-faulting streams byte for byte fflate's own output when pushed whole within 64 KiB), and through each real caller; (b) the existing tests of each tool (pixels drawn by PDF.js, samples compared with qpdf's decoding, Extract images' sample-for-sample checks) passing unchanged; (c) Extract images' PNGs holding the same rows as before (task 3.3); (d) the fixture comparison re-run on the branch and recorded in the pull request.

### 5. Call sites

- `zlibDeflate(data, fflate)` builds on the writer at level 9 with 1 MiB pushes and joins the pieces (unchanged result where fflate did not fault).
- `deflateBands(fflate, limit)` builds on it at level 6; its own Adler-32 and the `Level6` cast go (`DeflateClass` names level 6).
- `PngWriter(shape, fflate, room)` builds on it at level 1, passing its known size `(rowBytes + 1) × height`, so a picture of at most 32 KiB of rows stays one stored block, byte for byte as today; its own stored-block code, `first` flag, `windowBytes` export and header framing go; each piece becomes an `IDAT` as before; `faxPng` takes fflate.
- `encodeLossless(decoded, size, fflate)` in `shrink.ts`; `compress-to-target.ts` passes `fflate` to `lossless.encode`; `grayscale-pdf.ts` passes `{ Inflate, Deflate }`; `webp-tiff-to-pdf.ts` passes `writer.fflate`; `extract-images.ts` passes `fflate`. Every signature uses the exported `Fflate` type from `zlib.ts`; `webp-tiff-to-pdf.ts`' private copy of it and `png.ts`' inline shape go. Every engine already receives fflate's `Inflate` and `Deflate` from the worker, so `src/workers/` does not change.

### 6. Tests

- **Failing first, through each real caller,** committed before the fix with the faulty outcomes they show (WebP and TIFF to PDF on `rgba-associated.tif` and on made black-and-white and alpha pictures; Compress PDF and Compress to a target size on made black-and-white scans, which fail with qpdf exit 2; the writer alone on two-valued data at levels 1, 6 and 9). Grayscale PDF has no failing case; its test checks every edited stream strictly on made two-valued drawing data and the fixtures.
- **A shared helper, `tests/unit/strict-flate.ts`:** every `/FlateDecode` stream in a PDF inflated by Node's zlib, giving the count and any refusal; and the same for PNG `IDAT` data. Every engine test that loops over `tests/fixtures/` for the five tools calls it, so a refused stream fails the fixture loop, which it did not before (the WebP and TIFF loop drew `rgba-associated.tif` with PDF.js only).
- **The writer:** strict-readable output equal to the input over at least 300 seeds of two-valued data at each level and push size (1 byte, 1,000, 8,193, 32,768, 64 KiB, 70,000, 163,841 bytes, 1 MiB, one push), and on data two-valued only after its first 40,000 bytes (no fallback expected); these trials are the ones the version pin's message names; byte-identical to fflate's own output plus header and Adler-32 when it did not fault and the first push is at most 64 KiB; the fallback's stored block and full 32 KiB dictionary when fewer than 32 KiB came before a fault; a known size of at most 32 KiB gives one stored block; empty data; pieces never handed on before confirmation; the checker never given more than 32 KiB plus one slice (a counting `Inflate`); a push after the end; the fixed sentence. Fallbacks are read from the instance's `fellBack` flag, never a shared counter.
- **A browser test:** `tests/e2e/webp-tiff-to-pdf.spec.ts` converts `rgba-associated.tif` in the built site and inflates every Flate stream of the download with Node's zlib, so the worker's built code is checked, not only the source.

### 7. The worker and late loading

No change: the writer lives in `zlib.ts`, already its own built file (`zlib-*.js`), fetched after a pick by the same pages as before; `check:worker` keeps it out of the worker file by its fixed sentences, and the new sentence is added to that list. No WebAssembly timing changes.

### 8. Built files, page weight and requests

Measured with the first prototype's build, before the stage 1 revision (production build, gzip −9; task 5.1 measures the final code, which adds a few hundred bytes of source): `zlib-*.js` 2,066 → 4,512 B (1,020 → 1,863 B gzip, +843 B); `webp-tiff-to-pdf-*.js` 10,983 → 10,871 B gzip; `extract-images-*.js` 7,522 → 7,304 B gzip; the most fetched after a pick 2,084.4 → 2,084.9 KB. The same seven built files import `zlib-*.js` before and after (the picture reader, the picture steps, the content reader, Grayscale PDF, Repair PDF, Extract images and WebP and TIFF to PDF), so every page fetches the same list of files; page weight before a pick is unchanged (no island changes). `scripts/page-weight.mjs`' description of `zlib` gains WebP and TIFF to PDF, which already fetches it.

### 9. Time and memory

Prototype as revised at stage 1, in Node, wall time of the engine and the peak RSS of the test process group (`scratchpad/xi/capped.sh`), against `main`; one run each unless noted:

| Case | `main` | Fix | Writer counts |
| --- | --- | --- | --- |
| Every fixture, five tools | Compress PDF 34.8 s, Compress to a target size 58.4 s, Grayscale 18.4 s, Extract images 17.4 s, WebP and TIFF 22.0 s | within noise (31.0, 56.6, 18.1, 17.2, 20.7 s) | |
| WebP and TIFF to PDF, 32,768 tiny 8×8 pages | 120.7 s, 933 MB | 124.8 and 131.7 s, 907 and 927 MB (+3% to +9%) | 65,536 tries, 0 fallbacks, 32,768 copies of 64 B |
| WebP and TIFF, 2,000 two-valued 128×128 pages (fault-shaped) | 10.1 s, 460 MB, 808 refused pictures | 11.5 s (+14%), 466 MB, none refused; file 6.4 → 17.5 MB | 808 fallbacks, 3.7 s of first tries wasted |
| WebP and TIFF, 16 two-valued 2048×2048 pages | 16.2 s, 500 MB, 6 refused | 16.9 s (+4%), 511 MB, none refused (22.0 s when the whole first push was tried) | 6 fallbacks, 0.11 s wasted |
| Extract images, 5,000 two-valued 64×64 pictures | 2.7 s, 527 MB | 2.4 s, 524 MB (each picture one stored block, as today); 5.2 s and 4× smaller PNGs without the known-size rule | |
| Extract images, 20 two-valued 2048×2048 pictures | 6.2 s, 577 MB | 7.1 s, 585 MB | 2 fallbacks, 5 ms wasted |
| Compress to a target size, 100 KB, 1,000 pages each with a two-valued 300×300 picture | 27.2 s, 757 MB | 30.5 to 33.8 s (+12% to +24% over four runs), 692 to 935 MB (noise between runs) | 6,000 tries, 95 fallbacks, 1.1 s wasted |
| Grayscale PDF, 30 drawing streams starting with a 60,000-byte two-valued string | 6.4 s, 415 MB | 6.6 s, 417 MB | 0 fallbacks: no fault-shaped stream that `editContent` edits was found; a drawing stream starts with an operand or operator, and the fault was seen only on data two-valued from its first bytes |

Per stream the check costs about 0.5 ms (a 22.5 KB or 64 KiB photo-like stream: 0.75–1.1 ms → 1.3–1.8 ms with 8 KiB slices; 1 KiB slices cost 1.5 ms more, 4 KiB slices 1 ms). That fixed cost is what moves the many-small-picture cases above; it is over the 10% rule only on crafted files of thousands of small fault-shaped pictures, whose output before was refused (WebP and TIFF) or whose encodes each paid a wasted try (Compress to a target size, where 1.1 s of the 3.3 s added is first tries and the rest the check on 6,000 encodes). Compress to a target size's work budget counts pixels, not encodes, so this fixed cost is not in it, as fflate's own per-encode setup never was; recorded for the review rather than charged.

Two earlier benchmark figures were warm-up noise: re-run interleaved six times, 64 KiB document-like data at level 1 costs 0.8–1.3 ms with plain fflate and 1.2–2.1 ms through the writer (not 0.9 → 5.2 ms), and 32 MiB photo-like data at level 6 260–352 ms against 316–404 ms (not 285 → 506 ms), the difference there being mostly the Adler-32 over 32 MiB, which today's `zlibDeflate` and `deflateBands` also compute.

**Extract images' work budget:** the writer's extra work per PNG is at most a 64 KiB first try, an 8 KiB-sliced inflate of 32 KiB, and on a fallback one more deflate of data already counted. It is bounded by a constant times the rows already charged to the 2 GiB budget for that picture, and pictures of at most 32 KiB of rows skip it entirely, so it is not charged separately. Extract images' crafted files (1.29 and 1.26 GB in Node) were not remade here; task 4.2 remakes them with `add-extract-images`' scripts.

Task 4.2 also measures the largest files against their recorded times and memory ceilings, with the same rule: stop and update this design if a time grows by more than 10% or a peak by more than 16 MiB on any file that is not fault-shaped.

## Threats considered

- **A hostile file shaped to make fflate fault** (two-valued pictures, masks): each stream falls back at most once, wasting at most a 64 KiB deflate (decision 3); measured on 2,000 and 16 fault-shaped TIFF pages, 1,000 fault-shaped pictures to a target and 5,000 and 20 pictures for Extract images (decision 9).
- **A hostile file making many small streams:** the check's fixed cost is about 0.5 ms a stream; 32,768 tiny TIFF pages +3% to +9%; 6,000 small encodes in Compress to a target size +12% to +24%, the worst case found; every tool's existing caps on pages, pictures and streams still bound the count. PNGs of at most 32 KiB of rows skip the check.
- **Oversized files:** the limits each caller counts are unchanged; held data per writer is bounded (decision 3, Memory), the checker's at about 8 MiB for an all-zero slice.
- **Hostile file names, passwords, contents in errors:** the writer sees only bytes an engine made; its one error is a fixed sentence; no request, no console output.
- **A future fflate that faults elsewhere:** the version pin and the strict checks in every fixture loop.

## Risks / Trade-offs

- **Byte identity is not general:** a stream that faulted, a stream whose first piece was over 64 KiB, and Extract images' PNGs over 32 KiB of rows change in bytes → the fixture comparison and the tools' own pixel and sample tests show the decoded data is unchanged.
- **Files already downloaded** from WebP and TIFF to PDF may hold a refused picture → owner question F1; the site has not launched, so only the preview could have made them.
- **`qpdf --check` does not decode pictures,** so a writing tool's own check would not have caught this → covered here by tests for these writers; a strict decode check of every written stream in every writing tool is for later, with the `--check` cost question (`CLAUDE.md` entries 32, 34).
- **The check costs about 0.5 ms on every stream** (decision 9) → within noise on the fixtures, +12% to +24% on the worst crafted case found; the largest files are measured in task 4.2.
- **A fault-shaped stream under 32 KiB is stored whole** when it falls back → only on data that was refused before; larger output, not a broken one.
- **The readers are named from their code, not opened:** Adobe Reader, Preview and Chrome's pdfium use zlib; the hand checks in issue #7 confirm the old file is refused and the new one opens.

## Migration Plan

None: engines are loaded fresh by each page; there is no stored state. Rollback is reverting the pull request.
