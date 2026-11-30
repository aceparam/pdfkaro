# Design

## Context

See proposal.md for why. What the code already gives, and what was measured for this plan (30 Nov 2026, Node, the repo's qpdf build, scratch tests not committed):

- **Finding pictures without their data.** `readDictionaries` (`qpdf-json.ts`) gives every object's dictionary with no stream data, from a JSON capped at 64 MB while qpdf writes it; Compress PDF lists candidates from it. `readPages(tools, plain, { objects: true })` (`pages.ts`) gives the pages in order, each page's effective `/Resources` and `/XObject`, every object read and the trailer, from one fresh qpdf holding the plain copy (`plainCopy` in `plain.ts`: decrypted, no object streams). Crop PDF's `largestPicture` walks resources dictionaries joined by forms with an iterative Tarjan walk; Grayscale PDF's stage 2 found that shared `/XObject`, `/Resources` and other dictionaries must each be read once (quadratic walks were reachable at 20,000 crafted pages).
- **Reading the data.** `rawBatches` and `readRawStreams` (`qpdf-json.ts`) read chosen streams' raw data with `--decode-level=none`, in batches of at most 32 MiB of stated length and an id limit (Compress 200, Grayscale 2,000), each batch in a fresh qpdf that is let go before the batch is handed over.
- **JPG steps.** `walkJpeg` walks a JPG's markers in linear time and gives its frame (precision, size, colours); `jpegForPdf` rebuilds a JPG from the parts needed to draw it (tables, frame, scans, the Adobe segment's standard body, end of image), leaving out EXIF, XMP, comments, thumbnails and colour profiles, and says whether it had an Adobe segment (`picture.ts`). Compress PDF requires a JPG's frame to match its dictionary before it touches it.
- **Lossless steps.** `pushPieces` and `inflateLimited` (`zlib.ts`) inflate in 1 KiB pieces with a cap; `zlibDeflate` deflates whole data at level 9 with a private `adler32`. `unpredict` (`resample.ts`) undoes PNG predictors for 8-bit samples.
- **Fax steps.** `decodeCcitt` (`ccitt.ts`, written for WebP and TIFF to PDF) decodes modified Huffman, T.4 (1-D and 2-D) and T.6 strips into packed rows with 1 as black, linear in its input and rows, reusing one scratch per width.
- **Outputs.** `outputs: 'several'` zips several outputs in the worker with `fflate`'s `zipSync` (stored, level 0), naming each `partName(stem, partSuffix, n, total, extension)` with one extension from the tool's words; one output is named `outputName(input, outputSuffix, extension)`. `outputTally` (`zip-limits.ts`) stops at one zip's limits and, with `most`, at PDF to JPG's 1 GiB with the `too-many-pictures` sentence, which says "convert". `OutputTooLarge` (`text-limits.ts`) carries a tool's own words through `output-too-large` (`failures.ts`).
- **Pictures in the fixtures,** listed from their dictionaries (`readDictionaries`, then a page walk as in decision 3):

| File | Pictures drawn | Kinds |
| --- | --- | --- |
| `scanned.pdf` | 2 | RGB 300×424, `/FlateDecode`, no predictor |
| `compress-scans.pdf` | 3 | RGB JPG 2480×3508 with EXIF and GPS (`SECRET-` markers); grey JPG; RGB `/FlateDecode` with `/Predictor 15` |
| `compress-lossless.pdf` | 1 | RGB 2560×1440 `/FlateDecode`, no predictor |
| `compress-kinds.pdf` | 7 (9 picture objects; 2 are soft masks no page draws) | CMYK JPG with an Adobe segment and `/Decode [1 0 1 0 1 0 1 0]`; CCITT G4 800×600 (`/K -1`); a Flate image mask; RGB with a colour-key `/Mask`; grey ICC; RGB with a soft mask carrying `/Matte`; RGB ICC with a soft mask |
| `compress-small-jpg.pdf`, `compress-password.pdf` | 1 each | RGB JPG |
| `compress-jpeg-mismatch.pdf` | 2 | JPGs whose frames do not match their dictionaries |
| `compress-flate-bomb.pdf` | 1 | RGB 400×400 whose data unpacks far past 480,000 bytes |
| `grey-only.pdf` | 1 object drawn on 2 pages | grey 8×8; the page's stored `/Thumb` is not drawn |
| `images.pdf` | 1 | JPEG 2000 |
| every other fixture | 0 | `compress-json-bomb.pdf`'s dictionaries pass the 64 MB cap (qpdf stops there after about 12 s) |

