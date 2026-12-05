# Design

## Context

Built on `main` as it stands after `add-thumbnail-cap` (PR #59, `CLAUDE.md` entry 47). See `proposal.md` for why.

Where the two form tools find a field's font today:

- **Flatten PDF** (`plan` in `src/engines/tools/flatten-pdf.ts`, step 3, `judge`): only for a text or choice widget qpdf will draw (the file asks readers to draw its fields, or step 2 found a value with no drawing and the engine sets `/NeedAppearances`). It reads `dr = /AcroForm /DR` and `fonts = dr /Font` once per plan, then calls `fontDraws(fonts, font, strings, resolve)` (`fields.ts`), which takes `fonts['/' + font]`. The widget's own `/AP /N` drawing is resolved a few lines earlier (`streamDict(normal)`, for its drawing work) but its `/Resources` are never read for the font.
- **Fill a form** (`survey` in `src/engines/tools/fill-pdf-form.ts`): for every text and drop-down widget, `fieldFont(font, drawingDict, acroForm, resolve)` (`fields.ts`) reads the drawing's `/Resources /Font` and then `/AcroForm /DR /Font`; for a box this tool draws itself, `fontPlace` (a copy in `fill-pdf-form.ts`, kept equal to `fieldFont` by a test) gives the same font with the value as written and whether it came from `/DR`, for copying into the new drawing's resources.

So the two lookups differ in exactly two ways:

1. **Flatten never reads the widget's own drawing's font list.** This is the difference the change is named for.
2. **Both shared lookups fall through to `/DR` when the drawing's font list holds the name with a value that is not a dictionary** (`fromResources` returns `undefined` for anything `resolve` does not turn into a dictionary). qpdf does not: it takes any entry that is there.

Everything else matches qpdf (measured below): a drawing whose `/Resources` or `/Font` is missing or not a dictionary falls to `/DR` in both; a field's or widget's own `/DR` is ignored by both; a widget with no drawing uses `/DR` in both (qpdf makes a new drawing whose resources hold no font).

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

D and A's `Zoë` were written as the PDFDocEncoding string `(Zo\353)`, which Flatten turned away on both lookups for a reason other than the font (a `/DR`-only form with the same value is turned away too); task 2.2 writes them with UTF-16 values to record the font rule alone, and records qpdf's drawing of A's `it's`. qpdf's choice in A to F follows its `generateTextAppearance`: it asks the drawing's `/Resources` for the font (`getFontFromResource`, any entry that is not null), and only when that finds nothing asks `/AcroForm /DR` (`getDefaultResources`). K follows the same code: a font found in `/DR` is copied into the drawing's resources only when the drawing has a resources dictionary.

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
- Every fixture and the four measured real forms: same read outcome and the same output bytes in both tools.

**Non-Goals:**

- Flatten PDF drawing centred, right-aligned, comb or several-line boxes; moving the `/Tx` editing (decision 4).
- Changing either tool's character rules (`fontDraws`/`drawable` in Flatten, `fontRule` in Fill), or what Fill a form draws.
- The drawing with no resources dictionary (case K; owner question 2).
- Page text, words, failure kinds, requests or built files.

## Decisions

### 1. One lookup, `fontPlace`, moved into `fields.ts`

`fontPlace(fontName, drawingDict, acroForm, resolve, streamDict)` moves from `fill-pdf-form.ts` to `src/engines/fields.ts` unchanged in what it returns (`{ value, dict, fromDr } | undefined`), and `fieldFont` is removed: its one caller (`survey`) takes `fontPlace(…)?.dict`. Two functions held equal by a test is what entry 45 asked this change to end. `fontPlace` is the one kept because Fill's drawn boxes need the value as written and `fromDr`; Flatten needs only `dict`.

Alternative: keep `fieldFont` as a thin wrapper. Rejected: a second name for the same lookup is what the equality test existed to police.

### 2. An entry that is there stops the lookup

In the drawing's font list, an entry of the field's font name counts as there unless its value is `null` or a reference to an object the file lacks, matching qpdf's `hasKey` (which treats a null value, and a reference to a missing object, as absent). When it is there, it is the font: a dictionary is returned; anything else (a number, a string, an array, a stream) returns `undefined`, with no fall through to `/DR`. `resolverFor`'s `resolve` gives `undefined` for both a stream and a missing object, so `fontPlace` takes `streamDict` too, to tell them apart: there means `value !== null && (resolve(value) !== undefined || streamDict(value) !== undefined)`, with `resolve(value) !== null` for an indirect null. `/DR`'s own lookup keeps its present rule (a non-dictionary there is no font either way).

Both callers already treat `undefined` as "cannot judge": Flatten turns the file away (`fontDraws` of no font is false), Fill leaves the field (`cannot-check`, "This field cannot be filled here."). No new reason, sentence or code.

Alternative: fall through to `/DR` as now. Rejected: qpdf draws with the entry, so a judged `/DR` font says nothing about what is drawn (cases E and F).

### 3. Flatten looks the font up per widget, with its drawing

In `judge`, the drawing dictionary already found for the drawing work (`dict = streamDict(normal)`, or none when the widget has no `/AP /N`) is passed to `fontPlace`; the plan-wide `dr` and `fonts` go. `fontDraws` changes from `(fonts, font, strings, resolve)` to `(font: Dict | undefined, strings, resolve)`, judging the dictionary found with the same rule as today. The check stays where it is: after the strings and the drawing work, and only when some string is not empty, so a widget with nothing to draw is judged as before. The lookup is a constant number of dictionary reads per widget judged, each widget judged once (`judged` memo), so it adds no work bound; shared `/Resources` and `/Font` objects are resolved, not walked.

A widget with a non-stream `/AP /N` is already turned away before this point; a widget with no `/AP` looks in `/DR` only, as qpdf does.

### 4. The `/Tx` editing stays in Fill a form

Entry 45 said this change "must change `fontPlace` with `fieldFont` and move the `/Tx` editing into a shared file". The first is decision 1. The second (`drawingTextPart`, `drawnMode`, the part-replacing editor and the marks around a part, about 250 lines in `fill-pdf-form.ts`) is left to the change that makes Flatten PDF draw these boxes, because:

- this change needs none of it, so moving it is behaviour-free work with one importer, and a shared file with one importer is inlined into that tool's built file, so nothing would be gained until the second caller exists;
- `SPEC.md` "Build phases" 3 puts a shared piece in its own pull request before the tool that needs it. The tool that needs the `/Tx` editing is Flatten's box drawing, so the move belongs immediately before it, as that change's task 0.1 or its own no-behaviour pull request (as entries 27, 29, 33, 36 and 41 did), where its second importer and built-file split can be measured and named;
- a smaller fix is easier to prove byte for byte.

`fontPlace` moving here does serve that later change: Flatten's box drawing will copy fonts found in `/DR` the way Fill does, through the same `fromDr`.

### 5. Proof: failing first, then byte for byte

Each crafted case of the measurements table is written in a test (helpers in `tests/unit/flatten-files.ts`, so the end-to-end test can build one) and fails on the current code before the engine changes. Then every fixture is run through both tools on `main` and after, outputs compared byte for byte including the trailer `/ID`, with `Date.now` fixed as `fix-flatten-full-names` did (qpdf seeds `/ID` from the clock), and every read outcome compared.

### Rules for the code

All six hold. The registry, pages, worker and messages are untouched; the engines stay pure and run in the worker; WebAssembly is fetched at a pick as now; nothing is sent; no file goes to a server. `fields.ts` keeps its imports (no `content.ts`); no file under `src/engines/tools/` imports another (`check:worker`).

### Page budget, WebAssembly and requests

No page changes weight. `fields-*.js` (Flatten PDF and Fill a form) grows by about the moved function, roughly 150 to 250 B gzip, and `fill-pdf-form-*.js` shrinks by about as much; task 6.1 records both. No built file is added or removed. The qpdf instance count at read time (5 for both tools) and in a job (7 or 4 in each) is unchanged, so the request sets under "Requests must not depend on the file" are unchanged; the `/flatten-pdf` and `/fill-pdf-form` parts of `uniform-requests.spec.ts` run unchanged.

## Threats considered

| Threat | Handling |
| --- | --- |
| A crafted font list that loops or nests | The lookup reads at most `/AP /N` → `/Resources` → `/Font` → entry, then `/AcroForm /DR` → `/Font` → entry, each one `resolve` step; no walk, no recursion |
| Many widgets sharing one huge `/Font` dictionary | Each lookup is one `Object.hasOwn` and one read on the shared resolved object; the existing resource-name bound still counts what qpdf copies |
| An entry that is a stream, array, number or string | Decision 2: there, not a font, so the file is turned away or the field left; never judged against `/DR` |
| A null entry or a dangling reference used to steer the judgement to `/DR` | That is where qpdf goes too (cases G and H), so the font judged is the font drawn |
| A font name such as `/constructor` | `Object.hasOwn` and a `/`-prefixed key, as now |
| Hostile file names and passwords | Untouched; nothing is logged or sent |
| Oversized files | No new copy or read; the existing caps apply |

## Risks / Trade-offs

- [More files turned away by Flatten PDF] → only where qpdf would draw with a font Flatten's existing rule refuses; the measured fixtures and real forms do not change. Recorded per case in "As built".
- [Fill a form changes on crafted files] → only for a font entry that is not a font (owner question 1); qpdf would draw such a box with no usable font.
- [qpdf's order is measured, not specified] → the measurement test (task 2.3) runs qpdf on cases A to K and fails if qpdf's choice changes with a qpdf upgrade.
- [Flatten's and Fill's character rules still differ] → recorded under "Found, not changed"; not this change.

## Found, not changed

- **Case K, a drawing with no resources dictionary** (owner question 2): qpdf writes `/Helv … Tf` but adds `/DR`'s font to no resources, so the new file names a font it does not hold; PDF.js substitutes and still finds the text, other readers may draw nothing or another font. Both tools, already on `main`; no fixture or measured real form has it.
- **The character rules differ:** Fill's `fontRule` leaves subset fonts and judges `/Differences` and `/FontDescriptor`; Flatten's `fontDraws` judges `/Encoding` by name only (any encoding dictionary turns the file away) and does not look for a subset prefix. Making them one rule is for Flatten's box-drawing change, which must measure with Fill's rule anyway.

## Owner questions

1. A field whose own drawing lists its font with something that is not a font: refuse in both tools (default, as built).
2. Case K: leave for a later change and record (default).

## As built

Filled in during the build (tasks 2.2, 4.1, 4.2 and 6.1).
