# Record: bound-png-embedding

Measured by the build. Node 22 on the agent's machine, Vitest, the real job path (`run` with the real tools), shortest of two rounds unless said. Units, limits and figures as built: base 640 MiB, 48 a charged byte up to 8 MiB, 4 a byte past it, packed-data weight 3, no interlace weight, pdf-lib allowance 16 MiB.

## Failing first against `main` (b860fc4)

- A PNG whose header claims a huge picture (`huge.png`'s shape) reads as `ready` on `main` in 569 ms; on this branch it is `too-large`, reason `work`, with nothing inflated (`images-to-pdf-budget.test.ts`).
- 4 MiB of junk after a tiny stream inside its IDAT: `main`'s `pngDataFits` 3,314 ms; `pngDataRead` about 1 ms (`picture.test.ts`, `png-image.test.ts`).
- 99,000 one-byte IDAT chunks: `main` 1,132 ms; `pngDataRead` under 100 ms (`images-to-pdf-budget.test.ts`).

## pdf-lib packing (level 6, `flateStream`)

- Two-valued rows: 210.2 ms/MiB. Zeros: 5.4 ms/MiB.

## Crafted shapes filled to the limit (Image to PDF, task 3.3)

Each line: shape, side, path, file size, copies, units used of the limit, time, ns a unit. The reference is the same job on zeros of the same size and kind.

| Shape | Side | Path | File | Copies | Units (M) | Time | ns/unit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| two-valued grey | 6,000 | candidate | 228,098 B | 122 | 1,181.6 of 1,185.0 | 16.44 s | 13.9 |
| two-valued RGB | 6,000 | candidate | 788,569 B | 40 | 1,174.7 of 1,199.9 | 15.33 s | 13.1 |
| two-valued RGBA | 6,000 | decoded | 1,051,277 B | 5 | 915.8 of 944.4 | 17.75 s | 19.4 |
| palette 1-bit tRNS random | 4,000 | decoded | 2,004,709 B | 17 | 1,198.8 of 1,210.1 | 19.90 s | 16.6 |
| same, interlaced | 4,000 | decoded | 2,008,654 B | 17 | 1,199.0 of 1,210.3 | 20.40 s | 17.0 |
| 16-bit RGBA two-valued | 3,000 | decoded | 527,770 B | 20 | 1,111.7 of 1,116.0 | 20.06 s | 18.0 |
| same, interlaced | 3,000 | decoded | 509,897 B | 20 | 1,110.6 of 1,114.5 | 24.29 s | 21.9 |
| grey tRNS two-valued | 6,000 | decoded | 228,112 B | 4 | 614.7 of 718.5 | 9.48 s | 15.4 |
| zeros RGBA | 6,000 | decoded | 140,045 B | 3 | 541.3 of 692.9 | 6.29 s | 11.6 |
| **two letters RGBA** | 2,000 | decoded | 2,392,288 B | **60** | **1,630.6 of 1,647.9** | **34.59 s** | 21.2 |
| photo-like RGB (400 MB cap on copies) | 4,000 | candidate | 47,969,681 B | 8 | 1,247.3 of 2,608.8 | 12.53 s | 10.1 |
| stored random RGB | 2,000 | candidate | 12,003,893 B | 34 | 1,326.4 of 2,706.3 | 4.68 s | 3.5 |
| junk after a stream, RGB (decoded) | 6,000 | decoded | | 6 | 824.2 | 17.64 s | 2.94 s a file |

References: 5.6 to 15.7 s (zeros RGBA 6.30 s, two letters 6.94 s).

Two letters RGBA at fewer copies: 43 copies 25.85 s; 48 copies 28.05 s; 54 copies 31.06 s (0.58 to 0.60 s a copy). One copy taken apart: reading 112 ms, pdf-lib decode 184 ms, level-1 packing 353 ms; pdf-lib level-6 packing alone 3,076 ms (the first copy, within the allowance).

With the packed-data weight moved to 3.9 (the most the plan allows, below the growth of 4): 54 copies, 1,583.8 M units, 31.90 s.

## Ordinary sets against the fixed part (units at packed-data weight 3.9)

Share of the limit used (`pngUnits`/`workLimit` arithmetic on the files of planning round 2; the screenshots are RGBA, so decoded; the photos RGB, so passed through):

| Set | Units | Fixed 1,073 M (as planned) | Fixed 1,000 M | Fixed 930 M |
| --- | --- | --- | --- | --- |
| 60 phone screenshots (`screen-phone.png`) | 934 M | 83.4% | 89.3% | 95.7% |
| 20 4K screenshots (`screen-4k.png`) | 858 M | 77.8% | 83.4% | 89.4% |
| 20 photos of 12 MP RGB (`photo12.png`), passed through | | 64.2% | 66.1% | 67.9% |

At the planned packed-data weight of 3: phone screenshots 923 M units, 82.5% / 88.3% / 94.6%; 4K screenshots 851 M, 77.2% / 82.7% / 88.8%; photos passed through 51.0% / 52.5% / 53.9%.

The phone set needs a fixed part of about 1,060 M units for 15% to spare; the two-letter shape needs about 930 M or less to stay near 28 s. Decision 14 read this as a stop. **Corrected by Build decision 15:** the 30 s bound is on the fixed part (PNG data of 8 MiB or less) plus about 0.11 s a MB past it; the two-letter set has 143.5 MB of PNG data, an allowance of about 45 s, and took 34.6 s. The figures stay as planned.


## Chromium timing of passed-through candidates at the limit (task 3.3, round 3 security 3)

The built site (`npm run build`, `astro preview`), Chromium headless shell from Playwright, `/png-to-pdf`, the files picked at once; job time from the main button to "Your PDF is ready", shortest of two rounds; reading from the pick until no row says "Getting ready". The step's strict check runs through the browser's `DecompressionStream`.

| Set | Path | Copies | Units | Node job | Chromium job | Chromium ns/unit | Chromium reading |
| --- | --- | --- | --- | --- | --- | --- | --- |
| two-valued RGB rows, 6,000² | candidate | 40 | 1,174.7 M | 15.33 s | 20.97 s | 17.9 | 3.48 s |
| same, zeros | candidate | 30 | 819.5 M | 14.67 s | 16.44 s | 20.1 | 1.07 s |
| two-valued grey rows, 6,000² | candidate | 122 | 1,181.6 M | 16.44 s | 22.49 s | 19.0 | 20.48 s |
| same, zeros | candidate | 92 | 837.8 M | 15.70 s | 17.43 s | 20.8 | 1.08 s |

Chromium takes about 1.1 to 1.4 times Node's time on these jobs. Reading 122 crafted grey PNGs takes 20.5 s in Chromium (each is 36 MB unpacked, under 64 MiB and under 256 × its data, so `pngDataFits` runs at reading: about 0.17 s a file, within decision 4's accepted 0.3 s a file).

## Timed tests (task 3.4)

Node, shortest of two rounds, same-run reference (a job of the same kinds of file with every sample zero; for sets filled to the budget, the reference is filled to the budget too, since zeros pack smaller and fewer fit). Bound `1.5 × reference + 16 MiB × 210.2 ms + units × 22 ns + 2 s`; ceiling 30 s plus 0.11 s for each MB of PNG data past 8 MiB (Build decision 15). From `PNG_TIMED_LOG`:

| Test file | Shape | Job | Reference | Bound | Ceiling | Units | PNG data |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `png-timed-passed-rgb` | two 6,000² RGB two-valued rows, passed through | 0.68 s | 1.12 s | 8.34 s | 30.0 s | 58.7 M | 1.6 MB |
| `png-timed-rgba-rows` | 6,000² RGBA two-valued rows × 5 | 17.36 s | 6.02 s | 34.54 s | 30.0 s | 915.8 M | 5.3 MB |
| `png-timed-palette` | 4,000² 1-bit palette tRNS random × 17 | 19.34 s | 5.46 s | 39.93 s | 32.83 s | 1,198.8 M | 34.1 MB |
| `png-timed-interlaced-palette` | the same, interlaced × 17 | 19.82 s | 5.66 s | 40.22 s | 32.83 s | 1,199.0 M | 34.1 MB |
| `png-timed-interlaced-16bit` | 3,000² 16-bit RGBA two-valued, interlaced × 20 | 21.88 s | 9.85 s | 44.58 s | 30.20 s | 1,110.6 M | 10.2 MB |
| `png-timed-two-letters` | 2,000² RGBA two letters × 60 | 32.35 s | 6.44 s | 50.89 s | 44.87 s | 1,630.6 M | 143.5 MB |
| `png-timed-padding` | 10 MB JPG, 10 MB dropped chunk, 10 MB stored random IDAT, RGBA rows, then 51 two-letter fillers | 32.75 s | 6.81 s | 50.82 s | 43.71 s | 1,601.7 M | 133.1 MB |
| `png-timed-sign` | Sign PDF, 6,000² RGBA two-valued signature, 16 MB padded PDF | 6.71 s | 2.75 s | 13.52 s | 30.0 s | 183.2 M | 1.1 MB |
| `png-timed-webp-tiff` | WebP and TIFF to PDF, 6,000² RGB two-valued PNG beside `three-pages.tif` | 0.34 s | 0.55 s | 6.84 s | 30.0 s | 29.4 M | 0.8 MB |

The header bomb at reading, a set past the budget refused before decoding, 32 MiB of junk after a stream, 99,000 one-byte IDAT chunks and a cut-short PNG over 64 MiB are in `png-image.test.ts` and `images-to-pdf-budget.test.ts` (task 2), each failing first against `main` as listed above.

Failing first: the same files on `main` (b860fc4), one round each, Node (the first two ran beside another job, so slightly slow):

| Test file | `main` | Branch |
| --- | --- | --- |
| `png-timed-passed-rgb` | 47.83 s | 0.68 s |
| `png-timed-rgba-rows` (5 copies) | 129.67 s | 17.36 s |
| `png-timed-palette` (17) | 111.33 s | 19.34 s |
| `png-timed-interlaced-palette` (17) | 111.91 s | 19.82 s |
| `png-timed-interlaced-16bit` (20) | 120.38 s | 21.88 s |
| `png-timed-two-letters` (60) | 185.61 s | 32.35 s |
| `png-timed-sign` | 34.88 s | 6.71 s |
| `png-timed-webp-tiff` | 25.02 s | 0.34 s |

