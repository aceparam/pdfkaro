## Record: bound-qpdf-packing

Measured in Node (Vitest, one machine, 18 Dec 2026). Phone estimates are ×3.5.

**Status.** The build stopped at task 3.5. The design was settled in "Build decisions (task 3.5 stop, 18 Dec 2026)", and the build then went on. The stage 2 panel's findings are fixed and recorded in "Stage 2 fixes (18 Dec 2026)".

### Timed tests (task 3.1)

These were in one file, `tests/unit/packing-timed.test.ts`, until stage 2; they are now one file a shape (`packing-timed-compress`, `-stored`, `-flate-array`, `-string`, `-repair.test.ts`, with the compress charge's checks in `packing-charge.test.ts`), so Vitest runs them side by side. The table is the build's run; stage 2's run is below it. The bound follows build decision 2: `1.5 × reference + granted level-6 time + level-1 time + 2 s`, shortest of two rounds, under a 30 s ceiling. The level-1 term is qpdf packing the data that the job's ungranted writes pack (the same MiB of the same shape, as a stored stream), timed in the same run. It is 0 where the job's only packing write is granted (8 MiB) or has no ungranted data (Repair). All 9 pass. Every figure is in ms; ×3.5 is the phone estimate.

| Shape, tool | before | branch job | reference | granted level 6 | level 1 | bound | ×3.5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 240 MiB 2,000 B repeat, `/FlateDecode`, Compress PDF | 61,812 (level 6 unbounded); 5,879 (main, level 9) | 4,723 | 1,195 | none | 3,733 | 7,526 | 16,531 |
| same, Compress to a target size (stops with `output-limit`, decision 3) | 61,915 (level 6 unbounded); 5,580 (main, gave a file) | 4,358 | 1,156 | none | 3,755 | 7,490 | 15,253 |
| 8 MiB stored two letters, Compress PDF | about 65,000 (main, level 9, one run) | 2,060 | 117 | 8,391,458 B, 1,832 | 0 | 4,007 | 7,210 |
| 200 MiB `[/FlateDecode]`, Rotate PDF (`plainCopy`) | about 45,000 (main, one run) | 3,491 | 1,011 | none | 3,182 | 6,698 | 12,219 |
| 30 MiB string in an object stream, Rotate PDF | 14,181 (main) | 15,919 | 7,769 | 31,457,748 B, 6,796 | 457 | 20,908 | 55,717 |
| same, Add page numbers (dropped at stage 2) | 20,622 (main) | 20,710 | 14,073 | 31,458,690 B, 7,060 | 504 | 30,673 | 72,485 |
| Repair PDF's sweep, 18 MiB recovered | 4,298 (main) | 4,438 | 378 | 18,740,053 + 4,433,850 B, 5,108 | 0 | 7,675 | 15,533 |

**Stage 2 run (18 Dec 2026).** The string shape is now 8 MiB, Rotate PDF only (design Build decision 4): Add page numbers' `writePageUpdate` grant is shown by the argument-capture test. The six timed files, `packing-charge`, `packing-fields`, `packing-guard` and `pack.test.ts` run together in 76 s (9 files, 46 tests, all passed), against about 6 min of work for the one file before.

| Shape, tool | branch job | reference | granted level 6 | level 1 | bound | ×3.5 |
| --- | --- | --- | --- | --- | --- | --- |
| 240 MiB, Compress PDF | 4,820 | 1,211 | none | 4,079 | 7,895 | 16,870 |
| 240 MiB, Compress to a target size (`output-limit` both rounds) | 4,407 | 1,182 | none | 3,730 | 7,503 | 15,425 |
| 8 MiB stored, Compress PDF | 2,013 | 82 | 8,391,458 B, 1,834 | 0 | 3,958 | 7,046 |
| 200 MiB `[/FlateDecode]`, Rotate PDF | 3,474 | 1,031 | none | 3,063 | 6,609 | 12,159 |
| 8 MiB string (45,731 B file), Rotate PDF | 3,890 | 2,179 | 8,389,075 B, 1,855 | 123 | 7,246 | 13,615 |
| Repair PDF's sweep | 4,451 | 421 | 18,740,053 + 4,433,850 B, 4,954 | 0 | 7,585 | 15,579 |

**Failing first.**

- **The two 240 MiB tests** are shown failing against the unbounded level-6 write of the stage 1 plan (build decision 2). This was simulated by adding `--compression-level=6` to `losslessOptions`, after the wrapper's level, then reverted. Both fail the 30 s ceiling at 62 s. `main`'s level 9 happens to find this shape's repeat, which is why `main` took 5.9 s.
- **The 8 MiB and 200 MiB tests** fail first against a simulation of `main`: no level from the wrapper, and level 9 back in `losslessOptions`. They fail on their level checks, at about 65 s and 45 s for one run.
- **The string tests (30 MiB, Rotate PDF and Add page numbers, until stage 2; 8 MiB, Rotate PDF, since) and Repair PDF's sweep do not fail first** (build decision 4). Each is charged within the allowance, so it packs at level 6 as `main` does, and takes the same time on `main`. They stay as bound tests.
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

**Stage 2 re-run, with `qpdf --check` (18 Dec 2026).** After the field-text charge (design Build decision 9), every engine was run on every fixture again, and each PDF output was checked with a fresh qpdf's `--check`, with no password, then the file's own, then the new password Protect was given.

- **Check:** all 1,005 PDF outputs pass, every one with exit code 0 (no warnings). The other rows give 647 outputs that are not PDFs (pictures, text, zips), 126 jobs that stop with a failure (as on `main`) and 158 jobs that give no file.
- **Against the build's run:** the 782 rows are the same, Flatten PDF and Fill a form included, apart from Compress PDF on the three encrypted fixtures, whose output takes a fresh random key each run at the same size (`compress-password.pdf` 12,707, `password.pdf` 4,208, `restricted.pdf` 4,211 B). The field-text charge moved no fixture's write past the allowance.
- **Against `main`:** the same 181 outputs differ. Each is listed, with its size before and after, its check and whether its tool is published or held, in the appendix at the end. 47 keep their size with other bytes: on one (Add page numbers on `extract-kinds.pdf`, 41,981 B on both) all four differing bytes are the second byte of a zlib header, which names the level (`x\234` → `x\001`), with the packed data the same.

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
- **Per page, after a pick** (stage 2, architect): the tool worker, the shared reading, the qpdf wrapper and each engine's own chunk with everything it imports, gzip, against `main`'s build: a typical PDF page about +0.3 KB (Rotate PDF, Split PDF, Extract, Delete and Reorder +303 to +313 B; Merge PDF +222 B; Protect and Remove a password +277 B; PDF to JPG and PNG and PDF to text +229 to +230 B); the stamp tools, which also fetch `pages-*.js`, about +0.4 KB (Add page numbers +400 B, Watermark +406 B, Sign PDF +390 B; Edit PDF +397 B, held); Compress PDF +543 B and Compress to a target size +547 B (held), which also fetch `shrink-*.js`. Image to PDF and WebP and TIFF to PDF, which load no qpdf, about +0.02 KB. The 57-file union above counts each file once, so it grows less than the sum of these.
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

### Stage 2 fixes (18 Dec 2026)

- **Field text charged as qpdf escapes it** (security S1; design Build decision 9). `pageUpdateCharge` charges `update + 4 × work + 64 × entries`. `tests/unit/packing-fields.test.ts` answers a text box, in Fill a form and in Flatten PDF, with 1,000 characters of `(` and `)` and asks for a first grant of at least 4,000 B. It failed first (Fill a form granted 2,812 B, Flatten PDF 1,125 B), and passes.
- **A zero grant** (S2). `PackAllowance.grant(0)` returns a grant, and `spendGrant` takes it once: pinned in `pack.test.ts`. No output changed (above).
- **Fixture checks and the appendix** (privacy P1): above, and at the end.
- **The timed tests split by shape, and the string at 8 MiB on Rotate PDF only** (architect A1): above.
- **Per-page weights** (A2): above; design "Page weight and loading" names `shrink`, `pages` and `plain`.
- **Comments** (code C1 to C4): Compress PDF's Cancel test comment names 24 MiB; `quickData`'s says zeros; the argument-capture test restores its `Date.now` spy in `onTestFinished` and says "Every write given a grant packed at level 6."; `textWork`'s comments in Flatten PDF and Fill a form say the work is counted as the characters were given, and the charge allows for escaping.

**Left for later** (architect A3; design Build decision 10): Split PDF repeats `writePages`' grant logic in its part loop; `writeUpdate` has seven positional parameters and could take an options object.

### Checks (task 9.2)

- `npm run lint`, `npm run check`, `npm run check:csp`, `npm run check:seo`, `npm run check:base` and `npm run spec` pass (35 items).
- `npm test` passes after the two test fixes in task 3.4.

### Appendix: every output that differs from `main` (task 3.5, privacy P1)

The stage 2 run against `main` (596d515), 181 rows. Sizes are in bytes; a row with several files gives their sum and count. "Check" is `qpdf --check`'s exit code on each PDF output, all 0. Protect with a password is compared by size alone, as its outputs take a fresh random key each run.

| Tool | Published or held | Fixture | main | branch | Check | Note |
| --- | --- | --- | --- | --- | --- | --- |
| add-page-numbers | published | `chinese-unembedded.pdf` | 1,796 | 1,797 | 0 | |
| add-page-numbers | published | `compress-small-jpg.pdf` | 9,404 | 9,427 | 0 | |
| add-page-numbers | published | `compress-text.pdf` | 3,694 | 3,699 | 0 | |
| add-page-numbers | published | `extract-kinds.pdf` | 41,981 | 41,981 | 0 | same size, other bytes |
| add-page-numbers | published | `fill-kinds.pdf` | 16,643 | 16,649 | 0 | |
| add-page-numbers | published | `fill-xfa.pdf` | 1,954 | 1,957 | 0 | |
| add-page-numbers | published | `flatten-kinds.pdf` | 9,008 | 9,008 | 0 | same size, other bytes |
| add-page-numbers | published | `grey-only.pdf` | 3,660 | 3,665 | 0 | |
| compress-pdf | published | `chinese-unembedded.pdf` | 1,147 | 1,147 | 0 | same size, other bytes |
| compress-pdf | published | `compress-jpeg-mismatch.pdf` | 14,774 | 14,774 | 0 | same size, other bytes |
| compress-pdf | published | `compress-kinds.pdf` | 28,494 | 28,502 | 0 | |
| compress-pdf | published | `compress-lossless.pdf` | 8,770 | 9,672 | 0 | |
| compress-pdf | published | `compress-password.pdf` | 12,707 | 12,707 | 0 | same size; encrypted, a fresh random key each run |
| compress-pdf | published | `compress-scans.pdf` | 237,481 | 240,085 | 0 | |
| compress-pdf | published | `compress-small-jpg.pdf` | 8,774 | 8,775 | 0 | |
| compress-pdf | published | `compress-text.pdf` | 2,391 | 2,391 | 0 | same size, other bytes |
| compress-pdf | published | `extract-kinds.pdf` | 26,128 | 26,575 | 0 | |
| compress-pdf | published | `fill-kinds.pdf` | 15,485 | 15,518 | 0 | |
| compress-pdf | published | `fill-xfa.pdf` | 1,312 | 1,312 | 0 | same size, other bytes |
| compress-pdf | published | `flatten-cannot-draw.pdf` | 1,145 | 1,145 | 0 | same size, other bytes |
| compress-pdf | published | `flatten-kinds.pdf` | 7,940 | 7,951 | 0 | |
| compress-pdf | published | `form.pdf` | 2,651 | 2,651 | 0 | same size, other bytes |
| compress-pdf | published | `grey-only.pdf` | 2,722 | 2,722 | 0 | same size, other bytes |
| compress-pdf | published | `images.pdf` | 1,543 | 1,543 | 0 | same size, other bytes |
| compress-pdf | published | `mixed.pdf` | 1,590 | 1,590 | 0 | same size, other bytes |
| compress-pdf | published | `multilingual.pdf` | 37,027 | 37,171 | 0 | |
| compress-pdf | published | `page-tree-lies.pdf` | 1,110 | 1,111 | 0 | |
| compress-pdf | published | `pages-500.pdf` | 101,461 | 102,930 | 0 | |
| compress-pdf | published | `password.pdf` | 4,192 | 4,208 | 0 | |
| compress-pdf | published | `restricted.pdf` | 4,195 | 4,211 | 0 | |
| compress-pdf | published | `rich.pdf` | 1,676 | 1,676 | 0 | same size, other bytes |
| compress-pdf | published | `scanned.pdf` | 4,442 | 5,954 | 0 | |
| compress-pdf | published | `tagged.pdf` | 2,523 | 2,523 | 0 | same size, other bytes |
| compress-pdf | published | `text.pdf` | 3,441 | 3,461 | 0 | |
| compress-pdf | published | `warning.pdf` | 3,441 | 3,461 | 0 | |
| compress-to-target | held | `compress-scans.pdf` | 80,107 | 80,769 | 0 | |
| compress-to-target | held | `pages-500.pdf` | 101,461 | 102,930 | 0 | |
| crop-pdf | held | `compress-small-jpg.pdf` | 8,800 | 8,823 | 0 | |
| crop-pdf | held | `compress-text.pdf` | 2,417 | 2,425 | 0 | |
| crop-pdf | held | `extract-kinds.pdf` | 32,992 | 32,992 | 0 | same size, other bytes |
| crop-pdf | held | `fill-kinds.pdf` | 15,598 | 15,605 | 0 | |
| crop-pdf | held | `fill-xfa.pdf` | 1,341 | 1,344 | 0 | |
| crop-pdf | held | `flatten-kinds.pdf` | 7,968 | 7,968 | 0 | same size, other bytes |
| crop-pdf | held | `grey-only.pdf` | 2,739 | 2,743 | 0 | |
| delete-pdf-pages | published | `compress-text.pdf` | 2,325 | 2,330 | 0 | |
| delete-pdf-pages | published | `extract-kinds.pdf` | 26,295 | 26,295 | 0 | same size, other bytes |
| delete-pdf-pages | published | `fill-kinds.pdf` | 4,169 | 4,169 | 0 | same size, other bytes |
| delete-pdf-pages | published | `flatten-kinds.pdf` | 5,045 | 5,045 | 0 | same size, other bytes |
| delete-pdf-pages | published | `grey-only.pdf` | 2,978 | 2,981 | 0 | |
| delete-pdf-pages | published | `page-tree-lies.pdf` | 1,291 | 1,291 | 0 | same size, other bytes |
| edit-pdf | held | `chinese-unembedded.pdf` | 1,810 | 1,811 | 0 | |
| edit-pdf | held | `compress-small-jpg.pdf` | 9,419 | 9,442 | 0 | |
| edit-pdf | held | `compress-text.pdf` | 3,043 | 3,049 | 0 | |
| edit-pdf | held | `extract-kinds.pdf` | 33,616 | 33,616 | 0 | same size, other bytes |
| edit-pdf | held | `fill-kinds.pdf` | 16,206 | 16,211 | 0 | |
| edit-pdf | held | `fill-xfa.pdf` | 1,968 | 1,971 | 0 | |
| edit-pdf | held | `flatten-kinds.pdf` | 8,574 | 8,574 | 0 | same size, other bytes |
| edit-pdf | held | `grey-only.pdf` | 3,360 | 3,364 | 0 | |
| extract-pdf-pages | published | `chinese-unembedded.pdf` | 1,735 | 1,736 | 0 | |
| extract-pdf-pages | published | `compress-small-jpg.pdf` | 9,106 | 9,129 | 0 | |
| extract-pdf-pages | published | `compress-text.pdf` | 1,569 | 1,569 | 0 | same size, other bytes |
| extract-pdf-pages | published | `fill-kinds.pdf` | 23,903 | 23,908 | 0 | |
| extract-pdf-pages | published | `fill-xfa.pdf` | 1,719 | 1,722 | 0 | |
| extract-pdf-pages | published | `flatten-kinds.pdf` | 13,373 | 13,373 | 0 | same size, other bytes |
| extract-pdf-pages | published | `grey-only.pdf` | 2,798 | 2,799 | 0 | |
| extract-pdf-pages | published | `page-tree-lies.pdf` | 732 | 732 | 0 | same size, other bytes |
| fill-pdf-form | held | `fill-kinds.pdf` | 15,554 | 15,559 | 0 | |
| fill-pdf-form | held | `flatten-kinds.pdf` | 7,909 | 7,909 | 0 | same size, other bytes |
| flatten-pdf | held | `fill-xfa.pdf` | 1,193 | 1,193 | 0 | same size, other bytes |
| flatten-pdf | held | `flatten-kinds.pdf` | 5,963 | 5,963 | 0 | same size, other bytes |
| grayscale-pdf | held | `compress-small-jpg.pdf` | 8,973 | 8,996 | 0 | |
| grayscale-pdf | held | `extract-kinds.pdf` | 33,348 | 33,348 | 0 | same size, other bytes |
| grayscale-pdf | held | `fill-kinds.pdf` | 16,624 | 16,629 | 0 | |
| grayscale-pdf | held | `fill-xfa.pdf` | 1,574 | 1,577 | 0 | |
| grayscale-pdf | held | `flatten-kinds.pdf` | 8,690 | 8,690 | 0 | same size, other bytes |
| merge-pdf | published | `chinese-unembedded.pdf` | 7,247 | 7,248 | 0 | |
| merge-pdf | published | `compress-flate-bomb.pdf` | 108,493 | 108,504 | 0 | |
| merge-pdf | published | `compress-jpeg-mismatch.pdf` | 20,481 | 20,490 | 0 | |
| merge-pdf | published | `compress-json-bomb.pdf` | 146,381 | 384,514 | 0 | |
| merge-pdf | published | `compress-kinds.pdf` | 46,439 | 46,448 | 0 | |
| merge-pdf | published | `compress-lossless.pdf` | 22,357 | 22,366 | 0 | |
| merge-pdf | published | `compress-packed.pdf` | 8,834 | 8,889 | 0 | |
| merge-pdf | published | `compress-password.pdf` | 41,483 | 41,493 | 0 | |
| merge-pdf | published | `compress-scans.pdf` | 640,142 | 640,150 | 0 | |
| merge-pdf | published | `compress-small-jpg.pdf` | 14,344 | 14,379 | 0 | |
| merge-pdf | published | `compress-text.pdf` | 8,600 | 8,605 | 0 | |
| merge-pdf | published | `extract-kinds.pdf` | 44,943 | 44,943 | 0 | same size, other bytes |
| merge-pdf | published | `fill-kinds.pdf` | 30,751 | 30,756 | 0 | |
| merge-pdf | published | `fill-xfa.pdf` | 7,231 | 7,234 | 0 | |
| merge-pdf | published | `flatten-kinds.pdf` | 20,053 | 20,053 | 0 | same size, other bytes |
| merge-pdf | published | `form.pdf` | 8,270 | 8,298 | 0 | |
| merge-pdf | published | `grey-only.pdf` | 9,173 | 9,177 | 0 | |
| merge-pdf | published | `images.pdf` | 7,117 | 7,128 | 0 | |
| merge-pdf | published | `mixed.pdf` | 7,717 | 7,731 | 0 | |
| merge-pdf | published | `page-tree-lies.pdf` | 7,067 | 7,067 | 0 | same size, other bytes |
| merge-pdf | published | `pages-500.pdf` | 199,687 | 199,968 | 0 | |
| merge-pdf | published | `rich.pdf` | 7,529 | 7,554 | 0 | |
| merge-pdf | published | `scanned.pdf` | 11,662 | 11,668 | 0 | |
| protect-pdf | published | `chinese-unembedded.pdf` | 1,864 | 1,896 | 0 | |
| protect-pdf | published | `compress-bomb-attachment.pdf` | 1,045,718 | 1,045,750 | 0 | |
| protect-pdf | published | `compress-flate-bomb.pdf` | 103,703 | 103,705 | 0 | |
| protect-pdf | published | `compress-jpeg-mismatch.pdf` | 15,559 | 15,575 | 0 | |
| protect-pdf | published | `compress-json-bomb.pdf` | 172,932 | 410,876 | 0 | |
| protect-pdf | published | `compress-kinds.pdf` | 40,966 | 41,000 | 0 | |
| protect-pdf | published | `compress-lossless.pdf` | 17,572 | 17,588 | 0 | |
| protect-pdf | published | `compress-packed.pdf` | 4,208 | 4,270 | 0 | |
| protect-pdf | published | `compress-password.pdf` | 36,610 | 36,626 | 0 | |
| protect-pdf | published | `compress-scans.pdf` | 635,113 | 635,131 | 0 | |
| protect-pdf | published | `compress-small-jpg.pdf` | 9,531 | 9,564 | 0 | |
| protect-pdf | published | `compress-text.pdf` | 3,164 | 3,199 | 0 | |
| protect-pdf | published | `extract-kinds.pdf` | 35,152 | 35,276 | 0 | |
| protect-pdf | published | `fill-kinds.pdf` | 17,920 | 18,260 | 0 | |
| protect-pdf | published | `fill-xfa.pdf` | 2,095 | 2,111 | 0 | |
| protect-pdf | published | `flatten-cannot-draw.pdf` | 1,839 | 1,887 | 0 | |
| protect-pdf | published | `flatten-kinds.pdf` | 9,471 | 9,767 | 0 | |
| protect-pdf | published | `form.pdf` | 3,491 | 3,539 | 0 | |
| protect-pdf | published | `grey-only.pdf` | 3,706 | 3,722 | 0 | |
| protect-pdf | published | `mixed.pdf` | 2,378 | 2,410 | 0 | |
| protect-pdf | published | `multilingual.pdf` | 38,566 | 38,921 | 0 | |
| protect-pdf | published | `page-tree-lies.pdf` | 1,894 | 1,895 | 0 | |
| protect-pdf | published | `pages-500.pdf` | 112,521 | 113,791 | 0 | |
| protect-pdf | published | `password.pdf` | 4,302 | 4,368 | 0 | |
| protect-pdf | published | `restricted.pdf` | 4,302 | 4,368 | 0 | |
| protect-pdf | published | `rich.pdf` | 2,757 | 2,789 | 0 | |
| protect-pdf | published | `scanned.pdf` | 6,746 | 6,762 | 0 | |
| protect-pdf | published | `tagged.pdf` | 3,400 | 3,465 | 0 | |
| protect-pdf | published | `text.pdf` | 4,302 | 4,368 | 0 | |
| protect-pdf | published | `warning.pdf` | 4,302 | 4,368 | 0 | |
| rearrange-pdf-pages | published | `chinese-unembedded.pdf` | 1,735 | 1,736 | 0 | |
| rearrange-pdf-pages | published | `compress-small-jpg.pdf` | 9,106 | 9,129 | 0 | |
| rearrange-pdf-pages | published | `compress-text.pdf` | 3,086 | 3,091 | 0 | |
| rearrange-pdf-pages | published | `extract-kinds.pdf` | 39,431 | 39,431 | 0 | same size, other bytes |
| rearrange-pdf-pages | published | `fill-kinds.pdf` | 25,130 | 25,135 | 0 | |
| rearrange-pdf-pages | published | `fill-xfa.pdf` | 1,719 | 1,722 | 0 | |
| rearrange-pdf-pages | published | `flatten-kinds.pdf` | 14,541 | 14,541 | 0 | same size, other bytes |
| rearrange-pdf-pages | published | `grey-only.pdf` | 3,659 | 3,663 | 0 | |
| repair-pdf | held | `page-tree-lies.pdf` | 1,110 | 1,110 | 0 | same size, other bytes |
| resize-pdf | held | `chinese-unembedded.pdf` | 1,392 | 1,393 | 0 | |
| resize-pdf | held | `compress-small-jpg.pdf` | 9,018 | 9,042 | 0 | |
| resize-pdf | held | `compress-text.pdf` | 2,630 | 2,637 | 0 | |
| resize-pdf | held | `extract-kinds.pdf` | 33,849 | 33,849 | 0 | same size, other bytes |
| resize-pdf | held | `fill-kinds.pdf` | 16,204 | 16,209 | 0 | |
| resize-pdf | held | `fill-xfa.pdf` | 1,589 | 1,592 | 0 | |
| resize-pdf | held | `flatten-kinds.pdf` | 8,478 | 8,478 | 0 | same size, other bytes |
| resize-pdf | held | `grey-only.pdf` | 2,770 | 2,774 | 0 | |
| rotate-pdf | published | `chinese-unembedded.pdf` | 1,151 | 1,152 | 0 | |
| rotate-pdf | published | `compress-json-bomb.pdf` | 140,752 | 378,780 | 0 | |
| rotate-pdf | published | `compress-small-jpg.pdf` | 8,779 | 8,802 | 0 | |
| rotate-pdf | published | `compress-text.pdf` | 2,394 | 2,402 | 0 | |
| rotate-pdf | published | `extract-kinds.pdf` | 32,947 | 32,947 | 0 | same size, other bytes |
| rotate-pdf | published | `fill-kinds.pdf` | 15,565 | 15,570 | 0 | |
| rotate-pdf | published | `fill-xfa.pdf` | 1,321 | 1,324 | 0 | |
| rotate-pdf | published | `flatten-kinds.pdf` | 7,935 | 7,935 | 0 | same size, other bytes |
| rotate-pdf | published | `grey-only.pdf` | 2,725 | 2,729 | 0 | |
| rotate-pdf | published | `page-tree-lies.pdf` | 1,117 | 1,117 | 0 | same size, other bytes |
| sign-pdf | published | `chinese-unembedded.pdf` | 1,946 | 1,947 | 0 | |
| sign-pdf | published | `compress-small-jpg.pdf` | 9,574 | 9,597 | 0 | |
| sign-pdf | published | `compress-text.pdf` | 3,201 | 3,206 | 0 | |
| sign-pdf | published | `extract-kinds.pdf` | 33,760 | 33,760 | 0 | same size, other bytes |
| sign-pdf | published | `fill-kinds.pdf` | 16,380 | 16,385 | 0 | |
| sign-pdf | published | `fill-xfa.pdf` | 2,119 | 2,122 | 0 | |
| sign-pdf | published | `flatten-kinds.pdf` | 8,736 | 8,736 | 0 | same size, other bytes |
| sign-pdf | published | `grey-only.pdf` | 3,506 | 3,512 | 0 | |
| split-pdf | published | `chinese-unembedded.pdf` | 1,735 | 1,736 | 0 | |
| split-pdf | published | `compress-small-jpg.pdf` | 9,106 | 9,129 | 0 | |
| split-pdf | published | `compress-text.pdf` | 4,706 (3 files) | 4,711 (3 files) | 0 (all 3) | |
| split-pdf | published | `extract-kinds.pdf` | 61,832 (27 files) | 61,832 (27 files) | 0 (all 27) | same size, other bytes |
| split-pdf | published | `fill-kinds.pdf` | 27,820 (2 files) | 27,825 (2 files) | 0 (all 2) | |
| split-pdf | published | `fill-xfa.pdf` | 1,719 | 1,722 | 0 | |
| split-pdf | published | `flatten-kinds.pdf` | 18,418 (2 files) | 18,418 (2 files) | 0 (all 2) | same size, other bytes |
| split-pdf | published | `grey-only.pdf` | 5,776 (2 files) | 5,780 (2 files) | 0 (all 2) | |
| split-pdf | published | `page-tree-lies.pdf` | 2,931 (4 files) | 2,931 (4 files) | 0 (all 4) | same size, other bytes |
| unlock-pdf | published | `compress-password.pdf` | 36,088 | 36,098 | 0 | |
| watermark-pdf | published | `chinese-unembedded.pdf` | 1,915 | 1,916 | 0 | |
| watermark-pdf | published | `compress-small-jpg.pdf` | 9,526 | 9,549 | 0 | |
| watermark-pdf | published | `compress-text.pdf` | 4,056 | 4,063 | 0 | |
| watermark-pdf | published | `extract-kinds.pdf` | 45,160 | 45,160 | 0 | same size, other bytes |
| watermark-pdf | published | `fill-kinds.pdf` | 16,880 | 16,885 | 0 | |
| watermark-pdf | published | `fill-xfa.pdf` | 2,077 | 2,080 | 0 | |
| watermark-pdf | published | `flatten-kinds.pdf` | 9,240 | 9,240 | 0 | same size, other bytes |
| watermark-pdf | published | `grey-only.pdf` | 3,898 | 3,903 | 0 | |
