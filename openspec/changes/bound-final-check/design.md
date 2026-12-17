# Design

## Context

Every PDF tool reads a file with qpdf (`readPdf`): it counts the pages, lists the dictionaries (capped), runs the filter check (`fix-filter-chains`), then walks the page tree. A job then hands the file to qpdf again:

- `plainCopy` (`--decrypt --object-streams=disable`);
- one of the writes (`--pages`, `--rotate`, a JSON update, `rewrite`);
- and a final `qpdf --check` on the result.

`CLAUDE.md` entry 66 recorded that those later calls have no bound of their own. It made bounding them a launch item.

## Measurements

All in Node, qpdf 12.2 WebAssembly, the site's own wrapper, one fresh instance per call. Probe files were built in the test with `page-tree-helpers.ts`.

| Shape (file size) | Call | Time, memory |
| --- | --- | --- |
| 4 pages × 10 references to one 16 MiB stream of `0 0 m `, shared `/Resources` (≈ 8 KB) | `--check` | 168 s |
| same, unshared | `--check` | 161 s |
| same | `--pages . 1-2 --` | 89.7 s (shared); 3 ms (unshared) |
| same | `--remove-unreferenced-resources=no --pages . 1-2 --` | 3 ms |
| same | `--decode-level=none --stream-data=preserve in /dev/null` | 2–3 ms |
| same | `--rotate`, `plainCopy`, `losslessOptions`, `--flatten-annotations=print --generate-appearances` | 2–116 ms |
| 4 pages × 10 × 16 MiB of spaces, shared | `--decrypt --pages . 1-z` (Merge) | 6.9 s |
| 5 × 10 × 16 MiB of spaces | `--check`; with `--decode-level=none` | 14.7 s, +448 MB; 13.2 s |
| `[/FlateDecode]` over 256 MiB of zeros (261 KB) | `plainCopy`; with `--decode-level=none`; with `--stream-data=preserve` | 1.7–2.5 s; 1.6 s; 2 ms |
| `[/Fl]`, `[/FlateDecode] /DecodeParms [null]`, `[/ASCIIHexDecode /FlateDecode]` | `plainCopy` | 1.7–2.1 s each |
| `/FlateDecode`, `/Fl`, `/RunLengthDecode`, `[/RunLengthDecode]`, `/RL`, Flate with `/Predictor 12` | `plainCopy` | 2–26 ms (left as they are) |
| `/LZWDecode` (test encoder) | `plainCopy` | exit 2 at 22–39 ms: qpdf unpacks LZW |
| Every fixture (34) | structural check vs `--check` | same exit codes (2 on the damaged, not-a-PDF and password-without-password files, 3 on `warning.pdf`, 0 elsewhere); never notably slower (`compress-json-bomb.pdf` 5.08 vs 4.88 s, `pages-500.pdf` 43 vs 86 ms, `compress-scans.pdf` 3 vs 463 ms) |
| `compress-bomb-attachment.pdf` | `--decode-level=generalized --compress-streams=n` to `/dev/null` | `bad_alloc` after 2.2 s (rejected variant) |
| Every fixture, pages 1–4 one at a time | `--pages` with `auto` vs `no` | same sizes on every fixture but `page-tree-lies.pdf` (2,931 vs 3,095 B) |

`qpdf --check` unpacks every stream whatever `--decode-level` says (as measured in `fix-filter-chains`). It parses every page's drawing once per reference, and decodes JPGs. The structural check reads and writes every object without unpacking anything. qpdf still checks the header, cross-reference, trailer, every object's syntax, the encryption and the password, and warns (exit 3) when it recovers anything.

## Goals / Non-Goals

**Goals:**

- No qpdf call in a job costs more than a bound we set: unpacking, drawing parsing and JPG decoding included.
- Ordinary files get the same outputs, outcomes and words as today.
- Outputs are still proven sound by real `qpdf --check` in tests.

**Non-Goals:**

- The browser's JPG decoding in the compress tools.
- PDF.js (bounded by the thumbnail cap).
- Fill a form's and Flatten PDF's own qpdf drawing calls, already counted.
- A time bound on qpdf itself: WebAssembly runs synchronously and cannot be stopped from inside.

## Decisions

### 1. One structural check replaces every in-job `qpdf --check`

