# Proposal

## Why

This is a shared security fix for every tool that writes PDFs. It is not a new tool and has no place in the catalogue. It is the first half of the launch item that `CLAUDE.md` entry 66 left open ("`bound-final-check` ... blocks launch"), started by the owner's "Start bound-final-check" (17 Dec 2026).

A job hands the visitor's file to qpdf several times after the reading. Two of those calls read every page's drawing with no bound of their own, so small crafted files cost minutes or gigabytes. Measured for this plan with the site's qpdf 12.2 WebAssembly build in Node, one fresh instance per call:

- **The final `qpdf --check`.** Every writing tool runs it on its result. Protect, Remove a password and Repair also run it on their input. It unpacks every stream it can, once for each time a page's `/Contents` names it, and parses every page's drawing.
  - 4 pages naming one 16 MiB stream of `0 0 m ` ten times each (a few KB): 168 s.
  - The same with spaces: 14.7 s and +448 MB.
  - Entry 66's 18 KB file: +1.08 GB, then `bad_alloc`.
  - It also decodes every JPG, with no scan limit: 662 KB → 46 s; behind one Flate step, 1.7 KB → 20.6 s. Sign PDF's signature JPG reaches it.
- **Page selection (`--pages`).** Merge PDF, Split PDF, Extract pages, Delete pages and Reorder pages use it. qpdf's default `--remove-unreferenced-resources=auto` parses the selected pages' drawings, and their forms', whenever its walk finds shared resources. That includes any `/Pages` node that holds `/Resources` (stage 1, security).
  - On the 4-page file with one shared `/Resources`, selecting two pages took 89.7 s.
  - A 7 KB file with `/Resources << >>` on the root and ten references a page: 18.7 s.
  - With `--remove-unreferenced-resources=no`: 3 ms.

The other half of entry 66, streams that qpdf unpacks and packs again, moves to its own change, `bound-stream-unpacking`. Those are:

- one-step filter arrays, LZW and `/Crypt` steps in `plainCopy`, the rewrites and Merge;
- every Flate stream under Compress's `--recompress-flate`;
- predictors costing 4 to 24 times more time per byte;
- ASCII85's 4-to-1.

Stage 1 security measured enough shapes there to need its own cost model, request plan and review. It stays a launch item that blocks launch.

It refines `SPEC.md` "Privacy, limits and security" (browser tools and hostile files), "Definition of done" and "Rules for the code" 2 to 4.

## What Changes

- **One structural check in place of `qpdf --check` in every job.**
  - A shared `checkWritten(qpdf, path, passwordArgs)` in `src/engines/qpdf.ts` replaces all ten in-job `--check` calls: `writePages`, `writeTurned`, `writePageUpdate`, `writeUpdate`, Split's parts, Protect's two, Remove a password's, and Repair's two.
  - It runs qpdf with `--decode-level=none --stream-data=preserve` and writes to `/dev/null`. qpdf reads every object, the cross-reference table, the trailer, the encryption and the password, but unpacks no stream and parses no drawing.
  - On all 34 fixtures it gives the same exit code as `--check`, in no more time. On the crafted files it takes 1 to 4 ms.
  - Tests keep running real `qpdf --check` on every tool's output in Node, so every spec line "the result passes `qpdf --check`" still holds and is still tested.
- **Page selection never parses drawings without a bound.**
  - Merge PDF and Reorder pages keep every page, so pruning resources gains nothing. They always pass `--remove-unreferenced-resources=no`.
  - Split PDF, Extract pages and Delete pages keep only some pages. There pruning keeps parts small when pages share one resources dictionary, as LibreOffice writes. These three ask a new shared step, `pruneMode` in `src/engines/page-resources.ts`, imported by those engines only:
    - It walks the plain copy's listing exactly as qpdf's own test does. With nothing shared, the answer is `auto`, and qpdf parses nothing.
    - With sharing, it counts the drawing qpdf would parse: each page's `/Contents` streams once per reference, and the forms its resources name, once per page. The count uses the browser's decompressor, with a stop at a fixed 24 MiB.
    - Within the budget the answer is `auto`. Past it, or on any doubt, the answer is `no`. `no` gives correct files that keep the unused shared resources: larger parts, never a failure.
    - Each of those jobs always starts the same qpdf instances, whatever the file.
- **Repair PDF's "nothing to repair".** It can no longer rely on `--check` finding damaged stream data. A file is sound when all of these hold:
  - the structural check is clean and prints nothing;
  - the header and `%%EOF` are in place;
  - the tree passes;
  - the plain copy is written with no warning;
  - the sweep changes nothing.
  
  Every file goes through the same steps, so the qpdf instance count still does not tell whether the sweep changed anything. A file whose only fault is a corrupt JPG, which `--check` used to catch, is now "nothing to repair". Repair PDF is held.
- **Tests.** Failing-first unit tests:
  - each crafted shape through every engine that checks its result or selects pages;
  - every fixture's outputs byte for byte as before;
  - a guard that no engine passes `--check`;
  - each checker instance's call order pinned.
  
  One e2e on Rotate PDF with the crafted file, under the no-upload watch.

Out of scope, each with its reason:

- **Streams qpdf unpacks and packs again** (above): `bound-stream-unpacking`, next.
- **The browser's own JPG decoding** in the compress tools (a scan-count cap, entry 30), and PDF.js's, which the thumbnail cap bounds.
- **Fill a form's and Flatten PDF's qpdf drawing calls** (`--generate-appearances`, `--flatten-annotations`), and `--rotate`. Measured at 2 to 37 ms on these shapes. Their field drawings are already counted (entries 44, 49, 51).
- **`losslessOptions`' `--remove-unreferenced-resources=yes`.** It applies only to page selection. Measured at 62 to 116 ms on the shared shape.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: new requirements for the shared structural check and page selection.
- `repair-pdf`: "nothing to repair" without `qpdf --check`, and the final check on the result.

## Impact

- **New file:** `src/engines/page-resources.ts` (`pruneMode`), imported by the Split PDF, Extract pages and Delete pages engines.
- **Changed:**
  - `src/engines/qpdf.ts` gains `checkWritten`;
  - `plain.ts` (`writePages` and `keepPages` take the mode), `pages.ts`, `qpdf-json.ts`, `split-pdf.ts`, `extract-pdf-pages.ts`, `delete-pdf-pages.ts`, `rearrange-pdf-pages.ts`, `merge-pdf.ts`, `protect-pdf.ts`, `unlock-pdf.ts`, `repair-pdf.ts`.
- **No change to:** the reading, registry, dependencies, `LICENSES.md`, or pages before a pick. The Split PDF, Extract pages and Delete pages page text and the Privacy draft gain one sentence each (As built, departure 9).
- **qpdf instances:**
  - Split, Extract and Delete jobs start two more instances for every file (the listing and the raw read), always.
  - Repair's job makes a repair's instances for a sound file.
  - The site's own files fetched in each phase stay the same for every file.
