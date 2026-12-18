# Proposal

## Why

`bound-final-check` (CLAUDE.md entry 67, design decision 7) left one launch blocker. Several qpdf writes in a job still unpack streams with no bound of their own, so a crafted file of a few hundred kilobytes can make one write run for seconds to minutes. The writes are:

- `plainCopy`, which every page tool starts from;
- the rewrites in Protect with a password, Remove a password and Repair PDF;
- Merge PDF's `--decrypt --pages`;
- Compress PDF's and Compress to a target size's lossless writing (`--recompress-flate`).

Measured for this proposal and at stage 1 (Node, qpdf 12.2):

| Shape | qpdf's default write | Lossless write |
| --- | --- | --- |
| `/FlateDecode`, 64 MiB | 14 ms | 395 ms |
| `[/FlateDecode]` or `[/Fl]`, 64 MiB | 301–383 ms | 373–406 ms |
| `[/ASCIIHexDecode /FlateDecode]`, 64 MiB | 446–494 ms | 452 ms |
| `/FlateDecode` with `/Predictor 2`, 1 bit, 64 MiB | 1 ms | 8,900 ms |
| `[/FlateDecode]` with `/Predictor 2`, 1 bit | 138–153 ms per MiB | about the same |
| `[/FlateDecode /ASCII85Decode]`, 16 → 64 MiB | 991 ms | |
| the catalog's `/Metadata`, `/FlateDecode`, 512 MiB, in a 522 KB file | 3.5 s, written **uncompressed** (a 537 MB plain copy, +2.2 GB) | |

`--decode-level=none` alone does not stop the unpacking while qpdf compresses streams. Every shape is linear in the file's size, but with ratios up to 1,032 a 1 MB file can still cost a minute a write.

The bound rests on:

- CLAUDE.md entries 66 and 67 (the launch blocker);
- the owner's work-limit decisions of 30 Nov and 1 Dec 2026;
- `SPEC.md` "Privacy, limits and security" (no fixed size limit) and "States every tool handles" ("Too large", "Failed").

## What Changes

- **A re-pack count at reading, on every PDF tool.** After the filter check, the reading counts the work qpdf's default write would spend unpacking:
  - **Which streams:** those qpdf's default write unpacks and packs again. The set is exactly what a pin test finds against qpdf (Flate arrays and spellings, LZW, ASCII85, ASCIIHex and chains of them, with or without `/Crypt`). The catalog's `/Metadata` with any of those filters counts too, the plain `/FlateDecode` name included.
  - **How the work is measured:** in weighted units of unpacked bytes. Predictor bytes weigh 32 and ASCII85 output weighs 3, so a unit costs about the same time whatever the shape.
  - **The dictionary bound first:** each stream's work is bounded from its dictionary. Only when the bounds pass the budget is raw data read and counted, on the reading's own qpdf and after the listing is let go, as a pipeline through every step. Flate is counted by the browser's decompressor; ASCII85, ASCIIHex and LZW by small counters that match qpdf.
  - **The budgets:** 32 MiB plus 64 times the file's size for the work. The metadata is held to 16 MiB plus the file's size, because qpdf holds it uncompressed. The multiplier is checked on scan-shaped and real-producer files before it is fixed.
  - **Past a budget:** the file is turned away with the existing too-many-parts words, before any job.
  - **No qpdf instance or request is added.**
- **Repair PDF** runs the same count on qpdf's view in its job and on pdf-lib's view.
- **Merge PDF's total across files** is the sum of its files' budgets.
- **Compress PDF and Compress to a target size** count, in the job, the weighted work of every Flate stream `--recompress-flate` would unpack, on the qpdf instance that already lists the file's dictionaries, against 256 MiB plus 32 times the file's size.
  - Past it, or when that listing gives nothing, they write with the same options but without `--recompress-flate`. Pictures are still made smaller.
  - A result note says some parts were left as they were. It shows on a result, on an over-target result and beside "could not be made smaller".
- **A guard test** ties the kept-shared-resources sentence on Split PDF, Extract pages and Delete pages to the Privacy draft (a `bound-final-check` left-for-later item).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: new requirements for the re-pack count at reading and in Repair PDF, the counted set and budgets, and Merge's total.
- `compress-pdf`: a new requirement, Flate streams packed again within a budget, with the note.
- `compress-to-target`: the same, counted once per job.
- `privacy`: a new requirement tying the kept-shared-resources sentence to the three pages and the Privacy draft (a guard test).

