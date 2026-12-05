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
| `plainCopy` of the bomb | 37 ms, 141 MB (a Flate stream is copied as it is) | unchanged |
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
- Fill a form counts qpdf's per-box copies of a shared font list or resources before its drawing call, with Flatten PDF's units and rules.
- The same read outcomes and the same output bytes on every fixture and the five real forms, in both tools. The same qpdf instance counts.

**Non-Goals:**

- No change to which drawings are read or measured. Flatten still measures only when its guess passes the text work, and Fill reads the drawings `survey` names.
- No change to qpdf's own drawing or flattening, to `qpdf --check`, or to any other tool's reads.
- No change to which fields are listed, or to how a box is drawn (proposal "Out of scope").

## Decisions

### 1. One qpdf, one call, raw data inline, capped as today

`readDrawings` and `measureDrawings` keep their one fresh qpdf per call (also started when there is nothing to read) and their one call naming every id through an argument file. The call asks for `--decode-level=none --json-stream-data=inline` into the same capped file, with the same cap, now applied to the raw data as base64. The data is turned from base64 into bytes one drawing at a time, then unpacked (decision 2) and let go, except for the bytes Fill keeps.

- *Alternative: raw data to files* (`--json-stream-data=file`, as `readRawStreams` does): measured slower on many small drawings (8.3–8.6 s against 6.8–7.1 s at 80,000), as qpdf writes and we read one file per drawing.
- *Alternative: `readRawStreams` with `rawBatches`*: the instance count would follow the drawings' sizes and count. Both tools promise one qpdf to read the drawings whatever the file (`add-flatten-pdf` question 10, `add-fill-pdf-form` decision 10).
- *Alternative: keep qpdf unpacking, with a capped data file*: measured, qpdf unpacks into memory first (1.16 GB, then `std::bad_alloc`).
- The cap now bounds raw data. Raw data past it is `'over'`, as unpacked data past the budget is today. Only crafted Flate (blocks that make no output) unpacks to less than its raw size, so ordinary files read as before (Risks).

### 2. The shared strict decoder, moved into `src/engines/decode.ts`

Each drawing is unpacked by `decodeContent(raw, dict, resolve, Inflate, spend)`. The dictionary and `resolve` come from the plan's own read (`resolverFor(read)`, so the readers take the `Resolver` they are given), and `spend` counts against the budget across the call. It gives `decoded` (the bytes, or for Flatten their length), `not-decoded` (Fill `undefined`, Flatten `'over'`), or `too-large`, or the budget passed (`'over'` for both).

- *Why this decoder*: it is the site's tested strict decoder. It undoes PNG and TIFF predictors exactly as qpdf does (measured, `/Predictor 12` the same bytes), so Flatten's measured sizes and Fill's copied drawings stay byte for byte. Its refusals are each a case where readers can disagree (entry 31).
- *Alternative: inflate only, with `zlib.ts`*: no predictor support, so a predictor drawing would differ from qpdf. Its size would be off by one byte a row, and its copied bytes would be wrong.
- *The move* (task 0.1, its own pull request): `decodeContent`, `decodesContent`, `stepsOf`, the step functions, `Output`, `maxContentBytes`, `maxSteps`, `DecodedContent`, `Spend` and the decoder's `Resolve` move into `decode.ts`. `content.ts` imports them and re-exports what it exported, so Grayscale PDF's, Repair PDF's and Fill a form's imports and outputs are unchanged. `PageTooLarge` and the tokenizer stay. With one importer, `decode.ts` is inlined into `content-*.js`, so the built files are unchanged in task 0.1. When `fields.ts` imports it in task 2, it splits out as `decode-*.js`.
- *Alternative: Flatten imports `content.ts`*: the check:worker rule exists so Flatten does not fetch the tokenizer (7,161 B gzip, `content-*.js` today). The move costs Grayscale, Repair and Fill one more request beside a smaller `content-*.js`, and saves Flatten about 4 KB. Measured at build (task 2.6).
- `check:worker`: `fields.ts` still never imports `content.ts` and may import `decode.ts`. `decode.ts` imports neither `content.ts` nor `qpdf-json.ts` values beyond types.

### 3. Each drawing judged by itself