- **Timings measured on the large files** (`make-large.mjs`): `--scans` (106 MB, 25 RGB JPGs): plain copy 1.0 s, reading pages 0.1 s, raw data in 4 batches and every JPG rebuilt 0.7 s. `--lossless` (106 MB, 12 RGB scans with `/Predictor 15`, 313 MB once unpacked): plain copy 0.8 s, pages 0.1 s; for one scan (9.0 MB stored, 26.1 MB unpacked) `inflateLimited` took 1.08 s, and packing the unpacked rows again took 0.82 s at level 1 (10.3 MB), 1.96 s at level 6 (8.76 MB) and 1.91 s at level 9 (8.63 MB). fflate packed 256 MiB of zeros in 1.9 s and unpacked it in 1.1 s; incompressible data packs at about 30 MB/s.

## Goals / Non-Goals

**Goals:**
- every picture a page draws, once each, as a file that holds exactly what is stored: JPG data byte for byte, lossless samples without loss;
- nothing redrawn, so no colour or size is guessed;
- the kinds left out named, never dropped without a word;
- all work and output bounded before or as it happens, with one sentence when a limit is reached;
- the same requests for every file, apart from the named qpdf instance count.

**Non-Goals:**
- transparency, colour conversion, JPEG 2000 or JBIG2 decoding, inline pictures (owner questions B1, B2; what each would take is in decision 16);
- page or picture choice, minimum sizes, dropping duplicates by content;
- pictures of whole pages (PDF to JPG and PNG).

## Decisions

### 1. The registry entry (`tool-registry`)

`extract-images`, group `from-pdf`, `runsIn: 'browser'`, `phase: 2`, `accepts: ['application/pdf']`, placed after `pdf-to-text`. One page:

- slug `extract-images-from-pdf`, name "Extract images", summary "Save the pictures inside a PDF as JPG and PNG files.";
- title "Extract images from a PDF in your browser - PDFkaro" (51 characters);
- description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded." (103);
- heading "Extract images from a PDF"; sentence "Save the pictures inside a PDF as JPG and PNG files. Files stay on your device."

`related`: `pdf-to-jpg`, `pdf-to-png`, `pdf-to-text`, `extract-pdf-pages`, `compress-pdf`, `jpg-to-pdf`, all published, so the page shows six (the registry test checks four to six).

**Widget words:** `pickerLabel` "Choose a PDF file", `addLabel` "Choose another file", `dropHint` "You can also drop a file anywhere on this page, or paste it.", `acceptsName` "a PDF", `actionLabel` "Extract images and download", `writingLabel` "Writing the zip", `doneHeading` "Your pictures are ready", `failedHeading` "The pictures could not be copied out.", `tooFewFiles` "Choose a PDF file to extract images from.", `outputSuffix` '' (`report.pdf` gives `report.jpg`, `report.png` or `report.zip`), `outputExtension` 'picture' (decision 9), `partSuffix` 'picture', `minFiles` 1, `multiple` false, `resultPages` 'none', `memoryAdvice` "Try on a computer, or split the file first and extract images from the parts.", `zipLimitAdvice` "Split the file first, then extract images from the parts.", `outputTooLarge` { problem "This file has too much in it to copy its pictures out", advice "Use Split PDF first, then extract images from the parts." } (decision 8), `items` 'files', `itemControls` false, `outputs` 'several'.

- `noSmaller`: heading "No pictures were found in this file."; advice "Text and drawn shapes are not pictures. Some kinds of pictures cannot be copied out by this tool; they are listed below the tool."
- `resultNotes` (fixed):
  - "Pictures are copied out as they are stored: JPGs look exactly the same, without camera details, and other pictures are saved as PNG without loss. The PDF itself was not changed."
  - "Each picture comes out once, whole, at its own size and turn, even where a page shows only part of it."
  - "Some pictures are left out: JPEG 2000, JBIG2, CMYK pictures stored without loss, spot colours, small pictures written inside a page's drawing, and pictures inside comments and form fields."
  - "Transparent parts of a picture are not kept and may show as black."

