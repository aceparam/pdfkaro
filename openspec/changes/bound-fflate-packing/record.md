## Record: bound-fflate-packing

Measured in Node (Vitest, one machine, 18 Dec 2026) unless said otherwise. Phone estimates are ×3.5. `main` is 3904f67, run from a separate worktree with the same `node_modules`.

**Status.** Tasks 1 to 9 are built, except task 7.1, left open: one uniform-requests test (the packed 2 MB file's thumbnail on `/compress-pdf-to-2mb`, all-desktop) fails, and fails the same way on `main`. No stop rule triggered. Task 10 (review panel, archive) is not started.

### Costs that size the budgets (task 3.4)

Our deflate (`zlibDeflate` through `ZlibWriter`), fflate 0.8.3, 16 MiB samples, ms per MiB of input. "Inflate" and "scale" are Compress PDF's own steps on the same data as a picture.

| Shape | inflate | scale | level 1 | level 6 |
| --- | --- | --- | --- | --- |
| grey 2 × 2 blocks of 0 and 255 | 12.3 | 11.7 | 40.9 | 261.3 |
| grey rows of 0 and 255 repeating every 16,000 B | 3.1 | 9.9 | 25.1 | 34.3 |
| grey zeros | 3.5 | 7.9 | 7.8 | 8.8 |
| grey photo-like | 75.1 | 8.8 | 42.6 | 43.2 |
| RGB 2 × 2 blocks | 5.9 | 8.1 | 17.8 | 110.0 |
| RGB rows repeating every 16,000 B | 3.2 | 7.2 | 31.3 | 49.6 |
| RGB photo-like | 67.2 | 7.6 | 37.4 | 44.3 |
| grey pixels of 0 and 255, one in two | 20.5 | 10.9 | 46.0 | (qpdf level 1: 39.4) |
| grey pixels, one in four | 34.6 | 15.4 | 59.9 | 47.9 |
| grey rows repeating every 2,000 B | 3.8 | 13.7 | 10.0 | 8.1 |
| grey 2 × 2 blocks, vertical | 7.9 | 13.9 | 39.9 | 28.8 |
| RGB pixels, one in two | 19.9 | 12.5 | 46.9 | 42.2 |
| RGB pixels, one in four | 42.4 | 8.2 | 28.9 | 40.1 |
| RGB rows repeating every 2,000 B | 5.0 | 13.7 | 46.0 | 31.1 |
| RGB 2 × 2 blocks, vertical | 7.9 | 11.0 | 17.5 | 21.8 |

Two-letter text (Grayscale PDF's shape), 16 MiB, ms per MiB and output bytes:

| Shape | level 1 | level 6 | level 9 (`main`) |
| --- | --- | --- | --- |
| `a`/`b` repeating every 2,000 B | 24.5 (3,238,016 B) | 356.2 (2,649,111 B) | 39.6 (89,969 B) |
| `a`/`b` repeating every 32,000 B | 32.0 (3,260,337 B) | 325.9 (2,647,711 B) | 354.9 (128,111 B) |
| 0/255 rows repeating every 2,000 B | 36.5 (3,136,757 B) | 305.9 (2,678,159 B) | 48.3 (89,965 B) |

TIFF decoding, 4 pages of 8,000 × 8,192 grey (the reader and the band writer at level 1): Deflate rows repeating every 16,000 B 8,940 ms (35.8 ms per MiB stored); Deflate zeros 4,534 ms; Deflate rows repeating every 2,000 B 7,134 ms; PackBits zeros 6,121 ms.

**Chosen figures.**

- **Compress PDF's lossless work budget: 576 MiB of work** (`losslessWorkBudget` in `shrink.ts`), counted from dictionaries as each lossless candidate's source bytes (weight 1: inflate and scale) plus `scaledWeight` 3 × its scaled bytes (our deflate, then qpdf's final write). About 22 ms of work a unit was measured on the slowest shape (2 × 2 blocks scaling to 0 and 255 at random), so the budget alone is about 12.4 s. The 106 MB lossless scans (12 A4 pages at 300 ppi, RGB with predictor) count 523 MiB and fit whole. The design's starting figure was "256 MiB of scaled output"; counted in this unit 256 MiB of scaled output alone would be 768 MiB, so 576 MiB is the tighter figure that keeps the scans whole.
- **The packing weight: 3** (`packWeight` in `src/widget/budget.ts`). At 2 the worst TIFF and Extract images shapes at the full 2 GiB budget took 22.3 s (24.3 s slowest) and 21.8 s (22.8 s) in Node, over the design's aim with ×3.5 for a phone; at 3 they take 16.9 s (18.2 s) and 16.8 s (17.1 s).
- **Compress to a target size** asks no new lossless budget: its plan already holds lossless work to `pixelWorkBudget` with `losslessPixelCost` (design 2.5, "where its plan does not already bound it"). Each lossless candidate gets one deflate grant sized for every encode it may make (each distinct measured size once, plus three times the largest), largest first.

### Timed tests (tasks 3.5 and 3.5a)

Bound: `1.5 × reference + granted qpdf level-6 time + granted deflate level-6 time + level-1 term + work term + 2 s`, shortest of two rounds, under a 30 s ceiling. All in ms.

| Shape, tool | `main` | branch job (slowest) | reference | deflate grants | work term | limit |
| --- | --- | --- | --- | --- | --- | --- |
| 8 slow lossless pictures and 30 of zeros, 4,622,404 B, Compress PDF | 129,313 (the 8 slow pictures alone, 4,353,546 B) | 12,054 (14,272) | 5,877 | 25 of 68,062,500 B, 18,148 | 7,543 | 36,506 |
| 8 slow lossless pictures, 4,353,546 B, target 20,000 B, Compress to a target size | killed at 240,000 | 18,520 (18,992) | 7,426 | 4 of 61,375,556 B, 17,489 | 8,429 | 39,058 |
| 10 pages of 60 MiB two-letter text repeating every 32,000 B, 4,634,113 B, Grayscale PDF (stops with `output-limit`) | 186,614 (gave a file of 4,676,321 B) | 20,771 (23,766) | 5,584 | 1 of 62,914,616 B, 15,581 | 38,476 | 64,433 |
| 6 Deflate TIFF pages, 8,000 × 8,192, rows repeating every 32,000 B, 2,893,100 B, WebP and TIFF to PDF | 127,647 | 16,867 (18,236) | | | | under 30,000 |
| 6 pictures of the same rows, 2,894,164 B, Extract images | 34,539 (12 pictures, 5,787,861 B: `main` takes twice as many) | 16,831 (17,109) | | | | under 30,000 |

Every shape fails first against `main`. Compress PDF's crafted file sends the `'kept'` signal: 4 of the 30 pictures of zeros are past the budget.

### Departures

1. **Level-9 trials removed** from `zlib.test.ts`: level 9 can no longer be written (`DeflateLevel` is `1 | 6`); the trials now run levels 1 and 6.
2. **`packing-guard.test.ts`'s positive control** now builds `new PackGrant(grantBrand, …)`, as grants are made only by that constructor.
3. **Compress to a target size's timed test has no pictures of zeros**: with them the job alone took 25–26 s, close to the ceiling; it times the 8 slow pictures with target 20,000 B, and checks that its reference is over 20,000 B (a reference already under the target returns at once).
4. **The work term** in the two compress bounds is the measured cost of a unit of lossless work at level 1 on one slow picture × `losslessWorkBudget`; Compress to a target size uses Compress PDF's budget for it, as it has no budget of its own.
5. **The TIFF and Extract images shapes repeat every 32,000 B**, not 16,000: rows repeating every 16,000 B pack quickly at level 6 (34.3 ms per MiB) and would not fail first.
6. **The packing weight is 3**, not a figure from the design (which gave none).
7. **The spec deltas follow the tests as built:** WebP and TIFF to PDF's scenario names rows repeating every 32,000 bytes; Compress to a target size's slow scenario fits 20,000 bytes; Compress PDF's slow scenario says "any file given passes `qpdf --check`", as its crafted file gives none (findings below), and the timed test checks any file given.
8. **The packing-grant capture test runs Compress to a target size's own step** (`shrinkToBytes`) with half each fixture's size as its target: every fixture is under its smallest page target (100 KB), so its `run` stops before any packing.
9. **One end-to-end test's crafted TIFFs were resized** to keep their meaning under the packing charge (see below).

### Findings, not stops

- **Grayscale PDF on two-letter text: smaller files are now refused with `output-limit` where `main` gave a file.** fflate's level 9 finds this text's repeats (2,000 or 32,000 B back); level 6 and level 1 do not, and pack it about 5 to 1 instead of 180 to 1. A file whose edited streams do not all fit the allowance packs the rest at level 1 and passes the size budget (`2 × plain + 16 MiB`): 5 pages of 40 MiB (1,122,472 B) gave a file of 1,124,944 B on `main` in 8.3 s, and stops with `output-limit` on the branch in 15.5 s. On this shape level 6 is also nine times slower than `main`'s level 9 (356 against 40 ms per MiB) when granted. Crafted text only; the fixtures and large files are below.
- **The granted level-6 term grows with the file.** The allowance is 32 MiB + 8 × the file's size, and level 6 on the slowest shapes is 260–360 ms per MiB, so a file whose own data fills its allowance can take about 2.1–2.9 s per MB of file in granted packing: 4 pages of 60 MiB two-letter text in a 39,559,217 B file took 82.5 s on the branch (24 s reading, 58 s editing and packing at level 6). This is the bound's granted term (decision 7), inherited from `bound-qpdf-packing`.
- **Compress PDF's timed file (8 slow and 30 zero pictures) gives no file, and so does a file of 1 slow and 20 zero pictures (723,850 B):** the pictures' deflate grants use the allowance, the final qpdf write packs ungranted at level 1, and the result (849,544 B) is larger than the input. `main` granted the final write. Crafted only; checked on the fixtures and large files below.
- **What the packing weight costs (held tools).** A job of Deflate TIFF pages now holds at most about 2 GiB / 5 (about 410 MiB) of decoded pages, uncompressed pages 2 GiB / 4 (512 MiB). The named ordinary files still fit: the largest 256 MiB page (1,280 MiB of work), a 16-bit 256 MiB page (1,792 MiB), 100 MB of 25 grey pages, and the 106 MB scans in Extract images (about 1,790 MiB).

### Unit suite (task 3.7)

`npm test` (Vitest, `--reporter=dot`): 160 files, 4,750 tests, all passed, in 1,714.7 s. The five new timed files, `packing-grants.test.ts` and `deflate-guard.test.ts` are part of it. `main` was not timed again in this session; an earlier full run on `main` took 1,410 s (`bound-qpdf-packing` record) on fewer files; each new timed file runs two rounds of its job and its reference, about 1 to 2 min of work each.

### Fixtures (task 3.8)

Every engine on every PDF in `tests/fixtures/` (34 files, 23 engines), and Image to PDF and WebP and TIFF to PDF on every picture in `tests/fixtures/pictures/` and `tests/fixtures/webp-tiff/`: 970 rows, the same scratch harness on `main` and on the branch, `Date.now` fixed, the trailer `/ID` set aside. Read outcomes are the same on all 970. Every PDF output passes `qpdf --check` (0 or 3), except `pictures/huge.jpg` through Image to PDF and WebP and TIFF to PDF, which exits 2 on `main` too, with the same output byte for byte.

Sizes summed over each tool's outputs, `main` → branch:

| Tool | Published or held | Changed rows | All outputs |
| --- | --- | --- | --- |
| Compress PDF | published | 3/34 | 545,766 → 545,766, same (the three encrypted outputs differ only in their encryption, each the same size) |
| Every other published tool | published | 0 | same, byte for byte |
| Compress to a target size | held | 1/34 | 183,699 → 189,453, +3.13% |
| Grayscale PDF | held | 16/34 | 2,142,221 → 2,142,226, +0.00% (each within 1 B) |
| WebP and TIFF to PDF | held | 45/94 | 1,526,608 → 1,539,709, +0.86% |
| Every other held tool | held | 0 | same |

- **No published output changed**, so the stop rule's first part does not trigger. Compress PDF's lossless pictures now pack at level 6 under their grants instead of level 9, but its final qpdf write packs them again (`--recompress-flate`), so the written files are the same.
- **Held outputs more than 5% larger** (recorded, not a stop): Compress to a target size on `compress-scans.pdf` (page target 100 KB) 80,769 → 86,523 B, +7.1%, still under its target, so no target is missed. WebP and TIFF to PDF, now at level 1: 33 outputs, most of them the small test pictures, about 120 B each (878 → 999 B, +13.8%); `g4-a4-600dpi.tif` 23,527 → 39,878 B (+69.5%); `three-pages.tif` +18.9%; `scan-g4.tif` +13.2%; `cmyk.tif` +12.5%; `grey4.tif` and `grey8.tif` +11.9%; `grey2.tif` +10.2%; `alpha-lossless.webp` +9.8%; `p3.tif` +9.6%. `rgba-associated.tif` 12,868 → 3,993 B. `big-lossless.webp` +2.8%.
- **One failure's words changed, in the job only:** `claim-268mp.webp` (a WebP claiming 268 million pixels) fails in WebP and TIFF to PDF's `run` with `OverBudget` where `main` gave "A picture is too large.": its cost now counts the packing, which passes the shared budget before the 100 MP check. Its reading outcome is the same on both, so a visitor sees the same refusal and no job starts.
- **No fixture run hit `take()`'s throw** ("A deflate packed more than its grant."): no row failed with it.

### Large files (task 3.9)

Run once on `main` and once on the branch, side by side on a 4-core machine (two processes at once, so times carry some contention). "qpdf" is single-use grants given/asked, "deflate" deflate grants given/asked and their bytes. ms.

| Tool, file | `main` ms | branch ms | `main` output | branch output | branch grants | `kept` |
| --- | --- | --- | --- | --- | --- | --- |
| Compress PDF, 110 MB file | 7,755 | 7,825 | no file | no file | qpdf 1/1 | no |
| Compress PDF, 106 MB lossless scans | 32,301 | 29,958 | 24,081,584 | 24,081,584 | qpdf 1/1, deflate 12/12 (78,406,380 B) | no |
| Compress PDF, 100-page 21 MB file | 27,105 (final write ungranted) | 13,922 | 8,721,151 | 8,464,020 | qpdf 1/1, deflate 13/13 | **yes, 20 of 33 lossless pictures** |
| Compress PDF, `pages-500.pdf` | 257 | 234 | 102,930 | 102,930 | qpdf 0/1 (as `main`) | no |
| Compress PDF, 120,000 pages | 16,089 | 15,564 | 1,130,725 | 1,130,725 | qpdf 1/1 | no |
| Compress to a target size, 106 MB scans, each target 100 KB to 2 MB | 66,443–75,014 | 59,711–67,819 | 5,224,864 (step 7) | same | qpdf 1/1, deflate 12/12 (441,866,052 B) | no |
| Compress to a target size, 110 MB file, each target | 7,637–9,469 | 7,724–8,579 | no file | no file | qpdf 1/1 | no |
| Compress to a target size, 100-page file, each target | 36,958–42,810 | 37,995–40,328 | 3,088,465 | 3,103,848 (+0.5%) | qpdf **0/1**, deflate **6/19** | yes, both |
| Grayscale PDF, 110 MB, scans, 100 pages, 500 pages, 120,000 pages | 1,861; 2,033; 563; 694; 33,261 | 1,955; 2,144; 475; 700; 34,600 | same sizes | same sizes | qpdf 1/1, deflate all given | no |
| Extract images, the same five | 838; 16,371; 360 (fails `OutputTooLarge`); 263; 25,865 | 880; 16,291; 315 (same failure); 265; 26,564 | same | same | none | no |
| WebP and TIFF to PDF, one 16,384 × 16,384 Deflate page (256 MiB) | 32,542 | 35,155 | 196,973,340 | 198,106,480 (+0.6%) | none | |
| WebP and TIFF to PDF, 25 uncompressed RGB pages, 100 MB | 5,482 | 5,337 | 78,465,270 | 78,471,822 | none | |
| WebP and TIFF to PDF, 200 Group 4 pages (`scan-g4.tif`'s page) | 521 | 598 | 153,014 | 180,617 (+18%) | none | |

- **Stop rule:** not triggered. No large ordinary file was refused a grant in Compress PDF (every deflate grant and the final write's grant given), and the 106 MB scans shrink every picture they shrink on `main` (same output, no `kept`).
- **Finding for review: Compress PDF now leaves pictures in a 100-page file of lossless scans.** The 100-page file (34 copies of `compress-scans.pdf`'s three pages, 21 MB) holds 33 lossless pictures of 1,438 MiB of work against the 576 MiB budget: 20 are left as they were and the result shows the kept note. The file is still smaller than `main`'s (8,464,020 against 8,721,151 B, because the final write is now granted level 6) and the job takes half the time. Any budget that keeps the crafted shape under 30 s holds about 12 such A4 scans; a larger scanned file with lossless pictures meets the note. This is decision 6's designed behaviour, not one of the stop rule's cases; it is named here for the review.
- **Lost grants (recorded, not a stop):** Compress to a target size on the 100-page file: 13 of 19 lossless pictures' deflate grants and the final write's grant are refused (the allowance is 32 MiB + 8 × 21 MB), so those pack at level 1; output +0.5%, time the same.
- **The entry 69 slowdown measured again:** Compress to a target size on the 106 MB scans takes 59.7–67.8 s on the branch against 66.4–75.0 s on `main`, the same file.
- **Task 3.3 on the 106 MB scans:** with fflate's `Deflate` wrapped, Compress PDF made 12 `use()` calls, none refused, and 12 Deflates, all level 6; Compress to a target size at 100 KB made 72 `use()` calls, none refused, and 72 Deflates, all level 6.
- **No large-file run hit `take()`'s throw.**
- **WebP pictures are not run in Node** (the engine decodes them with the browser); the WebP fixtures, including `big-lossless.webp`, run in the end-to-end tests.

### Built files (task 4.1)

`npm run build`, `npm run build:all` and `npm run build:harness` pass. The same 71 files under `dist/_astro/` as `main` (names without hashes compared), so no built file is added. Pages before a pick are the same on every page (`npm run weigh`, every row identical to `main`'s). After a pick, the most fetched is 2,143.9 KB on `main` and 2,144.7 KB on the branch (57 files both).

Changed built files, gzip -9 bytes, `main` → branch:

| File | `main` | branch | Fetched by |
| --- | --- | --- | --- |
| the qpdf wrapper's file (holds `pack.ts`) | 1,951 | 2,168 | every PDF tool page |
| `zlib-*.js` | 2,217 | 2,280 | Image to PDF, Sign PDF, the compress tools, Grayscale PDF, Repair PDF, Extract images, WebP and TIFF to PDF, Fill a form, Flatten PDF |
| `shrink-*.js` | 3,506 | 3,677 | Compress PDF, Compress to a target size |
| `compress-pdf-*.js` | 937 | 996 | Compress PDF |
| `compress-to-target-*.js` | 3,460 | 3,600 | Compress to a target size (held) |
| `grayscale-pdf-*.js` | 7,946 | 7,963 | Grayscale PDF (held) |
| `webp-tiff-to-pdf-*.js` | 10,881 | 10,934 | WebP and TIFF to PDF (held) |
| `extract-images-*.js` | 7,337 | 7,341 | Extract images (held) |
| `tool.worker-*.js` | 8,739 | 8,747 | every tool page (chunk names only) |

So after a pick a PDF page fetches about 0.2 KB more, Compress PDF about 0.5 KB, Image to PDF and Sign PDF about 0.1 KB.

`npm run check:worker` passes on `dist/` and `dist-all/` with the new rule: `zlib-*.js` is one file of its own, holds the zlib steps' sentence alone, imports nothing, and the qpdf wrapper's file does not import it. Both directions were shown failing on a copy of `dist/`: an import of the wrapper's file added to `zlib-*.js`, and an import of `zlib-*.js` added to the wrapper's file, each named by the check.

### End-to-end, no-upload and checks (tasks 6.1, 7.1, 9.2)

`npx playwright test --trace off` on the Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF, Extract images, Image to PDF and Sign PDF specs, `no-upload.spec.ts` and `uniform-requests.spec.ts`, every project (published, `all-*`, Firefox where the spec runs there): 363 passed, 3 failed, in 16.9 min.

- **WebP and TIFF to PDF's "two files over the shared budget" (all-phone, all-desktop)** failed: its crafted TIFFs (six pages of 16,384 × 16,000, each file meant to be about 1.5 GiB of work) are now each past the 2 GiB budget alone, as packing is charged. The test now builds three pages of 16,384 × 8,000 (each page 500 MiB of work, 1.5 GiB a file), and expects "3 pages". It passes in both projects. The assertion is unchanged; only the crafted size moved with the charge (departure 9).
- **`uniform-requests.spec.ts` "/compress-pdf-to-2mb: the same files after every pick and every job" (all-desktop)** failed, waiting 30 s for the packed 2 MB file's thumbnail, again when run alone. It fails the same way on `main` (3904f67, its own full build), so it is not this change's; it is the packed-file thumbnail check already named in CLAUDE.md entry 37 as near its limit. Request lists did not change in any test that passed.

`npm run lint`, `npm run check` (0 errors), `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run check:harness` (and the `dist-all` forms CI runs: weight, worker, policy, search, harness) and `npm run spec` (35 passed) all pass.
