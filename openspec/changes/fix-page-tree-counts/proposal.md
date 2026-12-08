# Proposal

## Why

This is a shared security fix for every tool that takes PDFs, not a new tool, and it takes no catalogue position. It is one of the agent-side launch items the owner put first on 6 Dec 2026 ("Launch items first": "the shared page-count check against crafted page trees"), and the follow-up `add-edit-pdf` left for later (`CLAUDE.md` entry 56, archived design "Threats" and "Left for later"; entry 57 repeats it). The owner settled its shape on 7 Dec 2026 ("Turn away"; lying trees refused as damaged with the Repair link; Repair PDF fixes the counts), and answered stage 1's questions the same day ("Yes, ignore it" for PDF.js's linearization; "Turn them away too" for pages with no type, pages written inside their parent's list, pages listed by two parents and lying `/Parent`s; "Accept" for the too-many-parts words with no limit or size; "Accept" for qpdf in PDF to JPG and PNG and PDF to text jobs).

The site runs two programs on a visitor's PDF, and they find pages differently. Measured for this proposal, with the qpdf and PDF.js 6.5.438 builds the browser uses (Node; design "Measurements"):

- **PDF.js** (thumbnails, the placement preview, PDF to JPG and PNG, PDF to text, Crop PDF's measuring) takes the number of pages from the root's `/Count`, finds page N by skipping whole subtrees by their `/Count`, climbs `/Parent` for inherited resources and boxes, and trusts a file's linearization dictionary (`/Linearized`: its `/N`, `/O` and `/P`, and the cross-reference table at the start of the file).
- **qpdf** (every engine that writes) walks `/Kids` and ignores the counts, copies inherited values down from the root when it selects pages, ignores the linearization dictionary, and its `--show-npages` (every tool's reading, every page tool's plain copy) prints the root's `/Count` as stored.

So a crafted file can be shown as one set of pages and written as another, with no warning from `qpdf --check`:

1. Inner counts wrong, root right (`add-edit-pdf`'s test file): PDF.js shows "one, three, four, four"; qpdf works on "one, two, three, four". An Edit PDF item placed on the preview of page 2 is drawn on "two", a page the preview never showed; on Delete, Extract, Split, Reorder and Rotate the visitor marks thumbnails of other pages than the ones written; Crop PDF measures one page and crops another.
2. Root count too low or too high: tools list 3 or 6 pages of a four-page file; Delete and Extract fail after the main button (qpdf exit 2), Rotate turns 3 of 4 pages.
3. A page-tree node listed twice: PDF.js shows "one, two, one, two"; qpdf reports a loop, so every page tool's job fails after the file was listed as ready.
4. A linearization dictionary that lies: PDF.js shows a decoy page in place of page 2, shows 2 pages of 4, or reads a decoy catalog from a second cross-reference table, while qpdf reads the real file.
5. A `/Parent` that lies: the thumbnail inherits "harmless" resources, the written page inherits "SECRET".
6. One page object listed many times: qpdf copies it once per listing (entry 34: an 8 MB file makes qpdf copy 900,000 pages, 2.8 GB).

The check also needs to know a page from a node without trusting `/Kids`: qpdf's listing drops a `/Kids` that is null or names a missing object, so a `/Pages` node written that way looks like a page to qpdf's walk while PDF.js walks it as a node (2 pages against 4). This is why every page must be typed `/Page` and no node may be; it is part of shapes 1 and 2, not a separate case. Pages with no type, pages written inside their parent's list and pages listed by two parents are refused with them (owner, 7 Dec, "Turn them away too"): the two programs read them alike today, but each is a malformed tree that Repair PDF fixes.

Whiteout (Edit PDF) hides things, so a preview that differs from the page drawn on matters most there, but the gap reaches every page tool and Sign PDF. Repair PDF cannot help today: `qpdf --check` passes shapes 1 and 2, so it says "This file has no damage this tool can find."

It refines `SPEC.md` "Privacy, limits and security" (browser tools handle hostile files), "States every tool handles" (Damaged file; Too large), "Definition of done", Each tool ("a correct result for every file in the test set, or a clear message saying why it cannot"; "leaves alone what it was not asked to change") and "Rules for the code" 2 to 4.

## What Changes

- **Every PDF tool checks the page tree when it reads a file.** After `--show-npages` says ready, the same qpdf instance lists the file's dictionaries once (the 64 MB listing cap every page tool's job already uses), and a new pure step walks the tree from the catalog's `/Pages`: iteratively, each node once, each `/Kids` array once, at most 64 levels. The tree passes only when every node's `/Count` equals the pages below it, every kid is an indirect dictionary whose `/Parent` is the node listing it, every page is typed `/Page`, no node is typed `/Page`, no node or indirect `/Kids` array is reached twice, the root has no `/Parent`, and a page object is listed more than once at most 1,000 times in all (design decision 3). The walk never stops early: it looks at every reachable `/Kids` entry once, so the repeat count does not depend on where another fault sits, and too many repeats wins over any other fault. The page count given is the pages found.
- **PDF.js reads pages as qpdf does.** One more exact insertion in the guarded PDF.js worker (`scripts/pdfjs-guard.mjs`; owner, 7 Dec, "Yes, ignore it", beyond the 2 Dec "Yes, modify it") makes PDF.js ignore a file's linearization dictionary, so it reads the cross-reference table at the end and takes its page count from the catalog, as qpdf does. Behind it, PDF.js's view is compared with the walk: at reading, the PDF.js document's page count and its first and last pages' objects must be the walked ones; every page drawn (thumbnails, the preview, PDF to JPG and PNG, PDF to text, Crop PDF's measuring) must be the walked page of that number. A difference makes the file damaged (at reading or while drawing) or stops the job.
- **A tree that fails is a damaged file, with the Repair link** (owner, 7 Dec). The existing damaged notice; no new words.
- **A file whose listing passes 64 MB is turned away on every PDF tool** (owner, 7 Dec, "Turn away"), with draft words naming the cause ("<name> has too many parts inside for this tool to check.", "Open it in a PDF reader, print it to a new PDF, and choose the new file.", row "Too many parts to check"), no Repair link. Fill a form keeps the heading and row but gives its own advice, "Open it in a PDF reader to fill it in.", since printing to a new PDF removes the fields. The words give no limit or file size (owner, 7 Dec, "Accept"), a departure from `SPEC.md` "States every tool handles", Too large, because the limit is on the file's internal listing, not its size. This is a departure from `SPEC.md` "There is no fixed size limit", worded like the 30 Nov and 1 Dec ones: a limit on a file's internal listing against hostile files, not on its size. It is new for Merge, Split, Extract, Delete, Reorder, Rotate, Compress PDF, Protect with a password, Remove a password, PDF to JPG and PNG and PDF to text; the tools that read every page already stopped such files in the job. A genuine file reaches it at roughly 200,000 simple pages or 600,000 small objects.
- **Repair PDF fixes lying trees** (owner, 7 Dec). Its reading accepts a tree that fails the check and lists the pages qpdf will write; "nothing to repair" also needs the tree to pass; its sweep sets every node's `/Count` and every kid's `/Parent`; the result must pass the check before it is given. A file past the cap that qpdf reads, and a file with more than 1,000 repeated page listings, are turned away on Repair too, with the shared too-many-parts words and no Repair link (it never says "no damage" for them, and never lets qpdf copy the listings).
- **The job checks again where it costs nothing.** `readPages` runs the same check on the plain copy it already lists and requires qpdf's page order; Crop compares each page PDF.js measures; PDF to JPG and PNG and PDF to text load qpdf in their job (owner, 7 Dec, "Accept") and compare each page they draw. Each job lists and walks first, keeps only the page ids, and lets the listing and qpdf go before PDF.js opens the file. This covers qpdf's tidied copy only; the protection rests on the reading check and the PDF.js comparison.
- **The dictionary reader moves into a small file** (`src/engines/qpdf-dicts.ts`, `qpdf-json.ts` re-exporting), with the listing cap, so the reading step does not bring qpdf's update-writing steps onto pages that never write updates; its result names why a listing failed (past the cap, judged from the capped file, or unreadable).
- **Requests:** no qpdf instance is added at reading or in any page tool's job. PDF to JPG and PNG and PDF to text now load qpdf in their jobs (the same for every file on those pages: one more WebAssembly request a job). Reading takes longer on files of very many objects (design "Measurements": +37 ms on `pages-500.pdf`, +43 ms on the 110 MB file, about 2.4 s and +250–300 MB on the 120,000-page files, 5.5 s and +536 MB at the worst shape under the cap; Node). The page shows "Getting ready" meanwhile and nothing is added to it.
- **A new crafted fixture,** `page-tree-lies.pdf`; `add-edit-pdf`'s recorded test becomes a refusal.

Out of scope, each with its reason:

- **Sign PDF's picture work budget:** its own change, `fix-sign-picture-budget`, right after this one (owner, 7 Dec, "Yes, next change").
- **Rewriting counts in place in every tool** (design decision 2): the thumbnails and preview are drawn from the visitor's own bytes before any job.
- **Objects the two programs read differently through the cross-reference table** (a page object defined twice and found differently): qpdf calls such files damaged in the shapes measured; the PDF.js comparison catches a different page object, not the same object read with other contents (design "Risks").
- The shared focus gap after a file is turned away or found damaged (entry 43), `readPages`' shared `/XObject` listing (entry 56), and merging Repair's own walk into the shared one.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-engines`: the page-tree check at reading, its rules, the cap, the linear walk, PDF.js reading pages as qpdf does and the comparison of the two, the job-time checks, and requests.
- `tool-page`: the damaged notice covers a tree that fails, or a page drawn differently; a new notice and row words for a file too large inside to check.
- `repair-pdf`: lying trees are read and repaired; "nothing to repair" needs the tree to pass; a file past the cap is turned away; the result passes the check.
- `edit-pdf`: the lying-counts scenario becomes a refusal.

## Impact

- **Code:** new `src/engines/page-tree.ts` and `src/engines/qpdf-dicts.ts`; `inspect.ts`, `pages.ts`, `qpdf-json.ts`, `thumbnail.ts` (page objects of the kept document), `src/workers/worker-core.ts` (the comparison at reading and while drawing, the new reason's gate), `src/workers/messages.ts`, `src/widget/form-limits.ts`'s `turnedAwayReasons` (the new reason), `src/widget/failures.ts` (words), `src/engines/types.ts` (the internal page-ids field), `ToolWorkspace` (row words); the engines of Crop PDF, PDF to JPG and PNG, PDF to text and Repair PDF; `scripts/pdfjs-guard.mjs` (linearization off, and PDF.js's recovery reading never run if task 3.3 finds it free of cost); `scripts/check-worker.mjs`; `tests/fixtures/make.mjs` and its README; every fixture loop that lists damaged files.
- **Where files are processed:** in the browser, in the tool worker. No request carries file contents, names or passwords.
- **Built files and weight:** weight before a pick is unchanged on every page; after a pick, the new reading code (expected well under 1 KB) and the new words, measured at build; PDF to JPG and PNG and PDF to text jobs also fetch qpdf. When WebAssembly is fetched on a pick is unchanged.
- **Dependencies:** none. PDF.js keeps its version; the guard gains one place.
- **Owner decisions used** (7 Dec 2026): "Turn away" past the cap; lying trees refused as damaged with the Repair link; Repair fixes counts; Sign PDF's budget as the next change; "Yes, ignore it" (PDF.js ignores linearization); "Turn them away too" (untyped pages, pages written in place, pages listed by two parents, lying `/Parent`s); "Accept" (too-many-parts words with no limit or size); "Accept" (qpdf in PDF to JPG and PNG and PDF to text jobs). **Still open:** the reading time and memory on files of very many objects; the draft words (with Fill a form's own advice, and whether Split PDF's visitors read "parts" as its cuts); the 1,000 repeated-listing allowance (the agent's choice).
