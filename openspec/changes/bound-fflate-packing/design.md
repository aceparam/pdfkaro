# Design

## Context

`bound-qpdf-packing` (archived 18 Dec 2026, CLAUDE.md entry 69) put every qpdf write at level 1 unless it holds a grant from a per-job allowance (`src/engines/pack.ts`). Our own deflate, `ZlibWriter` in `src/engines/zlib.ts` on fflate 0.8.3, still packs at levels its callers fix: 9 in `zlibDeflate`, 6 in `deflateBands`, 1 in the PNG writer. The proposal gives the measurements and callers. This change applies the same rule to our deflate, with the same allowance.

## Goals / Non-Goals

**Goals:**
- No crafted small file makes our deflate run for minutes, in any tool.
- Ordinary files pack as tightly as today's level 6, within a few percent of level 9.
- One allowance per job across both packers.

**Non-Goals:**
- pdf-lib's own packing (`embedPng`, content streams): `bound-png-embedding`.
- qpdf unpacking object streams on opening: `bound-object-streams`.
- Decoders' costs, bounded by their own budgets.

## Decisions

### 1. `ZlibWriter` takes a grant, not a level

`new ZlibWriter(fflate, grant, ondata, options)`, with `grant: PackGrant | undefined`. The writer calls `spendGrant(grant)` once in its constructor: level 6 (`grantedLevel`) when it returns true, level 1 (`quickLevel`) otherwise. Both constants live in `zlib.ts`. The `StoredWindow` fallback (fix-zlib-writer) uses the writer's level, as today. `zlibDeflate(data, fflate, grant)` passes the grant on.

*Why not a level argument with a check?* A grant is what proves the bytes were counted; a level cannot carry that, and the qpdf half already settled on grants.

### 2. One allowance, shared with qpdf

Each engine passes the `PackAllowance` it already makes for its qpdf writes. WebP and TIFF to PDF, which has no qpdf write, makes one from the sum of its input sizes. Both packers take from it in the order the job runs, so a job never packs more than one allowance at level 6 in all.

- In Compress PDF the pictures are packed first, so on a file whose pictures fill the allowance, the final qpdf write loses its grant and packs at level 1. `compressPackCharge` already charges the replacements' unpacked size for that write, so a replacement is charged twice (once for each packer that packs it). This is conservative; the stop rule (decision 8) checks that large ordinary files keep both grants.
- *Why not a second allowance?* Two allowances would let a job spend twice the time the first one was sized for.

### 3. What each caller charges

- **`encodeLossless`** (Compress PDF): the caller asks `allowance.grant(unpackedSize(size, candidate))` per picture, the exact bytes `encodeLossless` pushes (8-bit, no predictor). `shrinkLossless` takes the grant and passes it on.
- **Grayscale PDF:** each edited drawing stream asks `allowance.grant(result.data.length)` before `zlibDeflate`.
- **WebP and TIFF to PDF:** `zlibDeflate` calls (profiles, alpha, RGB) ask for their data's length; `deflateBands` asks, per page and per plane, for the decoded size the header gives (width × height × samples), before decoding starts.
- **The PNG writer** (Extract images) stays at level 1 and passes `undefined`. Its rows are often already PNG rows reused as stored; a crafted picture must not buy level 6 there.

### 4. Compress to a target size settles each picture's level in its plan

Its plan already counts, per candidate, the work of the measuring pass and three writes (`plan`, "One candidate's planned work"). For a lossless candidate it now also sums the bytes our deflate would push: each distinct measured size once, plus the largest write size three times. It asks the allowance once for that total, with as many uses as encodes (`allowance.grant(bytes, uses)`, decision 5). The picture's level is then fixed for the job: every encode of it, measured or written, packs at the same level, so the measured sizes are the written sizes.

The allowance is asked in the plan's order, largest candidate first, so the pictures that matter most to the size keep level 6.

### 5. A grant may buy several uses

`PackAllowance.grant(bytes, uses = 1)` returns a grant `spendGrant` accepts `uses` times (a `WeakMap` of uses left in place of the `WeakSet`). Every existing call keeps one use. `spendGrant` keeps its one caller in `qpdf.ts` and gains `ZlibWriter`.

