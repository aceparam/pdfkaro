# Proposal

## Why

Sign PDF reads its signature picture with the picture option's reader (`pictureOutcome`), which inflates a PNG's whole image data to check it against its header, with no limit on what the header may claim, and in the job pdf-lib then decodes every pixel. A small crafted PNG therefore holds the reading worker for tens of seconds, and a slightly larger honest-looking one makes the job take gigabytes. Measured in Node against today's code (design.md, "The threat, measured"):

- `bomb.png` (10.5 MB; header 65,535 × 65,535, 16-bit RGBA; about 10 GB of packed zeros) is read for **24.3 s** and answered **ready** (4.29 billion pixels). Signing with it runs the same check again, then pdf-lib decodes it: the job passed **13.9 GB** and was killed by the system (out of memory) about a minute after it started.
- A 1.6 MB PNG of 20,000 × 20,000 RGBA zeros is read in 3.9 s and answered ready; the job **succeeds in 32.7 s with a 4.76 GB peak** (Node maxRSS). A phone tab dies long before that.
- A 0.56 MB PNG of 12,000 × 12,000 RGBA (576 MB of picture data) gives a file after 12.1 s at a 1.82 GB peak.

Counting only the unpacked data, as Edit PDF's item pictures do (`pictureWork` in `src/engines/item-pictures.ts`, `add-placement-pictures`), is not enough for pdf-lib: its PNG reader (`PngEmbedder` → `PNG` in `@cantoo/pdf-lib` 2.11.1, `cjs/utils/png.js`) keeps the unpacked data and also makes an RGBA copy (4 bytes a pixel) and a split colour and alpha copy (4 bytes a pixel) at the same time, whatever the bit depth. So a 1-bit 30,000 × 30,000 PNG of zeros (about 109 KB, 112 MB of data, within 512 MiB by data alone) asks pdf-lib for about 7.3 GB.

The owner chose on 7 Dec 2026 ("Yes, next change") to give Sign PDF's picture the item pictures' 512 MiB budget, on 8 Dec 2026 ("Count pixels, 512 MB") to charge a signature PNG for pdf-lib's per-pixel copies too, and on 9 Dec 2026 ("Count the sum") to charge its unpacked data plus 8 bytes a pixel. This is that change.

## What Changes

- **The work is counted before anything is unpacked, when the picture is read.** Sign PDF's `inspectPicture` counts the picture's work from its header first, against the same 512 MiB (`pictureWorkLimit` in `src/widget/item-limits.ts`): for a PNG, its unpacked data as `pictureWork` counts it (after the header and packed-data checks) **plus 8 bytes a pixel** for pdf-lib's RGBA and split copies, which it holds beside the unpacked data (design decision 2: the sum, the owner's 9 Dec 2026 "Count the sum"); a JPG counts 0 (pdf-lib copies JPG data as it is and never decodes it). Over the budget answers `over-budget` with that charge, the outcome item pictures already use; a header the counter cannot count answers `damaged`; anything else is read exactly as today. Nothing is inflated for a picture that is refused. A PNG with a second IHDR chunk is damaged: pdf-lib sizes everything by the last IHDR while the counters read the first (design decision 8, verified in pdf-lib's source).
- **The page says so and the main button waits.** The picture field shows one sentence naming the picture, its file size, the budget and what to try: "bomb.png (10.0 MB) would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels." (draft words for the owner), between the label and the button, tied to the main button, which does nothing when pressed, as for a damaged picture. Today the page turns an `over-budget` answer for a picture option into "damaged"; it now keeps it as its own status.
- **The hint stops saying "still works".** Sign PDF's picture hint becomes "A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large. A very large PNG may be turned away. A picture with a see-through background works best." (draft, for the owner's text review).
- **The job counts it again before decoding.** Sign PDF's engine counts the picture the same way before `acceptedPicture` inflates anything and before `pictureParts` reaches `PngEmbedder.for`; over the budget, or a header it cannot count, it throws `PictureRefused` before it reads the PDF ("The picture could not be used. Choose another picture."). Only a crafted message reaches this, since the page holds the main button.
- **Ordinary photos are unchanged; very large PNGs are now turned away.** A JPG is never refused for its size: `photo.jpg` (24 million pixels) still gets the notice and signs, and so does an 8,000 × 6,000 PNG (48 million pixels, 8-bit colour, no transparency). `huge.png` (16,000 × 16,000 grey, 256 million pixels), which signs today, is now refused, as is a 48 MP PNG with transparency. Where a PNG is turned away depends on its kind: from about 45 million pixels with transparency, 49 million without, 60 million grey, 66 million at 1 bit, 34 million at 16 bits with transparency. The budget is the one exception to the 21 Nov 2026 "notice, not a refusal", for very large and crafted PNGs only.
- **One header counter, a pdf-lib charge beside it.** `pictureWork` moves, unchanged, out of `item-pictures.ts` into a new engine-side file, `src/engines/picture-work.ts`, with the new `pdfLibWork` (the pixel charge) and `workProblem`. Only Sign PDF uses `pdfLibWork` in this change; `item-pictures.ts` keeps counting with `pictureWork`, so Edit PDF's item pictures do not change here (design decision 1). Image to PDF, WebP and TIFF to PDF, the compress tools and Extract images, which share `picture-*.js`, fetch at most a few bytes more.

### Scope

