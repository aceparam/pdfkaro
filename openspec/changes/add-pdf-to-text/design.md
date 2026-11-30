# Design

## Context

See proposal.md for why. What the code already gives:

- **PDF.js in the tool worker.** `src/engines/thumbnail.ts` opens one document with the safe options (no font faces, no system fonts, no fetching, no XFA, pictures capped, `verbosity: 0`), a canvas factory under a budget, and a data factory that serves the owner's fixed helper data from memory and refuses everything else, character maps included (`refused` counts each refusal). Every call is raced by `tools.pdfjsGuard`, so a stopped PDF.js worker fails at once. Engines never import PDF.js; they get it through `tools.pdfjs`, and read its constants from the loaded module.
- **PDF to JPG and PNG** (`pdf-to-images.ts`) is the nearest tool: one PDF, `inspectPdf` (qpdf) at read time for the page count, password and damage, then PDF.js opens the file with the same password in the job. `loads = { read: ['qpdf'], job: ['fflate', 'pdfjs'] }`.
- **Words and results.** `outputs: 'one'` gives one file named `outputName(input, outputSuffix, outputExtension)`; the extension comes from one closed list in `src/widget/format.ts` (`pdf`, `jpg`, `png`), which also types the download. An engine that gives no file shows the tool's `noSmaller` heading and advice with "Start again" (Compress PDF, Repair, Flatten and others).
- **Requests.** Each engine declares `loads`; the pick set is the engine, its read set and the draw set (PDF.js for a PDF tool); every job runs in a fresh worker that loads its job set first (`add-uniform-requests`).
- **What PDF.js 6.5.438 reads, measured in Node on the fixtures** (30 Nov 2026, the safe options, no character maps):
  - `text.pdf`: every line word for word, a `hasEOL` piece at each line end; 3 pages in under 0.1 s. `pages-500.pdf`: 500 pages, one piece each, 0.42 s.
  - `multilingual.pdf`: Chinese (page 4) and the English labels exactly. Hindi and Telugu in pieces split at shaped letter groups, with U+0000 where a glyph maps only through Chromium's `/ActualText` spans, which PDF.js does not read (it gives marked-content markers with a tag only). Arabic in presentation forms (U+FE70–U+FEFF, which PDF.js's own normalising does not cover), the pieces of a line in left-to-right page order.
  - `chinese-unembedded.pdf`: no text at all (the `UniGB-UCS2-H` map is refused); with PDF.js's character maps given, the heading and line come back exactly.
  - `scanned.pdf` and `compress-json-bomb.pdf`: no pieces. `form.pdf`: "Name" and "Agree", not the field's value. `flatten-kinds.pdf`: "SECRET-UNDER the black box" and "SECRET-UNDER the redaction mark" are read. `mixed.pdf`: each page's label, whatever its turn.
  - `page.streamTextContent()` gives the pieces in chunks (one or more per page) through a `ReadableStream`, so the engine can stop part way.

## Goals / Non-Goals

**Goals:**
- the text of every page, in the order the file stores it, in one UTF-8 file that opens on any system;
- a missing letter visible, never silently dropped;
- no file, with a sentence, when there is no text;
- memory bounded by a budget counted as the text arrives;
- the same requests for every file.

**Non-Goals:**
- rebuilding reading order from layout (columns, tables);
- reading `/ActualText`, or shipping character maps (owner questions 3 and 4; what each would take is under Decision 14);
- OCR; form field values and comments; page choice; other output formats.

## Decisions

### 1. The registry entry (`tool-registry`)

`pdf-to-text`, group `from-pdf`, `runsIn: 'browser'`, `phase: 2`, `accepts: ['application/pdf']`, placed after `pdf-to-images`. One page:

- slug `pdf-to-text`, name "PDF to text", summary "Copy the text of a PDF into a plain text file.";
- title "Convert PDF to text in your browser - PDFkaro" (45 characters);
- description "Copy the text of a PDF into a plain text file you can open anywhere. The file stays on your device and is not uploaded." (119 characters);
- heading "Convert PDF to text"; sentence "Copy the text of a PDF into a plain text file. Files stay on your device."

