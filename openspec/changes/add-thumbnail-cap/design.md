# Design

## Context

See proposal.md for why. What shapes the approach:

- PDF.js runs in its own worker, started by the tool worker through `workerFromBlob` from `pdfjs-dist/build/pdf.worker.min.mjs?url` (`src/workers/tool.worker.ts`). A `?url` import is emitted as it is, with no transform, so a guard cannot be applied through it. Everything that unpacks or builds lives in that worker: the PDF parser and lexer (`Parser.getObj`, `Lexer.getString`, `getHexString`, `getName`), used for the file's objects, object streams, page dictionaries and every drawing; the decoders (`DecodeStream` and its subclasses, and the browser's `DecompressionStream` through `asyncGetBytesFromDecompressionStream`); pictures (`buildPaintImageXObject`); mesh shadings (`MeshStreamReader`, `_buildFigureFromPatch`); forms (`buildFormXObject`); sampled functions (`getSampleArray`); and field names (`_constructFieldName` for each widget, `#collectFieldObjects` for the document's field walk, which `_parsedAnnotations` awaits on every page that has any annotation). None of these classes is exported; the worker module exports only `WorkerMessageHandler`. So Repair PDF's way with pdf-lib (hooks on exported prototypes, `CLAUDE.md` entry 34) cannot reach them.
- Our drawing step, `src/engines/thumbnail.ts`, serves every caller: thumbnails on every PDF tool page (`render`, `AnnotationMode.ENABLE`), Crop PDF (`measure`: `getAnnotations` then a drawing with `ENABLE_STORAGE`; a fresh document per run of 2,000 pages), PDF to JPG and PNG (`draw`, `ENABLE_STORAGE`) and PDF to text (`text`, `streamTextContent`). Extract images uses no PDF.js in its job; Flatten PDF and Fill a form use it for thumbnails only. One PDF.js document is open at a time in a tool worker (`worker-core.ts` `kept` and its closing chain, and each engine opens and closes its own in turn).
- PDF.js's own options leave errors ignorable (`stopAtErrors` is not set): an error inside a page's drawing is logged and the rest drawn. On the page side, an operator-list error that arrives after the first chunk is swallowed and the drawing resolves (`_pumpOperatorList`), so an error alone cannot tell our step that a drawing was cut short.
- The thumbnail limit (10 s after the set has settled, `client.ts`) ends the worker on time, but memory peaks long before: the 1 GiB drawing reaches +2.2 GB in Chromium within 2 s.
- Requests must not depend on the file (owner, 22 Nov 2026); the 100 KB page budget; the Content Security Policy (`worker-src 'self' blob:`).

## Goals / Non-Goals

**Goals:**

- Bound, for each page PDF.js draws, measures or reads, and for opening a file and finding a page, what it unpacks, the objects and characters it reads, the pictures and mesh points it makes, and the field names it builds, on every PDF tool page and in every job that uses PDF.js, before the cost is paid.
- Leave every ordinary file's thumbnails, pictures, measurements and text exactly as they are.
- Tell the drawing step when a drawing was cut short, so no job gives a wrong picture or text silently.

**Non-Goals:**

- qpdf's own decoding of field drawings in Fill a form and Flatten PDF (`fix-field-drawing-reads`, after the box drawing).
- Memory inside the WebAssembly picture decoders past what their headers declare (JPEG 2000 `SIZ`, JBIG2 segments, fax `/Columns` and `/Rows` are counted before decoding; task 3.6 measures them in the browser), work on the page's own canvas, and drawing time none of the counts follows (proposal, out of scope).
- Any change to PDF.js's drawing results, options or helper data.

## Decisions

### 1. Guards inside PDF.js's worker, added at build time by one function

`scripts/pdfjs-guard.mjs` exports `guardPdfjsWorker(source, bounds = defaultBounds)` and `defaultBounds`. It takes the bounds and nothing else: no environment, no measuring switch. It is a list of places, each an exact text, the number of times it must match and its replacement, applied in a fixed order; any place found a different number of times throws naming it. The prototype has 50 places (51 matches: the end of an operator list and of a text content share one text) and applied unchanged to `build/pdf.worker.mjs` and `legacy/build/pdf.worker.mjs` of 6.5.438. Stage 1 round 2 added 14: the document count around `XRef.fetch`, the three cross-reference entry kinds, object-stream entries, annotations, character-map ranges and single entries, the PostScript program size and tokens, JPEG 2000's codestream size, JBIG2's segment headers, the fax size, forms read for text, and `GetPage`. Stage 1 round 3 added 7: a JPEG frame's size (two places: `JpegStream.decodeImage` marks whether the stream is a picture, and `JpegImage.parse` charges the frame after its `SOF`, before `prepareComponents`), an embedded font's translated data (`Font`'s constructor), a Type 3 font's glyph drawings (two places in `TranslatedFont.loadType3Data`), and a sampled or other function kept in the document's function cache (two places in `PDFFunctionFactory.create`).

The file's header holds the **upgrade procedure**: when `pdfjs-dist` changes, run the guard test; for each place it names, read the new PDF.js code around it, move the place's text to what PDF.js now says while keeping what the guard adds the same, and run the crafted-file tests (tasks 2.2, 3.5) and the fixture comparisons (3.4, 6.1) again before merging. A place that no longer exists in PDF.js is a design question, not a text fix: stop and update this change.

The inserted code holds no `fetch`, `fetchBinaryData`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `import(`, `importScripts` in any form (`self.importScripts`, `globalThis.importScripts`, a bracketed name), `new URL`, `console`, `postMessage`, `process`, `self` or `globalThis` (a test reads every inserted text; stage 1 round 2, privacy), and every error it makes carries fixed text.

### 2. How the guarded worker reaches the site

A Vite plugin, `pdfkaroGuardedPdfjs()` in `scripts/pdfjs-guard-plugin.mjs`, answers one import, `pdfjs-dist/build/pdf.worker.mjs?pdfkaro-guarded`, which `tool.worker.ts` imports in place of `pdf.worker.min.mjs?url`. The import sits in the tool worker, so Vite resolves it while it bundles that worker, with the worker's own plugin list, not the page's:

- **Registered twice in `astro.config.mjs`:** in `vite.worker.plugins` as a function that returns a fresh plugin each time (`plugins: () => [pdfkaroGuardedPdfjs({ mode: 'build' })]`), which is what bundles the tool worker in the build; and in `vite.plugins` for the dev server, which serves workers through the page's pipeline, with `apply: 'serve'` so that instance never takes part in a build and `vite.worker.plugins` is the only path to the shipped worker (stage 1 round 3, architect 4). Without the first, the build would leave the import unresolved or ship PDF.js unguarded (stage 1 round 2, architect 1).
- **Build:** `resolveId` claims the id; `load` reads PDF.js's worker source from `pdfjs-dist`, guards it with the default bounds, minifies it with `minify` from `vite`, puts back at the top PDF.js's licence notice and its `pdfjsVersion` and `pdfjsBuild` lines (the minifier drops them, and `check-worker.mjs` relies on `pdfjsVersion` to find PDF.js's code) followed by the changed-file notice, emits the result with `this.emitFile({ type: 'asset', name: 'pdf.worker.min.mjs', source })`, so it lands as `pdf.worker.min-<hash>.mjs` like today, and returns `export default import.meta.ROLLUP_FILE_URL_<ref>`.
- **Dev:** `configureServer` serves the guarded, unminified source at one fixed address under the base, and `load` returns that address.
- **Types:** `src/env.d.ts` does not exist today; the change creates it (`tsconfig.json` includes `**/*`, so it is picked up with no other change) holding `declare module '*?pdfkaro-guarded' { const url: string; export default url; }`, so `npm run check` passes (stage 1 round 3, architect 2).
- **The address the tool worker gets:** `import.meta.ROLLUP_FILE_URL_<ref>` must come out in the built tool worker as the same base-prefixed string form that `pdf.worker.min.mjs?url` gives today, because `workerFromBlob(pdfjsWorkerUrl, import.meta.url)` resolves that string against the tool worker's own address. Task 4.1 checks the built tool worker holds that string and no new `new URL(…, import.meta.url)`, and that `npm run check:base` passes under the sub-path (stage 1 round 3, architect 3).
- **One asset only:** Astro bundles the tool worker a second time for its server build. `check-worker.mjs` checks that `dist/` holds exactly one `pdf.worker.min-*.mjs`, that the tool worker names it, and that no other emitted file holds PDF.js's `pdfjsVersion` line apart from PDF.js's display file, the one file matching the existing pattern `/^pdf-[A-Za-z0-9_-]{8}\.js$/` (`scripts/check-worker.mjs` line 73); task 4.1 checks the same by hand on the first build.
- `minify` comes from `vite`, which Astro brings; it is not in `package.json` and none is added. A later Astro upgrade that drops it from `vite` makes the plugin's import fail, so the build fails loudly rather than shipping an unguarded worker.
- The tool worker still starts it through `workerFromBlob`. Prototype size: 1,197,368 B, 371,879 B by gzip -9 with the notices (round 1 prototype; task 4.3 measures the final), against 379,243 B for `pdf.worker.min.mjs`.

Why not otherwise: hooks at run time cannot reach the classes (Context); PDF.js's fake worker in the tool worker would not reach them either and gives up PDF.js's own worker; `?worker&url` would bundle PDF.js's worker as our own worker entry, with our chunk names and no place to guard; a qpdf pre-check (decision 10); waiting for upstream limits leaves every page exposed now.

### 3. Tests run the same guard

A Vitest `globalSetup` file guards the legacy worker once per run with the default bounds and writes it under `node_modules/.cache/pdfkaro/`, named by a hash of PDF.js's worker source, the guard's source and the bounds, written to a temporary name and renamed, so parallel runs never read half a file. A setup file imports it and sets `globalThis.pdfjsWorker`, which PDF.js's fake worker uses before importing its own file. Every unit test that draws then runs the guarded worker; a test checks that a crafted file is refused through the drawing step, so the guarded worker is the one in use. Tests that need other bounds build their own worker from `guardPdfjsWorker(source, small bounds)`.

Measuring scripts (never shipped, never in the suite) build the guard with `Infinity` bounds and append one line to their own copy that exposes the count state; `check:worker` refuses that line's name and `process.env` in the built worker.

### 4. Two kinds of count: one drawing, and one document

**Drawing counts** (unpacked bytes, picture bytes, reading units, name units) start at zero when a task starts while none is running (`startWorkerTask`: operator lists, text content, annotations), when a page is asked for while no task is running (`GetPage`), and when a new document is made from the file's bytes. They are not reset when a task finishes, so pictures still decoding after a drawing's last task are counted in that drawing. The task's own message handler (from the closure of `startWorkerTask`, or of `GetPage`) is kept as the one the signal goes to, so the signal reaches the document whose drawing it is. Our step asks for one drawing at a time per document; were two to overlap they would share one set of counts, which can only refuse sooner.

Opening a file and finding a page use the same bounds as a drawing. The round 1 allowance of one extra reading unit per file byte outside drawings is dropped (stage 1 round 2, security 4, which also settles architect 3): with it `pad100-48.pdf` (105 MB of padding before a 48 MiB page dictionary) opened and drew at 3.88 GB in Node, and `pad50-32.pdf` was refused only at 72.4 million units after 2.52 GB. Every ordinary opening fits the flat bound: the largest is the 120,000-page test file at 12,360,203 units (62%; opening reads every page dictionary to find the last page), then 2,280,203 (the 20,000-page coloured file) and 1,380,075 (`compress-json-bomb.pdf`). The worst case without the allowance is recorded in Measurements: the padded files now stop at the flat bound at +297 to +390 MB in Chromium, the extra over `pad0-48.pdf` being the 50 and 100 MB of the file itself. No file is refused for its size alone: the counts follow what PDF.js builds, not the bytes it holds.

Per drawing, not per document: a 500-page file's pages would add up past any useful bound, and the large scans file unpacks 26 MB a page.

**The document count** (`kept`, reading units) is never reset by a drawing; it starts at zero only when a new document is made, so in practice per opening (thumbnails keep one document open for the session; Crop PDF and PDF to text reopen every 2,000 pages, `CLAUDE.md` entry 38). It counts what PDF.js keeps for the document's life, which round 1 left unbounded (stage 1 round 2, security 3: `tree10.pdf`, 69 KB, climbed about 640 MB a page to 4.96 GB in Node over ten thumbnails; `annots8.pdf` the same):

- every reading unit charged while PDF.js fetches an object it keeps in its cross-reference cache (`XRef.fetch` into `fetchUncompressed` or `fetchCompressed`, at any depth; streams' dictionaries included, which can only refuse sooner);
- every cross-reference entry made (table, stream or rebuilt), 4 each;
- every annotation made (`AnnotationFactory.create`, for a page's annotations and for the document-wide field walk), 500 each;
- every character-map entry made (`CMap` ranges and single entries), 2 each (the fonts that hold them stay in PDF.js's font cache until `cleanup`, which only PDF to text calls);
- every embedded font PDF.js translates, from the translated file's length: 2 bytes a byte held (the worker's copy in its font cache and the page's copy), charged to the drawing's unpacked count and, at 8 bytes a unit, to the document count (`fontHeldBytes` 2, `keptBytesPerUnit` 8). PDF.js keeps every translated font for the document's life and tells fonts apart by a hash that includes `/Widths`, so many font dictionaries sharing one raw font file are translated, and kept, once each (stage 1 round 3, security 2). The font file's own decoded data was already counted as unpacked bytes; a raw, unfiltered file was not, since reading it gives a view;
- every Type 3 glyph drawing PDF.js parses (`loadType3Data`, outside `XRef.fetch`): the reading units used while each glyph is parsed, times 8 (`type3KeptPerUnit`), because the glyph's operator list is kept for the document's life on both sides and an operator holds more than a unit's worth of memory (stage 1 round 3, security 3: at 1 a unit, `t3x10.pdf` still reached 3.1 GB in Node and +2,110 MB in Chromium over four pages);
- every function PDF.js keeps in the document's function cache (`PDFFunctionFactory.create` with a reference): the unpacked bytes charged while it was made, at 8 bytes a unit, so a sampled function's 8 bytes a sample are kept counted (stage 1 round 3, security 4).

**One document at a time.** There is one PDF.js worker per tool worker, started once (`createPdfjsLoader`), and the document count is one variable in it, set to zero when a document is made. Every caller opens one document at a time today (thumbnails keep one; Crop PDF and PDF to text close each run's document before opening the next). So the count does not have to tell documents apart, but a second document opened while one is still open would reset the first one's count. `openDocument` in `thumbnail.ts` therefore refuses, with a fixed error, to open a document while another it opened is not yet closed (closing counts once `destroy` settles or the guard gives up on it), and task 3.5 checks it (stage 1 round 3, architect 1).

Bound 32,000,000. Past it, the step that would add to it is refused; every later page whose objects are already read still draws, and any page that needs a new object kept is refused. The largest ordinary total measured is the 120,000-page file: 12,000,118 once opened, 28 more a page drawn, so about 15,400,000 (48%) after a thumbnail session over every page (extrapolated from 5,000 pages drawn in one document; task 3.4 measures the whole session); each 2,000-page run of Crop PDF or PDF to text holds 12,000,118 (37%), as each run reopens the file. Every other ordinary file stays under 2,300,000 (SF 2809, 18 pages, all drawn: 2,216,942, of which about 1.7 million is its translated fonts and PDF.js's standard fonts, round 4; 478,516 before fonts were counted). The first 2,000 pages of the 120,000-page file hold 12,056,118 with fonts counted, the same as before, so the session figure stands. At 32,000,000 the crafted shapes that fill it (`tree10.pdf`, `annots8.pdf`, ten pages each) peak at +377 and +365 MB in Chromium; at 20,000,000 they reached +282 and +255 MB, but the 120,000-page file's session would have used 77%.

### 5. What is counted

The rule: **count where the work is made, before it is made.** Every object the parser makes, at any depth and wherever it is read; every character of every string, hex string and name the lexer reads; every picture's and mask's output before it is decoded; every mesh point; every decoder's growth; every field name's parts; and every structure whose size the file states, charged from that statement before PDF.js makes room for it. A count that was passed refuses every later count in the drawing.

**Every charge must be a number that is finite and not negative**, or the drawing is refused at once (stage 1 round 2, security 1: a picture `/Width -1000000000` or `-1` followed by 400 zeros, a soft mask `0 × Infinity`, or a sampled function `/Size [1.` and 400 zeros] made negative, infinite or NaN charges that cancelled the counts, after which a 1 GiB form reached 2.3 GB in Node and +2,198 MB in Chromium unreported). `__pkBytes`, `__pkPictures`, `__pkUnits`, `__pkKeep` and `__pkNames` all check `Number.isFinite(n) && n >= 0` first.

| Count | Counted | Bound | Largest ordinary | Why this bound |
| --- | --- | --- | --- | --- |
| Unpacked (per drawing) | each `ensureBuffer` growth (new size less old); twice each piece from the browser's inflater; what a JPEG frame's `SOF` asks of PDF.js's own decoder when the stream is not a picture (decision 5a); 4 bytes a byte of each embedded font translated; 16 × samples before a sampled function's array is made; 256 bytes for each mesh point read and for each point a patch is split into; 64 bytes a character-map entry; the JPEG 2000, JBIG2 and fax sizes of the inventory below | 256 MiB (268,435,456) | 120 MiB (`vector.pdf`, dense drawing); 64 MiB (`compress-scans.pdf`'s lossless page) | over twice the largest ordinary drawing |
| Pictures (per drawing) | width × height × 4 for every picture, `/SMask` and `/Mask` drawn, from its dictionary, before its decoding, after PDF.js's own `maxImageSize` check (decision 6a; cached pictures are not charged again) | 512 MiB (536,870,912), 134 million pixels: owner question 4 | 33.2 MiB (`compress-scans.pdf`, `scans.pdf`); 275 MiB for six phone photos on one page | an ordinary page of ten 12-megapixel phone photos (480 MB charged) draws as today; decision 6a |
| Reading units (per drawing and per opening) | in `Parser.getObj`, 1 for every object, plus 16 for a dictionary and 2 for an array; 1 for each dictionary key; 1 for each character of a string, hex string or name; 500 for each form drawn or read for text; 500 for each annotation made; 256 for each PostScript token; 8 for each cross-reference entry; 32 for each object an object stream declares, charged for its `/N` before its tables are made | 20,000,000 | 13,737,093 (`vector.pdf`, 69%); 12,360,203 opening the 120,000-page file (62%); 333,916 among fixtures and real forms (IRS 1040) | the dense vector file with a third to spare; at the bound every measured shape stays under +500 MB in Chromium |
| Kept (per document) | decision 4 | 32,000,000 | about 15,400,000 (the 120,000-page file over a whole session, 48%); 2,216,942 (SF 2809, fonts included) | twice the largest ordinary session |
| One token | a string or hex string past 4 Mi characters, a name past 4,096 bytes, a PostScript program past 64 KiB, refused before more is held | | not measured past 64 KiB (signature contents); Grayscale PDF's own Type 4 programs are 46 and 213 bytes | names are at most 127 bytes in the PDF standard; real Type 4 programs are a few hundred bytes |
| Field-name units (per drawing) | for each widget, every `/T` on its `/Parent` chain plus one a step, counted before the name is built; in the field walk, each full name's length before it is joined | 8 MiB (8,388,608) | 49,645 (IRS 1040) | chosen equal to Flatten PDF's bound for qpdf (`fix-flatten-full-names`) on purpose, for the same reason, but not shared code |

The weights were raised from round 1 where a crafted file's memory ran ahead of its units: a dictionary 16 (was 8), an annotation 500 (new), an object-stream entry 32 (new), a cross-reference entry 8 (new; at 4, 4 million free entries from a 4 KB stream opened unrefused at 0.50 GB in Node). With round 1's weights, `w400k.pdf` (400,000 small annotations in one object stream, 9.7 MB) reached +675 MB in Chromium; now +489 MB.

Past a bound a widget whose name is refused gets an empty name (nothing PDF.js draws on a canvas reads it), and the field walk stops where it is.

**Inventory: every structure whose size a file states** (stage 1 round 2, security plan-wide). Each has its count and a crafted test in task 3.5 (one past its weight at small bounds) and, for the measured shapes, in task 2.2:

| Structure | Where PDF.js makes it | Count | Crafted test |
| --- | --- | --- | --- |
| Decoded stream data, any filter | `DecodeStream.ensureBuffer`; the browser's inflater | unpacked, each growth; 2 × each piece | 1 GiB page, field and form drawings |
| Decoders that bypass `ensureBuffer` (stage 1 round 3) | `JpegStream` (`ensureBuffer` is empty; `decodeImage` sets `this.buffer` to `JpegImage.getData`'s output, sized from the frame's `SOF`); `Jbig2Stream`, `JpxStream` and `CCITTFaxStream` (also an empty or no `ensureBuffer`) | `JpegStream`: counted after its `SOF`, before `prepareComponents` (decision 5a). The other three have no `readBlock`, so they are decoded only as pictures, through `decodeImage`, already charged from their headers (rows below); read as data they throw at once | a form XObject and a `/FontFile2` filtered with `/DCTDecode` whose frame is 32,000 × 32,000 (task 2.2, task 3.5) |
| Pictures, picture masks, soft masks, explicit masks | `buildPaintImageXObject` | pictures, 4 B a pixel from the dictionary | 30/100 grey pictures, 60/100 masks, `smask.pdf`, `negimg.pdf`, `infimg.pdf` |
| JPEG 2000 codestream size (`SIZ`), which PDF.js prefers to the dictionary | `PDFImage` after `JpxImage.parseImageProperties` and PDF.js's own reduction | unpacked, 4 B × components × pixels of the reduced size | task 3.6: a 100 × 100 dictionary over a 60,000 × 60,000 `SIZ` |
| JBIG2 page information, regions, symbol dictionaries and text regions | the JBIG2 WebAssembly decoder | unpacked, before the decoder: 1 bit a pixel for each page and region the segment headers declare, 64 B for each symbol, 32 B for each text-region instance (an unknown page height counts 0; the regions it holds are counted) | task 3.6: a 100 × 100 dictionary over a 60,000 × 60,000 page; a symbol dictionary declaring 2³² symbols |
| Fax (CCITT) size | the CCITT WebAssembly decoder, sized by `/Columns` and `/Rows` | unpacked, ⌈max(width, Columns) / 8⌉ × max(height, Rows) | `/Columns 60000 /Rows 60000` under a 100 × 100 picture |
| Sampled functions | `getSampleArray`; kept in the document's function cache | unpacked, 16 B a sample (an `Array` of tens of millions of numbers costs more than 8 B a sample in Chromium); kept, the unpacked bytes charged while the function was made, at 8 B a unit | `fn-12k.pdf`, `nanfn.pdf`; ten pages each with its own 28-million-sample function (`sfx10.pdf`) |
| PostScript (Type 4) functions | `constructPostScript`, `ast_Parser` | program at most 64 KiB; 256 reading units a token | `ps16.pdf` (16 MiB program), `ps120.pdf` |
| Mesh shadings | `MeshStreamReader`, `_buildFigureFromPatch` | unpacked, 256 B a point read or split | 16,000 and 64,000 patches, data ending inside a patch |
| Character maps (CMaps), embedded or `useCMap` | `CMap` ranges (`#consumeBudget`) and single entries (`mapOne`) | unpacked 64 B an entry; kept 2 an entry | `cmap1.pdf`, `cmap4.pdf`, `cmap8.pdf` (one 16.7-million-entry range each) |
| Objects, arrays, dictionaries, strings, names | `Parser.getObj`, `Lexer` | reading units (and kept while fetched) | nested operands, 100 MiB string, 64 MiB hex string, 100 MiB name, `0 0 m` |
| Object streams | `XRef.fetchCompressed` | 32 units for each declared object, before its tables | `objstm-48.pdf`, `w250k.pdf`, `w400k.pdf` |
| Cross-reference entries (table, stream, rebuilt) | `readXRefTable`, `readXRefStream`, `indexObjects` | 8 units and 8 kept each | an xref stream of 4 million one-byte entries (task 3.5) |
| Page dictionaries and the page tree | `Catalog.getPageDict` through `XRef.fetch` | kept | `tree10.pdf`, `multi8.pdf`, `multi10.pdf`, `pad*.pdf` |
| Annotations | `AnnotationFactory.create` | 500 units and 500 kept each | `w250k.pdf` (Square), `w250kw.pdf` (Widget), `w400k.pdf`, `annots8.pdf` |
| Forms drawn or read for text | `buildFormXObject`; the form branch of `getTextContent` | 500 units each | one form drawn 1,000,000 times; `text4m.pdf` (text read through a form 4 million times) |
| Field names | `_constructFieldName`, `#collectFieldObjects` | name units | 200 and 800 widgets under a 1 MiB `/T` |
| Fonts: TrueType `loca`/`glyf`, Type 1 charstrings, CFF | PDF.js's font parsers, from the font's own decoded data | the font data's unpacked bytes; PDF.js caps glyph counts at 65,535 and CFF subroutine depth itself | CFF subroutine fan-out, four shapes (measured, bounded by PDF.js today); a TrueType font whose `maxp` declares 65,535 glyphs over 1 KB of data (task 3.5) |
| Embedded fonts translated and kept (stage 1 round 3) | `Font`'s constructor, after translation; kept in the font cache for the document's life, one translation per font dictionary (the cache key hashes `/Widths`) | unpacked, 4 B a byte of the translated file; kept, the same at 8 B a unit | 1,000 and 5,000 font dictionaries sharing one raw TrueType file on one page; 1,500 on each of ten pages |
| Type 3 glyph drawings (stage 1 round 3) | `loadType3Data`, parsed outside `XRef.fetch`, kept for the document's life | reading units as parsed; kept, 8 × the units each glyph used | ten pages each with its own Type 3 font whose glyph holds 4 million operators (`t3x10.pdf`) |
| Transparency groups and soft masks drawn | the page's canvas, not the worker | not counted (proposal, out of scope) | 2,000 nested groups, measured |

### 5a. JPEG frames read by PDF.js's own decoder

`JpegStream` decodes with PDF.js's JavaScript `JpegImage` whenever a JPEG-filtered stream is read as data (a form, font file, appearance, pattern, soft-mask group, function or colour profile), and for pictures wherever the browser's `ImageDecoder` is not used (Firefox, Node, CMYK, frames that do not match the dictionary). `JpegImage.parse` makes its block buffers from the frame's `SOF` (`prepareComponents`: 2 bytes for each of 64 × blocks per column × (blocks per line + 1) for every component, which the sampling factors can pad up to 120 times), and `getData` then makes the frame's samples; neither goes through `ensureBuffer`, so the counts never saw them (stage 1 round 3, security 1: a 4 MB form whose frame is 32,000 × 32,000 reached +2,094 MB in Chromium with round 2's guard).

The guard marks the `JpegImage` in `JpegStream.decodeImage` with whether the stream is a picture (PDF.js sets `drawWidth` and `drawHeight` only for pictures, in `PDFImage.getImageBytes`) and, in `parse`, right after the `SOF` is read and before `prepareComponents`, charges exactly what `prepareComponents` will allocate plus what `getData` makes from the frame's samples (1 byte a sample for a picture, whose 4-byte-a-pixel output is already in its picture charge; 2 for anything else, allowing for a colour conversion's copy), every charge finite and not negative:

- **not a picture:** all of it to unpacked bytes;
- **a picture:** it was charged 4 bytes a pixel from its dictionary already (decision 6a), so only what the frame asks past 12 bytes a drawn pixel goes to the picture count. An ordinary photo decoded in JavaScript asks about 6 bytes a pixel (three components at 4:2:0), 9 (at 4:4:4) or 12 (CMYK at 4:4:4, as in print files) and is charged nothing more beyond a few bytes a line of padding, so Firefox's and Node's photo pages draw as Chromium's; a frame larger than its dictionary, or padded by its sampling factors or component count, is charged the excess.

A frame with a sampling factor of 0 is left to PDF.js, which makes no buffer for it.

### 6. Pictures unpack only what they show; the inflater is fed in pieces; meshes stop at their end

`FlateStream.getImageData(length)` already asks for the bytes a picture shows, but the browser path unpacks the whole stream first. The guard passes that length to `asyncGetBytesFromDecompressionStream` and stops reading once it has it; the bytes used are the same as today (PDF.js already cut the data to `length`). Measured: the 1 GiB picture bomb now unpacks about 10 MB with its output charge and draws the same.

Today PDF.js writes the whole packed stream to `DecompressionStream` at once, and Chromium unpacks all of it whatever is read: with the counts in place but this unchanged, the 1 GiB drawing still reached +1,113 MB in Chromium. The guard writes 16 KiB at a time, waiting on `writer.ready` before each piece; on a refusal the reader is cancelled and the writer stops. Measured after: +170 MB; an ordinary 120 MiB stream is no slower (0.67 s against 0.71 s).

`MeshStreamReader.readBits` ORs `getByte`'s −1 into its buffer when the data ends inside a value, so `hasData` never turns false on a stream with no known end. The guard marks the reader ended when `getByte` gives −1, and `hasData` then answers false: the shading is drawn from the points read. A mesh whose data ends cleanly is unchanged.

### 6a. Pictures: what is charged, and in what order

PDF.js decodes every picture a drawing shows at its full size, whatever the drawing's scale (for a thumbnail as for PDF to JPG), and the page's side holds every decoded picture of the drawing until the drawing ends and our step calls `cleanup`. Measured in Chromium (unguarded, whole browser over its baseline): a page of six different 12-megapixel phone photos (4000 × 3000 JPGs, 7.5 MB) +545 MB at thumbnail scale and +491 MB at PDF to JPG's 150 ppi; ten of them (12.5 MB) +761 MB and +780 MB; four 16-megapixel pictures +529 MB. That is about 6.3 bytes a pixel, held at once, so no accounting can bound memory below what an ordinary page of photos already costs; the question is only where the line falls.

So pictures get **their own count**, apart from unpacked bytes: width × height × 4 for every picture, `/SMask` and `/Mask` drawn, from the dictionary, before decoding. Round 1 charged them to the 256 MiB unpacked count, which refuses a page of six phone photos (6 × 48,000,000 = 275 MiB): no thumbnail, PDF to JPG and PNG and PDF to text stopped, Crop leaving the page (stage 1 round 2, program manager 1). Proposed: **512 MiB** (134 million pixels, about eleven 12-megapixel photos). Under it six and ten photos draw exactly as today (+537 and +761 MB, the same as unguarded); the cost is that a crafted page of pictures can reach what such a page costs: twelve 16-megapixel JPGs (16 MB) +780 MB, sixty and a hundred picture masks +648 and +638 MB, against +432 and about +380 MB at 256 MiB. This is owner question 4, asked before the build with these figures; at 256 MiB, a page with more than about 67 million pixels of pictures (five phone photos) gets no thumbnail and stops PDF to JPG and PNG and PDF to text.

**Order against PDF.js's own limit** (program manager 2): the charge is inserted after PDF.js's `maxImageSize` check (16,777,216 pixels, `maxImagePixels` in `thumbnail.ts`), so a picture PDF.js removes is never charged, and a page of pictures over 16 megapixels draws as today (blank where PDF.js removes them). Measured: a scan page of two 35-megapixel pictures (7000 × 5000) draws in 0.13 s at +44 MB, guarded or not, charging nothing. A picture of exactly 16,777,216 pixels is charged 64 MiB. A soft mask or explicit mask is charged from its own dictionary only when its width and height are numbers; a negative, infinite or NaN product refuses (decision 5).

### 7. Telling the drawing step

On the first refusal in a drawing, the guard sends one helper-data request with the kind `pdfkaroLimit` and an empty file name through the kept handler, whatever `useWorkerFetch` says, and ignores its answer or failure (`.catch(() => {})`, inside a `try`). It is sent before the drawing's last message, so our step has counted it by the time the drawing resolves (measured on every crafted file in Node and Chromium). Our `BinaryDataFactory` answers it with an empty array and counts it in `limited`, never in `refused`. As a second signal, an operator list, text content or annotation read that finishes in a refused drawing ends with an error.

The kind is fixed text in our guard; nothing in the file can make PDF.js send it.

### 8. What each caller does

`thumbnail.ts` reads `limited` before and after each step:

- `render` (thumbnails): rose → throws; the worker's thumbnail answer is no picture, as for any failed thumbnail.
- `measure` (Crop PDF): rose → `{ kind: 'unsafe' }` for that page only. Not sticky, unlike `refused`.
- `draw` (PDF to JPG and PNG) and `text` (PDF to text): rose → throws an error named `PageTooLarge` with that page.
- `openDocument`: a refusal while opening → closes and throws `PageTooLarge` with no page. Crop PDF catches it for that run and leaves every page of the run (owner question 3); PDF to JPG and PNG and PDF to text let it through, and the worker reports `page-too-large` with no page ("A page has too much drawing on it to convert here…").
- `PageTooLarge` lives in `thumbnail.ts` with the same name and message as `content.ts`'s, with a comment saying why it is a copy (importing `content.ts` would add its 7 KB built file to every PDF page's pick set) and that it differs only in also allowing no page. `worker-core.ts` already maps the name to `page-too-large`; a unit test checks it does so with and without a page.
- The registry test's rule widens to engines that import `openDocument` as a value from `../thumbnail` (a value import, not `import type`; stage 1 round 2, architect 2). The test checks that exactly `crop-pdf`, `pdf-to-images` and `pdf-to-text` match, and that `compress-pdf`, `compress-to-target` and `webp-tiff-to-pdf`, which import only types from it, do not: `pdf-to-images` and `pdf-to-text` get `'convert'`, `crop-pdf` gets `'crop'` as a backstop.

### 9. Words

No new sentence. The existing `pageTooLargeSentence(page, action)` is shown on PDF to JPG, PDF to PNG and PDF to text; a thumbnail with no picture, a page Crop leaves and "No pages were cropped." are existing states. The page text below the tools is unchanged.

### 10. No qpdf pre-check

Finding bombs with qpdf before PDF.js draws was set aside. It would read every stream's raw data at every pick on every PDF page (Extract images' plan on the 106 MB scans file peaks at 0.92 GB in Node) and inflate it with `fflate`; each extra qpdf instance is another WebAssembly request (`CLAUDE.md` entry 24), and batches would make the count depend on the file. It would also miss most measured shapes: field names, forms drawn many times, nested objects, long strings, pictures from little data, meshes and sampled functions are not unpacking problems, and which objects a page reaches is PDF.js's own walk.

### 11. Draw without annotations past a name count

Set aside: the count would have to come from qpdf (decision 10's costs), PDF.js's document-wide field walk runs for any page with any annotation, links included, and Crop PDF and PDF to JPG and PNG need the annotations drawn.

### Rules for the code

Engines stay pure: `thumbnail.ts` makes no request and reaches PDF.js only through `tools`. PDF.js still runs in its own worker, started from the tool worker; the UI thread processes nothing. WebAssembly is fetched after a pick, as now. No file hands over between tools here; no server.

### Page budget, WebAssembly and requests

Before a pick: unchanged. After a pick on a PDF page: the same files in the same order; PDF.js's worker changes name and size (round 1 prototype 371,879 B by gzip -9, −7,364 B; the round 2 places add about 3 KB before minifying), measured in task 4.3. The inserted code makes no request; `check:worker` checks that the built worker's counts of `fetch`, `XMLHttpRequest`, `import(`, `new URL` and `import.meta.url` equal those of PDF.js's own minified worker (prototype: 33, 1, 1, 2 and 2 in both) and that no other asset is emitted for it. `uniform-requests.spec.ts` gains crafted inputs (task 5.3).

## Measurements

Prototype guard (`scratchpad/thumbcap4/guard.mjs`, round 4: the bounds of decision 5 with pictures at 512 MiB; every shape of rounds 1 to 3 was run again against it in Node, and the worst older ones and every round 3 shape in Chromium, with the same results as round 3 within measuring noise unless stated) on `pdfjs-dist` 6.5.438, one page drawn at 0.3 scale with annotations unless stated. Node: the process's peak RSS (the legacy worker, as the unit tests run it). Chromium 1243 headless: the whole browser's peak over its baseline (about 400 MB), the page drawn by PDF.js with its own worker (the modern build, as the site ships it). Every run was capped at 6 GB and 60 to 120 s. "Today" for round 1's rows is round 1's measurement (rows marked † the stage 1 security review's); round 2's "today" rows were measured again here. "Reported" means our step received the signal.

| Crafted file | Node today | Node after | Chromium today | Chromium after | Reported |
| --- | --- | --- | --- | --- | --- |
| Page drawing to 1 GiB | 13.4 s, 2.31 GB | 0.75 s, 0.27 GB | 7.1 s, +2,203 MB | 0.28 s, +172 MB | yes |
| Field drawing to 1 GiB | 15.8 s, 2.30 GB | 0.77 s, 0.27 GB | 8.5 s, +2,202 MB | 0.25 s, +173 MB | yes |
| Picture data to 1 GiB | 8.9 s, 2.31 GB | 0.07 s, 0.13 GB | 2.1 s, +2,213 MB | 0.17 s, +61 MB | no, drawn as before |
| 200 / 800 widgets, 1 MiB `/T` | 23.0 s, 2.13 GB / 224 s, 2.77 GB | 0.31 / 0.36 s, 0.23 GB | 8.6 s, +915 MB / 135 s, +3,532 MB | 0.30 / 0.26 s, +98 / +91 MB | yes |
| Sampled function 12,000² | 5.7 s, 1.63 GB | 0.02 s, 0.12 GB | 5.6 s, +788 MB | 0.14 s, +29 MB | yes |
| One form drawn 1,000,000 times | 91 s, 5.81 GB | 2.6 s, 0.38 GB | 38 s, +5,643 MB | 1.6 s, +326 MB | yes |
| 64 MiB of `0 0 m` | 3.4 s, 0.59 GB | 2.3 s, 0.61 GB | 2.7 s, +477 MB | 1.35 s, +337 MB | yes |
| 16 forms of 16 MiB of spaces | 3.5 s, 0.21 GB | 1.5 s, 0.21 GB | 1.4 s, +170 MB | 0.67 s, +187 MB | yes |
| 30 / 60 / 100 1-bit 4000² grey pictures † | | 0.05 s, 0.12 GB | +2,364 / – / +4,314 MB | 0.2 s, +50 to +52 MB | yes |
| 60 / 100 4000² picture masks † | | 1.5 s, 0.19 GB | – / +4,488 MB | 1.6 / 1.8 s, +648 / +638 MB (round 4: +637 to +685 / +638 MB over four runs; at 256 MiB of pictures: +380 / +387 MB) | yes |
| Twelve 16-megapixel JPGs (16 MB) | | | 1.2 s, +896 MB | 1.0 s, +780 MB (round 4: +781 to +798 MB over four runs, round 3's guard +788 MB the same day; at 256 MiB: 0.6 s, +432 MB) | yes |
| Patch mesh, 16,000 / 64,000 patches † | 3.3 GB / – | 0.63 / 0.55 s, 0.48 / 0.44 GB | | 0.61 / 0.58 s, +286 / +257 MB | yes |
| Patch mesh of 1 MiB | | 0.49 s, 0.41 GB | | 0.43 s, +241 MB | yes |
| Patch mesh ending inside a patch † | over 6 GB | 0.51 s, 0.17 GB | still running at 60 s | 0.51 s, +79 MB | no, stops at its end |
| Nested operand, 4 / 12 million dictionaries † | – / 3.8 GB | 0.87 / 0.91 s, 0.50 / 0.58 GB | – / +1,954 MB | 0.52 / 0.59 s, +295 / +265 MB | yes |
| Nested operand of 64 Mi numbers † | | 1.7 s, 0.73 GB | | 0.82 s, +421 MB | yes |
| 30 / 100 MiB string with `Tj` † | – / 4.8 GB | 0.40 / 0.84 s, 0.29 / 0.43 GB | – / +3,275 MB | 0.32 / 0.39 s, +120 / +185 MB | yes |
| 64 MiB hex string; 100 MiB name † | | 0.67 / 0.65 s, 0.35 / 0.34 GB | | 0.36 / 0.28 s, +213 / +147 MB | yes |
| Page dictionary in an object stream, 12 million dictionaries | 9.6 s, 3.77 GB | 0.65 s, 0.52 GB | 4.5 s, +1,970 MB | 0.69 s, +284 MB | yes, the page cannot be found |
| The same behind 50 / 100 MB of padding (52 / 105 MB) | 6.1 s, 2.61 GB / 7.7 s, 3.88 GB | 0.84 / 0.92 s, 0.57 / 0.63 GB | 4.2 s, +1,367 MB / 5.6 s, +2,079 MB | 0.92 / 1.19 s, +331 / +391 MB | yes |
| Picture `/Width` −10⁹ / −10⁴⁰⁰, soft mask 0 × 10⁴⁰⁰, sampled function `/Size` 1.0…0, each then a 1 GiB form (1 MB) | 11.6 to 12.4 s, 2.31 GB | 0.02 s, 0.12 GB | 5.2 to 5.5 s, +2,202 to +2,204 MB | 0.14 to 0.19 s, +33 to +35 MB | yes |
| One / four / eight 16.7-million-entry character maps (1 to 7 KB) | 7.6 s, 1.26 GB / 28 s, 4.28 GB / over 6 GB at 53 s | 0.03 s, 0.12 GB | 5.6 s, +609 MB / 21 s, +2,142 MB / 43 s, +3,077 MB | 0.13 to 0.15 s, +33 to +35 MB | yes |
| Type 4 program of 16 / 120 MiB (25 / 184 KB) | over 60 s at 0.84 GB / over 60 s at 5.5 GB | 0.20 / 1.0 s, 0.20 / 0.53 GB | 57 s, +496 MB / over 60 s | 0.29 / 1.16 s, +112 / +411 MB | yes |
| 250,000 Squares / Widgets, 400,000 Squares in one object stream (6 / 6 / 9.7 MB) | 21 s, 3.62 GB / 6.2 s, 1.10 GB / 42 s, 5.65 GB | 2.8 / 2.7 / 3.4 s, 0.53 / 0.53 / 0.64 GB | 10.7 s, +2,266 MB / 3.9 s, +600 MB / 16 s, +3,071 MB | 2.5 / 2.8 / 3.5 s, +423 / +421 / +487 MB | yes |
| Ten pages of 2-million-dictionary page dictionaries, drawn in one document (`tree10.pdf`, 69 KB) | 11 s, 5.03 GB | 1.0 s, 0.69 GB, 8 pages refused | 7.2 s, +2,635 MB | 0.98 s, +361 MB | yes |
| Ten pages with one 2-million-dictionary annotation each (`annots8.pdf`, 70 KB) | 10.5 s, 5.04 GB | 1.1 s, 0.70 GB | 7.2 s, +2,599 MB | 1.0 s, +345 MB | yes |
| `multi8.pdf`, `multi8b.pdf`, `multi10.pdf` (page dictionaries in object streams, ten pages) | | 0.57 to 0.59 s, 0.49 GB | | 0.55 to 0.65 s, +250 to +252 MB | yes |
| Text read through a form drawn 4 million times (36 KB) | over 90 s | 2.0 s, 0.28 GB | over 90 s | 1.6 s, +197 MB | yes (10 s, +307 MB before forms read for text were counted) |
| 4 million one-byte cross-reference entries (4 KB of packed data) | 0.93 s, 0.47 GB | 0.52 s, 0.33 GB | 0.36 s, +227 MB | 0.28 s, +142 MB | yes, the file cannot be opened |
| A form filtered with `/DCTDecode`, frame 32,000² (4 MB) / 16,000² (1 MB) | 4.0 s, 2.18 GB / – | 0.01 s, 0.13 GB / 0.01 s, 0.12 GB | 3.7 s, +2,094 MB / 0.9 s, +546 MB | 0.17 / 0.16 s, +44 / +34 MB | yes |
| A `/FontFile2` filtered with `/DCTDecode`, frame 16,000² (1 MB) | 2.0 s, 0.64 GB | 0.03 s, 0.12 GB | 0.9 s, +551 MB | 0.17 s, +34 MB | yes |
| 1,000 / 5,000 font dictionaries sharing one raw TrueType file, one page (0.3 / 1 MB) | – / 8.2 s, 1.96 GB | 0.94 / 0.92 s, 0.36 GB | 1.9 s, +477 MB / 7.6 s, +1,766 MB | 0.79 / 0.85 s, +360 / +364 MB | yes |
| 1,500 such font dictionaries on each of ten pages, ten thumbnails (2.8 MB) | 5.5 GB (round 3 review) | 0.98 s, 0.36 GB, 9 pages refused | 24.7 s, +4,999 MB | 0.91 s, +369 MB | yes |
| Ten pages each with its own Type 3 font of 4 million operators, ten thumbnails (162 KB) | over 6 GB (round 3 review) | 1.6 s, 0.70 GB, 9 pages refused | still running at 120 s (+2,541 MB over four pages, round 3 review) | 1.1 s, +403 MB | yes |
| Ten pages each with its own 28-million-sample function, ten thumbnails (40 KB) | 1.25 GB (round 3 review) | 0.03 s, 0.12 GB | 4.0 s, +1,393 MB | 0.30 s, +32 MB | yes, each page |
| 10 million `0 g` (39 KB), a named known limit | 14 s, 1.57 GB | 11.8 s, 1.64 GB | 4.7 s, +744 MB | 3.9 to 5.2 s, +766 to +792 MB | yes, at the reading bound |
| JBIG2 page 60,000², JBIG2 symbol dictionary of 2³² symbols, fax 60,000² under a 100 × 100 dictionary | decoders not loaded in Node | refused before decoding | task 3.6 | task 3.6 | yes |
| JPEG 2000 `SIZ` of 60,000² under 100 × 100 | decoder not loaded in Node | charged 40 MiB after PDF.js's own reduction | task 3.6 | task 3.6 | no |
| 120 MiB of spaces (under the bound) | 1.6 s, 0.39 GB | 1.3 s, 0.38 GB | 0.71 s, +287 MB | 0.71 s, +287 MB | no |
| 2,000 nested transparency groups † | | 0.21 s, 0.19 GB | | 0.24 s, +52 MB | no (page canvas) |
| CFF subroutine fan-out, four shapes † | | 0.8 to 1.7 s, 0.13 to 0.26 GB | | 0.7 to 1.2 s, +35 to +165 MB | no |

Every shape ends under +500 MB in Chromium except the picture shapes at 512 MiB of pictures (owner question 4) and the named known limit of 10 million `0 g` (Known limits), which the guard leaves as it is today. Node's figures at the reading bound (0.5 to 0.73 GB) include about 0.12 GB of Node itself. The padded files' extra over `pad0-48.pdf` (+285 MB) is the 50 or 100 MB of the file itself, held by the page and the worker.

**Ordinary pages of pictures** (Chromium, decision 6a), before and after with the guard at 512 MiB: six 12-megapixel photos +545 / +537 MB at thumbnail scale, +491 / +547 MB at PDF to JPG's 150 ppi; ten photos +761 / +761 MB and +780 / +764 MB; four 16-megapixel pictures +529 / +434 MB; two 35-megapixel pictures (removed by PDF.js) +43 / +44 MB, charged nothing; round 4: six photos +510 MB and ten +758 MB after; six 12-megapixel CMYK JPGs at 4:4:4, which Chromium decodes with PDF.js's own decoder (decision 5a), +640 / +655 MB, drawn, nothing refused. With 256 MiB of pictures the six-photo page is refused (+401 MB). Thumbnails of the six-photo, ten-photo, six-CMYK-photo and 35-megapixel pages are pixel for pixel the same before and after (Node, where every JPG goes through PDF.js's own decoder and so through decision 5a's charge), with nothing reported.

**Ordinary files**, with the guard counting but refusing nothing (Node, every page drawn at thumbnail size with form values, up to 600 pages): every fixture (the password files with their password), the five real forms of Fill a form's survey, and the first 60 pages of the generated large files. Largest per drawing: unpacked 120 MiB (`vector.pdf`), 64 MiB (`compress-scans.pdf`), 21 MiB (`compress-lossless.pdf`); pictures 33.2 MiB (`compress-scans.pdf`, `scans.pdf`), 14.1 MiB (`compress-lossless.pdf`); reading units 13,737,093 (`vector.pdf`, 69%), 333,916 (IRS 1040), 251,930 (SF 2809), 109,220 (`pages-500.pdf`), 63,761 (`fill-kinds.pdf`); opening 12,360,203 (the 120,000-page file, 62%), 2,280,203 (20,000 coloured pages), 1,380,075 (`compress-json-bomb.pdf`); names 49,645 (1040), 8,191 (W-4); document count 12,000,118 for the 120,000-page file once opened, plus 28 a page drawn (12,140,118 after 5,000 pages; about 15.4 million, 48%, after all 120,000), 12,000,118 for each of Crop PDF's or PDF to text's 2,000-page runs; round 4, with translated fonts counted and PDF.js's standard fonts served as the site serves them: 2,216,942 (SF 2809, every page), 404,545 (1040), 193,795 (`pages-500.pdf`, every page), 185,334 (`fill-kinds.pdf`), about 62,000 for a fixture using one standard font; largest unpacked per drawing with fonts counted 4.8 MiB (1040) and 4.2 MiB (SF 2809) after the picture files; `multilingual.pdf` 6,331 reading units, 0.4 MiB unpacked, document count 56,041 (its fonts and their character maps included; 7,589 before fonts were counted); `chinese-unembedded.pdf` 571 and 786 (its map refused as today). With the default bounds no ordinary file passes any bound. Thumbnails (pixels) and text (pieces and positions) of every page of every fixture and real form are the same before and after, with no signal (40 files; again with the round 4 guard, plus the six-photo, ten-photo, six-CMYK-photo and 35-megapixel pages). Time, best of three, drawing and reading text of every page (Node, before / after): `pages-500.pdf` 1,199 / 1,104 ms; SF 2809 1,588 / 1,569 ms; 1040 743 / 688 ms; `fill-kinds.pdf` 325 / 321 ms; `compress-scans.pdf` 1,196 / 1,205 ms; `multilingual.pdf` 339 / 361 ms; the six-photo page 3,333 / 3,390 ms. Round 4: `pages-500.pdf` 930 / 926 ms; SF 2809 1,426 / 1,439 ms; 1040 666 / 567 ms; `fill-kinds.pdf` 307 / 276 ms; `compress-scans.pdf` 1,080 / 1,233 ms (again, best of five twice: 1,144 / 1,054 and 1,128 / 1,164 ms, noise); `multilingual.pdf` 341 / 318 ms; the six-photo page 3,241 / 3,278 ms.

Whole thumbnail sessions in Chromium (every page in one document, before / after): `pages-500.pdf` 8.47 / 8.47 s, +89 / +91 MB; SF 2809 1.14 / 1.04 s, +164 / +157 MB; `multilingual.pdf` 0.23 / 0.23 s, +43 / +43 MB; `compress-scans.pdf` 0.67 / 0.67 s, +234 / +224 MB; the 106 MB scans file (25 pages) 4.3 / 4.7 s, +711 / +701 MB; the first 2,000 pages of the 120,000-page file (one Crop run) 34.4 / 34.4 s, +370 / +351 MB. `vector.pdf`'s first page takes 45.6 / 45.2 s at +2,493 / +2,516 MB in Chromium, nothing refused: the memory is the page's canvas drawing 13.7 million operations, which no count follows, and the site's 10-second thumbnail limit ends the worker long before (proposal, out of scope).

JPGs whose frame disagrees with their dictionary (20,000 × 20,000 under 100 × 100, baseline and progressive) were checked in round 1: PDF.js 6.5.438 refuses them in 0.1 s at 122 MB, and uses the browser's `ImageDecoder` only when the frame matches the dictionary; the picture charge (width × height × 4 from the dictionary) is made before either path.

## Threats considered

| Threat | Handling |
| --- | --- |
| Decode bombs in any filter (Flate on both paths, LZW, RunLength, ASCII85, ASCIIHex, Brotli, predictors, decryption) in page drawings, forms, field and note drawings, fonts, functions, colour profiles, patterns, soft masks, object streams | every growth counted against 256 MiB (decisions 5, 6) |
| Picture data that unpacks far past its size | stops at its size (decision 6) |
| JPEG data read through PDF.js's own decoder, which bypasses the buffer growth (a JPEG-filtered form, font file, appearance, pattern, soft-mask group, function or profile; a JPEG picture whose frame asks more than its dictionary, or is padded by its sampling factors) | charged from the frame's `SOF` before `prepareComponents`: to unpacked bytes, or for a picture to the picture count past 12 bytes a drawn pixel (decision 5a) |
| Many font dictionaries sharing one font file, each translated and kept | 4 bytes a byte of each translation to unpacked bytes, and at 8 bytes a unit to the document count (decision 4) |
| Type 3 glyph drawings kept for the document's life | 8 kept units for each reading unit a glyph used (decision 4) |
| Functions kept in the document's function cache | the unpacked bytes charged while each was made, at 8 bytes a unit, to the document count; sampled functions at 16 bytes a sample |
| Many large pictures or masks from little data, through any decoder (Flate, CCITT, JPG, JPEG 2000, JBIG2, the browser's decoders) | width × height × 4 charged to the picture count before each is decoded, from its dictionary, after PDF.js's own size check (decision 6a; owner question 4) |
| Negative, infinite or NaN sizes that would cancel a count (picture, soft mask, sampled function, any charge) | every charge must be finite and not negative, or the drawing is refused (decision 5) |
| Mesh shadings: many patches, splitting, data ending inside a value | 256 bytes a point read or made; reading stops at the end of the data |
| A form, pattern or field drawing reused many times | 500 units a form; each reuse parsed again is counted again |
| Nested arrays and dictionaries at any depth, in drawings, page dictionaries, annotations, function arrays and object streams | every object counted in the parser, dictionaries 16, arrays 2 |
| Objects PDF.js keeps across drawings (cross-reference cache, page dictionaries, parsed annotations, fonts' character maps) | the document count, never reset by drawings (decision 4) |
| Object streams declaring many objects | 32 units for each declared object, before its tables |
| Cross-reference entries from little data (an xref stream with one-byte entries, a rebuilt table) | 8 units and 8 kept each |
| Many annotations | 500 units and 500 kept each |
| Character maps declaring millions of entries | 64 bytes an entry unpacked, 2 kept |
| PostScript (Type 4) functions | program at most 64 KiB; 256 units a token |
| Text read through a form drawn many times | 500 units for each form read for text |
| Very long strings, hex strings and names | every character counted; one token at most 4 Mi characters, a name at most 4,096 |
| Bombs read while opening a file or finding a page | the same counts and bounds as a drawing (no allowance for the file's size) |
| Long or deep field names, loops in `/Parent` | name units, counted before joining; PDF.js's own loop checks kept |
| Sampled functions declaring billions of samples | counted before the array is made |
| A refusal followed by work against another bound | every count refuses once one is passed, until the next drawing |
| Work still running after a drawing's last task | counted in that drawing; counts reset only when a drawing starts, a page is asked for with no drawing running, or a document is made |
| JPG frames that disagree with their dictionary | refused by PDF.js today (Measurements) |
| JPEG 2000, JBIG2 and fax streams whose own header asks for more than their dictionary | charged from the header before the WebAssembly decoder runs (JPEG 2000 `SIZ` after PDF.js's reduction, JBIG2 page, region, symbol and instance counts, fax `/Columns` and `/Rows`); task 3.6 measured them in Chromium: JBIG2 and fax are refused before decoding (about +70 MB), JPEG 2000 still reaches about +1.1 GB, as before, a named known limit (Known limits) |
| CFF subroutine fan-out in fonts; TrueType, Type 1 and CFF tables | measured: bounded by PDF.js today (Measurements); fonts' data counted as unpacked bytes; a TrueType font declaring 65,535 glyphs over 1 KB is task 3.5's test |
| Transparency groups and soft masks drawn on the page's canvas | not in the worker; measured, not bounded here |
| A crafted file making PDF.js send our signal | the kind is fixed text in our code; at worst a page is treated as too large |
| The signal reaching the wrong document | it goes through the running task's own handler |
| Hostile file name | never reaches PDF.js or any sentence; the sentence holds only a page number |
| Content Security Policy | unchanged; the guarded worker is a same-origin file started through `workerFromBlob`; nothing evaluates strings |

## Known limits

By the owner's answer of 4 Dec 2026 ("Fix these 3, then build"), round 4 checks only that round 3's shapes are closed; a shape found after it is recorded here and left to a follow-up change rather than reopening the plan. The build measures each again in task 5.2 and stops only if one is worse than recorded here.

- **Operator lists heavier than their reading units.** Each operator a drawing makes is charged only the reading units of its tokens. For the cheapest token shape with a heavy entry, `0 g` repeated (2 units an operator, each entry holding a converted colour on both sides), 20,000,000 units allow 10 million operators: a 39 KB file reaches +766 to +792 MB in Chromium (+744 MB unguarded, so the guard leaves it about as it is today) and 1.6 GB in Node, refused at the bound. Found while closing round 3's Type 3 shape, which has the same cause; Type 3 glyphs are bounded across pages by their kept charge (decision 4), and one page of them by the reading units as here. A charge for each operator list entry would close it, but at 1 unit an entry `vector.pdf` would use 82% of the reading units and at 2 units 96% (2,752,168 entries on its first page against 13,737,093 units), so the weight and the bound need their own measurements: follow-up change `fix-operator-list-weight`.
- **JPEG 2000 pictures whose header asks for a huge size** (task 3.6; owner, 4 Dec 2026, "Known limit, fix later"). The `SIZ` charge (40 MiB after PDF.js's own reduction) is made and the picture is not drawn, but PDF.js's JPEG 2000 decoder (WebAssembly, in Chromium) has already spent its memory: a 100 × 100 picture whose `SIZ` asks 60,000 × 60,000 or 20,000 × 20,000 at 3 components reaches +1,058 / +1,125 MB on the built site after the cap, against +1,016 / +1,015 MB before. In Node, where the decoder is not loaded, only the charge is checked. A follow-up change charges the header's own size before the decoder is called.
- **The site's own memory beside PDF.js** (owner, 4 Dec 2026, "PDF.js alone"). The ceilings of tasks 3.6 and 5.2 (+500 MB for shapes that are not pictures, +800 MB median for picture shapes) are judged on PDF.js's own memory, measured with the PDF.js-only script (`scratchpad/thumbcap4/chrome3.mjs`) and the shipped guarded worker: twelve 16-megapixel JPGs +775 / +795 MB, ten photos +749 / +763 MB, the 120 MiB Type 4 program +470 MB, 400,000 annotations +464 / +490 MB, 10 million `0 g` +778 / +792 MB. On `/merge-pdf` the site adds 40 to 100 MB (its copies of the file, qpdf reading it, a second file's thumbnail): +835.5 MB median, +513, +557 and +891 MB for the same shapes, recorded as known figures, not stops.
- Sampled functions charged across pages (stage 1 round 3, security 4, medium) are closed here rather than left: at 16 bytes a sample and kept at 8 bytes a unit, `sfx10.pdf` is refused page by page (Measurements).

## Risks / Trade-offs

- [PDF.js is upgraded and a guarded place moves or appears a different number of times] → the guard function throws, so the build and unit tests fail naming the place; a test checks every place's count and order in both builds; the upgrade procedure in the guard file's header (decision 1) is followed before merging.
- [The guarded worker drifts from what the tests run] → the same function guards both builds, and `check:worker` checks the built file holds the guards; task 5.2 runs the crafted files on the built site in Chromium and Firefox.
- [Minifying PDF.js with our build instead of PDF.js's own changes behaviour] → every fixture's thumbnails, pictures and text are compared before and after (tasks 3.4, 6.1), and the end-to-end suite runs every tool page in Chromium and Firefox.
- [A legitimate very dense page passes the reading units] → no thumbnail; PDF to JPG and PNG and PDF to text stop naming the page; Crop leaves it. The densest page we have reaches 69%. Owner question 2.
- [An ordinary page of many photos passes the picture count] → at the proposed 512 MiB, a page of more than about eleven 12-megapixel photos; at 256 MiB, more than about five. Owner question 4, before the build, with decision 6a's figures.
- [Opening the 120,000-page file uses 62% of the reading units] → opening reads every page dictionary to find the last page; a file of about 195,000 such pages would pass the bound and could not be opened by PDF.js, so it would get no thumbnails and PDF to JPG and PNG and PDF to text would stop with "A page has too much drawing on it…" (other tools are unaffected). Named in task 3.4 beside the dense vector file as the two ordinary counts past half a bound; owner question 2.
- [A document with very many different embedded fonts passes the document count] → translated fonts count 0.5 a byte (4 bytes held, 8 a unit), so about 64 MB of different translated fonts in one document fill it; SF 2809, the largest real form, holds about 3.5 MB with the standard fonts (7% with everything else). Past it, pages needing a new font get no thumbnail and stop PDF to JPG and PNG and PDF to text. Owner question 2.
- [A long thumbnail session passes the document count] → the 120,000-page file over every page reaches about 48%; past it, pages whose objects are already read still draw and new ones get no thumbnail.
- [A legitimate string over 4 Mi characters or name over 4,096] → that drawing or opening is refused. None measured; long strings are rare in drawings and in a file's objects.
- [Work outside drawings is a new route for a crafted file] → the per-byte allowance is dropped; opening uses the drawing's bounds, and the padded 105 MB file stops at +390 MB in Chromium, of which about 100 MB is the file itself.
- [Two drawings overlap and share counts] → stricter only; our step does not overlap them.
- [A refused name changes what a hostile form draws] → only past 8 MiB of names, which is reported anyway.
- [The signal shares the helper-data messages] → counted apart from refusals; `chinese-unembedded.pdf`'s refused map is checked unchanged.

## As built

Built on branch `claude/thumbnail-cap-build`, rebased on `8cf4e93` (`main` `feba27f`, PR #57, plus its archive). Every "before" below is `main`'s drawing step (`thumbnail.ts` of `1a72ab1`, unchanged by PR #57) with PDF.js's own worker, and every "after" this branch with the guarded worker, on the same machine and the same day.

### Departures from the plan

1. **The document count gives back streams (decision 4).** As planned (and in the prototype), every reading unit of an object fetched through `XRef.fetch` was charged to the document count. PDF.js never caches a stream object, so a stream's dictionary is parsed again at every drawing, and once the count was passed every later page with a drawing was refused, contradicting decision 4's "every later page whose objects are already read still draws" (found by task 3.5's test redrawing page 1 of the shared-font file). Within the same `kept objects` place (still 50 places, 51 matches): units are still charged as they are read, so a document past its count refuses a new object at once (the prototype's speed on `annots8.pdf`), a stream gives back its own units once it is known to be a stream, PDF.js's object numbers of streams are remembered for the document, and a stream read before is read again without being charged. Nested fetches are counted once. A charged-then-refused object is not left in PDF.js's cache. Effect on ordinary files: the document count no longer grows while drawing pages whose only new objects are streams; the 120,000-page file holds 12,000,118 after a whole thumbnail session of every page (37.5%; the plan's estimate was about 15.4 million, 48%).
2. **One token at its bound.** A string or hex string of exactly `tokenCharacters` was refused, because the check runs before the closing `)` or `>` is read; the check is now "more than". Names were already right ("at least", since the name loop ends before reading its terminator). Task 3.5 tests each at the bound and one past.
3. **A failed page lookup is remembered (task 3.3).** PDF.js keeps a failed `getPage` and answers the next request for that page from it, with no new work and so no new signal; `thumbnail.ts` remembers pages whose lookup passed a bound and throws `PageTooLarge` (no page) for them again.
4. **One document at a time is per PDF.js module (decision 4).** `openDocument` refuses a second document while one it opened from the same PDF.js module is open (a `WeakSet` of modules). A tool worker has one PDF.js module, so this is the plan's rule there; existing stand-in tests that open documents on their own stand-in modules are unaffected.
5. **A page dictionary past the bounds is refused at opening.** PDF.js reads page 1's dictionary while it opens a file (`checkFirstPage`), and its last page's (`checkLastPage`); the object-stream page dictionary of task 2.2 therefore fails `openDocument` with `PageTooLarge` (no page), not the first drawing. What every caller shows is the same (no thumbnail; PDF to JPG and PNG and PDF to text "A page has too much drawing on it…"; Crop PDF leaves the run). In the ten-page dictionary file, the pages that cannot be found stop drawing with `PageTooLarge` carrying no page.
6. **Crop PDF's 1 GiB scenario uses 300 MiB.** qpdf's own `--check` of the written file runs out of memory on a page drawing of 1 GiB (`std::bad_alloc`; it passes 300 and 512 MiB), whatever PDF.js does, as on `main` (CLAUDE.md entry 34). The unit and end-to-end Crop tests use a 300 MiB drawing, past the 256 MiB bound. Crop PDF on the 12-million-dictionary file stops earlier, at qpdf's page reading ("The pages could not be read.", as on `main`); its opening scenario is tested with 1.3 million dictionaries (about 22 million reading units), which qpdf reads.
7. **The plugin runs before Vite's resolver.** Without `enforce: 'pre'`, Vite resolved the import to PDF.js's plain file. A build with the `vite.worker.plugins` entry removed fails with `MISSING_EXPORT`, as task 4.1 wants.
8. **`check:worker` counts calls.** It counts `fetch(` rather than the bare word: the two minifiers write property names such as `fetchUncompressed` differently (184 against 198 bare words). The counts of `fetch(`, `XMLHttpRequest`, `import(`, `new URL` and `import.meta.url` are 33, 1, 1, 2 and 2 in both files, as the prototype measured.
9. **The Firefox project runs `thumbnail-cap.spec.ts`** (CI only; `playwright.config.ts`), beside `csp.spec.ts`.
10. **The patch mesh ending inside a patch** is 546 one-bit patches in exactly 2,048 bytes (the review's `mesh-2.pdf`), leaving 4 bits of a further patch; a shape with one extra zero byte does not make PDF.js run away.
11. **One test reordered.** `pdf-to-images.test.ts` "draws pages that are not blank, matching the thumbnail of the same page" held a thumbnail document open while it ran the engine, which opens a second document on the same PDF.js; the one-document rule refuses that (a tool worker never does it: each job runs in a fresh worker). The engine runs now come first; every check is the same. Task 3.4's "unchanged" does not hold for this one test.

### Shipped worker, pages and requests (task 4.3)

PDF.js's worker: `pdf.worker.min.mjs` 1,271,915 B, 378,121 B by gzip -9 on `main`; the guarded `pdf.worker.min-Bo4eNP9O.mjs` 1,200,042 B, 371,634 B by gzip -9 (−6,487 B). Every page's weight before a pick is unchanged (the HTML differs only in hashed names and Astro's island id; `/pdf-to-jpg` reads 69.2 / 69.3 KB by brotli from rounding). Most fetched after a pick: 2,108.7 KB on `main` (8cf4e93), 2,102.8 KB after. The same files are fetched in the same order; `uniform-requests.spec.ts` passes with the crafted inputs of task 5.3. The tool worker holds the address as ``"/_astro/pdf.worker.min-Bo4eNP9O.mjs"`` (``"/pdfkaro/_astro/…"`` under the sub-path), the same form as qpdf's `?url` address beside it. `src/workers/messages.ts` and `worker-core.ts` are unchanged; `worker-core.test.ts` gains the `PageTooLarge` test.

### Ordinary files (tasks 3.4, 6.1)

- Every page of every fixture (33 files, the password files with their password) and of the five real forms: thumbnails, `draw` at PDF to JPG and PNG's settings, `measure` and `text` hashed through `main`'s step with PDF.js's own worker and this branch's with the guarded worker: all 38 files identical (2,500 page results; `damaged-cut.pdf` and `not-a-pdf.pdf` fail the same way), no signal anywhere.
- Largest counts (Node, measuring copy with `Infinity` bounds, every page up to 600, thumbnails with annotations): unpacked 120.5 MiB (`vector.pdf`), 64.0 MiB (`compress-scans.pdf`), 21.1 MiB (`compress-lossless.pdf`); pictures 33.2 MiB (`compress-scans.pdf`, `scans.pdf`), 14.1 MiB (`compress-lossless.pdf`); reading units 13,737,093 (`vector.pdf`, 69%), 333,916 (IRS 1040), 251,930 (SF 2809), 100,352 (W-4), 63,761 (`fill-kinds.pdf`); opening 12,360,203 (the 120,000-page file, 62%), 2,280,203 (20,000 coloured pages), 1,380,075 (`compress-json-bomb.pdf`), 665,214 (5,000 pages sharing one picture), 109,220 (`pages-500.pdf`); names 49,645 (1040), 8,191 (W-4); document count 12,000,118 for the 120,000-page file, opened, after one 2,000-page run drawn (Crop PDF) or read for text (PDF to text), and after a thumbnail session of all 120,000 pages in one document (53 min in Node, 4.4 GB peak, never growing), 2,164,563 (SF 2809, every page), 650,126 and 2,160,118 (the 5,000- and 20,000-page generated files, first 60 pages), 372,364 (1040), 170,226 (`pages-500.pdf`); CJK: `multilingual.pdf` 6,331 reading units, 0.4 MiB unpacked, document count 55,085; `chinese-unembedded.pdf` 571 and 758, its character map refused as today. Text readings of `multilingual.pdf`, `chinese-unembedded.pdf`, 1040 and `pages-500.pdf` stay under the drawing figures. No ordinary count passes half its bound apart from the two the plan names.

- Engine outputs (task 6.1, 4 Dec 2026): Crop PDF, PDF to JPG, PDF to PNG and PDF to text run on all 33 fixtures (the password files with their password) through `main`'s engines with PDF.js's own worker (8cf4e93) and this branch's with the guarded worker: all 132 results identical, hashed byte for byte (Crop's trailer `/ID` masked), failures with the same words. Outcomes: Crop gives a file for 22, no file ("No pages were cropped.") for 7 (`chinese-unembedded`, `compress-flate-bomb`, `compress-jpeg-mismatch`, `compress-kinds`, `compress-password`, `compress-scans`, `scanned`) and fails for 4 (`compress-json-bomb` "The pages could not be read."; `damaged-cut`, `damaged-xref`, `not-a-pdf` "qpdf could not read the file."); PDF to JPG and PNG give pictures for 31 and fail "Invalid PDF structure." for `damaged-cut` and `not-a-pdf`; PDF to text gives a file for 19 (`damaged-xref` included), no file for 12 and fails for the same two.
- Unit suite (task 3.2, 4 Dec 2026, head efe7990, code as 65a59eb): all 106 files one at a time with `--maxWorkers=2`, 3,641 tests passed, none skipped. With the cache emptied, two runs of `pdfjs-setup.test.ts` and `thumbnail.test.ts` started together both passed (41 tests each) and left one guarded worker file.

### Crafted files in Node (task 2.2)

Through the drawing step (`render` at thumbnail size; ten-page shapes all ten pages; `text4m` read for text), peak RSS of the process, capped at 6 GB and 60 s. Before: `main`; after: this branch.

| Shape | Before | After |
| --- | --- | --- |
| Page drawing to 1 GiB | 8.9 s, 2.31 GB | 0.70 s, 0.28 GB, refused |
| Field drawing to 1 GiB | 10.2 s, 2.31 GB | 0.58 s, 0.28 GB, refused |
| 1,000 × 1,000 picture, data to 1 GiB | 5.0 s, 2.32 GB | 0.10 s, 0.15 GB, drawn as before |
| 200 / 800 widgets, 1 MiB `/T` | 18.3 s, 1.39 GB / over 60 s (3.6 GB) | 0.39 / 0.42 s, 0.27 / 0.17 GB |
| Field walk alone, 800 widgets | over 60 s (3.5 GB) | 0.36 s, 0.17 GB |
| Sampled function 12,000² | 5.8 s, 1.72 GB | 0.06 s, 0.14 GB |
| Form drawn 1,000,000 times | over 60 s (4.7 GB) | 3.4 s, 0.38 GB |
| 64 MiB of `0 0 m` | 2.9 s, 0.92 GB | 2.2 s, 0.64 GB |
| 30 grey pictures / 100 masks | 5.4 s, 0.29 GB / 16.6 s, 0.42 GB | 0.10 s, 0.14 GB / 1.8 s, 0.17 GB |
| Mesh, 16,000 patches / ending inside a patch | 15.6 s, 3.29 GB / over 6 GB at 20 s | 0.82 s, 0.47 GB / 0.29 s, 0.18 GB, drawn |
| 12 million nested dictionaries | 9.1 s, 3.63 GB | 0.99 s, 0.59 GB |
| 100 MiB string / 64 MiB hex string / 100 MiB name | over 60 s (4.7 GB) / over 60 s (2.1 GB) / 5.5 s, 1.36 GB | 0.76 / 0.52 / 0.55 s, 0.44 / 0.38 / 0.36 GB |
| Object-stream page dictionary, 12 M; behind 50 / 100 MB | 7.5 s, 3.62 GB; 8.1 s, 3.67 GB / 9.0 s, 3.74 GB | refused at opening: 0.76 s, 0.53 GB; 0.92 / 1.18 s, 0.59 / 0.64 GB |
| Negative, −10⁴⁰⁰, 0 × 10⁴⁰⁰, `1.`+400 zeros, then a 1 GiB form | 9.2 to 9.9 s, 2.31 GB | 0.06 to 0.07 s, 0.14 GB |
| One / four / eight character maps | 7.2 s, 0.91 GB / 29.9 s, 3.42 GB / over 6 GB at 59 s | 0.07 s, 0.14 GB each |
| Type 4 program 16 / 120 MiB | over 60 s (0.85 GB) / over 60 s (3.6 GB) | 0.23 / 1.05 s, 0.21 / 0.55 GB |
| 250,000 Squares / Widgets, 400,000 Squares | 20.0 s, 3.59 GB / 5.8 s, 1.07 GB / 33.5 s, 5.69 GB | 2.9 / 2.5 / 3.9 s, 0.55 / 0.55 / 0.66 GB |
| 4 million one-byte cross-reference entries | 1.0 s, 0.50 GB | refused at opening, 0.59 s, 0.35 GB |
| `/DCTDecode` form 32,000² / 16,000²; font file 32,000² / 16,000² | 3.6 s, 2.19 GB / 1.1 s, 0.65 GB; 3.6 s, 2.19 GB / 1.0 s, 0.65 GB | 0.07 to 0.08 s, 0.14 to 0.15 GB |
| 1,000 / 5,000 fonts sharing one raw TrueType file | 1.8 s, 0.55 GB / 8.4 s, 1.97 GB | 0.98 / 0.95 s, 0.37 / 0.38 GB |
| Ten pages: page dictionaries / annotations / 1,500 fonts each / Type 3 / sampled functions | 11.5 s, 4.66 GB / 14.7 s, 5.90 GB / 36.5 s, 5.55 GB / over 60 s (4.9 GB) / 4.4 s, 1.27 GB | 1.0 / 1.3 / 1.0 / 2.3 / 0.07 s, 0.70 / 0.70 / 0.37 / 0.60 / 0.14 GB |
| Text through a form read 4 million times | over 60 s | 1.9 s, 0.30 GB |
| 10 million `0 g` (named known limit) | 12.3 s, 1.67 GB | 14.0 to 16.0 s, 1.44 to 1.67 GB, refused at the reading bound (the prototype's guard 15.1 s, 1.58 GB through the same harness) |
| 120 MiB of spaces (under the bound) | 1.2 s, 0.39 GB | 1.5 s, 0.40 GB, drawn |

On the current code, the tests of task 2.2 failed: 49 by assertion and 18 killed by a 4 GB / 45 s cap, with the 13 "text reads as today" tests passing (they guard unchanged behaviour); the mesh shape, once corrected (departure 10), was killed at 4.3 GB.

### Chromium on the built site (tasks 3.6, 5.2)

The built sites (`main` at 8cf4e93 and this branch), served by a plain file server, in Playwright's Chromium at 1280 px. On `/merge-pdf` each crafted file is picked with `text.pdf` after it (thumbnails are drawn in turn, so `text.pdf`'s picture shows once the crafted file's thumbnail has ended); the whole browser's peak over its baseline (about 420 MB), each shape in a fresh browser, the files passed by path (passing bytes through Playwright added up to +1.2 GB for the larger files, so an earlier run was discarded). Time is from the pick to `text.pdf`'s picture; `main` is held to 60 s, and its thumbnail limit (10 s) ends its worker. Picture shapes four runs each. Scripts: `scratchpad/build/chrome-site.mjs`, `chrome-all.sh`, log `chrome-all2.log`.

| Shape | Before | After |
| --- | --- | --- |
| Page drawing to 1 GiB | 5.9 s, +2,240 MB, drawn | 0.85 s, +208 MB, no picture |
| Field drawing to 1 GiB | 7.2 s, +2,240 MB | 0.73 s, +217 MB, no picture |
| Picture data to 1 GiB | 2.1 s, +2,252 MB | 0.78 s, +94 MB, drawn as before |
| 200 / 800 widgets; the field walk alone | 10.4 s, +1,055 MB / 10.9 s, +776 MB; 10.9 s, +733 MB | 0.87 / 0.92 s, +134 / +140 MB; 0.88 s, +143 MB |
| Sampled function 12,000² | 6.0 s, +823 MB | 0.65 s, +71 MB |
| Form drawn 1,000,000 times | 10.8 s, +1,747 MB | 1.7 s, +356 MB |
| 64 MiB of `0 0 m`; 16 forms of 16 MiB | 2.6 s, +514 MB; 1.8 s, +255 MB | 1.9 s, +377 MB; 1.2 s, +186 MB |
| 30 grey pictures | 3.9 s, +2,455 MB | 0.73 s, +99 MB |
| Mesh 16,000 patches / ending inside a patch | 10.8 s, +2,982 MB / 10.9 s, +3,957 MB | 1.4 s, +344 MB / 0.85 s, +124 MB, drawn |
| 12 million nested dictionaries | 4.3 s, +1,928 MB | 1.1 s, +330 MB |
| 100 MiB string / 64 MiB hex string / 100 MiB name | 10.8 s, +2,643 MB / 10.7 s, +1,580 MB / 3.2 s, +1,338 MB | 0.91 / 0.92 / 0.72 s, +231 / +251 / +270 MB |
| Object-stream page dictionary; behind 50 / 100 MB | 4.2 s, +1,926 MB; 6.3 s, +1,968 MB / 10.0 s, +2,008 MB | 1.0 s, +326 MB; 3.2 s, +365 MB / 5.6 s, +412 MB |
| Four bad sizes, then a 1 GiB form | 5.0 to 5.6 s, +2,237 to +2,248 MB | 0.64 to 0.69 s, +64 to +73 MB |
| One / four / eight character maps | 7.3 s, +646 MB / 10.8 s, +1,178 MB / 10.8 s, +1,180 MB | 0.61 s, +76 to +79 MB |
| Type 4 program 16 / 120 MiB | 10.8 s, +543 MB / 10.9 s, +1,544 MB | 0.78 s, +151 MB / 1.5 s, **+513 MB** |
| 250,000 Squares / Widgets; 400,000 Squares | 8.5 s, +1,898 MB / 4.0 s, +670 MB; 11.7 s, +2,762 MB | 3.5 s, +485 MB / 3.4 s, +485 MB; 4.3 s, **+557 MB** |
| 4 million cross-reference entries | 1.8 s, +359 MB | 1.8 s, +278 MB |
| `/DCTDecode` form 32,000² / 16,000²; font file 32,000² / 16,000² | 4.1 s, +2,129 MB / 1.9 s, +587 MB; 4.2 s, +2,135 MB / 1.5 s, +596 MB | 0.77 to 0.89 s, +76 to +81 MB |
| 1,000 / 5,000 fonts sharing one raw TrueType file | 2.4 s, +508 MB / 7.7 s, +1,783 MB | 1.6 / 1.7 s, +335 / +341 MB |
| Ten-page files (Merge draws page 1): dictionaries / annotations / fonts / Type 3 / sampled functions | 0.6 s, +78 MB / 1.5 s, +427 MB / 3.4 s, +691 MB / 6.0 s, +852 MB / 1.1 s, +308 MB | 0.6 s, +77 MB / 1.1 s, +290 MB / 2.0 s, +353 MB / 2.0 s, +434 MB / 0.74 s, +79 MB |
| 10 million `0 g` (named known limit) | 5.0 s, +951 MB | 4.8 s, **+891 MB** (recorded +766 to +792) |
| 120 MiB of spaces (under the bound) | 1.4 s, +323 MB | 1.3 s, +325 MB, drawn |
| 60 picture masks (4 runs) | 10.8 to 10.9 s, +4,003 to +4,086 MB | 2.4 to 2.5 s, +664 to +686 MB (median +677) |
| 100 picture masks (4 runs) | 10.8 to 11.0 s, +6,323 to +6,570 MB | 2.5 to 2.8 s, +660 to +706 MB (median +681) |
| Twelve 16-megapixel JPGs (4 runs) | 3.0 to 3.2 s, +939 to +950 MB, drawn | 2.6 to 3.2 s, **+822 to +837 MB (median +835.5)** |
| Six 12-megapixel photos (yardstick, 4 runs) | 1.8 to 2.1 s, +455 to +570 MB | 1.9 to 2.1 s, +515 to +574 MB, drawn |
| Ten 12-megapixel photos (yardstick, 4 runs) | 2.7 to 2.9 s, +778 to +788 MB | 2.6 to 3.2 s, +768 to +781 MB, drawn |
| JPEG 2000 `SIZ` 60,000² / 20,000² under 100 × 100 (task 3.6) | 3.8 s, +1,016 MB / 3.8 s, +1,015 MB | 4.0 s, **+1,058 MB** / 3.7 s, **+1,125 MB**, no picture |
| JBIG2 page 60,000² / symbol dictionary 2³²; fax 60,000² (task 3.6) | 0.6 to 0.7 s, +70 to +78 MB | 0.65 to 0.72 s, +69 to +75 MB, no picture |
| `vector.pdf` page 1; the 110 MB file | 20.9 s, +1,510 MB, no picture; 9.9 s, +309 MB | 21.4 s, +1,703 MB, no picture; 10.5 s, +349 MB, drawn (one run each) |

**Stop conditions met (task 5.2 and 3.6).** The build stopped here, before tasks 5.4, 6.1 and 8.1, and the owner settled the stop on 4 Dec 2026: the ceilings are judged on PDF.js alone ("PDF.js alone"; items 1, 3 and 4 below are within them), and the JPEG 2000 headers of item 2 are a named known limit ("Known limit, fix later"; Known limits). The build then went on. The four conditions as met:

1. The picture ceiling: twelve 16-megapixel JPGs, median of four runs +835.5 MB on the built site, past +800 MB. The yardstick is unchanged by the guard (ten photos +776 MB median after, +782 MB before). With the design's PDF.js-only harness (`scratchpad/thumbcap4/chrome3.mjs`) and the shipped guarded worker the same file is +775 / +795 MB and ten photos +749 / +763 MB, as recorded in the plan: the guard behaves as planned, and the site's own work on the file (its copies, qpdf reading it for Merge, and here a second file's thumbnail) adds about 40 to 60 MB.
2. Task 3.6: JPEG 2000 pictures whose `SIZ` asks 60,000² or 20,000² reach +1,058 and +1,125 MB after, as before (+1,016 / +1,015 MB): the 40 MiB charge after PDF.js's own reduction is made, the picture is not drawn, but the WebAssembly decoder's memory is spent before. The plan says to stop past +500 MB and update the change.
3. Non-picture shapes past +500 MB after on the site: the 120 MiB Type 4 program +513 MB (PDF.js-only harness +470 / +471 MB) and 400,000 annotations +557 MB (+464 / +490 MB).
4. The named known limit, 10 million `0 g`: +891 MB on the site against +766 to +792 MB recorded; +778 / +792 MB on the PDF.js-only harness, as recorded, and below the site's own before (+951 MB).

JBIG2 and fax headers are refused before their decoders (no picture, about +70 MB, as today's 100 × 100 draw).

### Checks (task 8.1, 4 Dec 2026)

On f884886 (code as 65a59eb): `lint`, `check` (0 errors, 0 warnings), the unit suite (task 3.2), `build`, `weigh` (most fetched after a pick 2,102.8 KB), `check:worker`, `check:csp`, `check:seo`, `check:base` and `spec` pass. Screenshots (task 5.4) were taken from this build on port 4333 (`.github/pr-screenshots/thumbnail-cap/`); the container's `system-ui` resolves to Inter, which the site does not name or ship.

The full `npm run e2e -- --trace off` (repository config, port 4321 free) ran twice and each time failed one CPU ×4 timing test, a different one, with every other test passing (1,331 of 1,332, 30.8 and 30.5 min):

- Run 1: Fill a form, the all-emoji form at the page check's limits, one task of 102 ms. Ten runs alone: this branch 10 of 10 (longest 100 ms), `main` (8cf4e93) 8 of 10 (122 and 118 ms). The performance project then ran alone three times: once failing WebP and TIFF to PDF's 20,001-page TIFF (one task of 114 ms; five runs alone each: this branch 5 of 5, longest 87 ms; `main` 5 of 5, longest 78 ms), twice 20 of 20.
- Run 2: Rotate PDF, "Turn every page" at 1,000 pages, one task of 120 ms (the second measure). Ten runs alone: this branch 8 of 10 (102 and 119 ms), `main` 10 of 10; then interleaved in batches of five, 20 of 20 on each. A probe script (`scratchpad/fin/probe/`) swapping the PDF.js worker file between the two builds gave runs over 100 ms with the guarded worker 6 of 40 (on `main`'s page too) and with PDF.js's own 0 of 40, and 0 of 15 with PDF.js's own source minified by our minifier without the guards; but the long tasks are the page's own layout and paint of the 1,000-page grid, the same thumbnails arrive at the same times, and the two workers together use at most 136 ms of CPU in the 1.5 s measured on either build. Those probe runs went in batches of three per build (4 of 30 against 0 of 30 when counted that way, Fisher p ≈ 0.11). Run again with the two builds alternating run by run (`scratchpad/rc/p1.mjs`, `p2.mjs`, logs `a2.log`, `b1.log`, `c1.log`; each run the test's two measures, with long tasks, long animation frames and the time each thumbnail arrives): `main`'s page with PDF.js's own worker against the same page with the guarded worker, 1 of 80 against 0 of 80 over 100 ms (longest 115 and 100 ms; tasks of 50 ms or more 31 and 27, together 2,092 and 1,718 ms); this branch's page with `main`'s worker against with the guarded worker, 1 of 25 each; this branch's build against `main`'s, 2 of 45 each (longest 157 and 140 ms). In all, 3 of 150 runs with the guarded worker and 4 of 150 with PDF.js's own. In every failing run, on either worker, the long task comes 335 to 1,088 ms after the press and before the first of the three thumbnails the turn brings into view arrives, so neither thumbnail timing nor the guarded worker's messages are in it. The guard does not change the rate; the test fails on `main` too, about 1 run in 30 on this machine (CLAUDE.md entries 9 and 17). Not loosened; left for its own change.

## Migration Plan

None for data. Rolling back is importing `pdf.worker.min.mjs?url` again and removing the plugin, the Vitest setup and the `limited` count; the three `pageTooLargeAction` words can stay.

## Left for later

- `fix-field-drawing-reads`, after the box drawing (owner, 2 Dec 2026): Fill a form's `readDrawings` and Flatten PDF's `measureDrawings` unpack field drawings from raw data with `inflateReadable` (or `decodeContent`) and the text work budget, so qpdf never decodes a 1 GiB drawing (`add-fill-pdf-form` O1d: 1.25 GB Node, +3.09 GB Chromium on Fill a form, of which this change removes the thumbnail's 2.08 GB). It adds `fflate` to both tools' loads.
- Offer the bounds to PDF.js upstream.
