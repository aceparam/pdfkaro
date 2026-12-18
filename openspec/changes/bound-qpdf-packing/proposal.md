# Proposal

## Why

`bound-stream-unpacking` (CLAUDE.md entry 68) bounded what qpdf **unpacks**, but left `bound-level9-packing` blocking launch. What qpdf **packs** again still has no bound. Planning that change showed the problem is wider than level 9, and it was split by which code does the packing. This change, `bound-qpdf-packing`, covers every qpdf write. `bound-fflate-packing` (our own fflate code) and `bound-png-embedding` (pdf-lib packing PNG pixels) follow it.

Measured in Node with qpdf 12.2, in ms per MiB packed, then the ratio packed:

| Data | level 1 | level 6 (qpdf's default) | level 9 |
| --- | --- | --- | --- |
| each byte one of 2 letters, random | 29, 4.5 | 247, 6.3 | 8,321, 6.6 |
| 2 letters repeating every 2,000 or 20,000 B | 13–21, 4.5 | 228–243, 6.3 | 23–171, up to about 188 |
| 4 letters, random | 21 | 307 | 1,440 |
| random bytes, zeros, short repeats | 4–11 | 6–7 | |

- **Level 1** never passes about 32 ms per MiB. In zlib's level 1 each search follows at most 4 earlier matches; the security reviewer swept skewed, Markov, mutated-repeat and vocabulary shapes.
- **Level 6** reaches about 0.25–0.31 s per MiB on any data of few distinct bytes.
- **Level 9** reaches 8.3 s per MiB.

Data can pack about 188 to 1, so a small file can make qpdf pack hundreds of MiB. Found at stage 1 of the earlier plan:

| Crafted file | Tool | Time |
| --- | --- | --- |
| 1.3 MB, one `/FlateDecode` stream of 240 MiB of the 2,000 B repeat | Compress PDF, level 6 | 55.5 s |
| 3.2 MB, 200 MiB behind `[/FlateDecode]` | `plainCopy`, every page tool, on `main` | 46.2 s |
| 169 KB, a 30 MiB string inside an object stream | Rotate PDF, on `main` | 14.7 s |

That last write packs at level 6 the object text that `plainCopy` leaves unpacked.

This settles the qpdf half of the launch blocker in CLAUDE.md entry 68. It keeps `SPEC.md` "Definition of done, Each tool" ("Progress is visible and Cancel works") true on crafted files. That a small crafted file must not make a job run for minutes is the agent's reading of that blocker, not words in `SPEC.md`. It is a shared fix, not a tool, so it has no catalogue position.

## What Changes

- **Level 1 by default in every qpdf call.** The qpdf wrapper (`createQpdf` in `src/engines/qpdf.ts`) puts `--compression-level=1` (`quickPack`) at the front of every call. A call that does not write a file is unaffected; this was checked on `--show-npages`, `--json`, `--check` and the `/dev/null` check.
- **Level 6 only with a grant.** A per-job packing allowance of 32 MiB plus 8 times the job's input size is held in a new `src/engines/pack.ts`. A write that can say how much it packs asks for a grant. With a grant, the wrapper passes level 6 explicitly, because qpdf keeps a level for the whole instance once a write has used it (measured). Without one, or past the allowance, the write packs at level 1. The grant is a branded type made only in `pack.ts`.
- **Writes that ask for a grant:**
  - **The shared writers that start from a plain copy.** These are `writePageUpdate`, `writePages`, `writeTurned`, Split PDF's part write, and Repair PDF's sweep and final writes. A plain copy holds every stream already packed with plain `/FlateDecode` and no object streams, so such a write packs only the object text (when it generates object streams) and its update. Each charges exactly that: its input plus update when it generates object streams, its update alone otherwise. So Split PDF's many parts keep today's output.
  - **Compress PDF's and Compress to a target size's final writes.** Each charges what it will pack, counted on the listing qpdf it already starts: the `--recompress-flate` units (when that option is kept), the re-pack units, the uncompressed streams' lengths, and the listing's own size as the bound on object text. They lose `--compression-level=9`.
- **Writes that stay at level 1, because what they pack is not known before they run:**
  - `plainCopy`;
  - `rewrite` (Protect with a password, Remove a password, Repair PDF's first copies);
  - Merge PDF's write.
- **Outputs change slightly**, in three places:
  - the compress tools, where level 9 is gone (0.40% larger in all on the fixtures, and +13% and +34% on two small lossless-picture fixtures);
  - Merge PDF, Protect with a password and Remove a password, whose object streams pack at level 1;
  - any tool whose input held uncompressed streams, or streams under unusual filters (packed by `plainCopy` at level 1).

  Every other output stays byte for byte the same on ordinary files. Every changed fixture output is recorded with its size.
- **A guard test:** `--compression-level` appears only in `qpdf.ts`, `compressionLevel` nowhere, and a grant is made only in `pack.ts`. A test captures qpdf's arguments for every engine on a fixture and checks that every write either carries `--compression-level=1` or holds a grant.
- **Tests on every crafted shape above,** each failing first, with an absolute ceiling and a same-run reference.
- **The Cancel test** gets a 24 MiB stored two-letter stream, which packs at level 6 under a grant for about 6–8 s.
- **No page words change.**

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: new requirements for qpdf packing (level 1 by default, level 6 by grant from a per-job allowance) and for its guard.
- `compress-pdf`: "The file is written again without loss" packs at qpdf's default level under a grant, and at level 1 past the allowance; the words "at the highest level" go.

## Impact

- **Code:**
  - `src/engines/pack.ts` (new);
  - `qpdf.ts`: the wrapper, `quickPack`, and the call option for a grant;
  - `plain.ts`, `pages.ts`, `stamp.ts`, `shrink.ts`, `qpdf-json.ts`;
  - the engines that make an allowance and pass it on.

  The worker, the page and the registry do not change.
- **Tools whose output can change:**
  - **Published:** Merge PDF, Split PDF, Extract pages, Delete pages, Reorder pages, Rotate PDF, Compress PDF, Add page numbers, Watermark, Sign PDF, Protect with a password, Remove a password.
  - **Held:** Crop PDF, Resize pages, Compress to a target size, Grayscale PDF, Repair PDF, Flatten PDF, Fill a form, Edit PDF.

  Each changes only as described under What Changes. PDF to JPG and PNG, PDF to text, Extract images, Image to PDF, and WebP and TIFF to PDF write no PDF through qpdf.
- **Tests:**
  - `tests/unit/compress-pdf.test.ts` (the options pin);
  - `qpdf-json.test.ts:226,277` and `tests/e2e/target-files.ts:26` (they import `losslessOptions`; the cache folder moves to `-v2`);
  - `compress-to-target.test.ts`;
  - `bounded-check-steps.test.ts` (its scanner moves into a shared helper);
  - the new guard, argument-capture and timed tests;
  - `tests/e2e/compress-pdf.spec.ts` (the Cancel file);
  - every engine's fixture loop, run and recorded.
- **Fixtures:** unchanged.
- **Built files:** `pack.ts` is imported by `qpdf.ts`, so it is inlined into the files that hold the qpdf wrapper; no new file. A few chunks change by tens of bytes. The most fetched after a pick is recorded.
- **Where the file is processed:** in the browser, as before. No network request is added.
- **Open decisions and owner questions touched:** none. The allowance's numbers and the slightly larger outputs are the agent's call under "The agent decides and ships" (11 Dec 2026), recorded in the design.

## Out of scope

- `bound-fflate-packing`, next, a launch blocker. It covers our own fflate packing: `zlibDeflate` at level 9 and `deflateBands` at level 6, and their callers (Compress PDF and Compress to a target size's lossless pictures, where the level is settled once per picture in the plan; Grayscale PDF; WebP and TIFF to PDF, whose bound is the 2 GiB work budget). It takes the allowance from this change.
- `bound-png-embedding`, after that, a launch blocker for Image to PDF. pdf-lib packs PNG pixels at fflate level 6 inside `embedPng`: a 261 KB crafted PNG takes 14.5 s in Image to PDF. It also reaches Sign PDF, Edit PDF's pictures, and WebP and TIFF to PDF.
- `bound-object-streams`, a launch blocker (qpdf unpacking object streams when it opens a file).
- Packing better than level 6.