## Out of scope, each decided by the agent ("The agent decides and ships", 11 Dec 2026)

- **Object streams and cross-reference streams** that every qpdf instance opening the file unpacks whole. Measured at stage 1: a 2 MB file holding 2 GiB of object streams, 3.4 s to read and 12 s to compress.
  - This happens when the file is opened, before any listing, so it needs the early estimate and the first qpdf call redesigned, for protected files too.
  - It moves to its own change, **`bound-object-streams`, which blocks launch**. CLAUDE.md records it so.
- **A cap on progressive JPG scans** for the browser's decoder. The 46 s once measured was qpdf's `--check`, removed in entry 67. No browser figure exists yet.
  - It moves to its own change, `bound-jpeg-scans`, which measures first and **does not block launch**.
  - qpdf's side is closed: `checkWritten` decodes nothing, and the default write leaves DCT and chains holding DCT packed (pinned in task 1.1). pdf-lib embeds JPG bytes without decoding, so Sign PDF's signature costs no decode.
- **Our own bounded pruning** for Split, Extract and Delete under `no`. It changes outputs, not bounds.
  - It moves to its own change, `bound-own-pruning`, and **does not block launch**.
  - It remains a departure from the owner's 13 Nov 2026 "keep what still applies", as in `bound-final-check` departure 9. The three pages and the Privacy draft say what is kept, and the owner's approval of the Privacy draft (issue #7) covers that sentence.
- **The cost of level-9 packing** (stage 2, program manager). qpdf packs every stream it compresses at level 9, which on slow data (two letters) costs about 6.9 s per MB of uncompressed streams in every writing tool, and about 30 s per MB under Compress's `--recompress-flate`, still within its budget. Compress to a target size writes up to three times. Also on `main`.
  - It moves to its own change, **`bound-level9-packing`, which blocks launch**: drop to level 6, or weight uncompressed streams in the count. It is to be recorded in CLAUDE.md at archive.
- **A copy-free raw read** at reading (the 110 MB array file holds about +786 MB against `main`'s +359 MB): its own change, `bound-raw-read-copy`, which does not block launch.
- Any change to the filter check's rules (`fix-filter-chains`).

## SPEC.md, phase and decisions

- **Sections:**
  - "Privacy, limits and security" (no fixed file-size limit; these are work limits on hostile files);
  - "States every tool handles" ("Too large", "Failed");
  - "Definition of done" (output passes `qpdf --check` for the test set, unchanged).
- **Phase:** a shared fix and a launch item, not a tool. It is built during Phase 2 and blocks launch (CLAUDE.md entries 66 and 67).
- **Decisions touched:**
  - The budgets are work limits, like those of 30 Nov and 1 Dec 2026.
  - The too-many-parts words, with no limit or size (owner, 7 Dec 2026).
  - Requests must not depend on the file (22 Nov 2026): no instance is added at reading or in Compress's jobs (decisions 4 and 7).
  - Under "The agent decides and ships" (11 Dec 2026), the agent sets the budgets and splits the three items above, recording each.
- **Where the work happens:** in the browser, in the tool's worker. No network request is added, and nothing of the file, its names or a password leaves the page.

## Impact

- **Code:**
  - new `src/engines/repack.ts` (counting only, no fflate, no `qpdf-json`);
  - a same-instance raw reader in `qpdf-dicts.ts`;
  - `stream-filters.ts` exports its reference walk;
  - `inspect.ts` (readPdf), `repair-pdf.ts`, `shrink.ts`, `compress-pdf.ts`, `compress-to-target.ts`.
- **Weight:** `inspect-*.js` grows by an estimated 2–3 KB gzip, fetched after every pick on every PDF page. The figure is named in the pull request. Loading it late would make requests depend on the file, so there is no smaller alternative and any stop is recorded only.
- **Tests:**
  - the pin test;
  - crafted files for every shape, failing first;
  - differential counter tests against qpdf;
  - scan-shaped and real-producer files that must read as ready;
  - every fixture unchanged;
  - Compress's ordinary outputs byte for byte;
  - the kept-resources guard.
- **Words:** one new result note on the two compress tools, a draft for the owner's page text review (issue #7). The too-many-parts notice is reused.
