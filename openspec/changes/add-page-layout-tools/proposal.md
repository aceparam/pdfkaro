# Proposal

## Why

Four rows of "Organise pages" in the `SPEC.md` tool catalogue are not built yet: `/add-pages-to-pdf`, `/pdf-pages-per-sheet`, `/pdf-booklet` and `/alternate-mix-pdf`. All four lay pages out for paper: blank pages so chapters start on a front, several pages on a sheet, a folded booklet, and the fronts and backs of a scanned stack put together. They share their reading, two of them share their whole drawing step, and none needs a new library.

They are built together in one change, as the work was given, and each stays held back (`held: true`, `hold-phase-2-tools`): the published build does not change for visitors until the owner releases one.

## What Changes

- **Insert blank pages** (`/add-pages-to-pdf`): the pages are shown as thumbnails with "Blank page after" under each, and a choice "Blank page before page 1". Each blank page is the size and way round of the page before it. Everything in the file is kept.
- **Pages per sheet** (`/pdf-pages-per-sheet`): 2, 4, 6 or 9 pages on each sheet of A4 or Letter, in reading order, scaled to fit. Pages stay text and drawings.
- **Booklet** (`/pdf-booklet`): two pages a side in the order that reads right once printed on both sides and folded, made up to a multiple of 4 with blank pages.
- **Interleave two scans** (`/alternate-mix-pdf`): exactly two PDFs, a page of one then a page of the other, the second read from its last page unless the visitor says otherwise.
- Shared pieces, each the smallest that does the job: a toggle kind `'blank-after'` that can read the tool's options; an optional `maxFiles` rule for a tool that takes only so many files; options below a page list or in a tool of several files no longer take the focus when the files are read (no tool has either today); and a new engine file, `src/engines/sheets.ts`, used by the two sheet tools.

## Impact

- New engines, registry entries, page texts, unit tests for each tool, and one end-to-end test file for the four.
- `src/tools/registry.ts`, `src/widget/toggles.ts`, `src/widget/options.ts` (a comment), `src/widget/option-values.ts`, `src/hooks/useToolRun.ts`, `src/components/ToolWorkspace/ToolWorkspace.tsx`, `src/components/PrivacyDraft/PrivacyDraft.astro` (held paragraphs only). Every existing tool works as before.
- No new dependency, no change to the Content Security Policy, no new kind of request.
