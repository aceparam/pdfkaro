## 1. Registry

- [x] 1.1 No registry entry changes (a shared fix, not a tool). Confirm no page, registry or page-text file is touched.

## 2. Engine

- [x] 2.1 `pack.ts`: the grant class (module-private constructor; private bytes left and uses left; kind single-use or deflate); `grant(bytes)` single-use as today; `deflateGrant(bytes, uses = 1)` (uses a safe integer ≥ 1, else none and nothing taken); `use()` and `take(n)` with the fixed sentence; `spendGrant` accepts single-use grants only (design decisions 1 and 3).
- [x] 2.2 `zlib.ts`: `quickLevel = 1`, `grantedLevel = 6`; `DeflateClass` level and `levelFlags` narrowed to `1 | 6`; `ZlibWriter(fflate, grant | undefined, ondata, options)` imports `PackGrant` as a type only, calls `grant.use()` once and `grant.take()` on each level-6 push; `StoredWindow` uses the writer's level; `zlibDeflate(data, fflate, grant?)`.
- [x] 2.3 `png.ts`: the writer passes no grant (level 1).
- [x] 2.4 `shrink.ts` and `compress-pdf.ts`: one `PackAllowance` made before the first deflate; `shrinkLossless` asks a one-use deflate grant for `unpackedSize` after `decodeLossless` succeeds; the same allowance goes to the final qpdf write. The lossless work budget counted from dictionaries, largest candidate first, pictures past it left as they were with the existing `'kept'` signal (decisions 2 and 6). `shrink.ts` imports `pack.ts` for types only.
- [x] 2.5 `compress-to-target.ts`: the plan asks one deflate grant per lossless candidate for every encode it may make, largest first; every encode of that picture uses it; the same allowance goes to the qpdf writes (decision 4). The lossless budget as in 2.4 where its plan does not already bound it.
- [x] 2.6 `grayscale-pdf.ts`: one `PackAllowance` made before the first deflate; each edited stream asks a one-use deflate grant for its length; the same allowance goes to the final qpdf write.
- [x] 2.7 `webp-tiff-to-pdf.ts`: no allowance and no `pack.ts` import; every deflate at level 1; what it packs charged against `workBudget` at the weight of decision 6, written once in `src/widget/budget.ts` and included in the read-time `cost` so `overSharedBudget` and the job agree, refused before decoding where headers give the size.
- [x] 2.8 `extract-images.ts`: what the PNG writer packs charged against its work budget at the same weight.

## 3. Engine unit tests

- [x] 3.1 The guards of decision 9, each with a positive control, and the `Deflate` capture test over every engine on a fixture.
- [x] 3.2 `pack.test.ts`: a deflate grant of n uses is used n times, then refused; `uses` of 0, −1, 1.5 or unsafe gives no grant; `take` past the bytes throws the fixed sentence; a deflate grant refused by `spendGrant` and a single-use grant refused by `use()`.
- [x] 3.3 The capture test that `ZlibWriter` constructions per picture never pass the grant's uses, on the lossless fixtures and the 106 MB lossless scans.
- [x] 3.4 Measure the costs that size the Compress PDF lossless budget and the packing weight (inflate, scale and level-1 pack per MiB; decoding per MiB for TIFF and Extract images), and record them with the chosen figures.
- [x] 3.5 The timed tests of decision 7, one file a shape, each shown failing first against `main` (or recorded as a bound only), with their times recorded.
- [x] 3.5a Grayscale PDF's timed test fills the whole `contentBudget` (decision 6); if past 30 s, the figure is recorded as an accepted bound. Compress PDF's crafted-pictures test checks the `'kept'` note.
- [x] 3.6 Compress to a target size: measured size equals written size, under a grant and past the allowance.
- [x] 3.7 Update `tests/unit/zlib.test.ts`, `zlib-callers.test.ts`, `webp-tiff-to-pdf.test.ts`, the `shrinkLossless` calls in `compress-pdf.test.ts` and `target-helpers.ts`, and the output pins that move; run `npm test` in full and record its time.
- [x] 3.8 Run every engine against every file in `tests/fixtures/` and compare with `main`: list every differing output with its size before and after, published or held, and run `qpdf --check` on every PDF output. Record held outputs growing more than 5% and any Compress to a target size target now missed. Record that no fixture run hits `take()`'s throw. Apply the stop rule (decision 8).
- [x] 3.9 The large files of decision 8 (including a multi-page Group 4 TIFF), with every grant counted; measure again the entry 69 Compress to a target size slowdown on the 106 MB scans; record lost grants there, and that no large-file run hits `take()`'s throw. Apply the stop rule.

## 4. Worker wiring

- [x] 4.1 `npm run build`, `npm run build:all`, `npm run build:harness`, `npm run check:worker` (today's `pack.ts` rule plus decision 9's: `zlib-*.js` imports nothing new; the qpdf and zlib chunks do not import each other), `npm run weigh`; record per-page weight after a pick. No built file is added.

## 5. Page and page text

- [x] 5.1 No page text names a packing level; no words change.

## 6. End-to-end tests

- [x] 6.1 The Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images e2e specs (published projects and `all-*`), `-- --trace off`.

## 7. No-upload test

- [ ] 7.1 The no-upload and uniform-requests tests for those five tools and Image to PDF and Sign PDF pass with request lists unchanged. Every other one passes; the `/compress-pdf-to-2mb` thumbnail test fails locally on `main` too (Build decisions 3 and 10), so this is ticked once CI passes it.

## 8. Screenshots

- [x] 8.1 None: no page changes.

## 9. Licences and checks

- [x] 9.1 No new dependency, so no `LICENSES.md` line.
- [x] 9.2 `npm run lint`, `npm run check`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run spec`.

## 10. Review

- [ ] 10.1 Run the review panel (stage 2) and settle its findings.
- [ ] 10.2 At archive: CLAUDE.md entry 70, carrying `bound-png-embedding` and `bound-object-streams` (still block launch); the design's "Left for later" list; Build decision 2 (Grayscale PDF `output-limit` on crafted text where `main` gave a file); Build decision 7 (Compress to a target size, held, +14.9% on the 21 MB scanned file); Build decision 9 (the narrowed WebP and TIFF limit); 7.1 waiting on CI; the Compress PDF page-text qualifier for issue #7.