`related`: `pdf-to-jpg`, `pdf-to-png`, `extract-pdf-pages`, `split-pdf`, `ocr-pdf`, `pdf-to-word`. Four are published; the two that are not are left out by `relatedItems` until they are, so the page shows four.

**Widget words:** `pickerLabel` "Choose a PDF file", `addLabel` "Choose another file", `dropHint` "You can also drop a file anywhere on this page, or paste it.", `acceptsName` "a PDF", `actionLabel` "Convert to text and download", `writingLabel` "Writing the text file", `doneHeading` "Your text file is ready", `failedHeading` "The conversion did not finish.", `tooFewFiles` "Choose a PDF file to convert.", `outputSuffix` '' (the extension changes: `report.pdf` gives `report.txt`), `outputExtension` 'txt', `minFiles` 1, `multiple` false, `resultPages` 'none', `memoryAdvice` "Try on a computer, or split the file first and convert the parts.", `items` 'files', `itemControls` false, `outputs` 'one'.

- `noSmaller`: heading "No text was found in this file."; advice "A scan or a photo of pages holds pictures of words, not text. Text in Chinese, Japanese or Korean in some files cannot be read by this tool either."
- `resultNotes`:
  - "The PDF itself was not changed."
  - "A page that is a scan or a picture has no text to copy, so only its page line is in the file."
  - "Letters in Hindi, Telugu, Arabic and other scripts with joined letters may be missing (shown as �) or out of order. Check the text before you use it."

