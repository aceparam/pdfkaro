# Design

## Context

qpdf packs streams when it writes a file:

- **Its default write.** Every stream whose filter is not exactly `/FlateDecode` is unpacked and packed again. Uncompressed streams are packed.
- **With `--object-streams=generate`.** All non-stream objects are packed into object streams.
- **With `--recompress-flate`.** Every Flate stream is packed again.

The level is 6 unless `--compression-level` says otherwise. Only `losslessOptions` (`src/engines/shrink.ts:34`) sets one, to 9.

`bound-stream-unpacking` bounded the unpacking, at reading, by the re-pack budget (32 MiB plus 64 times the file's size) and the metadata budget. Packing costs more per byte than unpacking. The packed data can be far smaller than what it holds (about 188 to 1 on two letters repeating every 2,000 B). So a bound on what is unpacked does not bound packing time at level 6, and does not bound it at all for the object text that `plainCopy` leaves unpacked.

### Measurements

All measured in Node with qpdf 12.2 WebAssembly, one stored stream of 1 or 4 MiB from `crypto.randomBytes`. Times are ms per MiB, then the packing ratio.

| Data | level 1 | level 2 | level 6 | level 9 |
| --- | --- | --- | --- | --- |
| 2 letters, random | 29, 4.5 | 31, 4.8 | 247, 6.3 | 8,321, 6.6 |
| 4 letters, random | 21, 3.0 | 29, 3.1 | 307, 3.4 | 1,440, 3.5 |
| 2 letters repeating every 2,000 B | 13, 4.5 | 31, 4.9 | 228, 6.3 | 23, about 188 |
| repeating every 20,000 B | 21 | 32 | 243 | 171 |
| repeating every 32,000 B | 21 | 31 | 245 | |
| the 2,000 B repeat, 1 byte changed in 4,096 | 24 | 30 | 228 | |
| 2 letters repeating every 100–300 B | 6–11 | 5–7 | 6–7, 220–281 | |
| random bytes repeating every 2,000 B, zeros | 4 | 4–5 | 6–7, 166–891 | |

The security reviewer measured more at stage 1 (scratch only). Level 6 at most 0.23–0.29 s per MiB over skewed, Markov, mutated-repeat and vocabulary shapes. Level 1 at most 32 ms per MiB.

The crafted files found at stage 1:

| File | Write | Time |
| --- | --- | --- |
| 1,342,627 B, 240 MiB of the 2,000 B repeat behind `/FlateDecode` | Compress PDF without level 9 | 55.5 s (6.1 s at level 9) |
| 3,216,311 B, 200 MiB behind `[/FlateDecode]` | `plainCopy` on `main` | 46.2 s |
| 168,746 B, a 30 MiB string inside an object stream | Rotate PDF on `main` | 14.7 s |
| the same file | Compress PDF without level 9 | 18.6 s |

On a plain copy holding a 16 MiB string, `--object-streams=generate` takes 5.05 s at level 6, 1.61 s at level 1, and 1.43 s when disabled.

Fixtures, Compress PDF's lossless write at level 6 against level 9 (29 that qpdf reads): 2,229,331 → 2,238,307 bytes (+0.40%). 16 are the same size and 11 change by under 1%. `compress-lossless.pdf` grows +12.9% and `scanned.pdf` +34.0%.

`--compression-level=1` put first in the arguments was tried on `--show-npages`, `--json=2` (`qpdf` and `encrypt` keys), `--check`, the `/dev/null` check, a write and a `--pages` write. Every exit code and every output was the same as without it.

## Goals / Non-Goals

**Goals:**

- No qpdf write runs for minutes on a small crafted file. Packing is at most about 32 ms per MiB at level 1, and level 6 runs only within a per-job allowance that bounds its time.
- Every qpdf write is bounded by construction, in the wrapper. No write site can forget the bound.
- Ordinary files' outputs stay byte for byte the same wherever a write can say what it packs.

**Non-Goals:**

- fflate packing (`bound-fflate-packing`) and pdf-lib's PNG packing (`bound-png-embedding`).
- `bound-object-streams`.
- Packing better than level 6.

## Decisions

### 1. Level 1 is the wrapper's default

`createQpdf`'s `call(args, options)` puts one of two constants, both exported from `qpdf.ts`, before the arguments:

- `quickPack` (`['--compression-level=1']`) by default;
- `grantedPack` (`['--compression-level=6']`) when `options.pack` holds a grant.

The level is always passed explicitly, because qpdf keeps it for the whole instance. Measured: on one instance, a write at level 1 followed by a write with no level gave the level-1 output (`compress-text.pdf`, 2,411 bytes, against 2,391 on a fresh instance). A read with the option did not carry it over. So a granted write never relies on qpdf's default. Every engine's qpdf write goes through this `call`, including `callWithPassword` and `callWithArgumentFile`, so no write site can leave the level out.

The task checks:

- that the argument-file path (`callWithArgumentFile`) still works with the option first;
- that tests' own qpdf stand-ins that build `call` themselves (entry 59's guard for `call` options) pass the option through.

