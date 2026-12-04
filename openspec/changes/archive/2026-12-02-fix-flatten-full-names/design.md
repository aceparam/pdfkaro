# Design

## Context

This change is built on `main` after `add-fill-pdf-form` (PR #55) is merged and archived, as it uses that change's shared readers; every diff and size below is measured against that `main` (task 0.1).

Flatten PDF (`src/engines/tools/flatten-pdf.ts`, `add-flatten-pdf`, `CLAUDE.md` entry 35) judges a file with a pure `plan` over one read of every object's dictionary (`readPages(…, { objects: true })`), through `judgeFile`, which also starts the one qpdf that measures field drawings. The read (`makeInspect`) and the job (`makeRun`) both call `judgeFile`, so whatever `plan` turns away is turned away at read time and refused again before writing. A turned-away file shows the tool's notice at read time (`{ kind: 'unsupported' }`) and makes the job throw `refusedSentence`.

Where Flatten PDF touches field names and parents today (all in `plan`, all linear and bounded):

- `widgetSettingsReader` climbs each widget's own `/Parent` chain for inherited settings, memoised per node, at most `fieldDepthLimit` (32) steps; a widget whose chain loops or is too deep is `readable: false`, and `judge` turns the file away (`doubt: 'widget'`). Only widgets on pages are climbed.
- `reachedFields` walks `/Fields` and `/Kids` to 32 levels, each node and each shared `/Kids` array once, to learn whether a redrawn widget is reachable. It drops what lies deeper silently.
- A radio group's `/Kids` length is read once per widget entry into `radioWork`.
- `cleanUp`, after the flattening, nulls field-shaped nodes in one linear pass and removes field names from kept actions; it never joins names.

What none of these does is count the names **qpdf** builds. qpdf's flattening call works out the fully qualified name of every field it knows, from `/Fields` (every level, no depth limit) and from each widget on a page, each by climbing its own `/Parent` chain and joining every `/T`. Nodes in `/Fields` that are not widgets, and so never reach `widgetSettingsReader`, are named too. Measured (proposal table): about 150 ns and 4.5 bytes per name unit, linear in units × fields, with or without a widget or field drawing. The 512 KB × 2,000 case is about 1 G units: 80 s and 2.2 GB, then qpdf exit 2.

Fill a form met the same cost in qpdf's drawing call and added, in `src/engines/fields.ts`, `reachedFieldsOf` (the `/Fields` walk that also reports `cut` when a non-empty `/Kids` list lies past 32 levels) and `fullNameWork(resolve, nodes, most)` (for each node, its full name's length in qpdf's units, `u:` in UTF-16 units and `b:` in bytes, plus the steps of its climb, memoised per node; a loop or a climb past 32 steps gives `Infinity`; stops past `most`). Fill a form counts every widget reference on a page plus every reached node, turning the file away past `limits.fullNames` (1 MiB) or when `cut`.

## Goals / Non-Goals

**Goals:**

- Flatten PDF never asks qpdf to flatten a file whose full field names would cost more than a fixed bound, and counts that in time linear in the dictionaries read.
- The same rule at read time and in the job, with the existing turned-away words.
- Every fixture, and the ordinary large forms in Flatten PDF's tests, flatten byte for byte as before.

**Non-Goals:**

- Changing what Flatten PDF draws, keeps or removes.
- Changing Fill a form's behaviour or its 1 MiB, apart from the shared inline-`/Parent` rule found at stage 2 ("As built" 10), which also closes the same gap in Fill a form.
- The owner's second fix (a shared thumbnail unpack cap; field drawings unpacked from raw data), `fix-flatten-font-lookup`, or the box drawing.
- Reason-specific words for Flatten PDF's turn-away (it has one sentence for every reason, by the owner's "Turn it away").

## Decisions

### 1. Count with the shared readers, inside `plan`

`plan` gains one step, after the annotation bounds and the "nothing to flatten" and XFA-only checks, and before the widget settings (step 2):

