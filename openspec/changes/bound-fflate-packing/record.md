## Record: bound-fflate-packing

Measured in Node (Vitest, one machine, 18 Dec 2026) unless said otherwise. Phone estimates are ×3.5. `main` is 3904f67, run from a separate worktree with the same `node_modules`.

**Status.** Tasks 1 to 9 are built and the stage 2 findings are fixed ("Stage 2 fixes" below), except task 7.1, which is left open in `tasks.md` and ticked once CI passes `/compress-pdf-to-2mb`: that one uniform-requests test (the packed 2 MB file's thumbnail, all-desktop) fails locally, and fails the same way on `main` (Build decision 3). No stop rule triggered. Task 10.1 (review panel) ran stage 2 once; its findings are settled here; task 10.2 (archive) is not started.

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

- **Compress PDF's lossless work budget: 576 MiB of work** (as first built, `losslessWorkBudget` in `shrink.ts`; since stage 2, 576 MiB plus 16 × the file's size, `losslessBudgetFor`, Build decision 6), counted from dictionaries as each lossless candidate's source bytes (weight 1: inflate and scale) plus `scaledWeight` 3 × its scaled bytes (our deflate, then qpdf's final write). About 22 ms of work a unit was measured on the slowest shape (2 × 2 blocks scaling to 0 and 255 at random), so the budget alone is about 12.4 s. The 106 MB lossless scans (12 A4 pages at 300 ppi, RGB with predictor) count 523 MiB and fit whole. The design's starting figure was "256 MiB of scaled output"; counted in this unit 256 MiB of scaled output alone would be 768 MiB, so 576 MiB is the tighter figure that keeps the scans whole.
- **The packing weight: 3** (`packWeight` in `src/widget/budget.ts`). At 2 the worst TIFF and Extract images shapes at the full 2 GiB budget took 22.3 s (24.3 s slowest) and 21.8 s (22.8 s) in Node, over the design's aim with ×3.5 for a phone; at 3 they take 16.9 s (18.2 s) and 16.8 s (17.1 s).
- **Compress to a target size** asks no new lossless budget: its plan already holds lossless work to `pixelWorkBudget` with `losslessPixelCost` (design 2.5, "where its plan does not already bound it"); since stage 2 the plan weights lossless work by colour components and `losslessPixelCost` is 25 (Build decision 7). Each lossless candidate gets one deflate grant sized for every encode it may make (each distinct measured size once, plus three times the largest), largest first.

### Timed tests (tasks 3.5 and 3.5a)

Bound: `1.5 × reference + granted qpdf level-6 time + granted deflate level-6 time + level-1 term + work term + 2 s`, shortest of two rounds, under a 30 s ceiling. All in ms.

| Shape, tool | `main` | branch job (slowest) | reference | deflate grants | work term | limit |
| --- | --- | --- | --- | --- | --- | --- |
| 8 slow lossless pictures and 30 of zeros, 4,622,404 B, Compress PDF | 129,313 (the 8 slow pictures alone, 4,353,546 B) | 12,054 (14,272) | 5,877 | 25 of 68,062,500 B, 18,148 | 7,543 | 36,506 |
| 8 slow lossless pictures, 4,353,546 B, target 20,000 B, Compress to a target size | killed at 240,000 | 18,520 (18,992) | 7,426 | 4 of 61,375,556 B, 17,489 | 8,429 | 39,058 |
| 10 pages of 60 MiB two-letter text repeating every 32,000 B, 4,634,113 B, Grayscale PDF (stops with `output-limit`) | 186,614 (gave a file of 4,676,321 B) | 20,771 (23,766) | 5,584 | 1 of 62,914,616 B, 15,581 | 38,476 | 64,433 |
| 6 Deflate TIFF pages, 8,000 × 8,192, rows repeating every 32,000 B, 2,893,100 B, WebP and TIFF to PDF | 127,647 | 16,867 (18,236) | | | | under 30,000 |
| 6 pictures of the same rows, 2,894,164 B, Extract images | 34,539 (12 pictures, 5,787,861 B: `main` takes twice as many) | 16,831 (17,109) | | | | under 30,000 |