`checkWritten(qpdf, path, passwordArgs = [])` in `src/engines/qpdf.ts` calls `[...passwordArgs, '--decode-level=none', '--stream-data=preserve', path, '/dev/null']` and returns qpdf's result. Every caller judges it with `finished` as before. The ten call sites are:

- `writePages`, `writeTurned` (`plain.ts`);
- `writePageUpdate` (`pages.ts`);
- `writeUpdate` (`qpdf-json.ts`, through `callWithPassword`);
- Split's parts;
- Protect's two checks;
- Remove a password's check;
- Repair's two.

Why this and not alternatives:

- `--check` with `--decode-level=none` still unpacks and parses (13.2 s above).
- Writing with `--decode-level=generalized --compress-streams=n` buffers decoded data (`bad_alloc`).
- Dropping the check loses the recovery warning and the password test that Protect and Remove a password need.

Exit 3 (warnings) stays accepted, as `finished` does today.

What is lost is the check that stream data unpacks and drawings parse. That check is for our own writes, which never change stream data except through our own capped encoders, and those are covered by tests that run real `qpdf --check` (quality-gates). A visitor's damaged stream data passes through as it came, as qpdf's own rewrite would keep it.

A guard test scans `src/engines` for `'--check'` and allows none outside comments.

### 2. Page selection

qpdf's `auto` (its default) looks for pages or forms that share an indirect `/Resources` or `/XObject` dictionary. If it finds any, it parses every selected page's drawing and every form those resources name, to drop unused names. The cost grows with the unpacked drawing times the number of references.

- **Merge PDF and Reorder pages** keep every page. Pruning only drops names no page uses. They always pass `--remove-unreferenced-resources=no`.
- **Split PDF, Extract pages and Delete pages** take `pruneMode(tools, plain)`, computed once a job, before the writes:
  1. **List.** `readDictionaries` lists a fresh qpdf on the plain copy (64 MiB cap). Past the cap: `no`.
  2. **Look for sharing.** Walk the pages (`pageTree` order) and, from each page's `/Resources`, the forms its `/XObject` names. This is a queue with each object once and at most 64 levels, past which the answer is `no`.
     - Sharing is any indirect `/Resources` or `/XObject` dictionary met twice.
     - A page with no own `/Resources` but an inherited one is treated as sharing.
     - With no sharing: `auto`, and qpdf will parse nothing.
  3. **Count with sharing.** The drawing work is the unpacked length of each page's `/Contents` streams, once per reference, plus each form named by its resources (followed through forms' own resources), once per page.
     - Lengths come from raw data (`readRawStreams`, `--decode-level=none`):
       - unfiltered: its length;
       - `/FlateDecode` or `/Fl` with no predictor: the browser's decompressor, counted with a stop;
       - anything else: `no`.
     - The count stops at `32 MiB + 2 × plain.length`. Past it: `no`.
     - qpdf's parse speed on dense operators was 7 MiB/s, so the budget holds the parse to about 5 s on a crafted file and to the file's own share on a real one.
  4. **Doubt.** A listing failure, a missing decompressor, or a stream id missing from a batch all give `no`.

`no` is always correct: the parts keep the shared resources as they are, so they can be larger. `auto` is today's behaviour. On all fixtures the two give the same sizes (above).

### 3. Streams the plain copy packs again, bounded at reading

`recodedProblem(listing, file, qpdfMaker, start)` in `src/engines/recoded.ts` runs in `readPdf` after `filterProblem`.

- **Which streams.** Those whose `/Filter`, read as `filterProblemIn` reads it, holds only generalized steps (`/ASCIIHexDecode`, `/ASCII85Decode`, `/FlateDecode`, `/LZWDecode`, `/RunLengthDecode` and their short names), with at least one unpacking step, and is not a single name `/FlateDecode`, `/Fl`, `/RunLengthDecode` or `/RL`. These are what `plainCopy` and the rewrites unpack: the qpdf behaviour measured above.
  - A filter with any other step (`/DCTDecode`, `/JPXDecode`, `/CCITTFaxDecode`, `/JBIG2Decode`, `/Crypt`) is left alone by qpdf at its default level.
  - It is counted as left alone, and a test pins that.