**Hub words** for "Convert from PDF" (drafts, under the registry test's limits): title unchanged, "Convert a PDF to pictures or text - PDFkaro"; description "Turn a PDF into pictures or text, or save the pictures inside it, in your browser. The file stays on your device and is not uploaded." (133); sentence "Tools that turn the pages of a PDF into JPG or PNG pictures, copy out its text, or save the pictures inside it." `claimsDevice` stays true.

Alternatives: a third page under PDF to JPG's entry (refused: another engine and job set); an option for the output format (refused: no options is plainer, and redrawing is a non-goal).

### 2. The engine's steps, `src/engines/tools/extract-images.ts`

```
loads = { read: ['qpdf'], job: ['qpdf', 'fflate'] }
inspect = inspectPdf

run([file], { passwords }, onProgress, tools):
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 })
  { plain } = plainCopy(tools, file, password)             // decrypted, no object streams
  read = readPages(tools, plain, { objects: true })        // a failure here is OutputTooLarge() (decision 8)
  listed = listPictures(read)                              // decision 3: the walk, in page order
  plan = listed.map(kindOf).filter(kind => kind)           // decision 4: what each becomes, or left out
  checkPlan(plan)                                          // decision 8: count and work, before any data
  if plan is empty: return []                              // "No pictures were found"
  fflate = need('fflate')
  tally = outputTally(plan.length)                         // zip limits only; the 1 GiB stop is ours
  outputs = []
  for each batch of readRawStreams(fresh plain qpdf, [], rawBatches(plan ids + palette ids, 32 MiB, 2,000)):
    for each picture whose data (and palette) is in hand, in plan order:
      onProgress({ stage: 'working', unit: 'picture', done, total: plan.length })
      bytes = write(picture, raw, fflate)                  // decisions 5 to 7; undefined when its data is wrong
      if bytes: tally.add(bytes.length); given += bytes.length; if given > maxOutputBytes: throw OutputTooLarge()
                outputs[index] = bytes
      drop the raw data
  return outputs in plan order, holes removed
```

- Outputs are kept in plan order whatever batch a picture's data comes in; a palette stream is read in the same batch as the first picture that needs it (decision 4).
- `need`: the engine keeps its own one-line copy (as Grayscale does), so it does not import `shrink.ts` (`check:worker`'s rule that tools import no other tool still holds; `shrink-*.js` is not fetched).
- The PDF is only read. Nothing of the file goes into an error.

### 3. Finding pictures: the walk

For each page in order, starting from its effective `/Resources`:

- an explicit stack of resources dictionaries (no recursion); three sets: resources dictionaries seen (by the parsed object, so a dictionary shared by every page is read once), `/XObject` dictionaries seen (a shared indirect `/XObject` named by many resources dictionaries is read once, the Grayscale lesson), and object ids seen;
- for each entry of an unseen `/XObject` dictionary, in the order qpdf's JSON gives the keys (sorted by name): a reference to a stream not yet seen; `/Subtype /Image` is listed with the page number; `/Subtype /Form` pushes its own resolved `/Resources` (a form with none uses its parent's, which is already on the walk, so nothing is pushed);
- nothing else is followed: no `/Pattern`, `/Font` (Type 3 `/Resources`), `/ExtGState` soft-mask groups, `/Annots` appearances, `/Thumb`, or a picture's own `/SMask`, `/Mask` or `/Alternates` (owner question B4).

Every dictionary and object is entered at most once and each `/XObject` entry is read once, so the walk is linear in the objects and their entries, whatever loops or sharing the file has. A picture is counted at the first page that reaches it (N2). The walk holds the listed ids and their pages; the objects map is let go after the plan is made.

Alternative: drawing order, by reading each page's content streams with the content reader (refused: a whole content read per page for an order a visitor rarely needs; names are a stable order).

### 4. What each picture becomes: `kindOf`

From the dictionary alone, values resolved through the objects map (`resolve`, one level, as `readPages` does):

- **Size:** `/Width` and `/Height` whole numbers from 1 to 2³¹−1; the bytes of one row, `ceil(width × colours × bits / 8)`, at most `maxRowBytes` = 64 MiB, else left out.
- **Filter:** a name, or a one-element array holding it: `/DCTDecode`, `/FlateDecode` or `/CCITTFaxDecode`. Anything else, chains included, is left out. Task 3.2 measures, on crafted pictures, which filters the plain copy leaves: qpdf's default decode level rewrites LZW, ASCII85 and ASCIIHex alone, and pictures with no filter, as `/FlateDecode`, so they are covered by this rule; RunLength, JPEG 2000 and JBIG2 stay as they are and are left out. If the measurement differs, this list follows it before code is written.
- **Colours:** `/DeviceGray` and `/CalGray` are grey; `/DeviceRGB` and `/CalRGB` are RGB; `[/ICCBased ref]` is grey, RGB or (JPG only) CMYK by its stream's `/N` 1, 3 or 4; `/DeviceCMYK` is CMYK (JPG only); `[/Indexed base hival lookup]` with a grey or RGB base as above, `hival` a whole number from 0 to 255, and `lookup` a string or a stream reference. An image mask (`/ImageMask true`) has no colours and 1 bit. Separation, DeviceN, Lab, Pattern, an Indexed base of anything else, and anything unreadable are left out (B2).
- **Bits:** 1, 2, 4, 8 or 16 for lossless grey, 8 or 16 for lossless RGB, 1, 2, 4 or 8 for a palette, 8 for a JPG, 1 for a fax scan or image mask.
- **Decode:** absent, the default (`[0 1]` per colour, `[0 2^bits−1]` for a palette, `[0 1]` for a mask), or exactly inverted (`[1 0]` per colour, never for a palette) for grey, RGB, a fax scan or a mask. A CMYK JPG takes the default or the inverted array under decision 5's rule. Anything else is left out.
- **The kind:**
  - `jpeg`: `/DCTDecode`, grey, RGB or CMYK, 8 bits, `/DecodeParms` absent;
  - `png-stored`: `/FlateDecode` with `/DecodeParms` holding only `/Predictor` 10 to 15 and `/Colors`, `/BitsPerComponent`, `/Columns` equal to the picture's, and no inversion: the stored zlib data can go into the PNG as it is (decision 6);
  - `png-rows`: `/FlateDecode` with no predictor, or a matching PNG predictor with an inverted Decode;
  - `fax`: `/CCITTFaxDecode` with `/DecodeParms` keys only `/K`, `/Columns`, `/Rows`, `/BlackIs1`, `/EndOfBlock`, `/EndOfLine`, `/DamagedRowsBeforeError`, with `/Columns` (default 1728) equal to the width, `/Rows` absent or equal to the height, `/EncodedByteAlign` absent or false;
  - TIFF predictor 2 and anything else: left out.

A palette lookup that is a stream is read with the picture's batch, with `/FlateDecode` or nothing as its filter after the plain copy, unpacked with a cap of exactly `(hival + 1) × base colours` bytes; a lookup shorter than that leaves the picture out, a longer one is cut to it.

### 5. JPG pictures

- The raw data is walked (`walkJpeg`): it must be `ok`, precision 8, and its frame's width, height and colours must equal the dictionary's (1 grey, 3 RGB, 4 CMYK); else left out (N13). Arithmetic, lossless, hierarchical and 12-bit JPGs are left out by `walkJpeg`'s own `unsupported`.
- Grey and RGB: the Decode must be the default.
- **CMYK:** picture viewers read a CMYK JPG with an Adobe segment as inverted (Photoshop's way) and one without as not inverted; the PDF reads it as its Decode says. So a CMYK JPG is given only when it has an Adobe segment and the inverted Decode, or no Adobe segment and the default Decode, the two cases where a viewer shows what the PDF shows. `compress-kinds.pdf`'s CMYK JPG is the first case (Adobe segment present, transform 0, inverted Decode); task 3.2 checks it in Chromium by comparing its decoded pixels with PDF.js's drawing of its page.
- The output is `jpegForPdf(raw).bytes` (B3, default a): the coded picture data byte for byte, the Adobe segment's standard body kept, everything that is not needed to draw it left out. With B3 (b) it would be `raw` up to the first end of image.

### 6. PNG pictures: `src/engines/png.ts`

A small writer with no library of its own, inlined into the engine's built file while it has one importer:

- **Chunks:** the signature, `IHDR` (width, height, bit depth, colour type 0 grey, 2 RGB or 3 palette, compression 0, filter 0, interlace 0), `PLTE` for a palette (base grey expanded to equal RGB triplets), one or more `IDAT`, `IEND`. Nothing else: no `tEXt`, `tIME`, `pHYs`, `gAMA`, `iCCP` or `tRNS`. Each chunk's CRC-32 from a 256-entry table made once.
- **`png-stored`:** the stored data already is PNG-style rows behind a zlib header (a PDF PNG predictor uses the same filter types and the same bytes-per-pixel rule as PNG). Before it is used, it is checked: `isZlib`; inflated through `pushPieces` with a cap of exactly `(rowBytes + 1) × height`; each row's filter byte read as the bytes pass and required to be 0 to 4; the total exactly that size; and the Adler-32 of what came out equal to the stored data's last four bytes, which shows the zlib stream ends exactly where the data does (nothing trails it that a PNG reader might refuse). If every check passes, the stored data becomes the `IDAT` as it is, so the PNG holds the PDF's own compressed data byte for byte. If the Adler-32 or the end does not match, the picture goes the `png-rows` way from the same inflated pieces; any other failure leaves it out.
- **`png-rows`:** the data is inflated through `pushPieces` with the same exact cap, the pieces framed into rows as they arrive in one row buffer; each row is given filter byte 0, inverted when the Decode says (every byte XOR 0xFF, which inverts packed samples of any depth; the spare bits at a row's end are ignored by readers), and pushed into the streaming zlib writer (decision 7). A matching PNG predictor with inversion is undone row by row first, keeping the previous row only. No whole unpacked picture is held: the memory is the row buffers and the packed output.
- **`fax`:** `decodeCcitt` with `/K` < 0 as T.6, 0 as T.4 one-dimensional, > 0 as T.4 two-dimensional, for `height` rows, one scratch per picture; each row (1 is black) becomes a PNG grey row with 1 as white, so it is inverted unless `/BlackIs1` is true, then inverted again when the Decode is inverted, given filter byte 0 and pushed into the writer. Damage (`CcittDamaged`) leaves the picture out; rows the data does not reach are white, as `decodeCcitt` gives them. Task 3.2 checks the result pixel for pixel against PDF.js's drawing of `compress-kinds.pdf`'s Group 4 page and crafted pictures with `/BlackIs1 true` and `/K 0`.
- **Image masks:** PNG grey, 1 bit; the stored sample 0 paints (black, PNG 0) by default, inverted for `/Decode [1 0]`.
- **16 bits:** PNG stores 16-bit samples big-endian, as PDF does, so rows are written as they are.

The packing level is 9, as `zlibDeflate` uses: on the measured scan it is no slower than level 6 and smaller. Most lossless pictures with a PNG predictor take the stored path and are never packed again.

Alternative: the browser's canvas encoder (`convertToBlob('image/png')`, as PDF to PNG uses). Refused: it holds every picture whole as RGBA, cannot write 1-bit, palette or 16-bit PNGs, and premultiplies alpha; our writer keeps the stored samples exactly and streams.

### 7. A streaming zlib writer in `src/engines/zlib.ts`

`zlibWriter(Deflate)` gives `{ push(bytes), finish(): Uint8Array[] }`: the zlib header `78 DA`, fflate's streaming `Deflate` at level 9 fed in pieces of at most 1 MiB, and a rolling Adler-32 (the existing private `adler32` becomes a small exported `Adler32` with `update` and `value`, and `zlibDeflate` builds on it, byte for byte the same output, checked by the existing compress and picture tests over every fixture). The PNG writer turns each finished part into `IDAT` chunks. The same Adler-32 checks the stored path (decision 6). `zlib-*.js` grows by a few hundred bytes; every tool that fetches it fetches the larger file, named in the pull request with the sizes from task 4.1.

### 8. Limits, before and as the work happens

- **Count:** the plan's length past `zipMaxFiles` (65,535) stops the job before any data is read, with `TooBigForZip('files')` and the tool's `zipLimitAdvice`. `outputTally(plan.length)` then stops at one zip's 4 GB as outputs come.
- **Work:** before any data is read, each planned picture's work is added up from its dictionary: unpacked bytes (`(rowBytes + 1) × height` for lossless, `ceil(width / 8) × height` for a fax scan), counted twice where the rows are packed again (`png-rows`, `fax`; the stored path's check counts once), and a JPG's stated length once. Past `workBudget` (2 GiB, `src/widget/budget.ts`, shared with WebP and TIFF to PDF) the job stops before reading any data with `OutputTooLarge()` (no limit named). Because each picture is capped at exactly its described size, the planned work is a true bound on what the job unpacks and packs. The measured ordinary worst, the 106 MB lossless scans file, plans about 313 MB.
- **What is given:** a running total of the outputs' bytes; past `maxOutputBytes` (1 GiB, `zip-limits.ts`, PDF to JPG's) the job stops with `OutputTooLarge()`. `outputTally` is not given `most`, because its `too-many-pictures` sentence says "convert".
- **The listing:** `readPages` refuses page and dictionary JSON over 64 MB and throws for any file it cannot list; qpdf has already read the file at the pick, so the engine turns that failure into `OutputTooLarge()` too (`compress-json-bomb.pdf` reaches it after about 12 s, recorded). A page box under 1 pt or over 10⁸ pt also makes `readPages` throw (a crafted file only); it gets the same sentence, a known wrong-advice case named under Risks.
- **One sentence for every stop:** `outputTooLargeSentence(undefined, words)`: "This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts." No limit is sent, so no number from the file or the limit leaves the worker.
- **`OutputTooLarge` moves** whole, unchanged, from `src/widget/text-limits.ts` to `src/widget/output-limits.ts`, imported by both engines; the worker still knows it by its name. PDF to text's tests run unchanged.
- **Memory, stated plainly** (tool worker): the input file until the plain copy is made, then the plain copy; the pages' JSON and objects map while the plan is made (from JSON capped at 64 MB each), let go before data is read; one raw batch (at most 32 MiB of stated length, or one larger stream alone, at most the plain copy's size); one picture's row buffers and packed output; the outputs given so far (at most 1 GiB) and, at the end, the zip `zipSync` makes beside them (at most 1 GiB more); each batch's qpdf holds its own copy of the plain file while it reads. The page holds the file while listed and the download's blob. Task 3.3 measures the peak in Node and Chromium on the large files and the crafted ones, against the 1.19 GB Node ceiling earlier tools were measured against.