1. `reachedFieldsOf(resolve, acroForm)`; if `cut`, `{ kind: 'doubt', doubt: 'full-names' }`.
2. The nodes counted: one `Set` holding every widget reference listed on a page (from each distinct `/Annots` array already classified) united with every node in `reached`, so a field that is both a widget on a page and reached from `/Fields` is counted once, as qpdf names it once; then, on top, each direct widget dictionary once per page listing (decision 3).
3. `fullNameWork(resolve, nodes, bounds.fullNames)`; past `bounds.fullNames` (including `Infinity`), `{ kind: 'doubt', doubt: 'full-names' }`.

Placing it after "nothing to flatten" keeps a file qpdf never flattens (no widget and no drawn annotation) giving "There is nothing to flatten in this file." as today; qpdf is not called for such a file, so it cannot cost anything. Placing it before step 2 means a counted bad chain is reported as `full-names` rather than `widget`; both are turned away with the same words. The step runs whether or not fields are drawn (`generating`), because the proposal's table shows qpdf naming every field in `/Fields` in a flattening call with no widget and no field drawing.

`reachedFields` (step 3 of `plan`) is replaced by the `reached` set already made, so `/Fields` is walked once per plan, not twice. With that, the `reachedFields` wrapper in `fields.ts` has no production caller left and is removed; its tests in `tests/unit/fields.test.ts` call `reachedFieldsOf(…).reached` instead. `judgeFile` may call `plan` twice (the second time with measured drawing sizes); each call counts again, linear both times.

