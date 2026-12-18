# Design

## Context

`bound-qpdf-packing` (archived 18 Dec 2026, CLAUDE.md entry 69) put every qpdf write at level 1 unless it holds a grant from a per-job allowance (`src/engines/pack.ts`). Our own deflate, `ZlibWriter` in `src/engines/zlib.ts` on fflate 0.8.3, still packs at levels its callers fix: 9 in `zlibDeflate`, 6 in `deflateBands`, 1 in the PNG writer. The proposal gives the callers. This change bounds our deflate, by level and by volume.

Measured in Node through `ZlibWriter`, ms per MiB of data in (4 MiB runs for levels; 64 MiB runs, best of two, for level 1):

| Data | level 1 | level 6 | level 9 |
| --- | --- | --- | --- |
| two letters, random | 28.6 | 283 | 5,368 |
| two-valued rows (0 or 255) repeating every 8,000 / 16,000 / 32,000 B | 23.9 / 28.1 / 27.8 | 268 (random) | 5,165 (random) |
| two letters repeating every 2,000 B | 19 | 233 | 27 |
| two letters repeating every 20,000–32,000 B | 26–30 | 257–279 | 198–336 |
| zeros | 8.8 | 14 | 13 |
| photo-like | 51 (4 MiB run) | 60 | 59 |

Level 1 is about 29 ms per MiB on the worst shapes at scale (the 51 on the photo-like 4 MiB run includes start-up; ratio 1.5). Level 1 alone does not bound a job's time: 2 GiB at level 1 is about 59 s. So each tool also needs a bound on how much it packs (decision 6).

## Goals / Non-Goals

**Goals:**
- No crafted small file makes our deflate run past about 30 s in Node, in any tool.
- Ordinary files pack about as tightly as today's level 6, within a few percent of level 9.
- One allowance per job across both packers, where a tool has one.
- No new built file and no change to which files any page fetches.

**Non-Goals:**
- pdf-lib's `embedPng`: `bound-png-embedding`.
- qpdf unpacking object streams on opening: `bound-object-streams`.
- Decoders' own costs, bounded by their existing budgets.

## Decisions

These are the agent's calls under "The agent decides and ships" (CLAUDE.md), settled at stage 1 (18 Dec 2026).

### 1. Grants are instances; `zlib.ts` keeps no run-time import

`pack.ts` defines a small class for grants, made only inside `pack.ts` (a module-private constructor token), with private remaining bytes, private uses left and a kind: **single-use** (for qpdf) or **deflate** (for `ZlibWriter`, one or more uses).

- `PackAllowance.grant(bytes)` makes a single-use grant, as today; `spendGrant(v)` in `qpdf.ts` accepts only an unused single-use grant and refuses a deflate grant.
- `PackAllowance.deflateGrant(bytes, uses = 1)` makes a deflate grant. `uses` must be a safe integer of at least 1, else no grant (and nothing taken). Its bytes are the total for all uses.
- `grant.use()` (the instance's method): true and one use taken when a use is left, false otherwise. `grant.take(n)`: takes `n` bytes from what is left, and throws one fixed `Error` ("A deflate packed more than its grant.") when `n` passes it. A deflate grant refuses `spendGrant`, and a single-use grant refuses `use()`.
- `ZlibWriter` imports `PackGrant` **as a type only** and calls `grant.use()` in its constructor: level 6 (`grantedLevel`) when true, level 1 (`quickLevel`) otherwise. Each `push` under level 6 calls `grant.take(chunk.length)`. `zlibDeflate(data, fflate, grant?)` passes the grant on.

So `zlib-*.js` gains no import and `pack.ts` stays inlined in the qpdf wrapper's file: no `pack-*.js`, no request change.

### 2. Who gets a grant

- **Compress PDF (published):** its `PackAllowance` (made once in `run`, before the first deflate) is asked per lossless picture **after `decodeLossless` succeeds**, for the picture's scaled unpacked size (`unpackedSize`, exact: 8-bit, no predictor), as a one-use deflate grant; the same allowance object then goes to the final qpdf write. A file whose pictures fill it gets its final write at level 1 (`compressPackCharge` already charges the replacements' unpacked size, so each replacement is charged once per packer; conservative).
- **Compress to a target size (held):** decision 4.
- **Grayscale PDF (held):** its `PackAllowance` is made once before the first deflate; each edited drawing stream asks a one-use deflate grant for its length before `zlibDeflate`; the same object goes to the final qpdf write, which may lose its grant on a file whose streams fill the allowance.
- **WebP and TIFF to PDF (held): no allowance.** `deflateBands` and its `zlibDeflate` calls pack at level 1 always, with no `pack.ts` import (option a: the tool has no qpdf write, and an allowance would only buy level 6 on pages that pack 5–7% smaller). Its fixture growth is recorded.
- **Extract images (held):** the PNG writer stays at level 1, as today.

### 3. Grants' rules, tested both ways

