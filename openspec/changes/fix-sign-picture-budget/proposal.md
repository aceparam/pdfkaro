# Proposal

## Why

Sign PDF reads its signature picture with the picture option's reader (`pictureOutcome`), which inflates a PNG's whole image data to check it against its header, with no limit on what the header may claim, and in the job pdf-lib then decodes every pixel. A small crafted PNG therefore holds the reading worker for tens of seconds, and a slightly larger honest-looking one makes the job take gigabytes. Measured in Node against today's code (design.md, "The threat, measured"):

- `bomb.png` (10.5 MB; header 65,535 × 65,535, 16-bit RGBA; about 10 GB of packed zeros) is read for **24.3 s** and answered **ready** (4.29 billion pixels). Signing with it runs the same check again, then pdf-lib decodes it: the job passed **13.9 GB** and was killed by the system (out of memory) about a minute after it started.
- A 1.6 MB PNG of 20,000 × 20,000 RGBA zeros is read in 3.9 s and answered ready; the job **succeeds in 32.7 s with a 4.76 GB peak** (Node maxRSS). A phone tab dies long before that.
- A 0.56 MB PNG of 12,000 × 12,000 RGBA (576 MB of picture data, just over the budget) gives a file after 12.1 s at a 1.82 GB peak.

Edit PDF's item pictures already count this work from the header before anything is inflated (`pictureWork` in `src/engines/item-pictures.ts`, `add-placement-pictures`), and refuse a picture over 512 MiB. The owner chose on 7 Dec 2026 ("Yes, next change") to give Sign PDF's picture the same budget, right after `fix-page-tree-counts`, which is merged. This is that change.

## What Changes

- **The work is counted before anything is unpacked, when the picture is read.** Sign PDF's `inspectPicture` counts the picture's unpacking work from its header first, with the same rules and the same 512 MiB per-picture budget as item pictures (`pictureWorkLimit` in `src/widget/item-limits.ts`): a PNG's image data size from its header plus 1 KB, after the header and the packed-data bound are checked; a JPG counts 0 (pdf-lib copies JPG data as it is and never decodes it). A picture over the budget answers `over-budget` with its work, the outcome item pictures already use; a header the counter cannot count answers `damaged`; anything else is read exactly as today. Nothing is inflated for a picture that is refused.
- **The page says so and the main button waits.** The picture field shows one sentence naming the picture, the budget and what to try: "bomb.png would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a smaller copy." (draft words for the owner), between the label and the button, tied to the main button, which does nothing when pressed, as for a damaged picture. Today the page turns an `over-budget` answer for a picture option into "damaged"; it now keeps it as its own status.
- **The job counts it again before decoding.** Sign PDF's engine counts the picture's work before `acceptedPicture` inflates anything; over the budget, or a header it cannot count, it throws `PictureRefused` before it reads the PDF ("The picture could not be used. Choose another picture."). Only a crafted message reaches this, since the page holds the main button.
- **Ordinary large photos are unchanged.** A picture within the budget is never refused for its size: `photo.jpg` (24 million pixels) and `huge.png` (256 million grey pixels, about 256 MB of work) still get the existing notice over 8 MB or 16 million pixels and still sign. The budget is the one exception to the 21 Nov 2026 "notice, not a refusal", for crafted pictures only.
- **One header counter for both.** `pictureWork` moves, unchanged, out of `item-pictures.ts` into a new engine-side file, `src/engines/picture-work.ts`, imported by Sign PDF's engine and by `item-pictures.ts`, so Image to PDF, WebP and TIFF to PDF, the compress tools and Extract images, which share `picture-*.js`, fetch at most a few bytes more (design decision 1).

### Scope

- **Changed:** `src/engines/picture-work.ts` (new, the moved counter and one helper for its answer), `src/engines/item-pictures.ts` (imports it; behaviour unchanged), `src/engines/tools/sign-pdf.ts` (`inspectPicture` and `chosenSignature`), `src/widget/state.ts` (`PictureStatus` gains `over-budget`), `src/widget/options.ts` (its sentence and hold kind), `src/tools/registry.ts` (`PictureOption` gains the required `overBudgetSentence`, Sign PDF's words), `scripts/check-worker.mjs` (rules for the new file and Sign PDF's engine), and their tests.
- **Out of scope:** a job budget across pictures (Sign PDF takes one picture); a lower budget on phones; the memory a picture within the budget takes in the job (named in design.md, "Risks"); Edit PDF's images (`add-edit-pdf-images`, paused); Sign PDF moving onto placement; any change to Image to PDF's or WebP and TIFF to PDF's readers.

### `SPEC.md` sections

- "Scope notes for specific tools", Sign PDF; Sign PDF is the third Phase 1 "Edit and sign" row. This is a fix to a built tool, taken among the agent-side launch items (owner, 6 Dec 2026, "Launch items first"; 7 Dec 2026, "Yes, next change").
- "Privacy, limits and security": browser tools, "There is no fixed size limit." The budget is a limit on unpacking work against crafted pictures, not on file size, as the owner's 30 Nov 2026 WebP and TIFF limits and 6 Dec 2026 item-picture budget are.
- "States every tool handles": Too large ("The limit, the file's size, and what to try") and Failed.
- "Tool page anatomy", parts 4 and 5; "Definition of done": keyboard alone, screen reader, the no-upload test.

## Where files are processed, and new requests

In the browser only, as today: the picture is read in the tool worker; the page reads only its first 1,024 bytes. No request is added. Sign PDF's read set and job set already hold `fflate` for every picture, so which files are fetched does not depend on whether the picture is over the budget. A refused picture holds the main button, as a damaged one does today, so no job starts and nothing new can be learned from requests; the Privacy draft needs no change. Built files: only `sign-pdf-*.js` grows (estimate 0.4 to 0.6 KB gzip), plus the workspace chunk every tool fetches after a pick (estimate under 0.1 KB) and Sign PDF's page props (about 0.1 KB before a pick, on `/sign-pdf` only); `picture-*.js` gains at most one export name (a few bytes) and every other engine file stays as it is (design.md, "Page weight").

## Open decisions and owner questions touched

`SPEC.md` "Open decisions" is not touched.

### Owner decisions this change builds on

- **Sign PDF's picture gets the same work budget (7 Dec 2026, "Yes, next change"):** 512 MiB of unpacking, refused when first read; ordinary large photos still only get the notice.
- **Item pictures have a work budget (6 Dec 2026, "Work budget, refuse", "Keep 512 MB / 2 GB").**
- **Very large signature pictures get a notice, not a refusal (21 Nov 2026):** kept for every picture within the budget.
- **Requests must not depend on the file (22 Nov 2026):** unchanged.

### Owner questions touched (defaults used)

1. **Large signature pictures at job time:** the job's `picture-too-large` stop stays as it is. Default: keep.
2. **Item pictures, question 8** ("Sign PDF's picture budget with the launch security fixes or after?"): answered by the 7 Dec decision; this change is it.
3. New, in design.md "Owner questions": the sentence's words, and whether it names the claimed size. Default: as drafted, no claimed size.