**Hub words** for "Convert from PDF" (drafts, under the registry test's limits): title "Convert a PDF to pictures or text - PDFkaro" (43); description "Turn the pages of a PDF into JPG or PNG pictures, or copy out its text, in your browser. The file stays on your device and is not uploaded." (139); sentence "Tools that turn the pages of a PDF into JPG or PNG pictures, or copy out its text." `claimsDevice` stays true; the tool runs in the browser.

Alternatives: putting text under PDF to JPG's entry as a third page (refused: a different engine, different words, different job set); an option for the page marker (refused: no options is plainer).

### 2. `txt` among the output extensions (`tool-page`)

`outputExtensions` becomes `['pdf', 'jpg', 'png', 'txt']`, and `outputType('txt')` is `text/plain;charset=utf-8`. The zip naming check reads the same list, so a zip could name `.txt` parts; no tool does. One list stays the rule (PDF to JPG's stage 2 asked for one). Other tools' names and types are unchanged, checked by the existing format and component tests.

### 3. Reading a page's text, in `thumbnail.ts`

The open document gains:

```
text(page, take: (pieces: TextPiece[]) => void): Promise<void>
TextPiece = { str: string; eol: boolean; x: number; rtl: boolean }
```

- It gets the page through `pageOf` (the same checks), calls `pdfPage.streamTextContent()` with PDF.js's defaults (normalising on, no marked content), and reads the stream chunk by chunk, each `read()` raced by the guard.
- Each chunk's items become `TextPiece`s: `str` (a string, else skipped), `eol` from `hasEOL`, `x` from `transform[4]` (finite, else 0), `rtl` from `dir === 'rtl'`. Marked-content items have no `str` and are skipped. Nothing else of PDF.js's objects leaves `thumbnail.ts`.
- If `take` throws (the engine's budget), the reader is cancelled (`reader.cancel()`, raced and its error swallowed), so PDF.js stops making pieces, and the error goes on.
- In a `finally`, `pdfPage.cleanup()`.
- `PdfjsModule`'s page type gains `streamTextContent?()`, optional so the tests' stand-ins need not have it; `text` throws "This PDF.js cannot read text." when it is missing.
- No canvas is made; the canvas maker is still asked for by `openDocument`, which is harmless (it is `'always'`, fetching nothing).
- Why here, not in the engine: the safe options, the data factory and the guard exist once, and engines never touch PDF.js's objects. Why streaming, not `getTextContent()`: the budget can stop a page part way, before PDF.js has handed over every piece.

### 4. The engine, `src/engines/tools/pdf-to-text.ts`

```
loads = { read: ['qpdf'], job: ['pdfjs'] }
inspect = inspectPdf

run([file], { passwords }, onProgress, tools):
  doc = openDocument(file, password, tools)
  try:
    out = new TextFile(maxTextBytes)
    for page 1..doc.pages:
      onProgress({ stage: 'working', unit: 'page', done: page, total: doc.pages })
      out.startPage(page)
      await doc.text(page, (pieces) => out.add(pieces))
      out.endPage()
    return out.hasText ? [out.bytes()] : []
  finally:
    await doc.close().catch(() => {})
```

`TextFile` and the steps below are plain exported functions and a small class in the engine's file, unit-tested without PDF.js. If a later tool (PDF to Markdown) needs them, they move to a shared file in that tool's change.

### 5. Lines

- **A line** is the pieces up to and including one with `eol`; the pieces left at a page's end are its last line.
- **Joining:** a line's pieces' `str` joined with nothing between them (PDF.js already gives the spaces it finds).
- **Right to left:** a line counts as right to left when its letters of strong right-to-left scripts (Hebrew, Arabic, Syriac, Thaana, NKo and their presentation forms, U+0590–U+08FF, U+FB1D–U+FDFF, U+FE70–U+FEFF) outnumber its letters of strong left-to-right scripts (every other letter: `\p{L}` not in those ranges). Its pieces are then joined from the largest `x` to the smallest; ties keep their order. PDF.js has already put each piece's own letters in reading order. This mends the common case (a line of Arabic or Hebrew, with numbers or a Latin word inside); a line mixing both directions in equal measure keeps PDF.js's order. It is a heuristic, named in the page text ("may be out of order").
- **Arabic presentation forms:** runs in U+FB50–U+FDFF and U+FE70–U+FEFF are normalised with NFKC, giving plain Arabic letters (and lam-alef as two letters). Not wider: NFKC on the whole text would turn Chinese full-width punctuation ("，", measured on `multilingual.pdf`) into ASCII.
- **Marking:** U+0000 and every other C0 and C1 control character except tab, and U+FFFE and U+FFFF, become U+FFFD; unpaired surrogates become U+FFFD (`toWellFormed`, then `TextEncoder` writes nothing else). LF and CR found inside a piece become line ends of their own, so the file holds no CR.
- **Tidying:** spaces and tabs at the end of each line are removed; empty lines at a page's start and end are removed; inside a page, no more than one empty line follows another.

Alternative considered for order: sorting each line's pieces by `x` always (refused: it reorders vertical text, overlapping pieces and superscripts in left-to-right lines, where PDF.js's order is already right).

### 6. The file's layout

```
--- Page 1 ---
<page 1's lines>

--- Page 2 ---

--- Page 3 ---
<page 3's lines>
```

UTF-8, no byte order mark, LF, ending with one LF. The page line is written for every page, also a page with no text, so a visitor can match text to pages (owner question 1). It is English digits and hyphens, whatever the file's language.

### 7. No text found

`hasText` is true once any line holds a character that is not white space (`\S` after marking, so U+FFFD counts: a page of unnamed letters is text, marked). With none, the engine gives no file and the page shows the `noSmaller` words. Found only after the main button, as for the other tools with `noSmaller` (owner question 9). Reading text at read time would mean PDF.js reading the whole file before the main button, every time; refused.

### 8. The budget

- `maxTextBytes` = 256 MiB, written once beside the engine.
- Every piece counts as it arrives: `3 × str.length + 32` bytes (UTF-8 at most three bytes per UTF-16 unit; 32 for the piece held until its line ends). When a line ends, its pieces are joined, encoded with `TextEncoder` into the page's buffer and the line's pieces are let go; the count of a finished line is then its encoded length.
- Past the budget `add` throws `TooMuchText` (a named error the worker sorts as `too-much-text`), `text` cancels PDF.js's stream, and the page says: "The text would be more than 256 MB, the most this tool makes at once. Use Split PDF first, then convert the parts." The sentence is built from `maxTextBytes`, so "256 MB" is written once.
- **Memory:** a finished page is held only as UTF-8 bytes. At the end the pages are copied into one buffer, so the peak is about twice the text, at most about 512 MiB, plus PDF.js's own copy of the file. A long ordinary file is far below it: `pages-500.pdf` gives under 20 KB.
- Why 256 MiB: a dense page of text is about 3 to 5 KB, so 256 MiB is over 50,000 dense pages, more than the 120,000-page test file holds; and twice it stays under the memory ceilings earlier tools were measured against (1.19 GB in Node). An owner question (10).
- **Failure kind:** `too-much-text` joins `FailureKind`, `isFromWorker`'s guard and `failures.ts`, like `too-many-pictures`.

### 9. Which text, and what PDF.js does with it

- All text in the page's drawing, as PDF.js reads it: text drawn invisibly (render mode 3, as in a scan made searchable), white text, text under shapes, text clipped away or outside the crop box, and text in layers that are switched off. Tasks 3.2 measures each with a crafted file and records it in the fixtures README; the page text says it.
- Annotations are not read: no `getAnnotations`, so field values, comments, link addresses and attachments stay out.
- The copy restriction in a file's permissions is not applied, as no tool applies restrictions; the page text asks visitors to copy only what they are allowed to (owner question 8).
- **Passwords:** read at pick time by `inspectPdf` (qpdf), which asks for one; PDF.js opens the file with the same one in the job, as PDF to JPG does. A wrong password fails the job with the engine sentence, which cannot happen through the page.
- **Damage:** a file qpdf cannot read is damaged at the pick and never reaches the job, with the Repair PDF link, as every PDF tool. PDF.js alone would read `damaged-xref.pdf`; the page never sends it.

### 10. "Definition of done" for a text file

`qpdf --check` and the four PDF readers do not apply. In their place:
- the unit tests decode every output as UTF-8 with `fatal: true`, check no byte order mark, no CR, no control character but LF and tab, and the page lines;
- the end-to-end test checks the download's type and bytes;
- by hand (issue #7): the file opened in Notepad (Windows), TextEdit (macOS), and the files apps of Android and iOS, and the multilingual file's text read by a reader of each script.

"Leaves alone what it was not asked to change": the PDF is only read. "Correct result for every file": every fixture is run and its text recorded; for the multilingual file the result is correct for Chinese and English and marked as incomplete for the other three scripts, with the notes saying why (owner question 4).

### 11. The page text, `src/content/tools/pdf-to-text.md`

250 to 500 words, a draft: how to (choose, convert, download, open the file); questions: "Why is my file empty?" (scans; OCR is a separate job); "Why are some letters missing or in the wrong order?" (scripts with joined letters, right-to-left lines); "Why is the text of my columns mixed up?"; "Will it copy text I cannot see?" (yes: invisible, white, covered, cropped; a black box does not remove text); "Does it copy form fields and comments?" (no); "Chinese, Japanese or Korean text is missing" (some files cannot be read); "Can I convert only some pages?" (Extract pages first); "Is my file uploaded?" (no; the page forgets it); and a sentence to copy only text one is allowed to.

The Privacy draft gains one sentence under browser tools: the text file is made in the page and its workers and is never sent; text under a black box in a PDF is copied out like any other.

### 12. Late loading, requests and page weight

- `loads = { read: ['qpdf'], job: ['pdfjs'] }`; thumbnails are PDF.js's (no `thumbnails` key).
- After a pick: the worker, the workspace chunk, qpdf and its WebAssembly, `inspect`, the engine (`pdf-to-text-*.js`), PDF.js, its worker, its data and the thumbnail step, the same for every file.
- After the main button, in a fresh worker: the engine, PDF.js, its worker, its data and the thumbnail step. No qpdf, `fflate` or pdf-lib. A job that gives a file, no file, or fails asks for the same.
- `check-worker.mjs` gains the engine's sentence checks, and `page-weight.mjs` the page; the engine is expected under 3 KB by gzip; the page's weight before a pick changes only by its island props, about the same as PDF to JPG's (80 KB).
- WebAssembly: qpdf's at the pick, as every PDF tool; none in the job.

### 13. Threats

- **Hostile PDFs.** qpdf reads them at the pick; PDF.js reads them in the job with the safe options in its own nested worker, which ends with the tool worker after every job. PDF.js parses fonts and embedded character maps to name letters, as it does to draw thumbnails.
- **Text bombs.** A tiny file can draw the same text millions of times (a form drawn over and over). The budget counts every piece as it arrives and stops at 256 MiB, cancelling PDF.js's stream; a line of millions of pieces counts before it ends. Task 3.3 measures the time and memory to that stop on a crafted file.
- **Drawing bombs with no text** (huge content streams, decode bombs): PDF.js still parses the drawing, as for thumbnails and PDF to JPG; its worker may run out of memory, which the guard turns into a failure, and Cancel ends the worker. Not new to this tool.
- **The text in the result.** The text is never put into the page: only its size is shown, and the download is a `blob:` address of type text/plain. Control characters are marked, so a terminal that prints the file is not sent escape sequences.
- **Hostile file names.** Cleaned by `stem`, as every tool.
- **The console.** `verbosity: 0`; errors leave the worker only as a failure kind, never with a message holding text.
- **Passwords.** In memory only, as for PDF to JPG; forgotten when the job ends with a file or no file (`forgetInputPasswords`).

### 14. What the two owner alternatives would take (questions 3 and 4)

- **Character maps for this page (3b).** PDF.js's 168 `.bcmap` files bundled as one script, `src/workers/pdfjs-cmaps.ts` (as `pdfjs-data.ts` is), a new `LibraryName` `'pdfjsCmaps'` in this engine's job set only, a `tools` key read by the data factory for `cMapUrl` requests when given, and a `LICENSES.md` line (Adobe's BSD-style licence, in `pdfjs-dist`). About 0.86 MB by gzip on every job of this tool, never on another page; thumbnails keep the fixed set. Requests stay chosen by the tool. Measured: `chinese-unembedded.pdf` then reads exactly.
- **`/ActualText` (4b).** For each page, our content reader (`content.ts`) would list the marked-content spans in the order PDF.js runs them (the page's streams, then forms where they are drawn), each with its `/ActualText` if any, and PDF.js would be asked for its marked-content markers; when the counts agree, the pieces inside a span with `/ActualText` are replaced by its text; when they do not, the page keeps PDF.js's text. It reads streams and named property lists through qpdf in the job (a qpdf instance and a raw-stream budget), so it is a change of its own with its own security review.

## Risks / Trade-offs

- **Scripts with joined letters come out incomplete** on files that need `/ActualText` → marked with U+FFFD, a fixed result note and the page text; owner question 4.
- **Chinese, Japanese or Korean through named character maps gives no text** → the no-text advice and page text say so; owner question 3.
- **The right-to-left rule is a heuristic** → only lines mostly right to left are reordered; the unit tests cover Arabic, Arabic with digits and a Latin word, and mixed lines; the page says text may be out of order.
- **Columns and tables come out in the file's order** → said on the page; reading-order rebuilding is not in scope.
- **Hidden text is copied out**, including under black boxes → said on the page, which is also a useful warning; owner question 6.
- **The 256 MiB stop** could catch a genuine huge file → over 50,000 dense pages; the sentence says to split first; owner question 10.
- **"No text" is known only after the main button** → as for the other `noSmaller` tools.
- **PDF.js's text of a damaged-at-read file** is never used, as the page refuses it first; Repair PDF is linked.

## Migration Plan

None; a new tool. Rolling back removes the registry entry, the engine and the page text; `txt` in the extension list and `too-much-text` are unused by other tools.

## Open Questions

None that change the specs or tasks under the defaults. Owner questions 3 and 4, if answered the other way, change the build and are to be put to the owner at stage 1 (proposal.md).
