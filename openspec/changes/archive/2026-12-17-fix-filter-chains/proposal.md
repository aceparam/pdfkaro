# Proposal

## Why

This is a shared security fix for every tool that reads PDFs. It is not a new tool and has no place in the catalogue. It is a launch item: every Phase 1 PDF tool is exposed. It is the owner's "go ahead with the filter chains fix" (17 Dec 2026), recorded under "Left for later" in `CLAUDE.md` entries 31 and 51.

Every PDF tool reads a file with qpdf (`readPdf`), then hands it to qpdf again in the job: `plainCopy` (qpdf's default write) for the page tools, a `rewrite` for Protect and Remove a password, `--pages` for Merge, and a final `qpdf --check` of the result in every writing tool. qpdf unpacks some streams in those calls without any limit of its own. Two kinds of crafted stream make a tiny file cost seconds and gigabytes. They were measured for this plan with the site's qpdf 12.2 WebAssembly build in Node:

- **Several unpacking steps in one stream.** A filter array with two or more unpacking steps, such as `[/FlateDecode /FlateDecode]`, multiplies their ratios. A 1,016-byte file holding 256 MiB of zeros under two Flate layers takes 1.7 s in `plainCopy` and 4.7 s (+531 MB) in `qpdf --check`. `CLAUDE.md` entry 51 recorded 7.8 s from 2.8 KB. Three layers would take hours. The abbreviated names (`[/Fl /Fl]`) and Flate over RunLength behave the same; `plainCopy` leaves RunLength alone, but `--check` unpacks it.
- **A huge predictor row.** Decode parameters with `/Predictor` 2 or more make qpdf hold rows of `Columns × Colors × BitsPerComponent / 8` bytes, a few rows at once. A 499-byte file (`/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 500000000 >>`) adds 1.48 GB in `qpdf --check`; `plainCopy` leaves that shape alone. The same parameters under a one-item array `[/FlateDecode]`, or under `/LZWDecode`, add 0.46 to 1.0 GB in `plainCopy` as well. `/Columns 5000000 /Colors 100 /BitsPerComponent 16` adds 1.39 GB.

`qpdf --check` unpacks every stream it can, whatever `--decode-level` says (measured). So the only place to stop these files before qpdf unpacks them is before the job. Every PDF tool already lists every dictionary when it reads a file (the page-tree check, `CLAUDE.md` entry 59), and the listing holds every stream's `/Filter` and `/DecodeParms`.

It refines `SPEC.md` "Privacy, limits and security" (browser tools and hostile files), "States every tool handles" (Too large), "Definition of done" and "Rules for the code" 2 to 4.

## What Changes

- **A filter check at reading.** After the listing, before the page-tree walk, a new pure step (`src/engines/stream-filters.ts`) reads every stream dictionary in the listing. It turns the file away when any stream:
  - has two or more unpacking steps (`/FlateDecode`, `/LZWDecode`, `/RunLengthDecode` and their short names `/Fl`, `/LZW`, `/RL`) in its filter array, wherever they sit; or
  - has a Flate or LZW step and any decode-parameters dictionary with a whole-number `/Predictor` of 2 or more whose row is over 4 MiB (`Columns × Colors × BitsPerComponent / 8`, defaults 1, 1 and 8). This bound covers the largest row the PDF format describes: 65,535 columns × 32 colours × 16 bits. Every dictionary in `/DecodeParms` counts, whether it is a dictionary or in an array, and whatever its position, because qpdf applies them loosely (measured: a lone filter name with a parameters array, and a filter array with a parameters dictionary, are both unpacked). A `/Predictor`, `/Columns`, `/Colors` or `/BitsPerComponent` present but not a whole number of at least 1 is also turned away (crafted files only).
- **Repair PDF's own routes.** A damaged file qpdf cannot list is read by pdf-lib, and pdf-lib's bytes then go to qpdf, which would unpack the same streams. Repair PDF runs the same rules on what pdf-lib read, at reading and in its job, before those bytes reach qpdf (stage 1, architect). A file qpdf reads in the job but the reading could not list has qpdf's own view listed and judged on the job's checking qpdf before qpdf checks or rewrites it; one qpdf still cannot list goes the pdf-lib route (stage 1, security).
- **The outcome and words.** Such a file gets the existing "too many parts inside for this tool to check" notice (`unsupported`, `too-many-parts`), with no Repair link, on every PDF tool. No page words change. A new reading state, `packed`, records why; Repair PDF now turns away any reading given as too many parts, whatever the reason.
- **Jobs.** The page runs a job only on files read as ready, so the reading's check covers every job a visitor can start. Jobs that already call `readPdf` (PDF to JPG and PNG, PDF to text, Fill a form's and Flatten PDF's reading) get the check for free. No new qpdf listing is added to any other job.
- **Tests.** Failing-first unit tests for each shape against `readPdf` and the check itself; every fixture reads exactly as before; `engine-loads` unchanged; one crafted shape picked in the browser on one PDF tool page.

Out of scope, each with its reason:

- **One unpacking step, met many times or with a large ratio.** Every writing tool's final `qpdf --check` unpacks each stream it can, once per reference from a page's `/Contents`, with no bound of its own. A lone Flate stream holding 1,000 times its size costs 2.9 s for 256 MiB, but it does not stay linear in the file's size: pages may share a drawing (the 120,000-page fixture does), so a 27 KB file of 50 pages naming one 16 MiB stream 10 times each reads as ready and makes Rotate PDF's final check take about 80 s (+443 MB), and an 18 KB file naming it 200 times on one page grows the check by 1.08 GB and then fails (stage 1, security). None of this can be judged from the listing's dictionaries.
- **JPG data inside `--check`.** qpdf stops at once on corrupt or oversized JPG headers, but it decodes a valid progressive JPG with no scan limit: an 8,192² greyscale JPG of 5,000 repeated scans (662 KB) passes `--check` in 46 s. One Flate, LZW or RunLength step in front of `/DCTDecode` (`[/FlateDecode /DCTDecode]`, which real files use and the rules let through) hides the repeated scans: a 1,708-byte file holding 2,000 scans makes `--check` take 20.6 s, a 3,148-byte file holding 6,000 scans 61.7 s, linear in scans × pixels at about 0.36 bytes a scan (stage 2, security). The same shape reaches `--check` through Sign PDF's signature JPG. Already on `main`; Cancel ends the worker, and the page is not blocked.
- **One unpacking step in a job's other qpdf calls.** `plainCopy` and the qpdf rewrites (Protect, Remove a password, Repair's `--decrypt`) also unpack a one-step filter array, or one step beside `/AHx` or `/A85`: `/Filter [/FlateDecode]` over 256 MiB of zeros (a 261 KB file) costs `plainCopy` 2.1 s at flat memory, about 8 s per MB of file at a 1,000-to-1 ratio (stage 2, security). A lone `/FlateDecode` name is left alone (2 ms).
- **The follow-up for all of these, a launch item:** `bound-final-check` bounds by time and memory, not by file size, every qpdf call in a job that unpacks streams (`plainCopy`, the rewrites and the final `qpdf --check`), or replaces them. It is named in this change's design and goes into `CLAUDE.md` as a launch item. It is the same kind of harm as this change, from smaller files.
- **Inline pictures** are not streams; qpdf does not unpack them.
- **A job sent for a file never read as ready.** The page never sends one. Adding a listing to every job would cost up to +3.5 s on the 120,000-page file.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: the filter check at reading, its rules, its outcome, and which steps run it.

