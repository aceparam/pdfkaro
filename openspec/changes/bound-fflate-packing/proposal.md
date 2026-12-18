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

- **Level 1 by default in every fflate deflate an engine runs.** `ZlibWriter` takes a `PackGrant | undefined` in place of a level: level 6 with an unused grant, level 1 otherwise. Levels 9 and literal levels leave engine code.
- **The same per-job allowance as qpdf.** Each engine passes the `PackAllowance` it already makes (32 MiB plus 8 times the input size, `src/engines/pack.ts`), or makes one where it has none (WebP and TIFF to PDF). Our writer charges the bytes it will push, before it starts. qpdf writes and fflate writes take from the one allowance, so a job never packs more than one allowance at level 6, by either packer.
- **Callers:**
  - `zlibDeflate(data, fflate, grant)`: the caller asks `allowance.grant(data.length)`.
  - `deflateBands(fflate, limit, grant)`: WebP and TIFF to PDF asks for each page's decoded size, known from its header before decoding.
  - The PNG writer keeps level 1 and takes no grant.
  - `encodeLossless` takes a grant from its caller. Compress PDF asks per picture. Compress to a target size settles each picture's level once in its plan (granted or not, by its unpacked size times the encodes the plan can make), so its measuring pass and its writes pack the same picture at the same level and its sizes agree.
- **Outputs change slightly:** pictures and streams our code packs at level 6 under a grant come out a little larger than at level 9 (two-valued data about 7%, photo-like the same); past the allowance, at level 1, larger still. Every changed fixture output is recorded with its size.
- **A guard test:** no numeric level is given to `Deflate` or `ZlibWriter` outside `zlib.ts`, no `level:` option to fflate outside `zlib.ts` and `worker-core.ts`'s `zipSync` (level 0, stored), and a grant still is made only in `pack.ts`.
- **Timed tests** on each crafted shape above, failing first against `main`, with a same-run reference and a 30 s ceiling.
- **No page words change.**

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: our own deflate packs at a bounded level.
- `compress-pdf`: the lossless picture step packs within the job's allowance.

## Impact

- **Code:** `src/engines/zlib.ts` (`ZlibWriter`, `zlibDeflate`), `src/engines/pack.ts` (`grant(bytes, uses = 1)`: a grant may buy several uses, for Compress to a target size's repeated encodes; `spendGrant` gains a second caller), `src/engines/shrink.ts` (`encodeLossless`, `shrinkLossless`), `src/engines/png.ts` (writer call), `src/engines/tools/compress-pdf.ts`, `compress-to-target.ts`, `grayscale-pdf.ts`, `webp-tiff-to-pdf.ts`; `scripts/check-worker.mjs` (the `pack.ts` rule, if it splits); tests that call `ZlibWriter` or `zlibDeflate` (19 lines in `tests/unit/`).
- **Tools:** Compress PDF (published), Compress to a target size, Grayscale PDF, WebP and TIFF to PDF, Extract images (held). No other tool runs our deflate: Image to PDF and Sign PDF pack through pdf-lib (`bound-png-embedding`), and the worker's `zipSync` stores at level 0.
- **Where files are processed:** in the browser, in the tool worker, as today. No network request is added.
- **Page weight:** the zlib chunk changes by a few dozen bytes. `zlib.ts` now imports `spendGrant`; `pack.ts` has importers in two built files (the qpdf wrapper and `zlib-*.js`), so the bundler may split it into its own `pack-*.js` of about 0.3 KB, fetched after every pick on every PDF page. That is named here and judged at the build (design decision 6).

## Out of scope

- pdf-lib's own packing: `embedPng` (fflate level 6 inside pdf-lib) and pdf-lib's content streams. That is `bound-png-embedding`, which still blocks launch.
- qpdf unpacking object streams on opening: `bound-object-streams`, which still blocks launch.
- The decoders' own costs (TIFF, CCITT, PNG reading): bounded by their existing budgets.

## Owner decisions and open questions

- No Open decision in `SPEC.md` is touched.
- The allowance's numbers are kept from `bound-qpdf-packing` (the agent's call, CLAUDE.md "The agent decides and ships"). Sharing one allowance between both packers is the agent's call too (design decision 2).
- Larger outputs from dropping level 9, on Compress PDF (published) and the held tools, are the agent's call under the same rule, with the stop rule in design decision 8.
