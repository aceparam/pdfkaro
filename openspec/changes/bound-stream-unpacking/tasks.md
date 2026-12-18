# Tasks

This is a shared fix to how every PDF tool reads a file and how the two compress tools write it. There is no registry entry, tool engine, dependency or `LICENSES.md` line. The only page text added is the compress tools' one result note, a draft for the owner.

The tests of section 1 are written first and seen failing against `main` before the step they cover is called done. Timing checks are judged against a same-run reference with a ceiling (as in entries 53 and 54), never against a fixed limit alone.

## 0. Before the build

- [x] 0.1 Pin test: a second and later JSON raw read (`--json-stream-data=file`, `--decode-level=none`) on the listing's own qpdf instance gives the same raw bytes as a fresh instance, for plain and encrypted files and for 64 calls in a row. If it fails, follow design decision 4's fallback and record it.

## 1. Tests first

- [x] 1.1 Pin test for the counted set (decision 2). Each shape is written with `plainCopy`'s arguments:
  - `/FlateDecode`, `/Fl`, `[/FlateDecode]`, `[/Fl]`;
  - `[/FlateDecode]` with predictor parameters;
  - `/LZWDecode`, `/ASCII85Decode`, `/ASCIIHexDecode`;
  - `[/ASCIIHexDecode /FlateDecode]`, `[/ASCII85Decode /FlateDecode]`, `[/FlateDecode /ASCII85Decode]`;
  - `[/Crypt /FlateDecode]` in a protected file;
  - `/RunLengthDecode`, `[/ASCIIHexDecode /RunLengthDecode]`, `/DCTDecode`, `[/FlateDecode /DCTDecode]`;
  - the catalog's `/Metadata` as `/FlateDecode`, in plain and AES-encrypted files.

  The rule counts a shape exactly when qpdf's output holds it unpacked.
- [x] 1.2 Crafted files, each turned away at reading as too many parts on `readPdf`. On `main` each costs well over a same-run reference in `plainCopy`, and each is shown failing first.
  - one per counted shape at 256 MiB;
  - `[/FlateDecode]` with `/Predictor 2` at 1 bit, 8 columns;
  - `[/FlateDecode /ASCII85Decode]`;
  - LZW with clear codes;
  - the 512 MiB metadata file, plain and encrypted.
- [x] 1.3 The count:
  - nothing is read when the bound fits after a clean listing (recorded qpdf calls);
  - a file with a rebuilt cross-reference table never takes the shortcut;
  - a Flate array just within and just past the budget;
  - largest-first stopping;
  - a stream qpdf does not give;
  - the decompressor failure rule on trailing junk, concatenated members and a missing checksum, compared with qpdf's output;
  - Chromium's 128 KiB refusal stand-in;
  - enough tiny counted streams to reach the 64-call cap;
  - a count needed with no `inflateStream` (fails closed);
  - a protected file's raw data decrypted (inflated and compared);
  - no file contents in any error or console line.
- [x] 1.4 Counter differential tests: LZW (`/EarlyChange` 0 and 1, table full, out-of-range codes), ASCII85 (`z`, `~>`, whitespace) and ASCIIHex (odd digits). On random and crafted data, the count is never below `decode.ts`'s or qpdf's unpacked length.
- [x] 1.5 Repair PDF:
  - a damaged copy of the Flate-array file and of the metadata file, read through pdf-lib: refused at reading and too damaged in the job, with no qpdf write of pdf-lib's bytes;
  - the same on qpdf's view in the job;
  - a slightly damaged Flate array within the budget still repairs.
- [x] 1.6 Merge PDF: 20 files each just within its budget; the job takes at most 20 × one file's job plus the reference margin.
- [x] 1.7 Compress PDF and Compress to a target size on the 70 KB predictor file:
  - no `--recompress-flate` (recorded arguments);
  - the note first;
  - the output passes real `qpdf --check`;
  - a no-smaller-file case shows the sentence after the advice;
  - an over-target result shows the note;
  - a file whose `readDictionaries` gives nothing is written without the option.

  On `main` each fails by time.
- [x] 1.8 Privacy guard (decision 8): removing the kept-resources sentence from each of the three pages or from the Privacy draft fails the test, naming the page.

## 2. The re-pack count (decisions 1 to 6)

- [x] 2.1 Export `resolve` and `stepsOf` from `stream-filters.ts`.
- [x] 2.2 Add the same-instance raw reader to `qpdf-dicts.ts`.
- [x] 2.3 `src/engines/repack.ts`:
  - `countedStreams` (with the catalog's metadata);
  - the dictionary bound;
  - the pipeline counters;
  - the failure rule;
  - `repackBudget(size)` and `metadataBudget(size)`;
  - `repackProblem`.
- [x] 2.4 `readPdf` keeps only the counted streams' records, lets the listing go after the tree walk, then counts. It makes `inflateStream` available whenever a count is needed, and gives TreeState `'packed'` past a budget, winning over a failed tree.
- [x] 2.5 Repair PDF runs the count in `judgedTree` and on `pdflibFilterSource`'s view.
- [x] 2.6 `check:worker`: `repack.ts` imports only `qpdf-dicts`, `stream-filters` and `listing-estimate`, and its marker sits in `inspect-*.js` only.

## 3. Compress tools (decision 7)

- [x] 3.1 `recompressProblem` beside `losslessOptions` in `shrink.ts`, counting on `readDictionaries`' instance with `repack.ts`'s counters. Add `losslessOptionsFor(over)`.
- [x] 3.2 Compress PDF and Compress to a target size use it before their first write. Their `ToolWidgetWords` gain the note, marked as a draft. The result shows it first, on an over-target result, and after the no-smaller advice.
  - The note reaches the page as design decision 7 says (added at the build): `onProgress({ stage: 'kept' })`, `kept: true` on the worker's `done` message (guarded), kept on the result in the widget state, `keptNote` in `ToolWidgetWords`. Tested in `worker-core.test.ts`, `messages.test.ts`, `client.test.ts`, `format.test.ts` and `components.test.tsx` (`Result`'s `afterAdvice`); the widget state change is a type only.

