# Proposal

## Why

Phase 2 is being built before the Phase 1 gate, by the owner's decision of 23 Nov 2026 (`CLAUDE.md`, "Phase 2 starts before the Phase 1 gate"), browser tools first, in catalogue order. Crop PDF, Resize pages, Compress to a target size, Grayscale PDF and Repair PDF are merged and archived. The next browser row is **Flatten PDF** (`/flatten-pdf`, "Make smaller and fix", Browser, Phase 2, fifth in its group after Repair PDF).

`SPEC.md` names the tool and nothing else. **The owner decided its scope on 28 and 29 Nov 2026** (`CLAUDE.md: Owner decisions, 28 and 29 Nov 2026`):

- **"Forms and comments"** (28 Nov): form fields are drawn into the page and the form removed; comments, highlights and stamps that have their own drawing are drawn and removed; links keep working; layers, attachments and transparency are left as they are; the "as printed" view is used.
- **"Turn it away"** (28 Nov): a file whose fields qpdf would draw wrongly is turned away before the job with one sentence, with no new dependency.
- **"Keep and say so"** (29 Nov): comments with no drawing of their own (a note with no icon drawing, replies) stay as comments with their words and author, and the page says so.
- **"Remove it"** (29 Nov): a flattened signed file loses the signature's leftover data (`/Perms`, `/DSS`: signer name, reason, certificate, revocation data), keeping only its look.

This plan measured what our qpdf build (`@neslinesli93/qpdf-wasm` 0.3.1, qpdf 12.2.0) does (design, "Measurements"):

- **qpdf flattens annotations that have their own drawing** (`--flatten-annotations=print`): it draws each one into the page as a form XObject, removes it, and, once any field is flattened, removes `/AcroForm` (with its `/XFA`). It costs about what a rewrite costs.
- **It also does things this site cannot hand to a visitor as they are,** each answered by a step of ours or by turning the file away:
  1. it flattens links that have their own drawing, so they stop working;
  2. it draws an annotation that sits in a hidden layer with no layer;
  3. it leaves widgets it cannot draw, popups pointing at removed notes, and tag pointers to removed fields, which keep those fields' names and values in the file;
  4. with `--generate-appearances` (needed whenever a form asks readers to draw its fields), it redraws every text and choice widget on every page itself, reading each widget's settings up its own `/Parent` chain: letters outside Western European ones become `?` with exit code 0; line breaks, centring and combs are lost; a password field is drawn in clear;
  5. its time grows with the square of the `/Annots` entries on one page, counting an annotation listed many times once per listing.

## What Changes

- **A new page, `/flatten-pdf`,** from a new registry entry under "Make smaller and fix", after Repair PDF. One PDF; its row shows the name, page count and size, with the first page's thumbnail. No options. "Flatten and download" works at once.
- **What is flattened:** form fields, and comments and marks that have their own drawing and are set to print, are drawn into the page as they look when printed, then removed with the form: filled-in text, ticks and choices, signature fields' looks, highlights, underlines, strike-outs, notes' icons, free text, stamps, shapes, lines and ink. The words written in a drawn comment are removed. Marks set to print but not shown on screen become visible on screen. Marks set not to print are removed with nothing drawn. Text in the drawing can be searched, including the parts of a long field value that the box hid.
- **What is kept as it is:** links (working, with their own look), attached-file icons with their files, redaction marks not yet applied, media (sound, video, 3D), unknown kinds, and every comment with no drawing of its own, with its words and author (owner, 29 Nov). Bookmarks, document attachments, the document's details, scripts, layers and tags are kept; tags' pointers to removed fields and comments are taken out, and the alternate text of a tag left empty is removed.
- **What is removed with the form:** every field and widget object, the form's settings, signature data (`/Perms`, `/DSS`, signature values: signer name, reason, certificate, revocation data; owner, 29 Nov), and every removed comment object, even where a kept link, a reply, a bookmark or a script still pointed to it.
- **Text under drawn marks stays:** a drawn black box or highlight hides nothing: the text under it can still be found and copied. A redaction mark not yet applied is set aside, not drawn, and does not remove the text either. The page, a result note and the Privacy draft say so, as Crop PDF's do.
- **Fields this tool cannot draw as a reader shows them:** whenever qpdf would draw fields itself, the check covers every widget qpdf will draw, found from every page's `/Annots` and read up its own `/Parent` chain as qpdf reads it, not the form's `/Fields` list. The file is turned away before the job if any such widget: is a password field; holds a character outside the shared Western European set or its font's encoding; has several lines, centring, right alignment or a comb; holds rich text or is formatted by a script; has a `/DA` that is not one plain font-size-colour setting of at most 256 bytes; uses a font the form lacks or one that is not a simple standard font; holds text that cannot be decoded exactly; is not reachable from `/Fields`, or has a looping or too-deep `/Parent` chain; or is a check box or radio button that is on with no drawing. Also a form drawn by XFA alone, and files past the bounds below. No file with `?` for letters or a visible password is ever given.
- **Bounds:** at most 1,000 `/Annots` entries left for the flattening call on one page and 100,000 in all, counted entry by entry (repeats, popups and non-dictionaries included); set-aside entries count toward their own total of 100,000; field text work (each `/DA`, value and `/Opt` entry drawn, summed over widgets) at most 32 MiB, and `/Opt` entries summed over widgets at most 1,000,000. Checked at read time and again before writing; each update's size is estimated against the budget before it is built.
- **Nothing to flatten:** no new file, "There is nothing to flatten in this file." with "No new file was made. It has no form fields, and no comments with a drawing of their own. This tool does not flatten links, bookmarks or attached files." Found only after the main button, as for Remove a password and Repair PDF.
- **No password and no restrictions** on the new file, as for the page tools.
- **Progress:** "Reading the file", then the writes fill the bar to 0.9, the final check to 1.0; Cancel works throughout.
- **The "Make smaller and fix" hub words** gain flattening, the description kept under 155 characters.
- **The Privacy page draft** gains a Flatten paragraph and draft sentences on what the request count can tell (design decision 13).

