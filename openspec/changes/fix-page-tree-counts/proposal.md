# Proposal

## Why

This is a shared security fix for every tool that takes PDFs, not a new tool, and it takes no catalogue position. It is one of the agent-side launch items the owner put first on 6 Dec 2026 ("Launch items first": "the shared page-count check against crafted page trees"), and the follow-up `add-edit-pdf` left for later (`CLAUDE.md` entry 56, archived design "Threats" and "Left for later"; entry 57 repeats it).

A PDF's pages hang from a tree of `/Pages` nodes, and each node states how many pages are below it (`/Count`). The two programs the site runs on a visitor's file read that tree differently, and measured for this proposal (Node, the same qpdf and PDF.js builds the browser uses; design "Measurements"):

- **PDF.js** (thumbnails, the placement preview, PDF to JPG and PNG, PDF to text, Crop PDF's measuring) takes the number of pages from the root's `/Count` and finds page N by skipping whole subtrees by their `/Count`. Only when the last page cannot be found that way does it walk every node.
- **qpdf** (every engine that writes) walks `/Kids` and ignores the inner counts, but `--show-npages`, which every PDF tool's reading and every page tool's plain copy use for the page count, gives the root's `/Count` as it is.

So a file whose counts lie is shown as one set of pages and written as another, with no warning from `qpdf --check`:

1. Inner counts wrong, root right (the `add-edit-pdf` test file): PDF.js shows "one, three, four, four"; qpdf works on "one, two, three, four". An Edit PDF item placed on the preview of page 2 is drawn on "two", a page the preview never showed; on Delete, Extract, Split, Reorder and Rotate the visitor marks thumbnails of other pages than the ones written; Crop PDF measures one page and writes the crop box onto another. The new file keeps the lies.
2. Root count too low (says 3, holds 4): every tool lists 3 pages and PDF.js shows 3; Delete or Extract then fails after the main button with "qpdf could not write the new file (exit 2)."; Rotate turns 3 of the 4 pages.
3. Root count too high (says 6, holds 4): every tool lists 6 pages; PDF.js shows 4; page jobs fail after the main button.
4. A `/Pages` node listed twice: PDF.js shows "one, two, one, two"; qpdf reports a loop, so every page tool's job fails with "qpdf could not read the file." after the file was listed as ready.
5. A page dictionary that also has `/Kids`: PDF.js shows 2 pages ("four, four"), qpdf 4.

Whiteout (Edit PDF) hides things, so a preview that differs from the page drawn on matters most there, but the gap reaches every page tool and Sign PDF. Repair PDF cannot help today: `qpdf --check` passes, so it says "This file has no damage this tool can find." for shapes 1 to 3.

It refines `SPEC.md` "Privacy, limits and security" (browser tools handle hostile files), "States every tool handles" (Damaged file: what is wrong, and a link to Repair PDF), "Definition of done", Each tool ("a correct result for every file in the test set, or a clear message saying why it cannot"; "leaves alone what it was not asked to change") and "Rules for the code" 2 to 4.

## What Changes

- **Every PDF tool checks the page tree when it reads a file.** After qpdf has read the file (`--show-npages` finished), the same qpdf instance lists the file's dictionaries once (`readDictionaries`, the existing 64 MB cap, the password given if any), and a new pure step walks the tree from the catalog's `/Pages`: iteratively, each node entered once, each `/Kids` array looked at once, at most 64 levels deep. The tree passes only when both programs must find the same page for every page number: every node's `/Count` is a whole number equal to the pages found below it; no node is reached twice; every kid is an indirect dictionary; a node (a dictionary with `/Kids`) is not typed `/Page`; no indirect `/Kids` array is named by two nodes. A page object listed twice stays allowed (both programs show the same page; measured). The check runs in `readPdf` in `src/engines/inspect.ts`, so every tool that reads PDFs through it gets it: Merge, Split, Extract, Delete, Reorder, Rotate, Crop, Resize, Compress PDF, Compress to a target size, Grayscale, Repair (see below), Flatten, PDF to JPG and PNG, PDF to text, Extract images, Add page numbers, Watermark, Sign PDF, Fill a form, Edit PDF, Protect with a password and Remove a password.
- **A tree that fails is a damaged file, with the Repair link.** The page shows the existing damaged notice ("<name> is damaged and cannot be read.", "Leave this file out", "Repair PDF may be able to recover it. On that page, choose the file again." and "Go to Repair PDF"). No new words for this case.
- **A file too large to check is turned away with one new sentence.** When the dictionaries pass the 64 MB cap (the same cap every page tool's job already needs), the tree cannot be checked; to keep the check from being bypassed by padding (the 140 KB `compress-json-bomb.pdf` passes it), the file is turned away before the job as `unsupported` with a new shared reason, worded "<name> has too many parts for this tool to check." with "Try another copy of it." (draft words, for the owner). No Repair link, since Repair could not check it either.
- **Repair PDF fixes such files.** Its reading accepts a tree that fails the check (it counts the pages qpdf will write, as today). "Nothing to repair" now also needs the tree to pass. Its sweep, which already lists the plain copy's dictionaries, sets each node's `/Count` to the pages found below it in the same update; and before giving a file it checks the result's tree on the instance that already runs the final `qpdf --check`, so it never gives a file the other tools would turn away for its tree. Past the listing cap Repair keeps today's behaviour.
- **The job checks again where it costs nothing.** `readPages` (stamp tools, Crop, Resize, Edit, Sign, Flatten and the others that read every page) already holds every dictionary and qpdf's own page list: it now runs the same check and also requires the tree's pages, in order, to be qpdf's pages; a failure is its existing "The pages could not be read.". `plainCopy` is not changed (design decision 6).
- **Requests stay the same.** No qpdf instance is added at read time or in any job, so the WebAssembly requests and every other request still depend on the tool only. Reading takes longer on files of very many objects (measured: +36 ms on `pages-500.pdf`, +48 ms on the 110 MB file, about +3.9 s and +4.7 s on the two 120,000-page files, +7.7 s before `compress-json-bomb.pdf` is turned away; Node).
- **A new crafted fixture,** `page-tree-lies.pdf` (shape 1), made by `tests/fixtures/make.mjs`, so every tool's fixture loop records it (damaged everywhere but Repair, which repairs it).
- **`add-edit-pdf`'s recorded behaviour becomes a refusal.** Its test of the lying file now expects the damaged outcome at read time and "The pages could not be read." from the engine.

Out of scope, each with its reason:

- **Sign PDF's picture work budget** (`CLAUDE.md` entry 57, owner question "Item pictures" (8), default "with the launch security fixes"). It is recommended as its own change, `fix-sign-picture-budget`, right after this one: it touches other code (`picture.ts`, `item-pictures.ts`, the Sign PDF engine and its picture option), another spec (`sign-pdf`, `tool-page`'s picture option) and needs the owner to extend the 6 Dec "Work budget, refuse" exception from item pictures to Sign PDF's picture, against the 21 Nov "notice, not a refusal" decision. Two small pull requests review and roll back separately; both are launch fixes, so the owner's default is kept (design "Alternatives considered", A6).
- **Rewriting counts in place instead of refusing** (design decision 2): the thumbnails and the placement preview are drawn from the visitor's own bytes before any job, so a fixed copy in the job would still leave the preview showing other pages.
- `readPages` listing a shared `/XObject` dictionary once per page (entry 56): a separate time gap on crafted files.
- Merging Repair's own page walk (`pagesOf`) into the shared walk: it would change Repair's outputs on files the check already passes; recorded for later.
- PDF.js's own count handling (it is upstream code; the thumbnail cap already ships a modified worker, but changing how it finds pages would change what every reader comparison means).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: a shared requirement that every PDF tool checks the page tree when it reads a file, what passes and what does not, the cap, the linear walk, the job-time check in page reading, and unchanged requests.
- `tool-page`: the damaged notice covers a page tree that fails the check; a new reason for a file too large to check, with its words.
- `repair-pdf`: a file whose page tree fails the check is repaired, with every count set from the pages found; "nothing to repair" also needs the tree to pass; Repair's result always passes the check.
- `edit-pdf`: the "page tree whose counts lie" scenario changes from a recorded behaviour to a refusal.

## Impact

- **Code:** a new `src/engines/page-tree.ts` (the pure check); `src/engines/inspect.ts` (`readPdf` runs it on its own instance and reports the tree's state); `src/engines/pages.ts` (`readPages` runs it and compares with qpdf's order); `src/engines/tools/repair-pdf.ts` (reading, "nothing to repair", the sweep's count update, the final check); `src/engines/types.ts`, `src/workers/messages.ts` (`isInspectOutcome`), `src/widget/failures.ts` and the state for the new `unsupported` reason; `tests/fixtures/make.mjs` and `README.md`; every engine unit test's fixture loop that lists damaged fixtures; `tests/unit/edit-pdf.test.ts`.
- **Where files are processed:** in the browser, in the tool worker, as today. No network request is added; no request carries file contents, names or passwords.
- **Built files and weight:** `inspect.ts` gains imports of `qpdf-json.ts` and `page-tree.ts`; any built file this adds or moves is fetched after every pick on every PDF page, the same for every file, and is named in `tests/e2e/tool-files.ts` (measured at build). Page weight before a pick is unchanged. When WebAssembly is fetched is unchanged.
- **Dependencies:** none added.
- **Open decisions and owner questions touched** (defaults used, listed in design "Owner questions"): turning away files whose only fault is a wrong count (default yes, pointing to Repair); turning away a file whose dictionaries pass 64 MB (default yes, with the new sentence); the read time on files of very many objects (default accept); Repair rewriting counts (default yes); the second change for Sign PDF's picture budget (default: next, as its own change); `SPEC.md` "There is no fixed size limit" (the 64 MB cap is on dictionaries, not file size, and every page tool's job already needs it).