Each `main` time is past its test's bound and ceiling. The padding test fails first against the round 1 limit (`640 MiB + 48 × charged`), run by changing `workLimit` for one run: under it each two-letter filler earns 48 × 2,392,288 ≈ 115 M units against the 27.2 M it costs, so the fill never ends (the test stops with `RangeError: Invalid array length` while adding fillers). With the planned limit it fills 51 fillers and takes 32.75 s against its 43.71 s ceiling.

## Fixture comparison with `main` (task 3.5, first run, stopped; superseded by the second run below)

Every picture engine on every file in `pictures/`, `item-pictures/` and `webp-tiff/` (Image to PDF on the first two, WebP and TIFF to PDF on all three), and Sign PDF on every PDF fixture with every PNG signature, plus the new `palette-escapes.png` given to both trees from outside the fixtures; `Date.now` pinned. `main` runs out of memory on `huge.png` (as the design records) and on `item-pictures/bomb.png`, so both are left out on `main`: the branch converts `huge.png` (249,747 B) and refuses `bomb.png` (`OverBudget` in Image to PDF, `PictureRefused` in Sign PDF).

744 outputs compared: 590 identical, 154 differing; 108 only on the branch (the two files `main` cannot run and the new fixture). Checks on all 552 branch PDFs: `qpdf --check` passes on all but `huge.jpg`'s two outputs, which are byte for byte `main`'s and fail there too (exit 2, qpdf's WebAssembly out of room); strict Flate refuses none; the 7 passed-through images match pdf-lib's decoding pixel for pixel, and PDF.js draws their pages exactly as it draws `main`'s.

**Stop rule fired: published fixture outputs more than 5% larger** (decision 10). Above 5%:

| Output | `main` | Branch | Change | Cause |
| --- | --- | --- | --- | --- |
| Image to PDF and WebP and TIFF to PDF, `palette.png` | 1,064 B | 2,508 B | +135.7% | the `/Indexed` lookup padded to 2^8 entries as hex (decision 1): 1,536 hex digits for 4 colours |
| Sign PDF, `palette.png` on each PDF fixture | | | +8.0% to +62.8% (+1,442 to +1,444 B each; 21 outputs) | the same padded lookup |
| Image to PDF and WebP and TIFF to PDF, `animated.png` | 836 B | 945 B | +13.0% | `/DecodeParms` and the PNG's own deflate data in place of pdf-lib's |
| Image to PDF and WebP and TIFF to PDF, `text-bomb.png` | 818 B | 893 B | +9.2% | `/DecodeParms` (a 1 × 1 picture) |
| Sign PDF, `animated.png` on `chinese-unembedded.pdf` and `flatten-cannot-draw.pdf` | 2,071 / 2,082 B | 2,179 / 2,190 B | +5.2% | as `animated.png` above |

`data-bomb.png` now fails as `FileDamaged` (`main`: a plain `Error`), as decision 7 asks. Every other differing output is within 5%: the other passed-through PNGs (+40 to +110 B), `grey-profile.png` −25.5% (passed through as one grey channel where pdf-lib stored three, its profile packed by our level-1 writer), and `profile.png`, `p3.jpg`, `tall.jpg`, `wide.jpg` +3 to +4 B, all in their profile streams (decision 7, allowed). The full list:

```
identical 590 differing 154 only branch 108 only main 0
only branch images__item-pictures__bomb.png.err 10
only branch images__pictures__huge.png.pdf 249747
only branch images__pictures__palette-escapes.png.pdf 947
only branch sign__item-pictures__bomb.png__chinese-unembedded.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-bomb-attachment.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-flate-bomb.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-jpeg-mismatch.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-json-bomb.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-lossless.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-packed.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-password.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-scans.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-small-jpg.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-text.pdf.err 14
only branch sign__item-pictures__bomb.png__damaged-cut.pdf.err 14
only branch sign__item-pictures__bomb.png__damaged-xref.pdf.err 14
only branch sign__item-pictures__bomb.png__extract-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__fill-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__fill-xfa.pdf.err 14
only branch sign__item-pictures__bomb.png__flatten-cannot-draw.pdf.err 14
only branch sign__item-pictures__bomb.png__flatten-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__form.pdf.err 14
only branch sign__item-pictures__bomb.png__grey-only.pdf.err 14
only branch sign__item-pictures__bomb.png__images.pdf.err 14
only branch sign__item-pictures__bomb.png__mixed.pdf.err 14
only branch sign__item-pictures__bomb.png__multilingual.pdf.err 14
only branch sign__item-pictures__bomb.png__not-a-pdf.pdf.err 14
only branch sign__item-pictures__bomb.png__page-tree-lies.pdf.err 14
only branch sign__item-pictures__bomb.png__pages-500.pdf.err 14
only branch sign__item-pictures__bomb.png__password.pdf.err 14
only branch sign__item-pictures__bomb.png__restricted.pdf.err 14
only branch sign__item-pictures__bomb.png__rich.pdf.err 14
only branch sign__item-pictures__bomb.png__scanned.pdf.err 14
only branch sign__item-pictures__bomb.png__tagged.pdf.err 14
only branch sign__item-pictures__bomb.png__text.pdf.err 14
only branch sign__item-pictures__bomb.png__warning.pdf.err 14
only branch sign__pictures__huge.png__chinese-unembedded.pdf.err 14
only branch sign__pictures__huge.png__compress-bomb-attachment.pdf.err 14
only branch sign__pictures__huge.png__compress-flate-bomb.pdf.err 14
only branch sign__pictures__huge.png__compress-jpeg-mismatch.pdf.err 14
only branch sign__pictures__huge.png__compress-json-bomb.pdf.err 14
only branch sign__pictures__huge.png__compress-kinds.pdf.err 14
only branch sign__pictures__huge.png__compress-lossless.pdf.err 14
only branch sign__pictures__huge.png__compress-packed.pdf.err 14
only branch sign__pictures__huge.png__compress-password.pdf.err 14
only branch sign__pictures__huge.png__compress-scans.pdf.err 14
only branch sign__pictures__huge.png__compress-small-jpg.pdf.err 14
only branch sign__pictures__huge.png__compress-text.pdf.err 14
only branch sign__pictures__huge.png__damaged-cut.pdf.err 14
only branch sign__pictures__huge.png__damaged-xref.pdf.err 14
only branch sign__pictures__huge.png__extract-kinds.pdf.err 14
only branch sign__pictures__huge.png__fill-kinds.pdf.err 14
only branch sign__pictures__huge.png__fill-xfa.pdf.err 14
only branch sign__pictures__huge.png__flatten-cannot-draw.pdf.err 14
only branch sign__pictures__huge.png__flatten-kinds.pdf.err 14
only branch sign__pictures__huge.png__form.pdf.err 14
only branch sign__pictures__huge.png__grey-only.pdf.err 14
only branch sign__pictures__huge.png__images.pdf.err 14
only branch sign__pictures__huge.png__mixed.pdf.err 14
only branch sign__pictures__huge.png__multilingual.pdf.err 14
only branch sign__pictures__huge.png__not-a-pdf.pdf.err 14
only branch sign__pictures__huge.png__page-tree-lies.pdf.err 14
only branch sign__pictures__huge.png__pages-500.pdf.err 14
only branch sign__pictures__huge.png__password.pdf.err 14
only branch sign__pictures__huge.png__restricted.pdf.err 14
only branch sign__pictures__huge.png__rich.pdf.err 14
only branch sign__pictures__huge.png__scanned.pdf.err 14
only branch sign__pictures__huge.png__tagged.pdf.err 14
only branch sign__pictures__huge.png__text.pdf.err 14
only branch sign__pictures__huge.png__warning.pdf.err 14
only branch sign__pictures__palette-escapes.png__chinese-unembedded.pdf 2185
only branch sign__pictures__palette-escapes.png__compress-bomb-attachment.pdf 1045893
only branch sign__pictures__palette-escapes.png__compress-flate-bomb.pdf 103987
only branch sign__pictures__palette-escapes.png__compress-jpeg-mismatch.pdf 15805
only branch sign__pictures__palette-escapes.png__compress-json-bomb.pdf.err 5
only branch sign__pictures__palette-escapes.png__compress-kinds.pdf 40888
only branch sign__pictures__palette-escapes.png__compress-lossless.pdf 17867
only branch sign__pictures__palette-escapes.png__compress-packed.pdf 4490
only branch sign__pictures__palette-escapes.png__compress-password.pdf.err 5
only branch sign__pictures__palette-escapes.png__compress-scans.pdf 635292
only branch sign__pictures__palette-escapes.png__compress-small-jpg.pdf 9844
only branch sign__pictures__palette-escapes.png__compress-text.pdf 3449
only branch sign__pictures__palette-escapes.png__damaged-cut.pdf.err 5
only branch sign__pictures__palette-escapes.png__damaged-xref.pdf.err 5
only branch sign__pictures__palette-escapes.png__extract-kinds.pdf 33974
only branch sign__pictures__palette-escapes.png__fill-kinds.pdf 16627
only branch sign__pictures__palette-escapes.png__fill-xfa.pdf 2374
only branch sign__pictures__palette-escapes.png__flatten-cannot-draw.pdf 2196
only branch sign__pictures__palette-escapes.png__flatten-kinds.pdf 8985
only branch sign__pictures__palette-escapes.png__form.pdf 3677
only branch sign__pictures__palette-escapes.png__grey-only.pdf 3761
only branch sign__pictures__palette-escapes.png__images.pdf 2581
only branch sign__pictures__palette-escapes.png__mixed.pdf 2644
only branch sign__pictures__palette-escapes.png__multilingual.pdf 38290
only branch sign__pictures__palette-escapes.png__not-a-pdf.pdf.err 5
only branch sign__pictures__palette-escapes.png__page-tree-lies.pdf.err 5
only branch sign__pictures__palette-escapes.png__pages-500.pdf 102570
only branch sign__pictures__palette-escapes.png__password.pdf.err 5
only branch sign__pictures__palette-escapes.png__restricted.pdf 4615
only branch sign__pictures__palette-escapes.png__rich.pdf 2714
only branch sign__pictures__palette-escapes.png__scanned.pdf 6992
only branch sign__pictures__palette-escapes.png__tagged.pdf 3546
only branch sign__pictures__palette-escapes.png__text.pdf 4580
only branch sign__pictures__palette-escapes.png__warning.pdf 4580
only branch webp__item-pictures__bomb.png.err 10
only branch webp__pictures__huge.png.pdf 249747
only branch webp__pictures__palette-escapes.png.pdf 947
diff images__extra__palette-escapes.png.pdf main 906 branch 947 (+4.53%) 
diff images__pictures__animated.png.pdf main 836 branch 945 (+13.04%) 
diff images__pictures__data-bomb.png.err main 5 branch 11 (+120.00%) Error -> FileDamaged
diff images__pictures__grey-profile.png.pdf main 1851 branch 1380 (-25.45%) 
diff images__pictures__p3.jpg.pdf main 1876 branch 1879 (+0.16%) 
diff images__pictures__palette.png.pdf main 1064 branch 2508 (+135.71%) 
diff images__pictures__profile.png.pdf main 1741 branch 1745 (+0.23%) 
diff images__pictures__tall.jpg.pdf main 41634 branch 41638 (+0.01%) 
diff images__pictures__text-bomb.png.pdf main 818 branch 893 (+9.17%) 
diff images__pictures__wide.jpg.pdf main 51817 branch 51821 (+0.01%) 
diff sign__extra__palette-escapes.png__chinese-unembedded.pdf main 2144 branch 2185 (+1.91%) 
diff sign__extra__palette-escapes.png__compress-bomb-attachment.pdf main 1045852 branch 1045893 (+0.00%) 
diff sign__extra__palette-escapes.png__compress-flate-bomb.pdf main 103946 branch 103987 (+0.04%) 
diff sign__extra__palette-escapes.png__compress-jpeg-mismatch.pdf main 15764 branch 15805 (+0.26%) 
diff sign__extra__palette-escapes.png__compress-kinds.pdf main 40848 branch 40888 (+0.10%) 
diff sign__extra__palette-escapes.png__compress-lossless.pdf main 17826 branch 17867 (+0.23%) 
diff sign__extra__palette-escapes.png__compress-packed.pdf main 4449 branch 4490 (+0.92%) 
diff sign__extra__palette-escapes.png__compress-scans.pdf main 635251 branch 635292 (+0.01%) 
diff sign__extra__palette-escapes.png__compress-small-jpg.pdf main 9803 branch 9844 (+0.42%) 
diff sign__extra__palette-escapes.png__compress-text.pdf main 3408 branch 3449 (+1.20%) 
diff sign__extra__palette-escapes.png__extract-kinds.pdf main 33933 branch 33974 (+0.12%) 
diff sign__extra__palette-escapes.png__fill-kinds.pdf main 16586 branch 16627 (+0.25%) 
diff sign__extra__palette-escapes.png__fill-xfa.pdf main 2332 branch 2374 (+1.80%) 
diff sign__extra__palette-escapes.png__flatten-cannot-draw.pdf main 2155 branch 2196 (+1.90%) 
diff sign__extra__palette-escapes.png__flatten-kinds.pdf main 8944 branch 8985 (+0.46%) 
diff sign__extra__palette-escapes.png__form.pdf main 3636 branch 3677 (+1.13%) 
diff sign__extra__palette-escapes.png__grey-only.pdf main 3720 branch 3761 (+1.10%) 
diff sign__extra__palette-escapes.png__images.pdf main 2540 branch 2581 (+1.61%) 
diff sign__extra__palette-escapes.png__mixed.pdf main 2602 branch 2644 (+1.61%) 
diff sign__extra__palette-escapes.png__multilingual.pdf main 38249 branch 38290 (+0.11%) 
diff sign__extra__palette-escapes.png__pages-500.pdf main 102528 branch 102570 (+0.04%) 
diff sign__extra__palette-escapes.png__restricted.pdf main 4574 branch 4615 (+0.90%) 
diff sign__extra__palette-escapes.png__rich.pdf main 2673 branch 2714 (+1.53%) 
diff sign__extra__palette-escapes.png__scanned.pdf main 6950 branch 6992 (+0.60%) 
diff sign__extra__palette-escapes.png__tagged.pdf main 3505 branch 3546 (+1.17%) 
diff sign__extra__palette-escapes.png__text.pdf main 4539 branch 4580 (+0.90%) 
diff sign__extra__palette-escapes.png__warning.pdf main 4539 branch 4580 (+0.90%) 
diff sign__pictures__animated.png__chinese-unembedded.pdf main 2071 branch 2179 (+5.21%) 
diff sign__pictures__animated.png__compress-bomb-attachment.pdf main 1045782 branch 1045891 (+0.01%) 
diff sign__pictures__animated.png__compress-flate-bomb.pdf main 103877 branch 103985 (+0.10%) 
diff sign__pictures__animated.png__compress-jpeg-mismatch.pdf main 15694 branch 15802 (+0.69%) 
diff sign__pictures__animated.png__compress-kinds.pdf main 40780 branch 40887 (+0.26%) 
diff sign__pictures__animated.png__compress-lossless.pdf main 17758 branch 17866 (+0.61%) 
diff sign__pictures__animated.png__compress-packed.pdf main 4377 branch 4484 (+2.44%) 
diff sign__pictures__animated.png__compress-scans.pdf main 635183 branch 635291 (+0.02%) 
diff sign__pictures__animated.png__compress-small-jpg.pdf main 9735 branch 9843 (+1.11%) 
diff sign__pictures__animated.png__compress-text.pdf main 3340 branch 3448 (+3.23%) 
diff sign__pictures__animated.png__extract-kinds.pdf main 33862 branch 33972 (+0.32%) 
diff sign__pictures__animated.png__fill-kinds.pdf main 16513 branch 16621 (+0.65%) 
diff sign__pictures__animated.png__fill-xfa.pdf main 2259 branch 2367 (+4.78%) 
diff sign__pictures__animated.png__flatten-cannot-draw.pdf main 2082 branch 2190 (+5.19%) 
diff sign__pictures__animated.png__flatten-kinds.pdf main 8869 branch 8977 (+1.22%) 
diff sign__pictures__animated.png__form.pdf main 3563 branch 3671 (+3.03%) 
diff sign__pictures__animated.png__grey-only.pdf main 3650 branch 3758 (+2.96%) 
diff sign__pictures__animated.png__images.pdf main 2467 branch 2575 (+4.38%) 
diff sign__pictures__animated.png__mixed.pdf main 2529 branch 2638 (+4.31%) 
diff sign__pictures__animated.png__multilingual.pdf main 38180 branch 38288 (+0.28%) 
diff sign__pictures__animated.png__pages-500.pdf main 102454 branch 102562 (+0.11%) 
diff sign__pictures__animated.png__restricted.pdf main 4501 branch 4609 (+2.40%) 
diff sign__pictures__animated.png__rich.pdf main 2600 branch 2708 (+4.15%) 
diff sign__pictures__animated.png__scanned.pdf main 6877 branch 6985 (+1.57%) 
diff sign__pictures__animated.png__tagged.pdf main 3435 branch 3543 (+3.14%) 
diff sign__pictures__animated.png__text.pdf main 4466 branch 4574 (+2.42%) 
diff sign__pictures__animated.png__warning.pdf main 4466 branch 4574 (+2.42%) 
diff sign__pictures__grey-profile.png__chinese-unembedded.pdf main 3092 branch 2621 (-15.23%) 
diff sign__pictures__grey-profile.png__compress-bomb-attachment.pdf main 1046798 branch 1046327 (-0.04%) 
diff sign__pictures__grey-profile.png__compress-flate-bomb.pdf main 104896 branch 104425 (-0.45%) 
diff sign__pictures__grey-profile.png__compress-jpeg-mismatch.pdf main 16713 branch 16242 (-2.82%) 
diff sign__pictures__grey-profile.png__compress-kinds.pdf main 41799 branch 41328 (-1.13%) 
diff sign__pictures__grey-profile.png__compress-lossless.pdf main 18774 branch 18303 (-2.51%) 
diff sign__pictures__grey-profile.png__compress-packed.pdf main 5397 branch 4926 (-8.73%) 
diff sign__pictures__grey-profile.png__compress-scans.pdf main 636199 branch 635728 (-0.07%) 
diff sign__pictures__grey-profile.png__compress-small-jpg.pdf main 10752 branch 10280 (-4.39%) 
diff sign__pictures__grey-profile.png__compress-text.pdf main 4356 branch 3884 (-10.84%) 
diff sign__pictures__grey-profile.png__extract-kinds.pdf main 34882 branch 34412 (-1.35%) 
diff sign__pictures__grey-profile.png__fill-kinds.pdf main 17533 branch 17063 (-2.68%) 
diff sign__pictures__grey-profile.png__fill-xfa.pdf main 3280 branch 2809 (-14.36%) 
diff sign__pictures__grey-profile.png__flatten-cannot-draw.pdf main 3103 branch 2632 (-15.18%) 
diff sign__pictures__grey-profile.png__flatten-kinds.pdf main 9892 branch 9421 (-4.76%) 
diff sign__pictures__grey-profile.png__form.pdf main 4584 branch 4113 (-10.27%) 
diff sign__pictures__grey-profile.png__grey-only.pdf main 4662 branch 4191 (-10.10%) 
diff sign__pictures__grey-profile.png__images.pdf main 3488 branch 3017 (-13.50%) 
diff sign__pictures__grey-profile.png__mixed.pdf main 3550 branch 3079 (-13.27%) 
diff sign__pictures__grey-profile.png__multilingual.pdf main 39191 branch 38721 (-1.20%) 
diff sign__pictures__grey-profile.png__pages-500.pdf main 103475 branch 103003 (-0.46%) 
diff sign__pictures__grey-profile.png__restricted.pdf main 5522 branch 5050 (-8.55%) 
diff sign__pictures__grey-profile.png__rich.pdf main 3621 branch 3150 (-13.01%) 
diff sign__pictures__grey-profile.png__scanned.pdf main 7898 branch 7427 (-5.96%) 
diff sign__pictures__grey-profile.png__tagged.pdf main 4447 branch 3976 (-10.59%) 
diff sign__pictures__grey-profile.png__text.pdf main 5487 branch 5016 (-8.58%) 
diff sign__pictures__grey-profile.png__warning.pdf main 5487 branch 5016 (-8.58%) 
diff sign__pictures__palette.png__chinese-unembedded.pdf main 2299 branch 3742 (+62.77%) 
diff sign__pictures__palette.png__compress-bomb-attachment.pdf main 1046012 branch 1047454 (+0.14%) 
diff sign__pictures__palette.png__compress-flate-bomb.pdf main 104105 branch 105547 (+1.39%) 
diff sign__pictures__palette.png__compress-jpeg-mismatch.pdf main 15922 branch 17365 (+9.06%) 
diff sign__pictures__palette.png__compress-kinds.pdf main 41007 branch 42449 (+3.52%) 
diff sign__pictures__palette.png__compress-lossless.pdf main 17985 branch 19428 (+8.02%) 
diff sign__pictures__palette.png__compress-packed.pdf main 4604 branch 6047 (+31.34%) 
diff sign__pictures__palette.png__compress-scans.pdf main 635410 branch 636853 (+0.23%) 
diff sign__pictures__palette.png__compress-small-jpg.pdf main 9962 branch 11406 (+14.50%) 
diff sign__pictures__palette.png__compress-text.pdf main 3567 branch 5010 (+40.45%) 
diff sign__pictures__palette.png__extract-kinds.pdf main 34091 branch 35533 (+4.23%) 
diff sign__pictures__palette.png__fill-kinds.pdf main 16741 branch 18184 (+8.62%) 
diff sign__pictures__palette.png__fill-xfa.pdf main 2488 branch 3930 (+57.96%) 
diff sign__pictures__palette.png__flatten-cannot-draw.pdf main 2310 branch 3753 (+62.47%) 
diff sign__pictures__palette.png__flatten-kinds.pdf main 9098 branch 10542 (+15.87%) 
diff sign__pictures__palette.png__form.pdf main 3791 branch 5234 (+38.06%) 
diff sign__pictures__palette.png__grey-only.pdf main 3878 branch 5321 (+37.21%) 
diff sign__pictures__palette.png__images.pdf main 2696 branch 4138 (+53.49%) 
diff sign__pictures__palette.png__mixed.pdf main 2758 branch 4200 (+52.28%) 
diff sign__pictures__palette.png__multilingual.pdf main 38407 branch 39849 (+3.75%) 
diff sign__pictures__palette.png__pages-500.pdf main 102683 branch 104126 (+1.41%) 
diff sign__pictures__palette.png__restricted.pdf main 4730 branch 6172 (+30.49%) 
diff sign__pictures__palette.png__rich.pdf main 2828 branch 4271 (+51.03%) 
diff sign__pictures__palette.png__scanned.pdf main 7106 branch 8548 (+20.29%) 
diff sign__pictures__palette.png__tagged.pdf main 3664 branch 5106 (+39.36%) 
diff sign__pictures__palette.png__text.pdf main 4694 branch 6137 (+30.74%) 
diff sign__pictures__palette.png__warning.pdf main 4694 branch 6137 (+30.74%) 
diff sign__pictures__text-bomb.png__chinese-unembedded.pdf main 2045 branch 2120 (+3.67%) 
diff sign__pictures__text-bomb.png__compress-bomb-attachment.pdf main 1045759 branch 1045834 (+0.01%) 
diff sign__pictures__text-bomb.png__compress-flate-bomb.pdf main 103850 branch 103925 (+0.07%) 
diff sign__pictures__text-bomb.png__compress-jpeg-mismatch.pdf main 15667 branch 15742 (+0.48%) 
diff sign__pictures__text-bomb.png__compress-kinds.pdf main 40753 branch 40828 (+0.18%) 
diff sign__pictures__text-bomb.png__compress-lossless.pdf main 17732 branch 17807 (+0.42%) 
diff sign__pictures__text-bomb.png__compress-packed.pdf main 4351 branch 4425 (+1.70%) 
diff sign__pictures__text-bomb.png__compress-scans.pdf main 635157 branch 635232 (+0.01%) 
diff sign__pictures__text-bomb.png__compress-small-jpg.pdf main 9709 branch 9784 (+0.77%) 
diff sign__pictures__text-bomb.png__compress-text.pdf main 3314 branch 3389 (+2.26%) 
diff sign__pictures__text-bomb.png__extract-kinds.pdf main 33836 branch 33911 (+0.22%) 
diff sign__pictures__text-bomb.png__fill-kinds.pdf main 16487 branch 16561 (+0.45%) 
diff sign__pictures__text-bomb.png__fill-xfa.pdf main 2233 branch 2308 (+3.36%) 
diff sign__pictures__text-bomb.png__flatten-cannot-draw.pdf main 2056 branch 2131 (+3.65%) 
diff sign__pictures__text-bomb.png__flatten-kinds.pdf main 8843 branch 8918 (+0.85%) 
diff sign__pictures__text-bomb.png__form.pdf main 3537 branch 3612 (+2.12%) 
diff sign__pictures__text-bomb.png__grey-only.pdf main 3621 branch 3696 (+2.07%) 
diff sign__pictures__text-bomb.png__images.pdf main 2441 branch 2516 (+3.07%) 
diff sign__pictures__text-bomb.png__mixed.pdf main 2503 branch 2578 (+3.00%) 
diff sign__pictures__text-bomb.png__multilingual.pdf main 38154 branch 38229 (+0.20%) 
diff sign__pictures__text-bomb.png__pages-500.pdf main 102426 branch 102502 (+0.07%) 
diff sign__pictures__text-bomb.png__restricted.pdf main 4475 branch 4550 (+1.68%) 
diff sign__pictures__text-bomb.png__rich.pdf main 2574 branch 2649 (+2.91%) 
diff sign__pictures__text-bomb.png__scanned.pdf main 6851 branch 6926 (+1.09%) 
diff sign__pictures__text-bomb.png__tagged.pdf main 3406 branch 3481 (+2.20%) 
diff sign__pictures__text-bomb.png__text.pdf main 4440 branch 4515 (+1.69%) 
diff sign__pictures__text-bomb.png__warning.pdf main 4440 branch 4515 (+1.69%) 
diff webp__extra__palette-escapes.png.pdf main 906 branch 947 (+4.53%) 
diff webp__pictures__animated.png.pdf main 836 branch 945 (+13.04%) 
diff webp__pictures__grey-profile.png.pdf main 1851 branch 1380 (-25.45%) 
diff webp__pictures__p3.jpg.pdf main 1876 branch 1879 (+0.16%) 
diff webp__pictures__palette.png.pdf main 1064 branch 2508 (+135.71%) 
diff webp__pictures__profile.png.pdf main 1741 branch 1745 (+0.23%) 
diff webp__pictures__tall.jpg.pdf main 41634 branch 41638 (+0.01%) 
diff webp__pictures__text-bomb.png.pdf main 818 branch 893 (+9.17%) 
diff webp__pictures__wide.jpg.pdf main 51817 branch 51821 (+0.01%) 
```

## Fixture comparison with `main` (task 3.5, second run, after Build decision 18)

The same comparison as the first run, after the palette lookup became a level-1 stream (Build decision 18): the same trees, files, `Date.now` pin and `main` outputs (`main` again leaves out `huge.png` and `item-pictures/bomb.png`).

744 outputs compared: 590 identical, 154 differing; 108 only on the branch. Checks on all 552 branch PDFs: `qpdf --check` passes on all but `huge.jpg`'s two outputs, byte for byte `main`'s (exit 2 there too); strict Flate refuses none; the 7 passed-through images match pdf-lib's decoding pixel for pixel (the lookup stream inflated and applied); PDF.js draws every passed-through page exactly as it draws `main`'s.

**No stop** under the restated rule (more than 5% **and** more than 512 B larger). `palette.png` is now 1,064 → 1,075 B (+1.0%), and Sign PDF with `palette.png` +11 B on each PDF fixture. Outputs more than 5% larger but within 512 B, listed as Build decision 18 asks:

| Output | `main` | Branch | Change |
| --- | --- | --- | --- |
| Image to PDF, `palette-escapes.png` (given from outside the fixtures) | 906 B | 1,021 B | +115 B, +12.7% |
| WebP and TIFF to PDF, `palette-escapes.png` (given from outside the fixtures) | 906 B | 1,021 B | +115 B, +12.7% |
| Image to PDF, `animated.png` | 836 B | 945 B | +109 B, +13.0% |
| WebP and TIFF to PDF, `animated.png` | 836 B | 945 B | +109 B, +13.0% |
| Image to PDF, `text-bomb.png` | 818 B | 893 B | +75 B, +9.2% |
| WebP and TIFF to PDF, `text-bomb.png` | 818 B | 893 B | +75 B, +9.2% |
| Sign PDF, `palette-escapes.png` on `chinese-unembedded.pdf` | 2,144 B | 2,259 B | +115 B, +5.4% |
| Sign PDF, `palette-escapes.png` on `flatten-cannot-draw.pdf` | 2,155 B | 2,270 B | +115 B, +5.3% |
| Sign PDF, `animated.png` on `chinese-unembedded.pdf` | 2,071 B | 2,179 B | +108 B, +5.2% |
| Sign PDF, `animated.png` on `flatten-cannot-draw.pdf` | 2,082 B | 2,190 B | +108 B, +5.2% |

`palette-escapes.png` (64 × 32, 2-bit, 100 B) is so small that the fixed parts dominate: `main` stores pdf-lib's 8-bit RGB data, which packs to very little for this picture, while the branch writes the PNG's own data with `/DecodeParms`, an `/Indexed` space and a separate lookup stream object of 4 entries. `palette.png` (120 × 80, 8-bit) gains only 11 B because its own data is smaller than pdf-lib's RGB. `data-bomb.png` fails as `FileDamaged` (`main`: a plain `Error`), as decision 7 asks. Every other difference is as in the first run. The full list:

```
identical 590 differing 154 only branch 108 only main 0
only branch images__item-pictures__bomb.png.err 10
only branch images__pictures__huge.png.pdf 249747
only branch images__pictures__palette-escapes.png.pdf 1021
only branch sign__item-pictures__bomb.png__chinese-unembedded.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-bomb-attachment.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-flate-bomb.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-jpeg-mismatch.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-json-bomb.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-lossless.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-packed.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-password.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-scans.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-small-jpg.pdf.err 14
only branch sign__item-pictures__bomb.png__compress-text.pdf.err 14
only branch sign__item-pictures__bomb.png__damaged-cut.pdf.err 14
only branch sign__item-pictures__bomb.png__damaged-xref.pdf.err 14
only branch sign__item-pictures__bomb.png__extract-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__fill-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__fill-xfa.pdf.err 14
only branch sign__item-pictures__bomb.png__flatten-cannot-draw.pdf.err 14
only branch sign__item-pictures__bomb.png__flatten-kinds.pdf.err 14
only branch sign__item-pictures__bomb.png__form.pdf.err 14
only branch sign__item-pictures__bomb.png__grey-only.pdf.err 14
only branch sign__item-pictures__bomb.png__images.pdf.err 14
only branch sign__item-pictures__bomb.png__mixed.pdf.err 14
only branch sign__item-pictures__bomb.png__multilingual.pdf.err 14
only branch sign__item-pictures__bomb.png__not-a-pdf.pdf.err 14
only branch sign__item-pictures__bomb.png__page-tree-lies.pdf.err 14
only branch sign__item-pictures__bomb.png__pages-500.pdf.err 14
only branch sign__item-pictures__bomb.png__password.pdf.err 14
only branch sign__item-pictures__bomb.png__restricted.pdf.err 14
only branch sign__item-pictures__bomb.png__rich.pdf.err 14
only branch sign__item-pictures__bomb.png__scanned.pdf.err 14
only branch sign__item-pictures__bomb.png__tagged.pdf.err 14
only branch sign__item-pictures__bomb.png__text.pdf.err 14
only branch sign__item-pictures__bomb.png__warning.pdf.err 14
only branch sign__pictures__huge.png__chinese-unembedded.pdf.err 14
only branch sign__pictures__huge.png__compress-bomb-attachment.pdf.err 14
only branch sign__pictures__huge.png__compress-flate-bomb.pdf.err 14
only branch sign__pictures__huge.png__compress-jpeg-mismatch.pdf.err 14
only branch sign__pictures__huge.png__compress-json-bomb.pdf.err 14
only branch sign__pictures__huge.png__compress-kinds.pdf.err 14
only branch sign__pictures__huge.png__compress-lossless.pdf.err 14
only branch sign__pictures__huge.png__compress-packed.pdf.err 14
only branch sign__pictures__huge.png__compress-password.pdf.err 14
only branch sign__pictures__huge.png__compress-scans.pdf.err 14
only branch sign__pictures__huge.png__compress-small-jpg.pdf.err 14
only branch sign__pictures__huge.png__compress-text.pdf.err 14
only branch sign__pictures__huge.png__damaged-cut.pdf.err 14
only branch sign__pictures__huge.png__damaged-xref.pdf.err 14
only branch sign__pictures__huge.png__extract-kinds.pdf.err 14
only branch sign__pictures__huge.png__fill-kinds.pdf.err 14
only branch sign__pictures__huge.png__fill-xfa.pdf.err 14
only branch sign__pictures__huge.png__flatten-cannot-draw.pdf.err 14
only branch sign__pictures__huge.png__flatten-kinds.pdf.err 14
only branch sign__pictures__huge.png__form.pdf.err 14
only branch sign__pictures__huge.png__grey-only.pdf.err 14
only branch sign__pictures__huge.png__images.pdf.err 14
only branch sign__pictures__huge.png__mixed.pdf.err 14
only branch sign__pictures__huge.png__multilingual.pdf.err 14
only branch sign__pictures__huge.png__not-a-pdf.pdf.err 14
only branch sign__pictures__huge.png__page-tree-lies.pdf.err 14
only branch sign__pictures__huge.png__pages-500.pdf.err 14
only branch sign__pictures__huge.png__password.pdf.err 14
only branch sign__pictures__huge.png__restricted.pdf.err 14
only branch sign__pictures__huge.png__rich.pdf.err 14
only branch sign__pictures__huge.png__scanned.pdf.err 14
only branch sign__pictures__huge.png__tagged.pdf.err 14
only branch sign__pictures__huge.png__text.pdf.err 14
only branch sign__pictures__huge.png__warning.pdf.err 14
only branch sign__pictures__palette-escapes.png__chinese-unembedded.pdf 2259
only branch sign__pictures__palette-escapes.png__compress-bomb-attachment.pdf 1045967
only branch sign__pictures__palette-escapes.png__compress-flate-bomb.pdf 104061
only branch sign__pictures__palette-escapes.png__compress-jpeg-mismatch.pdf 15879
only branch sign__pictures__palette-escapes.png__compress-json-bomb.pdf.err 5
only branch sign__pictures__palette-escapes.png__compress-kinds.pdf 40963
only branch sign__pictures__palette-escapes.png__compress-lossless.pdf 17941
only branch sign__pictures__palette-escapes.png__compress-packed.pdf 4564
only branch sign__pictures__palette-escapes.png__compress-password.pdf.err 5
only branch sign__pictures__palette-escapes.png__compress-scans.pdf 635366
only branch sign__pictures__palette-escapes.png__compress-small-jpg.pdf 9918
only branch sign__pictures__palette-escapes.png__compress-text.pdf 3523
only branch sign__pictures__palette-escapes.png__damaged-cut.pdf.err 5
only branch sign__pictures__palette-escapes.png__damaged-xref.pdf.err 5
only branch sign__pictures__palette-escapes.png__extract-kinds.pdf 34047
only branch sign__pictures__palette-escapes.png__fill-kinds.pdf 16703
only branch sign__pictures__palette-escapes.png__fill-xfa.pdf 2446
only branch sign__pictures__palette-escapes.png__flatten-cannot-draw.pdf 2270
only branch sign__pictures__palette-escapes.png__flatten-kinds.pdf 9059
only branch sign__pictures__palette-escapes.png__form.pdf 3751
only branch sign__pictures__palette-escapes.png__grey-only.pdf 3835
only branch sign__pictures__palette-escapes.png__images.pdf 2655
only branch sign__pictures__palette-escapes.png__mixed.pdf 2717
only branch sign__pictures__palette-escapes.png__multilingual.pdf 38365
only branch sign__pictures__palette-escapes.png__not-a-pdf.pdf.err 5
only branch sign__pictures__palette-escapes.png__page-tree-lies.pdf.err 5
only branch sign__pictures__palette-escapes.png__pages-500.pdf 102647
only branch sign__pictures__palette-escapes.png__password.pdf.err 5
only branch sign__pictures__palette-escapes.png__restricted.pdf 4688
only branch sign__pictures__palette-escapes.png__rich.pdf 2787
only branch sign__pictures__palette-escapes.png__scanned.pdf 7065
only branch sign__pictures__palette-escapes.png__tagged.pdf 3620
only branch sign__pictures__palette-escapes.png__text.pdf 4654
only branch sign__pictures__palette-escapes.png__warning.pdf 4654
only branch webp__item-pictures__bomb.png.err 10
only branch webp__pictures__huge.png.pdf 249747
only branch webp__pictures__palette-escapes.png.pdf 1021
diff images__extra__palette-escapes.png.pdf main 906 branch 1021 (+12.69%) 
diff images__pictures__animated.png.pdf main 836 branch 945 (+13.04%) 
diff images__pictures__data-bomb.png.err main 5 branch 11 (+120.00%) Error -> FileDamaged
diff images__pictures__grey-profile.png.pdf main 1851 branch 1380 (-25.45%) 
diff images__pictures__p3.jpg.pdf main 1876 branch 1879 (+0.16%) 
diff images__pictures__palette.png.pdf main 1064 branch 1075 (+1.03%) 
diff images__pictures__profile.png.pdf main 1741 branch 1745 (+0.23%) 
diff images__pictures__tall.jpg.pdf main 41634 branch 41638 (+0.01%) 
diff images__pictures__text-bomb.png.pdf main 818 branch 893 (+9.17%) 
diff images__pictures__wide.jpg.pdf main 51817 branch 51821 (+0.01%) 
diff sign__extra__palette-escapes.png__chinese-unembedded.pdf main 2144 branch 2259 (+5.36%) 
diff sign__extra__palette-escapes.png__compress-bomb-attachment.pdf main 1045852 branch 1045967 (+0.01%) 
diff sign__extra__palette-escapes.png__compress-flate-bomb.pdf main 103946 branch 104061 (+0.11%) 
diff sign__extra__palette-escapes.png__compress-jpeg-mismatch.pdf main 15764 branch 15879 (+0.73%) 
diff sign__extra__palette-escapes.png__compress-kinds.pdf main 40848 branch 40963 (+0.28%) 
diff sign__extra__palette-escapes.png__compress-lossless.pdf main 17826 branch 17941 (+0.65%) 
diff sign__extra__palette-escapes.png__compress-packed.pdf main 4449 branch 4564 (+2.58%) 
diff sign__extra__palette-escapes.png__compress-scans.pdf main 635251 branch 635366 (+0.02%) 
diff sign__extra__palette-escapes.png__compress-small-jpg.pdf main 9803 branch 9918 (+1.17%) 
diff sign__extra__palette-escapes.png__compress-text.pdf main 3408 branch 3523 (+3.37%) 
diff sign__extra__palette-escapes.png__extract-kinds.pdf main 33933 branch 34047 (+0.34%) 
diff sign__extra__palette-escapes.png__fill-kinds.pdf main 16586 branch 16703 (+0.71%) 
diff sign__extra__palette-escapes.png__fill-xfa.pdf main 2332 branch 2446 (+4.89%) 
diff sign__extra__palette-escapes.png__flatten-cannot-draw.pdf main 2155 branch 2270 (+5.34%) 
diff sign__extra__palette-escapes.png__flatten-kinds.pdf main 8944 branch 9059 (+1.29%) 
diff sign__extra__palette-escapes.png__form.pdf main 3636 branch 3751 (+3.16%) 
diff sign__extra__palette-escapes.png__grey-only.pdf main 3720 branch 3835 (+3.09%) 
diff sign__extra__palette-escapes.png__images.pdf main 2540 branch 2655 (+4.53%) 
diff sign__extra__palette-escapes.png__mixed.pdf main 2602 branch 2717 (+4.42%) 
diff sign__extra__palette-escapes.png__multilingual.pdf main 38249 branch 38365 (+0.30%) 
diff sign__extra__palette-escapes.png__pages-500.pdf main 102528 branch 102647 (+0.12%) 
diff sign__extra__palette-escapes.png__restricted.pdf main 4574 branch 4688 (+2.49%) 
diff sign__extra__palette-escapes.png__rich.pdf main 2673 branch 2787 (+4.26%) 
diff sign__extra__palette-escapes.png__scanned.pdf main 6950 branch 7065 (+1.65%) 
diff sign__extra__palette-escapes.png__tagged.pdf main 3505 branch 3620 (+3.28%) 
diff sign__extra__palette-escapes.png__text.pdf main 4539 branch 4654 (+2.53%) 
diff sign__extra__palette-escapes.png__warning.pdf main 4539 branch 4654 (+2.53%) 
diff sign__pictures__animated.png__chinese-unembedded.pdf main 2071 branch 2179 (+5.21%) 
diff sign__pictures__animated.png__compress-bomb-attachment.pdf main 1045782 branch 1045891 (+0.01%) 
diff sign__pictures__animated.png__compress-flate-bomb.pdf main 103877 branch 103985 (+0.10%) 
diff sign__pictures__animated.png__compress-jpeg-mismatch.pdf main 15694 branch 15802 (+0.69%) 
diff sign__pictures__animated.png__compress-kinds.pdf main 40780 branch 40887 (+0.26%) 
diff sign__pictures__animated.png__compress-lossless.pdf main 17758 branch 17866 (+0.61%) 
diff sign__pictures__animated.png__compress-packed.pdf main 4377 branch 4484 (+2.44%) 
diff sign__pictures__animated.png__compress-scans.pdf main 635183 branch 635291 (+0.02%) 
diff sign__pictures__animated.png__compress-small-jpg.pdf main 9735 branch 9843 (+1.11%) 
diff sign__pictures__animated.png__compress-text.pdf main 3340 branch 3448 (+3.23%) 
diff sign__pictures__animated.png__extract-kinds.pdf main 33862 branch 33972 (+0.32%) 
diff sign__pictures__animated.png__fill-kinds.pdf main 16513 branch 16621 (+0.65%) 
diff sign__pictures__animated.png__fill-xfa.pdf main 2259 branch 2367 (+4.78%) 
diff sign__pictures__animated.png__flatten-cannot-draw.pdf main 2082 branch 2190 (+5.19%) 
diff sign__pictures__animated.png__flatten-kinds.pdf main 8869 branch 8977 (+1.22%) 
diff sign__pictures__animated.png__form.pdf main 3563 branch 3671 (+3.03%) 
diff sign__pictures__animated.png__grey-only.pdf main 3650 branch 3758 (+2.96%) 
diff sign__pictures__animated.png__images.pdf main 2467 branch 2575 (+4.38%) 
diff sign__pictures__animated.png__mixed.pdf main 2529 branch 2638 (+4.31%) 
diff sign__pictures__animated.png__multilingual.pdf main 38180 branch 38288 (+0.28%) 
diff sign__pictures__animated.png__pages-500.pdf main 102454 branch 102562 (+0.11%) 
diff sign__pictures__animated.png__restricted.pdf main 4501 branch 4609 (+2.40%) 
diff sign__pictures__animated.png__rich.pdf main 2600 branch 2708 (+4.15%) 
diff sign__pictures__animated.png__scanned.pdf main 6877 branch 6985 (+1.57%) 
diff sign__pictures__animated.png__tagged.pdf main 3435 branch 3543 (+3.14%) 
diff sign__pictures__animated.png__text.pdf main 4466 branch 4574 (+2.42%) 
diff sign__pictures__animated.png__warning.pdf main 4466 branch 4574 (+2.42%) 
diff sign__pictures__grey-profile.png__chinese-unembedded.pdf main 3092 branch 2621 (-15.23%) 
diff sign__pictures__grey-profile.png__compress-bomb-attachment.pdf main 1046798 branch 1046327 (-0.04%) 
diff sign__pictures__grey-profile.png__compress-flate-bomb.pdf main 104896 branch 104425 (-0.45%) 
diff sign__pictures__grey-profile.png__compress-jpeg-mismatch.pdf main 16713 branch 16242 (-2.82%) 
diff sign__pictures__grey-profile.png__compress-kinds.pdf main 41799 branch 41328 (-1.13%) 
diff sign__pictures__grey-profile.png__compress-lossless.pdf main 18774 branch 18303 (-2.51%) 
diff sign__pictures__grey-profile.png__compress-packed.pdf main 5397 branch 4926 (-8.73%) 
diff sign__pictures__grey-profile.png__compress-scans.pdf main 636199 branch 635728 (-0.07%) 
diff sign__pictures__grey-profile.png__compress-small-jpg.pdf main 10752 branch 10280 (-4.39%) 
diff sign__pictures__grey-profile.png__compress-text.pdf main 4356 branch 3884 (-10.84%) 
diff sign__pictures__grey-profile.png__extract-kinds.pdf main 34882 branch 34412 (-1.35%) 
diff sign__pictures__grey-profile.png__fill-kinds.pdf main 17533 branch 17063 (-2.68%) 
diff sign__pictures__grey-profile.png__fill-xfa.pdf main 3280 branch 2809 (-14.36%) 
diff sign__pictures__grey-profile.png__flatten-cannot-draw.pdf main 3103 branch 2632 (-15.18%) 
diff sign__pictures__grey-profile.png__flatten-kinds.pdf main 9892 branch 9421 (-4.76%) 
diff sign__pictures__grey-profile.png__form.pdf main 4584 branch 4113 (-10.27%) 
diff sign__pictures__grey-profile.png__grey-only.pdf main 4662 branch 4191 (-10.10%) 
diff sign__pictures__grey-profile.png__images.pdf main 3488 branch 3017 (-13.50%) 
diff sign__pictures__grey-profile.png__mixed.pdf main 3550 branch 3079 (-13.27%) 
diff sign__pictures__grey-profile.png__multilingual.pdf main 39191 branch 38721 (-1.20%) 
diff sign__pictures__grey-profile.png__pages-500.pdf main 103475 branch 103003 (-0.46%) 
diff sign__pictures__grey-profile.png__restricted.pdf main 5522 branch 5050 (-8.55%) 
diff sign__pictures__grey-profile.png__rich.pdf main 3621 branch 3150 (-13.01%) 
diff sign__pictures__grey-profile.png__scanned.pdf main 7898 branch 7427 (-5.96%) 
diff sign__pictures__grey-profile.png__tagged.pdf main 4447 branch 3976 (-10.59%) 
diff sign__pictures__grey-profile.png__text.pdf main 5487 branch 5016 (-8.58%) 
diff sign__pictures__grey-profile.png__warning.pdf main 5487 branch 5016 (-8.58%) 
diff sign__pictures__palette.png__chinese-unembedded.pdf main 2299 branch 2310 (+0.48%) 
diff sign__pictures__palette.png__compress-bomb-attachment.pdf main 1046012 branch 1046022 (+0.00%) 
diff sign__pictures__palette.png__compress-flate-bomb.pdf main 104105 branch 104116 (+0.01%) 
diff sign__pictures__palette.png__compress-jpeg-mismatch.pdf main 15922 branch 15933 (+0.07%) 
diff sign__pictures__palette.png__compress-kinds.pdf main 41007 branch 41017 (+0.02%) 
diff sign__pictures__palette.png__compress-lossless.pdf main 17985 branch 17995 (+0.06%) 
diff sign__pictures__palette.png__compress-packed.pdf main 4604 branch 4615 (+0.24%) 
diff sign__pictures__palette.png__compress-scans.pdf main 635410 branch 635421 (+0.00%) 
diff sign__pictures__palette.png__compress-small-jpg.pdf main 9962 branch 9973 (+0.11%) 
diff sign__pictures__palette.png__compress-text.pdf main 3567 branch 3578 (+0.31%) 
diff sign__pictures__palette.png__extract-kinds.pdf main 34091 branch 34103 (+0.04%) 
diff sign__pictures__palette.png__fill-kinds.pdf main 16741 branch 16754 (+0.08%) 
diff sign__pictures__palette.png__fill-xfa.pdf main 2488 branch 2498 (+0.40%) 
diff sign__pictures__palette.png__flatten-cannot-draw.pdf main 2310 branch 2321 (+0.48%) 
diff sign__pictures__palette.png__flatten-kinds.pdf main 9098 branch 9108 (+0.11%) 
diff sign__pictures__palette.png__form.pdf main 3791 branch 3802 (+0.29%) 
diff sign__pictures__palette.png__grey-only.pdf main 3878 branch 3889 (+0.28%) 
diff sign__pictures__palette.png__images.pdf main 2696 branch 2706 (+0.37%) 
diff sign__pictures__palette.png__mixed.pdf main 2758 branch 2769 (+0.40%) 
diff sign__pictures__palette.png__multilingual.pdf main 38407 branch 38419 (+0.03%) 
diff sign__pictures__palette.png__pages-500.pdf main 102683 branch 102697 (+0.01%) 
diff sign__pictures__palette.png__restricted.pdf main 4730 branch 4739 (+0.19%) 
diff sign__pictures__palette.png__rich.pdf main 2828 branch 2838 (+0.35%) 
diff sign__pictures__palette.png__scanned.pdf main 7106 branch 7117 (+0.15%) 
diff sign__pictures__palette.png__tagged.pdf main 3664 branch 3674 (+0.27%) 
diff sign__pictures__palette.png__text.pdf main 4694 branch 4704 (+0.21%) 
diff sign__pictures__palette.png__warning.pdf main 4694 branch 4704 (+0.21%) 
diff sign__pictures__text-bomb.png__chinese-unembedded.pdf main 2045 branch 2120 (+3.67%) 
diff sign__pictures__text-bomb.png__compress-bomb-attachment.pdf main 1045759 branch 1045834 (+0.01%) 
diff sign__pictures__text-bomb.png__compress-flate-bomb.pdf main 103850 branch 103925 (+0.07%) 
diff sign__pictures__text-bomb.png__compress-jpeg-mismatch.pdf main 15667 branch 15742 (+0.48%) 
diff sign__pictures__text-bomb.png__compress-kinds.pdf main 40753 branch 40828 (+0.18%) 
diff sign__pictures__text-bomb.png__compress-lossless.pdf main 17732 branch 17807 (+0.42%) 
diff sign__pictures__text-bomb.png__compress-packed.pdf main 4351 branch 4425 (+1.70%) 
diff sign__pictures__text-bomb.png__compress-scans.pdf main 635157 branch 635232 (+0.01%) 
diff sign__pictures__text-bomb.png__compress-small-jpg.pdf main 9709 branch 9784 (+0.77%) 
diff sign__pictures__text-bomb.png__compress-text.pdf main 3314 branch 3389 (+2.26%) 
diff sign__pictures__text-bomb.png__extract-kinds.pdf main 33836 branch 33911 (+0.22%) 
diff sign__pictures__text-bomb.png__fill-kinds.pdf main 16487 branch 16561 (+0.45%) 
diff sign__pictures__text-bomb.png__fill-xfa.pdf main 2233 branch 2308 (+3.36%) 
diff sign__pictures__text-bomb.png__flatten-cannot-draw.pdf main 2056 branch 2131 (+3.65%) 
diff sign__pictures__text-bomb.png__flatten-kinds.pdf main 8843 branch 8918 (+0.85%) 
diff sign__pictures__text-bomb.png__form.pdf main 3537 branch 3612 (+2.12%) 
diff sign__pictures__text-bomb.png__grey-only.pdf main 3621 branch 3696 (+2.07%) 
diff sign__pictures__text-bomb.png__images.pdf main 2441 branch 2516 (+3.07%) 
diff sign__pictures__text-bomb.png__mixed.pdf main 2503 branch 2578 (+3.00%) 
diff sign__pictures__text-bomb.png__multilingual.pdf main 38154 branch 38229 (+0.20%) 
diff sign__pictures__text-bomb.png__pages-500.pdf main 102426 branch 102502 (+0.07%) 
diff sign__pictures__text-bomb.png__restricted.pdf main 4475 branch 4550 (+1.68%) 
diff sign__pictures__text-bomb.png__rich.pdf main 2574 branch 2649 (+2.91%) 
diff sign__pictures__text-bomb.png__scanned.pdf main 6851 branch 6926 (+1.09%) 
diff sign__pictures__text-bomb.png__tagged.pdf main 3406 branch 3481 (+2.20%) 
diff sign__pictures__text-bomb.png__text.pdf main 4440 branch 4515 (+1.69%) 
diff sign__pictures__text-bomb.png__warning.pdf main 4440 branch 4515 (+1.69%) 
diff webp__extra__palette-escapes.png.pdf main 906 branch 1021 (+12.69%) 
diff webp__pictures__animated.png.pdf main 836 branch 945 (+13.04%) 
diff webp__pictures__grey-profile.png.pdf main 1851 branch 1380 (-25.45%) 
diff webp__pictures__p3.jpg.pdf main 1876 branch 1879 (+0.16%) 
diff webp__pictures__palette.png.pdf main 1064 branch 1075 (+1.03%) 
diff webp__pictures__profile.png.pdf main 1741 branch 1745 (+0.23%) 
diff webp__pictures__tall.jpg.pdf main 41634 branch 41638 (+0.01%) 
diff webp__pictures__text-bomb.png.pdf main 818 branch 893 (+9.17%) 
diff webp__pictures__wide.jpg.pdf main 51817 branch 51821 (+0.01%) 
```

### Compress PDF and Merge PDF on Image to PDF's outputs

Compress PDF on each Image to PDF output of a PNG, and Merge PDF on that output followed by `text.pdf`, on the branch's outputs and on `main`'s (`Date.now` pinned). "no file" is Compress PDF's "could not be made smaller"; "kept" its kept note (`repack.ts` weighing predictors 32 times).

| Picture | On `main`'s output | On the branch's output |
| --- | --- | --- |
| `extra/palette-escapes.png` | compress no file merge 6476 | compress no file merge 6608 |
| `item-pictures/narrow.png` | compress no file merge 6470 | compress no file merge 6470 |
| `pictures/alpha.png` | compress no file merge 9395 | compress no file merge 9395 |
| `pictures/animated.png` | compress no file merge 6407 | compress 922 merge 6515 |
| `pictures/bad-profile.png` | compress no file merge 6920 | compress no file merge 6920 |
| `pictures/bomb-profile.png` | compress no file merge 7254 | compress no file merge 7254 |
| `pictures/details.png` | compress no file merge 12630 | compress no file merge 12630 |
| `pictures/grey-profile.png` | compress no file merge 7420 | compress no file merge 6949 |
| `pictures/grey16.png` | compress no file merge 6933 | compress no file merge 6933 |
| `pictures/huge.png` | not on main | compress no file kept merge 255315 |
| `pictures/palette-escapes.png` | not on main | compress no file merge 6608 |
| `pictures/palette.png` | compress no file merge 6634 | compress no file merge 6662 |
| `pictures/profile.png` | compress no file merge 7329 | compress no file merge 7332 |
| `pictures/screenshot.png` | compress no file merge 15461 | compress no file merge 15461 |
| `pictures/small.png` | compress no file merge 14701 | compress no file merge 14701 |
| `pictures/text-bomb.png` | compress no file merge 6388 | compress no file merge 6463 |
| `pictures/turn-6.png` | compress no file merge 6718 | compress no file merge 6718 |

What changes: Merge PDF's output follows its input (+3 to +132 B where the picture is passed through or its profile repacked, −471 B for `grey-profile.png`); Compress PDF now makes `animated.png`'s output smaller (945 → 922 B; on `main` it gave no file), since the passed-through data packed by the PNG's maker can be packed again by qpdf; on `huge.png` (which `main` cannot convert) Compress PDF gives no file and shows the kept note, because its passed-through data, weighed 32 times for its predictor, passes the `--recompress-flate` budget. No job failed.

## Ordinary sets on the built code (task 3.6)

Image to PDF's `run` with the real tools (`allTools`, the browser's decompressor stood in by Node's `DecompressionStream`), Node 22, one worker, after Build decision 18, with the figures of decision 4 as built (640 MiB, 48 a byte up to 8 MiB, then 4; packed-data weight 3; 16 MiB pdf-lib allowance). Units are what `counted` charges; time is the whole job.

| Set | Files | Size | Path | Units of limit | Spare | Charged | Result | Time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 60 phone screenshots (stop rule) | 60 | 11.5 MB | decoded | 923 M of 1,120 M (82.5%) | 17.5% | 11.5 MB | converted | 11.50 s |
| 20 4K screenshots (stop rule) | 20 | 7.2 MB | decoded | 851 M of 1,046 M (81.4%) | 18.6% | 7.2 MB | converted | 9.45 s |
| 20 photos of 12 MP RGB (stop rule) | 20 | 382.0 MB | passed through | 1,326 M of 2,602 M (51.0%) | 49.0% | 382.0 MB | converted | 19.77 s |
| `huge.png` (stop rule) | 1 | 0.2 MB | passed through | 65 M of 684 M (9.5%) | 90.5% | 0.2 MB | ready at reading, converted | 1.24 s |
| A 48 MP RGB PNG (single picture, stop rule) | 1 | 143.9 MB | passed through | 468 M of 1,649 M (28.4%) | 71.6% | 143.9 MB | ready, converted | 6.50 s |
| A 16-bit RGBA PNG of 24 MP (single picture, stop rule) | 1 | 191.8 MB | decoded | 720 M of 1,841 M (39.1%) | 60.9% | 191.8 MB | ready, converted | 9.79 s |
| 60 noisier phone screenshots (recorded) | 60 | 157.9 MB | decoded | 1,363 M of 1,705 M (79.9%) | 20.1% | 157.9 MB | converted | 20.60 s |
| 20 noisier 4K screenshots (recorded) | 20 | 76.1 MB | decoded | 1,058 M of 1,378 M (76.8%) | 23.2% | 76.1 MB | converted | 13.71 s |
| 20 RGBA photos of 12 MP (recorded; 10 run, shares for 20) | 10 | 403.8 MB | decoded | 3,623 M of 4,304 M for 20 (84.2%) | 15.8% | 807.6 MB for 20 | 10 converted | 26.74 s for 10 |
| 120 MB of plain and RGBA PNGs (recorded) | 15 | 121.8 MB | both | 559 M of 1,561 M (35.8%) | 64.2% | 121.8 MB | converted | 8.66 s |

No stop rule fires: no ordinary set is refused, each stop-rule set keeps at least 15% of its limit to spare (the least, the phone screenshots, 17.5%), and each runs under 30 s in Node. The whole run took 146 s.

## Output pins and the full unit suite (task 3.7)

The output pins that moved are named in the design's Build decision 10: `images-to-pdf.test.ts` "gives pdf-lib no text chunk …" (now watches `PngEmbedder.for`), `picture.test.ts` "refuses image data that inflates past the header …" (bounded by one 16 KiB piece), `sign-pdf.test.ts` "a 16-million-pixel gradient PNG …" (pdf-lib's `flateStream` no times, one level-1 pack by our writer) and `sign-pdf.test.ts`'s `pictureParts` calls (the new third argument). `palette-escapes.png` joins the outcome tables of `picture.test.ts` and `sign-pdf.test.ts` (ready, 2,048 pixels). `webp-tiff-to-pdf.test.ts` needed no change. No assertion was loosened.

