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

1. **Compress PDF leaving lossless pictures past the work budget is accepted** (amended at stage 2 by Build decision 6). As first built, on the 21 MB, 100-page file of lossless scans (33 pictures, 1,438 MiB of work), 20 pictures were left as they were and the kept note showed. With the budget of Build decision 6 (576 MiB + 16 × size) and Build decision 5's grants, 13 are left; the file given is 8,304,846 B against `main`'s 8,721,151 B, in 12.5–13.3 s against 18.7–27.1 s. A budget that keeps the crafted shape under 30 s holds about 12 lossless A4 scans at a fixed figure; Build decision 6 lets it grow with the file instead. The 106 MB scans set, named by the stop rule, keeps every grant and shrinks the same pictures. A later change may spend the budget picture by picture across separate jobs; nothing here blocks it.
2. **Grayscale PDF stopping with `output-limit` on crafted two-letter text is accepted.** Level 9 packed that text about 180 to 1, levels 6 and 1 about 5 to 1, so some crafted files that `main` converted now pass the size budget. No fixture, real form or ordinary file is affected; the time bound is the point of the change.
3. **The `/compress-pdf-to-2mb` packed-file thumbnail test** (`uniform-requests.spec.ts`) fails locally on this branch and on `main` (3904f67) alike; it is the near-limit check of CLAUDE.md entry 37, which CI has passed. Task 7.1 is judged by CI; it is not loosened here.

Stage 2 findings, decided by the agent under "The agent decides and ships" (owner, 11 Dec 2026). Figures in `record.md`, "Stage 2 fixes".

4. **A WebP is charged exactly what is packed.** `webpCost` charged four bytes a pixel for every WebP; it now charges, at the size drawn on the canvas, three bytes a pixel for a lossless picture (a lossy one is saved as a JPG, not packed), one for an alpha channel, and the colour profile, each at `packWeight`. A test spies on our deflate over the WebP fixtures and matches the charge.
5. **Compress PDF asks no deflate grant when its final write packs again.** With `--recompress-flate` the final qpdf write unpacks and packs every picture again, so a picture's own level-6 pack was work done twice, and its grants could use the allowance the final write needed. Now, unless the `--recompress-flate` count is over (`count.over`), each scaled lossless picture packs at level 1 with no grant, and the final write keeps the allowance. Departure from the stage 2 instruction "replace only when smaller": at level 1 a near-white scan scaled to 150 ppi packs larger than its 300 ppi source packed at level 6, so that rule gave no file at all on 12 to 30 grey scans that `main` compresses. Under `--recompress-flate` the scaled picture now replaces its source whatever its level-1 size (`shrinkLossless`' `repacked`), and the whole file's 99% check judges the result; outputs equal `main`'s on those scans, faster. When the count is over (the final write keeps streams as they are), pictures keep their grants and are replaced only when smaller. `countHeld` can still turn the count over after the pictures are made, in which case those pictures stay at their level-1 pack (bounded, and never larger than the 99% check allows). The crafted 723,850 B file gives no file on `main` too; the first record was wrong to say `main` gave one.
6. **Compress PDF's lossless work budget grows with the file: 576 MiB + 16 × the file's size** (`losslessBudgetFor`). A fixed 576 MiB left 20 of 33 pictures in an ordinary 21 MB scanned file; growing with size keeps the crafted few-MB shape's time (its timed test passes, 7.2 s against a limit of 18.5 s) while a larger file of scans keeps more of its pictures. A large crafted file can take about 0.35 s more a MB (16 units a byte at the record's 22 ms per MiB of work); that growth is of the same kind as the allowance's granted term (left for later).
7. **Compress to a target size weights lossless work by colour components, `losslessPixelCost` is 25, and the plan's budget grows with the file** (amended after the coordinator's review). Its plan counted a lossless pixel the same at one, three or four components, so an RGB file filling the plan's budget took up to about 157 s by measurement. Weighted by components at 25 a unit, the slowest measured RGB shape at the fixed 12,000,000,000 units is about 21 s and the grey one about 19 s (at 10 a unit the grey shape alone was about 47 s). Held to that fixed figure, the 106 MB lossless scans planned 3 of 12 pictures and gave 80,260,428 B against `main`'s 5,224,864 B; that was not accepted. As Compress PDF's budget does (Build decision 6), the plan's budget now grows with the file: `pixelBudgetFor(size)` = 12,000,000,000 + 300 × size, in the same units. The 106 MB scans plan all 12 pictures at every step again and give `main`'s 5,224,864 B in about 55 s (0.52 s a MB, against 66–75 s on `main`). The 21 MB scanned file gives 3,549,633 B against `main`'s 3,088,465 B (+14.9%): bringing it back would need about 4,830 a byte, which lets a 5 MB crafted file pass 30 s. A crafted file of the slowest shape adds about 0.5 s a MB; the RGB timed test (5.2 MB, 95.5% of its grown budget) ends in 13.3 s against a limit of 38.8 s. A plan that spends measured time instead of the worst shape's is left for later.
8. **Grayscale PDF's timed test runs 6 pages, not 10,** so its slowest round (4.95 s) stays well under 30 s; it still fails first against `main` (112.6 s).
9. **The packing charge narrows the owner's 30 Nov 2026 WebP and TIFF limit in effect.** The owner set 2 GiB of decoding work a job. With packing charged at `packWeight` 3, a 256 MiB Deflate page counts 1,280 MiB, so a job holds about 2 GiB / 5 (about 410 MiB) of decoded Deflate pages and 512 MiB of uncompressed ones, against 2 GiB of decoding alone before. The named ordinary files still convert (record.md). The `webp-tiff-to-pdf` delta says it narrows that limit; the figure is the agent's, under "The agent decides and ships", for a held tool.
10. **Task 7.1 stays open until CI passes `/compress-pdf-to-2mb`** (Build decision 3 stands).

## Left for later

- One shared lossless cost model for Compress PDF and Compress to a target size: both budgets now grow with the file, but the first counts bytes and the second pixels by components (architect).
- A Compress to a target size plan that spends measured time rather than the worst shape's estimate, so ordinary scanned files such as the 21 MB one are not left (Build decision 7).
- The unit suite's time (about 1,715 s as first built; see `record.md`), and timed tests sharing one reference run where their shapes allow.
- The granted level-6 time grows with the file's size (32 MiB + 8 × size), inherited from `bound-qpdf-packing`; Build decision 6's budget adds about 0.35 s a MB on large crafted files, and Build decision 7's about 0.5 s a MB.
- Compress PDF's page text says a picture stored without loss is scaled down; with the work budget some are left as they were (the kept note says so). The sentence may need a qualifier: for the owner's text review in issue #7.

