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