`npm test` in full after Build decision 18: 176 files, 4,923 tests passed, none failed or skipped, in 1,349 s (22 min 30 s wall, 69 min 50 s of CPU), against about 1,790 s recorded for `bound-fflate-packing`.

## Build (task 4.1)

`npm run build`, `npm run build:all` and `npm run build:harness` after Build decision 18, one after another; gzip level 9 as `npm run weigh` counts, against `main` (b860fc4). `check:worker` passes on `dist/` and `dist-all/` (after commit 8255bd5 gave the step's size check its own sentence: the first build found it repeating `picture-pages.ts`'s marker sentence inside `picture-*.js`). `weigh` passes on both.

- Built files: 71 on both, the same names apart from hashes; no file added.
- `picture-*.js`: 4,106 → 6,205 B (+2,099 B, under the 2.5 KB stop rule; the first build, with the hex lookup, was 6,260 B). `picture-pages-*.js` 867 → 1,019 B. `picture-thumbnail-*.js` 548 → 548 B. `zlib-*.js` 2,280 → 2,280 B.
- Engines: `images-to-pdf-*.js` 651 → 1,024 B; `sign-pdf-*.js` 3,548 → 3,939 B.
- `ToolWorkspace-*.js` 39,725 → 39,820 B (+95 B, the `failures.ts` change). Tool worker 8,743 → 8,739 B.
- Before a pick: `/jpg-to-pdf`, `/png-to-pdf` and `/image-to-pdf` 80.3 / 80.3 / 80.2 KB → 80.4 / 80.4 / 80.3 KB (the new `tooLarge` words in the island's props); every other page unchanged (`weigh`'s page table compared line by line).
- `weigh`'s most fetched after a pick: 2,144.8 → 2,148.1 KB (57 files), the same on `dist-all/`.
- `check:csp`, `check:seo` and `check:harness` pass on `dist/` and `dist-all/`.