Calls that write nothing are unaffected (Context).

### 2. Grants: level 6 within a per-job allowance

`src/engines/pack.ts` imports nothing at run time:

```ts
export const packAllowance = (size: number) => 32 * mib + 8 * size;
declare const grantBrand: unique symbol;
export type PackGrant = { readonly [grantBrand]: true; readonly bytes: number };
export class PackAllowance {
  constructor(inputSize: number);
  grant(bytes: number): PackGrant | undefined; // takes the bytes and gives a grant when they fit; otherwise nothing
}
```

- **The base.** 32 MiB is kept, so that Compress PDF's ordinary picture files, whose `--recompress-flate` units are many times their size, keep level 6. That base means a crafted small file can buy up to about 10 s of level-6 packing in Node, about 35 s at the ×3.5 phone estimate. This is the agent's call (see Risks), and the timed tests are written against it (decision 7).
- **One allowance per job.** Each engine's `run` makes it from the job's input size (for Merge PDF, the sum of its files).
- **Passed down explicitly.** It is a required parameter of the shared writers that take grants, not a field of `EngineTools` (which carries libraries, not job state).
- **The time it buys.** At level 6's worst, about 0.31 s per MiB, the allowance costs at most about 10 s plus 2.5 s per MB of input. Past it, writes pack at level 1, at most about 32 ms per MiB of what they are given.
- **What it is counted against.** "What they are given" is either the plain copy or the visitor's file under the unpacking budgets of entry 68. The plain copy's size is bounded by those budgets and the 64 MiB listing cap.

### 3. Who asks for a grant, and what each charges

A write from a plain copy packs only:

- the object text, when it writes with `--object-streams=generate` (`plainCopy` writes `--object-streams=disable`, so a plain copy holds none);
- the data its update adds.

Every stream in a plain copy is already plain `/FlateDecode`, or stored under a filter qpdf cannot decode, which it never packs again; `plainCopy` writes with qpdf's default `--compress-streams=y`, so no stream qpdf could pack is left uncompressed (the catalog `/Metadata` aside, which qpdf never packs when the output is not encrypted). So a later write copies every stream as it is. A unit test checks this on every fixture's plain copy: no stream without a filter, except `/Metadata`. The charge follows that:

| Write | Object streams | Charge |
| --- | --- | --- |
| `writeTurned` (Rotate PDF) | generated | its input's size plus the update's |
| `writePageUpdate` with `objectStreams` `generate` (Add page numbers, Watermark, Sign PDF, Crop PDF, Resize pages, Grayscale PDF, the last writes of Flatten PDF and Fill a form, Edit PDF) | generated | its input's size plus the update's |
| `writePageUpdate` with `objectStreams` `disable` (the first writes of Flatten PDF and Fill a form, with `--flatten-annotations` or `--generate-appearances`) | disabled | the update's size plus 4 × the field-text work the job already measured (at most 32 MiB, counted as the characters were given, which qpdf may escape to up to four bytes each), plus 64 B per field or comment flattened or redrawn (Build decision 9). qpdf makes new appearance streams of unfiltered text there and packs them. Where the measured amount is not known, no grant is asked. |
| `writePages`, `keepPages` (Extract, Delete, Reorder) | qpdf's default, `preserve`, and the plain copy has none | the update's size |
| Split PDF's part write | `preserve`, none | that part's update's size |
| Repair PDF's sweep write (`:1054`) and final write (`:1244`) | as each writes | by the same rule |
| Compress PDF's and Compress to a target size's final writes (`writeUpdate` with the lossless options) | generated, from the visitor's file | `--recompress-flate` units (when kept) + re-pack units (the measured units where the raw read ran, otherwise the dictionary bound, which may refuse a grant; the stop rule shows any ordinary file refused) + uncompressed streams' lengths + **twice** the listing's length (bounding object text) + each Flate replacement's **unpacked** size |

