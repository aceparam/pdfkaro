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

The phone set needs a fixed part of about 1,060 M units for 15% to spare; the two-letter shape needs about 930 M or less to stay near 28 s. **Stop rule (decision 10, task 3.3): no figures hold both. The change goes back to planning** (design, Build decision 14).

## Not measured (the build stopped)

Chromium timing of a passed-through candidate; the timed tests (3.4); the fixture comparisons with `main` (3.5); the ordinary sets on the real job path (3.6); the full unit suite's time (3.7); built sizes (4.1); browser tests (6.1, 7.1); screenshots (8.1).