## Browser tests (tasks 6.1 and 7.1)

Run one at a time against the three builds of task 4.1, `-- --trace off`, Chromium, with Firefox installed on this machine for the Firefox arm (Playwright's Firefox 155.0, build v1543).

- New in `images-to-pdf.spec.ts`, "the picture work budget" (phone and desktop): several files past the budget (`small.png` and two 9,000 × 9,000 RGBA PNGs of one colour, each ready alone) say "These files would take this tool past what it can convert in one go. Convert fewer files at a time." within 5 s of the press, the failure heading takes focus, "Go back to your files" gives the same list in the same order with focus on the main button, and with the two removed the job gives a PDF; one file listed (a 15,000 × 15,000 RGB PNG of one colour with a byte after its zlib stream: ready at reading, turned back from passing through in the job at `read.trailing !== 4` (not by the strict decompressor), counted again as decoded: 170.7 M units as passed through, 845.7 M as decoded, against a limit of 705.2 M) names it with the one-file sentence, and going back keeps it with the main button working; a lone 20,000 × 20,000 RGBA header refused when read, its row "Too large to convert", its sentence in the status line, "Leave this file out" with others and "Choose another file" alone; a 5,000 × 5,000 RGB PNG with its data cut short listed as ready, then marked damaged by the job with its notice and the other files kept. 8 passed (2.3, 5.2, 1.7 and 1.3 s on a phone).
- New `png-passthrough.spec.ts` (desktop and Firefox; `playwright.config.ts`'s Firefox match gains it): a 200 × 300 RGB PNG (180,300 bytes unpacked, past 128 KiB) on `/png-to-pdf` passes through (`/Predictor 15`) and its PDF reads strictly; the same with a byte after its zlib stream is decoded (no `/DecodeParms`) and reads strictly; on `/merge-pdf` a PDF whose object stream unpacks to 300 KB reads as one page. 6 passed, 3 in each browser.
- `images-to-pdf.spec.ts` in full: 56 passed (59 s). `sign-pdf.spec.ts`: 74 passed (1.7 min). `webp-tiff-to-pdf.spec.ts` (`all-phone`, `all-desktop`): 41 passed (40 s).
- Task 7.1: `uniform-requests.spec.ts` for `/jpg-to-pdf`, `/png-to-pdf`, `/image-to-pdf`, `/sign-pdf` and, in the full build, `/webp-to-pdf` and `/tiff-to-pdf`: 6 passed (1.6 min), with `tool-files.ts` and `request-record.ts` unchanged from `main`, so the request lists are unchanged. The no-upload tests of the three tools' own specs passed in the runs above; `no-upload.spec.ts` 6 passed.

## Screenshots (task 8.1)

Taken from the published build at 360 and 1280 px wide, light and dark, 16 files in the scratchpad's `png-shots/` folder: `/png-to-pdf` with the two changed answers (`answers-*`), the over-budget failure with several files (`over-budget-several-*`) and with one file (`over-budget-one-*`), and the reading refusal row (`reading-refusal-*`). Checked by eye: the answers show; the failure and refusal sentences wrap cleanly at 360 px inside their boxes, with no sideways scroll; nothing from "Banned patterns" appears (no pop-up, icon, colour alarm, exclamation or banned word).

## Licences and checks (tasks 9.1 and 9.2)

- `package.json`, the lockfile and `LICENSES.md` are unchanged from `main`; no dependency added.
- `npm run lint`: no problem. `npm run check`: 0 errors, 0 warnings, 5 hints (as on `main`). `npm run check:csp` and `npm run check:seo` pass on `dist/` and `dist-all/`. `npm run check:base` passes (30 pages, 527 addresses under the sub-path). `npm run spec`: 35 passed, 0 failed.


## Stage 2 fixes (Build decision 19)

- **PLTE and tRNS sizes.** Seven shapes in `picture.test.ts` (a PLTE of 257 entries; 7 bytes; tRNS of 257 bytes on type 3, 3 bytes on type 0, 5 bytes on type 2, any on types 4 and 6) failed first, 7 of 7, and are now damaged in `readPicture`, `pngForPdf` and `pngDataFits`; a 256-entry palette with 256 bytes of tRNS, type 0 with 2 and type 2 with 6 still read. The 99 MB PLTE shape (a 1 × 1 palette PNG of 99,000,079 B), Node: Image to PDF's reading `damaged` in 0.6 ms and its job stops in 92.2 ms; Sign PDF's reading `damaged` in 0.3 ms; maxRSS 380 MB before the three, 396 MB after (security measured a 2.36 GB peak before the fix).
- **Padding, as built.** `png-timed-padding.test.ts`, Node, shortest of two rounds: stored random IDAT as the padding, 51 two-letter fillers (133.1 MB of PNG data, 1,601.7 M units), 32,721 ms against a ceiling of 43,714 ms and a bound of 51,018 ms (reference 6,945 ms); junk inside IDAT after the stream as the padding, 51 fillers (1,599.2 M units), 31,588 ms against 43,713 ms and a bound of 57,180 ms (reference 11,090 ms). The flat 30 s of task 3.4 is not met: a departure (Build decision 15).
- **Sign PDF.** `png-timed-sign.test.ts`: the 6,000² RGBA two-valued signature on the padded PDF 6,284 ms against a bound of 13,506 ms (reference 2,742 ms), ceiling 30,000 ms; the same signature on `text.pdf` stops with `PictureTooLarge`.
- **A set past the budget.** Fifty 9,000² RGBA headers refused in at most 1.5 × converting `small.png` + 200 ms, shortest of two rounds, same run (`images-to-pdf-budget.test.ts`); a bound only.
- **Full unit suite:** 176 files, 4,958 tests passed in 1,375 s.
- **Build** (gzip level 9, against the task 4.1 build): `picture-*.js` 6,205 → 6,525 B (4,106 on `main`: +2,419 B, under the 2.5 KB stop rule); `images-to-pdf-*.js` 1,024 → 807 B; `sign-pdf-*.js` 3,939 → 3,926 B; `picture-pages-*.js` 1,019 B and the tool worker 8,739 B unchanged; before a pick `/jpg-to-pdf` 80.4, `/png-to-pdf` 80.4, `/image-to-pdf` 80.3, `/sign-pdf` 81.1 KB; `weigh`'s most fetched after a pick 2,148.0 KB (57 files). `check:worker`, `check:csp`, `check:seo` and `check:base` pass; `lint`, `check` (0 errors, 5 hints) and `spec` (35 passed) pass.
- **Browser tests:** `images-to-pdf.spec.ts` 56 passed (58 s), its no-upload test picking `details-rgb.png` with its markers as secrets; `sign-pdf.spec.ts` 74 passed (1.7 min); `no-upload.spec.ts` and `png-passthrough.spec.ts` 12 passed; `webp-tiff-to-pdf.spec.ts` 41 passed (40 s); `uniform-requests.spec.ts` for the three Image to PDF pages, `/sign-pdf`, `/webp-to-pdf` and `/tiff-to-pdf` 6 passed (1.7 min), the picture pages with the new too-large and passed-through inputs.

## Stage 2, round 2 (Build decision 20)

- **Spec deltas:** the PLTE and tRNS size rule is in images-to-pdf's reading requirement (469 characters) with a scenario, and in a requirement of its own with a scenario in the sign-pdf (417) and webp-tiff-to-pdf (446) deltas. `npm run spec`: 35 passed.
- **Sign PDF's no-details test** now gives the browser's decompressor (`inflateStream`), as the worker does, and asserts that `details-rgb.png` goes in as stored (`/DecodeParms /Predictor 15` on its image).
- **The unnamed flaky failure.** The nine changed unit files (`png-image`, `picture`, `images-to-pdf-budget`, `images-to-pdf`, `sign-png-step`, `png-image-guard`, `webp-tiff-png-cost`, `sign-pdf`, `png-timed-sign`) were run 5 times one after another with the verbose reporter: 391 of 391 passed each time (74 to 76 s a run), so the failure was not reproduced or named, and no test was changed for it. The checks in those files with fixed limits, with the times seen in the five runs:
  - 99,000 one-byte IDAT chunks, best of 3 under 150 ms: 36 to 51 ms a read alone (the test 244 to 322 ms with its setup);
  - the header bomb at reading under 100 ms: a few ms (the test 430 to 449 ms with its 256 MiB setup);
  - Sign PDF's `bomb.png` read under 50 ms: the whole test 4 to 6 ms.

  The same-run checks kept their margins: the timed signature 6.3 s against a bound of 13.5 s, and the refused set 52 to 74 ms in all against 1.5 × converting `small.png` + 200 ms. If the failure comes back, its name and output should be kept, and a fixed-limit check near its bound judged against a same-run reference, without loosening it.