Alternatives considered: counting only reached nodes, or only widgets (both miss half of what qpdf names: the reproduced file's 2,000 kids are reached but not widgets, and an orphan widget on a page is not reached); building names ourselves (memory of the very size we bound); asking qpdf to flatten without field names (no such option in our build).

### 2. The bound: `limits.fullNames`, 8 MiB proposed, set by measurement

A new entry in Flatten PDF's own `limits` (tools never import each other, `check:worker`), with its doc comment, and `full-names` in `Doubt`. Proposed 8 MiB = 8,388,608 units. Stage 1 security measured qpdf at 8 MiB at 0.65 s (plain names), 1.0 s (a UTF-16 Chinese `/T`) and 0.9 s (a long leaf under 31 empty-named ancestors); the 2,000-kid table gives about 1.3 s and 40 MB. Flatten PDF lets 100,000 widget entries through, which leaves about 83 counted units a field: its full name and its steps together, with each parent counted once in the union. A genuine form of 100,000 fields with full names of about 35 units over 3 to 4 levels (an IRS-style `topmostSubform[0].Page1[0].f1_01[0]`) counts about 100,000 × (35 + 4) ≈ 3.9 million plus a few parents, and passes (a guard test, task 2.3). Fill a form's 1 MiB is ample there only because it lists at most 2,000 fields; using it here would turn away ordinary large forms Flatten PDF flattens today. Task 3.3 measures qpdf's time and memory at the chosen bound and one unit past it, in Node and in Chromium, for three shapes (plain names, a UTF-16 Chinese `/T`, a long leaf under 31 empty-named ancestors), sets the figure from the worst, and measures one large file (the 110 MB form of `add-flatten-pdf`, or a padded equivalent) with names at the bound, whose peak is recorded beside Flatten PDF's existing owner question (11) on its 1.18–1.19 GB peak; the figure is fixed in "As built" (owner question 1). If 8 MiB costs qpdf more than 5 s or 100 MB in Node, the figure is lowered until it does not, and the largest test form (task 2.3) must still flatten.

### 3. `fullNameWork` counts direct widget dictionaries

Fill a form passes only references, and `fullNameWork` takes `Iterable<string>`. An `/Annots` entry may be a direct dictionary, and Flatten PDF's plan keeps direct widget entries (it turns them away only when it would redraw them). A direct widget with a `/Parent` reference under a long-named node, listed on many pages, would be named once per listing if qpdf names it at all; counting its parent once would undercount it by the number of listings. So `fullNameWork`'s `nodes` widen to `Iterable<string | Dict>`: a reference is counted once per call as today (memoised), a dictionary every time it is given, adding its parent's memoised length and depth (climbing as for a reference, same loop and depth rules) plus its own `/T` length and one step; a dictionary is never memoised. Flatten PDF gives each direct widget entry once per page listing, iterating `pageArrays` (one entry per page, so a shared array listed on many pages counts on each), which `limits.total` already holds to 100,000 entries. The plan's union `Set` holds references only; direct dictionaries go after it in the same iterable. Given references only, the function returns exactly what it returns today (tested), so Fill a form is unchanged. (Superseded at stage 2: a `/Parent` given inline now gives `Infinity`, which changes Fill a form too; see "As built" 10. The equivalence still holds for inputs with no inline `/Parent`.) Task 3.4 measures whether qpdf names direct widgets at all; they are counted either way, which can only turn away crafted files.

### 4. The turned-away path is the existing one

At read time `makeInspect` already maps any `doubt` to `{ kind: 'unsupported' }`, which the page shows as "Cannot be flattened by this tool" and "<name> cannot be flattened by this tool." with the advice that already lists "a file too large to check". In the job `makeRun` already throws `refusedSentence` for any `doubt`. Nothing in the widget, words, registry or components changes. No sentence names a field, a length or the file.

### Rules for the code

The engine stays a pure function in the worker, with no DOM; no new library, chunk or request; WebAssembly is fetched after a pick as now; the server is untouched. `fields.ts` keeps importing no tokenizer (`check:worker`).

### Page budget, WebAssembly and requests

No page changes; the page budget is untouched. `fields-*.js` changes by a few bytes (recorded in task 6.1). The count is a walk over dictionaries already read, so the qpdf instance count at read time and in the job is unchanged, and so is every request (the uniform-requests spec runs `/flatten-pdf` as now). The one new observable: a crafted file that started a job before now does not, which the Privacy draft's existing sentence ("starting a job tells GitHub the file was not turned away") already covers.

## Threats considered

| Threat | Handling |
| --- | --- |
| A long `/T` on a parent shared by many fields (the reproduced file) | name units × fields counted before any qpdf flattening; past 8 MiB turned away |
| The long node reachable only from `/Fields`, no widget on any page | counted from `reached`; the step runs whenever `plan` would flatten |
| Orphan widgets on pages under a long-named parent, not in `/Fields` | every widget on a page is counted, reached or not |
| A `/Kids` tree deeper than 32 below `/Fields` hiding the shared node | `reachedFieldsOf` reports `cut`; turned away |
| A `/Parent` chain that loops, or is 20,000 nodes long | `fullNameWork` gives `Infinity` at the loop or at step 33; turned away |
| One widget listed on many pages, or a field both on a page and reached from `/Fields` | counted once per reference (one union `Set`), as qpdf names it once per object |
| A direct widget dictionary listed many times under a long-named parent | counted once per page listing, at most 100,000 by `limits.total` (decision 3) |
| Each kid's own `/T` pointing to one shared indirect 512 KB string | resolved and counted at its full length for each kid |
| Many widgets under a long-named parent drawn by PDF.js for the thumbnail | not handled here (Risks); handed to the shared thumbnail cap |
| A `/T` that is an indirect string, binary (`b:`) or not a string | resolved; `b:` counted in bytes as qpdf builds it; anything else counts 0 units but its step still counts |
| The count itself made slow (many nodes, shared `/Kids`, deep chains) | each node climbed once (memoised), each `/Kids` array listed once, stops at the first unit past the bound; tested at 20,000-node chains and 100,000 widgets |
| A hostile file name | never read by the engine; no sentence names it from the engine |
| Malicious content elsewhere in the file | unchanged: the existing bounds, the shared 64 MB dictionary cap, the size budget and `qpdf --check` |

## Risks / Trade-offs

- **A genuine form over the bound is turned away** with "too large to check". At 8 MiB this needs names averaging about 80 units over 100,000 fields, or a very long name on a parent of many fields. Mitigation: the figure is set by measurement and named to the owner (question 1).
- **Deep or looping field trees are now turned away even when qpdf would cope.** No fixture or real form comes near 32 levels (Fill a form recorded its deepest chains; task 4.1 records Flatten PDF's). Owner question 2.
- **The rate depends on qpdf's build.** A new qpdf could name faster or slower; the measurement test (task 3.3) records the time at the bound so a later change can see the drift.
- **PDF.js builds widget names without a bound (already on `main`, not fixed here).** Stage 1 security found that PDF.js's `_constructFieldName` rebuilds each widget's full name with no memo and no limit whenever it draws a page with its annotations: the thumbnail (`src/engines/thumbnail.ts` lines 577 and 584), Crop PDF's measuring and PDF to JPG and PNG. 200 widgets under a shared 1 MB `/T` took 20.7 s and +1.2 GB; 800 took 89 s and +3.3 GB. On `/flatten-pdf` the thumbnail is read beside the plan, so this change does not shield the page from that shape. It is handed to the owner's second fix, the shared thumbnail cap, which must bound widget name work as well as unpacking; task 3.4 records the shape's cost on `/flatten-pdf` after this change. This change's own reproduced file (non-widget kids) does not reach it.

## As built

Measured on the agent's machine (4 cores), each Node figure in a process of its own (`process.resourceUsage().maxRSS` of the whole test process, the file built in that process), each Chromium figure on `/flatten-pdf` of the built site served on its own port (peak RSS of the browser and every process below it, sampled every 100 ms, over the page's baseline after load, about 402 MB).

1. **Before (task 2.2).** On `main` (this branch before the engine change), Flatten PDF's job on `sharedLongName(512 KiB, 2000, 'drawn-widget')` ran 77.5 s at 2.02 GB Node maxRSS (2.22 GB for the process group), then failed with "qpdf could not write the new file (exit 2)." Every new turn-away test failed on that code (the plan was `flatten`); the guards of task 2.3 passed before and after.

2. **The bound: `limits.fullNames` stays 8 MiB (8,388,608 units).** Three shapes, each tuned to a count of exactly 8,388,608 (flattened) and 8,388,609 (turned away, `full-names`); the "short" file is the same shape with one-unit names. Job time and Node maxRSS (two or three runs):

   | Shape | Short names | At the bound | One unit past |
   | --- | --- | --- | --- |
   | plain: a 4,182-unit `/T` over 2,000 kids | 0.27 s, 157 MB | 1.67–1.95 s, 189 MB | turned away |
   | UTF-16 Chinese `/T` (4,182 units) over 2,000 kids | 0.24 s, 173 MB | 2.84–3.32 s, 237–246 MB | turned away |
   | 16 leaves of 524,222 units under 31 empty-named ancestors | 0.09–0.11 s, 228–236 MB | 3.56–4.08 s, 271–331 MB | turned away |

   Every job at the bound stays within 5 s and within 100 MB of the same shape with short names (worst: the deep shape, 4.08 s and +95 MB, both near the rule; part of its memory is the 8 MB file itself, held as strings by the test). So the figure is kept. In Chromium, job after the button: plain 1.35 s (+130 MB; short +86 MB), UTF-16 1.88 s (+186 MB; short +87 MB), deep 2.36 s (+229 to +272 MB; short +69 MB); each "one past" file turned away 0.85–1.8 s after the pick. Stage 1 security's 0.65–1.0 s at 8 MiB was on another machine; the shapes here are slower but under the rule.

3. **A large file with names at the bound.** No 110 MB form is committed; a padded equivalent was made: the plain shape (at the bound, and with short names) with a 105 MiB attached file of seeded random bytes added as an incremental update (110,264,534 bytes). Node, read and job each in its own process: read 5.42 s (short 5.45 s) at 1.195 GB; job 7.88–8.32 s at 1.30 GB (short 6.68–7.04 s at 1.30–1.31 GB). Chromium: ready after 17.9–18.7 s (short 18.2–19.4 s), job 6.9–7.9 s (short 6.9–7.4 s), +1.29 to +1.40 GB over the baseline (short +1.99 to +2.05 GB; the sampling is noisy at this size). Names at the bound add about 1 s to the job and nothing measurable to the peak. This padded file peaks above Flatten PDF's recorded 110 MB form (1.18 GB Node, +0.71 GB Chromium) with short names too, so the difference is the file's own (an incremental update holding 105 MiB of random data), not this change; recorded beside owner question (11).

4. **Crafted files after the fix** (Node, read and job each in its own process; every one turned away, the job with `refusedSentence`, no flattening call):

   | File | Size | Read | Job |
   | --- | --- | --- | --- |
   | 512 KiB `/T` over 2,000 kids, beside a drawn field | 678 KB | 0.30 s, 148 MB | 0.26 s, 145 MB |
   | the same, beside a field asking to be drawn | 678 KB | 0.34 s, 149 MB | 0.25 s, 148 MB |
   | the same, beside a drawn square (no widget) | 678 KB | 0.29 s, 148 MB | 0.24 s, 144 MB |
   | one shared indirect 512 KiB string | 681 KB | 0.27 s, 150 MB | 0.25 s, 149 MB |
   | UTF-16 512 KiB `/T` | 2.25 MB | 0.46 s, 172 MB | 0.37 s, 166 MB |
   | 500 orphan widgets under a 512 KiB `/T` | 623 KB | 0.27 s, 144 MB | 0.22 s, 145 MB |
   | `/Kids` 33 levels deep | 69 KB | 0.07 s, 126 MB | 0.07 s, 127 MB |
   | a 20,000-node `/Parent` chain | 1.47 MB | 1.04 s, 212 MB | 0.89 s, 217 MB |
   | two nodes whose parents loop | 1 KB | 0.04 s, 126 MB | 0.04 s, 126 MB |
   | a direct widget listed on 20 pages under a 512 KiB `/T` | 529 KB | 0.17 s, 133 MB | 0.17 s, 138 MB |

   The reproduced file now ends in 0.26 s at 145 MB in Node, against 77.5 s and 2.02 GB before; on `/flatten-pdf` in Chromium it is turned away (the new end-to-end case).

5. **Direct widgets (task 3.4).** qpdf does not measurably name a direct widget dictionary once per listing: one direct widget in an `/Annots` array shared by 1,000 pages, under a parent with a 7,000-unit `/T` (count 7,011,001), flattened in 1.06–1.16 s at 179 MB, the same as with a one-unit parent name (1.03–1.06 s, 173–178 MB). With 10 listings under a 512 KiB parent, 0.47 s against 0.13 s, which is the one long name of the parent itself in `/Fields`. Direct widgets are counted once per listing all the same (decision 3), which can only turn away crafted files.

6. **PDF.js's widget names on `/flatten-pdf` (task 3.4).** Stage 1 security's shape (200 and 800 drawn text widgets on one page under one parent in `/Fields` whose `/T` is 1 MiB): after this change the plan counts 200 MiB and 800 MiB of name units, so the row is turned away 0.89 s and 1.01 s after the pick, with "Cannot be flattened by this tool". No thumbnail appeared within 300 s and the browser's memory stayed at +93 and +94 MB over the baseline for those 300 s, against 20.7 s and +1.2 GB, and 89 s and +3.3 GB, measured at stage 1 on `main`: on this page the turned-away row stops the thumbnail work. Nothing was changed for PDF.js; every other PDF tool page (thumbnails, Crop PDF's measuring, PDF to JPG and PNG) still meets the shape, which stays handed to the shared thumbnail cap.