- **Quick pass.** Each stream's worst case is `raw × ratio`. The ratios are:

  | Step | Worst ratio |
  | --- | --- |
  | Flate | 1,032 |
  | LZW | 4,096 (a 12-bit code can name a string up to the table's size) |
  | RunLength | 64 |
  | A85, AHx | 1 |

  If the sum fits the budget, there is nothing to measure. Most real files end here, because most have no such stream.
- **Measure.** Raw data comes from a fresh qpdf (`readRawStreams`, now in `qpdf-dicts.ts`), in batches. Each stream is decoded step by step with a running total:
  - A85 and AHx: decoded in full (ratio ≤ 1);
  - RunLength: its output length counted without output;
  - LZW: counted by a length-only decoder that keeps each code's length, the same table rules as qpdf's decoder with `/EarlyChange` honoured;
  - Flate: through the browser's decompressor, bytes counted and the stream cancelled at the stop.
  
  A step's output feeds the next only when the next needs bytes (A85 and AHx before an unpacking step).
- **Budget.** The total stops at `256 MiB + 64 × file.length`.
  - This covers real LZW and Flate scans (ratios of 10 to 40 for mostly white pages).
  - It holds a crafted file's job work to about 2 s plus 0.45 s per MB at qpdf's measured 150 MB/s.
  - Past it: `unsupported`, `too-many-parts`, tree state `recoded`.
- **Damaged data** counts what decodes before the damage, as qpdf's copy would.
- **No decompressor** (only in tests that give none): the worst case stands.

### 4. Repair PDF's "nothing to repair"

`qpdfReads` replaces its `--check` with the structural check on the same instance and memory budget. Its answer `'sound'` becomes `'clean'`: a candidate, not a result.

For a `'clean'` file the job runs as for `'yes'`, with `rewrite` reporting whether qpdf warned. It gives no new file when all of these hold:

- the plain copy was written with exit 0;
- the sweep made no update entry and no replacement;
- the tree was not fixed.

The sweep returns whether it changed anything. The final check on the result uses the structural check before the listing, still under `maxListingGrowth`.

So a file with only damaged stream data is still repaired. A sound file pays a plain copy and a sweep before "nothing to repair". Both are bounded: the sweep's decoders are capped, and the plain copy is bounded by decision 3.

### 5. Protect and Remove a password

- **Protect** checks the result with `checkWritten(qpdf, '/in.pdf', ['--password=P'])`, which must finish. Then it checks with no password, which must fail with qpdf's invalid-password words. The `encrypt` JSON check stays.
- **Remove a password** checks `encryptedIn` as today, then `checkWritten` with no password.

### 6. Tests stay on `qpdf --check`

Every engine's fixture loop keeps running real `qpdf --check` on its outputs in Node (quality-gates). A new test asserts that no engine source passes `'--check'`.

## Risks / Trade-offs

- **Damaged stream data in our output goes unnoticed in the browser.** Mitigation: our writers are tested with real `qpdf --check` over every fixture. A visitor's own damaged streams were passing through untouched before too (qpdf's `--check` only warned, exit 3, which `finished` accepted).
- **Split, Extract and Delete parts can be larger** for files whose pages share resources and whose drawing is past the budget. This is correct output, and the fixtures are unchanged.
- **Reading time for files with streams to measure.** One more qpdf instance, plus a decode at native speed. Measured in task 6.
- **Repair PDF on sound files** costs a plain copy and a sweep. It is held, and found only after the main button either way.

## Threats considered

- Repeated references to one stream: the structural check never unpacks them, `pruneMode` counts every reference, and `--pages` with `no` never parses.
- Forms nested through resources: walked once per page, 64 levels, each object once per page.
- Progressive JPGs: no qpdf call in a job decodes DCT any more. `plainCopy` and the rewrites leave `/DCTDecode` alone at the default decode level, and a test pins this.
- LZW with a full table: the length decoder counts the longest strings qpdf could give.
- A filter array of only `/ASCIIHexDecode` names: ratio ≤ 1, already capped in length by `fix-filter-chains`.

## Weight and loading

- `recoded.ts` goes into `inspect-*.js` (planned +2.5 KB gzip, stop at 4 KB).
- `page-resources.ts` goes into the page tools' job files. It is fetched only by jobs that already load `plain-*.js`.
- No new built file is expected. `check:worker` gains:
  - `recoded.ts` imports only `./qpdf-dicts` and `./stream-filters` at run time;
  - its marker sits in `inspect-*.js`;
  - `page-resources.ts` imports nothing from `tools/`.

## As built

(Filled in after the build.)
