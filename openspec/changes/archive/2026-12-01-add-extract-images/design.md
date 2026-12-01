# Design

## Context

See proposal.md for why. What the code already gives, and what was measured for this plan (30 Nov and 1 Dec 2026, Node, the repo's qpdf build, scratch tests not committed):

- **Pages and dictionaries.** `readPages(tools, plain, { objects: true })` (`pages.ts`) gives the pages in order, each page's content streams, effective `/Resources` and `/XObject`, every object's dictionary (from a JSON capped at 64 MB while qpdf writes it) and the trailer, from one fresh qpdf holding the plain copy (`plainCopy`: decrypted, no object streams).
- **Drawing instructions.** `decodeContent` (`content.ts`) decodes a stream within caps (64 MiB a step, every byte through the caller's `spend`); `editContent(data, editor, place, spend)` reads it with certainty in one pass when the editor makes no edit, calling the editor for chosen operators with the operands' places, and answers `unchanged` or `doubt`. `nameValue` gives a name operand as qpdf's JSON keys spell it. `content.ts` is already its own built file (`content-*.js`, Grayscale PDF and Repair PDF).
- **Raw data.** `rawBatches` and `readRawStreams` (`qpdf-json.ts`) read chosen streams' raw data with `--decode-level=none`, in batches cut at 32 MiB of stated length or an id limit, each in a fresh qpdf let go before the batch is handed over.
- **JPG steps.** `walkJpeg` walks markers in linear time (capped in segments) and gives the frame; `jpegForPdf` rebuilds a JPG from SOI, tables, the frame, scans, the Adobe segment's standard body and EOI, leaving out everything else and anything after the first EOI, and says whether it had an Adobe segment (`picture.ts`).
- **Lossless steps.** `pushPieces` and `inflateLimited` (`zlib.ts`) inflate in 1 KiB pieces with a cap; `adler32` is private. `unpredict` (`resample.ts`) undoes PNG predictors for a whole 8-bit picture at once, so it does not fit row-by-row streaming.
- **Fax steps.** `decodeCcitt` (`ccitt.ts`) decodes T.4/T.6 strips into packed rows (1 is black), linear in input and rows; `ccittScratch(width)` allocates two `Int32Array`s of `width + 4` (8 bytes a pixel of width).
- **Outputs.** `outputs: 'several'` zips in the worker with `zipSync` (stored), naming parts `partName(stem, partSuffix, n, total, extension)`; `outputTally` (`zip-limits.ts`) stops at one zip's limits; `OutputTooLarge` (`text-limits.ts`) carries a tool's own words through `output-too-large` and `outputTooLargeSentence` (`failures.ts`), which names a limit in MB.
- **Pictures in the fixtures:**

| File | Pictures | Kinds |
| --- | --- | --- |
| `scanned.pdf` | 2 | RGB 300×424, `/FlateDecode`, no predictor |
| `compress-scans.pdf` | 3 | RGB JPG 2480×3508 with EXIF and GPS (`SECRET-` markers); grey JPG; RGB `/FlateDecode` with `/Predictor 15` |
| `compress-lossless.pdf` | 1 | RGB 2560×1440 `/FlateDecode` |
| `compress-kinds.pdf` | 7 drawn (9 picture objects; 2 are soft masks) | CMYK JPG with an Adobe segment and `/Decode [1 0 1 0 1 0 1 0]`; CCITT G4 800×600; a Flate image mask; RGB with a colour-key `/Mask`; grey ICC; RGB with a soft mask carrying `/Matte`; RGB ICC with a soft mask |
| `compress-small-jpg.pdf`, `compress-password.pdf` | 1 each | RGB JPG |
| `compress-jpeg-mismatch.pdf` | 2 | JPGs whose frames do not match their dictionaries |
| `compress-flate-bomb.pdf` | 1 | RGB 400×400 whose data unpacks past 480,000 bytes |
| `grey-only.pdf` | 1 object, page and form | grey 8×8; a stored `/Thumb` not drawn |
| `images.pdf` | 1 | JPEG 2000 |
| every other fixture | 0 | `compress-json-bomb.pdf`'s dictionaries pass the 64 MB cap after about 12 s |

- **The content reader on the fixtures** (1 Dec): every readable fixture's page content streams and the two large files', 595 in all, decoded and read with a `Do`-only editor: none was in doubt or not decoded; every picture the pages list was reached by a `Do` on `compress-*`, `scanned`, `images` and the two large files. On `grey-only.pdf` the scratch measurement found its four `Do` operators but resolved none of their names in the page's `/XObject` (to be looked at in task 3.2; decision 3's fallback covers an unresolved name).
- **Timings** (`make-large.mjs`): `--scans` (106 MB, 25 RGB JPGs): plain copy 1.0 s, pages 0.1 s, raw data and every JPG rebuilt 0.7 s. `--lossless` (106 MB, 12 RGB scans with `/Predictor 15`, 313 MB unpacked): plain copy 0.8 s; one scan (9.0 MB stored, 26.1 MB unpacked) `inflateLimited` 1.08 s, packing again 0.82 s at level 1, 1.96 s at level 6, 1.91 s at level 9. fflate packs zeros at about 135 MB/s and incompressible data at about 30 MB/s.

## Goals / Non-Goals

**Goals:** every picture a page draws, once, as a file holding exactly the stored picture data or samples; nothing redrawn; every kind left out named, never claimed complete; all work and output bounded before or as it happens, with memory the size of a row, not a picture; the same requests for every file, apart from the named qpdf instance count.

**Non-Goals:** transparency, colour conversion, JPEG 2000 or JBIG2, inline pictures (owner decisions B1, B2); page or picture choice; dropping duplicates by content; pictures of whole pages.

## Decisions

### 1. The registry entry (`tool-registry`)

`extract-images`, group `from-pdf`, `runsIn: 'browser'`, `phase: 2`, `accepts: ['application/pdf']`, after `pdf-to-text`. One page: slug `extract-images-from-pdf`, name "Extract images", summary "Save the pictures inside a PDF as JPG and PNG files.", title "Extract images from a PDF in your browser - PDFkaro" (51), description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded." (103), heading "Extract images from a PDF", sentence "Save the pictures inside a PDF as JPG and PNG files. Files stay on your device." `related`: `pdf-to-jpg`, `pdf-to-png`, `pdf-to-text`, `extract-pdf-pages`, `compress-pdf`, `jpg-to-pdf` (six, all published).

**Widget words:** `pickerLabel` "Choose a PDF file", `addLabel` "Choose another file", `dropHint` "You can also drop a file anywhere on this page, or paste it.", `acceptsName` "a PDF", `actionLabel` "Extract images and download", `writingLabel` "Writing the zip", `doneHeading` "Your download is ready", `failedHeading` "The pictures could not be copied out.", `tooFewFiles` "Choose a PDF file to extract images from.", `outputSuffix` '', `outputExtension` 'picture' (decision 11), `partSuffix` 'picture', `minFiles` 1, `multiple` false, `resultPages` 'none', `memoryAdvice` "Try on a computer, or split the file first and extract images from the parts.", `zipLimitAdvice` "Split the file first, then extract images from the parts.", `outputTooLarge` { problem "This file has too much in it to copy its pictures out", advice "Use Split PDF first, then extract images from the parts." }, `items` 'files', `itemControls` false, `outputs` 'several'.

- `noSmaller`: heading "No pictures could be copied out of this file."; advice "Text and drawn shapes are not pictures, and some kinds of picture cannot be copied out (listed below). PDF to JPG can make a picture of each whole page."
- `resultNotes` (fixed; one list of kinds, the same in the spec, this note and the page text):
  1. "The pictures hold the same picture data as in the PDF: JPGs without camera details, other pictures as PNG without loss. Neither keeps a colour profile. The PDF itself was not changed."
  2. "Each picture comes out once and whole, at its stored size, possibly sideways. That includes parts a page hides: outside a crop, under a box or a redaction mark not yet applied, or in a hidden layer. Where a page's drawing could not be read, every picture the page lists comes out, even one it may not show."
  3. "Some kinds of pictures are not copied out. The list is below the tool." (shortened at stage 2 from a sentence naming eight kinds, at the UX designer's request; the list lives only below the tool)
  4. "Transparency is not kept: see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides."

**Hub words** for "Convert from PDF": title unchanged; description "Turn a PDF into pictures or text, or save the pictures inside it, in your browser. The file stays on your device and is not uploaded." (133); sentence "Tools that turn the pages of a PDF into JPG or PNG pictures, copy out its text, or save the pictures inside it."; `claimsDevice` stays true.

### 2. The engine, `src/engines/tools/extract-images.ts`

```
loads = { read: ['qpdf'], job: ['qpdf', 'fflate'] }
inspect = inspectPdf

run([file], { passwords }, onProgress, tools):
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 })
  work = new WorkCount(workBudget)                       // never given back; past it, OutputTooLarge()
  { plain } = plainCopy(tools, file, password)
  read = readPages(tools, plain, { objects: true })      // any failure: OutputTooLarge() (decision 9)
  fflate = need('fflate')                                // the engine's own one-line copy (eighth private `need`)
  drawn = findDrawn(read, plain, fflate, work)           // decision 3: content reader, rounds of forms, fallback
  plan = drawn.map(kindOf).filter(Boolean)               // decisions 4 and 5
  checkPlan(plan, work)                                  // decision 9: count and work, before any picture data
  if plan is empty: return []
  palettes = readPalettes(plan)                          // decision 8: own batches first, ≤ 768 B each, kept
  tally = outputTally(plan.length)                       // zip limits only
  for each batch of readRawStreams(fresh plain qpdf, [], rawBatches(picture ids, 32 MiB, 20,000)):
    for each picture in the batch, in plan order:
      onProgress({ stage: 'working', unit: 'picture', done, total: plan.length })
      bytes = write(picture, raw, palettes, fflate)      // decisions 6 and 7; undefined leaves it out
      if bytes: tally.add(bytes.length); given += bytes.length
                if given > maxOutputBytes: throw new OutputTooLarge(maxOutputBytes)
      drop the raw data
  return outputs in plan order
```

No dynamic `import()` in the engine; its static imports (`content.ts`, `picture.ts`, `ccitt.ts`, `zlib.ts`, `png.ts`, `pages.ts`, `plain.ts`, `qpdf-json.ts`, `inspect.ts`, `src/widget/budget.ts`, `zip-limits.ts`) are fetched with the engine at every pick, as the build splits them (decision 13). It imports no other tool, no PDF.js, pdf-lib, `shrink.ts`, `stamp.ts` or `picture-pages.ts`.

### 3. Finding drawn pictures (owner decision B4)

- **Rounds.** Round 0 holds every page's content streams. Each round's streams are read in raw batches (`rawBatches`, 32 MiB or 20,000 ids; planned as 2,000, raised at task 3.3 because each batch is a fresh qpdf reading the whole file again: 124,000 tiny drawing streams over 32 rounds took 254 s in batches of 2,000 and 141 s in batches of 20,000), each decoded by `decodeContent` with `spend` charging the work count, then read by `editContent` with an editor for `Do` alone that records each name and makes no edit (`place` as Grayscale sets it: `not-last`, `last` or `alone`; a stream shared by several places is read once, at its strictest place). Each `Do` name is looked up in the resources the stream runs with: a picture is listed (once, at the first page and in first-drawn order); a form not yet read with these resources joins the next round. A form runs with its own `/Resources`, or, when it has none, with its drawer's, so the unit of work is a (stream, resources dictionary) pair, read once. As built, a pair is keyed by the resources' `/XObject` dictionary rather than the whole resources dictionary: only that dictionary decides what a `Do` name draws, so pages with their own resources sharing one `/XObject` dictionary make one pair per stream, not one per page (fewer pairs, the same pictures; found while building task 2.2). One decode of a stream may serve several pairs, but its decoded bytes are charged to the work count again for every pair it is read with, and every pair also costs a fixed `pairCost` = 4 KiB. At most `maxPairs` = 1,000,000 pairs are read; once that is reached, every page and form not yet read falls back to the resource-list walk below, which is linear. Rounds stop when none is left or at round 32. Each round's drawing batches use the same id limit. Task 3.3's many-tiny-streams, many-rounds file (4,000 chains of 31 forms, 124,000 streams, 21 MB) took 254 s with 2,000 ids, near the five minutes, and grew faster than its streams, as each batch's qpdf reads the whole file again; so the limit was raised to 20,000 rather than lowered (141 s), and the listing's own 64 MB caps stop wider files before the scan (5,000 chains: 17.7 s).
- **Fallback.** When a page's stream, or a form's, is `doubt`, `not-decoded` or `too-large`, when a `Do` name is not in its resources, past round 32, once `maxPairs` is reached, or when a pair's names would pass `maxEvents`, the pictures that page's or form's resources list are listed instead (each `/XObject` entry once, in name order), and forms listed there are walked the same way by their resources only (an explicit stack; resources dictionaries, `/XObject` dictionaries and objects each entered once, so linear whatever the sharing or loops). Said in the spec, page text, result note 2 and the Privacy draft. Task 3.2 counts how often it happens on every fixture and the large files (none expected, per Context).
- **Not followed:** patterns, Type 3 font resources, soft-mask groups in `/ExtGState`, annotation appearances, `/Thumb`, a picture's own `/SMask`, `/Mask` or `/Alternates`, inline pictures (`BI … ID … EI` are read past by the reader and left out).
- **Cost:** every pair is charged its stream's decoded bytes plus `pairCost` against the shared work budget, whether or not the decode was shared; each pair is read once, each lookup is one map read, and pairs are capped. A stream whose raw data arrives but cannot be decoded is charged its raw bytes, once (stage 2, security). Each pair is also charged `eventCost` = 64 for every name it resolves, before it stores any, and all pairs together store at most `maxEvents` = 4,000,000 names (about 32 MB of stored entries); a pair that would pass that is found from its resource list instead (`too-many`, the same fallback as past `maxPairs`). While one stream is read, its distinct names are held only up to the room left under `maxEvents`: the next new name stops the read and the stream's pairs are found from their resource lists (`too-many`). Found at round 2 of stage 2 (security): the names of one stream were collected without limit before the check, so one 14.5 MB file holding a single 64 MiB stream of 6.5 million distinct names took 21.6 s at 0.81 GB (8.7 s at 0.27 GB with 1,000 repeated names); as built it stops at 4,000,000 names held, 13.1 s at 0.64 GB peak in Node (the repeated-names file 9.3 s, 0.27 GB). The names held while reading, up to about 0.4 GB in that worst case, are not the 32 MB of stored entries. Found at stage 2 (security): one stream drawing many names, read with many `/XObject` dictionaries, stored names × pairs with only the decoded bytes charged; a crafted 40 streams × 100 dictionaries of 20,000 names (4,000 pairs, 80 million names) peaked at 1.31 GB in 36 s. Both the charge and the cap were chosen: the charge keeps time within the work budget, the cap keeps memory bounded well inside it (the charge alone would allow about 30 million stored names). As built, the same case finishes in 4.3 s (scan alone) with 4,000,000 names stored and 3,800 pairs from their resource lists, about 90 MB of heap left; 800 dictionaries over one stream 8.2 s, 2,000 dictionaries 22 s (mostly walking 36 million resource-list entries the test builds in memory; a real file cannot hold that many, as the listing's 64 MB JSON cap allows about 4 million entries in all). The resource-list walks are linear in the dictionaries' entries, each dictionary walked once. No ordinary fixture, nor the 120,000-page file (16.6 s, 0.61 GB), stores more than a few names or falls back. The page and form maps are let go once the plan is made.

### 4. What each picture becomes: `kindOf`

From the dictionary alone, values resolved one level:

- **Size** (owner decision B5): `/Width` and `/Height` whole numbers from 1 to 65,535, and width × height at most `pixelBudget` (100,000,000, `src/widget/budget.ts`); else left out as very large. This also caps a fax or mask scratch at 8 × 65,535 bytes and a row at 65,535 × 3 × 2 bytes.
- **Filter:** a name, or a one-element array of it: `/DCTDecode`, `/FlateDecode` or `/CCITTFaxDecode`. Anything else, chains included, is left out. Task 3.2 measures which filters the plain copy leaves on crafted pictures (qpdf's default decode level is expected to turn LZW, ASCII85, ASCIIHex alone and no filter into `/FlateDecode`; RunLength, JPEG 2000 and JBIG2 stay); the list follows the measurement before code is written.
- **Colours:** `/DeviceGray`, `/CalGray` grey; `/DeviceRGB`, `/CalRGB` RGB; `[/ICCBased ref]` by `/N` 1, 3 or (JPG only) 4; `/DeviceCMYK` (JPG only); `[/Indexed base hival lookup]` with a grey or RGB base, `hival` 0 to 255, `lookup` a stream or a string qpdf writes as hex (`b:`); a lookup string qpdf writes as text (`u:`) is left out as stored in an unusual way, because its text is not always its bytes (qpdf drops a byte-order mark and turns UTF-16 into text, so `<FEFF004100420043>` and `(ABC)` both read "u:ABC"; found at stage 2: such a lookup passed the length check and gave the wrong colours); an image mask has no colours and 1 bit. Separation, DeviceN, Lab, Pattern and anything else are left out.
- **Bits:** 1, 2, 4, 8, 16 lossless grey; 8, 16 lossless RGB; 1, 2, 4, 8 palette; 8 JPG; 1 fax and mask.
- **Decode:** absent, the default, or exactly inverted (`[1 0]` per colour; never for a palette); a CMYK JPG under decision 6's rule; anything else left out.
- **Kinds:** `jpeg` (`/DCTDecode`, no `/DecodeParms`); `png-stored` (`/FlateDecode`, `/DecodeParms` only `/Predictor` 10–15 with `/Colors`, `/BitsPerComponent`, `/Columns` equal to the picture's, no inversion); `png-rows` (`/FlateDecode` with no predictor, or a matching PNG predictor with inversion); `fax` (`/CCITTFaxDecode`, `/DecodeParms` keys only `/K`, `/Columns`, `/Rows`, `/BlackIs1`, `/EndOfBlock`, `/EndOfLine`, `/DamagedRowsBeforeError`, `/Columns` (default 1728) equal to the width, `/Rows` absent or equal to the height, no `/EncodedByteAlign true`). TIFF predictor 2 and anything else: left out.

### 5. Work charged in the plan (decision 9)

For each planned picture, before any of its data is read, with `rowCost` = 64 for every row whatever its width:
- `png-stored`: its worst case, as if the stored check failed and it fell back: unpacked twice and packed once, `3 × (rowBytes + 1) × height + rowCost × height`;
- `png-rows`: unpacked and packed, `2 × (rowBytes + 1) × height + rowCost × height`;
- `fax`: decoded and packed, `2 × (ceil(width / 8) + 1) × height + rowCost × height`, plus its stated length;
- `jpeg`: its stated length (walked and copied once).

Each picture is capped at exactly its described size while it is worked, so the plan is a true bound on what the job unpacks and packs. The per-row cost bounds a tall picture of tiny rows (a 1 × 65,535 picture costs as much as its rows, not its bytes).

### 6. JPG pictures (owner decision B3)

- `walkJpeg(raw)` must be `ok`, precision 8, the frame's width, height and colours equal to the dictionary's (1, 3, 4), and the count of scans (SOS segments) at most `maxJpegScans` = 1,000; else left out (a progressive JPG of thousands of scans can stall a viewer, so it is named among very large pictures; the agent's choice, owner question N15, not part of B5).
- Grey and RGB: default Decode only. **CMYK:** viewers read a CMYK JPG with an Adobe segment as inverted and one without as not; so it is given only with an Adobe segment and the inverted Decode, or with neither. `compress-kinds.pdf`'s CMYK JPG is the first case; task 3.2 compares its decoded pixels with PDF.js's drawing in Chromium.
- The output is `jpegForPdf(raw).bytes`: the same picture data byte for byte, and only SOI, DQT, DHT, DAC, DRI, SOF0–2, SOS with its data and restart markers, APP14 of exactly 14 bytes, and EOI. No EXIF, XMP, extended XMP, IPTC, comment, APP11/APP15, JFIF or JFXX thumbnail, MPF, colour profile, second picture after EOI or trailing bytes. Neither JPG nor PNG carries a colour profile (N6).

### 7. PNG pictures: `src/engines/png.ts`

A writer with no library of its own (fflate's `Deflate` comes in as an argument), inlined into the engine's file while it has one importer:

- **Chunks:** signature, `IHDR` (bit depth, colour type 0, 2 or 3, no interlace), `PLTE` for a palette, `IDAT`s, `IEND`; nothing else. CRC-32 from a table made once.
- **The zlib framing** lives in `png.ts`: header `78 01`, fflate's streaming `Deflate` at level 1 (planned as `78 DA` and level 9; task 3.3 found level 9 packs rows of two values in random order at about 0.2 MB/s, level 6 at 3.5 MB/s, so a 1 MB crafted file took 18 s for 4 MiB of rows and one within the work budget would take hours; level 1 is never slower than about 19 MB/s on any pattern measured, and makes PNGs a little larger: 5.2 against 6.8 times smaller on those rows, the same on noise), the rolling `Adler32` exported from `zlib.ts` (one of three changes there, with the type-only `dictionary` option on `DeflateClass` below and `inflatePrefix`'s `partial` option, decision 8; `zlibDeflate` is untouched). Rows are gathered into pieces of at least 64 KiB before each `push` (one row of up to 393 KiB is pushed alone), so fflate's per-push cost does not grow with the row count; each finished part becomes an `IDAT`. Found at stage 2 (the full unit suite, about 1 run in 20 of the two-values test): fflate 0.8.3's streaming `Deflate` keeps 32 KiB of zeros before the data and lets a match reach back into them, so data with zero bytes near its start can be written with distances past its beginning, which strict readers refuse ("invalid distance too far back"; measured on 4 MiB of rows of two values: 2 to 6 in 100 at level 1, 12 in 60 at level 3; 300 trials of 64 KiB at level 9: 233 bad; fflate's one-shot `deflateSync` and level 0 never). So the writer stores the first 32 KiB of every PNG's data as one stored block of its own and gives them to fflate as its `dictionary` for the rest (a type-only change to `DeflateClass` in `zlib.ts`); 0 bad in 450 such trials at levels 1, 3 and 9, and a unit test of 300 small pictures checks every PNG with Node's strict zlib. A picture of under 32 KiB of rows is one stored block. `zlibDeflate` in `zlib.ts`, used by Compress PDF, Compress to a target size, WebP and TIFF to PDF and Grayscale PDF, streams through the same `Deflate` and is exposed to the same fault; it is outside this change and reported for its own change.
- **Palette:** `PLTE` from the lookup (grey bases expanded to equal triplets), padded to 2^bits entries by repeating the `hival` colour, so no sample can index past it; a lookup shorter than `(hival + 1) × colours` leaves the picture out, a longer one is cut.
- **`png-stored`:** the stored data is PNG-style rows behind a zlib header. It is checked while inflating `raw.subarray(2, len − 4)` through `pushPieces` with a cap of exactly `(rowBytes + 1) × height`, holding nothing but a filter-byte position and a rolling Adler-32: `isZlib`; every row's filter byte 0 to 4; the total exactly that size; the last deflate byte, `raw[len − 5]`, is pushed as a one-byte piece of its own, and fflate's `final` must not have fired before that push and must fire on it; and the Adler-32 equals the stored last four bytes. Then the stored data is the `IDAT` as it is. On any mismatch except a too-large or damaged stream, the data is inflated again, streaming straight into the `png-rows` path (no piece of the first pass is kept); a too-large or damaged stream leaves the picture out. The plan charged this worst case (decision 5); a test checks memory stays row-sized when the stored check fails late.
- **`png-rows`:** inflated through `pushPieces` with the exact cap into one row buffer; each row gets filter byte 0, inverted by XOR 0xFF when the Decode says so; a matching PNG predictor with inversion is undone row by row by a new `unfilterRow(row, previous, bytesPerPixel)` in `png.ts` (keeping only the previous row; `unpredict` in `resample.ts` works on a whole 8-bit picture and is not used).
- **`fax`:** `decodeCcitt` with `/K` < 0 T.6, 0 T.4 1-D, > 0 T.4 2-D, for `height` rows, one scratch (at most 8 × 65,535 bytes) and one row buffer per picture. Rows are 1 for black; PNG grey 1-bit is 1 for white, so a row is inverted unless `/BlackIs1` is true, and inverted again for an inverted Decode. Once the data ends, the remaining rows are one constant white row, made once and pushed again. Today `decodeCcitt` allocates a new array for every row and gives white rows itself past the data's end without saying where it ended, so it gains an optional last argument, `{ row, ended }`: with it, each row is decoded into the caller's one `row` buffer and, when the data ends, `ended(rowsDecoded)` is called and decoding stops, so the engine pushes its one white row for the rest; without it, behaviour is unchanged, and WebP and TIFF to PDF's outputs stay byte-identical on every fixture (tested). The same argument may carry `endOfBlock: true`, which the engine passes unless `/EndOfBlock false` (the PDF default is true): an end-of-block at the start of a Group 4 row, or a return to control at the start of a Group 3 row, then ends the data there, as PDF.js reads it, rather than counting as damage (found while building task 2.1). Damage (`CcittDamaged`) leaves the picture out. Task 3.2 checks pixel for pixel against PDF.js's drawing of the Group 4 page and crafted `/BlackIs1 true`, `/K 0` and end-of-block-before-`/Height` pictures.
- **As measured in task 3.2:** the comparisons with PDF.js are made in Node, with PDF.js 6.5.438's legacy build drawing the page and Skia (`@napi-rs/canvas`) decoding the picture file, not in Chromium. The fax pictures match pixel for pixel over the rows their data holds; past the data's end (the strip whose end-of-block comes 40 rows before `/Height`) this tool gives white rows, as decided above, while PDF.js leaves its buffer's zeros there and draws them black, so those rows are checked to be white and not compared. The CMYK JPG cannot match pixel for pixel, because PDF.js and Skia turn CMYK into RGB each their own way (pure cyan is 0 185 242 in PDF.js, 0 255 255 in Skia): the channels differ by 37 levels on average and 102 at most, against 191 on average if the JPG were read inverted, so the test checks it is read the right way round by the average.
- **Image masks:** grey 1-bit, sample 0 (paints) black; inverted for `/Decode [1 0]`.
- **16 bits:** written as stored (both big-endian).
- Alternative: the canvas encoder (`convertToBlob`); refused: whole RGBA pictures in memory, no 1-bit, palette or 16-bit output, premultiplied alpha.

### 8. Palettes first

Every planned palette lookup that is a stream is read first, in its own batch or batches, unpacked with a cap of `(hival + 1) × colours` (at most 768 bytes; the largest need among pictures sharing it) and kept in a job map by id, with however many bytes it holds up to that cap (read through `inflatePrefix(data, Inflate, cap, { partial: true })` in `zlib.ts`, which gives what short data made and undefined for damage; stage 2, architect: this replaced a copy of its loop), so each picture sharing it is judged by its own need (stage 2, code review: a lookup too short for one picture had left out every picture sharing it); pictures are then batched alone, so no picture waits on another batch and no batch mixes the two.

### 9. Limits

- **Count:** a plan past `zipMaxFiles` (65,535) stops before any picture data is read with `TooBigForZip('files')` and the tool's `zipLimitAdvice`; `outputTally(plan.length)` stops at one zip's 4 GB as outputs come.
- **Work:** one count, never given back, of the drawing bytes decoded (decision 3) and the plan's charges (decision 5), checked against `workBudget` (2 GiB, `src/widget/budget.ts`) as the drawing is read and once for the whole plan before any picture data. Past it: `OutputTooLarge()` with no limit.
- **What is given:** past `maxPictureBytes` (256 MiB, in the engine; planned as `maxOutputBytes`, PDF to JPG's 1 GiB, and lowered at task 3.3, see Memory): `OutputTooLarge(maxPictureBytes)`, so the sentence names "256 MB". Each PNG is given the room left (`maxPictureBytes` less what is given so far): `PngWriter` counts its parts as they grow and the stored path checks the stored data's length before the PNG is made, throwing `PngTooLarge`, which the engine turns into `OutputTooLarge(maxPictureBytes)`, so a PNG past the stop ends the job while it is packed, not once whole (stage 2, security). `outputTally` is not given `most` (its `too-many-pictures` sentence says "convert").
- **The listing:** any `readPages` failure (the 64 MB JSON caps; qpdf read the file at the pick) is `OutputTooLarge()`; `compress-json-bomb.pdf` reaches it after about 12 s. A crafted page box under 1 pt or over 10⁸ pt also makes `readPages` throw and gets the same sentence (Risks).
- **Sentences:** "This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts." and, for the 256 MiB stop, "This file has too much in it to copy its pictures out, more than the 256 MB this tool makes at once. Use Split PDF first, then extract images from the parts." `limitSize` in `failures.ts` gives a whole number of GiB as "N GB" (256 MiB still "256 MB"); kept although no published sentence uses it yet (the 1 GiB stop it was written for became 256 MiB at task 3.3): it has no caller naming a GiB limit today, and is kept for the next tool with one (stage 2, program manager).
- **`OutputTooLarge` moves** whole into `src/widget/zip-limits.ts`, already part of the tool worker's file, so no new built file; `text-limits.ts` keeps re-exporting it, and PDF to text's tests, outputs and requests are unchanged (task 4.1 checks no new built file and PDF to text's request list).
- **Memory** (tool worker): the input until the plain copy exists, then the plain copy; the pages' JSON and objects map while the plan is made; one drawing stream decoded at a time (at most 64 MiB a step); one raw batch (32 MiB, or one larger stream alone); the palette map; one picture's row buffers, gathered piece and packed output; the outputs given so far (at most 256 MiB) and the zip beside them at the end (at most 256 MiB more, the doubling PDF to JPG shares). Measured at task 3.3 in Node (maxRSS of the process, the zip made as the worker makes it): the 106 MB scans file 0.92 GB (106 MB of outputs and the zip), the 106 MB lossless file 0.93 GB, a 154 MB crafted file giving 190 MB of PNGs 1.29 GB; in Chromium, through the zip, +0.76, +0.64 and +0.91 GB. The outputs and the zip are held together, so at the planned 1 GiB stop they alone would be over 2 GB, past the 1.19 GB ceiling; the stop was lowered to 256 MiB (the change's stated step) rather than tied to the input's size, because fax scans can give PNGs many times larger than the PDF. A file of about 110 MB whose pictures came out 2.4 times larger would still reach about 1.25 GB at the stop (estimated from these runs; not crafted, as no file found gives such growth), put to the owner under N7 with the stop itself.

### 10. Privacy: what the outputs hold

- JPGs: the allowed markers of decision 6 only. PNGs: four chunk types. No file name, metadata or time in either.
- Zip names: the cleaned stem and numbers; `zipSync` records each entry's time, the time of the job, as other zip tools do.
- A picture comes out whole and unmasked, so it can show what a page hides: parts outside a crop, under a box or an unapplied redaction mark, in a hidden layer, or masked out (see-through parts hold whatever the file stores, which can be part of the picture).
- The listed-not-drawn fallback (decision 3) can give a picture a page never shows.
- A file set to forbid copying is read like any other (N9).
- Passwords: read at the pick; the plain copy is made with the same password; forgotten when the job ends with a file or none.
- **Requests** (N11): the qpdf instance count can tell GitHub whether the file had copyable pictures, roughly how much picture data (32 MiB steps), roughly how many (20,000 steps), whether some of the pictures copied keep their colours in a separate table (palette batches, only for lookups that are streams), and whether a limit stopped the job; from the drawing batches, read for every file with or without pictures, roughly how much drawing the pages hold (32 MiB or 20,000-stream steps for each level of forms) and how deeply its forms nest (the last two added at stage 2, privacy review); nothing of the file is sent. The Privacy draft's sentence names each, with a guard phrase for each.
- **The Privacy draft** gains a paragraph, each sentence with a guard in `tests/unit/privacy-page.test.ts` while the tool is published: the picture files are made in the page's worker and never sent; JPGs are copied without the camera details, dates, places, comments, thumbnails and colour profiles stored inside them, and PNGs hold only the picture; a picture comes out whole, including parts a page hides and masked-out parts; where a page's drawing cannot be read, every picture it lists comes out; a file's setting that forbids copying is not followed; the zip records the time of the job; and the requests sentence above, in a draft wording for the owner.

### 11. Outputs of two kinds (`tool-page`)

- `pictureExtension(bytes): 'jpg' | 'png' | undefined` in `src/widget/format.ts` (`FF D8 FF`, or the PNG signature). The widget words' type allows `outputExtension: OutputExtension | 'picture'`; `'picture'` never joins `outputExtensions` or `zipExtensions`.
- The worker: `ZipNaming.extension` may be `'picture'`, accepted by `isZipNaming` beside the closed list; each part is named `partName(stem, partSuffix, n, total, pictureExtension(output))`; an output that is neither, alone or zipped, fails the job as the engine's failure before anything is zipped or posted.
- The page: one output with `'picture'` is named `outputName(input, outputSuffix, pictureExtension(output))` and typed to match; a zip stays `report.zip`.
- Every other tool's names and types are unchanged, checked by the existing tests.

### 12. Progress, Cancel and the 100 ms rule

"Reading the file" through the plain copy, the pages and the drawing scan; "Picture n of m" over the plan, filling 0.2 to 0.8; "Writing the zip" while the worker zips. All work is in the tool worker; the page names one output from three bytes and makes the download. Cancel ends the worker.

### 13. Requests, late loading, built files and page weight

- `loads = { read: ['qpdf'], job: ['qpdf', 'fflate'] }`; thumbnails are PDF.js's.
- **Built files:** `ccitt.ts` and `src/widget/budget.ts` gain their second importer, so the build splits the fax decoder into a shared chunk with `budget.ts`, named `ccitt-*.js` by `astro.config.mjs` (about 2.2 KB gzip); WebP and TIFF to PDF then fetches it as a file of its own beside a smaller engine file, and its no-upload and uniform-requests lists change. `content-*.js` gains a third importer; `picture-*.js` and `zlib-*.js` (a few bytes larger for the `Adler32` export) are already their own files. No `output-limits` file exists.
- **`check-worker.mjs`:** the engine's own sentences; no dynamic `import()` in it; it imports no other tool, PDF.js, pdf-lib, `shrink.ts`, `stamp.ts` or `picture-pages.ts`; `png.ts` only by this engine; the line-275 rule that wants the fax decoder inside WebP and TIFF to PDF's engine file becomes one that finds it by its marker, "The fax data is damaged.", in exactly one shared built file, `ccitt-*.js`, never in the worker file or an engine file (as built the bundler named the shared chunk after `budget.ts`; at stage 2, at the architect's request, `astro.config.mjs`'s worker `chunkFileNames` names the chunk holding `ccitt.ts` `ccitt-[hash].js`, as it names fflate's, and the check and the no-upload test require that name and find the marker in that file); the list of static imports fetched after a pick is recorded.
- **qpdf instances** as in proposal.md, "What the number of requests can tell GitHub".
- The engine was expected under 7 KB by gzip; as built it is 7,495 B (gzip level 9, after round 2 of stage 2), 7,154 B at task 4.1: the stage 2 fixes (the per-pair name charge and store limit, the room left for one stream’s names, undecodable streams charged, text lookups left out, the PNG stop while packing, shared lookups judged by need, the stored start) added about 340 B; the page's weight before a pick changes only by its island props. WebAssembly: qpdf's at the pick and in the job.

### 14. The page text, `src/content/tools/extract-images-from-pdf.md`

250 to 500 words, a draft: how to (choose, extract, download, open the zip); questions: "Why is my picture a PNG?"; "Why were some pictures not found?" (drawn shapes, text and charts are not pictures; the full list of kinds not copied out: JPEG 2000, JBIG2, CMYK stored without loss, spot colours, Lab, damaged pictures, very large pictures (over 100 million pixels or 65,535 pixels a side, or JPGs of more than 1,000 scans), small pictures written inside a page's drawing, pictures inside comments, stamps, form fields, patterns and fonts, and pictures stored in other unusual ways; PDF to JPG makes a picture of each whole page); "Why does a picture have a black or white background?" (transparency is not kept; see-through parts show what the file stores there, which can be part of the picture the PDF hides); "Why is the picture larger than it looks, or sideways?" (whole, at its stored size); "Will it copy pictures I cannot see?" (yes: parts outside a crop, under a box or a redaction mark not yet applied, in a hidden layer, and, where a page's drawing cannot be read, pictures it lists but may not show); "Is my file uploaded?" (no; camera details inside JPGs are left out). Pictures come "in page order". Then: "This tool copies pictures even from a file that is set to forbid copying. Copy only pictures you are allowed to." The kinds are a bulleted list (split at stage 2, at the UX designer's request, from one sentence of about 70 words). Guards check the redaction-mark words, every kind in the list, and that it ends with pictures stored in other unusual ways.

### 15. "Definition of done" for picture files

`qpdf --check` and the PDF readers do not apply. Unit tests read every PNG chunk by chunk (CRCs, the four types, `IHDR` first, `IEND` last, `PLTE` of 2^bits entries) and compare every sample with qpdf's own decoding of the stored stream (`--decode-level=generalized`, in the test only); every JPG is judged against the allowed-marker list and decodes to exactly the stored data's pixels; fax and CMYK cases are compared with PDF.js's drawing; the end-to-end and no-upload tests judge each downloaded JPG against the allowed-marker list too. By hand (issue #7): the pictures in Windows Photos, macOS Preview and the Android and iOS galleries; a real print PDF's CMYK JPG against Adobe Reader; a real fax PDF. Every fixture is run and recorded in the fixtures README under "Extract images".

### 16. Threats

- Hostile PDFs: qpdf reads them; our code parses qpdf's capped JSON, drawing streams within the content reader's caps, and planned pictures' raw data.
- Decompression bombs: drawing bytes counted as decoded; each picture capped at its described size, in 1 KiB pieces; the plan's work, with a per-row cost and stored-path worst cases, checked against 2 GiB before any picture data; fax rows at most `height`, white rows after the data made once.
- Huge pictures: 65,535 a side and 100 MP (owner decision B5), so no scratch or row is larger than about 512 KiB and no output can crash a viewer by its size alone; JPG scans at most 1,000.
- Picture-count bombs: 65,535 before reading; batches of 20,000.
- Shared and looping resources and forms: each (stream, resources) pair, dictionary and object read once; rounds at most 32.
- Palette overrun: `PLTE` padded to 2^bits.
- Output bombs: 256 MiB given; zip limits; memory measured through the zip (task 3.3).
- Hostile JPG data: walked, never decoded; what is given is rebuilt from allowed markers.
- Hostile file names: `stem`. Errors: nothing of the file; kinds only. Passwords: memory only.

### 17. What the owner's alternatives would have taken

Recorded for later; not built: B1 (b) joined masks as PNG alpha, JPGs with masks decoded under `pixelBudget`; B2 (b) CMYK and spot colours converted by Grayscale's formulas and JPEG 2000 given as `.jp2`; B2 (c) inline pictures through the content reader; B3 (b) stored JPG bytes to the first EOI; B4 (b) annotation, pattern and Type 3 pictures; B4 (c) every picture object in object order.

## Risks / Trade-offs

- Transparency is lost (B1) → result note 4 and page text.
- Kinds left out (B2, B5) → named in note 3 and the page text, never claimed complete; a file with only those gives the no-pictures sentence.
- The fallback can give a picture a page never shows → only where drawing cannot be read with certainty; said in note 2, page text and the Privacy draft; counted in task 3.2 (N14).
- Whole, unmasked pictures can reveal what a page hides → said three times; also a useful warning.
- No colour profile in PNGs or JPGs (N6).
- The listing and crafted page boxes get "too much in it" advice where splitting may not help → crafted files only; recorded.
- Unpacking in 1 KiB pieces is about 24 MB/s on noisy data, and packing (level 1, decision 7) at least about 19 MB/s on any rows measured → task 3.3 times an empty-data tall fax, a tall `png-rows` picture and a level-9 worst case at the budget; past five minutes on the computer the budget is lowered and recorded under N7.
- The request count depends on the file (N11) → a page Privacy sentence.
- No pictures known only after the main button (N8).

## Migration Plan

None; a new tool. Rolling back removes the registry entry, the engine, `png.ts` and the page text; `pictureExtension`, `'picture'`, `Adler32`'s export, the "GB" wording and `OutputTooLarge` in `zip-limits.ts` are harmless to other tools, and `ccitt-*.js` folds back into WebP and TIFF to PDF's engine file.

## Open Questions

None that change the specs or tasks: the owner answered B1 to B5 on 1 Dec 2026. Task 3.2's measurement of which filters survive the plain copy may move a filter between covered and left out (decision 4); the page text's list follows it.

## Left for later

- The eighth private copy of `need` (this engine's); a shared one when the owner or architect asks.
- Drawing-order reading of annotation appearances and patterns (B4 b), inline pictures (B2 c).