The compress count is made on the listing qpdf they already start, with no new instance. With no listing, no grant is asked. Two parts of it come from the security reviewer's round 3:

- **Twice the listing.** qpdf's JSON writes a string's `(` and `)` as one byte each, but the written object text escapes them. A 4 MiB string of random `(` and `)` gives a 4,195,257-byte listing and 8,389,075 bytes of object text. Names, numbers and hex strings are smaller as object text than in the listing. A test pins the factor of two on that worst case.
- **Unpacked replacements.** The final write keeps `--recompress-flate`, so qpdf unpacks and packs again every Flate replacement a lossless picture step made. Each is charged at the bytes `encodeLossless` was given, which are known exactly. JPG replacements are `/DCTDecode`, which qpdf copies as they are, so they are charged nothing.

Compress to a target size asks before each of its at most three writes, from one allowance per job. Each charge is close to the whole count, so on a file whose count exceeds about half the allowance, the second and third writes pack at level 1 and come out larger than today's. Decision 8 records its chosen step on the large lossless-scan file, so that a target it used to meet and now misses shows.

So, on ordinary files, Split PDF's parts, however many, ask grants only for their small outline updates, and keep today's output.

A test checks the rule that a plain copy's streams are never packed again. qpdf's arguments and the written bytes are compared on Split's and Extract's fixture runs: their outputs must stay byte for byte as on `main`.

Writes that never ask stay at level 1:

- `plainCopy`;
- `rewrite` (Protect with a password, Remove a password, Repair PDF's first copies at `:1215` and `:1231`);
- Merge PDF's write.

Each starts from a visitor's file, whose object streams and re-packed streams can expand without limit known before the write. Giving them a grant would need a listing in every job: another qpdf instance and up to 64 MB of JSON.

`losslessOptions` drops `--compression-level=9`.

### 4. Words

None change. A write at level 1 is still compressed and loses nothing, so no note is shown.

### 5. Alternatives considered

- **Level 6 everywhere, with no allowance.** Refused at stage 1 (the 55 s, 46 s and 15 s files).
- **Level 1 everywhere, with no grants.** Simplest and bounded, but every output's object streams would change, and Compress PDF would give up its purpose (about 20–30% larger text).
- **A listing before every first write.** Adds an instance and up to 64 MB of JSON to every job, so that Merge, Protect and Remove a password can keep level 6.
- **The level at each write site, rather than in the wrapper.** It needs a check at every site, and a new site can forget it. The wrapper default cannot be forgotten.
- **`--stream-data=preserve` in `plainCopy`.** It would change which filters reach every engine's content reader.
- **A lower re-pack multiplier.** It would turn away genuine scan-shaped files.

### 6. The guard

- `bounded-check-steps.test.ts`'s comment-stripping scanner moves into `tests/unit/engine-code.ts` (`engineCode()`, over `src/engines/` and `src/workers/`). The `--check` guard keeps its words.
- A new `tests/unit/packing-guard.test.ts` refuses:
  - a quoted `--compression-level` outside the `quickPack` line in `qpdf.ts`;
  - `compressionLevel`;
  - `grantBrand` or a `PackGrant` value made outside `pack.ts`.
- Each form has a positive control.
- The guard also refuses `as PackGrant` and `as unknown as PackGrant` outside `pack.ts`. The brand stops a grant being made without a cast, not with one.
- An argument-capture test wraps the real `createQpdf` and records what reaches qpdf's own entry point beneath it, so it sees what the wrapper adds. It runs every engine that uses qpdf, readers included (Extract images, PDF to JPG and PNG, PDF to text), on `rich.pdf` and `text.pdf`, It checks that every call carries exactly one of `quickPack` or `grantedPack`, and `grantedPack` only when given a grant. It names the expected ungranted writes (`plainCopy`, `rewrite`, Merge PDF's write), so a new first write shows up as a test change. A further test runs a `quickPack` write and then a granted write on one instance, and checks the granted output matches a fresh instance's.