These are the figures as first built; the stage 2 figures are under "Stage 2 fixes". Every shape fails first against `main`. Compress PDF's crafted file sends the `'kept'` signal: 4 of the 30 pictures of zeros are past the budget.

### Departures

1. **Level-9 trials removed** from `zlib.test.ts`: level 9 can no longer be written (`DeflateLevel` is `1 | 6`); the trials now run levels 1 and 6.
2. **`packing-guard.test.ts`'s positive control** now builds `new PackGrant(grantBrand, …)`, as grants are made only by that constructor.
3. **Compress to a target size's timed test has no pictures of zeros**: with them the job alone took 25–26 s, close to the ceiling; it times the 8 slow pictures with target 20,000 B, and checks that its reference is over 20,000 B (a reference already under the target returns at once).
4. **The work term** in the two compress bounds is the measured cost of a unit of lossless work at level 1 on one slow picture × the lossless work budget (`losslessBudgetFor` of the crafted file's size since stage 2); Compress to a target size uses Compress PDF's budget for it, as it has no budget of its own.
5. **The TIFF and Extract images shapes repeat every 32,000 B**, not 16,000: rows repeating every 16,000 B pack quickly at level 6 (34.3 ms per MiB) and would not fail first.
6. **The packing weight is 3**, not a figure from the design (which gave none).
7. **The spec deltas follow the tests as built:** WebP and TIFF to PDF's scenario names rows repeating every 32,000 bytes; Compress to a target size's slow scenario fits 20,000 bytes; Compress PDF's slow scenario says "any file given passes `qpdf --check`", as its crafted file gives none (findings below), and the timed test checks any file given.
8. **The packing-grant capture test runs Compress to a target size's own step** (`shrinkToBytes`) with half each fixture's size as its target: every fixture is under its smallest page target (100 KB), so its `run` stops before any packing.
9. **One end-to-end test's crafted TIFFs were resized** to keep their meaning under the packing charge (see below).

### Findings, not stops

- **Grayscale PDF on two-letter text: smaller files are now refused with `output-limit` where `main` gave a file.** fflate's level 9 finds this text's repeats (2,000 or 32,000 B back); level 6 and level 1 do not, and pack it about 5 to 1 instead of 180 to 1. A file whose edited streams do not all fit the allowance packs the rest at level 1 and passes the size budget (`2 × plain + 16 MiB`): 5 pages of 40 MiB (1,122,472 B) gave a file of 1,124,944 B on `main` in 8.3 s, and stops with `output-limit` on the branch in 15.5 s. On this shape level 6 is also nine times slower than `main`'s level 9 (356 against 40 ms per MiB) when granted. Crafted text only; the fixtures and large files are below.
- **The granted level-6 term grows with the file.** The allowance is 32 MiB + 8 × the file's size, and level 6 on the slowest shapes is 260–360 ms per MiB, so a file whose own data fills its allowance can take about 2.1–2.9 s per MB of file in granted packing: 4 pages of 60 MiB two-letter text in a 39,559,217 B file took 82.5 s on the branch (24 s reading, 58 s editing and packing at level 6). This is the bound's granted term (decision 7), inherited from `bound-qpdf-packing`.
- **As first built (superseded; see "Stage 2 fixes" item 2 and Build decision 5):** Compress PDF's timed file (8 slow and 30 zero pictures) gives no file, and so does a file of 1 slow and 20 zero pictures (723,850 B):** the pictures' deflate grants use the allowance, the final qpdf write packs ungranted at level 1, and the result (849,544 B) is larger than the input. The claim that `main` granted the final write was wrong: `main` gives no file on the 723,850 B file either (Build decision 5); the timed file now has 34 zero pictures. Crafted only; checked on the fixtures and large files below.
- **What the packing weight costs (held tools).** A job of Deflate TIFF pages now holds at most about 2 GiB / 5 (about 410 MiB) of decoded pages, uncompressed pages 2 GiB / 4 (512 MiB). The named ordinary files still fit: the largest 256 MiB page (1,280 MiB of work), a 16-bit 256 MiB page (1,792 MiB), 100 MB of 25 grey pages, and the 106 MB scans in Extract images (about 1,790 MiB).

### Unit suite (task 3.7)

`npm test` (Vitest, `--reporter=dot`): 160 files, 4,750 tests, all passed, in 1,714.7 s. The five new timed files, `packing-grants.test.ts` and `deflate-guard.test.ts` are part of it. `main` was not timed again in this session; an earlier full run on `main` took 1,410 s (`bound-qpdf-packing` record) on fewer files; each new timed file runs two rounds of its job and its reference, about 1 to 2 min of work each.

### Fixtures (task 3.8)

Every engine on every PDF in `tests/fixtures/` (34 files, 23 engines), and Image to PDF and WebP and TIFF to PDF on every picture in `tests/fixtures/pictures/` and `tests/fixtures/webp-tiff/`: 970 rows, the same scratch harness on `main` and on the branch, `Date.now` fixed, the trailer `/ID` set aside. Read outcomes are the same on all 970. Every PDF output passes `qpdf --check` (0 or 3), except `pictures/huge.jpg` through Image to PDF and WebP and TIFF to PDF, which exits 2 on `main` too, with the same output byte for byte.

Sizes summed over each tool's outputs, `main` → branch as first built (after the stage 2 fixes, see the appendix):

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

Figures in this section are **as first built** (286a0f9). Compress PDF's 21 MB row and the finding below were changed by "Stage 2 fixes" item 3 (Build decision 6: 13 of 33 left, 8,304,846 B); Compress to a target size's 100-page row by item 4 and "Amended after review" (Build decision 7: 3,549,633 B, +14.9%).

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

### Stage 2 fixes

Measured in Node on 18 Dec 2026. "Before" is the branch as first built (286a0f9), run from its own worktree; `main` is 87c968f (its `src/` is the same as 3904f67). Where three trees ran side by side on the 4-core machine, times carry contention. ms.

**1. WebP packing charge (Build decision 4).** `webpCost` charged `packWeight × 4 × pixels` for every WebP. It now charges exactly what `addWebp` packs, at the drawn (canvas) size: 3 bytes a pixel for a lossless picture (a lossy one is saved as a JPG, not packed), 1 for an alpha channel (the soft mask), plus the colour profile (at most its length). A spy on `ZlibWriter.prototype.push` over the fixtures `lossy`, `alpha-lossy`, `lossless`, `alpha-lossless`, `turn-6`, `p3` and `big-lossless` matches the charge exactly (`p3`: within its profile). The five new tests failed against the old charge (5 of 5).

**2. Compress PDF's deflate grants (Build decision 5).**

| File | `main` | before | after |
| --- | --- | --- | --- |
| `compress-scans.pdf` | 1,198 → 240,085 B | 1,085 → 240,085 B (deflate 1/1) | 815–1,309 → 240,085 B (qpdf 1/1, deflate 0) |
| crafted, 1 slow and 20 zero pictures, 723,850 B | 18,205, no file (qpdf 0/1) | 4,664, no file (deflate 14/21) | 3,083–4,120, no file (qpdf 0/1: its charge passes the allowance alone) |
| 21 MB, 100 pages (33 lossless) | 18,741 → 8,721,151 B, 100 pictures replaced, qpdf 0/1 | 10,305 → 8,464,020 B, 80 replaced, deflate 13, `kept` | 12,488–13,334 → 8,304,846 B, 87 replaced, qpdf 1/1, `kept` |
| 106 MB lossless scans | 30,517 → 24,081,584 B, 12/12 replaced | 31,305 → same | 24,648–27,801 → same, qpdf 1/1, deflate 0 |
| 12, 20, 30 near-white grey A4 scans with 3% grain (6,139,353; 10,240,290; 15,362,177 B) | 22,655; 32,997; 49,269 | 7,430; 11,035; 16,566 | 4,521; 7,854; 11,790, outputs the same as `main` |
| 12 and 20 scans with 0.5% and 1% grain, and glyphs-only scans | no file | no file | no file |

The crafted 723,850 B file gives no file on `main` either (corrected: the first record said `main` granted the final write; in this run `main`'s final write was refused its grant and the result was larger than the input).

**The literal fix dropped pictures.** Asking no grant and packing each picture at level 1, then replacing it only when smaller, gave **no file** on the 12, 20 and 30 grain scans, where `main` and before gave 5,552,061, 9,258,273 and 13,890,578 B: a near-white picture scaled to 150 ppi and packed at level 1 is larger than its 300 ppi source packed at level 6, so every picture was kept as it was. The fix: when the final write packs every stream again (`--recompress-flate`), each scaled picture replaces its source whatever its level-1 size (`shrinkLossless`' `repacked`), and the whole file's 99% check judges the result. With it the outputs equal `main`'s, faster. No ordinary file was found whose pictures the first build starved of grants; the unit test "gives a smaller file from 12 near-white grey A4 scans" gives no file with the literal fix and uses deflate grants before.

**3. Lossless work budget, 576 MiB + 16 × size (Build decision 6).** The 21 MB, 100-page file: 13 of 33 lossless pictures left (20 before), 8,304,846 B, 12.5–13.3 s. The 106 MB scans: unchanged (budget 2,200 MiB, work 523 MiB). The crafted timed file passes:

| Shape, tool | `main` | job (slowest) | reference | grants | work term | limit |
| --- | --- | --- | --- | --- | --- | --- |
| 8 slow lossless pictures and 34 of zeros, 4,658,252 B, Compress PDF | (the 8 slow pictures alone: 129,313) | 7,203 (8,590) | 5,094 | no qpdf grant, no deflate grant | 8,878 | 18,518 |

The shape has 34 pictures of zeros (30 before) so that, with the larger budget, the 8 slow ones still fit and the zeros pass it: the result still carries `'kept'` (4 pictures left).

**4. Compress to a target size weights lossless work by components (Build decision 7).** `losslessPixelCost` 25 per pixel and component (10 per pixel before). Measured per plan unit at 25, single process: RGB 2 × 2 blocks 1.689 ns, RGB pixels 1.753, RGB rows repeating every 32,000 B 1.070, every 9,900 B 0.573, RGB 1 × 1 blocks 0.723; grey 2 × 2 blocks about 1.56 (3.9 at 10). So the full 12,000,000,000 budget is about 21 s on the slowest RGB shape and about 19 s on the slowest grey one. At 10 per pixel and component the grey shape alone was about 47 s, over the ceiling, so the cost rose rather than the budget fell (the same thing: about 40% of the old budget).

| Shape, tool | `main` | before | job (slowest) | reference | grants | work term | limit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| RGB pictures in 2 × 2 blocks of two-valued bytes, sides 3,300, 3,300, 2,400, 1,700, packed at level 9, 5,205,932 B, target 20,000 B | 170,936 | | 13,347 (13,416) | 2,868 | deflate 1 of 38,181,792 B = 10,118 | 22,391 | 38,812 |
| 8 slow grey lossless pictures, 4,353,546 B, target 20,000 B | killed at 240,000 | 18,520 | 15,847 (16,517) | 6,003 | deflate 4 of 61,375,556 B = 16,429 | 8,549 | 35,982 |

**Amended after review (the plan's budget grows with the file).** The coordinator did not accept the first form of Build decision 7, which held the plan to a fixed 12,000,000,000 units and so left 9 of the 106 MB scans' 12 pictures. The budget is now `pixelBudgetFor(size)` = 12,000,000,000 + `pixelWorkPerByte` 300 × the file's size, in the same component-weighted units, with `losslessPixelCost` 25 kept. Plan work measured with stand-in steps: the 106 MB scans 42,366,075,300 at every step (40,481,784,000 at steps 1, 4, 7), so they need at least 286 a byte to plan every step; the 21 MB file 119,838,936,678 (114,308,096,760 at steps 1, 4, 7), which would need about 4,830 a byte. 300 is chosen: the scans plan all 12 pictures at all 7 steps; the 21 MB file plans 71 of its 100 candidates at steps 1, 4, 7.

The RGB timed test changed shape with it: its first form (pixels, packed at level 1, 20,663,662 B) planned only 75% of its own grown budget (18,199,098,600). It now uses 2 × 2 blocks packed at level 9 (`twoValuedRgbBlocks`; 1.689 ns a unit against the pixels' 1.753), 5,205,932 B, whose plan holds 12,947,179,200 of its 13,561,791,900 budget (95.5%) with all 4 pictures at steps 1, 4, 7 (more than the fixed budget would allow, so the plan-only check also pins the growth). It fails first against `main` (170.9 s, no file).

Fixtures: unchanged by the growth; the only Compress to a target size row that differs from `main` is still `compress-scans.pdf` (80,769 → 86,523 B, the same output as before this amendment), re-run after it. Large files:

| File | `main` | before | fixed budget (first stage 2 fix) | grown budget (now) |
| --- | --- | --- | --- | --- |
| 106 MB lossless scans, targets 100 KB and 2 MB | 66,443–75,014 → 5,224,864 B (step 7, 12 pictures) | 59,711–67,819 → same, deflate 12/12 | 11,595–14,124 → 80,260,428 B (3 pictures, `kept`) | **55,262–55,430 → 5,224,864 B** (step 7, all 12 pictures, 7 steps), qpdf 1/1, deflate 12/12 (441,866,052 B), no `kept` |
| 21 MB, 100 pages, targets 100 KB and 2 MB | 36,958–42,810 → 3,088,465 B | 37,995–40,328 → 3,103,848 B | 12,681–14,735 → 3,609,438 B | 15,314–15,336 → 3,549,633 B (+14.9% on `main`), 71 of 100 candidates planned (4 lossless pictures given deflate grants), `kept` |

The 106 MB scans' job takes about 0.52 s a MB of file (55.4 s for 106.4 MB), against 0.62–0.70 s a MB on `main`; a crafted file of the slowest shape adds about 300 × 1.75 ns, 0.53 s a MB, through the growth. The 21 MB file stays about 15% over `main`'s output: the term it would need (about 4,830 a byte) makes a crafted file of the slowest shape about 8.5 s a MB, so a 5 MB crafted file would pass the 30 s ceiling. Every target there is missed on `main` as on the branch.

Checks after the amendment: the Compress to a target size unit files (`compress-to-target`, `target`, `target-texts`, `packing-grants`, `zlib-callers-compress`, `repack-compress`, both target timed tests) 152 passed; `npm run lint`, `npm run check` (0 errors), `npm run spec` (35 passed), `npm run build`, `weigh` (after a pick at most 2,144.8 KB, 57 files; `compress-to-target-*.js` a few bytes larger), `check:worker`, `build:all` and the `dist-all` forms of weight, worker, policy, search and harness pass; `compress-to-target.spec.ts`, every project, 56 passed in 1.3 min.

**5. Deflate guard.** The zlib rule now reads whole import and export statements, across lines (`importStatements`), so a value import split over several lines, an `export … from`, `import * as`, `import(` and `require(` are refused; a multi-line `import type` passes (positive control).

**6. `unpackedSize`.** A test pins `unpackedSize(size, { components }) === scaleDown(…).length` for 1, 3 and 4 components on four sizes (400² → 200², 401 × 333 → 157 × 131, 3,300 × 2,550 → 1,650 × 1,275, 7 × 5 → 1 × 1). `unpackedSize` now takes `{ components: number }`, so a four-component count type-checks (no behaviour change).

**7. Grayscale PDF's timed test: 6 pages (was 10).**

| Shape | `main` | job (slowest) | reference | grants | work term | limit |
| --- | --- | --- | --- | --- | --- | --- |
| 6 pages of 60 MiB two-letter text repeating every 32,000 B, 2,780,560 B | 112,623 (gave a file) | 4,583 (4,951) | 4,678 | none | 30,064 | 39,081 |

Its streams fill about two thirds of the content budget, which grows with the file.

**8. Tests changed with behaviour.** `packing-grants.test.ts`' "Compress PDF uses each grant once" (5 grants) is now "Compress PDF asks no deflate grant when its final write packs again" (no grant, every Deflate at level 1).

**Other figures after the fixes.** Compress PDF on the 110 MB file and `pages-500.pdf`, Grayscale PDF, Extract images and WebP and TIFF to PDF on the large files: as in "Large files" above (the TIFF runs again: 256 MiB page 28,506 ms → 198,106,480 B; 25 pages 4,448 ms → 78,471,822 B; 200 Group 4 pages 529 ms → 180,617 B). The fixture comparison was run again after the fixes: 64 differing rows, listed below; `claim-268mp.webp`'s job words are now the same as `main`'s ("A picture is too large."), as the exact charge no longer passes the budget before the 100 MP check.

**Checks after the fixes.** `npm test`: 161 files, 4,762 tests, all passed, in 1,790.0 s (1,714.7 s as first built; the new RGB timed file and the near-white scans test add about a minute). `npm run lint`, `npm run check` (0 errors), `npm run spec` (35 passed), `npm run build`, `weigh` (after a pick at most 2,144.7 KB, 57 files, as first built), `check:worker`, `check:csp`, `check:seo`, `check:base`, `check:harness`, `build:harness`, `build:all` and the `dist-all` forms of weight, worker, policy, search and harness all pass. `npx playwright test --trace off` on the Compress PDF, Compress to a target size, Extract images, Grayscale PDF and WebP and TIFF to PDF specs, `no-upload.spec.ts` and `uniform-requests.spec.ts`, every project: 244 passed in 14.2 min. The `/compress-pdf-to-2mb` uniform-requests test passed in this run; task 7.1 is still ticked only once CI passes it (Build decision 10).

### Appendix: every fixture output that differs from `main`

After the stage 2 fixes, every engine on every fixture (970 rows), `Date.now` fixed, the trailer `/ID` set aside. Every other row is byte for byte the same. Summary: Compress PDF 3 of 34 (encrypted, same sizes); Compress to a target size 1 of 34 (+7.1%); Grayscale PDF 16 of 34 (each within 1 B); WebP and TIFF to PDF 44 of 94 (1,526,608 → 1,539,709 B in all, +0.86%); every other tool none. `qpdf --check` exit codes: 0 everywhere listed; `pictures/huge.jpg` (not listed, the same bytes) exits 2 on `main` too.

| Tool | Published or held | Fixture | `main` (B) | Branch (B) | Change | `qpdf --check` |
| --- | --- | --- | --- | --- | --- | --- |
| compress-pdf | published | `compress-password.pdf` | 12,707 | 12,707 | same size; encrypted, a fresh key each run | 0 |
| compress-pdf | published | `password.pdf` | 4,208 | 4,208 | same size; encrypted, a fresh key each run | 0 |
| compress-pdf | published | `restricted.pdf` | 4,211 | 4,211 | same size; encrypted, a fresh key each run | 0 |
| compress-to-target | held | `compress-scans.pdf` | 80,769 | 86,523 | +7.1% | 0 |
| grayscale-pdf | held | `compress-bomb-attachment.pdf` | 1,045,092 | 1,045,092 | same size, other bytes | 0 |
| grayscale-pdf | held | `compress-packed.pdf` | 3,826 | 3,827 | +0.0% | 0 |
| grayscale-pdf | held | `fill-kinds.pdf` | 16,629 | 16,629 | same size, other bytes | 0 |
| grayscale-pdf | held | `fill-xfa.pdf` | 1,577 | 1,577 | same size, other bytes | 0 |
| grayscale-pdf | held | `flatten-kinds.pdf` | 8,690 | 8,690 | same size, other bytes | 0 |
| grayscale-pdf | held | `form.pdf` | 2,908 | 2,908 | same size, other bytes | 0 |
| grayscale-pdf | held | `images.pdf` | 1,862 | 1,862 | same size, other bytes | 0 |
| grayscale-pdf | held | `mixed.pdf` | 1,867 | 1,867 | same size, other bytes | 0 |
| grayscale-pdf | held | `multilingual.pdf` | 37,904 | 37,904 | same size, other bytes | 0 |
| grayscale-pdf | held | `pages-500.pdf` | 107,777 | 107,777 | same size, other bytes | 0 |
| grayscale-pdf | held | `password.pdf` | 3,865 | 3,866 | +0.0% | 0 |
| grayscale-pdf | held | `restricted.pdf` | 3,865 | 3,866 | +0.0% | 0 |
| grayscale-pdf | held | `rich.pdf` | 1,926 | 1,926 | same size, other bytes | 0 |
| grayscale-pdf | held | `tagged.pdf` | 2,811 | 2,811 | same size, other bytes | 0 |
| grayscale-pdf | held | `text.pdf` | 3,826 | 3,827 | +0.0% | 0 |
| grayscale-pdf | held | `warning.pdf` | 3,826 | 3,827 | +0.0% | 0 |
| webp-tiff-to-pdf | held | `pictures/scan-g4.tif` | 1,051 | 1,190 | +13.2% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/alpha-lossless.webp` | 1,661 | 1,823 | +9.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/alpha-lossy.webp` | 4,259 | 4,259 | same size, other bytes | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/big-lossless.webp` | 67,009 | 68,859 | +2.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/bilevel-none.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/bilevel-white-is-zero.tif` | 1,286 | 1,290 | +0.3% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/cmyk.tif` | 890 | 1,001 | +12.5% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/deflate-predictor.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/deflate.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g3-1d.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g3-2d.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g4-a4-600dpi.tif` | 23,527 | 39,878 | +69.5% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g4-fill-lsb.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g4-strips.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g4-white-is-zero.tif` | 1,286 | 1,290 | +0.3% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/g4.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/grey16.tif` | 832 | 832 | same size, other bytes | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/grey2.tif` | 857 | 944 | +10.2% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/grey4.tif` | 858 | 960 | +11.9% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/grey8.tif` | 858 | 960 | +11.9% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/lossless.webp` | 876 | 997 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/lzw-predictor.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/lzw.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/mh.tif` | 1,270 | 1,275 | +0.4% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/none.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/p3.tif` | 1,272 | 1,394 | +9.6% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/p3.webp` | 1,766 | 1,769 | +0.2% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/packbits.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/palette.tif` | 2,454 | 2,549 | +3.9% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/planar.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/rgb16.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/rgba-associated.tif` | 12,868 | 3,993 | -69.0% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/rgba-unassociated.tif` | 3,707 | 3,828 | +3.3% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/three-pages.tif` | 2,061 | 2,450 | +18.9% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/tiled.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-1.tif` | 878 | 999 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-2.tif` | 879 | 1,000 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-3.tif` | 880 | 1,001 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-4.tif` | 879 | 1,000 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-5.tif` | 882 | 1,003 | +13.7% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-6.tif` | 881 | 1,002 | +13.7% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-6.webp` | 876 | 997 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-7.tif` | 880 | 1,001 | +13.8% | 0 |
| webp-tiff-to-pdf | held | `webp-tiff/turn-8.tif` | 881 | 1,002 | +13.7% | 0 |
