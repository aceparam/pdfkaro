# Design

## Context

Built on `main` as it stands after `add-thumbnail-cap` (PR #59, `CLAUDE.md` entry 48). See `proposal.md` for why.

Where the two form tools find a field's font today:

- **Flatten PDF** (`plan` in `src/engines/tools/flatten-pdf.ts`, step 3, `judge`): only for a text or choice widget qpdf will draw (the file asks readers to draw its fields, or step 2 found a value with no drawing and the engine sets `/NeedAppearances`). It reads `dr = /AcroForm /DR` and `fonts = dr /Font` once per plan, then calls `fontDraws(fonts, font, strings, resolve)` (`fields.ts`), which takes `fonts['/' + font]`. The widget's own `/AP /N` drawing is resolved a few lines earlier (`streamDict(normal)`, for its drawing work) but its `/Resources` are never read for the font.
- **Fill a form** (`survey` in `src/engines/tools/fill-pdf-form.ts`): for every text and drop-down widget, `fieldFont(font, drawingDict, acroForm, resolve)` (`fields.ts`) reads the drawing's `/Resources /Font` and then `/AcroForm /DR /Font`; for a box this tool draws itself, `fontPlace` (a copy in `fill-pdf-form.ts`, kept equal to `fieldFont` by a test) gives the same font with the value as written and whether it came from `/DR`, for copying into the new drawing's resources.

So the two lookups differ in exactly two ways:

1. **Flatten never reads the widget's own drawing's font list.** This is the difference the change is named for.
2. **Both shared lookups fall through to `/DR` when the drawing's font list holds the name with a value that is not a dictionary** (`fromResources` returns `undefined` for anything `resolve` does not turn into a dictionary). qpdf does not: it takes any entry that is there.

Everything else matches qpdf in where the font is looked for (measured below, cases G to O): a drawing whose `/Resources` is missing or not a dictionary, whose `/Font` is missing or not a dictionary, or whose `/Font` lacks the name, is looked up in `/DR` by both; a field's or widget's own `/DR` is ignored by both; a widget with no drawing uses `/DR` in both (qpdf makes a new drawing whose resources hold no font). Where the lookup lands is the same; what qpdf then writes is not always usable: in K, M and N it adds no font resource (owner question 2).

### Measurements

qpdf as the browser has it (`@neslinesli93/qpdf-wasm`, through `makeQpdf`), `qpdf in.pdf --flatten-annotations=print --generate-appearances --qdf --object-streams=disable -- out.pdf`, on one-page forms written by hand: the form asks readers to draw its fields, one text widget `/DA (/Helv 12 Tf 0 g)` with a drawing `/Tx BMC EMC`. "Today" is `planOf` on this branch; text read back with PDF.js (`texts`).

| Case | `/AcroForm /DR /Helv` | Drawing's `/Resources /Font /Helv` | Value | qpdf drew with | Flatten today |
| --- | --- | --- | --- | --- | --- |
| A | none | Helvetica, WinAnsi | `Zoë`; `it's` | the drawing's Helvetica, WinAnsi bytes `<5a6feb>` for `Zoë` | turned away (`widget`), both values |
| B | Helvetica, WinAnsi | Symbol | `abc` | Symbol: PDF.js reads `αβχ` | flattened, `αβχ` |
| C | Helvetica, WinAnsi | Helvetica, no encoding | `it's` | that Helvetica: PDF.js reads `it’s` | flattened, `it’s` |
| D | Helvetica, WinAnsi | Helvetica, Mac Roman | `Zoë` (UTF-16) | the drawing's, Mac Roman byte `\221` | to be recorded in task 2.2 |
| E | Helvetica, WinAnsi | the number `5` | `abc` | `/Helv 5` kept: no font | flattened |
| F | Helvetica, WinAnsi | a reference to a stream | `abc` | the stream: no font | flattened |
| G | Helvetica, WinAnsi | `null` | `Zoë` | `/DR`'s Helvetica, WinAnsi bytes | (same both ways) |
| H | Helvetica, WinAnsi | a reference to a missing object | `Zoë` | `/DR`'s Helvetica | (same both ways) |
| I | Helvetica, WinAnsi; field's own `/DR` Symbol, no drawing | — | `abc` | `/AcroForm /DR`'s Helvetica | (same both ways) |
| J | Helvetica, WinAnsi; widget's own `/DR` Symbol, no drawing | — | `abc` | `/AcroForm /DR`'s Helvetica | (same both ways) |
| K | Helvetica, WinAnsi | drawing with no `/Resources` | `abc` | `/Helv`, with **no** font resource in the new file | flattened (owner question 2) |
| L | Helvetica, WinAnsi | `/Resources` with no `/Font` | `abc` | `/DR`'s Helvetica, copied into a new `/Font` | (same both ways) |
| M | Helvetica, WinAnsi | `/Font` the number `5` | `abc` | `/Helv` with **no** font resource (`/Font 5` kept; qpdf exit 3) | flattened (owner question 2) |
| N | Helvetica, WinAnsi | `/Resources` the number `5` | `abc` | `/Helv` with **no** font resource | flattened (owner question 2) |
| O | Helvetica, WinAnsi | `/Font` holding only `/G` (Symbol) | `abc` | `/DR`'s Helvetica, added beside `/G` | (same both ways) |

D and A's `Zoë` were written as the PDFDocEncoding string `(Zo\353)`, which Flatten turned away on both lookups for a reason other than the font (a `/DR`-only form with the same value is turned away too); task 2.2 writes them with UTF-16 values to record the font rule alone, and records qpdf's drawing of A's `it's`. qpdf's choice in A to F follows its `generateTextAppearance`: it asks the drawing's `/Resources` for the font (`getFontFromResource`, any entry that is not null), and only when that finds nothing asks `/AcroForm /DR` (`getDefaultResources`). K, M and N follow the same code: a font found in `/DR` is copied into the drawing's resources only when the drawing has a resources dictionary whose `/Font` is a dictionary or missing. Task 2.3 keeps all of A to O as a test.

### Copies qpdf makes of drawing resources

Found at stage 1 by the security review, reproduced on `main`. When qpdf flattens a widget it runs `mergeResources(/AcroForm /DR)` on the resources of the drawing it flattens; this makes each sub-dictionary of a type `/DR` also holds local to that drawing by a shallow copy, so a `/Font` shared by N drawings is copied N times; drawing the field with a `/DR` font (`generateTextAppearance`) makes `/Font` local again. Flatten PDF's plan counts the `/DR` names merged in (`nameWork`) and the page resource names, but not these copies. Round 2 of the security review added the step before it: qpdf first shallow-copies an indirect drawing `/Resources` once per widget, every top-level key, and `generateTextAppearance` copies it again when it draws with a `/DR` font (1,000 widgets sharing one indirect `/Resources` of 30,000 keys and no `/Font`: plan "flatten" in 0.4 s, job 10–10.5 s at 2.20 GB, then qpdf exit 2). The table below covers the `/Font` shape; the first survey table counts sub-dictionary entries only, over every state of a `/N` dictionary; decision 6 gives the totals with top-level keys. Stage 2 round 2 found that qpdf 12.2's `shallowCopy()` is a deep copy (it returns `copy()`, which copies every direct descendant and stops only at indirect objects; only `unsafeShallowCopy()` is shallow), so every copy above takes the whole direct subtree, and that qpdf also copies every page's indirect or inherited `/Resources` onto the page (`getAttribute("/Resources", true)`); decision 6 counts both.

| Shape (1,000 text widgets, drawings sharing one `/Font`, `/DR /Helv` WinAnsi) | Shared `/Font` entries | Job on `main` |
| --- | --- | --- |
| qpdf draws the fields (security) | 30,000 | 25.4 s, 2.21 GB, then qpdf exit 2 |
| qpdf does not draw them (security) | 30,000 | 15.0 s, 1.36 GB, then the output limit |
| the same with direct `/Resources`, or the font in the drawing's own list (security) | 30,000 | about the same (15.8 s, 1.36 GB for the second) |
| qpdf does not draw them (measured for this design) | 1,000 | 11.0 s, 362 MB peak, output 12 MB from 358 KB |
| qpdf draws them (measured for this design) | 1,000 | 11.7 s, 341 MB peak |
| either (measured for this design) | 4,000 | 2.6–4.2 s, 347–505 MB, stopped by the output limit |

So each copied entry costs on the order of 10 µs of qpdf time (1,000 × 1,000 entries, about 11 s against a plan of 0.2 s); the output limit stops some shapes, but only after qpdf has done the work and grown.

On ordinary files the copies are tiny (scratch survey over every widget's drawing, every state of a `/N` dictionary included, so an overcount):

| File | Widgets | `/DR` types | Copied entries (direct or indirect) | Indirect only | Largest one sub-dictionary |
| --- | --- | --- | --- | --- | --- |
| `fill-kinds.pdf` | 38 | `/Font` | 124 | 0 | 4 |
| `flatten-kinds.pdf` | 5 | `/Font` | 2 | 0 | 1 |
| `fill-xfa.pdf` | 1 | `/Font` | 1 | 0 | 1 |
| `flatten-cannot-draw.pdf`, `form.pdf`, `tagged.pdf` | 4, 2, 2 | `/Font` or none | 0 | 0 | 0 |
| IRS 1040 / 8822 / W-4 / W-9 | 207 / 25 / 48 / 23 | `/Font` | 76 / 3 / 5 / 8 | 0 | 1 |

### Which files change

Measured with a scratch test (not committed) running both lookups over every text and choice widget of every readable fixture and four real forms (IRS 1040, W-9, W-4, 8822, fetched from irs.gov on 5 Dec 2026; OPM's SF 2809 refused the download from this machine, task 4.2), and `planOf` on the fixtures that hold widgets:

| File | Text and choice widgets | Asks qpdf to draw | Lookups differ | Verdict changes |
| --- | --- | --- | --- | --- |
| `form.pdf` | 1 | no (and no value) | 1 (font only in the drawing) | no |
| `tagged.pdf` | 2 | no | 2 (same) | no |
| `flatten-kinds.pdf` | 2 | no | 2 (same) | no |
| `fill-kinds.pdf` | 31 | yes, by a value with no drawing (turned away, `widget`, for its Hindi value) | 0 | no |
| `fill-xfa.pdf` | 1 | no | 0 | no |
| `flatten-cannot-draw.pdf` | 4 | yes (turned away for its Hindi, Telugu, Arabic and Chinese values) | 0 | no |
| IRS 1040 / W-9 / W-4 / 8822 | 131 / 15 / 43 / 22 | no (empty values) | 0 (128, 15, 43, 22 have no drawing; the rest find the same `/DR` font) | no |
| every other fixture | 0 | — | — | no |

No widget in any of them lists its font with something that is not a font, and none has a drawing with no resources dictionary. So, in both directions, the files whose verdict changes are the crafted files of task 2: turned away before and flattened after (A); flattened before and turned away after (B, C, E, F, and D if task 2.2 records it flattened today). The change is meant to leave every fixture's output byte for byte, for both tools.

## Goals / Non-Goals

**Goals:**

- Flatten PDF judges, for every field qpdf draws, the font qpdf draws it with.
- One lookup for both form tools, written once, matching qpdf on every case in the table.
- Flatten PDF never asks qpdf to flatten a file whose drawing-resource copies pass a fixed bound, counted in time linear in the dictionaries read (decision 6).
- Every fixture and the four measured real forms: same read outcome and the same output bytes in both tools.

**Non-Goals:**

- Flatten PDF drawing centred, right-aligned, comb or several-line boxes; moving the `/Tx` editing (decision 4).
- Changing either tool's character rules (`fontDraws`/`drawable` in Flatten, `fontRule` in Fill), or what Fill a form draws.
- The drawing with no usable resources or font list (cases K, M and N; owner question 2).
- Fill a form's exposure to the same resource copies (decision 6; `fix-field-drawing-reads`).
- Page text, words, failure kinds, requests or built files.

## Decisions

### 1. One lookup, `fontPlace`, moved into `fields.ts`

`fontPlace(fontName, drawingDict, acroForm, resolver)` moves from `fill-pdf-form.ts` to `src/engines/fields.ts` unchanged in what it returns (`{ value, dict, fromDr } | undefined`), and `fieldFont` is removed. `resolver` is the object `resolverFor` returns (`{ resolve, streamDict }`), given a named type (`Resolver`) in `fields.ts`, so the two functions cannot be passed in the wrong order without a type error. In Fill a form, `survey` stores the whole result in its `fonts` map (in place of the dictionary, drawing and name it keeps now), and the drawn-box step (`judgeDrawn`) reads it from there, so each widget's font is looked up once and the drawn-box step's unreachable `if (!place) return 'left'` goes. Two functions held equal by a test is what entry 45 asked this change to end. `fontPlace` is the one kept because Fill's drawn boxes need the value as written and `fromDr`; Flatten needs only `dict`.

Alternative: keep `fieldFont` as a thin wrapper. Rejected: a second name for the same lookup is what the equality test existed to police.

### 2. An entry that is there stops the lookup

In the drawing's font list, an entry of the field's font name counts as there unless its value is `null` or a reference to an object the file lacks, matching qpdf's `hasKey` (which treats a null value, and a reference to a missing object, as absent). When it is there, it is the font: a dictionary is returned; anything else (a number, a string, an array, a stream) returns `undefined`, with no fall through to `/DR`. `resolverFor`'s `resolve` gives `undefined` for both a stream and a missing object, so `fontPlace` takes the resolver's `streamDict` too, to tell them apart; an indirect reference to a `null` object resolves to `null` and counts as absent, as qpdf's does: there means `value !== null && (resolve(value) !== undefined || streamDict(value) !== undefined)`, with `resolve(value) !== null` for an indirect null. `/DR`'s own lookup keeps its present rule (a non-dictionary there is no font either way).

Both callers already treat `undefined` as "cannot judge": Flatten turns the file away (`fontDraws` of no font is false), Fill leaves the field (`cannot-check`, "This field cannot be filled here."). No new reason, sentence or code.

Alternative: fall through to `/DR` as now. Rejected: qpdf draws with the entry, so a judged `/DR` font says nothing about what is drawn (cases E and F).

### 3. Flatten looks the font up per widget, with its drawing

In `judge`, the drawing dictionary already found for the drawing work (`dict = streamDict(normal)`, or none when the widget has no `/AP /N`) is passed to `fontPlace`; the plan-wide `dr` and `fonts` go. `dict` is declared today inside `if (normal !== undefined)`; it moves out (`let drawingDict: Dict | undefined` before that block, set inside it), so the font check stays after the block and a widget with no drawing is still checked, against `/DR`. `fontDraws` changes from `(fonts, font, strings, resolve)` to `(font: Dict | undefined, strings, resolve)`, judging the dictionary found with the same rule as today. The check stays where it is: after the strings and the drawing work, and only when some string is not empty, so a widget with nothing to draw is judged as before. The lookup is a constant number of dictionary reads per widget judged, each widget judged once (`judged` memo), so it adds no work bound; shared `/Resources` and `/Font` objects are resolved, not walked.

A widget with a non-stream `/AP /N` is already turned away before this point; a widget with no `/AP` looks in `/DR` only, as qpdf does.

### 4. The `/Tx` editing stays in Fill a form

Entry 45 said this change "must change `fontPlace` with `fieldFont` and move the `/Tx` editing into a shared file". The first is decision 1. The second (`drawingTextPart`, `drawnMode`, the part-replacing editor and the marks around a part, about 250 lines in `fill-pdf-form.ts`) is left to the change that makes Flatten PDF draw these boxes, because:

- this change needs none of it, so moving it is behaviour-free work with one importer, and a shared file with one importer is inlined into that tool's built file, so nothing would be gained until the second caller exists;
- `SPEC.md` "Build phases" 3 puts a shared piece in its own pull request before the tool that needs it. The tool that needs the `/Tx` editing is Flatten's box drawing, so the move belongs immediately before it, as that change's task 0.1 or its own no-behaviour pull request (as entries 27, 29, 33, 36 and 41 did), where its second importer and built-file split can be measured and named;
- a smaller fix is easier to prove byte for byte.

`fontPlace` moving here does serve that later change: Flatten's box drawing will copy fonts found in `/DR` the way Fill does, through the same `fromDr`.

### 5. Proof: failing first, then byte for byte

Each crafted case of the measurements table is written in a test (helpers in `tests/unit/flatten-files.ts`, so the end-to-end test can build one) and fails on the current code before the engine changes. Then every fixture is run through both tools on `main` and after, outputs compared byte for byte including the trailer `/ID`, with `Date.now` fixed as `fix-flatten-full-names` did (qpdf seeds `/ID` from the clock), and every read outcome compared.

### 6. Count the drawing-resource copies qpdf makes, per widget entry

A new step in `plan`, run with step 3 over the same widget entries, charges a new bound, `limits.drawingCopies`. Only widgets: security measured at stage 1 round 2 that qpdf merges `/DR` only into widgets' drawings (1,000 `/Square` comments whose drawings share a 30,000-entry `/Font`: 1.2 s, 224 MB, a normal output), so drawn comments are not charged and the program manager's item (a scenario if comments were counted) is moot; task 2.5 keeps a test that such comments are not charged and stay cheap.

Read from qpdf 12.2's sources (`QPDFPageDocumentHelper::flattenAnnotations` and `flattenAnnotationsForPage`, `QPDFObjectHandle::mergeResources`, `shallowCopy`, `BaseHandle::copy`, `QPDFFormFieldObjectHelper::generateTextAppearance`). `shallowCopy()` returns `copy()`: every direct dictionary, array and scalar under the value is copied, keys and bytes included, and the walk stops only at indirect objects (stage 2 round 2, F2). Every copy is therefore charged its full direct size, `weightOf`: each dictionary and array 1, each key its bytes in units of 32, each string, name and number its bytes in units of 32 (a string as at most two bytes a character; every number as the longest number in the file, below), a reference or other scalar 1. The walk is iterative, stops once past the bound and is remembered by the object walked; direct objects form a tree, so all walks together stay linear in the file.

- For every flattened widget entry, counted on every page that lists it (as `total` counts), the drawing qpdf flattens: the `/AP /N` stream, or the state named by `/AS` in a `/N` dictionary; or, for a text or choice widget that step 3 judged qpdf draws and that has no `/N` stream (no `/AP`, `/AP << >>`, or only `/D`; stage 2 code review), the drawing qpdf makes, whose resources are `<< /ProcSet [/PDF /Text] /Font << >> >>` once the field is drawn. A `/Resources` that is not a dictionary is merged with nothing (`mergeResources` returns), so it costs nothing.
- Flattening (`flattenAnnotationsForPage`): an indirect drawing `/Resources` is copied (its weight); then each `/AcroForm /DR` type, every key whatever its value (stage 2 security F1), costs its name's bytes in units of 32 (at least 1; qpdf copies the key into every resources that lack it; round 3, F5) plus: a type the resources lack, or hold as `null`, gets `/DR`'s value copied (its weight); a dictionary type both hold has its own value copied when indirect, and gets `/DR`'s entries, direct ones copied (charged as the weight of `/DR`'s value, an upper bound); an array type both hold is scanned and appended (both weights, as their items are unparsed); any other pairing copies nothing.
- Drawing the field with a `/DR` font first (`generateTextAppearance`, step 3's `fromDr`): an indirect `/Resources` is copied again, and its `/Font` copied when indirect (made, 1, when missing). This replaces the earlier rule of counting everything twice.
- Each entry's first 5 units are not counted (`copyAllowance`): the merge of an ordinary drawing qpdf makes with one `/DR` font costs exactly 5 (1 looked at plus `/DR`'s `<< /Helv ref >>`, 3, plus the `/Font` made, 1), inside the per-widget flattening cost that `limits.total` (100,000 entries) and the accepted 100 × 1,000-field worst case hold. Without it a form of 20 pages of 1,000 plain fields, or 100,000 redrawn entries, would be turned away (existing tests); a test pins that an entry under the allowance never makes room for another (stage 2 round 2, code review).
- Past `limits.drawingCopies` the plan is `{ kind: 'doubt', doubt: 'drawing-copies' }`.
- Every page's `/Resources`, when indirect or inherited, is copied onto the page as qpdf flattens (`getAttribute("/Resources", true)`, every page, measured), whatever its kind: an array or a string is copied before qpdf replaces it with `<< >>` (stage 2 round 3, code review), so the plan takes the raw value qpdf finds (the page's own key, else up `/Parent`, a `null` or missing object counting as none) and charges its weight whatever it is. qpdf climbs a page tree of any depth; the plan climbs 64 levels (`treeDepthLimit`, so the work stays at most pages × 64) and turns the file away (`page-copies`) when a page's climb is cut there with the next node an unseen dictionary (stage 2 round 4, code review). On every page with a flattened entry that makes content (a widget, or a comment with a drawing), qpdf also runs `mergeResources("<< /XObject << >> >>")` on those resources, copying their `/XObject` when it is a reference to a dictionary (round 3, both reviewers). Both copies follow one rule: the first copy of each object is in proportion to the file; each later copy of the same object is charged its weight beyond 64 units (`pageAllowance`: a page's ordinary shared resources cost qpdf no more to copy than a file holding them on every page, measured; the `/XObject` copy takes the same allowance, being the same kind of per-page copy of a page's resources) to a second bound, `limits.pageCopies`, doubt `page-copies`. The existing `resourceNames` bound still counts names on flattened pages.
- Numbers: `JSON.parse` keeps none of a long number's digits, so a reader option (`readPages(…, { numbers: true })`, `longestNumber` in `qpdf-json.ts`, used by Flatten PDF only) measures the longest number token in qpdf's JSON in one pass, and every number in a copied value is charged as that long. Ordinary files' longest number is a few characters (1 unit); a file with one very long number anywhere has every copied number charged at that length, an overcount only for such files (F3).
- The charge is made per entry and never memoised, as qpdf copies per widget; only sizes are remembered (`weights`, by object; `keyCounts`, key counts only, shared with `namesOf`, whose per-resources sums stay in `namesIn`).
- Past either bound the file is turned away at read time (`unsupported`, "<name> cannot be flattened by this tool." with the existing advice, which already names a file too large to check) and refused in the job with `refusedSentence`. No new words.

As built, the largest ordinary drawing count is 459 (SF 2809; `fill-kinds.pdf` 165, IRS 1040 9) and every fixture and real form counts 0 page copies; see "As built".

**The bound, judged at the phone estimate.** Proposed 100,000 counted entries (as built 80,000 in the deep units, and `pageCopies` 100,000; see "As built"). The cost per copied entry depends on the shape: about 0.5–1.3 µs where the output limit stops qpdf early, about 11 µs where the copies are written out in full (1,000 × 1,000 entries, 11 s). The bound is set on the costlier, fully written shape and judged at the project's phone estimate (desktop time × 3.5, the upper end of entry 30's 3.2–3.5): 100,000 × 11 µs is about 1.1 s on desktop, about 3.9 s at the phone estimate, under 5 s; 250,000 (round 1) would be about 9.6 s there. It is still about 230 times the largest ordinary count even if doubled. Task 3.4 confirms or lowers the figure: for the fully written shared-`/Font` and shared-`/Resources` shapes, drawn and not drawn, a file at exactly the bound, the job's desktop time × 3.5 must stay under 5 s and its Node maxRSS within 100 MB over the same file with one-entry lists. Recorded in "As built".

Alternative: charge it to `nameWork`. Rejected: `nameWork` is a product of entries and page resource names, with a 20,000,000 bound set for qpdf's name scanning; copied entries cost far more each (about 10 µs), so the two need different bounds.

**Fill a form.** Its qpdf call only draws (no `--flatten-annotations`, so no `/DR` merge), but drawing a changed box with a `/DR` font makes a shared indirect `/Font` local, once per changed box: entry 45's about 1.75 GB from a 1.6 MB crafted form. This step runs only in Flatten PDF, so Fill a form's exposure stays for `fix-field-drawing-reads`, recorded there; that change can charge the same count (the drawing copy alone, once per changed box) to Fill's text work, and moves the count into `fields.ts` when it does (while Flatten is its one caller it stays in `flatten-pdf.ts`).

### Rules for the code

All six hold. The registry, pages, worker and messages are untouched; the engines stay pure and run in the worker; WebAssembly is fetched at a pick as now; nothing is sent; no file goes to a server. `fields.ts` keeps its imports (no `content.ts`); no file under `src/engines/tools/` imports another (`check:worker`).

### Page budget, WebAssembly and requests

No page changes weight. `fields-*.js` (Flatten PDF and Fill a form) gains `fontPlace` and loses `fieldFont`, so it changes by about the difference between the two, likely under 100 B gzip; `fill-pdf-form-*.js` loses its copy of `fontPlace` (roughly 150 to 250 B); `flatten-pdf-*.js` gains the copy count of decision 6 and its new lookup call (a few hundred bytes). Task 6.1 records all three. No built file is added or removed. The qpdf instance count at read time (5 for both tools) and in a job (7 or 4 in each) is unchanged, so the request sets under "Requests must not depend on the file" are unchanged; the `/flatten-pdf` and `/fill-pdf-form` parts of `uniform-requests.spec.ts` run unchanged.

## Threats considered

| Threat | Handling |
| --- | --- |
| A crafted font list that loops or nests | The lookup reads at most `/AP /N` → `/Resources` → `/Font` → entry, then `/AcroForm /DR` → `/Font` → entry, each one `resolve` step; no walk, no recursion |
| Many widgets sharing one huge `/Font` dictionary | Our lookup is one `Object.hasOwn` on the shared resolved object. qpdf copies that dictionary once per flattened widget, and again when it draws with a `/DR` font, which no bound counted (stage 1 security: 1,000 widgets × 30,000 entries, 25.4 s and 2.21 GB, then exit 2). The same holds for a shared indirect `/Resources` with many top-level keys and no `/Font` (round 2: 10–10.5 s, 2.20 GB, then exit 2). Decision 6 counts every copy per entry at its full direct size (qpdf's `shallowCopy` is a deep copy; stage 2 round 2): the indirect `/Resources`, sub-dictionaries made local, the `/DR` side (values copied in, arrays appended, strings, names and numbers by their bytes), drawings qpdf makes for widgets with no normal drawing, and every later copy of a shared or inherited page `/Resources` of any kind and of a page's `/XObject` dictionary given by reference (round 3), against `limits.drawingCopies` and `limits.pageCopies`, instead of only `limits.drawingCopies` and turns the file away at read time; the test shapes end in about a second at under about 250 MB (task 2.5) |
| An entry that is a stream, array, number or string | Decision 2: there, not a font, so the file is turned away or the field left; never judged against `/DR` |
| A null entry or a dangling reference used to steer the judgement to `/DR` | That is where qpdf goes too (cases G and H), so the font judged is the font drawn |
| A font name such as `/constructor` | `Object.hasOwn` and a `/`-prefixed key, as now |
| Hostile file names and passwords | Untouched; nothing is logged or sent |
| Oversized files | No new copy or read; the existing caps apply |

## Risks / Trade-offs

- [More files turned away by Flatten PDF] → only where qpdf would draw with a font Flatten's existing rule refuses; the measured fixtures and real forms do not change. Recorded per case in "As built".
- [Fill a form changes on crafted files] → only for a font entry that is not a font (owner question 1); qpdf would draw such a box with no usable font.
- [qpdf's order is measured, not specified] → the measurement test (task 2.3) runs qpdf on cases A to K and fails if qpdf's choice changes with a qpdf upgrade.
- [The copy bounds turn away a genuine form] → ordinary drawing counts measured at most 459 as built (SF 2809) against 80,000, page copies 0 against 100,000; a form drawn by qpdf with a larger `/DR` (say 10 fonts) is counted about 17 an entry beyond the allowance and would be turned away from about 4,700 fields, and a long file whose pages share a page `/Resources` of more than 64 units (for example a font list of more than about 30 fonts) from about 100,000 / (units − 64) pages; owner question 3.
- [Fill a form keeps its exposure to the same copies] → recorded for `fix-field-drawing-reads` (decision 6).
- [Flatten's and Fill's character rules still differ] → recorded under "Found, not changed"; not this change.

## Found, not changed

- **Cases K, M and N, a drawing with no resources dictionary or a resources or font list that is not a dictionary** (owner question 2): qpdf writes `/Helv … Tf` but adds `/DR`'s font to no resources, so the new file names a font it does not hold; PDF.js substitutes and still finds the text, other readers may draw nothing or another font. Both tools, already on `main`; no fixture or measured real form has it.
- **The character rules differ:** Fill's `fontRule` leaves subset fonts and judges `/Differences` and `/FontDescriptor`; Flatten's `fontDraws` judges `/Encoding` by name only (any encoding dictionary turns the file away) and does not look for a subset prefix. Making them one rule is for Flatten's box-drawing change, which must measure with Fill's rule anyway.

## Owner questions

1. A field whose own drawing lists its font with something that is not a font: refuse in both tools (default, as built).
2. Cases K, M and N: leave for a later change and record (default).
3. `limits.drawingCopies` and `limits.pageCopies`: keep the measured figures, 80,000 deep-copy units (5 an entry not counted; largest ordinary count 459) and 100,000 units of later copies of page resources and of page `/XObject` dictionaries given by reference (64 a copy not counted; ordinary 0), as built after stage 2 rounds 1 to 3 (proposed 100,000, which took 6.3 s at the phone estimate), judged at the phone estimate (desktop × 3.5 under 5 s on the costliest shape) (default).

## As built

Built on `claude/flatten-font-build` from 1aef0df (main 121bf05, after `add-thumbnail-cap`; `src/` identical to main). Node figures are vitest fork processes, one process per measurement, so each maxRSS includes about 125 MB of vitest and module loading.

### Failing first (tasks 2.2 to 2.5)

Run on the unchanged engine before any engine edit:

- `flatten-pdf.test.ts`, "where qpdf finds a field's font": A, B/C, D and E/F failed (A turned away as `widget` for both `it's` and UTF-16 `Zoë`; B, C, D, E and F planned `flatten`); the guards G/H (and the reference to a null object), I/J/L/O, the no-drawing Symbol `/DR` guard, the `--check` test and the qpdf measurement test passed.
- `fill-pdf-form.test.ts`, "a font entry that is not a font": the listing test failed (`five`, `streamed` and `centred` were `text:standard-font:1000`); the byte-for-byte test passed before and after (no answer touches those boxes).
- `flatten-stage2.test.ts`, decision 6: both turn-away tests failed (`drawn` and `junk drawn` planned `flatten`), and the shared-dictionary test failed at the copy bound; the one-entry guards, the comment test, the `--check` test and the linear-time test passed.

Outcomes on the unchanged engine, text read back by PDF.js from the output: A turned away (`widget`); B flattened, `αβχ`; C flattened, `it’s`; **D flattened, PDF.js reads `Zoë`** (Mac Roman byte `\221` in the drawing's Mac Roman Helvetica), turned away after the change, as Flatten's rule allows only plain ASCII in a font that is not WinAnsi; E and F flattened, `abc` (PDF.js substitutes a font); G and H flattened, `Zoë`; I, J, K, L, N and O flattened, `abc`; M flattened with no text found. The qpdf measurement test (task 2.3) passes before and after and matches the "qpdf drew with" column of the table for every case.

After the change every new and existing test in the three tool files passes, and case A's new file holds `it's` and `Zoë` as typed.

### The copy bound (task 3.4): 60,000 at first, 50,000 after stage 2 (see below)

Calibrated on `sharedFontForm` (shared `/Font` lists) and `sharedFontForm` with `junk` (shared `/Resources` of top-level keys), drawn by qpdf (`/NeedAppearances`, so counted twice) and not drawn, at 1,000, 100 and 10 widgets, each list sized so the count is exactly the bound; every such file planned `flatten` at the bound and `drawing-copies` one below it, and qpdf wrote every copy out (no output limit). Job time (median of 3 or 5 runs) and Node maxRSS, each job in its own process:

| Bound | Costliest shape | Desktop | × 3.5 | Others at this bound (× 3.5) |
| --- | --- | --- | --- | --- |
| 100,000 | 1,000 widgets, `/Font` lists of 98, not drawn | 1.79 s | **6.27 s** | junk 1,000 widgets 4.97 s; 10 widgets × 9,998 entries 4.93 s; the rest 1.9–4.7 s |
| 80,000 | the same, lists of 78 | 1.60 s | **5.60 s** | 1.9–4.7 s |
| 70,000 | the same, lists of 68 | 1.50 s | **5.25 s** | 3.5–4.1 s |
| **60,000** | the same, lists of 58 | **1.24 s** | **4.34 s** | 1,000 widgets: drawn 3.46 s, junk 3.75 s, junk drawn 3.29 s; 100 widgets 1.5–2.7 s; 10 widgets 1.3–2.8 s |

The same files with one-entry lists: 1,000 widgets 0.67–0.75 s at 168–203 MB (most of it qpdf flattening 1,000 entries on one page), 100 widgets 0.12–0.13 s at 134–137 MB, 10 widgets 0.07 s at 126–132 MB. At 60,000 the maxRSS is at most 53 MB over the one-entry file of the same shape (10 widgets, `/Font` lists of 5,998: 182 against 129 MB); 1,000 widgets +15 to +29 MB. So 100,000 failed the design's rule (the job's desktop time × 3.5 under 5 s), as did 80,000 and 70,000, and `limits.drawingCopies` is **60,000**, about 140 times the largest ordinary count even if every one were doubled (217, 434). Read as the time the copies add over the one-entry file, 100,000 would have passed (about 1.1 s × 3.5); the rule was taken as written, on the whole job.

A file of 1,000 widget entries is turned away at read time in 0.39–0.48 s at 153–159 MB for each of the six stage 1 shapes (drawn, not drawn, direct, own, junk drawn, junk not drawn, each with 30,000 entries); 1,000 drawn comments sharing a 30,000-entry `/Font` plan `flatten` (read 0.41 s, 155 MB) and the job stays within the test's 5 s.

Chromium, on `/flatten-pdf` from the built site (three runs each): the 1,000-widget file at exactly 60,000 (`/Font` lists of 58, not drawn) reads in 0.76–0.78 s and its job takes 1.34–1.35 s (× 3.5 = 4.7 s) at +116 to +133 MB over the page, against the one-entry file's 0.82–0.84 s at +108 to +111 MB (so +8 to +22 MB); `sharedFontForm(1000, 30000)` is turned away 0.84 s after the pick at +102 MB.

### Every fixture and the real forms (tasks 4.1 and 4.2)

Both tools on all 33 files in `tests/fixtures/` on main's `src/` and on this branch, with `Date.now` fixed: every Flatten read outcome, Flatten output (sha-256, trailer `/ID` included), Fill read outcome (the whole outcome with its fields and reasons) and Fill output (the first fillable field answered) identical. The same on the IRS 1040, W-9, W-4 and 8822 (`irs.gov`) and OPM's SF 2809 (fetched for `add-fill-pdf-form`; this time it was taken from that earlier download, as the design's own attempt was refused): identical outcomes, listed reasons and outputs.

Drawing-copy counts after task 3.4, before stage 2 (each the smallest bound the plan passes; see the F1 section for the counts as built): `fill-kinds.pdf` 217 (turned away for its Hindi value as before), `flatten-kinds.pdf` 6, `fill-xfa.pdf` 3, `tagged.pdf` 2, `form.pdf` 1, every other readable fixture 0; IRS 1040 6, 8822, W-4 and W-9 0, SF 2809 112.

### Built files (task 6.1)

gzip -9 against main built from the same tree: `fields-*.js` 4,040 → 4,093 B (+53), `flatten-pdf-*.js` 5,905 → 6,127 B (+222), `fill-pdf-form-*.js` 12,736 → 12,620 B (−116). The same set of built files (64 in `_astro`); most fetched after a pick 2,103.2 → 2,103.4 KB; page weights unchanged. `weigh`, `check:worker`, `check:csp`, `check:seo` and `check:base` pass.

### Checks (task 7.1, in part)

`npm run lint`, `npm run check` (0 errors) and `npm run spec` (34 passed) pass; all 108 unit files, run one at a time with `--maxWorkers=2`, pass (3,718 tests, none skipped). End-to-end after the build, nothing building meanwhile: `flatten-pdf.spec.ts` 38 passed (the two new cases at both widths), `fill-pdf-form.spec.ts` 38 passed, `uniform-requests.spec.ts` 38 passed (9.9 min). After the stage 2 fix (19a89a3), the whole suite, `npm run e2e -- --trace off`, on this tree's own build with nothing building meanwhile: 1,338 passed in 29.3 min, none failed, skipped or flaky; the Flatten PDF and Fill a form unit files pass again (36 and 46, 20 and 53), as do lint, the type check and `spec`.

### Stage 2 security finding F1: the `/DR` side and drawings qpdf makes

Security found that step 3b charged only the drawing's side of qpdf's `mergeResources(/DR)`. On `main` and on 9292121, 1,000 text widgets on one page: empty drawing resources and a `/DR /Font` of 1,000 entries flattened in 11.6 s at 560 MB; widgets with no `/AP` that qpdf draws, the same `/DR`, 11.7 s; a `/DR /Font` of 19,000 entries 9–15 s at 1.13 GB, then the output limit; a `/DR /ProcSet` of 100,000 names qpdf exit 2 at 2,063 MB; a direct 100,000-item array in `/DR /Font` qpdf exit 2 at 2,098 MB; a 1 MB string in `/DR` 1,322 MB. Each is now a test (`drMergeForm` in `tests/unit/flatten-files.ts`), turned away at read time in under 2 s with no flattening call; on 9292121 every one planned `flatten` (`ff-failfirst-F1.log`). Stage 2 code review then found that the first fix counted a drawing qpdf makes only for a widget with no `/AP`, while qpdf also makes one when `/AP` has no `/N` stream (`/AP << >>`, or only `/D`): 1,000 such widgets with a `/DR /Font` of 1,001 entries planned `flatten` and the job took 12.5 s for a 12 MB output. The condition is now any widget step 3 judged drawn with no flattened drawing, and both shapes are in the tests (`empty-ap`, `down-only`), failing first on the first fix (`ff-failfirst-CR1.log`). The non-null assertion on `/DR` was removed (`dr` is captured once). A second test holds each shape's count exact at the bound at 10 widgets, and small `/DR` values still flatten. The string unit is 64 bytes: at 60,000 units a file can make qpdf copy at most about 3.8 MB of strings, and a `u:` string is counted as two bytes a character (an overcount for Latin text) so no string is scanned. The doubling rule is kept: drawing a field with a `/DR` font copies the drawing's resources again, and for a drawing qpdf makes the font is nearly always from `/DR`, so those widgets count twice (an overcount).

The first fix counted, without any allowance, these totals: `fill-kinds.pdf` 398, `flatten-cannot-draw.pdf` 20, `flatten-kinds.pdf` 12, `fill-xfa.pdf` 4, `tagged.pdf` 2, `form.pdf` 1; IRS 1040 15, SF 2809 328. But it also turned away three existing tests of ordinary large forms (`drawnFieldsForm(80,000 + 20,000 relisted)`, `nestedNamesForm(100,000)`, `fieldsFile(20, 1000)`), because every widget merging even a one-font `/DR` was charged 2 to 10. So each entry's first 5 units are not counted (decision 6, `copyAllowance`): exactly the merge of a drawing qpdf makes with one `/DR` font, so `fieldsFile` counts 0, and the work an attacker gets free is the per-widget merge those accepted ordinary forms already cost, within `limits.total`. One older test, round 2's name work on a push button listed 1,000 times with a `/DR /Font` of 20,000 entries, is itself an F1 shape (qpdf copies 20,000 fonts into each drawing): it now asserts `drawing-copies` at the shipped limits and checks the name-work bound with the copy bound lifted.

Counts as built (each the smallest bound the plan passes): `fill-kinds.pdf` 198 (still turned away for its Hindi value), every other fixture 0; IRS 1040, 8822, W-4 and W-9 0, SF 2809 193. All 33 fixtures and the five real forms give the same read outcomes and the same output bytes in both tools as main (`Date.now` fixed), re-checked after every step of this fix.

The bound re-checked, each shape sized to exactly the bound (5 units an entry not counted, so qpdf copies a little more than the count), five runs each, job time (median) × 3.5:

| Shape (1,000 widgets unless named) | At 60,000 | At 50,000 |
| --- | --- | --- |
| `/DR /Font` list, empty drawing resources | 1.49 s → **5.21 s** | 1.30 s → **4.55 s** |
| shared drawing `/Font` lists, not drawn | 1.32 s → 4.62 s | 1.22 s → 4.27 s |
| a `/DR` string | 1.30 s → 4.55 s | 1.17 s → 4.09 s |
| drawings qpdf makes: no `/AP`; `/AP << >>`; only `/D` | 1.00 / 1.04 / 1.14 s → 3.5–4.0 s | 1.03 / – / 1.04 s → 3.6 s |
| `/DR /ProcSet` | 0.93 s → 3.26 s | 0.93 s → 3.26 s |
| a direct array in `/DR /Font` | 0.90 s → 3.15 s | – |
| 10 widgets, each `/DR` shape | 0.26–0.81 s → 0.9–2.8 s | – |

The same files with one-entry values: 0.66–0.71 s at 166–197 MB for 1,000 widgets, 0.07–0.08 s for 10. At 60,000 the `/DR /Font` shape failed the rule, so `limits.drawingCopies` is now **50,000**; maxRSS at 50,000 is at most +33 MB over the one-entry file of the same shape (198 against 169 MB; at 60,000, 10 widgets were +55 MB). The Chromium figures above were taken at 60,000 before this fix. **Chromium at 50,000** (`/flatten-pdf`, built site, three runs each): the 1,000-widget `/DR /Font` file at the bound reads in 0.78–0.82 s and its job takes 1.33, 1.33 and 1.86 s (median × 3.5 = 4.6 s; the slow run 6.5 s) at +114 to +136 MB over the page, against the one-entry file's 0.84–1.36 s at +108 to +113 MB, so Chromium's runs spread widely here; the same shape with 1,000 entries is turned away 0.78 s after the pick.

Built files after the stage 2 fix (gzip -9): `flatten-pdf-*.js` 6,386 B (main 5,905; +481), `fields-*.js` 4,090 B, `fill-pdf-form-*.js` 12,619 B; most fetched after a pick 2,103.6 KB; `weigh`, `check:worker`, `check:csp` and `check:seo` pass.

### Stage 2 round 2: qpdf's shallow copy is a deep copy (F2), names and numbers (F3), page copies

Code review and security found that qpdf 12.2's `shallowCopy()` returns `copy()`, a copy of every direct descendant that stops only at indirect objects, so every copy path copies the whole direct subtree, not one level: on 2120a3d, crafted files of 0.53–0.56 MB (a `/DR /Font` entry holding a dictionary of a 100,000-item array; an indirect `/Resources << /Q [100,000] >>` shared by every drawing; a `/DR` type the drawings lack, two dictionaries deep, in two spellings; nested arrays in `/DR /Font`; every drawing sharing `/Resources << /Zz << /a [100,000] >> >>` with a small `/DR`) planned `flatten`, then qpdf exited 2 at 2.23–2.38 GB; and a 1,000,000-byte name, or a 1,000,000-digit real, in `/DR /Font` (1.35 and 1.26 MB files) planned `flatten`, then reached 1.35 and 1.26 GB. Reading qpdf's flatten path end to end for anything else it copies found one more: `flattenAnnotations` puts every page's indirect or inherited `/Resources` onto the page with `getAttribute("/Resources", true)`, a deep copy per page, with or without annotations (measured with qpdf: 200 pages sharing one `/Resources` of a 2,000-entry `/Font` made a 5.8 MB file from 49 KB, against 29 KB when each page held its own small one). Each shape is now a test in `tests/unit/flatten-stage2.test.ts` (writers `copyForm`, `zeros` and `sharedPageFonts` in `tests/unit/flatten-files.ts`), turned away at read time in under 2 s with no flattening call, with exact counts at the bound; on 2120a3d every one planned `flatten` (`ff-failfirst-F2.log`). Removing the `Math.max(0, …)` clamp makes the new mixed-widget test fail (`ff-clamp-pin.log`).

Decision 6 now charges full direct weights (above). Numbers are charged by the file's longest number because `JSON.parse` gives back no digits; the reader option measures it in one pass over qpdf's JSON (Flatten PDF only; every other tool reads as before). Units for bytes are 32: at 64, 99,000 units of names took 1.80 s on desktop against 1.25 s for dictionary entries; at 32 the byte shapes cost the same as or less than the dictionary shapes at the bound.

`limits.drawingCopies` is now **80,000** deep-copy units. Each shape sized to exactly the bound, 1,000 widgets, five runs, Node, job median (max) × 3.5:

| Shape | At 79,000 | One-entry file |
| --- | --- | --- |
| a name in `/DR /Font` | 1.18 s (1.51) → **4.13 s** | 0.67 s |
| `/DR /Font` list, empty drawing resources | 1.11 s (1.13) → 3.89 s | 0.70 s |
| shared drawing `/Font` lists, not drawn | 1.09 s (1.46) → 3.82 s | 0.71 s |
| a `/DR` string | 1.06 s (1.18) → 3.71 s | 0.69 s |
| drawings qpdf makes | 1.04 s (1.14) → 3.64 s | – |
| an indirect `/Resources` of an array | 0.98 s (1.17) → 3.43 s | – |
| a long real | 0.94 s (0.98) → 3.29 s | – |
| an array in `/DR /Font` | 0.93 s (1.13) → 3.26 s | 0.67 s |

At 99,000 the name shape took 1.36 s (max 1.47), 4.76 s at the phone estimate, too close. maxRSS at 79,000 at most +33 MB over the one-entry file (name: 206 against 173 MB).

`limits.pageCopies` is **100,000** units of later page copies, each beyond 64. Measured (Node, job median of three): 1,000 pages sharing `/Resources` of an 80-entry `/Font` (99,000 counted) 1.10 s; the same inherited 1.12 s; 100 pages × 535 entries 0.72 s; 10,000 pages × 35 entries (90,000 counted) 4.64 s, against 2.09 s for 10,000 pages with a one-entry list. Holding the same lists on every page instead (nothing to copy, a file in proportion) took longer: 1,000 pages 1.60 s, 100 pages 1.22 s, 10,000 pages × 20 entries 4.95 s against 3.47 s shared. Without the allowance a shared ordinary page list of 1,000 pages × 500 entries (a 1M-unit copy) took 6.3 s, and 10,000 pages × 100 entries 9.0 s, so page copies cost about 6 µs a unit.

Chromium, `/flatten-pdf` from the built site, five runs each, job seconds: a name in `/DR /Font` at the bound 1.31–1.37 s (+133 to +150 MB over the page) against its one-entry file's 0.82–1.35 s (+104 to +115 MB); `/DR /Font` list at the bound 1.32–1.34 s; 1,000 pages sharing an 80-entry `/Font` 1.32–1.33 s, the same lists on every page 1.31–1.34 s; the `/DR /Font` dictionary of a 100,000-item array turned away 0.92 s after the pick. The jobs cluster near 1.32 s whatever the shape, so the floor here is the page's own job start; × 3.5 the slowest is 4.8 s. Round 1's Chromium spread at 50,000 included one 1.86 s run (6.5 s at the phone estimate) among 1.33 s ones, and the one-entry file ranged 0.84–1.36 s, so single Chromium runs on this machine vary by about 0.5 s.

Built files after round 2 (gzip -9, against main built from the same tree): `flatten-pdf-*.js` 5,905 → 6,589 B (+684), `fields-*.js` 4,040 → 4,092 B, `fill-pdf-form-*.js` 12,736 → 12,618 B, `pages-*.js` 2,287 → 2,330 B (+43), and `plain-*.js` 3,875 → 4,019 B (+144, `longestNumber` beside `readDictionaries`; it is fetched after a pick on every PDF tool page, though only Flatten PDF runs it). The same 64 built files; most fetched after a pick 2,103.2 → 2,104.0 KB; page weights unchanged; `weigh`, `check:worker`, `check:csp`, `check:seo` and `check:base` pass. The whole end-to-end suite on this build: 1,338 passed in 28.6 min, none failed; the touched unit files (`pages`, `qpdf-json`, `fields`, `fill-pdf-form`, `flatten-pdf`, `flatten-stage2`) pass, as do lint, the type check and `spec`.

Counts as built: `fill-kinds.pdf` 165 (still turned away for its Hindi value), every other fixture 0; IRS 1040 9, 8822, W-4 and W-9 0, SF 2809 459; page copies 0 for every fixture and real form. All 33 fixtures and the five real forms give main's read outcomes and output bytes in both tools (`Date.now` fixed).

### Stage 2 round 3: page `/XObject` copies, page resources of any kind, `/DR` key names

By the owner's decision of 5 Dec 2026 ("Fix these 3, then merge"), round 3 closes three shapes in one more revision; round 4 checks only that they are closed, and anything new found after that is recorded as a known limit for a later change.

1. **Per-page `/XObject` copy** (both reviewers): `flattenAnnotationsForPage` runs `mergeResources("<< /XObject << >> >>")` on each page whose flattened annotations make content, deep-copying an `/XObject` given by reference, once per page. Now charged to `pageCopies`, the first copy of each object free and each later one beyond 64 units, as the page `/Resources` copies are (the same kind of per-page copy, so the same allowance).
2. **A page `/Resources` that is not a dictionary** (code review): `getAttribute("/Resources", true)` copies an indirect or inherited value of any kind before a non-dictionary is replaced; `readPages` keeps only dictionaries, so it was charged nothing (4,000 pages sharing an indirect array of 400,000 zeros took 90.6 s on ab1b4d4). The plan now finds the raw value as qpdf does and charges its weight whatever its kind.
3. **`/DR` type names** (security F5): each type looked at costs its name's bytes in units of 32 instead of a flat 1.

Each is a test in `tests/unit/flatten-stage2.test.ts` (writer `pageResourcesForm` in `tests/unit/flatten-files.ts`): own direct `/Resources` holding `/XObject` by reference, with comments and with one widget a page; shared indirect `/Resources`, with comments and widgets; inherited indirect; inherited direct; mixed; an indirect array, an inherited array and an indirect string; a 1,000,000-byte `/DR` type name; each turned away at read time in under 2 s with no flattening call, and exact counts at the bound. On ab1b4d4 all three tests failed, the first shape of each planning `flatten` (`ff-failfirst-R3.log`). No bound or allowance changed: ordinary type names cost 1 unit as before, and the page shapes are charged under the existing page-copy rule.

Every reviewer probe was run against this engine with its job (`secff/`, `secff2/`, `secff3/` `m`, `p` and `both`, `cr-probe3/` with all its cases, `cr-probe4/`, and `cr-probe5/` pointed at this tree): every hostile shape is turned away at read time, its plan in 0.24–0.44 s (`drawing-copies`, `page-copies`, or `name-work` for the older `/DR /Font` fan-out shapes), each run's whole vitest process group at 345–527 MB peak, well under the 6 GB cap; the controls flatten (`plain` 0.66–0.73 s, cr-probe3's small control, cr-probe5's 1,000 pages × 10 in 1.33 s), and security's `noannot` has nothing to flatten. Counts as built are unchanged (`fill-kinds.pdf` 165, SF 2809 459, IRS 1040 9, page copies 0 everywhere), and all 33 fixtures and the five real forms still give main's read outcomes and output bytes in both tools, so the full end-to-end suite was not run again; `flatten-pdf.spec.ts` 38 passed. `flatten-pdf-*.js` is now 6,775 B gzip -9 (main 5,905); most fetched after a pick 2,104.2 KB; `weigh`, `check:worker`, `check:csp`, `check:seo` and `check:base` pass; `flatten-stage2` 54 and `flatten-pdf` 36 unit tests, lint, the type check and `spec` pass.

**Round 4 (confirm-only), the same shape through a deep tree.** Code review found that the climb stopped at 64 levels and charged nothing, so an array `/Resources` inherited from a root 70 `/Pages` levels up still planned `flatten` (1,000 pages × 100,000: qpdf 6.3 s; 4,000 × 400,000: 100.6 s), and an inherited dictionary below depth 64 skipped its `/XObject` charge too. As the owner's decision covers this (the same shape, not a new one), the plan now fails closed: a climb cut at 64 levels with the next node an unseen dictionary turns the file away (`page-copies`); the cap stays, so the work is at most pages × 64. A test (writer `deepTreeForm`) turns away an array and an inherited `<< /XObject 3 0 R >>` at depth 70 in under 2 s, and charges both exactly at 63 levels; on 211d430 the depth-70 shapes planned `flatten` (`ff-failfirst-R4.log`). `cr-probe6` (depth 70, 4,000 × 400,000) is now turned away (plan and refused job 1.1 s, 517 MB peak for the vitest group); `cr-probe4` is still turned away and `cr-probe5`'s control still flattens in 1.29 s. All 33 fixtures and the five real forms give main's read outcomes and output bytes in both tools (no ordinary file comes near 64 levels). `flatten-pdf-*.js` 6,788 B gzip -9; `flatten-stage2` 55 and `flatten-pdf` 36 unit tests, lint, the type check, `spec` and the build checks pass.

The branch also carries two commits that are not part of this change's build: `ce5d468` (archiving `add-thumbnail-cap` and its `CLAUDE.md` entry 48) and the merge `fadba01` of `origin/claude/fervent-curie-3if62o`, which were on the stage 1 branch this build started from.

### Departures from the plan

- `limits.drawingCopies` is 80,000 in the deep-copy units of stage 2 round 2 (60,000 after the first calibration and 50,000 after round 1, in shallower units), with 5 units an entry not counted; a second bound, `limits.pageCopies`, 100,000 with 64 a copy not counted, counts qpdf's copies of shared page resources. Owner question 3 asks about both.
- The copy count runs after the shared-drawing check of step 3 and before the text-work sums, so a file passing both bounds hears `drawing-copies` first; the turned-away sentence is the same either way.
- In `judge` the font is looked up for every widget that reaches the font check, and judged only when a string is not empty, as before; the lookup's `fromDr` also decides the doubling of decision 6 for a field with an empty value (an overcount, never an undercount).
- Two more crafted writers than task 2.1 lists, for the stage 2 security note: `sharedPageResources` (one dictionary as a page's resources and every drawing's; the test holds the copy count and the name work exact at their bounds, so neither meaning leaks into the other) and `sharedJunkResources` (pages sharing one `/Resources` of many top-level keys; the plan's time for 20,000 pages and 200,000 keys is held under 6 times that for 5,000 and 50,000, best of three, plus 100 ms). `keyCounts` holds only `Object.keys(dict).length`; `namesIn` keeps the per-resources sums apart.
- Task 2.1 expected case M to fail `qpdf --check`; it passes (exit 0). qpdf only warns on M while flattening (exit 3), as the table says. The test checks every case passes.
- One more stage 2 test than task 2.5 lists: a file at exactly the bound (50,000) flattens and the next step past it is turned away, drawn and not drawn.
- `fontPlace`'s result type is exported as `FontPlace`, so Fill a form's map is typed by it.
- Stage 2: each entry's first 5 copy units are not counted (`copyAllowance`); the older round 2 name-work test now checks the name work with the copy bound lifted, as its file is an F1 shape; the resource-names test of 50 pages sharing 20,000 names, and this change's linear-time test of pages sharing a 200,000-key `/Resources`, check their bounds with the page-copy bound lifted, as qpdf copies those dictionaries onto every page. Two shared files gain an option only Flatten PDF passes: `readPages(…, { numbers: true })` in `pages.ts` and `readDictionaries(…, numbers)` with `longestNumber` in `qpdf-json.ts`.
