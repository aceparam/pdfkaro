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
- a missing letter visible, never silently dropped: a letter PDF.js cannot name is marked, and a page from which PDF.js may have left text out (a refused character map) says so in its page line;
- no file, with a sentence, when there is no text;
- memory bounded by a budget counted in real bytes as the text arrives, and work bounded by a count that is never given back;
- the same requests for every file.

**Non-Goals:**
- rebuilding reading order from layout (columns, tables);
- reading `/ActualText`, or shipping character maps (both left out by the owner's decisions of 30 Nov 2026, questions 3 and 4; what each would take is recorded under Decision 14);
- OCR; form field values and comments; page choice; other output formats.

## Decisions

### 1. The registry entry (`tool-registry`)

`pdf-to-text`, group `from-pdf`, `runsIn: 'browser'`, `phase: 2`, `accepts: ['application/pdf']`, placed after `pdf-to-images`. One page:

- slug `pdf-to-text`, name "PDF to text", summary "Copy the text of a PDF into a plain text file.";
- title "Convert PDF to text in your browser - PDFkaro" (45 characters);
- description "Copy the text of a PDF into a plain text file. The file stays on your device and is not uploaded." (97 characters);
- heading "Convert PDF to text"; sentence "Copy the text of a PDF into a plain text file. Files stay on your device."

`related`: `pdf-to-jpg`, `pdf-to-png`, `extract-pdf-pages`, `split-pdf`, `ocr-pdf`, `pdf-to-word`. Four are published; the two that are not are left out by `relatedItems` until they are, so the page shows four.

**Widget words:** `pickerLabel` "Choose a PDF file", `addLabel` "Choose another file", `dropHint` "You can also drop a file anywhere on this page, or paste it.", `acceptsName` "a PDF", `actionLabel` "Convert to text and download", `writingLabel` "Writing the text file", `doneHeading` "Your text file is ready", `failedHeading` "The conversion did not finish.", `tooFewFiles` "Choose a PDF file to convert.", `outputSuffix` '' (the extension changes: `report.pdf` gives `report.txt`), `outputExtension` 'txt', `minFiles` 1, `multiple` false, `resultPages` 'none', `memoryAdvice` "Try on a computer, or split the file first and convert the parts.", `outputTooLarge` { problem "This file has too much text to copy", advice "Use Split PDF first, then convert the parts." } (decision 8), `items` 'files', `itemControls` false, `outputs` 'one'.

- `noSmaller`: heading "No text was found in this file."; advice "A scan or a photo of pages holds pictures of words, not text. Text in Chinese, Japanese or Korean in some files cannot be read by this tool either."
- `resultNotes`:
  - "The PDF itself was not changed."
  - "A page that is a scan or a picture has no text to copy, so only its page line is in the file."
  - "Letters in Hindi, Telugu, Arabic and other scripts with joined letters may be missing (each shown as the replacement mark �) or out of order. Check the text before you use it."
  - "A line "Some text on page 3 may be missing" means this tool may not have read all the text on that page, often Chinese, Japanese or Korean." (decision 6; the number in the note is an example, the note is fixed)

**Hub words** for "Convert from PDF" (drafts, under the registry test's limits): title "Convert a PDF to pictures or text - PDFkaro" (43); description "Turn the pages of a PDF into JPG or PNG pictures, or copy out its text, in your browser. The file stays on your device and is not uploaded." (139); sentence "Tools that turn the pages of a PDF into JPG or PNG pictures, or copy out its text." `claimsDevice` stays true; the tool runs in the browser.

Alternatives: putting text under PDF to JPG's entry as a third page (refused: a different engine, different words, different job set); an option for the page marker (refused: no options is plainer).

### 2. `txt` among the output extensions (`tool-page`)

`outputExtensions` becomes `['pdf', 'jpg', 'png', 'txt']`, and `outputType('txt')` is `text/plain;charset=utf-8`. The zip naming check reads the same list, so a zip could name `.txt` parts; no tool does. One list stays the rule (PDF to JPG's stage 2 asked for one). Other tools' names and types are unchanged, checked by the existing format and component tests.

### 3. Reading a page's text, in `thumbnail.ts`

The open document gains:

```
text(page, take: (pieces: TextPiece[]) => void): Promise<{ refused: boolean }>
tidy(): Promise<void>
TextPiece = { str: string; eol: boolean; x: number }
```

- It gets the page through `pageOf` (the same checks), calls `pdfPage.streamTextContent()` with PDF.js's defaults (normalising on, no marked content), and reads the stream chunk by chunk, each `read()` raced by the guard.
- Each chunk's items become `TextPiece`s: `str` (a string, else skipped), `eol` from `hasEOL`, `x` from `transform[4]` (finite, else 0). PDF.js's `dir` is not kept: the engine decides a line's direction from its letters (decision 5), so a field nothing reads is left out (stage 2). Marked-content items have no `str` and are skipped. Nothing else of PDF.js's objects leaves `thumbnail.ts`.
- If `take` throws (the engine's budget), the reader is cancelled (`reader.cancel()`, raced and its error swallowed), so PDF.js stops making pieces, and the error goes on.
- In a `finally`, `pdfPage.cleanup()`.
- **What it returns:** `{ refused }`, true when the document's count of refused helper-data requests (`refused`, which already exists for `measure`) is above zero once the page has been read: from the first refused request on, every later page counts as refused too, as `measure` treats them, because PDF.js keeps a font whose character map was refused and leaves its text out on later pages without asking again. A boolean only; no PDF.js object, file name or request name leaves `thumbnail.ts`. The engine marks those pages (decision 6).
- **`tidy()`** calls the document's `PDFDocumentProxy.cleanup()`, raced by the guard, its error swallowed. PDF.js keeps a document-wide cache of fonts and other shared objects that `pdfPage.cleanup()` does not clear: a crafted file whose pages each have their own font dictionary pointing at one embedded font grew it by about 155 KB a page (4,000 pages, +600 MB, stage 1 security review), while `cleanup()` every 50 pages kept the worker flat at 234 MB. The engine calls `tidy()` between pages, never while a page is read, every `tidyEvery` = 50 pages; `cleanup()` refuses while a page is being drawn, which never happens in this tool. PDF to JPG and PNG and Crop draw through the same open document and likely have the same exposure; left for a follow-up (Left for later).
- `PdfjsModule`'s page type gains `streamTextContent?()`, optional so the tests' stand-ins need not have it; `text` throws "This PDF.js cannot read text." when it is missing.
- No canvas is made; the canvas maker is still asked for by `openDocument`, which is harmless (it is `'always'`, fetching nothing).
- Why here, not in the engine: the safe options, the data factory and the guard exist once, and engines never touch PDF.js's objects. Why streaming, not `getTextContent()`: the budget can stop a page part way, before PDF.js has handed over every piece.

### 4. The engine, `src/engines/tools/pdf-to-text.ts`

```
loads = { read: ['qpdf'], job: ['pdfjs'] }
inspect = inspectPdf

run([file], { passwords }, onProgress, tools):
  doc = openDocument(copy of file, password, tools)
  try:
    out = new TextFile(maxTextBytes)
    refusedOnce = false
    for page 1..total:
      if page > 1 and (page - 1) % documentRunPages === 0:   // a fresh document every 2,000 pages
        await doc.close(); doc = openDocument(copy of file, password, tools)
      onProgress({ stage: 'working', unit: 'page', done: page, total })
      out.startPage(page)
      { refused } = await doc.text(page, (pieces) => out.add(pieces))
      refusedOnce ||= refused
      out.endPage(refusedOnce)
      if page % tidyEvery === 0 and page < total: await doc.tidy()
    return out.hasText ? [out.finish()] : []
  finally:
    await doc.close().catch(() => {})
```

**Runs of 2,000 pages** (added at task 3.3, 30 Nov 2026, after measuring): PDF.js keeps every page it has opened, in its worker (`#pagePromises`) and in the tool worker (`#pageCache`), until the document is destroyed; `cleanup()` does not clear them, and it does clear the page-tree caches, so each later page is found again from the root. On the 120,000-page file the job's Node process passed 1.38 GB by page 70,000 with `tidy()` every 50 pages (heap after a forced collection grows about 2.6 KB a page; with `tidy()` RSS grew about 13 KB a page), so the document is closed and opened again every `documentRunPages` = 2,000 pages (in `text-limits.ts`), as Crop PDF measures in runs of 2,000. PDF.js takes over the bytes it is given, so the first run gets the file itself, and a file of more than 2,000 pages is asked back from PDF.js (`data()`, `PDFDocumentProxy.getData()` raced by the guard) before the first run closes; each later run gets a copy of those bytes and the last run the bytes themselves. A file of 2,000 pages or fewer is never copied (stage 2: the first build copied every file). After each reopen the new document must have the same page count, or the job fails, as Crop PDF checks (stage 2). `tidy()` is skipped on a page that ends a run, as the close that follows lets go of everything anyway. A fresh document has counted no refused request, so the engine carries "refused" forward itself (decision 6: from the first refusal on, every later page). `tidy()` stays: on the 4,000-page shared-font file runs alone peaked at 501 MB in Node, runs with `tidy()` at 283 MB.

`TextFile` and the steps below are plain exported functions and a small class in the engine's file, unit-tested without PDF.js. If a later tool (PDF to Markdown) needs them, they move to a shared file in that tool's change.

### 5. Lines, written as the pieces arrive

The engine holds no strings and no arrays of pieces. Each piece is made ready and written to the output at once; only a few numbers per piece of the open line are kept.

- **Each piece on arrival**, in this order:
  1. **Arabic presentation forms:** runs in U+FB50–U+FDFF and U+FE70–U+FEFF are normalised with NFKC, giving plain Arabic letters (lam-alef as two letters). Not wider: NFKC on the whole text would turn Chinese full-width punctuation ("，", measured on `multilingual.pdf`) into ASCII. Some of these forms grow a lot (U+FDF2–FDF9 and U+FDFC become up to four letters, 8 bytes of UTF-8 from one counted unit), which is why the budget counts the real bytes after this step (decision 8).
  2. **Line ends inside a piece:** CR LF, CR and LF split the piece; each split ends a line, so the file holds no CR.
  3. **Marking:** every `\p{Cc}` character but tab (C0, DEL and C1, U+0000 included), and U+FFFE and U+FFFF, become U+FFFD; unpaired surrogates become U+FFFD (`toWellFormed`); and the direction controls U+202A–U+202E and U+2066–U+2069 and the separators U+2028 and U+2029 become U+FFFD (stage 2 security), so a file cannot reorder or split what an editor shows.
  4. **Counting:** its letters of strong right-to-left scripts (Hebrew, Arabic, Syriac, Thaana, NKo and their presentation forms, U+0590–U+08FF, U+FB1D–U+FDFF, U+FE70–U+FEFF) and of strong left-to-right scripts (every other `\p{L}`) are added to the open line's two counts.
  5. **Writing:** the piece is encoded with `TextEncoder.encodeInto` straight into the output buffer (decision 8) after the open line's bytes, and the open line records the piece's start in the buffer and its `x` in two growable typed arrays (a `Uint32Array` and a `Float64Array`, their capacity counted).
- **A line** is the pieces up to and including one with `eol`; the pieces left at a page's end are its last line. Pieces are joined with nothing between them (PDF.js already gives the spaces it finds).
- **When a line ends:**
  - **Right to left:** when its right-to-left letters outnumber its left-to-right ones, its pieces are put in order from the largest `x` to the smallest (ties keep their order) by sorting the recorded starts and copying the line's bytes through one scratch buffer the size of the line (at most the held-line cap, counted), back into the same place. PDF.js has already put each piece's own letters in reading order. This mends the common case (a line of Arabic or Hebrew, with numbers or a Latin word inside); a line mixing both directions in equal measure keeps PDF.js's order. It is a heuristic, named in the page text ("may be out of order").
  - **Tidying:** spaces and tabs at the line's end are removed by moving the write position back; a line that is then empty is kept only if the line before it was not empty and it is not at the page's start; an empty line at the page's end is removed when the page ends. Inside a page, no more than one empty line follows another.
  - The line's records are cleared (the typed arrays keep their capacity).
- **The held-line cap:** an open line keeps records for at most 65,536 pieces or 1 MiB of its bytes. Past either, the line stops recording: what it has is left in PDF.js's order, the rest of the line is written straight on, and the line is never reordered. This bounds the sort and the scratch buffer. A real line of text never comes near it; a crafted line of millions of pieces does (task 3.3).

Alternative considered for order: sorting each line's pieces by `x` always (refused: it reorders vertical text, overlapping pieces and superscripts in left-to-right lines, where PDF.js's order is already right). Alternative for holding: keeping each line's pieces as strings until it ends (refused at stage 1: a held piece costs about 82 bytes and a line array about 198, far above the old 32-byte charge, so the budget did not bound memory).

### 6. The file's layout

```
--- Page 1 ---
<page 1's lines>

--- Page 2 ---

--- Page 3 ---
<page 3's lines>
```

UTF-8, no byte order mark, LF, ending with one LF. The page line is written for every page, also a page with no text, so a visitor can match text to pages (owner question 1). It is English digits and hyphens, whatever the file's language.

**A page that may have lost text.** When `text` returns `refused` (decision 3), the page's text is followed by a line `--- Some text on page 3 may be missing ---` (an empty line before it when the page has text). It goes at the end, not in the page line, because the page line is written before the page is read; from the first refusal on every later page gets it, as PDF.js may leave out the same font's text there without asking again. So a file of English with a Chinese passage in a font whose character map is not shipped keeps its English and says where text may be missing, instead of dropping the Chinese silently. A file whose only text is in such fonts still gives no file and the no-text advice (decision 7); the marking line does not count as text.

### 7. No text found

`hasText` is true once any line holds a character that is not white space (`\S` after marking, so U+FFFD counts: a page of unnamed letters is text, marked). Page lines and the "may be missing" line (decision 6) do not count. With none, the engine gives no file and the page shows the `noSmaller` words. Found only after the main button, as for the other tools with `noSmaller` (owner question 9). Reading text at read time would mean PDF.js reading the whole file before the main button, every time; refused.

### 8. The budget, the work count and memory

- **Written once:** `maxTextBytes` = 256 MiB and `maxTextWork` (below) in `src/widget/text-limits.ts`, a plain file of numbers read by the engine and the tests, as `zip-limits.ts` is for zips.
- **The output budget** counts what the engine really holds, never an estimate: the output buffer's capacity, the open line's typed arrays' capacity and the scratch buffer when one is made. The output buffer grows by doubling, never past `maxTextBytes`; a growth that would pass it stops the job. Every piece is counted after decision 5's steps, by its real UTF-8 length, so NFKC growth and U+FFFD marking (3 bytes for a 1-byte control) are counted as written. Each page is charged its page line and a fixed `pageCost` (64 bytes) when it starts.
- **The work count** is never given back: each piece adds its UTF-8 length plus `pieceWork` (16), and each chunk PDF.js hands over adds `chunkWork` (256, stage 2 security: a fan-out of forms gives one chunk per form drawn, so forms 9 deep and 8 wide drawing one letter each would otherwise run about 80 minutes before the limit), however much of it tidying later removes. Past `maxTextWork` the job stops. This stops files that make PDF.js hand over endless spaces or empty lines, which the output budget alone would never see (stage 1 security review). `maxTextWork` starts at 1 GiB of these units and is set in task 3.3 from the largest ordinary files measured (`pages-500.pdf`, the 120,000-page file, the 100 MB file, a dense real text file) with at least four times their highest count as margin; the time a whitespace bomb takes to reach it is recorded.
- **Stopping:** past either limit, `add` throws `OutputTooLarge` (a named error), `text` cancels PDF.js's stream, and the worker sends the failure kind `output-too-large` with `limit` (`maxTextBytes`, a whole number of bytes, the only number sent; allowed on the `failed` message for that kind only, as `page` is for `page-too-large`). The page builds the sentence from the tool's `outputTooLarge` words and the limit: "This file has too much text to copy, more than the 256 MB this tool makes at once. Use Split PDF first, then convert the parts." The work stop sends no `limit` and uses the same words without the number: "This file has too much text to copy at once. Use Split PDF first, then convert the parts.", since it may stop well before 256 MB is held (stage 1 UX). Before any copy is made, each piece's `str.length` (UTF-8 is at least one byte a unit) is checked against the room left in the budget and in the work count, so a piece too big to fit is refused before it is copied (stage 1 security).
- **Failure kind:** `output-too-large` joins `FailureKind`, `isFromWorker`'s guard and `failures.ts`, with a neutral template, `outputTooLargeSentence(limit, words)`: "<problem>, more than the <size> this tool makes at once. <advice>". With no words (never expected; the registry test requires them from every tool whose engine can raise it) it reads "The new file would be too large, more than the <size> this tool makes at once. Try a smaller file." `too-many-pictures` and `output-limit` are left as they are.
- **Finishing:** at the end, when the buffer's capacity is larger than what is written, the written part is copied once into an exactly sized buffer and the growable one is let go, so the worker hands it over with `ownBuffers` (a transfer, no further copy).
- **Peak memory, stated plainly:**
  - tool worker: the output buffer, at most 256 MiB, and twice that for a moment, either while it grows (at most 128 + 256 MiB) or during the final exact copy (at most 256 + 256 MiB); the open line's records (at most 65,536 × 12 bytes) and scratch (at most 1 MiB); its own copy of the file only until PDF.js takes it over, and, for a file of more than 2,000 pages only, the bytes asked back from PDF.js for the later runs, with the copy handed to each of them; and PDF.js's main-thread objects;
  - PDF.js's worker: its own copy of the file, its parsed objects and font cache (kept flat by `tidy()`, decision 3), and the pieces it has made but not yet handed over;
  - the page: the file it holds while listed, the transferred text (up to 256 MiB) and the download's `Blob` made from it (up to 256 MiB more).
  So the worst case across the page and both workers is about 1 GiB of text copies plus three copies of the file plus PDF.js's own memory, for a file that reaches the limit. Task 3.3 measures it at the real 256 MiB, for one huge line and for many pages, in Node (tool worker and PDF.js) and in Chromium (both workers and the page), and records the peaks against the ceilings earlier tools were measured against (1.19 GB in Node). An ordinary file is far below it: `pages-500.pdf` gives under 20 KB.
- **Why 256 MiB:** a dense page of text is about 3 to 5 KB, so 256 MiB is over 50,000 dense pages, more than the 120,000-page test file holds. It is a limit on what one job makes, not on the file picked, read as within "There is no fixed size limit", as PDF to JPG's 1 GB stop is. An owner question (10).

### 9. Which text, and what PDF.js does with it

- All text in the page's drawing, as PDF.js reads it: text drawn invisibly (render mode 3, as in a scan made searchable), white text, text under shapes, text clipped away, text under redaction marks not yet applied, and text in layers that are switched off (hidden). Task 3.2 measures each with a crafted file and records it in the fixtures README; the page text says it.
- **Mostly not text outside the crop box** (corrected at task 3.2 and again at stage 2, 30 Nov 2026; this list first said it was included): PDF.js 6.5.438's text reader skips most letters whose place falls outside the page's shown box (its crop box within its media box; `compareWithLastPosition` in its worker), so most of the text an earlier Crop PDF cut off does not come out here. Not all: zero-width combining marks (`\p{Mn}`: Devanagari vowel signs and virama, Arabic harakat) skip that check, and the check uses a glyph's unscaled width, so letters at or across the edge can come out too (stage 2 privacy review, reproduced). Text clipped away inside the box does come out. The page text and the Privacy draft say text outside is usually left out, name what can still come out, and say a crop does not remove text; unit tests on crafted pages record both outcomes, so a PDF.js update that changes either fails a test.
- Annotations are not read: no `getAnnotations`, so field values, comments, link addresses and attachments stay out.
- The copy restriction in a file's permissions is not applied, as no tool applies restrictions. The page text says so plainly ("This tool copies the text even from a file that is set to forbid copying.") and then asks visitors to copy only what they are allowed to (owner question 8).
- **Passwords:** read at pick time by `inspectPdf` (qpdf), which asks for one; PDF.js opens the file with the same one in the job, as PDF to JPG does. A wrong password fails the job with the engine sentence, which cannot happen through the page.
- **Damage:** a file qpdf cannot read is damaged at the pick and never reaches the job, with the Repair PDF link, as every PDF tool. PDF.js alone would read `damaged-xref.pdf`; the page never sends it.

### 10. "Definition of done" for a text file

`qpdf --check` and the four PDF readers do not apply. In their place:
- the unit tests decode every output as UTF-8 with `fatal: true`, check no byte order mark, no CR, no control character but LF and tab, and the page lines;
- the end-to-end test checks the download's type and bytes;
- by hand (issue #7): the file opened in Notepad (Windows), TextEdit (macOS), and the files apps of Android and iOS, and the multilingual file's text read by a reader of each script.

"Leaves alone what it was not asked to change": the PDF is only read. "Correct result for every file": every fixture is run and its text recorded; for the multilingual file the result is correct for Chinese and English and marked as incomplete for the other three scripts, with the notes saying why (the owner's decision on question 4 counts this as the clear message).

### 11. The page text, `src/content/tools/pdf-to-text.md`

250 to 500 words, a draft: how to (choose, convert, download, open the file); questions:
- "Why was no text found?" (a scan or photo of pages holds pictures of words, not text; OCR is a separate job);
- "Why is some text missing or out of order?" (one answer for three cases: letters in scripts with joined letters, such as Hindi, Telugu and Arabic, may be missing, each shown as the replacement mark �; right-to-left lines and columns or tables come out in the order the file stores them; Chinese, Japanese or Korean text in some files cannot be read, and a line under such a page says so);
- "Will it copy text I cannot see?" (yes: invisible, white or covered text, text under redaction marks not yet applied, and text in hidden layers; text placed outside the part of the page that shows, such as text an earlier crop hid, is usually left out, but accent and vowel marks and letters at the edge can still come out: a crop does not remove text). The black-box warning is its own sentence: "A black box drawn over text does not remove it, and neither does a redaction mark that has not been applied: this tool copies that text out.";
- "Does it copy form fields and comments?" (no);
- "Can I convert only some pages?" (Extract pages first);
- "Is my file uploaded?" (no; the page forgets it).
Then, plainly: "This tool copies the text even from a file that is set to forbid copying. Copy only text you are allowed to." Once OCR PDF is published, the "no text" answer and advice should point to it (Left for later).

**The Privacy draft** gains a short paragraph under browser tools, each sentence tied to code and a test as the draft's other sentences are (`add-privacy-draft` decision 4):
- PDF to text makes the text file in the page and its workers; the file and its text are never sent.
- The text file holds all the text in the pages' drawing, including text that is invisible, white, covered, under redaction marks not yet applied, and in hidden layers. Text placed outside the part of a page that shows (such as text an earlier crop hid) is usually left out, but accent and vowel marks and letters at the edge can still come out.
- It holds no form field values, comments, title, author, bookmarks or attachments; only a line for each page (and a line where text may be missing) is added.
- A file's setting that forbids copying text is not followed.
The existing sentence "To read a PDF and draw its pages, the tool's worker starts a second worker…" becomes "To read a PDF, draw its pages or read its text, …". `tests/unit/privacy-page.test.ts` gains guards: the paragraph is there while `pdf-to-text` is published, names each of the hidden kinds above, and says the copying setting is not followed.

### 12. Late loading, requests and page weight

- `loads = { read: ['qpdf'], job: ['pdfjs'] }`; thumbnails are PDF.js's (no `thumbnails` key).
- After a pick: the worker, the workspace chunk, qpdf and its WebAssembly, `inspect`, the engine (`pdf-to-text-*.js`), PDF.js, its worker, its data and the thumbnail step, the same for every file.
- After the main button, in a fresh worker: the engine, PDF.js, its worker, its data and the thumbnail step. No qpdf, `fflate` or pdf-lib. A job that gives a file, no file, or fails asks for the same.
- `check-worker.mjs` gains the engine's sentence checks, and `page-weight.mjs` the page; the engine is expected under 3 KB by gzip; the page's weight before a pick changes only by its island props, about the same as PDF to JPG's (80 KB).
- WebAssembly: qpdf's at the pick, as every PDF tool; none in the job.

### 13. Threats

- **Hostile PDFs.** qpdf reads them at the pick; PDF.js reads them in the job with the safe options in its own nested worker, which ends with the tool worker after every job. PDF.js parses fonts and embedded character maps to name letters, as it does to draw thumbnails.
- **Text bombs.** A tiny file can draw the same text millions of times (a form drawn over and over). The output budget counts every piece in real bytes as it is written and stops at 256 MiB, cancelling PDF.js's stream; a line of millions of pieces is written as it arrives and stops recording at the held-line cap (decision 5). Presentation forms that grow under NFKC (U+FDF2–FDF9, U+FDFC) are counted after growing.
- **Whitespace and empty-line bombs.** Pieces that tidying removes still add to the work count, which is never given back (decision 8).
- **Font-cache growth.** A file whose every page has its own font dictionary pointing at one embedded font grows PDF.js's document cache; `tidy()` every 50 pages keeps it flat (decision 3).
- **Heavy fonts and fan-out.** A heavy Type 3 font and a form drawn by many forms on one page are run in task 3.3 with their time recorded; PDF.js's own cost there is the same as for thumbnails.
- Task 3.3 measures time and peak memory to each stop on crafted files.
- **Drawing bombs with no text** (huge content streams, decode bombs): PDF.js still parses the drawing, as for thumbnails and PDF to JPG; its worker may run out of memory, which the guard turns into a failure, and Cancel ends the worker. Not new to this tool.
- **The text in the result.** The text is never put into the page: only its size is shown, and the download is a `blob:` address of type text/plain. Control characters (`\p{Cc}` but tab, DEL included) are marked, so a terminal that prints the file is not sent escape sequences.
- **Hostile file names.** Cleaned by `stem`, as every tool.
- **The console.** `verbosity: 0`; errors leave the worker only as a failure kind, never with a message holding text.
- **Passwords.** In memory only, as for PDF to JPG; forgotten when the job ends with a file or no file (`forgetInputPasswords`).

### 14. What the two owner alternatives would have taken (questions 3 and 4)

Recorded for a later change; the owner chose (a) for both on 30 Nov 2026, so neither is built here.

- **Character maps for this page (3b).** PDF.js's 168 `.bcmap` files bundled as one script, `src/workers/pdfjs-cmaps.ts` (as `pdfjs-data.ts` is), a new `LibraryName` `'pdfjsCmaps'` in this engine's job set only, a `tools` key read by the data factory for `cMapUrl` requests when given, and a `LICENSES.md` line (Adobe's BSD-style licence, in `pdfjs-dist`). About 0.86 MB by gzip on every job of this tool, never on another page; thumbnails keep the fixed set. Requests stay chosen by the tool. Measured: `chinese-unembedded.pdf` then reads exactly.
- **`/ActualText` (4b).** For each page, our content reader (`content.ts`) would list the marked-content spans in the order PDF.js runs them (the page's streams, then forms where they are drawn), each with its `/ActualText` if any, and PDF.js would be asked for its marked-content markers; when the counts agree, the pieces inside a span with `/ActualText` are replaced by its text; when they do not, the page keeps PDF.js's text. It reads streams and named property lists through qpdf in the job (a qpdf instance and a raw-stream budget), so it is a change of its own with its own security review.

## Risks / Trade-offs

- **Scripts with joined letters come out incomplete** on files that need `/ActualText` → marked with U+FFFD, a fixed result note and the page text; the owner's decision on question 4.
- **Chinese, Japanese or Korean in a font that needs a character map PDF.js is not given (embedded or not) gives no text** → a file with only such text gives no file with the no-text advice; a file with other text too keeps it and marks each page from the first refused map on (decision 6); the page text says so; the owner's decision on question 3.
- **The "may be missing" line can mark pages that lost nothing**, since every page after the first refusal is marked → chosen over missing a page that did lose text.
- **The right-to-left rule is a heuristic** → only lines mostly right to left are reordered; the unit tests cover Arabic, Arabic with digits and a Latin word, and mixed lines; the page says text may be out of order.
- **Columns and tables come out in the file's order** → said on the page; reading-order rebuilding is not in scope.
- **Hidden text is copied out**, including under black boxes → said on the page, which is also a useful warning; owner question 6.
- **The 256 MiB stop** could catch a genuine huge file → over 50,000 dense pages; the sentence says to split first; owner question 10.
- **"No text" is known only after the main button** → as for the other `noSmaller` tools.
- **PDF.js's text of a damaged-at-read file** is never used, as the page refuses it first; Repair PDF is linked.

## As built (30 Nov 2026)

What the build changed or found against the decisions above. Every measurement is in the fixtures README, "PDF to text".

1. **Text outside the crop box is usually left out** (decision 9 corrected, twice): PDF.js skips most letters placed outside the page's shown box, but not combining marks or letters at or across the edge (stage 2). The page text, the Privacy draft and the spec say so; crafted-file tests record both.
2. **Cancelling PDF.js's text stream needs an Error** (decision 3): PDF.js's `cancel` asserts its reason is an `Error` before it marks the stream closed and tells its worker. `text` first cancelled with no reason, so the worker went on making pieces and later closed a stream already closed, an unhandled rejection; a real budget stop never reached PDF.js. Fixed with a failing test first.
3. **Presentation forms can grow far more than four letters** (decision 5): U+FDFA becomes 18 letters, 33 bytes of UTF-8. The pre-copy check counts each form's real growth (`leastBytes`), not a byte a unit, so a piece cannot grow past the budget before it is counted.
4. **Runs of 2,000 pages** (decision 4, task 2.3): see "Runs of 2,000 pages" above. Measured again over the whole 120,000-page file at 4075950, alone: no file (it has no text), 2,137.8 s (about 36 minutes), Node peak 1.077 GB, under the 1.19 GB ceiling and close to it; RSS every 10,000 pages stayed between 0.59 and 0.85 GB. Each 10,000 pages took longer as the job went on (138 s to 227 s). Owner question: about 36 minutes for 120,000 pages.
5. **The open line's records are 12 bytes a piece** as decision 8 states; the sort order is made only when a line is put in order, and counted then.
6. **`pageCost`** is charged to the work count with the page line's bytes, since the output budget counts only real capacity.
7. **Whitespace bombs through PDF.js:** PDF.js 6.5.438 drops whitespace-only pieces and lines and gives a space only between letters, so the endless-spaces and empty-line cases are tested through a stand-in PDF.js on the real `text` path; the nearest real case (a letter and a gap) is stopped by the work count through the real PDF.js.
8. **`maxTextWork` stays 1 GiB**, about 35 times the largest ordinary count measured (the dense 124 MB vector file, 30.1 million).
9. **Peak memory** at the real 256 MiB: Node 0.48 GB (stopped) and 0.67 GB (a 250 MB file given, with the exact copy); Chromium +0.39 GB and +0.50 GB. All under the 1.19 GB ceiling, so `maxTextBytes` stays 256 MiB (Open Questions). The tool worker holds one more copy of the file than decision 8 first listed, and only for a file of more than 2,000 pages (the bytes asked back for the later runs, "Runs of 2,000 pages").
10. **Built sizes** (after stage 2 round 1): `pdf-to-text-*.js` 2,715 B by gzip; `thumbnail-*.js` 2,906 → 3,233 B (+327 B, fetched after every pick on every PDF tool page); `/pdf-to-text` 79.8 KB; most fetched after a pick 2,073.1 → 2,076.3 KB (45 files).
11. **The page text** quotes the page line in curly quotes with no-break spaces, as the result note does (stage 2 UX; the first build used code, which no other page has). Its hyphens are written `&#45;`: Astro 7's Markdown processor turns `---` in text into an em dash, even beside `&nbsp;` or inside inline HTML, and its smart punctuation is only on or off (switching it off changed 14 other pages' quotes). Entities are not touched; every other built page is byte for byte as before.

**Stage 2, round 1 (30 Nov 2026).** Besides items 1, 4 and 11 above and the decisions updated in place (`chunkWork`, direction controls, runs without a copy for short files and with a page-count check, no `rtl`):
12. Fan-out forms 9 deep and 8 wide, one letter each, now stop by the work count in 299 s at 0.32 GB in Node (about 80 minutes before; recorded in the fixtures README). The dense 124 MB file's work count after `chunkWork`: 64,622,745 (was 30,134,937); `maxTextWork` stays 1 GiB, about 16 times it, and over four times every ordinary count.
13. The whole 120,000-page file through the real engine at 4075950, alone on the machine: 2,137.8 s, Node peak 1.077 GB; RSS every 10,000 pages 0.82, 0.63, 0.65, 0.67, 0.85, 0.64, 0.78, 0.67, 0.62, 0.59 and 0.78 GB (item 4).
14. Tests: the hostile "line cap" test now checks the line is left in PDF.js's order past the cap; the end-to-end Cancel test cancels a job that takes about two minutes, on a progress line, so it does not depend on timing; a crafted file's `/Author` and XMP creator, and `flatten-kinds.pdf`'s comment and author markers, are checked absent from the text.

## Migration Plan

None; a new tool. Rolling back removes the registry entry, the engine and the page text; `txt` in the extension list, `output-too-large`, `text-limits.ts` and `tidy()` are unused by other tools.

## Left for later

- **PDF to JPG and PNG and Crop PDF** draw many pages through the same open document and likely meet the same font-cache growth (decision 3); a follow-up change should measure them and call `tidy()` there too. PDF to JPG and PNG also need runs of 2,000 pages, as PDF.js keeps every page read (decision 4); with a third caller, `documentRunPages` and a page iterator that reopens move into `thumbnail.ts`.
- **`OutputTooLarge`** moves from `text-limits.ts` to a neutral file when a second tool raises it; `too-many-pictures` could one day fold into `output-too-large` with PDF to JPG's words and limit.
- **`failureSentence`** has five positional parameters after `kind`; the next change that adds one turns them into an options object.
- **`isEvalSupported: false`** in `safeOptions` (PDF.js's function compiler), its own small change with its own tests.
- **The Download button wraps "Down/load"** at 200% text on 360 px; a site-wide `overflow-wrap` rule in `site.css`, its own change.
- **OCR PDF:** once it is published, the no-text advice and the "Why was no text found?" answer should point to it.
- **`/ActualText` and character maps:** decision 14, if the owner later wants them.

## Open Questions

- **If the measured peak passes the ceiling.** If task 3.3 shows the 256 MiB worst case above the 1.19 GB Node ceiling, `maxTextBytes` in `src/widget/text-limits.ts` is lowered until it fits, the sentence's figure follows it, and the new figure is put to the owner under question 10. Also at 3.3: if the tool worker holds no copy of the file once it is handed to PDF.js, decision 8's memory list is corrected.

None that change the specs or tasks. Owner questions 3 and 4 were put to the owner at stage 1 and answered on 30 Nov 2026: (a) for both (question 3 re-asked with the corrected wording, any font that needs a character map PDF.js is not given, embedded or not, with the same answer). The remaining questions (proposal.md) have defaults and wait for the pull request.
