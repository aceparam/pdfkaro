## Record: bound-qpdf-packing

Measured in Node (Vitest, one machine, 18 Dec 2026). Phone estimates are ×3.5.

**Status.** The build stopped at task 3.5. The design was settled in "Build decisions (task 3.5 stop, 18 Dec 2026)", and the build then went on.

### Timed tests (task 3.1)

These are in `tests/unit/packing-timed.test.ts`. The bound follows build decision 2: `1.5 × reference + granted level-6 time + level-1 time + 2 s`, shortest of two rounds, under a 30 s ceiling. The level-1 term is qpdf packing the data that the job's ungranted writes pack (the same MiB of the same shape, as a stored stream), timed in the same run. It is 0 where the job's only packing write is granted (8 MiB) or has no ungranted data (Repair). All 9 pass. Every figure is in ms; ×3.5 is the phone estimate.

| Shape, tool | before | branch job | reference | granted level 6 | level 1 | bound | ×3.5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 240 MiB 2,000 B repeat, `/FlateDecode`, Compress PDF | 61,812 (level 6 unbounded); 5,879 (main, level 9) | 4,723 | 1,195 | none | 3,733 | 7,526 | 16,531 |
| same, Compress to a target size (stops with `output-limit`, decision 3) | 61,915 (level 6 unbounded); 5,580 (main, gave a file) | 4,358 | 1,156 | none | 3,755 | 7,490 | 15,253 |
| 8 MiB stored two letters, Compress PDF | about 65,000 (main, level 9, one run) | 2,060 | 117 | 8,391,458 B, 1,832 | 0 | 4,007 | 7,210 |
| 200 MiB `[/FlateDecode]`, Rotate PDF (`plainCopy`) | about 45,000 (main, one run) | 3,491 | 1,011 | none | 3,182 | 6,698 | 12,219 |
| 30 MiB string in an object stream, Rotate PDF | 14,181 (main) | 15,919 | 7,769 | 31,457,748 B, 6,796 | 457 | 20,908 | 55,717 |
| same, Add page numbers | 20,622 (main) | 20,710 | 14,073 | 31,458,690 B, 7,060 | 504 | 30,673 | 72,485 |
| Repair PDF's sweep, 18 MiB recovered | 4,298 (main) | 4,438 | 378 | 18,740,053 + 4,433,850 B, 5,108 | 0 | 7,675 | 15,533 |

**Failing first.**

- **The two 240 MiB tests** are shown failing against the unbounded level-6 write of the stage 1 plan (build decision 2). This was simulated by adding `--compression-level=6` to `losslessOptions`, after the wrapper's level, then reverted. Both fail the 30 s ceiling at 62 s. `main`'s level 9 happens to find this shape's repeat, which is why `main` took 5.9 s.
- **The 8 MiB and 200 MiB tests** fail first against a simulation of `main`: no level from the wrapper, and level 9 back in `losslessOptions`. They fail on their level checks, at about 65 s and 45 s for one run.
- **The 30 MiB string tests (Rotate PDF, Add page numbers) and Repair PDF's sweep do not fail first** (build decision 4). Each is charged within the allowance, so it packs at level 6 as `main` does, and takes the same time on `main`. They stay as bound tests.
- Add page numbers on the string file runs about 20 s in Node, of which 14 s is the reference: the reading and unpacking that `bound-object-streams` covers.

**Other checks.**

- Task 3.3: `compress-text.pdf`'s Compress PDF write holds a grant (1 of 1 writes), and the 240 MiB shape's holds none (0 of 1).
- The charge's factor of two is pinned on 4 MiB of escaped random `(` and `)`: object text is larger than the listing, and at most twice it.
- **Departure (build decision 5):** the string shapes' reference is a string of the letter `a`, not zeros, so qpdf does not write it as hex.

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

**Stop rule (build decision 1: ordinary files only).** Read as "one published tool's fixture outputs grow by more than 5% in all", the rule first triggered for Merge PDF, Protect and Rotate PDF. All of that growth came from the one crafted fixture `compress-json-bomb.pdf`, which is now recorded and not judged. On ordinary fixtures the largest published growth is Compress PDF's +1.34%, and every published total grows +0.03%. The rule does not trigger.