- qpdf accepts only a single-use grant; `ZlibWriter` accepts only a deflate grant (a single-use grant given to `ZlibWriter` packs at level 1). Tests pin both refusals.
- Only `qpdf.ts` (`spendGrant`) and `zlib.ts` (`.use(`, `.take(`) spend grants: a guard scans engine code for those calls elsewhere, with a positive control.
- A capture test counts `ZlibWriter` constructions per picture on the lossless fixtures and on the 106 MB lossless scans: never more than the grant's uses.

### 4. Compress to a target size settles each picture's level in its plan

Its plan already counts, per candidate, the work of the measuring pass and three writes. For a lossless candidate it now sums the bytes our deflate would push (each distinct measured size once, plus the largest write size three times) and asks one deflate grant with that many bytes and as many uses as encodes, largest candidate first. The picture's level is then fixed for the job: measured and written sizes agree, under a grant and past the allowance (a test checks both). One `PackAllowance` serves the plan and the at most three qpdf writes. On the 106 MB lossless scans this may leave later qpdf writes ungranted; that is recorded, not a stop, if outputs stay correct.

### 5. Narrower types and imports

`shrink.ts` reaches `pack.ts` for types only; the allowance object comes from the engine.


`DeflateClass`'s `level` and `ZlibWriter`'s `levelFlags` become `1 | 6`; level 9 cannot be written.

### 6. Volume budgets

**Compress PDF (published): a job-wide lossless work budget.** Counted from dictionaries before any raw data is read, as Compress to a target size's `pixelWorkBudget` is: for each lossless candidate, its source's unpacked bytes (inflate) plus its scaled output bytes (scale and pack), each weighted by its measured cost. Candidates are taken largest first; one past the budget is left as it was, and the job sends the existing `'kept'` signal (bound-stream-unpacking), so the existing note shows; no new words. The budget is sized at the build so that its slowest measured shape (inflate, scale and level-1 pack) plus the allowance's granted level-6 time stays under 30 s in Node. Start from 256 MiB of scaled output; the record states the figure and its measurements. The 106 MB lossless scans must still shrink every picture they shrink today (stop rule, decision 8).

**Grayscale PDF (held): its existing `contentBudget`** (`grayscale-pdf.ts:66`) bounds the drawing text it edits, and so what it deflates: its timed test fills the whole content budget and is judged with no free level-1 term (budget × measured worst ms per MiB). If that whole-job figure passes 30 s in Node, it is recorded as an accepted bound for this held tool, with the reason.

**WebP and TIFF to PDF and Extract images (held): packing joins the existing work budget.** Both already count decoding against `workBudget` (2 GiB, `src/widget/budget.ts`). Each byte our writer packs is now charged too, at a weight `w` set at the build so that the worst shape (two-valued rows repeating about 16,000 B, and zeros, to the full budget, over many pages) stays under 30 s in Node: decoding plus level-1 packing at about 29 ms per MiB. Where the size is known from headers (TIFF pages, Extract images' plan), past the budget is refused before decoding with the existing over-budget words. If this cannot be met without refusing ordinary files (the largest 256 MiB page, 100 MB of 25 pages, the 106 MB scans in Extract images), the measured figure is recorded as an accepted bound for these held tools, with the reason; taking this fallback means updating the `webp-tiff-to-pdf` and `extract-images` deltas before stage 2. Extract images is covered by this budget. The packing weight is written once in `src/widget/budget.ts` beside `workBudget` and included in the read-time `cost`, so `overSharedBudget` at reading and the job agree.

### 7. Timed tests

One file per shape, as `bound-qpdf-packing` split them. Each job is judged against a same-run reference (the same file with its crafted data replaced by data that packs fast) and a 30 s ceiling in Node, shortest of two rounds.

| Shape | Tool | Fails first against | Bound |
| --- | --- | --- | --- |
| Many lossless two-valued pictures drawn at 300 ppi, a few MB of file | Compress PDF | `main`'s level 9 | `1.5 × reference + granted level-6 time + budget × measured worst ms per MiB + 2 s` (no free level-1 term) |
| The same pictures | Compress to a target size | `main`'s level 9 | as above |
| Drawing streams of two-valued string text filling the whole `contentBudget` | Grayscale PDF | `main`'s level 9 | `1.5 × reference + granted level-6 time + budget × measured worst ms per MiB + 2 s`, or the recorded whole-job figure |
| Many TIFF pages of two-valued rows at the full work budget | WebP and TIFF to PDF | `main`'s level 6 | under 30 s |
| Many pictures of two-valued rows at the full work budget | Extract images | `main` (no packing charge) | under 30 s |

A shape that does not fail first is recorded as a bound only.

### 8. Ordinary files

Every engine on every fixture, compared with `main`: every differing output listed with its size before and after, published or held, and every PDF output through `qpdf --check`. Large files: the 110 MB file, the 106 MB lossless scans, `pages-500.pdf`, a 100-page 21 MB file, the 120,000-page file, a large TIFF and WebP set, and a multi-page Group 4 TIFF.

- **Stop rule:** a published output on an ordinary fixture more than 5% larger; a large ordinary file refused a grant in Compress PDF; or the 106 MB scans shrinking fewer pictures in Compress PDF. Then stop and report.
- **Recorded, not a stop:** held outputs growing more than 5% (WebP and TIFF to PDF at level 1); any Compress to a target size target now missed that was met on `main`; the entry 69 Compress to a target size slowdown on the 106 MB scans, measured again; the unit suite's time.

### 9. Guards and loading checks

- A scanner test (`tests/unit/engine-code.ts`) fails on: `level:` passed to fflate's `Deflate` outside `zlib.ts`; a numeric second argument to `ZlibWriter`; any fflate `level` other than `0` outside `zlib.ts` (the worker's `zipSync` stores at 0); `quickLevel`/`grantedLevel` defined outside `zlib.ts`; grants spent outside `qpdf.ts` and `zlib.ts`; a run-time (non-type) import in `zlib.ts` beyond today's. Each with a positive control.
- A capture test wraps fflate's `Deflate` for every engine on a fixture: every construction at level 1, or at level 6 under a deflate grant.
- `check:worker` keeps today's `pack.ts` rule (no `pack-*.js`, the allowance marker only in the qpdf wrapper's file) and adds: `zlib-*.js` imports nothing new; the qpdf wrapper's chunk does not import `zlib-*.js`, nor `zlib-*.js` the qpdf chunk.