- **Changed:** `src/engines/picture-work.ts` (new: the moved counter, `pdfLibWork`, `workProblem`), `src/engines/item-pictures.ts` (imports `pictureWork`; same charge, and a second IHDR is now damaged there too, harness only), `src/engines/tools/sign-pdf.ts` (`inspectPicture` and `chosenSignature`), `src/widget/state.ts` (`PictureStatus` gains `over-budget`), `src/widget/options.ts` (its sentence, with the file's size, and hold kind), `src/tools/registry.ts` (`PictureOption` gains the required `overBudgetSentence`; Sign PDF's words and hint), `scripts/check-worker.mjs` (rules for the new file and Sign PDF's engine), and their tests.
- **Out of scope:** a job budget across pictures (Sign PDF takes one picture); a lower budget on phones; Edit PDF's images: `item-pictures.ts` has the same gap (it charges data only, and pdf-lib will decode its PNGs), which `add-edit-pdf-images` must fix before it goes live by moving item pictures onto `pdfLibWork` (design decision 1, a must-fix named for that change); Sign PDF moving onto placement; any change to Image to PDF's or WebP and TIFF to PDF's readers (they keep letting a second IHDR reach pdf-lib, without the large-picture notice; named for a later `picture.ts` change, design decision 8).

### `SPEC.md` sections

- "Scope notes for specific tools", Sign PDF; Sign PDF is the third Phase 1 "Edit and sign" row. This is a fix to a built tool, taken among the agent-side launch items (owner, 6 Dec 2026, "Launch items first"; 7 Dec 2026, "Yes, next change"; 8 Dec 2026, "Count pixels, 512 MB"; 9 Dec 2026, "Count the sum").
- "Privacy, limits and security": browser tools, "There is no fixed size limit." The budget is a limit on unpacking work against very large and crafted pictures, not on file size, as the owner's 30 Nov 2026 WebP and TIFF limits and 6 Dec 2026 item-picture budget are.
- "States every tool handles": Too large ("The limit, the file's size, and what to try") and Failed.
- "Tool page anatomy", parts 4 and 5; "Definition of done": keyboard alone, screen reader, the no-upload test.

## Where files are processed, and new requests

In the browser only, as today: the picture is read in the tool worker; the page reads only its first 1,024 bytes. No request is added. Sign PDF's read set and job set already hold `fflate` for every picture, so which files are fetched does not depend on whether the picture is over the budget. A refused picture holds the main button, as a damaged one does today, so no job starts with it; and a Sign PDF job fetches the same files whichever way of signing is chosen (the no-upload test's `fetchedByWay`), so starting a job tells GitHub nothing about the picture, not even that one was used. The Privacy draft needs no change. Built files: `sign-pdf-*.js` grows (estimate 0.5 to 0.7 KB gzip); the workspace chunk every tool fetches after a pick (estimate under 0.1 KB); Sign PDF's page props (about 0.1 KB before a pick, on `/sign-pdf` only); `tool.worker-*.js` may gain one export name for `pictureWorkLimit`, changing its name hash; `picture-*.js` gains at most one export name (design.md, "Page weight").

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Sign PDF's picture budget counts the sum (9 Dec 2026, "Count the sum"):** told that pdf-lib holds the unpacked data and the 8 bytes a pixel at the same time, the owner chose to charge a signature PNG its unpacked data plus 8 bytes a pixel against 512 MiB, not the larger of the two.
- **Sign PDF's picture budget counts pixels (8 Dec 2026, "Count pixels, 512 MB"):** a signature PNG is charged for pdf-lib's per-pixel copies as well as its data, against 512 MiB, at read and in the job.
- **Sign PDF's picture gets the same work budget (7 Dec 2026, "Yes, next change"):** 512 MiB, refused when first read.
- **Item pictures have a work budget (6 Dec 2026, "Work budget, refuse", "Keep 512 MB / 2 GB").**
- **Very large signature pictures get a notice, not a refusal (21 Nov 2026):** kept for every picture within the budget.
- **Requests must not depend on the file (22 Nov 2026):** unchanged.

### Owner questions (defaults used)

The same list as design.md, "Owner questions".

1. **The sentence:** "bomb.png (10.0 MB) would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels." It names the file's size, not the work claimed. "Unpack" may be unfamiliar to some visitors; it is kept to match Edit PDF's item-picture sentence. Default: as drafted.
2. **The charge is the sum, not the larger:** answered by the owner on 9 Dec 2026 ("Count the sum"). pdf-lib holds the unpacked data and 8 bytes a pixel at once, so the change charges the sum against 512 MiB (decision 2). PNGs are turned away from about 34 to 66 million pixels by kind instead of about 67 million: a 48 MP 8-bit PNG without transparency still signs, a 48 MP PNG with transparency does not, and `huge.png` (256 MP) is refused either way. Within the budget pdf-lib's decode peaks about 0.5 GB above its start (a job about 0.7 GB, estimated); under the larger-of rule a 16-bit 8,190 × 8,190 PNG would pass at 1,028 MB for pdf-lib alone, so a job could pass the 1.19 GB Node ceiling, as `main` already does today for any large PNG. Settled: the sum.
3. **The hint:** drop "still works", and add "A very large PNG may be turned away."? Default: as drafted.
4. **Large signature pictures at job time** (existing question): the `picture-too-large` stop is unchanged. Default: keep.
5. **Item pictures, question 8** ("Sign PDF's picture budget with the launch security fixes or after?"): answered by the 7 Dec decision; this change is it.
