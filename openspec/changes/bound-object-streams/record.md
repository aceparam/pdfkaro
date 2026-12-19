# Openings of the visitor's bytes (task 3.5)

Every PDF engine's reading and job on every file in `tests/fixtures/` (34 files), captured below the qpdf wrapper on 19 Dec 2026: the qpdf instances each started, and the calls made on an instance holding the visitor's own bytes (calls on plain copies and outputs are not openings of the visitor's bytes; decision 6). Options are named without their values; no password is recorded. qpdf instance counts equal `main`'s on every engine and fixture apart from `compress-json-bomb.pdf`, which the count now turns away (Build decision 9); on that file and on the crafted shapes over their count, no call is made at all (`opening-engines.test.ts`).

The count itself makes no qpdf call. The one key call (`--json --json-key --show-encryption-key`) is made only on `compress-password.pdf`, the one fixture whose object streams are encrypted, once per reading and once per job that opens the file (Compress to a target size makes none: that file is already under every target), on an instance the reading or job already starts, before any other call on its bytes.

| Engine | Reading: instances | Reading: openings | Job: instances | Job: openings | Calls on the visitor's bytes in jobs (fixtures) |
| --- | --- | --- | --- | --- | --- |
| add-page-numbers | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| compress-pdf | 1 | 0 to 3 | 1 to 3 | 0 to 5 | `(write)` ×78; `--decode-level --stream-data` ×30; `--json --json-key --show-encryption-key` ×1 |
| compress-to-target | 1 | 0 to 3 | 0 to 4 | 0 to 5 | `(write)` ×12; `--decode-level --stream-data` ×4 |
| crop-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| delete-pdf-pages | 1 | 0 to 3 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| edit-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| extract-images | 1 | 0 to 3 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| extract-pdf-pages | 1 | 0 to 3 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| fill-pdf-form | 1 to 5 | 0 to 4 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| flatten-pdf | 1 to 5 | 0 to 4 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| grayscale-pdf | 1 | 0 to 3 | 1 to 5 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| merge-pdf | 1 | 0 to 3 | 1 | 0 to 2 | `--progress --decrypt --remove-unreferenced-resources --pages --` ×33; `--json --json-key --show-encryption-key` ×1 |
| pdf-to-images | 1 | 0 to 3 | 1 | 0 to 3 | `--show-npages` ×33; `(write)` ×30; `--json --json-key --show-encryption-key` ×1 |
| pdf-to-text | 1 | 0 to 3 | 1 | 0 to 3 | `--show-npages` ×33; `(write)` ×30; `--json --json-key --show-encryption-key` ×1 |
| protect-pdf | 1 | 0 to 3 | 1 to 2 | 0 to 2 | `--progress --object-streams --encrypt --user-password --owner-password --bits --` ×33; `--json --json-key --show-encryption-key` ×1 |
| rearrange-pdf-pages | 1 | 0 to 3 | 1 to 3 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| repair-pdf | 1 to 2 | 0 to 4 | 1 to 7 | 0 to 4 | `(write)` ×33; `--decode-level --stream-data` ×30; `--progress --decrypt --object-streams --` ×30; `--json --json-key --show-encryption-key` ×1 |
| resize-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| rotate-pdf | 1 | 0 to 3 | 1 to 3 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| sign-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| split-pdf | 1 | 0 to 3 | 1 to 1004 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| unlock-pdf | 1 | 0 to 3 | 1 to 3 | 0 to 3 | `--json --json-key` ×33; `--progress --decrypt --` ×3; `--json --json-key --show-encryption-key` ×1 |
| watermark-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |

A reading may spend 4 budgets and a job 8 (decision 6). No reading opens the visitor's bytes more than 4 times and no job more than 5 (Compress PDF on `compress-password.pdf`: the listing, the raw reads and the final write), so on every fixture the allowance is never the limit; it is reached only by shapes built near their budget (`opening-engines.test.ts`, "Compress PDF past its openings"). Split PDF's 1,004 instances are its job on `pages-500.pdf`, one file a page, each written from the plain copy.

# Units, budget and share of every ordinary file (task 3.7)

Measured with the count as built after stage 2, round 1 (`countFile` with Node's decompressor and `node:crypto`), on 19 Dec 2026. Budget is 134,217,728 + 2,560 × size units for one opening. `needs-key` is the share before the key call (cross-reference streams and keyless streams only). Every file below reads with the outcome and page count it gave on `main`; the encrypted copies (AES-256, AES-128 and RC4 of `pages-500.pdf`, `multilingual.pdf`, the five real forms and the packed 120,000-page file, each with the opening and the owner password, and the encrypted 110 MB file) were checked at 9e5ec51 and are ready, the highest share 65.5% before stage 2.

| File | Size | Answer | Units | Share of budget |
| --- | --- | --- | --- | --- |
| `chinese-unembedded.pdf` | 1,693 B | within | 0 | 0.000% |
| `compress-bomb-attachment.pdf` | 1,045,278 B | within | 0 | 0.000% |
| `compress-flate-bomb.pdf` | 103,018 B | within | 57,800 | 0.015% |
| `compress-jpeg-mismatch.pdf` | 15,014 B | within | 58,112 | 0.034% |
| `compress-json-bomb.pdf` | 140,759 B | over (crafted, Build decision 9) | | |
| `compress-kinds.pdf` | 41,034 B | within | 63,240 | 0.026% |
| `compress-lossless.pdf` | 16,884 B | within | 56,824 | 0.032% |
| `compress-packed.pdf` | 3,441 B | within | 405,168 | 0.283% |
| `compress-password.pdf` | 36,730 B | needs-key | 25,840 | 0.011% |
| `compress-scans.pdf` | 634,679 B | within | 365,579,840 | 20.783% |
| `compress-small-jpg.pdf` | 12,852 B | within | 66,384 | 0.040% |
| `compress-text.pdf` | 21,019 B | within | 0 | 0.000% |
| `damaged-cut.pdf` | 79,210 B | unreadable | 0 | 0.000% |
| `damaged-xref.pdf` | 6,057 B | unreadable | 0 | 0.000% |
| `extract-kinds.pdf` | 39,545 B | within | 0 | 0.000% |
| `fill-kinds.pdf` | 25,105 B | within | 0 | 0.000% |
| `fill-xfa.pdf` | 1,676 B | within | 0 | 0.000% |
| `flatten-cannot-draw.pdf` | 4,389 B | within | 0 | 0.000% |
| `flatten-kinds.pdf` | 14,921 B | within | 0 | 0.000% |
| `form.pdf` | 3,189 B | within | 187,624 | 0.132% |
| `grey-only.pdf` | 3,603 B | within | 0 | 0.000% |
| `images.pdf` | 1,642 B | within | 66,552 | 0.048% |
| `mixed.pdf` | 2,257 B | within | 67,312 | 0.048% |
| `multilingual.pdf` | 48,414 B | within | 0 | 0.000% |
| `not-a-pdf.pdf` | 42 B | unreadable | 0 | 0.000% |
| `page-tree-lies.pdf` | 1,353 B | within | 0 | 0.000% |
| `pages-500.pdf` | 198,025 B | within | 360,864 | 0.056% |
| `password.pdf` | 7,178 B | within | 0 | 0.000% |
| `restricted.pdf` | 7,181 B | within | 0 | 0.000% |
| `rich.pdf` | 2,064 B | within | 134,240 | 0.096% |
| `scanned.pdf` | 6,191 B | within | 57,280 | 0.038% |
| `tagged.pdf` | 5,118 B | within | 0 | 0.000% |
| `text.pdf` | 6,057 B | within | 0 | 0.000% |
| `warning.pdf` | 6,057 B | within | 0 | 0.000% |
| `real/f1040.pdf` | 279,773 B | within | 32,654,600 | 3.840% |
| `real/f8822.pdf` | 80,702 B | within | 6,500,120 | 1.907% |
| `real/fw4.pdf` | 208,845 B | within | 44,147,304 | 6.600% |
| `real/fw9.pdf` | 140,815 B | within | 13,568,216 | 2.743% |
| `real/sf2809.pdf` | 1,835,759 B | within | 108,201,320 | 2.238% |
| the 585,000-dictionary file | 4,470,476 B | within | 4,073,109,224 | 35.178% |
| qpdf's packed copy of the 120,000-page file | 1,210,914 B | within | 2,022,805,304 | 62.545% |
| the 110 MB file | 110,124,572 B | within | 0 | 0.000% |

The highest shares are the packed 120,000-page file (62.5%, 65.5% at 9e5ec51), the 585,000-dictionary file (35.2%, was 39.2%) and `compress-scans.pdf` (20.8%); every real form is under 6.6%. Stage 2's per-object counting (Build decision 31) charges a little less on dense object streams than the single pass did. No ordinary file reaches the 75% stop of decision 9.

Reading times against `main` on the densest ordinary files, Node, best of five in two alternating rounds (Build decision 20): the 585,000-dictionary file 5,146–5,161 ms on `main`, 5,548–5,894 ms here; the packed 120,000-page file 2,063–2,132 → 2,246–2,307 ms; its AES-256 copy with the opening password 1,910–1,989 → 2,295–2,533 ms. Every other file within 40 ms of `main` (9e5ec51's run).

# Built files (task 4.2)

At 9e5ec51: `inspect-*.js` 13,182 → 20,345 B gzip (+7.2 KB after every pick on every PDF tool page, under the 8 KB stop); `weigh`'s most fetched after a pick 2,148.0 → 2,155.8 KB; 71 built files, none added; pages before a pick unchanged.

After stage 2, round 1 (gzip level 9, as `weigh` measures): `inspect-*.js` 13,180 B on `main` (b860fc4) → 21,432 B, +8,252 B, just past the 8 KB stop (Build decision 44); `weigh`'s most fetched after a pick 2,156.9 KB (57 files with the WebAssembly); 71 built files in `dist/_astro`, none added; pages before a pick unchanged (`/sign-pdf` heaviest at 81.1 KB).

# Test times (task 3.8)

At 9e5ec51: unit and astro 172 files, 5,117 tests passed; the `timed` project 13 files, 27 tests passed.

After stage 2, round 1 (19 Dec 2026, this machine): `npm test` passed. Unit and astro: 175 files, 5,204 tests, 1,152.7 s. `timed`: 13 files, 34 tests, 1,054.3 s, run one file at a time after the rest. New files: `opening-bypass.test.ts` (27 tests), `opening-capture.test.ts` (24 tests, about 54 s), `opening-shapes.test.ts` (22 tests, about 6 s).

# Checks (task 10.1)

At 9e5ec51 every check passed, and the full e2e run gave 1,792 passed, 4 skipped.

After stage 2, round 1, every check passed. `npm run lint` and `npm run check` gave 0 errors. `npm test` passed as above. `npm run build`, `npm run build:harness` and `npm run build:all` built. `npm run weigh`, `check:worker`, `check:csp`, `check:seo`, `check:harness`, `check:base` and `npm run spec` (35 passed) passed.

The e2e run covered the tools touched, with `--trace off`: `opening`, `repair-pdf`, `thumbnail-cap`, `rotate-pdf`, `compress-pdf`, `compress-to-target`, `unlock-pdf`, `protect-pdf`, `flatten-pdf`, `fill-pdf-form`, `no-upload`, `uniform-requests`, `listing-estimate`, `repack`, `stream-filters` and `page-tree`, published and `all-*` projects, Chromium, the phone size and Firefox. It gave 592 passed and 2 skipped in 21.8 min. The two skipped are the Chromium-only timing of the A5-style files in Firefox, skipped by design. The new Remove a password job on Protect's output of `pages-500.pdf` passed on the phone, desktop and Firefox projects.

# Stage 2, round 2 (Build decisions 45 and 46)

`inspect-*.js` 21,673 B gzip level 9 (13,180 B on `main`); `weigh`'s most fetched after a pick 2,157.1 KB; 71 built files. `npm run lint` and `npm run check` gave 0 errors, and every build, site check and `npm run spec` (35) passed.

`npm test`: unit and astro 175 files, 5,213 passed (1,173.6 s). `timed`: 33 of 34 passed (1,111.0 s). The one failure is B1's fixed 10 s ceiling, at 10,072 ms best of three; its same-run bound passed (`main`'s path 4.67 s + the count 6.40 s). Alone it took 10.6 s here and 11.4 s on round 1's code (9c91657). The count alone took 7.25 s here and 7.37 s on 9e5ec51's code, both with 99,904 decompressor starts, against 4.9 s for 9e5ec51 when it was first recorded. Node's own zlib (`processChunk`) is most of the time. The ceiling is not loosened.

Reading times re-measured (Build decision 20): the 585,000-dictionary file 5,233–5,243 → 5,763–5,765 ms, the packed 120,000-page file 2,063–2,098 → 2,262–2,294 ms, and its AES-256 copy 1,883–1,958 → 2,373–2,436 ms.

After the e2e run, the `timed` file of readings that stay ready, run alone, failed B1 again: reading 10,449 ms, `main`'s path 4,602 ms, count 6,040 ms. P1, UDICT4 and the encrypted file passed. The e2e run gave 495 passed and 2 skipped (Chromium-only timings in Firefox, by design) in 20.4 min, for `opening`, `compress-pdf`, `compress-to-target`, `rotate-pdf`, `repair-pdf`, `protect-pdf`, `unlock-pdf`, `flatten-pdf`, `fill-pdf-form`, `uniform-requests`, `no-upload` and `thumbnail-cap`.

# Stage 2, round 4 (Build decisions 48 and 49)

CI's run on b418bba failed two timed tests. B1 (`opening-timed-ready.test.ts`): 11,187 ms in CI against the fixed 10,000 ms ceiling; 10,449 ms alone here before; now 6,846 ms here (`main`'s path 4,583 ms, count 1,914 ms), all four tests in the file passing. The dense 1 MB opening (`opening-timed-bound.test.ts`): 3,502 ms in CI against 3,449 ms; 2,583 ms here before; now 1,879 ms against 3,447 ms (64 KB 266 → 201 ms).

Units and shares after round 4 (same method as task 3.7, every file reading with `main`'s outcome):

| File | Units | Share |
| --- | ---: | ---: |
| packed 120,000-page file | 2,022,805,304 | 62.545% |
| 585,000-dictionary file | 4,073,109,224 | 35.178% |
| real/fw4.pdf | 44,147,304 | 6.600% |
| real/f1040.pdf | 32,654,600 | 3.840% |
| real/fw9.pdf | 13,568,216 | 2.743% |
| real/sf2809.pdf | 108,201,320 | 2.238% |
| real/f8822.pdf | 6,500,120 | 1.907% |
| compress-packed.pdf | 405,168 | 0.283% |
| form.pdf | 187,624 | 0.132% |
| compress-scans.pdf | 58,680 | 0.003% (was 20.8%, Build decision 49) |

Every other fixture is under 0.1%; `compress-json-bomb.pdf` is over, as on `main`'s too-many-parts answer.

CI's Firefox run on 9d089bc failed `thumbnail-cap.spec.ts:104` (page 1's thumbnail missing). Cause and fix in Build decision 50: PDF.js's nested worker, held only through its own listener before "ready", was taken by garbage collection during the reading and closed silently in Firefox. Stressed Firefox probe (six busy processes): 5 of 12 rounds failed before, 10 of 10 passed after; page 1 drew 10 to 80 ms after the cells in every passing round.

# Stage 2, round 5 (Build decisions 51 to 53)

`densestUnits` 3,000 → 5,966, worked out from the charges. Shares and reading outcomes are the same as after round 4 for every file (table above). Timed readings alone after the change: B1 6,506 ms (`main`'s path 4,531, count 1,790; round 4 6,846 ms), dense 1 MB opening 1,990 ms against 3,447 (round 4 1,879), dense 64 KB 208 ms against 493, WT0 561 ms against 3,489; P1 6,241 ms against `main`'s 5,953. The full `timed` project: 13 files, 34 tests passed.