## 4. Every fixture, every engine, and costs

- [x] 4.1 Every engine's fixture loop and the `engine-loads` shards pass. On every fixture:
  - every reading's outcome, page count and qpdf instance count is unchanged;
  - every output is byte for byte as on `main` (trailer `/ID` aside, `Date.now` fixed);
  - every Compress job's qpdf instance count is unchanged.
- [x] 4.2 Measure and record:
  - scan-shaped files (mostly white 1-bit and grey scans as `[/FlateDecode]` at 300 and 600 ppi), a 2 MB ReportLab-shaped file, and a file shaped like an Illustrator or Photoshop export with large XMP metadata. All must read as ready, and the multiplier is set per decision 3. Any real file still refused at 256 is listed in the pull request and in issue #7, for the owner to name on Known problems;
  - the 110 MB file rewritten with arrays, which must read as ready within the growth budget, with Chromium memory measured;
  - readings of `pages-500.pdf`, the 110 MB file and the 120,000-page file against `main`;
  - Compress PDF's 110 MB job, applying decision 7's stop rule;
  - level-9 and default packing on slow data, to confirm the per-unit cost;
  - a phone estimate (×3.5) for the ReportLab-shaped file.
- [x] 4.3 Weight: `npm run weigh` after a build. Name the growth of `inspect-*.js` and the compress engines.

## 5. End-to-end and no-upload

- [x] 5.1 On Rotate PDF, in phone and desktop (Firefox in CI): pick the one-step Flate array file built in the test, and see the too-many-parts notice; then pick an ordinary file, which reads as ready. This runs under the shared no-upload watch, with the worker's console empty.
- [x] 5.2 Compress PDF e2e on the predictor file: the result shows the note first. Screenshots at 360px and 1280px go in the pull request.
- [x] 5.3 `uniform-requests.spec.ts` stays green on every page, with the crafted file included on `/rotate-pdf`.

## 6. Checks, review and records

- [x] 6.1 Run every command under "Commands" in CLAUDE.md and `openspec validate --all --strict`.
- [ ] 6.2 Run the review panel stage 2 (review-panel skill) and resolve every finding.
- [ ] 6.3 Write the design's "As built" and add the compress note to the page text review in issue #7. After merging, add the CLAUDE.md entry and update entry 67's lines:
  - `bound-stream-unpacking` done;
  - `bound-object-streams` still blocks launch;
  - `bound-jpeg-scans` and `bound-own-pruning` are left for later and do not block launch;
  - the guard test is done;
  - the Privacy approval covers the kept-resources sentence.

## 7. Stage 2 fixes

- [x] 7.1 Overlapping streams (security, high): at reading, before any raw read, add up the stated `/Length` of every stream in the listing, counted or not; past the file's size plus a small slack, the file is too many parts (TreeState `'packed'`). The same on Repair PDF's qpdf view in its job. Failing-first tests for nested Flate, unfiltered and ASCIIHex objects, and an ordinary file just within the slack.
- [x] 7.2 With a listing that was not clean, a counted stream the raw read did not give counts as past the budget, not its stated bound (security should-fix 4).
- [x] 7.3 The compress tools charge every held picture they keep as it was: Compress to a target size's under-4 KB raw pictures, and in both tools, after each pass, every held id neither replaced nor counted from raw data, at its dictionary bound (`Infinity` with no known length). Compress to a target size also charges a picture a write keeps after a good measure, before that write. Failing-first tests for both tools, the opposite case, the AES case and a missing batch.
- [x] 7.4 The kept note is its own engine signal, `EngineSignal` in `types.ts`; `Progress`, `FromWorker.progress` and `format.ts`'s progress functions are as on `main`.
- [x] 7.5 `listedAndCounted` removed: each compress tool lists on `freshQpdf`, plans in plain code, then calls `recompressProblem` on that qpdf. No qpdf instance or request changes.
- [x] 7.6 Record the raw read's double hold at reading; a no-copy read is a follow-up (the file system's names are shortened in this qpdf build).
- [x] 7.7 Tests and words: the decompressor failure rule's upper bound tightened; the fixtures README's `compress-json-bomb.pdf` row; the no-file result's heading described by the advice then the note; the predictor file as a job input in `uniform-requests.spec.ts` on `/compress-pdf` and one compress-to-target page; the job's qpdf instance count against the reference run in `repack-compress.test.ts`; the kept-resources guard checks the three page names.
- [x] 7.8 Records: `bound-level9-packing` as its own change that blocks launch; decision 7's text on the budget rule; the Cancel test's dependence on level 9; which genuine files read as ready; the Compress to a target size write gap.
- [x] 7.9 Stage 2 code review follow-ups. A test calls `recompressProblem` on each overlapping `nestedFile` shape and expects `over: true`, infinite work and no raw read (`repack-overlap.test.ts`; it fails with the overlap check reduced to `if (!dicts)`). A test in `repack-compress.test.ts` makes Compress to a target size's second lossless decode throw, so the first write keeps a picture measured smaller at every step, and expects that write to count its real work and still recompress (it fails with only the write loop's `countHeld` removed). The measure's charge no longer uses non-null assertions: a missing size or raw length counts as not replaced, so it is charged. The `(step.stage as string)` casts are gone from `repack-compress.test.ts`.
