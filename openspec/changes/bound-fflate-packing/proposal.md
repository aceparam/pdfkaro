# Proposal

## Why

`bound-qpdf-packing` (CLAUDE.md entry 69) bounded every qpdf write. It left a second packer, our own code on fflate, as a launch blocker: `bound-fflate-packing`. Our engines deflate through one writer, `ZlibWriter` in `src/engines/zlib.ts`, at fixed levels the file cannot change:

| Caller | Level | Tool | Published |
| --- | --- | --- | --- |
| `zlibDeflate` from `encodeLossless` (`shrink.ts`) | 9 | Compress PDF, Compress to a target size | Compress PDF yes; Compress to a target size held |
| `zlibDeflate` in `grayscale-pdf.ts` (edited drawing streams) | 9 | Grayscale PDF | held |
| `zlibDeflate` in `webp-tiff-to-pdf.ts` (profiles, alpha, RGB) | 9 | WebP and TIFF to PDF | held |
| `deflateBands` in `webp-tiff-to-pdf.ts` (TIFF page bands) | 6 | WebP and TIFF to PDF | held |
| the PNG writer in `png.ts` | 1 | Extract images | held |

Measured in Node through `ZlibWriter` (fflate 0.8.3), ms per MiB of data in, then the ratio packed (4 MiB per shape):

| Data | level 1 | level 6 | level 9 |
| --- | --- | --- | --- |
| each byte one of 2 letters, random | 49, 5.2 | 283, 6.3 | 5,368, 6.8 |
| 2 letters repeating every 2,000 B | 19, 5.3 | 233, 6.4 | 27, 184 |
| 2 letters repeating every 20,000 / 32,000 B | 26–30, 5.2 | 257–279, 6.3 | 198–336, 110–123 |
| bytes 0 or 255, random (a two-valued picture) | 32, 5.2 | 268, 6.1 | 5,165, 6.5 |
| photo-like (smooth with noise) | 51, 1.5 | 60, 1.5 | 59, 1.5 |
| random bytes, zeros, short repeats (earlier run, 1 MiB) | 11–40 | 14–57 | 11–30 |

- **Level 1** never passed about 51 ms per MiB.
- **Level 6** reaches about 0.28 s per MiB on data of few distinct bytes. Unlike qpdf's zlib, fflate's level 6 does not find long repeats, so its cost per MiB in stays near 0.28 s whatever the shape.
- **Level 9** reaches 5.4 s per MiB on two-valued data, which packs only about 5 to 1 in the visitor's file, so about 27 s per MB of file.

The data our writers pack is decoded from the visitor's file, which can hold it packed up to about 184 to 1. Worst crafted inputs, estimated from these figures, each bounded only by the tool's own caps:

- **Compress PDF (published):** a lossless picture of two-valued pixels drawn at twice 150 ppi, so it is scaled down by half and stays two-valued, packs at level 9: about 5.2 s per MiB of scaled pixels. Each picture holds up to 50,000,000 pixels (`maxPixels`). A 1.3 MB file of a few such pictures can take about 30 s or more; many pictures more.
- **Compress to a target size (held):** the same pictures, encoded in its measuring pass and again in up to three writes.
- **Grayscale PDF (held):** an edited drawing stream of up to 64 MiB of two-valued string text packs at level 9: up to about 340 s for 64 MiB, from a file about a fifth of that.
- **WebP and TIFF to PDF (held):** a TIFF page of up to 256 MiB of two-valued samples packs at level 6: about 72 s, from a small file, within its 2 GiB decoding budget.
- **Extract images (held):** already level 1.

This keeps `SPEC.md` "Definition of done, Each tool" ("Progress is visible and Cancel works") true on crafted files, as the qpdf half did. That a small crafted file must not make a job run for minutes is the agent's reading of entry 68's blocker, not words in `SPEC.md`. It is a shared fix, not a tool, so it has no catalogue position.

## What Changes

