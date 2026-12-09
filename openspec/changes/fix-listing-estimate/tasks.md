# Tasks

No registry entry, tool engine, page text, dependency or `LICENSES.md` line: this is a shared fix to how every PDF tool reads a file. The order follows the project's (shared step, its unit tests, wiring, end-to-end, no-upload, fixtures, measurements, review). No page changes, so no screenshots are taken (task 7.4 checks that the built pages are unchanged before a pick).

## 0. Owner decisions and the plan

- [x] 0.1 Record the owner's 9 Dec 2026 decisions ("Build early estimate first"; "Yes, accept") in `CLAUDE.md` "Owner decisions since the last SPEC.md export", with this plan.
- [ ] 0.2 Before any code, re-run the planning measurements this design relies on (design "Measurements": the crafted file's listing time, its object streams and string bytes, what qpdf 12.2 writes for unpaired surrogates, UTF-8-marked strings and `null` dictionary values, unreferenced and free objects in object streams) and record any difference under "As built"; a difference that breaks decision 5 stops the build.

## 1. The estimate

- [ ] 1.1 Add the `'always'` key `inflateStream` (`() => new DecompressionStream('deflate')`) to `toolLibrary` in `src/workers/libraries.ts`, `src/workers/tool.worker.ts`, and `EngineTools` in `src/engines/types.ts` (optional, typed as a function giving a `{ readable, writable }` pair of byte streams); add `DecompressionStream` and `CompressionStream` to the globals engines may not use in `eslint.config.js`, with the message that they come in through `tools`.
- [ ] 1.2 Write `src/engines/listing-estimate.ts`: `estimateListing(file, limit, inflateStream)` giving `'over'` or `undefined`, with the cross-reference reader of decision 2 (strict shapes, newest first, first seen wins, at most 64 sections and 4,194,304 entries, row-by-row PNG predictor undo), the object-stream reading of decision 4, the string count of decision 5, and the bounds of decision 6 (`estimateWork` 256 MiB, 4 KiB pieces with the next written only once the last output is scanned, the 1,032-ratio early stops, caps on depth 64, pairs 1,000,000, open keys 1,000,000). No run-time import; a marker sentence only it holds; running out of memory thrown as `outOfMemoryHere` judges it.
- [ ] 1.3 `listBounded(qpdf, passwordArgs, limit, early?)` in `src/engines/qpdf-dicts.ts`: async; with `early` and no password, run the estimate first and give `'over'` from it with no qpdf call; otherwise call `listDictionaries` exactly as today. Update its doc comment and the doc comments that describe the reading.

## 2. Unit tests of the estimate (written first, seen failing against a stub that always gives `undefined`, where a test expects `'over'`)

- [ ] 2.1 `tests/unit/listing-estimate-helpers.ts`: a seeded builder of PDFs with object streams (decision 8's shapes: literal, escaped, hex, UTF-16 in both orders with random surrogates, UTF-8-marked strings, in arrays and dictionaries; classic and stream sections with and without predictors; updates replacing objects held in old object streams; free entries; objects in a stream that no entry names or that an entry places elsewhere; seeded byte changes), deterministic for a seed.
- [ ] 2.2 The property test `tests/unit/listing-estimate.test.ts`: on every fixture with no password and on at least 300 seeded random files, whenever the estimate gives an answer it is at most the length of `listDictionaries`' real listing (large limit); on files just above and just below the limit, `'over'` only when qpdf's listing passes it. Spec "Never more than the real listing", "Objects the cross-reference does not place there".
- [ ] 2.3 One test per doubt rule of decisions 2 and 4 (spec "Doubt runs today's listing"), each on a file built to hit only that rule and holding strings past the limit, each giving no answer; and the string-count rules of decision 5 one by one against qpdf's own listing of a small file.
- [ ] 2.4 Bounds (spec "The early estimate is bounded on hostile files"): more than 256 MiB of spaces gives no answer with the estimate's memory recorded; a million-object stream and a deeply nested value grow time in line with bytes (`1.5 × reference + 200 ms` against a plain unpacking of the same data, shortest of two rounds, 10 s ceiling), and nesting past 64 gives no answer; files under the ratio rule are never unpacked (the decompressor is never started). The predictor undo against `decodeContent` on every fixture's xref streams and on random rows.
- [ ] 2.5 The crafted file (spec "The crafted listing file is turned away at once"): `readPdf` on `compress-json-bomb.pdf` with the decompressor gives `too-many-parts` with no `--json=2` call recorded, and takes at most `1.5 × reference + 200 ms` (reference: `--show-npages` on a fresh qpdf plus one full unpacking of its object streams with the same decompressor), shortest of two rounds, both under 10 s. Seen failing with the estimate removed.

## 3. Wiring

- [ ] 3.1 `readPdf` in `src/engines/inspect.ts`: pass `early` (the file and `tools.inflateStream`) only when no password was given and `--show-npages` printed nothing but its digits line; no other change to its outcomes.
- [ ] 3.2 Repair PDF (`src/engines/tools/repair-pdf.ts`): `qpdfReads` becomes async; its listing after a clean check passes `early` with the file; its listing after a refused check passes none; the final listing passes `early` with the result's bytes only when the final check printed only its own lines. Every caller awaits.
- [ ] 3.3 Await `listBounded` everywhere it is called in tests (`qpdf-dicts.test.ts`, `page-tree-repair.test.ts`) with no other change to their expectations.
- [ ] 3.4 Give the decompressor to engines in tests as the worker does: the shared `engine-loads` harness, `tests/unit/unlock-pdf.test.ts`'s fixture loop (its 60 s limit kept, its comment updated), and a test that worker-core hands `inflateStream` to every PDF engine's reading and to the PDF to JPG and PNG, PDF to text and Repair PDF jobs.
- [ ] 3.5 `scripts/check-worker.mjs`: the estimate's marker sentence is in `inspect-*.js` only; the tool worker holds the `inflateStream` key; no engine file names `DecompressionStream` or `CompressionStream`.

## 4. Every fixture, every engine

- [ ] 4.1 Run every engine against every file in `tests/fixtures/` (the `engine-loads` shards and each engine's fixture loop) and record that every reading outcome, page count and output is what it was on `main` (trailer `/ID` aside, `Date.now` fixed); record in `tests/fixtures/README.md` the crafted file's new reading time on every tool and in each engine given it straight (spec "Ordinary files", "The engine given the crafted file in a job", "Repair PDF").
- [ ] 4.2 Record, for every fixture, whether the estimate gave an answer or which doubt rule stopped it, and its bound against the real listing length, in the design's "As built".

## 5. End-to-end and no-upload

- [ ] 5.1 The uniform-requests e2e (`tests/e2e/uniform-requests.spec.ts`) picks `compress-json-bomb.pdf` on every PDF tool page as today and passes unchanged (spec "Requests on every PDF tool page"); add a check that the too-many-parts notice shows within a bound timed against a ready small file's reading in the same run (`1.5 × reference + 1 s`), in Chromium and Firefox.
- [ ] 5.2 The no-upload tests that pick `compress-json-bomb.pdf` or a damaged file pass unchanged; nothing of the file in requests, titles, addresses or the console.

## 6. Measurements

- [ ] 6.1 Reading time with and without the estimate on `pages-500.pdf`, `multilingual.pdf`, the 110 MB file, the 120,000-page file and the 585,000-dictionary file (`node tests/fixtures/make-large.mjs --dictionaries`), in Node (`maxRSS` too) and in Chromium; stop and ask if over the stop rule (design decision 8).
- [ ] 6.2 The crafted file's reading in Node and Chromium, with CPU ×4 in Chromium for a phone estimate; the hostile shapes of task 2.4 in Chromium (time and memory).

## 7. Checks and weight

- [ ] 7.1 `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run check:harness`, `npm run e2e -- --trace off`, `npm run spec`.
- [ ] 7.2 Weight: `inspect-*.js` before and after, most fetched after a pick, every page before a pick unchanged; stop and ask over 4 KB gzip more after a pick (design decision 7).
- [ ] 7.3 Fill in "As built" in `design.md` (departures, measurements, weight, checks) and update `CLAUDE.md` "Where the project stands" after merge.
- [ ] 7.4 Confirm no built page changes before a pick (byte-identical HTML and CSS) and no page words change, so no screenshots are needed and the banned-pattern check finds nothing new.

## 8. Review

- [ ] 8.1 Run the review panel, stage 2 (`review-panel` skill): code, security, privacy and architect at least; fix every must-fix finding behind a failing-first test; put the verdicts and the owner questions in the pull request description.