### Scope

- **One tool,** with two small shared pieces riding along, named in the pull request (either can go first in its own pull request if the panel or the owner prefers, owner question "Shared pieces in tool pull requests"):
  - an optional widget word `unsupportedHeading` in `ToolWidgetWords` (`src/tools/registry.ts`), so the notice reads "report.pdf cannot be flattened by this tool." instead of the shared "is saved in a way this tool cannot read.", which would not be true here; and the file's row says the same in its own words; every other tool unchanged;
  - `readPages(…, { objects: true })` also returns the trailer, and `writePageUpdate` takes optional extra qpdf options and an object-stream mode, both byte-identical for today's callers (`src/engines/pages.ts`, tested in `pages.test.ts`).
- **Out of scope:** layers and transparency (owner, 28 Nov); drawing fields qpdf cannot draw (owner, 28 Nov; fonts for other scripts are issue #20); filling a form (Fill a form, later Phase 2); tagging drawn values (owner question 7); naming the reason a file is turned away, or "nothing to flatten" before the main button (a shared piece, owner question 6); carrying the file into another tool; next steps after the result.

### `SPEC.md` sections

- "Tool catalogue": Flatten PDF, `/flatten-pdf`, Browser, Phase 2, fifth under "Make smaller and fix", scoped by the owner's decisions of 28 and 29 Nov 2026.
- "What we are building": rule 4, honest about limits.
- "Architecture and tech stack": qpdf for page structure; "Rules for the code" 1 to 4. The tech stack table names no library for flattening; qpdf is chosen in the design and the `tool-engines` delta.
- "Tool page anatomy": parts 1 to 7; every state in "States every tool handles".
- "Details that apply everywhere": output names.
- "SEO": "Every tool page"; "Site-wide" (hub words).
- "Privacy, limits and security": "Browser tools"; "Whole site".
- "Build phases": Phase 2, with the owner's decision of 23 Nov 2026.
- "Definition of done": "The test set"; "Each tool": links, bookmarks and text stay intact; form fields are what this tool is asked to change.

## Where files are processed, and new requests

Everything happens in the visitor's browser, in the tool worker. No request carries file contents, a file name, a field name or value, a comment's words or a password. The tool declares `loads: { read: ['qpdf'], job: ['qpdf'] }`. After a pick the page fetches the read set (qpdf and its WebAssembly) and the draw set (PDF.js), whatever the file holds; the job's fresh worker loads the job set with the engine's chunks (`flatten-pdf`, `plain`, `pages`, `qpdf-json`, `inspect`, `qpdf`, `option-values`, as built). No dependency is added and no new shared built file is expected (task 4.2 checks).

**Request differences named,** under the uniform-requests owner question (2), and as owner question 10:

- **at read time,** the qpdf instance count can tell whether a file was damaged or waiting for its password (one to three instances), too large to check (four) or readable (five, whether it is then ready or turned away); it does not follow how many fields or comments a file has (design decision 7, superseded by "As built: stage 2, round 3" 1);
- **starting a job** tells GitHub the file was not turned away;
- **in the job,** a file with nothing to flatten uses four instances, one with something to flatten seven.

## Owner decisions and questions

**Decided by the owner** (`CLAUDE.md: Owner decisions, 28 and 29 Nov 2026`): questions 1 (a to g, as recommended, f = as printed) and 2 ((a), turn the file away) of the first draft; comments with no drawing kept with their words and author; signature data removed, keeping only the look. Nothing blocks building.

**Going ahead on defaults** (listed in the pull request and added to "Questions waiting for the owner"):

3. **Names:** "Flatten PDF", heading "Flatten a PDF", "Flatten and download", `report-flattened.pdf`, the hub words. The agent's choice, for the owner's text review.
4. **Passwords and restrictions dropped,** as for the page tools (13 Nov 2026). Default: drop.
5. **Bounds:** 1,000 entries a page and 100,000 in all for the flattening call; 100,000 set-aside entries; 32 MiB of field text work (now including the most a replaced field drawing unpacks to); 1,000,000 `/Opt` entries; `/DA` at most 256 bytes; and from the stage 2 review 1,000,000 resource names and 20,000,000 entries × names on flattened pages, and 20,000,000 radio-group kids walked (design "As built: stage 2"); and from round 3, at most 50 widget entries redrawn over one shared drawing (design "As built: stage 2, round 3" 2). Each takes under about 24 s at its bound in Node. Default: keep.
6. **One sentence for every reason a file is turned away, and "nothing to flatten" only after the main button.** Default: keep for now.
7. **Tags:** drawn field values and marks are not tagged, so a screen reader may not read them. Default: accept for now, and say so.
8. **Signed files:** flattened (signature data removed, owner, 29 Nov). A flattened signed form keeps only the signature's look, and the page says the signature is removed ("A digital signature is removed; only its look is kept."). Is saying so enough? Default: yes.
9. **Comments' words:** only comments with a drawing of their own lose their words, apart from what is drawn on the page (a free text comment's words are its drawing, so they stay visible and searchable); comments with no drawing keep theirs (owner, 29 Nov). Default: as decided; the words are for the owner's review.
10. **Uniform requests, read time and job start:** the qpdf instance count can tell whether a file was damaged, waiting for its password or too large to check at read time (five instances for every file that can be read), and whether a job's file had anything to flatten (seven instances, or four); since stage 2, round 3 it does not follow how many fields or comments a file has, as every file is judged on one qpdf, with field drawings measured in one call. Starting a job says the file was not turned away. Default: accept for now, and say so on the Privacy draft.