### 9. Outputs of two kinds (`tool-page`)

- `src/widget/format.ts` gains `pictureExtension(bytes): 'jpg' | 'png' | undefined` (`FF D8 FF` is a JPG, the eight-byte PNG signature a PNG), and the widget words' `outputExtension` may be `'picture'`: each output is a JPG or a PNG, named by its first bytes.
- **The worker** (`worker-core.ts`): with a zip whose extension is `'picture'`, each part is named `partName(stem, partSuffix, n, total, pictureExtension(output))`; an output that is neither fails the job as the engine's failure before anything is zipped. `isZipNaming` accepts `'picture'` beside the closed list. One output with `'picture'` is checked the same way before it is posted.
- **The page** (`useToolRun.ts`): one output with `'picture'` is named `outputName(input, outputSuffix, pictureExtension(output))` and typed `outputType` of that extension; a zip stays `report.zip`. Reading three bytes takes no time on the page.
- Every other tool's names and types are unchanged, checked by the existing format, message, worker-core and component tests.

### 10. Requests, late loading and page weight

- `loads = { read: ['qpdf'], job: ['qpdf', 'fflate'] }`; thumbnails are PDF.js's (no `thumbnails` key).
- After a pick: the worker, the workspace chunk, qpdf and its WebAssembly, `inspect`, the engine (`extract-images-*.js`), PDF.js, its worker, its data and the thumbnail step, the same for every file.
- After the main button, in a fresh worker: the engine, qpdf and its WebAssembly, and `fflate`, whatever the file gives. No PDF.js, pdf-lib, `shrink-*.js`, `picture-pages-*.js` or `stamp-*.js`. `picture.ts` (for `walkJpeg` and `jpegForPdf`), `zlib-*.js`, `ccitt.ts`'s file and the new `output-limits.ts` come as the build splits them; task 4.1 records the exact list and writes it into the no-upload and uniform-requests tests.
- **qpdf instances in a job:** two for the plain copy and its page count, one for `readPages`, and one per batch of up to 2,000 pictures; so the count depends on the file, as for Compress PDF and Grayscale PDF (N11). Each is its own WebAssembly request where the cache is not used (the named exception in `add-uniform-requests`).
- `check-worker.mjs` gains the engine's sentence checks and two rules: the engine imports no PDF.js, pdf-lib, `shrink.ts` or `picture-pages.ts`; `png.ts` is imported only by this engine. `page-weight.mjs` gains the page. The engine is expected under 6 KB by gzip; the page's weight before a pick changes only by its island props.
- WebAssembly: qpdf's, at the pick and in the job.

