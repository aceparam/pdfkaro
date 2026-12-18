## Record: bound-qpdf-packing

Measured in Node (Vitest, one machine, 18 Dec 2026). Phone estimates are ×3.5.

**Status: stopped at task 3.5. The stop rule of design decision 8 triggered, and two timed tests of decision 7 cannot pass as designed.** Tasks 4 to 9 have not been run.

### Timed tests (task 3.1)

These are in `tests/unit/packing-timed.test.ts`. The bound is `1.5 × reference + granted + 2 s`, shortest of two rounds, under a 30 s ceiling. "main" is simulated in this tree: the wrapper passes no level, and `losslessOptions` gets `--compression-level=9` back. Every figure is in ms.

| Shape, tool | main job | branch job | branch reference | granted (level-6 time) | bound | branch ×3.5 | result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 240 MiB 2,000 B repeat, `/FlateDecode`, Compress PDF | 5,879 (level 9) | 4,483 | 1,169 | none | 3,753 | 15,690 | **fails** |
| same, Compress to a target size | 5,580 | stops with `OutputLimit` at write 1 | – | none | – | – | **fails** |
| 8 MiB stored two letters, Compress PDF | about 65,000 (one run, level 9) | 1,892 | 74 | 8,391,458 B (1,696) | 3,807 | 6,622 | passes |
| 200 MiB `[/FlateDecode]`, Rotate PDF (`plainCopy`) | about 45,000 (one run) | 3,282 | 972 | none | 3,458 | 11,487 | passes |
| 30 MiB string in an object stream, Rotate PDF | 14,181 | 13,992 | 7,695 | 31,457,748 B (6,670) | 20,212 | 48,972 | passes (passes on main too) |
| same, Add page numbers | 20,622 | 20,160 | 13,231 | 31,458,690 B (6,656) | 28,503 | 70,560 | passes (passes on main too) |
| Repair PDF's sweep, 18 MiB recovered | 4,298 | 4,323 | 350 | 18,740,053 + 4,433,850 B (4,899) | 7,424 | 15,131 | passes (passes on main too) |

In the main simulation, the 8 MiB and 200 MiB tests failed on their level checks first. Their times come from the length of that one run.

Findings:

1. **Compress PDF, 240 MiB (bound cannot be met).** With no grant, the final write packs at level 1. Level 1 on this data costs about 13 ms/MiB (decision 1's table). On the zeros reference it costs about 4 ms/MiB. The difference over 240 MiB is about 2.2 to 3.3 s, and the formula has no term for it. The job is 4.5 s, well under the 30 s ceiling. The bound needs a level-1 term (for example the level-1 time of the ungranted bytes, timed in the same run), or a reference of the same data at level 1. Changing the bound is a design change, so it is not made here.
2. **Compress to a target size, 240 MiB (behaviour change).** Level 1 packs the 2,000 B repeat only about 4.5 to 1, so write 1 comes to about 53 MB. Its cap is `oneFileLimit` (2 × 1.34 MB + 16 MiB ≈ 19.5 MB), so the job now fails with `output-limit` ("The file may be damaged…"). On main it gave a file. This is a crafted file and the failure is quick, but the design expected three writes. It needs a decision: accept the refusal, or raise this write's cap.
3. **Three tests do not fail first.** The 30 MiB string (Rotate PDF, Add page numbers) and Repair's sweep are charged less than the allowance (32 MiB + 8 × input). They are granted level 6, as main packs at its default, so they take the same time on main and on the branch, and pass on both. They show the time is bounded. They do not show a change. Decision 7 says each fails first on main.

Task 3.3: `compress-text.pdf`'s Compress PDF write holds a grant (1 of 1 writes), and the 240 MiB shape's holds none (0 of 1). The charge's factor of two is pinned on 4 MiB of escaped random `(` and `)`: object text is larger than the listing, and at most twice it.

The reference for the string shape is a string of the letter `a` (`Buffer.alloc(n, 97)`), not zeros, so qpdf does not write it as hex. This departs from "zeros of the same size".

### Fixture comparison (task 3.5)

Every engine was run on every fixture: 782 rows, the same harness as `main` at 596d515. Read outcomes were the same on all 782. Extract images, PDF to JPG and PNG, and PDF to text gave the same outputs on every fixture. 181 job outputs differ.

Sizes summed over each tool's fixture outputs, main → branch:

| Tool | Published or held | Changed rows | All fixtures | Without `compress-json-bomb.pdf` |
| --- | --- | --- | --- | --- |
| Merge PDF | published | 23/34 | 2,596,304 → 2,834,966, **+9.19%** | +0.02% |
| Protect with a password | published | 30/34 | 2,348,374 → 2,589,537, **+10.27%** | +0.15% |
| Rotate PDF | published | 10/34 | 2,277,731 → 2,515,803, **+10.45%** | +0.00% |
| Compress PDF | published | 27/34 | 538,562 → 545,766, +1.34% | +1.34% |
| Add page numbers, Watermark, Sign PDF, Split, Extract, Delete, Reorder, Remove a password | published | 1 to 9 each | at most +0.02% | at most +0.02% |
| PDF to JPG and PNG | published | 0/34 | same | same |
| Compress to a target size | held | 2/34 | +1.17% | |
| Fill a form | held | 2/34 | +0.02% | |
| Crop, Resize, Grayscale, Edit PDF, Flatten, Repair | held | 1 to 8 each | +0.00% | |
| Extract images, PDF to text | held | 0/34 | same | same |
| All published | | | 249,305,032 → 250,030,396, +0.29% | +0.03% |

The single files that change by more than 1%:

- `compress-json-bomb.pdf`: Merge 146,381 → 384,514; Protect 172,932 → 410,876; Rotate 140,752 → 378,780. Its strings live in object streams, which `plainCopy`, `rewrite` and Merge now pack at level 1.
- Compress PDF: `scanned.pdf` 4,442 → 5,954 (+34.0%), `compress-lossless.pdf` 8,770 → 9,672 (+10.3%), as decision 1's stage 1 figures said. Smaller changes: `extract-kinds.pdf` +1.7%, `pages-500.pdf` +1.4%, `compress-scans.pdf` +1.1%.
- Protect with a password: from +1.1% to +3.1% on 13 ordinary fixtures (`flatten-kinds.pdf` +3.1%).

**Stop rule.** Read as "one published tool's fixture outputs grow by more than 5% in all", the rule triggers for Merge PDF, Protect and Rotate PDF. All of that growth comes from the one crafted fixture `compress-json-bomb.pdf`. Without it, the largest published growth is Compress PDF's +1.34%, and every published total grows +0.03%. Large-file runs were not done, because the rule says to stop first.

### Not done

- Task 3.4, the full unit suite (`npm test`), was not run. Only `pack.test.ts`, `packing-guard.test.ts` (35 tests, pass) and `packing-timed.test.ts` were run.
- Tasks 3.5's large-file runs, and 4 to 9.