7. **Every fixture (task 4.1).** Flatten PDF's read outcome and output for all 127 files under `tests/fixtures/` (pictures and the WebP/TIFF set included; 97 read as damaged or not a PDF, 3 turned away, 27 ready, 4 giving a file, each with a trailer `/ID`) are the same before and after, byte for byte, `/ID` included, with the code of stage 2 round 1. qpdf seeds a new `/ID` from the clock (in one process, `form.pdf` and `flatten-kinds.pdf` get the same `/ID` within a second and a new one 2.5 s later; with `Date.now` fixed, the same `/ID` 2.5 s later and in another process), so both runs, `main`'s engine and this one, used one fixed `Date.now`; two runs of this code also match each other. (A first comparison, in separate processes at different times without a fixed clock, differed only in `/ID` and was wrongly put down to a random `/ID`.) Largest full-name total among the fixtures 314 (`fill-kinds.pdf`; `flatten-kinds.pdf` 154, `form.pdf` 24), deepest `/Kids` level 2 and longest `/Parent` chain 2. Among the test forms: `fieldsFile(20, 1000)` 147,800 (1 and 1), `drawnFieldsForm(80000, …, 20000)` 548,890 (1 and 1), `nestedNamesForm(100000)` 5,724,410 (4 and 4), `nestedNamesForm(2000)` under a 400-unit top name 1,261,893 (4 and 4).