### 11. Privacy: what the outputs hold

- A JPG holds its coded picture data, its tables and its Adobe segment's standard body, nothing else (B3 default a). A PNG holds the four chunks above. Neither holds the file name, the PDF's title, author or any metadata, or a time.
- Inside the zip, names are built from the cleaned stem and numbers only (`stem`, `partName`); `zipSync` writes each entry's time as other zip tools already do.
- A picture comes out whole, so it can show what a page hides: the part outside a crop, under a white box or an unapplied redaction mark, or in a hidden layer. The page text, a result note and the Privacy draft say so.
- A file set to forbid copying is read like any other (N9); the page asks visitors to copy only pictures they are allowed to.
- Passwords: read at the pick by `inspectPdf`; the plain copy is made with the same password in the job; forgotten when the job ends with a file or no file (`forgetInputPasswords`).
- **The Privacy draft** gains a short paragraph, each sentence tied to code and a test as the draft's others are: Extract images makes the picture files in the page and its worker and never sends them; JPGs are copied without the camera details and places stored inside them, and PNGs hold only the picture; a picture comes out whole, so it can show what a page hides; a file's setting that forbids copying is not followed. `tests/unit/privacy-page.test.ts` gains guards for each while the tool is published.

### 12. The page text, `src/content/tools/extract-images-from-pdf.md`