- **Level 1 by default in every fflate deflate an engine runs.** `ZlibWriter` takes an optional grant in place of a level: level 6 when the grant has a use left, level 1 otherwise. Levels 9 and literal levels leave engine code; the level types narrow to `1 | 6`.
- **Grants are instances made in `pack.ts`,** with private remaining bytes and uses. qpdf takes only single-use grants (`spendGrant`, unchanged for `qpdf.ts`); `ZlibWriter` takes only deflate grants, which may have several uses and throw a fixed sentence when a push passes their bytes. `ZlibWriter` imports the grant as a type only, so `zlib.ts` gains no run-time import, `pack.ts` stays inside the qpdf wrapper's file, and no page fetches anything new.
- **The same per-job allowance as qpdf,** made once before the first deflate and passed to the final qpdf write:
  - **Compress PDF:** each lossless picture asks for its scaled unpacked size after it decodes.
  - **Compress to a target size:** its plan settles each lossless picture's level once (one deflate grant covering every encode of it), so measured and written sizes agree.
  - **Grayscale PDF:** each edited drawing stream asks for its length.
  - **WebP and TIFF to PDF:** no allowance; it always packs at level 1.
  - **Extract images:** the PNG writer stays at level 1.
- **Volume budgets, because level 1 alone is about 29 ms per MiB and 2 GiB of it takes about 59 s:**
  - **Compress PDF** gets a job-wide lossless work budget counted from dictionaries before any raw data, as Compress to a target size's plan does; pictures past it are left as they were.
  - **WebP and TIFF to PDF and Extract images** charge what they pack against their existing 2 GiB work budget, refusing with the existing over-budget words where the size is known from headers.
  - Each is sized so its worst shape stays under 30 s in Node.
- **Outputs change slightly.** Level 6 against 9 is about 7% larger on two-valued data and the same on photos. WebP and TIFF to PDF at level 1 is about 20% larger on two-valued pages. Every changed fixture output is recorded with its size.
- **Guard tests:**
  - no fflate level outside `zlib.ts` except the worker's stored zip (level 0);
  - no numeric level to `ZlibWriter`;
  - grants spent only in `qpdf.ts` and `zlib.ts`;
  - each grant kind refused by the other packer;
  - `check:worker`: `zlib-*.js` imports nothing new, and the qpdf and zlib chunks do not import each other.
- **Timed tests** on each crafted shape, failing first against `main`, with a same-run reference and a 30 s ceiling.
- **No page words change.**

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: our own deflate packs at a bounded level.
- `compress-pdf`: lossless pictures pack within the allowance and a lossless work budget.
- `compress-to-target`: each lossless picture's level is settled once in the plan.
- `webp-tiff-to-pdf`: packing at level 1, counted against the work budget.
- `extract-images`: packing counted against the work budget.

## Impact

- **Code:**
  - `src/engines/pack.ts`: the grant class, `deflateGrant`, `use` and `take`.
  - `src/engines/zlib.ts`: `ZlibWriter`, `zlibDeflate`, and narrower types.
  - `src/engines/shrink.ts`: `shrinkLossless` asks after decoding; the lossless budget.
  - `src/engines/png.ts`.
  - `src/engines/tools/compress-pdf.ts`, `compress-to-target.ts`, `grayscale-pdf.ts`, `webp-tiff-to-pdf.ts` and `extract-images.ts`.
  - `scripts/check-worker.mjs`.
  - Tests: `zlib.test.ts`, `zlib-callers.test.ts`, `webp-tiff-to-pdf.test.ts`, `compress-pdf.test.ts` (its `shrinkLossless` calls) and `target-helpers.ts`.
- **Tools:**
  - Compress PDF (published).
  - Compress to a target size, Grayscale PDF, WebP and TIFF to PDF, and Extract images (held).
  - Image to PDF and Sign PDF pack only through pdf-lib (`embedPng` is `bound-png-embedding`; pdf-lib's other packing holds only our own objects, design decision 11). The worker's `zipSync` stores at level 0.
- **Where files are processed:** in the browser, in the tool worker, as today. No network request is added and no request list changes.
- **Page weight:** a few dozen bytes in the zlib, qpdf-wrapper and engine chunks. No built file is added.

## Out of scope

- pdf-lib's `embedPng` (fflate level 6 inside pdf-lib): `bound-png-embedding`, which still blocks launch. pdf-lib's content and object streams need no bound (design decision 11).
- qpdf unpacking object streams on opening: `bound-object-streams`, which still blocks launch.
- The decoders' own costs (TIFF, CCITT, PNG reading): bounded by their existing budgets.

## Owner decisions and open questions

- No Open decision in `SPEC.md` is touched.
- The following are the agent's calls (CLAUDE.md, "The agent decides and ships"), recorded in the design:
  - the allowance's numbers, kept from `bound-qpdf-packing`;
  - one allowance shared by both packers;
  - no allowance for WebP and TIFF to PDF;
  - the lossless work budget and the packing weight;
  - the larger outputs, judged by the stop rule in design decision 8.