### 10. Requests

No request list changes on any page. The no-upload and uniform-requests tests run for Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF, Extract images, Image to PDF and Sign PDF to show nothing moved.

### 11. pdf-lib's other packing needs no bound here

pdf-lib packs with fflate's `zlibSync` at its default level 6 in two more places: content streams it writes and object streams in `save()`. Both hold only what our code makes: our drawing operators (page numbers, watermark text, signatures, Edit PDF's at most 100 items, Image to PDF's picture placement) and our own few objects a page (`useObjectStreams: true` in Image to PDF and WebP and TIFF to PDF; Repair saves with `useObjectStreams: false`, and pdf-lib copies a visitor's streams raw). Their size is linear in pages with a small constant, never in the visitor's data, so they cannot be made to pack slowly. `bound-png-embedding` covers `embedPng` only.

### 12. Tests that change

By name: `tests/unit/zlib.test.ts` (levels through test grants), `tests/unit/zlib-callers.test.ts`, `tests/unit/webp-tiff-to-pdf.test.ts`, the `shrinkLossless` calls in `tests/unit/compress-pdf.test.ts`, and `tests/unit/target-helpers.ts`. Output pins that move are named in the record.

## Risks / Trade-offs

- **Larger outputs.** Level 6 against 9: two-valued data about 7% larger, photo-like the same; WebP and TIFF to PDF at level 1 about 15–20% larger on two-valued pages (held; recorded).
- **Pictures left as they were.** Compress PDF's lossless budget can leave a crafted file's later pictures unshrunk; ordinary files are checked by the stop rule.
- **Shared allowance.** A file whose pictures or streams fill it gets its qpdf rewrite at level 1. Conservative.

## Threats considered

- **Malicious PDF:** crafted pictures and drawing streams that unpack to data our deflate packs slowly, and many of them. Bounded by level, allowance and the lossless work budget.
- **Malicious TIFF or PDF for Extract images:** pages and pictures that decode to slow-packing data up to the work budget; bounded by charging packing to it.
- **Oversized file:** the allowance grows with input size; the budgets do not, so time stays under the ceiling.
- **Hostile file name:** not read by this change.
- No new dependency, request, storage or page.

## Migration Plan

No migration. Outputs change size as recorded.

## Open Questions

None for the owner.

## Build decisions

Made by the agent under "The agent decides and ships" (owner, 11 Dec 2026), from the build's findings in `record.md`.

1. **Compress PDF leaving lossless pictures past the work budget is accepted.** On the 21 MB, 100-page file of lossless scans (33 pictures, 1,438 MiB of work), 20 pictures are left as they were and the kept note shows. The file given is still smaller than `main`'s (8,464,020 against 8,721,151 B) and comes in half the time (13.9 s against 27.1 s). Any budget that keeps the crafted shape under 30 s holds about 12 lossless A4 scans, so a larger budget would undo the bound. The 106 MB scans set, named by the stop rule, keeps every grant and shrinks the same pictures. A later change may spend the budget picture by picture across separate jobs; nothing here blocks it.
2. **Grayscale PDF stopping with `output-limit` on crafted two-letter text is accepted.** Level 9 packed that text about 180 to 1, levels 6 and 1 about 5 to 1, so some crafted files that `main` converted now pass the size budget. No fixture, real form or ordinary file is affected; the time bound is the point of the change.
3. **The `/compress-pdf-to-2mb` packed-file thumbnail test** (`uniform-requests.spec.ts`) fails locally on this branch and on `main` (3904f67) alike; it is the near-limit check of CLAUDE.md entry 37, which CI has passed. Task 7.1 is judged by CI; it is not loosened here.