250 to 500 words, a draft: how to (choose, extract, download, open the zip); questions:
- "Why is my picture a PNG?" (pictures stored without loss are saved as PNG without loss; JPGs stay JPGs);
- "Why were some pictures not found?" (drawn shapes, text and charts are not pictures; a scan of a page is one picture; the kinds left out are named; PDF to JPG makes a picture of a whole page);
- "Why does a picture have a black background?" (transparency is not kept);
- "Why is the picture larger than it looks, or turned?" (it comes out whole, at its own size and turn);
- "Will it copy pictures I cannot see?" (yes: parts outside a crop, under a box or a redaction mark not yet applied, in a hidden layer);
- "Is my file uploaded?" (no; camera details inside JPGs are left out).
Then, plainly: "This tool copies pictures even from a file that is set to forbid copying. Copy only pictures you are allowed to."

### 13. "Definition of done" for picture files

`qpdf --check` and the four PDF readers do not apply. In their place:
- unit tests read every PNG chunk by chunk (signature, lengths, CRCs, only the four chunk types, one `IHDR` first, `IEND` last) and decode it with `@napi-rs/canvas` (already a test dependency) or, for 1-bit, palette and 16-bit pictures, with fflate and a reference unfilter in the test, comparing every sample with qpdf's own decoding of the stored stream (`--decode-level=generalized` in the test only);
- every JPG is walked, has no segment outside the kept list, and decodes to exactly the pixels of the stored data's decoding;
- the fax and CMYK cases are compared with PDF.js's drawing (decisions 5 and 6);
- the end-to-end test checks the download's names, types and bytes;
- by hand (issue #7): the zip opened and the pictures shown in Windows Photos, macOS Preview, and the Android and iOS galleries and files apps, and a CMYK JPG from a real print PDF compared with the page in Adobe Reader.

"Leaves alone what it was not asked to change": the PDF is only read. "Correct result for every file": every fixture is run and its outcome recorded in the fixtures README under a new "Extract images" section; the multilingual file has no pictures and gives the no-pictures sentence.

### 14. Progress, Cancel and the 100 ms rule

"Reading the file" while the plain copy and the pages are read; then "Picture n of m" over the plan, filling 0.2 to 0.8; then "Writing the zip" while the worker zips. All work is in the tool worker; the page only shows progress, names one output from its first bytes, and makes the download. Cancel ends the worker, as for every tool.

### 15. Threats

- **Hostile PDFs:** qpdf reads them at the pick and in the job; our code parses only qpdf's JSON (capped while written) and the raw data of planned pictures.
- **Decompression bombs:** each lossless picture is unpacked with a cap at exactly its described size, in 1 KiB pieces (`pushPieces`, which also stops trailing-byte slowness); the plan's work is checked against 2 GiB before any data is read; a fax picture decodes at most `height` rows of `width`, linear in its input (`ccitt.ts`).
- **Picture-count bombs:** 65,535 checked before reading; one qpdf per 2,000 ids.
- **Huge rows:** a row over 64 MiB leaves the picture out, so no row buffer is larger.
- **Shared and looping resources:** the walk reads each dictionary and object once (decision 3), tested at 20,000 pages sharing one list.
- **Output bombs:** at most 1 GiB given; zip limits checked; packing incompressible data cannot grow it past the work bound.
- **Hostile JPG data:** `walkJpeg` is linear and capped in segments; nothing is decoded; what is given is the stored data rebuilt.
- **Palette lookups:** capped at `(hival + 1) × colours` bytes.
- **Hostile file names:** cleaned by `stem`, as every tool.
- **The console and errors:** nothing of the file goes into an error or a log; failures leave the worker as a kind only.
- **Passwords:** in memory only, as for every tool.

### 16. What the blocking alternatives would take

Recorded so the owner can weigh them; none is built unless chosen.

- **B1 (b), transparency:** a soft mask of the same size and 8 bits (or a stencil mask) joined as PNG alpha (colour types 4 and 6); a picture with `/Matte` un-premultiplied; a JPG with a mask decoded by the browser (`decodePicture` and the canvas, as Compress PDF does, both `tools` keys that load no library) and written as PNG, so `pixelBudget` (100 million pixels, the owner's 30 Nov limit) and a decode count apply. About a day more, and new tests.
- **B2 (b), conversion:** CMYK and single spot colours turned into RGB or grey by Grayscale PDF's simple formulas, row by row, and JPEG 2000 given as `.jp2` or `.j2k` by its first bytes (adds `jp2` to the output kinds and `image/jp2` to the types); JBIG2 and Lab still left out. **B2 (c), inline pictures:** the content reader lists `BI … ID … EI` in each page's streams under its caps; a change of its own.
- **B3 (b):** the stored JPG data up to its first end of image, with one sentence on the page that details inside may be kept.
- **B4 (b):** the walk also follows `/Annots` appearances, `/Pattern` resources and Type 3 `/Resources`; **B4 (c):** every `/Subtype /Image` stream object in the file, in object order, with no page numbers.

## Risks / Trade-offs

- **Transparency is lost** (B1 default) → said in a result note and the page text.
- **Some kinds are left out** (B2 default) → named on the page and in a fixed result note; a file with only those gives the no-pictures sentence with advice naming them.
- **Order within a page is by name, not by drawing** → names are numbered only; the page says pictures come in page order.
- **A picture comes out whole and unturned, which can reveal what a page hides** → said on the page, in a result note and the Privacy draft; this is also a useful warning.
- **ICC colours are dropped from PNGs** (N6) → wide-gamut pictures may look slightly different; recorded as an owner question.
- **The listing and crafted page boxes get "too much in it" advice** even where splitting will not help → only crafted files reach it; recorded in the fixtures README.
- **Unpacking in 1 KiB pieces runs at about 24 MB/s on noisy data** (measured) → a file at the 2 GiB budget may take a minute or two; task 3.3 measures the worst crafted and ordinary cases and, if one passes five minutes on the computer, lowers the budget and puts the figure to the owner under N7.
- **qpdf instances depend on the file** → named, as for Compress PDF and Grayscale PDF (N11).
- **No picture is known missing until after the main button** → as for the other tools with no new file (N8).

## Migration Plan

None; a new tool. Rolling back removes the registry entry, the engine, `png.ts` and the page text; `pictureExtension`, `'picture'`, the streaming zlib writer and `output-limits.ts` are harmless to other tools.

## Open Questions

None that change the specs or tasks once the blocking owner questions B1 to B4 are answered with their defaults. If any is answered otherwise, proposal, specs, design and tasks are updated first (task 0.1). Task 3.2's measurement of which filters survive the plain copy may move a filter between "covered" and "left out" in decision 4; the page text's list follows it.
