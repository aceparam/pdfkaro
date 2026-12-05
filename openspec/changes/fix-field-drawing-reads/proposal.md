# Proposal

## Why

This is a fix to two shipped tools, Fill a form (`/fill-pdf-form`, Phase 2, "Edit and sign"; `CLAUDE.md` entries 43 and 45) and Flatten PDF (`/flatten-pdf`, Phase 2, "Make smaller and fix"; entries 35, 44 and 49). It is not a new tool and takes no catalogue position. It is the owner's next item after `fix-flatten-font-lookup` (entry 49): "Fill a form and Flatten PDF unpacking field drawings with our own capped code" (`CLAUDE.md`: Owner decisions, "What the thumbnail cap reaches, and the order after it", 2 Dec 2026, "`fix-field-drawing-reads` … waits until after it"; entries 43, 45 and 49 record what waits for it).

Two gaps are recorded for it, and both were measured again for this proposal with the qpdf the browser uses (Node, design "Measurements"):

1. **qpdf unpacks a field drawing whole, in its own memory, before any cap can stop it.** Fill a form reads the drawings it may redraw (`readDrawings`) and Flatten PDF measures the drawings qpdf will redraw (`measureDrawings`), each in one qpdf call that writes them decoded into a capped JSON file. qpdf decodes each stream into one buffer first, so the cap only refuses what qpdf has already made. On a one-page form whose field drawing unpacks to 1 GiB (a 1 MB file, `drawingBomb` in `tests/e2e/fill-files.ts`), Fill a form's read takes 1.9 s at a 1.16 GB peak and its job 3.4 s at 1.24 GB; Flatten PDF's read 1.8 s at 1.16 GB when the form asks for its fields to be drawn. Writing the data to a capped file instead (`--json-stream-data=file`) does not help: qpdf still peaks at 1.16 GB and fails with `std::bad_alloc`. Asking qpdf for the raw data and unpacking it with the site's own capped decoder stops at the 32 MiB text work: 53 ms at 148 MB. This is `add-fill-pdf-form` owner question O1d ("accept for now"), whose PDF.js half the thumbnail cap removed (entry 48); `SPEC.md` "Privacy, limits and security" and both tools' "Bounded work on hostile files" ask for work in proportion to the file.
2. **qpdf copies a shared font list once per box it draws in Fill a form, and nothing counts it.** When qpdf draws a changed box whose font is found only in the form's own font list (`/AcroForm /DR`), it makes the drawing's font list local to that box: an indirect `/Font` is copied whole (deep, qpdf 12.2's `shallowCopy()`), once per box. Measured: 1,000 changed boxes over one shared 30,000-entry `/Font` (a 0.76 MB form) run 14.9 s and 1.39 GB, then the output limit; 2,000 boxes over 100,000 entries (2.1 MB) run 32 s and 2.24 GB, then qpdf exit 2. The same file with the field font in the shared list (no copy) takes 1.4 s and 217 MB. This is entry 45's "about 1.75 GB from a 1.6 MB crafted form" (`add-form-box-drawing` owner question 7, "accept until `fix-field-drawing-reads`") and entry 49's "Fill a form's own copy exposure". Flatten PDF already counts this copy (step 3b, `limits.drawingCopies`, entry 49).

It refines `SPEC.md` "Privacy, limits and security" (browser tools; no fixed size limit, so work must be bounded against hostile files), "Definition of done" (each tool gives a correct result or a clear message on every file) and "Rules for the code" 2 to 4 (pure engines in the worker, libraries loaded after a pick).

## What Changes

- **Field drawings are read raw and unpacked by our own decoder, in both tools.** `readDrawings` and `measureDrawings` in `src/engines/fields.ts` keep their one fresh qpdf per call and one call naming every drawing, but ask qpdf for the raw data (`--decode-level=none`) into a JSON file capped as today. Each drawing is then unpacked by the shared strict decoder (`decodeContent`), every byte counted against the 32 MiB text work, so a bomb stops at the budget. qpdf never unpacks a field drawing that our plan has not already measured. The qpdf instance count, at read time and in the job, is unchanged for both tools.
- **The decoder moves into its own file first, with no change in behaviour.** `decodeContent`, `decodesContent` and its steps move from `src/engines/content.ts` into a new `src/engines/decode.ts`. This is a pure move in its own pull request (task 0.1), as entries 27, 29, 33, 36 and 41 did. `fields.ts` imports `decode.ts`, never `content.ts`, so Flatten PDF still fetches no tokenizer.
- **Each drawing is judged by itself.** On today's code, one drawing qpdf fails to unpack (exit 2) makes the whole call fail, so every field with a drawing is left in Fill a form. After this change only that field is left, and Flatten PDF still turns the file away. A drawing the strict decoder does not take is treated as qpdf treats a drawing it cannot unpack: the field is left in Fill a form, and Flatten PDF turns the file away. The measured shapes are a Flate stream that ends early (qpdf keeps part of it, with a warning), an `/F` key, and raw deflate with no header. Each is a crafted or damaged file; no fixture or real form has one (decision 3).
- **Fill a form counts qpdf's copies before qpdf draws.** Flatten PDF's copy weigher (`weightOf`, step 3b) and its charge for drawing with a `/DR` font move into `fields.ts` with no change in behaviour. For each changed box qpdf draws whose font comes only from `/AcroForm /DR`, Fill a form charges the copies qpdf makes (the drawing's indirect `/Resources`, and its `/Font` when indirect) against a new bound, `limits.drawingCopies`. The bound starts at Flatten's 80,000 units with the same 5-unit allowance per box, and the build sets it by measurement. Past it the job stops before writing, with the shared output-limit sentence, as the text work does today. On every fixture and the five real forms the count is 0 (measured).
- **Both tools load `fflate` for reading and for the job.** It is the site's own copy, already shipped. On `/fill-pdf-form` and `/flatten-pdf` every pick now also fetches `fflate-*.js` (6,283 B gzip) and `zlib-*.js` (2,217 B). Flatten PDF also fetches the new `decode-*.js` (about 3 KB, measured at build). Pages that already fetch `content-*.js` (Grayscale PDF, Repair PDF, Fill a form) fetch `decode-*.js` beside a smaller `content-*.js`. The requests still depend on the tool only.
- **Nothing on the page changes.** There are no new words, notices, failure kinds or options. Fields left and files turned away hear the existing sentences.

Out of scope, each with its reason:

- Fill a form skipping direct widget dictionaries in `/Annots` (entry 43): this is a gap in what Fill a form lists, not in how drawings are read. It would change which fields are listed, so it needs its own change.
- `insetOf` ignoring an indirect `/BS` or `/W` (entry 45): this is layout, and fixing it changes where a drawn answer sits. The current fallback is the safe direction.
- Fill a form's own shallow copy in `resourcesFor` before `copyCost` counts it (entry 45): it is Fill's own copy, not qpdf's. It is bounded, because only a few copies happen before `copyCost` throws. It changes no output, and it is recorded unchanged.
- qpdf's `--check` reading page drawings (entry 34, every writing tool): measured, it does not unpack a field drawing (34 ms on the 1 GiB bomb), so it is not this change's subject.
- The cases K, M and N font gap and the two character rules (entry 49).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `fill-pdf-form`: "Bounded work on hostile files" gains scenarios for a field drawing that unpacks to a bomb (unpacked by our own decoder, never by qpdf), for damaged drawings judged one by one, and for qpdf's copies of a shared font list. "Which requests can differ" names `fflate` in the read and job sets.
- `flatten-pdf`: "Bounded work on hostile files" changes the bomb scenario to our own decoder. "Which requests can differ" names `fflate` in the read and job sets.
- `tool-engines`: a new requirement that form field drawings are read raw and unpacked by the shared decoder within the caller's budget, never by qpdf, and that the form rules never bring the tokenizer.

## Impact

- Code: `src/engines/decode.ts` (new, moved from `content.ts`, which re-exports it); `src/engines/fields.ts` (`readDrawings` and `measureDrawings` read raw and decode; the copy weigher and the `/DR` drawing charge moved in from `flatten-pdf.ts`; a private `need` for `fflate`, following the pattern of the other files); `src/engines/tools/fill-pdf-form.ts` (loads, `readPages(…, { numbers: true })`, `fromDr` kept per widget, the copy count and `limits.drawingCopies`); `src/engines/tools/flatten-pdf.ts` (loads, the weigher imported); `scripts/check-worker.mjs` (the `fields.ts` rule also allows `decode.ts`; `decode.ts` imports no tokenizer).
- Tests: failing-first tests in `tests/unit/fields.test.ts`, `fill-pdf-form.test.ts` and `flatten-stage2.test.ts`; every fixture and the five real forms byte for byte in both tools, with `Date.now` fixed; the e2e forbidden lists and `uniform-requests.spec.ts` tables; `engine-loads` shards.
- Where the file is processed: in the browser, in the tool worker, as now. No network request carries file contents, file names or passwords. The only new requests are the site's own `fflate`, `zlib` and `decode` files, which depend on the tool, not the file.
- Page budget: unchanged before a pick. WebAssembly is still fetched at the pick, as now.
- Dependencies: none added. `fflate` 0.8.3 is already shipped; its `LICENSES.md` line is updated to name this use (it now says it is fetched only by tools that can give several files, and by the picture tools).

## Open decisions and owner questions touched

- `add-fill-pdf-form` **O1d** (a 1 GiB drawing bomb, "accept for now"): this change removes qpdf's part (1.16 GB down to about 0.19 GB in Node, measured on a prototype).
- `add-form-box-drawing` **question 7** (qpdf's drawing cost over a large shared font list, "accept until `fix-field-drawing-reads`"): closed by the copy count.
- `add-fill-pdf-form` **question 9** and `add-flatten-pdf` **question 10** (qpdf instance counts and the request differences): unchanged; one qpdf per drawing read, as now.

New questions for the owner, each with the default this plan builds to (none blocks stage 1):

1. **Damaged drawings judged one by one.** A Flate drawing that ends early, which qpdf partly unpacks with a warning, is now left in Fill a form (it was filled from the part qpdf read) and turned away by Flatten PDF (it was flattened). A drawing with an `/F` key gets the same. One drawing qpdf could not unpack at all no longer leaves every other field in Fill a form. *Default: accept; it affects crafted or damaged files only.*
2. **Where Fill a form's copy bound stops.** The default is in the job, counted on the answers given, with the shared output-limit sentence, as the text work does today. The other option is to turn the form away when it is read, judged as if every field were changed. That could turn away a form where the visitor changes only a few fields. *Default: in the job.*
3. **More fetched after a pick, and time on very many drawings.** `fflate` and `zlib` on both pages (about 8.5 KB) and `decode` on Flatten PDF (about 3 KB). A new built file, `decode-*.js`, is also fetched by Grayscale PDF and Repair PDF. Measuring 80,000 field drawings in Flatten PDF takes about 6.8 s instead of 4.4 s, because each is unpacked in the worker. *Default: accept.*
