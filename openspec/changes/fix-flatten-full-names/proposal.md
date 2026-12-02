# Proposal

## Why

This is a fix to a shipped tool, Flatten PDF (`/flatten-pdf`, Phase 2, "Make smaller and fix", after Repair PDF; `CLAUDE.md` entry 35), not a new tool. It takes no catalogue position. It is the first of the owner's "Two fixes before the box drawing (2 Dec 2026)": "after Fill a form, Flatten PDF's full-name limit, then a shared cap on what a thumbnail may unpack, then the drawing of several-line, comb, centred and right-aligned boxes". It is item 1 of `add-fill-pdf-form` design "Found, not changed".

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

- **Flatten PDF's plan counts the full names qpdf will build** before any flattening call, with the shared readers Fill a form added in `src/engines/fields.ts`: `reachedFieldsOf` (every node reached from `/Fields` within 32 levels, and whether the walk was cut short) and `fullNameWork` (each node's full-name length plus the steps of its climb, memoised, linear; a loop or a climb past 32 steps counts as past the bound). Every widget entry on a page (once each) and every node reached from `/Fields` are counted. It runs whenever the plan would flatten, with or without widgets or field drawing, so at read time and in the job (both run `judgeFile`).
- **Past the bound the file is turned away** with Flatten PDF's existing words, as too large to check: at read time the row says "Cannot be flattened by this tool" and the page "<name> cannot be flattened by this tool." with the existing advice (which already names "a file too large to check"); the job throws the existing `refusedSentence`. A `/Kids` tree under `/Fields` deeper than 32 levels that still holds something, and a `/Parent` climb from any counted node that loops or passes 32 steps, are turned away the same way, because qpdf walks and names them with no limit of its own.
- **One new bound, `limits.fullNames`,** in Flatten PDF's own limits, and one new doubt code, `full-names`. Proposed: 8 MiB of name units (about 1.3 s and 40 MB of qpdf work at the bound by the table above; 100,000 fields, Flatten's entry limit, with names up to about 80 units each, pass). The exact figure is set by the measurement in task 3.3 and recorded in design "As built". Fill a form's 1 MiB is left as it is (its 2,000-field limit makes it ample there).
- **`fullNameWork` also counts direct widget dictionaries,** each time one is listed, climbing from its `/Parent`; Fill a form passes none, so its behaviour is unchanged. Flatten PDF passes the direct widget entries its plan meets.
- **Nothing on the page changes:** no new words, notice, failure kind, option, built file or request. The qpdf instance count at read time and in a job is unchanged (the count is a walk over the dictionaries already read).

Out of scope: the shared cap on what PDF.js unpacks for a thumbnail, and unpacking field drawings from raw data (the owner's second fix, its own change); the drawing of several-line, comb, centred and right-aligned boxes; `fix-flatten-font-lookup`; any change to Fill a form's behaviour or its 1 MiB; PDF.js building field names for thumbnails (it names only widgets it draws, one chain each, so the 2,000 non-widget kids cost it nothing; to be confirmed in task 3.4, not changed here).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `flatten-pdf`: a new requirement that the full field names qpdf builds are counted and bounded before any flattening call, with the turn-away at read time and in the job.

## Impact

- Code: `src/engines/tools/flatten-pdf.ts` (`limits.fullNames`, `Doubt` gains `full-names`, the count in `plan`); `src/engines/fields.ts` (`fullNameWork` takes direct widget dictionaries as an optional argument). No other engine changes behaviour.
- Tests: `tests/unit/flatten-pdf.test.ts` or `flatten-stage2.test.ts` (failing-first crafted files), `tests/unit/fields.test.ts` (direct dictionaries), helpers in `tests/unit/flatten-helpers.ts`.
- Where the file is processed: in the browser, in the tool worker, as now. No network request is added; no request carries file contents, file names or passwords. Built files: `fields-*.js` already ships with Flatten PDF's reading and job; it grows by a few bytes.
- Page budget and WebAssembly: unchanged; WebAssembly is fetched after a pick as now.
- Dependencies: none added.

## Open decisions and owner questions touched

- **Flatten PDF defaults, question (5), the bounds** (`CLAUDE.md`, "Questions waiting for the owner"): this adds a bound. Default used: keep the existing bounds and add `limits.fullNames` of 8 MiB, set by measurement. Owner question below.
- **"There is no fixed size limit"** (`SPEC.md` "Privacy, limits and security"): this is a limit on qpdf's work against hostile files, not on file size, as the existing bounds are.
- **"Shared pieces in tool pull requests"**: the small `fullNameWork` extension rides along with the fix that needs it; it changes no other tool's behaviour.

Questions for the owner (defaults used until answered):

1. Flatten PDF turns away a form whose full field names, as qpdf builds them, pass 8 MiB (Fill a form's limit is 1 MiB, with at most 2,000 fields). Keep 8 MiB for Flatten PDF, or use one figure for both? Default: 8 MiB for Flatten PDF, figure confirmed by measurement.
2. A form whose field tree under `/Fields` is more than 32 levels deep, or whose field parents loop, is now turned away as too large to check, even when qpdf would have flattened it. No fixture or measured real form comes near (recorded in task 4.1). Default: turn away.
