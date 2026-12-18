## 1. Registry

- [ ] 1.1 No registry entry changes (a shared fix, not a tool). Confirm no page, registry or page-text file is touched.

## 2. Engine

- [ ] 2.1 `pack.ts`: `grant(bytes, uses = 1)`; `spendGrant` counts uses in a `WeakMap`. Existing callers unchanged.
- [ ] 2.2 `zlib.ts`: `quickLevel = 1`, `grantedLevel = 6`; `ZlibWriter(fflate, grant, ondata, options)` spends the grant once in its constructor; `StoredWindow` uses the writer's level; `zlibDeflate(data, fflate, grant)`.
- [ ] 2.3 `png.ts`: the writer passes `undefined` (level 1, as today).
- [ ] 2.4 `shrink.ts` and `compress-pdf.ts`: `encodeLossless` and `shrinkLossless` take a grant; Compress PDF asks `allowance.grant(unpackedSize(...))` per lossless picture (design decisions 2 and 3).
- [ ] 2.5 `compress-to-target.ts`: the plan sums each lossless candidate's deflated bytes over the measuring pass and three writes and asks one grant with that many uses, largest candidate first; every encode of that picture uses it (decision 4).
- [ ] 2.6 `grayscale-pdf.ts`: each edited stream asks for its length before `zlibDeflate`.
- [ ] 2.7 `webp-tiff-to-pdf.ts`: one `PackAllowance` from the input sizes; `zlibDeflate` callers ask for their data's length; `deflateBands` takes a grant asked from the page's decoded size before decoding.

## 3. Engine unit tests

- [ ] 3.1 The guard (decision 9) with positive controls, and the `Deflate` capture test over every engine on a fixture.
- [ ] 3.2 `pack.test.ts`: a grant of n uses is spent n times, then refused; a grant past what is left is refused whole.
- [ ] 3.3 The timed tests of decision 7, one file a shape, each shown failing first against `main` (or recorded as a bound only), and the record of their times.
- [ ] 3.4 Compress to a target size: a test that a picture's measured size equals its written size at both levels (granted and past the allowance).
- [ ] 3.5 Update the 19 `ZlibWriter`/`zlibDeflate` lines in `tests/unit/` and the output pins that move; run `npm test` in full.
- [ ] 3.6 Run every engine against every file in `tests/fixtures/` and compare with `main`: list every differing output with its size before and after, published or held, and run `qpdf --check` on every PDF output. Apply the stop rule (decision 8).
- [ ] 3.7 The large ordinary files of decision 8, with every grant counted. Apply the stop rule.

## 4. Worker wiring

- [ ] 4.1 `npm run build`, `npm run build:all`, `npm run build:harness`, `npm run check:worker` (the `pack.ts` rule to match what the bundler did, decision 6), `npm run weigh`; record per-page weight after a pick. Stop if any page gains more than 1 KB after a pick.

## 5. Page and page text

- [ ] 5.1 No page text names a packing level; no words change.

## 6. End-to-end tests

- [ ] 6.1 The Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images e2e specs (published projects and `all-*`), `-- --trace off`.

## 7. No-upload test

- [ ] 7.1 The no-upload and uniform-requests tests for the five tools above pass; if `pack-*.js` splits out, the request lists name it.

## 8. Screenshots

- [ ] 8.1 None: no page changes.

## 9. Licences and checks

- [ ] 9.1 No new dependency, so no `LICENSES.md` line.
- [ ] 9.2 `npm run lint`, `npm run check`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run spec`.

## 10. Review

- [ ] 10.1 Run the review panel (stage 2) and settle its findings.
- [ ] 10.2 At archive: CLAUDE.md entry 70; `bound-png-embedding` and `bound-object-streams` still block launch.