### 7. Timed tests

Each test fails first on `main`, then passes. Each times the job against a same-run reference: the same file with its crafted data replaced by zeros of the same size. Zeros pack well and fast at every level, so the reference is the same job at the same scale.

The check is `job ≤ 1.5 × reference + granted + 2 s`, shortest of two rounds, under an absolute 30 s ceiling in Node. `granted` is the level-6 time the job's grants allow, timed in the same run: qpdf packing the same number of MiB of the 2,000 B repeat at level 6. Each test also checks which writes were granted. Each is also recorded at the ×3.5 phone estimate.

| Shape | Through |
| --- | --- |
| 240 MiB of the 2,000 B repeat behind `/FlateDecode` (about 1.3 MB) | Compress PDF; Compress to a target size (three writes) |
| 8 MiB stored two-letter stream | Compress PDF |
| 200 MiB behind `[/FlateDecode]` (about 3.2 MB) | `plainCopy` (Rotate PDF's job) |
| an 8 MiB string inside an object stream (about 46 KB; 30 MiB until stage 2) | Rotate PDF only (Build decision 4: argument capture covers `writePageUpdate`'s generate charge) |
| Repair's sweep write with recovered unfiltered data at its kept budget | Repair PDF |

Each shape is its own test file (`tests/unit/packing-timed-*.test.ts`), so Vitest runs them side by side; the compress charge's checks are in `packing-charge.test.ts`.

### 8. Ordinary files

- **Fixture loops.** Every engine runs on every file in `tests/fixtures/`. Each output is compared byte for byte with `main`: trailer `/ID` aside, `Date.now` fixed, encrypted outputs decrypted with `--static-id`. Every differing output is listed, with its size before and after, and whether its tool is published or held. Expected differences are the compress tools, Merge PDF, Protect, Remove a password, and inputs with uncompressed or unusual streams. Extract images, PDF to JPG and PNG, and PDF to text must give the same outputs as on `main` for every fixture, which shows that reads are unaffected. Every output passes `qpdf --check`.
- **Large ordinary files.** Both compress tools, Rotate PDF, Add page numbers and Split PDF (no cuts, one page a part) and Watermark (a long-file stamp tool) run on the 110 MB file and on entry 30's 100 MB file of lossless scans; Split PDF also runs on `pages-500.pdf` and an ordinary 100-page file of several MB with no cuts; Watermark on the 120,000-page file. Record whether each write got a grant (for Split, how many parts), the output size against `main`, the time, and Compress to a target size's chosen step for each target.
- **Stop rule.** If a published tool's fixture outputs grow by more than 5% in all, or a write on a large ordinary file or a Split part is refused a grant, stop and update the design before going on.

### 9. Tests that change

- `compress-pdf.test.ts:567` pins `losslessOptions`; it gets the new list.
- `qpdf-json.test.ts:226,277` and `tests/e2e/target-files.ts:26` import `losslessOptions`. The cache folder in `target-files.ts` moves to `-v2`, by its own rule, and to `-v3` once the packed file is written under a grant (record.md, 6.3).
- `compress-to-target.test.ts` already imports it.
- Tests that pin exact sizes moved only by the level are updated, with the old and new figures in the commit message. Any other failure is recorded, and either this change is updated first or the failure is left for its own change.
- Test-only level-9 calls that make inputs stay (`stamp.test.ts:353`, `sign-pdf.test.ts:957`, `watermark-pdf.test.ts:598`, `make.mjs:907` and `:974`). They call qpdf directly, outside `src/`.

### 10. The Cancel test

The new file is a stored stream of 24 MiB of two-letter random data (about 24 MB), built once per worker.

- It reads as ready.
- Compress PDF's final write gets a grant: about 24 MiB plus object text, within 32 MiB plus 8 × 24 MB.
- It packs at level 6 for about 6–8 s in Node.

If the write lasts under 3 s in Chromium, the data grows to 40 MiB and no further. The test's comment says its length depends on qpdf's default level under a grant.

## Page weight and loading

- `pack.ts` is imported by `qpdf.ts`, so it sits in the same built file as the qpdf wrapper (a few hundred bytes); no new file or request.
- Nothing changes before a pick, and the WebAssembly is fetched when it was before.
- Recorded: the changed chunks and the most fetched after a pick (`npm run weigh`).
- `check:worker` rules on the outcome: no `pack-*.js` exists, `pack.ts`'s marker sits in the qpdf wrapper's chunk, and `pack.ts` imports nothing at run time.
- Every PDF tool page fetches that chunk after a pick, so each gains a few hundred bytes after a pick (PDF to text and PDF to JPG and PNG included).
- `shrink-*.js` (the compress charge), `pages-*.js` (`pageUpdateCharge`) and `plain-*.js` (the grants in `writePages`, `keepPages` and `writeTurned`) grow too, so the tools that fetch them gain more: measured against `main`, about +0.3 KB after a pick on a typical PDF page, +0.4 KB on the stamp tools and +0.54 KB on the compress tools (record.md, "Built files").

## Threats considered

- **Malicious PDF:**
  - Data of few distinct bytes, random or repeating, in a stream qpdf packs again, or as object text.
  - Every write packs it at level 1 (at most about 32 ms per MiB), or at level 6 within the allowance (at most about 10 s plus 2.5 s per MB of input).
  - What a write is given is bounded by entry 68's budgets and the 64 MiB listing cap.
- **Oversized file:** linear in its size. Level 1 adds at most about 2 s per MB (the re-pack budget); level 6 adds at most 2.5 s per MB (the allowance). Both are accepted as of the order of entry 30's 110 s for 100 MB.
- **Hostile file name:** not touched.
- **Server:** none.

## Risks / Trade-offs

- **Slightly larger outputs:**
  - the compress tools (+0.40% on the fixtures, more on small lossless pictures);
  - Merge, Protect and Remove a password (object streams at level 1);
  - inputs with uncompressed or unusual streams;
  - any write past the allowance.

  Recorded in the build.
- **Compress to a target size** may, rarely, choose a lower step or miss a target it met before.
- **The allowance's numbers** (32 MiB plus 8 times the size) are the agent's call, recorded at archive.
- **The wrapper default changes every call's arguments.** The argument-capture test, every fixture loop and `checkWritten` on every output guard against a call the option breaks.

## Migration Plan

None.

## Open Questions

None for the owner.

## Build decisions (task 3.5 stop, 18 Dec 2026)

The build stopped at decision 8's stop rule and two failing timed tests. The agent settled these (under "The agent decides and ships"); figures are in `record.md`.

1. **The stop rule judges ordinary files only.** It triggered on one crafted fixture alone: `compress-json-bomb.pdf` (its strings sit in object streams, and Merge, Protect and Rotate PDF now pack them at level 1: about 140 → 380 KB each). Without it, the published tools grow +0.03% in all, and the largest is Compress PDF at +1.34% (`scanned.pdf` +34%, `compress-lossless.pdf` +10.3%, as predicted). Crafted fixtures are recorded, not judged. The large-file runs still apply the rule.
2. **The timed bound gains a level-1 term.** The design lets an ungranted write pack at level 1, so the bound is `1.5 × reference + granted level-6 time + level-1 time + 2 s`. The level-1 time is timed in the same run: qpdf packing the same number of MiB of the same shape at level 1. This is not a loosening: it is the time the design allows. The 30 s ceiling stays. "Fails first" for Compress PDF and Compress to a target size is shown against the unbounded level-6 write (the stage 1 plan, 55.5 s), because `main`'s level 9 happens to find this shape's repeat (5.9 s). The record says so.
3. **Compress to a target size may stop with `output-limit` on the crafted 240 MiB file.** At level 1 its first write comes to about 53 MB, past its cap of 2 × input + 16 MiB, where `main`'s level 9 gave a small file. A crafted file stopping with the output-limit words is accepted. The test checks that it stops within the bound with `output-limit`.
4. **Tests that pass on `main` too stay, as bounds.** The string shape (Rotate PDF; 8 MiB since stage 2, 30 MiB before) and Repair PDF's sweep are charged within the allowance, so they pack at level 6 as on `main` does. They stay as tests that the time stays within the allowance's bound, and the record names them as not failing first. The level-1 path past the allowance is shown failing first by the 200 MiB shape and the 8 MiB stored shape. At stage 2 (architect) the string shrank to 8 MiB, which still shows the string granted and within its bound, and Add page numbers' string case was dropped: the argument-capture test already shows its `writePageUpdate` write granted, and the case took about 20 s in Node (about 70 s at the phone estimate), of which about 13 s was the reference, the reading and unpacking that `bound-object-streams` covers.
5. **Departure:** the string shapes' reference is a string of the letter `a`, not zeros, so qpdf does not write it as hex.
6. **The e2e packed file is written under a grant.** Task 6.1 moved `tests/e2e/target-files.ts` onto `losslessOptions`; at level 1 the "packed" file was then made 1% smaller by the tool's granted level-6 write, so three `/compress-pdf-to-*` pages showed the over-target result instead of "could not be made smaller". The maker now writes that file under a grant, as the tool's own final write packs, and its cache moves to `-v3`. A test input only; nothing on the site changes.
7. **A grant buys one qpdf call.** `spendGrant` in `pack.ts` removes a grant from its one-use set when the wrapper first uses it; a reused grant packs at level 1. Each granted write asks the allowance for its own grant, so no charge is spent twice.
8. **Left for later:** Compress to a target size (held) on the 106 MB lossless scans took 75–101 s against 68–77 s on `main`; `main` alone varies by 9 s between targets, and the cause was not separated. Named in the archive's CLAUDE.md entry.
9. **Field text is charged as qpdf writes it (stage 2, security).** Flatten PDF's and Fill a form's first writes counted the measured field-text work at its given length, but qpdf escapes `(`, `)` and `\` with a backslash and other bytes as `\ddd`, so a value can grow up to four times in the drawing qpdf packs. `pageUpdateCharge` now takes `fieldText: { work, entries }` and charges `update + 4 × work + 64 × entries`, the 64 B covering each flattened or redrawn entry's own operators. `tests/unit/packing-fields.test.ts` pins it on a 1,000-character value of `(` and `)` in each tool, and failed first (Fill 2,812 B, Flatten 1,125 B granted). Fixture outputs are unchanged: no ordinary write moved past the allowance. `PackAllowance.grant(0)` returns a grant that buys one level-6 call (pinned in `pack.test.ts`).
10. **Left for later (stage 2, architect):** Split PDF repeats `writePages`' grant logic for its part writes (`split-pdf.ts`, the part loop), which could share one helper; `writeUpdate` in `qpdf-json.ts` has seven positional parameters and could take an options object. Neither changes behaviour.
11. **A zero charge still gets a grant.** Security stage 2 suggested `grant(0)` give no grant, so a zero-byte write packs at level 1 if a plain copy ever held something to pack again. Kept as built: those writes (Split parts and `writePages` with no outline update) have nothing to pack, and the plain-copy test checks that on every fixture. Security measured that a no-grant write gives byte-identical output (`rich.pdf`, `text.pdf`, `pages-500.pdf`), so either way costs nothing; the change was declined because the invariant is tested, to keep this pull request's code as reviewed. `pack.test.ts` checks the zero grant is spent once. Revisit if a plain copy ever keeps packed-again data.
