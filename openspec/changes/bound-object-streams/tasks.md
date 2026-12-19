# Tasks

## 1. Registry

- [ ] 1.1 No registry change: no tool, word or option changes (the too-many-parts and damaged words exist). Verify: `registry.test.ts` passes unchanged.

## 2. Engine

- [ ] 2.1 `src/engines/listing-estimate.ts`: export the readers the walk needs (`lastStartxref`, `sectionAt`, `objHeaderAt`, `dictAt`, `streamAt`, `undoPredictor`, `unpack`), with no behaviour change. Verify: `listing-estimate.test.ts` passes unchanged and the estimate's outputs on every fixture are unchanged.
- [ ] 2.2 `src/engines/opening.ts` (new): the chain walk of design decision 4 (last `startxref`, `/Prev`, `/XRefStm`, at most 64 sections, each once; the forms qpdf accepts), the charges and weights of decision 2 (cross-reference streams; object streams named by newest type-2 entries whose place is a newest type-1 entry, each once; predictor weights 6, 12 and 32; the re-pack count's counters for LZW, ASCII85 and ASCIIHex; RunLength counted; 1,024 a stream), bounds first and largest first, stopping as soon as the answer is known, and the doubt charges. It gives `{ kind: 'within', units }`, `{ kind: 'over' }` or `{ kind: 'unreadable' }`. Verify: unit tests for each charge, each weight, each doubt shape, a stream named 2,000 times charged once, a stream named by no newest entry charged nothing, a classic-table file charged nothing.
- [ ] 2.3 `opening.ts`: the encryption path of decision 5: count cross-reference streams first; only when bounds cannot settle it, one `--json=2 --json-key=encrypt --show-encryption-key` call (password through `passwordArgsFor`) on the instance the caller gives, reading only the named keys; MD5 and RC4 in our code; AES-128 and AES-256 through `tools.decryptAesCbc`; a failed call ends the count at the cross-reference streams; a stream that does not decrypt charged its bound. Verify: unit tests with RC4 (40 and 128 bits), AESV2 and AESV3 copies of a counted shape give the same units as the plain file; a wrong password and no password give the cross-reference count only; MD5 and RC4 against `node:crypto` on random inputs.
- [ ] 2.4 `src/engines/types.ts`: `decryptAesCbc` on `EngineTools`; the Node test tools fill it with `node:crypto`. Verify: type check.
- [ ] 2.5 `src/engines/inspect.ts` (`readPdf`): the count before the first qpdf call; `'over'` gives TreeState `'packed'` (too many parts, no Repair link) with no qpdf call; `'unreadable'` gives damaged with no qpdf call; `'within'` carries W and the budget into an opening allowance of 4 budgets, spent by `--show-npages`, the encryption call and the listing. Verify: the crafted shapes' outcomes; a capture test that no qpdf call precedes the count.
- [ ] 2.6 `src/engines/repack.ts` and `src/engines/qpdf-dicts.ts` (`readRawHere`): each raw read spends W from the allowance; when the next would pass it, no more raw reads, and every stream not read counts as past (`'packed'`). Verify: a crafted file near its budget needing many raw reads is turned away; files with W = 0 make the same raw reads as on `main`.
- [ ] 2.7 Run the capture of task 3.5 and count every engine's qpdf calls on the visitor's bytes in its job. For Compress PDF, Compress to a target size and any other engine over 4: count at job start (the same walk, its result ignored only when `'within'`), an allowance of 8 budgets with one opening held back for each write, and past it no more batches or raw reads, the rest kept as they were with the existing kept signal (decision 6). Record each engine's opening count in the design's Build decisions. Verify: the Compress tests of task 3.4; ordinary outputs unchanged.

## 3. Engine unit tests

- [ ] 3.1 Add the crafted shapes as generated test files (not fixtures): A5, A6, X2, X3, E3 and the predictor set, B1, P1, D1, D3, C1, C2, D4, encrypted A5 (AES-256 and RC4, password known), a file at exactly its budget, a near-budget file needing many raw reads, a near-budget file with 2,000 candidate pictures, a `/Prev` loop, 65 sections, and a stream whose `/Length` lies. Keep generation in the test helpers (from the scratchpad's `gen*.mjs`), never committed as large files.
- [ ] 3.2 Pin tests against qpdf: the walk reads every file in `tests/fixtures/`, the five real forms, qpdf's packed copies, and every one of Repair PDF's damaged kinds exactly where qpdf reads it (outcome identical to `main`); qpdf reads no objects from an object stream with a filter decision 2 charges at its packed size; a `/Prev` loop and 65 sections fail in qpdf too.
- [ ] 3.3 Pin tests on the encryption call: it unpacks no object stream (timed against `--show-npages` on the 40-stream encrypted copy); it fails on a wrong password, no password where one is needed, and a certificate handler; `password.pdf`, `restricted.pdf` and `compress-password.pdf` read as on `main`.
- [ ] 3.4 Timed tests of decision 9, one file a shape (`tests/unit/opening-timed-*.test.ts`), added to the `timed` project's include in `vitest.config.ts`: A5, X2, E3, A6 and the at-budget file (within 1.5 × same-run reference + 0.2 s, under 3 s); B1 and P1 (within 1.5 × `main`'s path timed in the same run plus the count's reference, under 10 s); Compress PDF and Compress to a target size on the 2,000-picture file (under 30 s, kept note); encrypted A5 with and without the password. Each shown failing first against `main` and its times recorded. Check, on each crafted shape, that qpdf's own time for one opening is no more than the count implies at the measured rates (decision 2, Risks).
- [ ] 3.5 Capture guards of decision 8: no qpdf call on the visitor's bytes before the count in any reading or counted job, none after `'over'`; a job opening the visitor's bytes more than 4 times without counting fails; each with a positive control.
- [ ] 3.6 Scanner guards of decision 8: `recovereduserpassword` nowhere under `src/`; `--show-encryption-key` only in `opening.ts`; the key passed only to the decryption steps; the existing `--show-encryption` guards in `protect-pdf.test.ts` and `unlock-pdf.test.ts` pass unchanged. Each with a positive control.
- [ ] 3.7 Run every tool's reading on every file in `tests/fixtures/`, the five real forms, the 110 MB file, the 120,000-page file and its packed copy, qpdf's packed copies of `pages-500.pdf`, W-4 and SF 2809, and the 585,000-dictionary file; and every engine on every fixture. Record each file's count, budget and share, and the reading's time against `main`. Apply the stop rules of decision 9.
- [ ] 3.8 Run `npm test` in full and the `timed` project, and record their times.

## 4. Worker wiring

- [ ] 4.1 `src/workers/libraries.ts`: `decryptAesCbc` as `'always'`, fetching nothing; `src/workers/tool.worker.ts`: fill it with `crypto.subtle` (AES-CBC). `eslint.config.js`: refuse `crypto` in engines. Verify: lint fails on a positive control.
- [ ] 4.2 `scripts/check-worker.mjs`: `opening.ts`'s marker sentence only in `inspect-*.js`; no `opening-*.js`; no `crypto.subtle` in any engine file. Then `npm run build`, `npm run build:all`, `npm run build:harness`, `npm run check:worker` and `npm run weigh`. Verify: no built file added; `inspect-*.js`'s gzip growth recorded against the 7 KB stop rule; pages before a pick unchanged; `weigh`'s most fetched after a pick recorded.

## 5. Page and page text

- [ ] 5.1 No page or page text change (the too-many-parts and damaged words exist). Verify: `page-text-length.test.ts` and the Privacy draft guards pass unchanged.

## 6. End-to-end tests

- [ ] 6.1 On Rotate PDF and Compress PDF, in Chromium and Firefox: picking the 40-stream file shows the shared too-many-parts notice with no Repair link and the main button stays unavailable, within 5 s; picking an ordinary file in its place reads as ready. On Remove a password: the encrypted 40-stream copy asks for its password, and after it is typed shows the too-many-parts notice. Run the published and `all-*` projects with `-- --trace off`.

## 7. No-upload and requests

- [ ] 7.1 The no-upload test on Compress PDF and Remove a password with the 40-stream file, its encrypted copy with its password, and a ready file: no request carries the file, its name, its password or its key; nothing stored; the worker's console empty. The uniform-requests test on every PDF tool page with the same files: the site files fetched after each pick are as before.

## 8. Screenshots

- [ ] 8.1 No page changes, so no screenshots are needed; record in the pull request that the too-many-parts notice is unchanged.

## 9. Fixtures and licences

- [ ] 9.1 No fixture is added (the crafted shapes are generated in tests, task 3.1); `tests/fixtures/README.md` unchanged. No dependency is added, so no `LICENSES.md` line.

## 10. Checks and review

- [ ] 10.1 Run `npm run lint`, `npm run check`, `npm test`, the `timed` project, `npm run build`, `npm run build:all`, `npm run check:worker`, `npm run check:csp`, `npm run check:seo`, `npm run check:base`, `npm run weigh`, `npm run e2e -- --trace off` and `npm run spec`; record each result.
- [ ] 10.2 Run the review panel, stage 2 (the review-panel skill), and fix every must-fix finding behind a failing-first test.

## Workflow follow-up

- [ ] 11.1 After the pull request is merged: archive the change, and add CLAUDE.md entry 72 with the measurements, the budget, the openings allowance, what blocks launch (nothing of this change) and what is left for later.