With qpdf no longer unpacking, one bad drawing no longer fails the call. For Fill a form a drawing that is not read leaves its own field (`cannot-check`, as now). For Flatten PDF any drawing not read is `'over'`, as now, so the file is turned away. The four shapes where the result differs are in "Measurements". Each is damaged or crafted, and none is in the fixtures or real forms. Owner question 1 asks whether to accept them. Matching qpdf on a Flate stream that ends early would mean keeping a partly unpacked drawing (the decoder's `inflateReadable` gives what fflate made, which is not qpdf's 53 bytes), so it would not be byte-identical either. The decoder's "any doubt" rule is kept.

### 4. `fflate` for both tools, by tool

`loads` becomes `{ read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] }` for both tools, because both reads and both jobs make the call. `fields.ts` gets `Inflate` through a private `need(tools, 'fflate')`, following the eight private copies already there (moving `need` is a shared change of its own). Every pick on `/fill-pdf-form` and `/flatten-pdf` now fetches `fflate-*.js` and `zlib-*.js`, and `decode-*.js` on Flatten. No request depends on the file. `uniform-requests.spec.ts`, the e2e forbidden lists (both tools forbid `/fflate-/` today; Flatten forbids `/content-/` and must also stay free of it), `engine-loads` and the `LICENSES.md` line for `fflate` change with it.

### 5. Budgets and what is held

- Fill: the budget is `limits.textWork` (32 MiB), as now. `spend` counts every unpacked byte, with the 64 MiB step cap as a backstop. The bytes kept are at most the budget. The raw JSON is at most `ceil(32 MiB × 4 / 3) + 1,024 × ids + 4,096`, as the unpacked JSON was. Each drawing's raw bytes are made from base64, unpacked and dropped in turn.
- Flatten: the same, keeping only sizes. The same budget, and the same `'over'` when it is passed.
- `ids` are bounded as now: Fill by its 100,000 box entries, Flatten by `limits.total` (100,000).

### 6. Fill a form counts qpdf's copies, with Flatten's weigher

