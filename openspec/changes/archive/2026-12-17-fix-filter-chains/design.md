# Design

## Context

See `proposal.md` for why. What the code does today:

- `readPdf` in `src/engines/inspect.ts` is every PDF tool's reading step. On one qpdf instance it calls `--show-npages`, then `listBounded`, which lists every object's dictionary as qpdf JSON (`--json-stream-data=none`, capped at 64 MiB, memory held to 384 MiB). Then `pageTree` walks the tree. The listing (`Dictionaries` in `qpdf-dicts.ts`) is a map from `"N G R"` to `{ stream: { dict } }` or `{ value }`, with names written `"/Name"`, references `"N G R"` and numbers as JSON numbers.
- The jobs hand the file to qpdf again: `plainCopy` (qpdf's default write, decode level "generalized": it unpacks and packs again a stream whose filters are all Flate, LZW, ASCII85 or ASCIIHex, except a lone Flate *name*), `rewrite`, `--pages`, and a final `qpdf --check` of each result, which unpacks every stream it can (RunLength and DCT included) whatever `--decode-level` says.
- The page runs a job only when every listed file reads as ready (`src/widget/state.ts`, the main button's rule).
- Fill a form and Flatten PDF call `readPdf` then `plainCopy` at reading; PDF to JPG and PNG and PDF to text call `readPdf` in their jobs; Repair PDF calls `readPdf` at reading and turns away `over`, `repeats` and `deep` trees.

## Measurements

Node 22, the site's qpdf 12.2 WebAssembly build, one hand-made one-page file per shape (planning runs; the build repeats them as tests and records them under "As built"). Memory is the Node process's RSS change and only roughly right after earlier runs.

| Shape (the page's drawing stream) | File | `plainCopy` | `qpdf --check` |
| --- | --- | --- | --- |
| `[/FlateDecode /FlateDecode]` over 256 MiB of zeros | 1,016 B | 1.7 s | 4.7 s, +531 MB |
| `[/Fl /Fl]`, the same data | 998 B | 1.3 s | 4.2 s |
| `[/FlateDecode /RunLengthDecode]` over 256 MiB of zeros | 4,545 B | 16 ms (left alone) | 4.6 s, +542 MB |
| `[/FlateDecode /FlateDecode /DCTDecode]` | 1,027 B | left alone | 0.9 s, then qpdf stops at the JPG |
| `/FlateDecode` with `<< /Predictor 12 /Columns 500000000 >>` | 499 B | 1 ms (left alone) | 5.1 s, +1,479 MB |
| `[/FlateDecode]` with `[<< …the same… >>]` | 503 B | 3.4 s, +457 MB | 7.3 s, +494 MB |
| `/FlateDecode` with `[<< …the same… >>]` | 501 B | — | 12.2 s, +1,500 MB |
| `[/FlateDecode]` with `<< …the same… >>` | 501 B | — | 11.4 s |
| `[/ASCIIHexDecode /FlateDecode]` with `[null << …the same… >>]` | 536 B | — | 9.0 s |
| `/LZWDecode` with `<< /Predictor 2 /Columns 500000000 >>` | 493 B | 6.7 s, +999 MB | 14.7 s, then `bad_alloc` |
| `/Predictor 12 /Columns 5000000 /Colors 100 /BitsPerComponent 16` | 530 B | — | 5.7 s, +1,387 MB |
| `/DP` instead of `/DecodeParms`, huge row | 490 B | — | 13 ms (ignored) |
| `/BitsPerComponent 3`, `/Predictor 12.0`, `/Columns 500000000.0`, `/Columns -5`, `/Predictor 5` | ~500 B | — | 2–4 ms, qpdf stops with an error |
| A lone `/FlateDecode` name over 256 MiB of zeros (out of scope) | 261 KB | 2 ms | 2.9 s, flat memory |
| `/DCTDecode` claiming 30,000² (baseline) or 20,000² (progressive) | 1.2 KB | — | 3–5 ms, qpdf stops ("corrupt") |
| `--decrypt --decode-level=none` on the two-step file | — | 1.6 s (still unpacked) | — |
| `--decrypt --stream-data=preserve` on the two-step file | — | 10 ms | — |
| `--check --decode-level=none` on the two-step file | — | — | 4.0 s (still unpacked) |
| `--json=2 --json-stream-data=none` on every shape | — | — | 1–3 ms |

No fixture in `tests/fixtures/` has a filter array of two unpacking steps or a predictor row near the bound (`make.mjs` and `make-large.mjs` searched; the largest row is the 110 MB file's scans, `Columns × 3` bytes).

## Goals / Non-Goals

**Goals:**

- Both crafted kinds turned away at reading, on every PDF tool, before any job, at the cost of one pass over a listing the reading already holds.
- Ordinary files read and write exactly as before.

**Non-Goals:**

- Bounding qpdf's work on a single unpacking step (in `plainCopy`, the rewrites and the final `--check`), a stream referenced many times from pages' `/Contents`, or a progressive JPG's scans, including behind one unpacking step (`[/FlateDecode /DCTDecode]`, 1.7 KB → 20.6 s): none can be judged from dictionaries; measured under "Out of scope" in the proposal. The follow-up `bound-final-check` bounds by time and memory, not file size, every qpdf call in a job that unpacks streams, or replaces them, and is a launch item.
- Changing `plainCopy`'s output (`--stream-data=preserve` would avoid the unpacking there, but every page tool relies on what `plainCopy` normalises, and `--check` would still unpack).
- A check in jobs that do not already read the file.

## Decisions

### 1. Where: in `readPdf`, on the listing, before the page-tree walk

`readPdf` already holds the listing. The check runs right after `listBounded` gives a listing and before `pageTree`, so a file that is both crafted and has a failing tree is turned away as too many parts. It never gets the damaged notice and Repair link, because Repair's `--check` would meet the same stream. The check needs no qpdf call, no file bytes and no password: stream dictionaries are listed in the clear.

*Alternatives:* `plainCopy` with `--stream-data=preserve` (fixes only `plainCopy`, not `--check`, and changes every page tool's output); a growth bound on every writing tool's qpdf calls (bounds memory only, not the time of a flat-memory chain, and would need a budget per tool); judging in each job (a second listing per job, up to +3.5 s on the 120,000-page file). Rejected.

### 2. The rules

A pure function `filterProblemIn(source)` in `src/engines/stream-filters.ts` returns `'packed'` or `undefined`; `filterProblem(listing)` gives it the reading's listing, and Repair PDF gives it what pdf-lib read (decision 6). A source is every stream dictionary once and a way to look up the value a reference names, in the listing's shape. For each stream dictionary it reads `/Filter` and `/DecodeParms`:

- **Resolution.** A value that is a reference (`/^\d+ \d+ R$/`) is followed to the value it names, each reference once (memoised). A loop, a missing object or a stream counts as null, as qpdf reads it. A chain of more than 32 references turns the file away, as every other bound in the project does (stage 1, architect: letting it through would let a 33-deep chain to `[/Fl /Fl]` pass). Array entries are resolved the same way.
- **Filter names.** A name gives one step; an array gives its resolved entries; anything else gives no steps (qpdf does not unpack it). An entry that is not a name is skipped. It does not stop the count: counting more steps only ever turns a file away.
- **Layers.** Steps in `{/FlateDecode, /Fl, /LZWDecode, /LZW, /RunLengthDecode, /RL}` are unpacking steps. Two or more give `'packed'`, counted with an early stop at two.
- **Rows.** When at least one step is in `{/FlateDecode, /Fl, /LZWDecode, /LZW}`, every parameters dictionary is judged: `/DecodeParms` itself when it resolves to a dictionary, or each entry of it that does when it is an array. qpdf applies them loosely (measured above), so position is not trusted. A dictionary with no `/Predictor`, or a `/Predictor` of 1, passes. Otherwise `/Predictor`, `/Columns`, `/Colors` and `/BitsPerComponent` (missing: 1, 1 and 8) must each resolve to a whole number of at least 1. One that does not gives `'packed'`; qpdf stops at once on most of these, but turning them away is the safe side and only crafted files have them. A row of `ceil(Columns × Colors × BitsPerComponent / 8)` over `maxPredictorRow`, 4,194,304 bytes, gives `'packed'`. The sum is made in floating point: whole numbers past 2^53 are already far over the bound.
- `/DP`, `/F`, `/FFilter` and `/FDecodeParms` are not read: qpdf ignores `/DP` on streams (measured) and does not open external files.

The 4 MiB bound covers 65,535 columns × 32 colours × 16 bits (4,194,240 bytes), the largest row the format describes. qpdf then holds about three rows, so about 12 MiB, against +1.4 to +1.5 GB measured for the crafted rows.

### 3. Bounds on hostile listings

The listing is at most 64 MiB, so it holds at most a few million values. Each stream dictionary is visited once. Each reference is followed once. A resolved filter or parameters value is judged once, remembered by the value itself (a `WeakMap` on the array or dictionary object), so any number of different references leading to one shared array cost one walk of it (stage 1, architect: remembering by each stream's own reference let 100,000 streams with 100,000 different references to one 1,000,000-name array cost 10^11 steps). A direct array lives inside one dictionary, so it is read once. There is no recursion; total work is linear in the listing's size.

### 4. Outcome and words: the existing too-many-parts notice

`readPdf` returns `{ kind: 'unsupported', reason: 'too-many-parts' }` with a new `TreeState` `'packed'`. Every PDF tool shows the existing words, "<name> has too many parts inside for this tool to check." with its advice, and no Repair link. No page word, sentence or registry entry changes, and no page grows.

This is the agent's choice under "The agent decides and ships" (11 Dec 2026). The words are true enough: the file holds a part this tool cannot check within its limits. New words would add page weight to every PDF page and a text review. Only crafted files are turned away. Repair PDF turns `'packed'` away with the same words, as it does `'over'`, `'repeats'` and `'deep'`.

### 5. Jobs

The page starts a job only when every file reads as ready (`allReady` in `state.ts`), so the reading's check covers every job a visitor can start. Jobs that call `readPdf` get the check at no cost: the PDF to JPG and PNG and PDF to text jobs stop with "The pages could not be read.", and Fill a form's and Flatten PDF's readings stop before their `plainCopy`. Other jobs add no listing (decision 1, alternatives). This is the same stance the page-tree check took for jobs (entry 59, "where it costs nothing").

### 6. Repair PDF

Repair's reading now turns away any reading given as `too-many-parts`, whatever its tree state, before asking qpdf for its pages, so a later reason at reading is never missed (stage 1, architect).

A file qpdf cannot read or list takes the pdf-lib route, at reading and in the job: our pre-pass, pdf-lib's reader, pdf-lib's writer, then qpdf's plain write and, at the end, `--check`. The sweep does not protect it: `judgeOf` leaves a stream with `/DecodeParms`, or a chain the content reader refuses, as it is (stage 1, architect). So the same rules run on what pdf-lib read, right after `readWithPdflib`, at reading (giving `too-many-parts`) and in the job before `save()` (giving `RepairFailed`, too damaged), before any of pdf-lib's bytes reach qpdf. `pdflibFilterSource` in `repair-pdf.ts` turns pdf-lib's objects into the listing's shape: names as `/Name` (decoded), numbers, references as `N G R`, and, inside containers no more than three levels down, only the keys the check reads. Each indirect object is converted once. pdf-lib is already loaded on that route, so nothing new is fetched.

In the job, Repair's qpdf route rewrites a file qpdf reads with qpdf's default write (`rewrite` with `--decrypt`), which unpacks every stream before the sweep's capped decoders see any (stage 1, security, measured on `main`: 1.9 s and 3.9 s in qpdf on 1 KB files). When the reading was ready, the reading's check already judged qpdf's view. When it was not (the reading gave `damaged` and read the file the pdf-lib way, or qpdf counted but could not list it), qpdf's own view was never judged. So `qpdfReads` now lists the file on its own checking qpdf first, within the same memory budget and with the early estimate, before its `--check` or any rewrite unpacks a stream (stage 1, security; and architect: judged before the first `--check`, which also unpacks every stream): a crafted stream stops the job with `RepairFailed`, a listing past its bounds stops it as at reading, and a file qpdf cannot list goes the pdf-lib route, whose view is judged before `save()`. The listing is reused for the page-tree test after a clean check, so it runs once instead of twice. Before, a file whose check finished, cleanly or not, took the qpdf route with no listing (a clean check then listed it for the page-tree test); now any file qpdf reads but cannot list goes the pdf-lib route, as the reading already sends `unlisted` files (stage 2, code review: an ordinary file with an unended string in an unreachable object still reads as ready and is repaired, 614 bytes). No fixture or damaged kind changes outcome. The early estimate now runs before the check, so on a damaged file it reads the file's own sections, which a rebuilt cross-reference may not follow; its too-large answer still stops the job, a refusal either way, on crafted files only, and the estimate requirement's Repair scenarios are modified to match. A file whose listing succeeds but whose check is refused its growth goes on to the count, as before. Two tests assert it: on a file qpdf counts but cannot list, qpdf is never asked to rewrite it; on crafted files given straight to the job, qpdf is never asked for `--check` or a rewrite. Each fails without its change. The Repair tests' 5 s limits are ceilings on work measured at 0.1–0.3 s, kept only to catch qpdf being asked to unpack (1.9 s and 3.9 s measured, growing with each further stream); what proves the change is the outcome and the absent rewrite, not the time (stage 1, program manager, suggestion 4).

*Alternative:* `--stream-data=preserve` on Repair's plain rewrite (10 ms on the two-step file) — rejected, because the final write and `--check` would unpack the kept streams again, and every Repair output would change.

The worker trusts the page's reading for every other job (decision 5); Repair is the one job whose own qpdf view can differ from the reading's.

Reference chains do not occur in qpdf's JSON (qpdf lists an object whose body is a reference as the number it names, and refuses a reference inside a filter array), so the 32-reference bound matters on the pdf-lib route, where pdf-lib keeps an indirect object holding a reference as it is (stage 1, security, suggestion 4). The rule-by-rule tests build such chains by hand.

### 7. Object and cross-reference streams

qpdf unpacks object streams and cross-reference streams while it counts the pages and lists the file, before the check runs. That is bounded today only by the reading's memory budget (`maxListingGrowth`, 384 MiB) and, for time, by that budget's size. The check then sees those streams' dictionaries in the listing (qpdf lists object streams and cross-reference streams as stream objects), so a file whose object stream has two unpacking steps is still turned away before any job. Task 2.2 measures one shape of each at reading (an object stream under `[/Fl /Fl]`, and a cross-reference stream with a huge `/Columns`) and records the time and memory under "As built" (stage 1, architect).

### 8. The decoder's marker in `check:worker`

`check:worker` found the shared decoder (`decode.ts`) by the filter name `/RunLengthDecode`, which only it spelled. The check spells the filter names too and sits in `inspect-*.js`, so the marker becomes the decoder's own step name, `asciihex`, which nothing else under `src/` holds. A new rule keeps `stream-filters.ts` importing only `./qpdf-dicts` at run time, as the page-tree check's rule does for `page-tree.ts`.

## Risks / Trade-offs

- [A real file with a two-step filter is turned away] → Such files are rare: double compression is a producer bug, and the common real chains (`[/ASCII85Decode /FlateDecode]`, `[/FlateDecode /DCTDecode]`) have one unpacking step and pass. No fixture is affected. The content reader's support for RunLength chained with LZW (entry 31) stays for direct engine use; such files are now turned away at reading.
- [A real file with a row over 4 MiB] → over the format's own largest row; none known.
- [The words say "too many parts"] → decision 4.
- [A job sent without a ready reading meets the stream] → the page never sends one (decision 5).

## Threats considered

- **Malicious PDF:** the two crafted kinds above, plus indirect filters, loose parameter shapes, reference loops and chains, huge shared arrays (decision 3), numbers past 2^53 or non-numbers (decision 2), and the same streams in a damaged file read by pdf-lib (decision 6). Each is a failing-first unit test.
- **Oversized file:** the listing's existing 64 MiB cap and 384 MiB memory bound are unchanged; the check adds one linear pass.
- **Hostile file name:** the check never sees it.
- **Privacy:** nothing leaves the worker; nothing is logged; the error path carries no file data.

## Weight and loading

The check goes into `inspect-*.js`, fetched after every pick on every PDF tool page; it is expected to add 0.5 to 1 KB gzip. Nothing changes before a pick. There is no new built file or request, and WebAssembly is fetched at the same moment as before. `check:worker` keeps the check's marker sentence in `inspect-*.js` only.

## Planning prototypes

A first draft of `stream-filters.ts`, the `readPdf` wiring and the `check:worker` marker change were written during stage 1 to measure page weight, and a scratch measurement test was kept outside the repository. Stage 1 changed the draft (decisions 2, 3 and 6); the build rewrote it behind the failing tests of section 2 (seen failing against `main`'s reading, 20 of 31). Nothing under a scratch folder is committed.

## As built

Built as planned, with these results and departures (measured in Node on 17 Dec 2026 unless named).

- **Crafted shapes at reading.** All eleven shapes of the measurement table that the rules cover read as `too-many-parts` on one qpdf asked only to count and list, each within 1.5 × an ordinary file's reading of the same shape timed in the same run + 200 ms (`tests/unit/stream-filters.test.ts`). The PDF to JPG and PNG and PDF to text jobs given a crafted file straight stop with "The pages could not be read." on one qpdf; Fill a form's, Flatten PDF's and Remove a password's readings turn it away on one qpdf. 20 of the 31 first tests failed with the wiring stashed (task 2 failing first).
- **Object and cross-reference streams (task 2.2, decision 7).** A 744-byte file whose only object stream is `[/Fl /Fl]` over 64 MiB is turned away at reading in 1.7 s (+220 MB RSS) — by qpdf's own reading under the 384 MiB growth budget (`over`), before the filter check sees it. A cross-reference stream asking for `/Columns 500000000` is turned away the same way in 18 ms (`over`). A one-layer object stream labelled `[/Fl /Fl]` is damaged (13 ms). The listing bound stays the guard here, as decision 7 says.
- **Every fixture (task 3.1).** No fixture is `packed`, with and without its password; reading outcomes and page counts unchanged. One existing test changed its expectation: Flatten PDF's crafted form with `/Predictor 12 /Columns 500000000` in a field drawing (`flatten-stage2.test.ts`) is now turned away at reading as too many parts (it gave Flatten's own "cannot be flattened" before); its job is still refused before any flattening call. Two more tests met the same crafted form (`field-drawing-memory.test.ts`): Flatten PDF's reading now gives `too-many-parts`, and Fill a form's reading, which used to list the form and leave only that field ("cannot be checked"), now turns the whole file away as too many parts. This is the rule every tool follows, and both are held tools whose crafted shape only; the 1 GiB drawing bomb (one Flate step) still leaves its field as before. The browser test for the same form (`flatten-pdf.spec.ts`, found by CI on PR #81) moved out of the loop of Flatten's own refusals into its own test, which expects the shared too-many-parts heading, no Repair link, no main button and "Choose another file".
- **Repair PDF (decision 6).** As described there: pdf-lib's view judged at reading and before `save()`; in the job, qpdf's view listed and judged before `--check` or any rewrite. Repair's import guard in `repair-pdf.test.ts` now names `../stream-filters`. The listing is walked and let go before `--check` (`judgedTree`; stage 2, architect), so the two peaks do not overlap. Repair job against `main` in Node, one process per run: the 585,000-dictionary and 110 MB files (nothing to repair) 11.6 s / 0.91 → 0.83 GB and 0.6 s / 0.53 → 0.54 GB; the same files with junk after `%%EOF` (repaired on the qpdf route, which now lists where it did not) 56.4 → 60.3 s / 0.97 → 1.00 GB and 4.45 → 4.53 s / 1.22 GB both.
- **Reading time (task 6.1).** The check's own share of a reading, best of three: `pages-500.pdf` 0.2 ms of 56 ms (0.29%), the 110 MB file under 0.1 ms of 78 ms, the 120,000-page file 4.7 ms of 3.3 s (0.14%), the 585,000-dictionary file 9.8 ms of 6.7 s (0.15%); far inside the stop rule (5% + 50 ms).
- **Weight (task 6.2).** `inspect-*.js` 9,536 → 10,166 B gzip -9 (+630 B, under the 1.5 KB stop; every PDF tool page fetches it after a pick); `repair-pdf-*.js` 9,515 → 9,877 B (held tool, `dist-all`). No built file added or removed (70 in `_astro`). Most fetched after a pick about 2,136.8 KB (architect's measurement).
- **Pages before a pick (task 6.3).** Every built page's HTML and every CSS file are identical to `main`'s once chunk hashes, island ids and policy hashes are masked; the engine files differ only in the minifier's import aliases.
- **`check:worker` (task 5.1, decision 8).** The minifier writes the decoder's marker with backticks, so the marker is now matched in any quote; `stream-filters.ts` and `page-tree.ts` share one import rule; the filter check's sentence must be in `inspect-*.js` and no other built file.
- **Bound test.** The full-depth chain test uses 20,000 streams, as task 2.4 now says (the stage 1 draft planned 40,000, which took 6.5 s alone against its 10 s ceiling; stage 1 architect).
- **End to end (task 4).** `tests/e2e/stream-filters.spec.ts` passes in the phone and desktop projects (3.6 s each).
- **Left for `bound-final-check` (launch item):** every qpdf call in a job that unpacks streams (`plainCopy`, the rewrites, the final `qpdf --check`) has no bound of its own on one stream named many times from pages' `/Contents`, single steps with large ratios, and progressive JPG scans, also behind one Flate step (proposal, "Out of scope").