### 6. Page weight and loading

`zlib.ts` now imports `spendGrant` from `pack.ts`, which the qpdf wrapper imports too. If the bundler splits `pack.ts` into its own `pack-*.js` (about 0.3 KB gzip), every PDF page fetches one more file after a pick, the same for every file. The `check:worker` rule for `pack.ts` changes to whichever it is: inlined in one chunk, or its own file holding the allowance marker. Stop rule: more than 1 KB added after a pick on any page. Nothing changes before a pick; no WebAssembly timing changes.

### 7. Timed tests

Each crafted shape gets a test in its own file (as `bound-qpdf-packing` split them), judged by the shared `judged` helper: the job within `1.5 × same-run reference + granted level-6 time + level-1 time + 2 s`, both packing terms timed in the same run on the same bytes through `ZlibWriter`, shortest of two rounds, under 30 s in Node. The reference is the same file with its crafted data replaced by data of the same size that packs fast (zeros, or for string text the letter `a`).

| Shape | Tool | Fails first against |
| --- | --- | --- |
| Lossless two-valued pictures drawn at 300 ppi, about 1.3 MB of file | Compress PDF | `main`'s level 9 |
| The same pictures | Compress to a target size | `main`'s level 9 |
| A drawing stream of two-valued string text, past the allowance | Grayscale PDF | `main`'s level 9 |
| A TIFF page of two-valued samples, past the allowance | WebP and TIFF to PDF | `main`'s level 6 |

A shape that does not fail first is recorded as a bound only, as entry 69 did.

### 8. Ordinary files

Every engine on every fixture, compared with `main`: every differing output listed with its size before and after, published or held, and every PDF output through `qpdf --check`. Large ordinary files (the 110 MB file, the 106 MB lossless scans, `pages-500.pdf`, a 100-page 21 MB file, the 120,000-page file, and a large TIFF and WebP set) with every write and deflate that should hold a grant holding one. **Stop rule:** a published output on an ordinary fixture more than 5% larger, or a large ordinary file refused a grant; then stop and report.

### 9. The guard

A test using the shared scanner (`tests/unit/engine-code.ts`) fails on `level:` passed to fflate's `Deflate` outside `zlib.ts`, a numeric literal as `ZlibWriter`'s second argument, any fflate `level` other than `0` outside `zlib.ts` (the worker's `zipSync` stores at 0), and `quickLevel`/`grantedLevel` defined outside `zlib.ts`, each with a positive control. A capture test wraps fflate's `Deflate` for every engine on a fixture and checks every construction is at level 1 or holds a grant at level 6.

### 10. Tests that change

The 19 lines in `tests/unit/` that build a `ZlibWriter` or call `zlibDeflate` with a level pass a grant from a test allowance or `undefined`; fix-zlib-writer's own tests keep checking both levels through a test grant. Output pins for Compress PDF, Compress to a target size, Grayscale and WebP and TIFF to PDF move to the new sizes, each named in the record.

## Risks / Trade-offs

- **Larger outputs.** Level 6 against 9: two-valued data about 7% larger, photo-like the same. Compress PDF replaces a picture only when smaller, so a few pictures may now stay as they were. Judged by the stop rule.
- **Shared allowance.** A file whose pictures fill it gets its qpdf rewrite at level 1. Conservative; measured on the large files.
- **A split `pack-*.js`.** One more request after a pick on every PDF page, the same for every file. Named in decision 6.

## Threats considered

- **Malicious PDF:** crafted pictures, drawing streams and TIFF pages that unpack to data our deflate packs slowly (the shapes above). Bounded by the allowance; past it level 1 at about 51 ms per MiB at most.
- **Oversized file:** the allowance grows with the input (8 times its size); level 1 past it keeps the time linear in what the tool's own caps already allow.
- **Hostile file name:** not read by this change.
- No new dependency, request, storage or page.

## Migration Plan

No migration. Outputs change size as recorded.

## Open Questions

None for the owner. The shared allowance, its numbers and the larger outputs are the agent's call ("The agent decides and ships").