## Impact

- **Code:**
  - new `src/engines/stream-filters.ts` (pure; at run time it imports only `isRef` and `isDict` from `qpdf-dicts.ts`);
  - `src/engines/inspect.ts` (`readPdf` runs it after the listing; new `TreeState` `packed`);
  - `src/engines/tools/repair-pdf.ts` (turns away any too-many-parts reading; runs the rules on what pdf-lib read);
  - `scripts/check-worker.mjs` (the check is in `inspect-*.js` only and imports only `qpdf-dicts.ts`; the shared decoder's marker changes from `/RunLengthDecode`, which the check now also spells, to its own step name `asciihex`);
  - `tests/unit/` (a new test file and shared builders);
  - `tests/e2e/` (one crafted pick).
- **Where files are processed:** in the browser, in the tool worker. No network request is added; no request carries file contents, names or passwords.
- **Built files and weight:** no new built file. `inspect-*.js` grows by an expected 0.5 to 1 KB gzip, fetched after every pick on every PDF tool page; nothing changes before a pick. When WebAssembly is fetched is unchanged, and so are the qpdf instance counts.
- **Dependencies:** none.
- **Page words and Privacy draft:** unchanged.
- **Owner decisions used:** the 11 Dec 2026 "The agent decides and ships". Choices made under it are listed in the design: reusing the too-many-parts words, the 4 MiB row bound, and no job-time listing.