8. **Departures from the plan.**
   - The 100,000-widget guard counts 5,724,410, not about 3.9 million: in the form built (`nestedNamesForm`), every other field is a field node with one widget kid, and qpdf names both the field and its widget, so both are counted (the design's estimate counted one name a field). It still passes with room (68% of the bound). Its plan is checked as `flatten`; the job itself is not run in the suite (100,000 widgets).
   - The "2,000 fields under a parent with a 400-unit `/T`" guard is `nestedNamesForm(2000)` with a 400-unit top name over two page nodes; it flattens.
   - A widget whose `/Parent` chain loops is now reported as `full-names` instead of `widget` (decision 1 placed the count before step 2). `flatten-pdf.test.ts`'s loop test was changed to expect `full-names` and to check the read is still `unsupported`; the file is turned away with the same words as before.
   - qpdf's `--check` passes on the loop file too (it does not climb `/Parent`), so task 2.1's file check covers all the crafted files.
   - End-to-end specs were run against a preview on another port (4327) with a configuration outside the repo, as port 4321 was not to be used.

9. **Built files** (gzip at level 9, after stage 2 round 1). `fields-*.js` 3,987 → 4,040 B; `flatten-pdf-*.js` 5,819 → 5,903 B; `fill-pdf-form-*.js` 6,746 → 6,740 B (its import name changes). No built file added or removed; `/flatten-pdf` 80.0 KB and `/fill-pdf-form` 80.2 KB (was 80.3); most fetched after a pick 2,102.2 → 2,102.3 KB.

10. **Stage 2, round 1: a `/Parent` given inline.** The code and security reviews each found that a node whose `/Parent` is a direct dictionary hid the long name from the count: `fullNameWork` stopped climbing at a `/Parent` that is not a reference, while qpdf's naming climbs through it. Shapes and figures before the fix: 2,000 kids in `/Fields`, each `<< /T (kN) /Parent << /T (x) /Parent 8 0 R >> >>`, over a 65,536-unit `/T`: Flatten PDF's plan `flatten`, job 20.9 s and 750 MB (code review); over 512 KiB (`/Parent << /Parent 8 0 R >>`): plan in 0.34 s, job 90 s and 2.19 GB; and in Fill a form, already on `main`, the read `ready` and the job 76.6 s and 2.06 GB, then qpdf exit 2 (security). Now any `/Parent` present but not a reference gives `Infinity` (from a reference's climb and from a direct widget), so the file is turned away as too large to check, in both tools, at read time and in the job. Tests written first and shown failing: `inlineParents` in `flatten-files.ts` through `turnedAway` (65,536 units over 2,000 kids, and 1 unit over 1 kid, as an inline parent is never counted); a `fullNameWork` case in `fields.test.ts`; Fill a form's read giving `too-large-to-check` on the same shape and its job refused with `changedSentence` within 5 s and no drawing call. A direct widget on a page whose `/Parent` is inline (`directWidgets(…, true)`) was already turned away before (as `widget`, by `widgetSettingsReader`) and is now turned away as `full-names`; its test is a guard, not failing-first. After the fix (Node, read and job each in its own process): the 65,536-unit file 0.21 s read, 0.20 s job, about 140 MB; the 512 KiB file 0.32 s and 0.27 s, about 150 MB; the inline direct widget 0.20 s and 0.19 s, about 135 MB. The random-equivalence test in `fields.test.ts` now says it holds for inputs with no inline `/Parent`. Every fixture's output is unchanged (item 7).
