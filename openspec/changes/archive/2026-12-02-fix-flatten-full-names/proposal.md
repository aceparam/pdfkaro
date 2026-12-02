# Proposal

## Why

This is a fix to a shipped tool, Flatten PDF (`/flatten-pdf`, Phase 2, "Make smaller and fix", after Repair PDF; `CLAUDE.md` entry 35), not a new tool. It takes no catalogue position. It is the first of the owner's "Two fixes before the box drawing (2 Dec 2026)": "after Fill a form, Flatten PDF's full-name limit, then a shared cap on what a thumbnail may unpack, then the drawing of several-line, comb, centred and right-aligned boxes". It is item 1 of `add-fill-pdf-form` design "Found, not changed". It builds on that change's shared readers in `src/engines/fields.ts`, so it is built and merged only after `add-fill-pdf-form` (PR #55) is merged and archived and this branch is rebased on `main` (task 0.1).

qpdf's flattening call (`--flatten-annotations=print --generate-appearances`) works out the fully qualified name of every field it knows (each ancestor's `/T`, joined with "."), from `/AcroForm /Fields` and from the widgets on the pages, whether or not the field is drawn or flattened. Its time and memory follow the total length of those names: a long `/T` on a parent shared by many kids costs that length once per kid. Flatten PDF never builds a full name itself, and its plan counts nothing of this, so a small crafted file runs qpdf for a long time and fails:

- Fill a form's stage 1 security review, reproduced: one ordinary field and a 512 KB `/T` over 2,000 kids that are not widgets took Flatten PDF about 80 s and 2.2 GB, then qpdf exit 2.
- Measured while writing this proposal (Node, this branch, the job alone after the plan was made), one page, 2,000 non-widget kids under one long-named node in `/Fields`:

| What qpdf flattens | `/T` of the shared node | Job time | Node RSS after |
| --- | --- | --- | --- |
| one text field with its own drawing (no field drawing asked for) | 10 units | 0.27 s | 155 MB |
| the same | 16,384 units | 5.0 s | 294 MB |
| the same | 65,536 units | 20.5 s | 760 MB |
| the same, 500 kids | 65,536 units | 4.9 s | 289 MB |
| the same, 1,000 kids | 65,536 units | 9.9 s | 439 MB |
| one text field asking readers to draw it | 65,536 units | 21.2 s | 773 MB |
| no widget at all, one drawn square; the long node only in `/Fields` | 65,536 units | 21.9 s | 776 MB |

The cost is linear in name units times fields (about 150 ns and about 4.5 bytes of memory per unit), and it does not need a widget or field drawing: qpdf names every field in `/Fields` whenever it flattens. The plan today turns every one of these files into a job. `SPEC.md` "Definition of done", "Each tool", and "Privacy, limits and security" ask that hostile files are handled without crashing the tab; Flatten PDF's own spec ("Bounded work on hostile files") asks for time and memory proportional to the file.

## What Changes

- **Flatten PDF's plan counts the full names qpdf will build** before any flattening call, with the shared readers Fill a form added in `src/engines/fields.ts`: `reachedFieldsOf` (every node reached from `/Fields` within 32 levels, and whether the walk was cut short) and `fullNameWork` (each node's full-name length plus the steps of its climb, memoised, linear; a loop or a climb past 32 steps counts as past the bound). The nodes counted are one set: the widget references on pages united with the nodes reached from `/Fields`, so a field that is both is counted once; on top, each direct widget dictionary is counted once per page listing. It runs whenever the plan would flatten, with or without widgets or field drawing, so at read time and in the job (both run `judgeFile`).
- **Past the bound the file is turned away** with Flatten PDF's existing words, as too large to check: at read time the row says "Cannot be flattened by this tool" and the page "<name> cannot be flattened by this tool." with the existing advice (which already names "a file too large to check"); the job throws the existing `refusedSentence`. A `/Kids` tree under `/Fields` deeper than 32 levels that still holds something, and a `/Parent` climb from any counted node that loops or passes 32 steps, are turned away the same way, because qpdf walks and names them with no limit of its own. Widgets on pages with such chains are already turned away today (`widgetSettingsReader`); the new case is nodes in `/Fields` that are not widgets.
- **One new bound, `limits.fullNames`,** in Flatten PDF's own limits, and one new doubt code, `full-names`. Proposed: 8 MiB of name units (security measured 0.65 to 1.0 s at 8 MiB across plain, UTF-16 and deep-ancestor names). At 100,000 fields, Flatten's entry limit, that leaves about 83 counted units a field, its full name and steps together, with parents counted once each: a form of 100,000 fields with full names of about 35 units over 3 to 4 levels counts about 4 million and passes. The exact figure is set by the measurement in task 3.3 and recorded in design "As built". Fill a form's 1 MiB is left as it is (its 2,000-field limit makes it ample there).
- **`fullNameWork` also counts direct widget dictionaries:** its `nodes` widen from references to references or dictionaries, a dictionary counted every time it is given, climbing from its `/Parent`. Flatten PDF gives each direct widget entry once per page listing (at most `limits.total`, 100,000); Fill a form gives references only.
- **A `/Parent` given inline cannot be counted** (found at stage 2 by the code and security reviews): qpdf's naming climbs through a `/Parent` that is a direct dictionary, which has no reference to memoise, so `fullNameWork` now gives `Infinity` for any `/Parent` present but not a reference, from a reference or a direct widget (ISO 32000 requires `/Parent` to be indirect; `widgetSettingsReader` already reads such a widget as unreadable). This is shared, so it **also changes Fill a form** (already shipped): a form whose field nodes have an inline `/Parent` is now turned away as too large to check, where before it was read as ready and its job could run for minutes (security's 2,000 kids over a 512 KiB `/T`: 76.6 s and 2.06 GB, then qpdf exit 2). Given references with no inline `/Parent`, the function returns what it did before (tested).
- **`reachedFields` is removed:** with Flatten PDF on `reachedFieldsOf`, the wrapper has no production caller; its tests use `reachedFieldsOf(…).reached`.
- **Nothing on the page changes:** no new words, notice, failure kind, option, built file or request. The qpdf instance count at read time and in a job is unchanged (the count is a walk over the dictionaries already read).

