# Design

## Context

See `proposal.md` "Why" for the two gaps. Where they sit in the code now (head fa220c8):

- `src/engines/fields.ts` `readDrawings(tools, plain, ids, budget)` (Fill a form, at read time and in the job, through `formOf`) and `measureDrawings(…)` (Flatten PDF, through `judgeFile`, only when its guess of `/Length` × 1,032 passes the text work). Each starts one fresh qpdf and makes one call: `--json=2 --json-key=qpdf --decode-level=generalized --json-stream-data=inline`, every id through an argument file, into `/drawings.json` (or `/sizes.json`) capped at `ceil(budget × 4 / 3) + 1,024 × ids + 4,096`. If qpdf's call fails (any stream, exit 2), the answer is `'over'` for the whole set. A stream that keeps its `/Filter` in the answer counts as one qpdf could not unpack: `undefined` for Fill, `'over'` for Flatten.
- Fill a form accepts a drawing with no filter or a lone `/FlateDecode` (`judgeText`); anything else leaves the field. Flatten PDF accepts the same for a redrawn field and turns the file away otherwise. After the plain copy (`plainCopy`, qpdf's default write) streams with LZW, ASCII85, ASCIIHex or no filter come out as Flate. A Flate stream keeps its `/DecodeParms`. A stream qpdf cannot unpack keeps its filter and data (measured below).
- Fill a form's drawing call (`drawStep`, `--generate-appearances`) redraws only the changed text and drop-down widgets, each on its own copy of its drawing, which Fill writes unpacked. Every other widget is set aside. `changesFor` counts the text work (32 MiB) and Fill's own copies (`copyCost`), and throws `OutputLimit` past it. It does not count what qpdf copies.
- Flatten PDF step 3b (`plan`, `weightOf`, `leafUnits`, `copyAllowance` 5, `limits.drawingCopies` 80,000, entry 49) counts qpdf's copies, including "drawing a field with a `/DR` font: an indirect `/Resources` copied again, and its `/Font` copied when indirect (made, 1, when missing)".
- The shared strict decoder is `decodeContent(raw, dict, resolve, Inflate, spend)` in `src/engines/content.ts` (entry 31). It takes a lone Flate (with PNG or TIFF predictors), a lone RunLength, and chains holding a RunLength. It refuses `/F`, `/FFilter`, `/FDecodeParms` and `/DP`, Flate data that does not reach its last block, and data without a zlib header. It caps each step at 64 MiB and passes every byte made to `spend`, whose throw stops it. `scripts/check-worker.mjs` forbids `fields.ts` from importing `content.ts`, so Flatten PDF fetches no `content-*.js`.

### Measurements

All in Node 22, through the engines' own code and the qpdf WebAssembly the browser gets, each in its own vitest process (`--maxWorkers=2`). `maxRSS` is the process's peak; the vitest process alone sits at about 135 to 150 MB. The probe scripts are in the scratch folder (`drawreads/hold/`), not in the repository. The 1 GiB bomb is `drawingBomb()` from `tests/e2e/fill-files.ts` (1,044,646 bytes). The "asks to be drawn" bomb is the same with `/NeedAppearances true` and a value on the bomb field, so Flatten PDF measures it. Each file was written once and read from disk, because building a bomb in the measured process adds its own 1 GiB.

| What | Before (head) | Raw and our decoder (prototype) |
| --- | --- | --- |
| One qpdf call unpacking the bomb, `--json-stream-data=inline`, capped JSON | 1,780 ms, 1,166 MB, `'over'` | — |
| The same with `--json-stream-data=file` and the data file capped | 1,776–1,844 ms, 1,160–1,163 MB, exit 2 `std::bad_alloc` | — |
| Raw data (`--decode-level=none`), then our capped inflate at 32 MiB | — | 53 ms, 148 MB |
| Fill a form, read of the bomb | 1,941 ms, 1,164 MB | 235–332 ms, 191–192 MB |
| Fill a form, job filling the other field | 3,446 ms, 1,239 MB | 422–613 ms, 205–212 MB |
| Fill a form, read of the "asks to be drawn" bomb | 1,910 ms, 1,170 MB | 269–282 ms, 196–197 MB |
| Flatten PDF, read of the "asks to be drawn" bomb (turned away) | 1,794 ms, 1,160 MB | 246–285 ms, 192–204 MB |
| Flatten PDF, job of the same (refused before writing) | 2,162 ms, 1,158 MB | 231 ms, 208 MB |
| Flatten PDF, the plain bomb (not asked to be drawn: nothing measured), read and job | 93 ms and 117 ms, 149–150 MB | unchanged |
| `qpdf --check` on the bomb | 34 ms, 132 MB (it does not unpack the field drawing) | unchanged |
| `plainCopy` of the bomb | 37 ms, 141 MB (a lone Flate stream is copied as it is) | unchanged |
| `plainCopy` of a chain such as `[/FlateDecode /FlateDecode]` (security, stage 1: a 2.8 KB file) | 7.8 s at flat memory: qpdf unpacks and packs the chain again | unchanged (Found, not changed) |
| Flatten PDF job, a lone Flate drawing below the guess with `/DecodeParms << /Predictor 12 /Columns 500000000 >>` (security, stage 1: a 1.2 KB file) | 1.92 GB peak, then qpdf exit 2: not measured, so qpdf's predictor makes its row buffer in the flattening call | turned away at read time (decision 8) |
| Fill a form, the same huge-row shape (security, stage 1) | read 1.64 GB peak; read and job 2.55 GB | not read by our decoder (rows over 1 MiB); the field is left |
| Flatten PDF measuring 80,000 drawings (`drawnFieldsForm(80,000, …, 20,000)`) | 4,424 ms, 866 MB | inline raw: 6,814–7,134 ms, 873–898 MB (raw read 4,536 ms, unpacking 2.6 s); raw to data files: 8,283–8,554 ms, 952–961 MB |

What qpdf copies in Fill a form's drawing call (`sharedFontForm(widgets, entries)` from `tests/unit/flatten-files.ts`: one page, text widgets with value `abc` and a `/Tx BMC EMC` drawing each, the drawings sharing one indirect `/Font` of `entries` entries without `/Helv`, `/AcroForm /DR /Helv` WinAnsi; every field answered):

| Boxes × entries (file) | Read | Job | maxRSS | Ends |
| --- | --- | --- | --- | --- |
| 1,000 × 30,000 (0.76 MB) | 608 ms | 14,935 ms | 1,386 MB | output limit, after qpdf drew |
| 1,000 × 30,000, each drawing its own direct `/Resources` naming the shared `/Font` | 562–839 ms | 17,847–18,150 ms | 1,396–1,398 MB | output limit |
| 1,000 × 30,000, the shared list also naming `/Helv` (no copy) | 650–702 ms | 1,406–1,667 ms | 203–217 MB | the file |
| 2,000 × 100,000 (2.1 MB) | 1,488 ms | 32,081 ms | 2,238 MB | qpdf exit 2 |
| 2 × 20,000 (about 80,000 units) | 260 ms | 678 ms | 179 MB | the file |
| 20 × 2,000 (about 80,000 units) | 132 ms | 496 ms | 158 MB | the file |
| 200 × 200 (about 80,000 units) | 174 ms | 593 ms | 171 MB | the file |
| 2,000 × 20 (about 82,000 units) | 630 ms | 2,050 ms | 218 MB | the file |
| 200 × 2,000 (about 800,000 units) | 194 ms | 3,296 ms | 247 MB | the file |
| 2,000 × 200 (about 800,000 units) | 603 ms | 4,921 ms | 307 MB | the file |
| 1,000 × 2,000 (about 4,000,000 units) | 489 ms | 2,079 ms | 301 MB | output limit |

The copy count Fill a form would make, with Flatten's units and the charge of decision 6, if every field that can be filled were changed: 0 on every fixture (18 boxes qpdf draws in `fill-kinds.pdf`, 1 to 4 in the others with fields) and on the five real forms (IRS 1040 34 boxes, 8822 15, W-4 4, W-9 4, SF 2809 33). None of their boxes qpdf draws takes its font only from `/AcroForm /DR`.

How the two readers compare on the files we have. The prototype reader (raw inline JSON, one qpdf, `decodeContent` with a 32 MiB `spend`) was run beside today's on every `/AP` `/N`, `/D` and `/R` stream, appearance states included, of every fixture that qpdf opens and of the five real forms. That is 510 drawings (`fill-kinds.pdf` 40, `flatten-kinds.pdf` 21, `form.pdf` 5, `tagged.pdf` 2, `fill-xfa.pdf` 1, IRS 1040 231, SF 2809 162, W-9 24, W-4 15, 8822 9). Every drawing's bytes were identical, and so was every measured size. With the prototype swapped in for both tools (`vi.mock`), every Fill a form read outcome, every Fill a form output (the first field that can be filled answered), every Flatten PDF read outcome and every Flatten PDF output were identical on all 38 files with `Date.now` fixed (sha-256 including the trailer `/ID`).

Where the two readers differ (one crafted file per shape, each drawing a widget's `/AP /N`, after the plain copy):

| Drawing | qpdf (`generalized`) | Our decoder |
| --- | --- | --- |
| Good Flate; data after the zlib end; a bad Adler-32; `/Filter [/FlateDecode]`; Flate with `/Predictor 12`; no filter or ASCIIHex (made Flate by the plain copy); an empty Flate stream | unpacked | the same bytes |
| `/Predictor 5` (not a predictor) | not unpacked (filter kept) | not read |
| Flate data cut 8 bytes short | 53 of 56 bytes, exit 3 "input stream is complete but output may still be valid" | not read |
| Raw deflate with no zlib header | exit 2 "incorrect header check": the whole call fails, every drawing `'over'` | that drawing not read; the others read |
| `/F (x.bin)` beside inline data | unpacked (qpdf ignores `/F`) | not read (PDF.js reads `/F` instead, entry 31) |

## Goals / Non-Goals

**Goals:**

- qpdf never unpacks a field drawing for Fill a form's or Flatten PDF's reads. Our decoder stops at the text work, so the read and the job of a drawing bomb stay near the vitest baseline.
- In both jobs, qpdf unpacks a field drawing only when our decoder has already unpacked it within the budget, or (Flatten PDF only) when it is a lone Flate drawing with no `/DecodeParms` whose largest possible size, 1,032 × its raw size, fits the text work (decision 8).
- Fill a form counts qpdf's per-box copies of a shared font list or resources before its drawing call, with Flatten PDF's units and rules.
- The same read outcomes and the same output bytes on every fixture and the five real forms, in both tools. The same qpdf instance counts.

**Non-Goals:**

- No other change to which drawings are read or measured. Flatten still measures a parameter-free Flate drawing only when its guess passes the text work, and Fill reads the drawings `survey` names.
- No change to qpdf's own drawing or flattening, to `qpdf --check`, or to any other tool's reads.
- No change to which fields are listed, or to how a box is drawn (proposal "Out of scope").

## Decisions

### 1. One qpdf, one call, raw data inline, capped by the stated sizes

`readDrawings` and `measureDrawings` keep their one fresh qpdf per call (also started when there is nothing to read) and their one call naming every id through an argument file. Before the call, the readers add up each named stream's stated `/Length` (direct and whole after the plain copy). A missing or bad `/Length` counts as past the budget. Bad means anything other than a direct whole number from 0 up: a reference, a string, a negative number or a fraction (stage 1, security L1). The cap is checked to be a finite whole number before `capFile` is called; otherwise the result is `'over'`. If the sum passes the budget, they give `'over'` without asking qpdf anything, but the fresh qpdf is still started, so the instance count stays the same (stage 1, security S3). Otherwise the call asks for `--decode-level=none --json-stream-data=inline` into a file capped at `ceil(sum × 4 / 3) + Σ dictionaryRoom + 1,024 × ids + 4,096`, so qpdf can write no more raw data than the dictionaries said. `dictionaryRoom(dict, longestNumber)` is twice the dictionary as qpdf lays it out (indented by two spaces, a line a key or item), counted in UTF-8 bytes with every number at the read's longest, plus 12 bytes a line: qpdf writes each dictionary indented beside its data, in UTF-8, numbers as the file wrote them, and a deeply nested one takes many times its compact JSON (measured at build: 27 times at 60 levels). As planned, the cap left no room for dictionaries; the build's failing test showed it (see "As built", departures). The data is turned from base64 into bytes one drawing at a time, then unpacked (decision 2) and let go, except for the bytes Fill keeps.

- *Alternative: raw data to files* (`--json-stream-data=file`, as `readRawStreams` does): measured slower on many small drawings (8.3–8.6 s against 6.8–7.1 s at 80,000), as qpdf writes and we read one file per drawing.
- *Alternative: `readRawStreams` with `rawBatches`*: the instance count would follow the drawings' sizes and count. Both tools promise one qpdf to read the drawings whatever the file (`add-flatten-pdf` question 10, `add-fill-pdf-form` decision 10).
- *Alternative: keep qpdf unpacking, with a capped data file*: measured, qpdf unpacks into memory first (1.16 GB, then `std::bad_alloc`).
- The cap now bounds raw data. Raw data whose stated sizes add up past the budget is `'over'`, as unpacked data past the budget is today. Only crafted Flate (blocks that make no output) unpacks to less than its raw size, so ordinary files read as before (Risks).

### 2. The shared strict decoder, moved into `src/engines/decode.ts`

Each drawing is unpacked by `decodeContent(raw, dict, resolve, Inflate, spend)`. The dictionary and `resolve` come from the plan's own read (`resolverFor(read)`, so the readers take the `Resolver` they are given, and nothing else beyond what they take today). `Inflate` comes from one private `need(tools, 'fflate')` call inside `fields.ts` (decision 4). `spend` counts against the budget across the call. It gives `decoded` (the bytes, or for Flatten their length), `not-decoded` (Fill `undefined`, Flatten `'over'`), or `too-large`, or the budget passed (`'over'` for both).

- *Why this decoder*: it is the site's tested strict decoder. It undoes PNG and TIFF predictors exactly as qpdf does (measured, `/Predictor 12` the same bytes), so Flatten's measured sizes and Fill's copied drawings stay byte for byte. Its refusals are each a case where readers can disagree (entry 31).
- *Alternative: inflate only, with `zlib.ts`*: no predictor support, so a predictor drawing would differ from qpdf. Its size would be off by one byte a row, and its copied bytes would be wrong.
- *The move* (task 0.2, its own pull request, with decision 6's weigher move): `decodeContent`, `decodesContent`, `stepsOf`, the step functions, `Output`, `maxContentBytes`, `maxSteps`, `DecodedContent`, `Spend` and the decoder's `Resolve` move into `decode.ts`. `content.ts` imports them and re-exports what it exported, so the imports and outputs of its four importers (Grayscale PDF, Repair PDF, Fill a form and Extract images, which imports `decodeContent`) are unchanged. `PageTooLarge` and the tokenizer stay. With one importer, `decode.ts` is inlined into `content-*.js`, so the built files are unchanged in task 0.2. When `fields.ts` imports it in task 2, it splits out as `decode-*.js`.
- *Alternative: Flatten imports `content.ts`*: the check:worker rule exists so Flatten does not fetch the tokenizer. The split's cost, estimated (stage 1, architect): the decoder half is about 3.3 KB gzip and the tokenizer half about 4.8 KB (7,161 B together today). Each of Grayscale PDF, Repair PDF, Fill a form and Extract images gets one more request and about +0.8 to 0.9 KB of split overhead, and Flatten saves about 3.9 KB against importing `content.ts`. Task 2.6 records the measured figures, and says whether any of these pages holds "most fetched after a pick".
- `check:worker` (task 2.3, stage 1 architect):
  - `fields.ts` still never imports `content.ts`, and may import `decode.ts`.
  - `decode.ts` has one run-time import, `./zlib`, and type-only imports otherwise (as the `text-box.ts` rule does).
  - Following the built imports from `flatten-pdf-*.js`, `content-*.js` is refused and `decode-*.js` is required. `decode.ts` is found by a marker in exactly one built file named `decode-[hash].js`, never inlined into an engine, `content-*.js` or the worker (as the `ccitt` rule does).
  - `decode.ts` joins `lateSources`, with a marker only the decoder holds.

### 3. Each drawing judged by itself

With qpdf no longer unpacking, one bad drawing no longer fails the call. For Fill a form a drawing that is not read leaves its own field (`cannot-check`, as now). For Flatten PDF any drawing not read is `'over'`, as now, so the file is turned away. The four shapes where the result differs are in "Measurements". Each is damaged or crafted, and none is in the fixtures or real forms. The predictor shapes of decision 8 (rows over 1 MiB, or a predictor or bit depth outside the decoder's set) join them. Owner question 1 asks whether to accept them. Matching qpdf on a Flate stream that ends early would mean keeping a partly unpacked drawing (the decoder's `inflateReadable` gives what fflate made, which is not qpdf's 53 bytes), so it would not be byte-identical either. The decoder's "any doubt" rule is kept.

### 4. `fflate` for both tools, by tool

`loads` becomes `{ read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] }` for both tools, because both reads and both jobs make the call. `fields.ts` calls one private `need(tools, 'fflate')` itself, and the readers take only the resolver (stage 1, architect A4). This is the tenth copy of `need` (Found, not changed). Every pick on `/fill-pdf-form` now fetches `fflate-*.js` (it already fetches `zlib-*.js` through `content-*.js`). Every pick on `/flatten-pdf` fetches `fflate-*.js`, `zlib-*.js` and `decode-*.js`. No request depends on the file. These change with it:
- `uniform-requests.spec.ts` gains rows built with `madeFile`: on Flatten PDF, `drawingBombForm(1 GiB, { need: true, value: true })` with no job (the measured path); on Fill a form, `drawingBombForm(1 GiB)` with a job, and `edgeDrawingsForm`.
- The e2e request lists: `/fflate-/` leaves both tools' forbidden lists. Flatten keeps `/content-/` forbidden. The required lists gain `/decode-/` on Grayscale PDF (`grayscale-pdf.spec.ts`), Repair PDF, Fill a form, Flatten PDF and Extract images, and `/fflate-/` and `/zlib-/` on Fill a form and Flatten PDF.
- `engine-loads`, and the `LICENSES.md` line for `fflate`.

### 5. Budgets and what is held

- Fill: the budget is `limits.textWork` (32 MiB), as now. `spend` counts every unpacked byte, with the 64 MiB step cap as a backstop. The bytes kept are at most the budget. The raw JSON is at most `ceil(sum × 4 / 3) + Σ dictionaryRoom + 1,024 × ids + 4,096`, with the stated sum at most 32 MiB (decision 1 and departure 1), so the data part is never more than the unpacked JSON's could be today, and each dictionary's part is about twice what qpdf writes for it. Each drawing's raw bytes are made from base64, unpacked and dropped in turn.
- Flatten: the same, keeping only sizes: the reads hand each drawing to a callback, and Flatten keeps its length alone, so no drawing's bytes outlive their own turn (stage 2, architect). The same budget, and the same `'over'` when it is passed.
- `ids` are bounded as now: Fill by its 100,000 box entries, Flatten by `limits.total` (100,000).

### 6. Fill a form counts qpdf's copies, with Flatten's weigher

- **Moved, with no change in behaviour, in task 0.2's pull request** (stage 1, program manager): Flatten's `unitsOf`, `leafUnits` and `weightOf` (iterative, memoised by object, cut past a cap, numbers at the file's longest) become `copyWeigher(cap, longestNumber)` in `fields.ts`. The `/DR`-font drawing charge becomes `drFontCopies(resources, indirect, resolve, weigh)` (with `copyUnitsOf` exported for step 3b's per-type charge) (an indirect `/Resources` copied, plus its `/Font` copied when indirect, or 1 when missing or `null`). Flatten step 3b calls both. Task 0.2 checks its counts (`fill-kinds.pdf` 165, IRS 1040 9, SF 2809 459, every other 0) and its outputs byte for byte, so the later behaviour change sits on code already proven equal.
- **Fill a form**: `survey` keeps, on each `WidgetPlan` qpdf will draw, whether its font came only from `/AcroForm /DR` (`fromDr`, already worked out by `fontPlace` in `judgeText` and kept today only for the boxes Fill draws itself). `changesFor` charges `drFontCopies(…) − 5` (Flatten's `copyAllowance`), at least 0, for each changed widget added to `redrawn` whose font is `fromDr` and which has a drawing. It does this before anything is written, against `limits.drawingCopies`, and throws `OutputLimit` past it, as the text work does (owner question 2: in the job, on the answers given). A job refused here starts four qpdf instances, as any job refused before writing does today, so the Privacy draft's Fill a form paragraph stays true (task 1.4 checks the count; task 6.4 rereads the paragraph). Widgets with no drawing are not charged, because qpdf starts their drawing with its own direct resources. Measured: the same 1,000 × 30,000 file with the field font in the shared list costs nothing (1.4 s, 217 MB).
- **Reading numbers**: Fill's `readPages` call gains `numbers: true`, so numbers weigh as the file's longest (Flatten's rule). `plain-*.js` already holds it.
- **The bound**: 80,000, Flatten's. Judged as built (departure 5): the copies' share of a job at the bound, beyond the ordinary 2,000-box form (which alone takes about 1.45 s, 5.1 s at the phone estimate of desktop × 3.5), stays small (0.31 s, about 1.1 s at × 3.5, on the costliest shape), and every shape at the bound stays within 100 MB of that ordinary form in Node. Flatten's own rule, the whole job under 5 s at × 3.5, cannot hold for 2,000 boxes whatever the bound. Every fixture and real form counts 0, so any bound in the measured range keeps them. Measured: about 80,000 units cost 0.5 to 2 s over 2 to 2,000 boxes. About 800,000 units cost 3.3 to 4.9 s, which is over the phone rule.

### 7. Proof: failing first, then byte for byte

- Failing tests first, each on the current code (task 1): the bomb reads (Fill read and job peaks and times in a child process, Flatten read), the reader never calling qpdf with `--decode-level=generalized` (a counting qpdf), each differing shape of "Measurements", raw data past the cap, and the copy-count files of "Measurements" stopping before qpdf's drawing call (a counting qpdf sees no `--generate-appearances` call).
- Byte for byte, the method of `fix-flatten-font-lookup` task 4.1: both tools on every fixture and on the IRS 1040, W-9, W-4, 8822 and SF 2809, on head fa220c8 and after, with `Date.now` fixed. The comparison covers every read outcome (Fill: the whole outcome with fields and reasons) and every output's sha-256 including the trailer `/ID` (Fill: the first field that can be filled answered; Flatten: the job). Task 0.2 compares Grayscale PDF, Repair PDF, Fill a form, Extract images and Flatten PDF the same way.

### 8. Flatten PDF measures every drawing with `/DecodeParms`

Today `judge` measures a lone Flate drawing only when the guess (`/Length` × 1,032) passes the text work. Below the guess, qpdf unpacks the drawing in the flattening call. qpdf's PNG and TIFF predictors build their row buffers from `/DecodeParms` before any data is read, so the 1,032 guess does not bound them (security S1: 1.2 KB, 1.92 GB, exit 2). Now `judge` adds a lone Flate drawing whose `/DecodeParms` is present and not `null` (direct or resolved) to the drawings to measure, whatever the guess, and `plan` asks to measure when any such drawing is not yet measured. The decoder refuses predictor rows over 1 MiB, so such a file is `'over'` and turned away before qpdf flattens it.

- *Alternative: measure every redrawn drawing*: simpler to state, but it would unpack every drawing of every form asking to be drawn. On the 80,000-drawing shape that costs the full 6.4 to 6.6 s (as built) even where the guess passes today, for no bound gained on parameter-free Flate, which the 1,032 ratio does bound.
- *Time cost*: only drawings with `/DecodeParms` are added. Across the 38 files, at most 3 streams of any kind carry `/DecodeParms` after the plain copy (`extract-kinds.pdf` 3, SF 2809 2, `compress-kinds.pdf` and `compress-scans.pdf` 1 each), and none of the 510 field drawings carries it (checked on the plain copies). So ordinary forms measure nothing more.
- Fill a form needs no such change: it already reads every drawing it may redraw with our decoder, and qpdf redraws only Fill's unpacked copies. Task 1.3 adds the huge-row shape to Fill's read and job peak tests (security S4).

### Rules for the code

1 and 5 to 6: unchanged. 2: engines stay pure (fields.ts reads only through `tools`). 3: everything runs in the tool worker. 4: `fflate` and the decoder load after a pick, chosen by tool. No departure.

### Page budget, WebAssembly and requests

Nothing changes before a pick, so page weights are unchanged. WebAssembly is fetched at the pick, as now. As measured (task 2.6, gzip -9 against 3d0fb90): after a pick, `/fill-pdf-form` gains 7,393 B after stage 2 (7,157 B at 47ef644; `fflate-*.js` 6,281 B and the decoder's file 2,764 B, less 2,402 B from `content-*.js`, with `fields-*.js` +355 B and its engine +159 B; it already fetched `zlib-*.js`), one more file for the decoder and one for fflate. `/flatten-pdf` gains 11,913 B after stage 2 (11,672 B at 47ef644; `fflate-*.js`, `zlib-*.js` 2,217 B, `decode-*.js`, `fields-*.js` +355 B, its engine +55 B), three more files. Grayscale PDF, Repair PDF and Extract images each fetch one more file and about 0.38 KB more (the split's overhead, 358 B, and their engines' import names). "Most fetched after a pick" is 2,105.2 KB (51 files), against 2,104.3 KB (50 files) on 3d0fb90; page weights are unchanged. The qpdf instance counts are unchanged in both tools (5 at read for Fill, 7 or 4 in a job; Flatten as in its spec).

## Threats considered

- **A drawing that unpacks to a bomb**: stopped by `spend` at the budget. The decoder's 64 MiB step cap is a backstop. qpdf never unpacks it.
- **Many drawings, many tiny bombs**: one budget across the call. 100,000 ids at most, unpacked one at a time. Time is linear in the ids (measured 2.6 s of unpacking at 80,000).
- **Raw data larger than the budget, or a huge JSON**: the capped file refuses it (`'over'`). Nothing past the cap is ever held.
- **Hostile filters and parameters**: the decoder's set only. Predictor rows over 1 MiB, bad codes and the `/F`, `/DP` keys are each not read. Indirect `/Filter` and `/DecodeParms` are resolved through the plan's read.
- **Predictor parameters that make qpdf allocate before reading data**: Flatten measures every drawing with `/DecodeParms` (decision 8). Fill reads all of them with our decoder.
- **Stated sizes that lie**: the cap is computed from the stated `/Length`s, which the plain copy writes direct and true. A stream whose data is longer is refused by the cap (`'over'`).
- **Filter chains that `plainCopy` packs again**: a chain such as `[/FlateDecode /FlateDecode]` takes 7.8 s in `plainCopy` from a 2.8 KB file, at flat memory (security S2). This happens before any form rule runs and reaches every PDF tool, so it is not this change's fix (Found, not changed).
- **qpdf's per-box copies in Fill a form**: counted before qpdf is called (decision 6), memoised per object, cut past the cap, so the count itself is linear.
- **Hostile file names**: no file name reaches any of this. Errors stay fixed sentences.
- **No request** carries file contents, names, field text, answers or passwords. The added requests are site files chosen by tool.

## Risks / Trade-offs

- [Crafted Flate that unpacks to less than its raw size is now `'over'` once its raw data passes the cap] → only padding of empty blocks does this. It is turned away or left, the safe direction, and is named in the Fill spec scenario "Raw drawing data past the text work".
- [Damaged drawings are judged differently (decision 3)] → owner question 1. The safe direction, except that one bad drawing no longer leaves every field in Fill a form. That field is still left, and qpdf never touches it (it is set aside).
- [Flatten measuring very many drawings is slower] → 4.4 s becomes 6.4 to 6.6 s at 80,000 drawings (as built). This is still "well under a minute" (Flatten's spec). The build may tune the base64 step (task 2.7 records the figure).
- [More fetched after a pick] → owner question 3. Measured: 7.4 KB on Fill a form, 11.9 KB on Flatten PDF, and about 0.4 KB and one request on Grayscale PDF, Repair PDF and Extract images.
- [Flatten turns away forms whose drawings carry predictors the decoder does not take] → owner question 1. None of the 38 files has a field drawing with `/DecodeParms`.
- [The copy bound turns away a genuine form] → none of the 38 files counts anything. A genuine form would need many changed boxes whose drawings name a large shared font list without the field's font. The sentence is the shared output-limit one.
- [One long number makes the dictionary room very generous] → every number counts at the file's longest, so a dictionary of many numbers beside one long number gets far more room than qpdf writes (measured at stage 2: about 200× on 5,000 32-digit numbers beside one of 5,002 digits). Nothing is allocated from the cap, so memory is unaffected; the cap then no longer stops qpdf writing more raw data than stated, which cannot happen after `plainCopy` (lengths are written direct and true). Stage 2 code review.

## Migration Plan

None: rebuild and redeploy. Rollback is reverting the pull request. Files already downloaded are unaffected.

## Found, not changed

- `qpdf --check` does not unpack a field drawing (measured), so it is not this change's subject. Its reading of page drawings stays the shared item of entry 34.
- `plainCopy` unpacks and packs again filter chains such as `[/FlateDecode /FlateDecode]` (7.8 s from a 2.8 KB file, flat memory, security S2), on every PDF tool. Shared follow-up: refuse or charge chains from the dictionaries before `plainCopy`. The same follow-up should judge row size from `/DecodeParms` before `plainCopy`: a one-item filter array with predictor parameters (`/Filter [/FlateDecode] /DecodeParms [<< /Predictor 12 /Columns 500000000 >>]`) is unpacked by `plainCopy` on every PDF tool, and a 1.2 KB file reaches 3.85 s at 1.07 GB (stage 2, security, recorded only).
- `fields.ts`'s `need` is the tenth copy (eight private, `shrink.ts`'s exported one, and this). Moving `need` into one shared file is its own change.
- Repair PDF imports only `decodeContent`, `decodesContent`, `maxContentBytes` and `PageTooLarge` from `content.ts`. Once `decode.ts` exists it could import the first three from there and `PageTooLarge` from wherever it then lives, and drop the tokenizer (architect A6, later).
- Out of scope, as the proposal says: direct widget dictionaries in Fill a form's `/Annots`, `insetOf` and an indirect `/BS`/`/W`, Fill's own shallow copy before `copyCost`, and cases K, M and N.

## Owner questions

See `proposal.md` "Open decisions and owner questions touched": three new questions, each with its default (damaged drawings judged one by one; the copy bound in the job; the added requests and the slower measuring of very many drawings). None blocks the build.

## As built

### Task 0.2: the two moves

- **Moved**: `src/engines/decode.ts` holds the decoder (`decodeContent`, `decodesContent`, `stepsOf`, `stepOf`, the five steps, the predictor step, `Output`, `maxContentBytes`, `maxSteps`, `DecodedContent`, `Spend`, `Resolve`). `content.ts` re-exports them, so no caller's import changed. One departure: the reader's name and string reading in `content.ts` also uses the decoder's `hexValue`, so `decode.ts` exports it and `content.ts` imports it rather than keeping a second copy. `copyUnitsOf`, `copyWeigher(cap, longestNumber)` and `drFontCopies(resources, indirect, resolve, weigh)` are in `fields.ts`; Flatten PDF's step 3b calls them. No test changed (the re-exports keep every import line).
- **Byte for byte**: a scratch harness (not committed, in the scratch folder `move/`) ran Grayscale PDF, Repair PDF, Extract images and Flatten PDF (read, then the job with any password) and Fill a form (read, then the first field that can be filled answered) on all 33 fixtures and the five real forms, with `Date.now` fixed, before and after. All 228 lines were identical: every read outcome and every output's sha-256, the trailer `/ID` included. Flatten PDF's smallest passing `drawingCopies` bound was the same before and after: `fill-kinds.pdf` 165, IRS 1040 9, SF 2809 459, every other file 0 (the five that qpdf cannot open give no count).
- **`check:worker`**: the new rule "decode.ts never imports content.ts" passes, and fails on a scratch `import type { Read } from './content'` added to `decode.ts` ("src/engines/decode.ts imports the content reader (./content); the decoder must never bring content.ts with it."), which was not committed.
- **Built files**: the same 64 files, and no `decode-*.js`. With `content.ts` its only importer, the bundler inlines `decode.ts` into `content-*.js`, so it splits out only in task 2, when `fields.ts` imports it. Gzip sizes against `main` (same build machine): `fields-*.js` 4,093 → 4,359 B (+266, the weigher), `flatten-pdf-*.js` 6,788 → 6,581 B (−207), `content-*.js` 7,161 → 7,157 B. Every other file changed by −4 to +7 B, which is the chunk hashes named inside them. "Most fetched after a pick" is 2,104.3 KB (50 files), against 2,104.2 KB recorded on `main`. Page weights are unchanged.
- **Checks**: lint, type check (0 errors) and `npm run spec` (34 passed) pass. The touched unit files all pass, run one at a time with `--maxWorkers=2`: `content` 298, `content-decode` 104, `content-generated` 4, `content-box` 14, `fields` 20, `flatten-pdf` 36, `flatten-stage2` 55, `fill-pdf-form` 53, `grayscale-pdf` 120, `repair-pdf` 33, `repair-hostile` 44, `rebuild` 30, `extract-images` 29, `extract-images-fixtures` 17, `extract-images-hostile` 17, `extract-images-text` 5, `multilingual` 24, `engine-loads` 3. The build, `weigh`, `check:worker`, `check:csp` and `check:seo` pass. The e2e specs of the five tools (`grayscale-pdf`, `repair-pdf`, `fill-pdf-form`, `extract-images`, `flatten-pdf`, phone and desktop) gave 183 passed. They ran against a build with `SITE_ORIGIN=http://localhost:4391`, served on port 4391 through a scratch copy of the Playwright config that was not committed, so port 4321 was left alone.

### Tasks 1 to 7: the build

**Failing first (tasks 1.1 to 1.6), run on 3d0fb90 before any engine change.** The writers `drawingBombForm`, `edgeDrawingsForm` and `predictorForm` are in `tests/unit/flatten-files.ts`, re-exported from both helpers. The bomb is packed a MiB at a time with fflate's streaming zlib (1 GiB in about 7 s, cached per size, never whole in memory). Every crafted file passes `qpdf --check`, and the huge-row file is 1,123 bytes. Results on 3d0fb90:
- `fields.test.ts`, 7 failing:
  - `--decode-level=generalized` was used;
  - the 256 MiB bomb was unpacked by qpdf;
  - the edge set gave `'over'` (raw deflate failed the whole call);
  - a lying `/Length` was read;
  - the stated-sum and bad-`/Length` cases made a call;
  - the huge-row drawing gave `'over'`.
  
  The fixture table test and the open-in-qpdf test passed, as expected. `field-drawings-expected.json` holds 69 drawings recorded with 3d0fb90's reader.
- `fill-pdf-form.test.ts`, 6 failing:
  - the four many-boxes shapes and the one-box 50,000-entry list drew with qpdf, taking 13.5 to 33.2 s, with one exit 2;
  - the edge form left every field.
- `flatten-stage2.test.ts`, 3 failing: the plan did not ask to measure predictor drawings, and the huge-row file planned to flatten.
- `field-drawing-memory.test.ts`, 4 failing:
  - Fill a form's read grew 1,071 MB on the bomb and 2,073 MB on the huge rows;
  - Flatten PDF read 'ready' on the huge rows.

The memory tests rely on Vitest running each test file in its own process. `maxRSS` is a high-water mark, so a case over the bound either raises the peak itself or follows a case that already failed.

**As built, Node, each case in its own process** (scratch `build2/measure.txt`):

| Case | 3d0fb90 | Now |
| --- | --- | --- |
| Fill a form, 1 GiB bomb, read | 1.94 s, 1,164 MB | 221 ms, +43 MB |
| Fill a form, 1 GiB bomb, job | 3.45 s, 1,239 MB | 254 ms, +47 MB in all |
| Fill a form, huge rows | read 1.64 GB, read and job 2.55 GB (security) | read 54 ms, job 68 ms, +16 MB |
| Flatten PDF, bomb asked to be drawn | read 1.79 s, 1,160 MB | read 209 ms, job refused in 203 ms, +45 MB |
| Flatten PDF, huge rows | job 1.92 GB, then exit 2 (security) | turned away at read in 66 ms, job refused in 40 ms, +13 MB |

**Chromium** (scratch `build2/chromium-mem.mjs`): the RSS of the whole browser process tree, sampled every 200 ms, over its level after the page loaded, at 1280px. These figures include PDF.js's capped thumbnail.

| Case | 3d0fb90 | Now |
| --- | --- | --- |
| Fill a form, bomb, read then filled | +1,244 MB (read 2.4 s, job 2.4 s) | +191 MB (0.86 s, 0.86 s) |
| Fill a form, huge rows, read then filled | +1,554 MB | +68 MB |
| Flatten PDF, bomb asked to be drawn | +1,085 MB, turned away | +185 MB, turned away |
| Flatten PDF, huge rows | read as ready, job failed at +1,856 MB | turned away at read, +54 MB |

**Task 2.7.** Flatten PDF measuring 80,000 drawings (`drawnFieldsForm(80,000, false, 1000, 20,000)`) took 6,382 and 6,649 ms over two runs, with `judgeFile` at 8.6 to 8.8 s and maxRSS 937 to 981 MB. On 3d0fb90 the same took 4,424 ms at 866 MB. This is under the 10 s stop, and the existing "Many field drawings measured" test passes.

**Task 3.2: copy counts.** On the fixtures and the five real forms the count is 0, with every field that can be filled changed: none of their boxes qpdf draws takes its font only from `/DR`, as measured at the proposal with the same charge. The identity run below also shows every output unchanged. `sharedFontForm(2000, 20)` counts 78,000: each box charges 44 units (the resources 3, the font 41), less 5. That is within the bound, so the file is filled.

**Task 3.3: the bound.** The bound stays at 80,000. Measured in Node, each in its own process, every field answered:

| Shape | Units | Read | Job | maxRSS |
| --- | --- | --- | --- | --- |
| Ordinary 2,000-box form (`own`, no copy) | 0 | 0.90 s | 1.45 s | 279 MB |
| 2 boxes × 20,000 entries | ~79,990 | 0.25 s | 0.71 s | 172 MB |
| 200 × 200 | ~79,200 | 0.17 s | 0.58 s | 200 MB |
| 2,000 × 20 | 78,000 | 0.72 s | 1.76 s | 268 MB |
| A 1.27 MB name in the shared list, 2 boxes | ~79,370 | 0.31 s | 0.75 s | 174 MB |
| Twelve 100,000-digit numbers in the list, 2 boxes | ~75,000 | 0.19 s | 0.35 s | 180 MB |

A 1,000,000-digit integer, as planned, is read by qpdf as damaged (on 3d0fb90 too), so twelve 100,000-digit reals were measured instead. Past the bound, 1,000 × 30,000 stops in 0.69 s at 235 MB (it was 14.9 s and 1.39 GB), and 2,000 × 100,000 stops in 1.74 s at 265 MB (it was 32 s and 2.24 GB). Every shape stays within 100 MB of the ordinary form.

The costliest at the bound, 2,000 × 20, takes 1.76 s, which is 6.2 s at desktop × 3.5. Only 0.31 s of that is beyond the ordinary 2,000-box form, which itself takes 1.45 s (5.1 s at × 3.5). Copies cost about 1.1 s at the phone estimate. The rest is qpdf drawing 2,000 boxes, which no bound in this change reaches. This is recorded beside `add-fill-pdf-form` question (4) (the bounds), not as a new question.

**Task 4.1: byte for byte.** The task 0.2 harness ran again on all 33 fixtures and the five real forms, with `Date.now` fixed. It covers Grayscale PDF, Repair PDF, Extract images and Flatten PDF (read and job) and Fill a form (read, first field answered), plus Flatten's copy counts. All 228 lines are identical to 3d0fb90's, the trailer `/ID` included. The reader comparison table (`field-drawings-expected.json`) also holds. Task 4.2: the existing fixture loops and instance-count tests pass (Fill 5 / 7 / 4).

**Task 2.3: `check:worker`.** On the build, the decoder sits in `decode-CZAkyW8i.js` alone. Flatten PDF's built imports reach it and do not reach `content-*.js`. The rules pass, and each failed on a scratch change that was not committed:
- `fields.ts` importing `./content`;
- `decode.ts` importing `./qpdf-json` at run time;
- the decoder's marker added to `flatten-pdf-*.js`, which reports two holders, the wrong name and an engine file holding it;
- `content-*.js` imported from `flatten-pdf-*.js`, which reports that it reaches the tokenizer's file;
- the marker added to the worker file, which `lateSources` and the single-file rule report.

`scripts/page-weight.mjs` names `decode` in `loadedLater`, and its `fflate` and `zlib` lines now name the new fetches.

**Task 2.6: built files.** The build has 65 files, against 64 on 3d0fb90. Gzip -9 sizes against 3d0fb90:

| File | 3d0fb90 | Now | Change |
| --- | --- | --- | --- |
| `decode-*.js` | — | 2,764 B | new (estimated 3.3 KB) |
| `content-*.js` | 7,157 B | 4,755 B | −2,402 B (estimated 4.8 KB) |
| `fields-*.js` | 4,359 B | 4,714 B | +355 B |
| `fill-pdf-form-*.js` | 12,622 B | 12,781 B | +159 B |
| `flatten-pdf-*.js` | 6,581 B | 6,636 B | +55 B |

The split's overhead is 358 B. `extract-images`, `grayscale-pdf` and `repair-pdf` grow by +16 to +17 B (import names). Every page weight is the same within 0.1 KB. "Most fetched after a pick" (`weigh` counts every file loaded late) is 2,105.2 KB over 51 files, against 2,104.3 KB over 50. Per page, see "Page budget, WebAssembly and requests".

**Departures from the plan, each found in the build:**
1. **The JSON file's cap gives each dictionary room** (design decision 1). Capped at the stated sizes alone, as planned, qpdf's file had no room for a drawing's dictionary, which qpdf writes beside its data. The existing test "copies one shared drawing's direct resources of 1,000,000 fonts once for 1,000 boxes" then found its field left, where 3d0fb90 filled it. `dictionaryRoom` was first twice the dictionary's two-space-indented JSON plus 12 a line (7.58 MB for a qpdf file of 3.59 MB at 100,000 direct fonts, 67.8 KB for 33.4 KB at 60 levels). Stage 2's code review found that this counted UTF-16 units and numbers as JS reprints them, while qpdf writes UTF-8 and each number as the file wrote it: on 47ef644 a `/Name` of 6,000 Chinese characters (UTF-16BE) or a 20,000-digit `/X` gave `'over'`, where 3d0fb90 read both. Both failed in the test on 47ef644. Now `dictionaryRoom(dict, longestNumber)` walks the dictionary iteratively and counts the same indented layout in UTF-8 bytes (control characters as six-byte escapes), each number at the read's longest (both tools read with `numbers: true`), plus 12 a line, twice over. The test reads all four shapes and checks the room against what qpdf really writes for that stream: never less, and under 2.5 times (with every other number counted as the longest).
2. **A drawing with no filter is read as its data**, unless it has `/F`, `/FFilter`, `/FDecodeParms`, `/DP` or `/DecodeParms`. The shared decoder reports a stream with no filter as not decoded (its spec). The plain copy packs every such drawing as Flate, so no fixture or real form meets this case.
3. **`fflate` is asked for only when a drawing must be unpacked.** The worker loads it for both tools by `loads`, so the requests do not change. Tests whose tools held only qpdf are given fflate. Test stubs in `flatten-stage2.test.ts` and `fill-pdf-form.test.ts` now spread the shared tools, and `recordingTools` and `fflateTool` are in `stamp-helpers.ts`.
4. **One existing expectation changed.** The reading test fed a lone ASCIIHex stream that never reaches the reads, because the plain copy packs it as Flate. qpdf unpacked it before; the shared decoder does not take it, so it is now not read.
5. **Task 3.3's pass condition failed as written** (stage 2, program manager). "The costliest stays under 5 s at desktop × 3.5": 2,000 × 20 takes 1.76 s, 6.2 s at × 3.5. The ordinary 2,000-box form with no copies takes 1.45 s, 5.1 s at × 3.5, so no copy bound can meet that rule. What was judged instead, and is now the rule in decision 6 and task 3.3: the copies' share beyond the ordinary form (0.31 s, about 1.1 s at × 3.5) and the 100 MB rule. The bound stays 80,000. A follow-up line for Fill a form question (4) is in tasks.md.
6. **The unfiltered refusal path is tested** (stage 2, code review suggestion): a drawing with no filter carrying `/F`, `/DP` or `/DecodeParms` is not read, and one with none of them is read as its data.

**Tasks 6.1 to 6.4: end-to-end.** The build used `SITE_ORIGIN=http://localhost:4391` and was served on port 4391 through a scratch copy of the Playwright config that was not committed, so port 4321 was left alone.
- **Full run** (`playwright test --trace off`, every project, nothing else building): 1,319 passed, 5 failed and 20 did not run, in 29.1 min.
  - Four failures are `sign-pdf.spec.ts:1064` and `:1111` at both widths. That spec hard-codes `localhost:4321` (lines 1013 and 1045, recorded in `CLAUDE.md` entries 42 and 43), so it cannot pass on another port. This change does not touch it.
  - The fifth is `uniform-requests.spec.ts` `/fill-pdf-form`: the new 1 GiB bomb row waited for a thumbnail. PDF.js's cap refuses that page, as for the cap's own rows, so the row now carries `noThumbnail`.
  - The 20 that did not run are the `performance` project, which depends on the others passing.
- **Rerun:** `uniform-requests.spec.ts` for `/fill-pdf-form`, `/flatten-pdf`, `/grayscale-pdf`, `/repair-pdf` and `/extract-images-from-pdf` gave 5 passed. The `performance` project with `--no-deps` gave 20 passed.
- The new cases passed in the full run: Fill a form's bomb case, Flatten PDF's two turned-away cases at 360px and 1280px, and the required and forbidden file lists of the five tools. The no-upload tests of both tools passed unchanged.
- The Privacy draft's Fill a form paragraph (line 208 on 3d0fb90) still holds: a job stopped by the copy bound starts four qpdf instances, as `fill-pdf-form.test.ts` checks, which is the "turned away before the new file was written" case it names. No words on any page changed; no screenshots.

**Task 7.1: checks** (left unticked: its end-to-end item is completed by CI's full run on port 4321, which includes `sign-pdf.spec.ts` and the `performance` project with its dependencies). These all pass:
- lint;
- the type check (0 errors);
- `npm run spec` (34 passed);
- the build with `weigh`, `check:worker`, `check:csp` and `check:seo`;
- every unit file, run one at a time with `--maxWorkers=2`: 110 files, 3,774 tests, none skipped;
- the end-to-end runs above.

### Stage 2 fixes

These are on top of 47ef644. The code review and the program manager asked for changes; privacy, the architect and security approved with suggestions.

- **`dictionaryRoom` counts what qpdf writes** (code review, must fix; departure 1). It counts UTF-8 bytes and every number at the read's longest; both readers take `longestNumber` from the read.
  - The test failed on 47ef644 for the 6,000-character Chinese name and for the 20,000-digit number (each returned `'over'`), and passes now.
  - It checks all four shapes against qpdf's own file for that stream: the room is never less, and under 2.5 times.
- **Departure 2's refusal path is tested.** An unfiltered stream with `/F`, `/DP` or `/DecodeParms` is not read. This test passed on 47ef644 too; it adds coverage, not a fix.
- **Flatten keeps sizes only** (architect). The reads hand each drawing to a callback, `readDrawings` keeps the bytes and `measureDrawings` keeps the lengths. That is design decision 5's "only sizes".
- **Documents** (program manager):
  - Decision 5's cap formula is corrected.
  - Departure 5 records task 3.3's failed pass condition; decision 6 and task 3.3 now say what was judged.
  - The as-built 6.4 to 6.6 s replaces the prototype's 6.8 s.
  - Task 7.1 is left unticked until CI's full run on port 4321.
  - The Fill a form (4) line is added under "Workflow follow-up".
- **Privacy draft comment** (privacy): the copy-bound test block is named in the comment at `src/pages/privacy.astro` line 205. The comment is not emitted: the built page does not hold it, and `/privacy` weighs the same 7.0 KB.
- **Security, recorded only:** the one-item filter array with predictor parameters is added to the `plainCopy` follow-up under "Found, not changed".
- **Checks:**
  - The 228 identity lines (both tools and the three content-reader tools, on every fixture and the five real forms, `Date.now` fixed) are again identical to 3d0fb90's.
  - The touched unit files pass, run one at a time with `--maxWorkers=2`: `fields` 31, `field-drawing-memory` 4, `fill-pdf-form` 61, `flatten-pdf` 36, `flatten-stage2` 58, `privacy-page` 36 and `engine-loads` 3.
  - Lint, the type check (0 errors), `npm run spec` (34) and the build with `weigh`, `check:worker`, `check:csp` and `check:seo` pass.
- **Sizes:**
  - `fields-*.js` grows from 4,714 B to 4,950 B (+236 B, the layout walk).
  - `fill-pdf-form-*.js` is 12,785 B (+4 B) and `flatten-pdf-*.js` 6,641 B (+5 B).
  - "Most fetched after a pick" is 2,105.5 KB, and page weights are unchanged.
  - Fill a form now fetches 7,393 B more after a pick than on 3d0fb90, and Flatten PDF 11,913 B more.
- **End-to-end:** `fill-pdf-form.spec.ts`, `flatten-pdf.spec.ts` and `uniform-requests.spec.ts` (phone and desktop) gave 120 passed in 12.1 min. They ran against a build with `SITE_ORIGIN=http://localhost:4391` on port 4391, using a scratch Playwright config that was not committed.
