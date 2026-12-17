# Proposal

## Why

This is a shared security fix for every tool that writes PDFs. It is not a new tool and has no place in the catalogue. It is the launch item `CLAUDE.md` entry 66 left open ("`bound-final-check` ... blocks launch") and the owner's "Start bound-final-check" (17 Dec 2026).

A job hands the visitor's file to qpdf several times after the reading. Some of those calls unpack streams or read page drawings with no bound of their own. Small crafted files therefore cost minutes or gigabytes. Measured for this plan with the site's qpdf 12.2 WebAssembly build in Node:

- **The final `qpdf --check`.** Every writing tool runs it on its result (and Protect, Remove a password and Repair on their input or output). It unpacks every stream it can, once for each time a page's `/Contents` names it, and parses every page's drawing.
  - 4 pages naming one 16 MiB stream of `0 0 m ` ten times each (a file of a few KB): 168 s.
  - The same with spaces: 14.7 s and +448 MB.
  - Entry 66's 18 KB file: +1.08 GB, then `bad_alloc`.
  - It also decodes every JPG, with no scan limit: 662 KB → 46 s. Behind one Flate step: 1.7 KB → 20.6 s. Sign PDF's signature JPG reaches it too.
- **Page selection (`--pages`).** Merge PDF, Split PDF, Extract pages, Delete pages and Reorder pages use it. qpdf's default `--remove-unreferenced-resources=auto` parses every page's drawing (and forms') whenever pages share a resources dictionary. On the same 4-page file with one shared `/Resources`, selecting two pages took 89.7 s. With `--remove-unreferenced-resources=no` it took 3 ms.
- **The plain copy and the qpdf rewrites.** These are `plainCopy` and the rewrites in Protect, Remove a password and Repair. They unpack and pack again every stream whose filter qpdf does not leave as it is:
  - a one-item array `[/FlateDecode]` (or `[/Fl]`, or Flate behind `/ASCIIHexDecode` or `/ASCII85Decode`), measured;
  - `/LZWDecode` (seen attempted).
  
  A 261 KB file holding 256 MiB of zeros under `[/FlateDecode]` costs 1.7 to 2.5 s, about 8 s per MB of file, at flat memory. A lone `/FlateDecode` or `/RunLengthDecode` name, and Flate with a predictor, are left alone (2 to 26 ms).

`fix-filter-chains` (entry 66) already stops several unpacking steps in one stream and huge predictor rows at reading. This change bounds what is left.

It refines `SPEC.md` "Privacy, limits and security" (browser tools and hostile files), "States every tool handles" (Too large), "Definition of done" and "Rules for the code" 2 to 4.

## What Changes

- **One structural check in place of `qpdf --check` in every job.** A shared `checkWritten` in `src/engines/qpdf.ts` replaces all ten in-job `--check` calls (`writePages`, `writeTurned`, `writePageUpdate`, `writeUpdate`, Split's parts, Protect, Remove a password, Repair's two). It runs qpdf with `--decode-level=none --stream-data=preserve` and writes to `/dev/null`. qpdf reads every object, the cross-reference table, the trailer and the encryption, but unpacks no stream and parses no drawing.
  - On all 34 fixtures it gives the same exit code as `--check`, at no more time.
  - On the crafted files above it takes 1 to 3 ms.
  - Tests keep running real `qpdf --check` on every tool's output in Node, so every spec line "the result passes `qpdf --check`" still holds and is still tested.
- **Page selection never parses drawings without a bound.**
  - Merge PDF and Reorder pages keep every page, so pruning resources gains nothing. They always pass `--remove-unreferenced-resources=no`.
  - Split PDF, Extract pages and Delete pages keep only some pages, where pruning keeps parts small (a file whose pages share one resources dictionary, as LibreOffice writes). They ask a new shared step, `pruneMode` in `src/engines/page-resources.ts`.
    - It lists the plain copy (capped) and looks for shared resources as qpdf does. With none, qpdf parses nothing, so the answer is `auto`.
    - With sharing, it counts the drawing qpdf would parse: each page's `/Contents` streams and the forms its resources name, once per page that names them, measured by the browser's own decompressor with a stop. Within `32 MiB + 2 × the plain copy` it answers `auto`; past it, or on any doubt, `no`.
    - `no` gives correct files that keep the unused shared resources: larger parts, never a failure.
- **Streams the plain copy packs again are bounded at reading.** After the filter check, every PDF tool's reading finds the streams qpdf would unpack and pack again in a job: a filter of only generalized steps that is not a single `/FlateDecode`, `/Fl`, `/RunLengthDecode` or `/RL` name. It measures their unpacked size with a stop: A85 and AHx are decoded, LZW and RunLength are counted without output, and Flate goes through the browser's decompressor.
  - Past `256 MiB + 64 × the file's size` in all, the file is turned away with the existing too-many-parts words and a new reading state, `recoded`.
  - A file with no such stream, or whose worst case fits the budget, adds no qpdf instance and no time.
- **Repair PDF's "nothing to repair".** It can no longer rely on `--check` finding damaged stream data. A file is now sound when all of these hold:
  - the structural check is clean, prints nothing, and the header and `%%EOF` are in place;
  - the tree passes;
  - the plain copy is written with no warning;
  - the sweep changes nothing (no stream replaced, no page entry removed, no tree fix).
  
  A sound file now costs a plain copy and a sweep before "nothing to repair". Repair PDF is held.
- **Tests.** Failing-first unit tests:
  - each crafted shape through every writing engine's job, and through the readings;
  - every fixture's outputs byte for byte as before;
  - real `qpdf --check` on every output, as today;
  - a guard that no engine calls `--check`.
  
  One e2e on Rotate PDF with the crafted repeated-drawing file, under the no-upload watch.

Out of scope, each with its reason:

- **The browser's own JPG decoding** in Compress PDF and Compress to a target size (a scan-count cap, `CLAUDE.md` entry 30), and PDF.js's, which the thumbnail cap bounds.
- **Fill a form's and Flatten PDF's qpdf drawing calls** (`--generate-appearances`, `--flatten-annotations`). Measured at 2 ms on the shapes here. Their field drawings are already counted (entries 44, 49, 51).
- **Inline pictures** are not streams.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: new requirements for the shared structural check, page selection, streams packed again, and the reading state `recoded`.
- `repair-pdf`: "nothing to repair" without `qpdf --check`, and the final check on the result.

## Impact

- **New files.**
  - `src/engines/page-resources.ts` (`pruneMode`). Loaded by the Split, Extract, Delete jobs through `plain.ts`. It is inlined into `plain-*.js` unless the build splits it.
  - `src/engines/recoded.ts` (`recodedProblem`). Imported by `inspect.ts`, so it is in `inspect-*.js`, after every PDF pick. Planned +2.5 KB gzip, stop at 4 KB.
- **Changed.**
  - `src/engines/qpdf.ts` gains `checkWritten`.
  - `plain.ts`, `pages.ts`, `qpdf-json.ts`, `inspect.ts`, `split-pdf.ts`, `merge-pdf.ts`, `protect-pdf.ts`, `unlock-pdf.ts` and `repair-pdf.ts` change their calls.
  - `rawBatches`/`readRawStreams` move from `qpdf-json.ts` to `qpdf-dicts.ts` (re-exported, callers unchanged), so the reading can use them without the update writer.
- **No change to:** page words, registry, dependencies, `LICENSES.md`, requests (the browser's decompressor fetches nothing, and qpdf is already loaded), or pages before a pick.
- **qpdf instance counts** change only:
  - at reading, for files with streams to measure (one more);
  - in Split, Extract and Delete jobs (one listing, plus raw batches when pages share resources);
  - in Repair, for sound files.