Out of scope:

- **PDF.js building field names when it draws with annotations** (found at stage 1 security, already on `main`, every PDF tool page): PDF.js's `_constructFieldName` rebuilds each widget's full name with no memo and no limit when it draws a page with its annotations, for the thumbnail (`src/engines/thumbnail.ts` lines 577 and 584), Crop PDF's measuring and PDF to JPG and PNG. Measured: 200 widgets under a shared 1 MB `/T`, 20.7 s and +1.2 GB; 800 widgets, 89 s and +3.3 GB. The reproduced file of this change (2,000 kids that are not widgets) does not reach it, but the page reads such a file's thumbnail before Flatten PDF's plan can turn it away. Handed to the owner's second fix, the shared thumbnail cap, which must also bound widget name work, not only unpacking; task 3.4 records this shape.
- The shared thumbnail cap itself and unpacking field drawings from raw data (the owner's second fix, its own change); the drawing of several-line, comb, centred and right-aligned boxes; `fix-flatten-font-lookup`; any change to Fill a form's behaviour or its 1 MiB.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `flatten-pdf`: a new requirement that the full field names qpdf builds are counted and bounded before any flattening call, with the turn-away at read time and in the job.
- `fill-pdf-form`: its existing "Bounded work on hostile files" requirement now also turns away, as too large to check, a field whose `/Parent` is given inline rather than as a reference (the shared count could not follow it; before, 76.6 s and 2.06 GB, then qpdf exit 2). No new bound or words.

## Impact

- Code: `src/engines/tools/flatten-pdf.ts` (`limits.fullNames`, `Doubt` gains `full-names`, the count in `plan`); `src/engines/fields.ts` (`fullNameWork`'s `nodes` take references or direct dictionaries, and a `/Parent` given inline counts as past the bound; `reachedFields` removed). Fill a form, the other caller of `fullNameWork`, now turns away forms with an inline `/Parent` (stage 2); no other engine changes behaviour.
- Tests: `tests/unit/flatten-stage2.test.ts` (failing-first crafted files), `tests/unit/fields.test.ts` (direct dictionaries, `reachedFieldsOf`), crafted-file helpers in `tests/unit/flatten-files.ts` (its own writer, so `tests/e2e/flatten-pdf.spec.ts` can build the reproduced file in the test), one end-to-end case on `/flatten-pdf`.
- Where the file is processed: in the browser, in the tool worker, as now. No network request is added; no request carries file contents, file names or passwords. Built files: `fields-*.js` already ships with Flatten PDF's reading and job; its size changes by a few bytes.
- Page budget and WebAssembly: unchanged; WebAssembly is fetched after a pick as now.
- Dependencies: none added; `LICENSES.md` unchanged.
- Order: merged after `add-fill-pdf-form` (PR #55); sizes and diffs are measured against `main` once that is merged.

## Open decisions and owner questions touched

- **Flatten PDF defaults, question (5), the bounds** (`CLAUDE.md`, "Questions waiting for the owner"): this adds a bound. Default used: keep the existing bounds and add `limits.fullNames` of 8 MiB, set by measurement. Owner question below.
- **"There is no fixed size limit"** (`SPEC.md` "Privacy, limits and security"): this is a limit on qpdf's work against hostile files, not on file size, as the existing bounds are.
- **"Shared pieces in tool pull requests"**: the small `fullNameWork` extension rides along with the fix that needs it; it changes no other tool's behaviour.

Questions for the owner, put in the pull request as default-keep questions; neither blocks the build:

1. Flatten PDF turns away a form whose full field names, as qpdf builds them, pass 8 MiB (Fill a form's limit is 1 MiB, with at most 2,000 fields). Keep 8 MiB for Flatten PDF, or use one figure for both? Default: 8 MiB for Flatten PDF, figure confirmed by measurement.
2. Flatten PDF already turns away a widget whose parent chain loops or passes 32 steps. Now a form whose `/Fields` tree holds nodes that are not widgets more than 32 levels down, or such nodes whose parents loop, is turned away too, as too large to check, even when qpdf might have flattened it. No fixture or measured real form comes near (recorded in task 4.1). Default: turn away.