### Large ordinary files (task 3.5)

Node, one job at a time. The branch was run first, then `main` (596d515) on the same machine. "Granted" counts the qpdf calls that were given a grant. The files:

- the 110 MB file (one page, a 105 MB random attachment);
- `make-large.mjs --lossless` (106.4 MB, 12 pages);
- `pages-500.pdf`;
- a 100-page, 21.2 MB file made from 34 copies of `compress-scans.pdf`;
- `make-many-pages.mjs`'s 120,000-page file (16.6 MB).

| Tool | File | Time on main → branch, ms | Granted on the branch | Output on main → branch, bytes |
| --- | --- | --- | --- | --- |
| Compress PDF | 110 MB | 9,718 → 9,792 | 1 (the final write) | no smaller file on both |
| Compress to a target size, each target | 110 MB | 9,564–10,262 → 9,058–10,878 | 1 | no smaller file on both |
| Rotate PDF | 110 MB | 1,702 → 2,034 | 1 | 110,124,059, the same |
| Add page numbers | 110 MB | 1,719 → 1,773 | 1 | 110,124,682, the same |
| Watermark | 110 MB | 1,423 → 1,747 | 1 | 110,124,801, the same |
| Split PDF | 110 MB (1 part) | 1,666 → 2,510 | 1 of 1 part | 110,124,635, the same |
| Compress PDF | lossless | 60,602 → 43,454 | 1 | 21,536,890 → 24,081,584 (+11.8%) |
| Compress to a target size, 100 KB to 2 MB | lossless | 68,234–77,242 → 75,195–100,565 | 1 | 4,881,100 → 5,224,864 (+7.0%); the same step (7) and one write for every target; still over each target on both |
| Rotate PDF | lossless | 1,662 → 1,667 | 1 | 106,438,506, the same |
| Add page numbers | lossless | 1,801 → 1,965 | 1 | 106,442,781, the same |
| Watermark | lossless | 1,779 → 1,772 | 1 | 106,444,159, the same |
| Split PDF | lossless (12 parts) | 3,219 → 3,306 | 12 of 12 parts | 106,443,903, the same |
| Split PDF | `pages-500.pdf` (500 parts) | 36,737 → 38,832 | 500 of 500 | 608,477, the same |
| Split PDF | 100 pages, 21.2 MB (100 parts) | 4,552 → 4,554 | 100 of 100 | 21,223,944, the same |
| Watermark | 120,000 pages | 72,514 → 78,530 | 1 | 54,354,861, the same |

**Stop rule on large files:** no write on a large ordinary file, and no Split part, was refused a grant. The rule does not trigger.

The lossless scans grow as decision 1 predicted for lossless pictures: level 6 under the grant replaces `main`'s level 9. Compress PDF is 17 s faster there. Compress to a target size took 7 to 30 s longer than on `main` in this run. Its counting before each write is new (`compressPackCharge`), but the variance between targets on `main` alone is 9 s, so the cause was not separated.

### Unit tests (task 3.4)

`npm test`: 4,685 passed and 4 failed before fixes, in 1,801 s (an earlier full run on `main` took 1,410 s; the 9 timed tests add about 6 min of work).

- **`qpdf-growth.test.ts`, three tests.** Its stand-in for qpdf read `args[1]`, which is now the wrapper's level flag. The stand-in now reads past `--compression-level=`, a stand-in update task 2.2 names.
- **`repair-pdf.test.ts`, the import list.** It now names `../pack`.

No exact size or chosen step moved because of the level. The timed tests passed under the suite's full parallel load.

### Built files (task 4.1)

`npm run build`, `npm run check:worker` and `npm run weigh` pass. So do the same checks on `dist-all`, `check:harness` and `build:harness`.

`check:worker`'s new rule:

- no `pack-*.js` exists;
- the allowance as minified (`33554432+8*e`) is in exactly one file, the qpdf wrapper's `qpdf-*.js`, the same file that holds `--compression-level=1`;
- `pack.ts` has no run-time import.

Gzip sizes against `main`'s build (596d515), in bytes:

| Chunk | main | branch |
| --- | --- | --- |
| qpdf wrapper `qpdf-*.js` | 1,742 | 1,950 (+208) |
| `shrink-*.js` | 3,289 | 3,506 (+217) |
| `pages-*.js` | 2,386 | 2,465 (+79) |
| `plain-*.js` | 3,599 | 3,650 (+51) |
| `repair-pdf` | 10,497 | 10,563 (+66) |
| `fill-pdf-form` | 12,798 | 12,848 (+50) |
| `compress-pdf` | 892 | 939 (+47) |
| `compress-to-target` | 3,414 | 3,461 (+47) |
| `flatten-pdf` | 6,644 | 6,684 (+40) |
| `split-pdf` | 1,077 | 1,114 (+37) |

The other engines change by between −4 and +34 B. `inspect-*.js` grows +14 B and the tool worker +2 B.

- **Most fetched after a pick:** 2,142.8 → 2,143.9 KB (57 files). The design expected a few hundred bytes. The extra comes from `shrink`'s charge and the `pages` and `plain` charges, which tools other than the compress tools fetch too.
- **Before a pick:** every page's weight is unchanged.
- **No new built file.**

### Page text (task 5.1)

A search of `src/content`, `src/pages`, `src/components` and `src/tools` finds no compression level named in page text.

### End-to-end (tasks 6.1 and 6.2)

- **6.1.** `tests/e2e/target-files.ts` writes with the imported `losslessOptions`, and its cache moved to `pdfkaro-target-files-v2`. `compress-to-target.spec.ts` in `all-phone` and `all-desktop`: 56 passed (1.8 min).
- **6.2.** Compress PDF's Cancel test uses a 24 MiB stored stream of two random letters, built once per worker.
  - 5 runs in Chromium (`desktop`) all passed, each test taking 8.0 to 8.5 s.
  - In Node, the same job's write lasts 6,595 to 6,762 ms at level 6 under its grant. That is well over 3 s, so the data stays at 24 MiB.

### Full end-to-end run (tasks 6.3 and 7.1)

`npm run e2e -- --trace off`, once, over all builds (41.9 min): 1,607 passed, 6 failed, 2 skipped, and 26 did not run (the performance projects, held back by the failures in their dependencies).

**The failure this change caused: `uniform-requests.spec.ts`, `/compress-pdf-to-500kb`, `-1mb` and `-2mb`.**

- After task 6.1, `target-files.ts` wrote its "packed" text-only file with `losslessOptions` through the wrapper, so it was packed at level 1. The tool's granted write packs at level 6, so it now made that file more than 1% smaller (632 → 615 KB), and the page said the file was still over the target instead of "This file could not be made smaller."
- Fixed in the test file maker: the packed file is now written under a grant, as Compress PDF's own final write is, and the cache moved to `pdfkaro-target-files-v3`. This goes beyond task 6.1's wording, which only named `losslessOptions`.
- Re-run: all 5 `compress-pdf-to` pages passed in `all-desktop`.

**Failures that do not touch packing, each passing when re-run alone:**

- `sign-pdf.spec.ts:1151` (desktop), a thumbnail address race: 5 of 5 passed.
- `harness/placement-pictures.spec.ts:327` and `:357`: the test's temporary folder in `/tmp` had gone (ENOENT while writing its own pictures). The whole file passed in `harness-phone` and `harness-desktop`: 37 passed, 1 skipped.

**The performance projects,** run afterwards with `--no-deps`: 25 passed and 1 failed. The failure was `performance.spec.ts:457`, Fill a form's all-emoji form at CPU ×4, with one task of 123 ms. That is the near-limit check named in entry 59, which measures the page's own main thread and none of qpdf's packing. It passed 3 of 3 alone.

The no-upload and uniform-requests tests of every tool under Impact were part of this run. All of them passed, apart from the three `compress-pdf-to` pages above, which pass after the fix.

### Checks (task 9.2)

- `npm run lint`, `npm run check`, `npm run check:csp`, `npm run check:seo`, `npm run check:base` and `npm run spec` pass (35 items).
- `npm test` passes after the two test fixes in task 3.4.