- **Moved, with no change in behaviour**: Flatten's `unitsOf`, `leafUnits` and `weightOf` (iterative, memoised by object, cut past a cap, numbers at the file's longest) become `copyWeigher(cap, longestNumber)` in `fields.ts`. The `/DR`-font drawing charge becomes `drFontCopies(resourcesRaw, resolve, weigh)` (an indirect `/Resources` copied, plus its `/Font` copied when indirect, or 1 when missing or `null`). Flatten step 3b calls both and stays byte for byte (task 3.1 checks its counts and every fixture).
- **Fill a form**: `survey` keeps, on each `WidgetPlan` qpdf will draw, whether its font came only from `/AcroForm /DR` (`fromDr`, already worked out by `fontPlace` in `judgeText` and kept today only for the boxes Fill draws itself). `changesFor` charges `drFontCopies(…) − 5` (Flatten's `copyAllowance`), at least 0, for each changed widget added to `redrawn` whose font is `fromDr` and which has a drawing. It does this before anything is written, against `limits.drawingCopies`, and throws `OutputLimit` past it, as the text work does (owner question 2: in the job, on the answers given). Widgets with no drawing are not charged, because qpdf starts their drawing with its own direct resources. Measured: the same 1,000 × 30,000 file with the field font in the shared list costs nothing (1.4 s, 217 MB).
- **Reading numbers**: Fill's `readPages` call gains `numbers: true`, so numbers weigh as the file's longest (Flatten's rule). `plain-*.js` already holds it.
- **The bound**: starts at Flatten's 80,000. Task 3.4 sets it by Flatten's rule: the costliest shape at the bound takes under 5 s at the phone estimate (desktop × 3.5) and stays within 100 MB of the ordinary 2,000-field form in Node. Every fixture and real form counts 0, so any bound in the measured range keeps them. Measured: about 80,000 units cost 0.5 to 2 s over 2 to 2,000 boxes. About 800,000 units cost 3.3 to 4.9 s, which is over the phone rule.

### 7. Proof: failing first, then byte for byte

- Failing tests first, each on the current code (task 1): the bomb reads (Fill read and job peaks and times in a child process, Flatten read), the reader never calling qpdf with `--decode-level=generalized` (a counting qpdf), each differing shape of "Measurements", raw data past the cap, and the copy-count files of "Measurements" stopping before qpdf's drawing call (a counting qpdf sees no `--generate-appearances` call).
- Byte for byte, the method of `fix-flatten-font-lookup` task 4.1: both tools on every fixture and on the IRS 1040, W-9, W-4, 8822 and SF 2809, on head fa220c8 and after, with `Date.now` fixed. The comparison covers every read outcome (Fill: the whole outcome with fields and reasons) and every output's sha-256 including the trailer `/ID` (Fill: the first field that can be filled answered; Flatten: the job). Task 0.1 compares Grayscale PDF, Repair PDF and Fill a form the same way.

### Rules for the code

1 and 5 to 6: unchanged. 2: engines stay pure (fields.ts reads only through `tools`). 3: everything runs in the tool worker. 4: `fflate` and the decoder load after a pick, chosen by tool. No departure.

### Page budget, WebAssembly and requests

Nothing changes before a pick, so page weights are unchanged. WebAssembly is fetched at the pick, as now. After a pick, `/fill-pdf-form` gains `fflate-*.js` (6,283 B gzip) and `zlib-*.js` (2,217 B). `/flatten-pdf` gains those and `decode-*.js` (estimated at about 3 KB from its share of `content.ts`, measured at build). Grayscale PDF, Repair PDF and Fill a form fetch `decode-*.js` beside a smaller `content-*.js`. Task 2.6 records "most fetched after a pick" (2,104.2 KB today) and every chunk's size. The qpdf instance counts are unchanged in both tools (5 at read for Fill, 7 or 4 in a job; Flatten as in its spec).

## Threats considered

- **A drawing that unpacks to a bomb**: stopped by `spend` at the budget. The decoder's 64 MiB step cap is a backstop. qpdf never unpacks it.
- **Many drawings, many tiny bombs**: one budget across the call. 100,000 ids at most, unpacked one at a time. Time is linear in the ids (measured 2.6 s of unpacking at 80,000).
- **Raw data larger than the budget, or a huge JSON**: the capped file refuses it (`'over'`). Nothing past the cap is ever held.
- **Hostile filters and parameters**: the decoder's set only. Predictor rows over 1 MiB, bad codes and the `/F`, `/DP` keys are each not read. Indirect `/Filter` and `/DecodeParms` are resolved through the plan's read.
- **qpdf's per-box copies in Fill a form**: counted before qpdf is called (decision 6), memoised per object, cut past the cap, so the count itself is linear.
- **Hostile file names**: no file name reaches any of this. Errors stay fixed sentences.
- **No request** carries file contents, names, field text, answers or passwords. The added requests are site files chosen by tool.

## Risks / Trade-offs

- [Crafted Flate that unpacks to less than its raw size is now `'over'` once its raw data passes the cap] → only padding of empty blocks does this. It is turned away or left, the safe direction, and is named in the Fill spec scenario "Raw drawing data past the text work".
- [Damaged drawings are judged differently (decision 3)] → owner question 1. The safe direction, except that one bad drawing no longer leaves every field in Fill a form. That field is still left, and qpdf never touches it (it is set aside).
- [Flatten measuring very many drawings is slower] → 4.4 s becomes 6.8 s at 80,000 drawings. This is still "well under a minute" (Flatten's spec). The build may tune the base64 step (task 2.7 records the figure).
- [More fetched after a pick] → owner question 3. About 8.5 KB on Fill a form and about 11.5 KB on Flatten PDF.
- [The copy bound turns away a genuine form] → none of the 38 files counts anything. A genuine form would need many changed boxes whose drawings name a large shared font list without the field's font. The sentence is the shared output-limit one.

## Migration Plan

None: rebuild and redeploy. Rollback is reverting the pull request. Files already downloaded are unaffected.

## Found, not changed

- `qpdf --check` does not unpack a field drawing (measured), so it is not this change's subject. Its reading of page drawings stays the shared item of entry 34.
- Out of scope, as the proposal says: direct widget dictionaries in Fill a form's `/Annots`, `insetOf` and an indirect `/BS`/`/W`, Fill's own shallow copy before `copyCost`, and cases K, M and N.

## Owner questions

See `proposal.md` "Open decisions and owner questions touched": three new questions, each with its default (damaged drawings judged one by one; the copy bound in the job; the added requests and the slower measuring of very many drawings). None blocks the build.
