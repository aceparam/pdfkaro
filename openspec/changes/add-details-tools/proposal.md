## Why

`SPEC.md` "Tool catalogue" lists five more jobs on a file's details and page edges: Edit metadata and Remove metadata (phase 2), and Header and footer, Bates numbering and Edit bookmarks (phase 3). They share two small pieces, one line of text at a page's edge and one read and write of a file's dictionaries, so they are built in one change.

## What Changes

- `/edit-pdf-metadata` (Edit metadata, "Edit and sign", phase 2): title, author, subject and keywords in boxes, written to both places a PDF keeps them.
- `/add-header-footer-to-pdf` (Header and footer, "Edit and sign", phase 3): the visitor's line at the top, the bottom or both, on every page.
- `/bates-numbering` (Bates numbering, "Edit and sign", phase 3): a first number as typed, going up by one a page.
- `/pdf-bookmarks` (Edit bookmarks, "Edit and sign", phase 3): rename, remove or add bookmarks.
- `/remove-pdf-metadata` (Remove metadata, "Protect", phase 2): what a PDF stores about itself, taken out.
- Shared, small: a text option may have to end with a digit; an option's condition may name several values; a form list's box may take any script's letters; a form list may show no page headings; the update writer can replace the trailer.

All five are `held: true` (owner, 11 Dec 2026): the published build has no page, link or sitemap entry for them. Every file is processed in the browser and no network request beyond the site's own files is added. No dependency is added.

Out of scope: typed page ranges, choosing a font, size or colour, moving a bookmark or changing its page, editing other details (dates, program names), cleaning attached files.

## Decisions touched

- Several tools in one change, and phase 3 tools before phase 2 is complete, depart from `openspec/config.yaml`; the launching brief asked for one change for this batch. The tools stay held, so nothing ships early.
- Fonts for other scripts wait for issue #20 (owner, 21 Nov 2026): drawn text takes Western European letters only.
- No password or restrictions on the new file, as for the page tools (owner, 13 Nov 2026).

## Capabilities

### New Capabilities

- `edit-metadata`, `remove-metadata`, `header-footer`, `bates-numbering`, `edit-bookmarks`

### Modified Capabilities

- `tool-registry`: conditions with several values; texts that end with a number; form lists for the whole file
- `privacy`: the draft's words for the five tools

## Impact

New engines, `src/engines/edge-text.ts` and `src/engines/document.ts`, five registry entries, page texts and tests; small additions in `option-values.ts`, `options.ts`, `form-limits.ts`, `form-fields.ts`, `pages.ts`, `ToolWorkspace` and `FormFieldList`. Published pages keep their words; their shared scripts grow by a few hundred bytes at most.