11. **Memory on the largest files** (design "As built: stage 2" 12): measured the shared way, the 110 MB form's job peaks at 1.18–1.19 GB in Node, just under the 1.19 GB ceiling, and the field-heavy worst case at 0.87 GB; in Chromium 0.71 and 0.29 GB over the baseline. Nothing is over a ceiling; the 110 MB form sits at the Node one. Default: accept.

**Touched, not changed:** uniform requests (question 10); signed files (question 8); fonts for other scripts (issue #20); tagged fields of left-out pages (the same tag pointers are cleaned here); the 20,000-page notice; licence, server host, money, analytics, AI tools are not touched. No open decision in `SPEC.md` needs more than its assumed default.

## Capabilities

### New Capabilities

- `flatten-pdf`: what the Flatten PDF tool at `/flatten-pdf` does: choosing one file, passwords, what is flattened, kept and removed, fields it cannot draw, nothing to flatten, bounds on hostile files, every state, nothing uploaded, which requests can differ, keyboard and screen reader, and the words on the page and the Privacy draft.

### Modified Capabilities

- `tool-engines`: "The library for each job". Flattening uses qpdf's own flattening and field drawing, wrapped in our steps, with no pdf-lib.

## Impact

- **New code:** `src/engines/tools/flatten-pdf.ts` (the plan, the updates, the flattening call, the clean-up); `src/engines/fields.ts` (the widget walk as a self-contained pure function, for Fill a form later); `src/content/tools/flatten-pdf.md`; `tests/unit/flatten-pdf.test.ts`, `tests/unit/fields.test.ts`, `tests/unit/flatten-helpers.ts`; `tests/e2e/flatten-pdf.spec.ts`; two fixtures from `make.mjs` (`flatten-kinds.pdf`, `flatten-cannot-draw.pdf`).
- **Changed code:** `src/tools/registry.ts` (the entry, hub words, `unsupportedHeading` in `ToolWidgetWords`) and `tests/unit/registry.test.ts`; `unreadableNotice` in `src/widget/failures.ts` and its test; `readPages` and `writePageUpdate` in `src/engines/pages.ts` and `tests/unit/pages.test.ts`; `src/pages/privacy.astro` and `tests/unit/privacy-page.test.ts`; `tests/fixtures/make.mjs` and `README.md`; `tests/e2e/uniform-requests.spec.ts`, `tool-files.ts`, `performance.spec.ts`; other tools' no-upload forbidden lists (`/flatten-pdf-/`); the `engine-loads` shards.
- **Reused, not copied:** `plainCopy`, `passwordFrom` (`plain.ts`); `readPages`, `writePageUpdate`, `PlainSource` (`pages.ts`); `opening`, `entryText`, `passwordArgsFor`, `callWithArgumentFile` (`qpdf-json.ts`); `cappedWrite`, `oneFileLimit`, `OutputLimit`, `finished` (`qpdf.ts`); `readPdf` (`inspect.ts`); `characterRules['standard-font']` (`option-values.ts`). Not used: `content.ts`, `rewrite`, pdf-lib, PDF.js in the job.
- **Every other tool:** no change in behaviour.
