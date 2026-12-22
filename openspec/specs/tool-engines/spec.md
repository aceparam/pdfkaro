# tool-engines Specification

## Purpose

How the code that processes files is shaped: pure engine functions, run in a Web Worker, loaded only after a file is picked, using the libraries the tech stack names. Derived from "Architecture and tech stack" in `SPEC.md`, which stays the source of truth if the two ever differ.

## Requirements

### Requirement: Engines are pure functions

Each operation SHALL be a function of the form `(files: Uint8Array[], options) => Promise<Uint8Array[]>` with a progress callback, in its own file under `src/engines/`. An engine MAY return no files, meaning the input could not be improved; only a tool whose words say what that means may do so. An engine MUST NOT touch the DOM, so that it can be unit tested in Node. (SPEC.md: Rules for the code, 2)

#### Scenario: An engine is run in Node

- **WHEN** an engine's unit tests run under Vitest in Node with no browser
- **THEN** the engine runs and returns its output

#### Scenario: An engine reaches for the page

- **WHEN** an engine file uses `window`, `document`, `navigator`, `localStorage` or a DOM type
- **THEN** lint or the engine's Node unit tests fail

#### Scenario: An engine gives no file

- **WHEN** an engine returns no files to a tool that has words for it
- **THEN** the page shows those words; for a tool without them, the page shows the engine failure

### Requirement: Engines run in a Web Worker

Every engine SHALL run in a Web Worker. The UI thread SHALL never process a file. (SPEC.md: Rules for the code, 3)

#### Scenario: A large job runs

- **WHEN** a 500-page file is processed
- **THEN** the page still responds to input while the job runs

### Requirement: Typed worker messages with progress and cancel

The page and the worker SHALL talk through typed messages kept in `src/workers/`, covering start, progress, done, error and cancel. Progress SHALL be reported in real units. Cancel SHALL stop the work. (SPEC.md: Repo layout; Tool page anatomy, States; CLAUDE.md: Phase 0, step 5)

#### Scenario: Progress is reported

- **WHEN** an engine finishes page 14 of 120
- **THEN** the worker sends a progress message carrying 14 and 120

#### Scenario: A job is cancelled

- **WHEN** the page sends cancel while a job is running
- **THEN** the work stops, its memory is released and no done message follows

### Requirement: Engines load late

WebAssembly and engine code SHALL be fetched when the visitor picks a file, not when the page loads. No page or component SHALL import an engine at load. (SPEC.md: Rules for the code, 4)

#### Scenario: A page loads and no file is chosen

- **WHEN** a tool page finishes loading and the visitor has not picked a file
- **THEN** no WebAssembly file and no engine script has been requested

#### Scenario: A file is picked

- **WHEN** the visitor picks a file
- **THEN** the engine for that tool is fetched and the page shows the engine loading state meanwhile

#### Scenario: A component imports an engine

- **WHEN** a page or component statically imports a file from `src/engines/`
- **THEN** lint or review rejects the change

### Requirement: The library for each job

Engines SHALL use the library that the tech stack table in `SPEC.md` names for the job, or the owner's later choice. A different choice MUST be justified in the change's design. (SPEC.md: Architecture and tech stack; CLAUDE.md: Owner decisions, 13 Nov 2026, 28 Nov 2026 and 1 Dec 2026)

#### Scenario: A page-structure tool is designed

- **WHEN** a tool merges, splits, rotates, deletes, reorders, encrypts, decrypts or repairs
- **THEN** it uses qpdf compiled to WebAssembly

#### Scenario: A file qpdf cannot read is repaired

- **WHEN** Repair PDF is given a file qpdf cannot open
- **THEN** it reads the file with `@cantoo/pdf-lib` after our own pre-pass, with pdf-lib's decoders and parser guarded, and qpdf writes and checks the result, by the owner's decision of 28 Nov 2026

#### Scenario: Form fields and comments are flattened

- **WHEN** Flatten PDF draws a file's form fields and comments into its pages
- **THEN** it uses qpdf's own flattening and field drawing, with our own steps before and after it, and no pdf-lib; the tech stack table names no library for flattening, and the choice is justified in `add-flatten-pdf`'s design

#### Scenario: A form is filled

- **WHEN** Fill a form sets a form's field values and draws them in their boxes, keeping the form
- **THEN** it uses qpdf's own field drawing, with our own steps before and after it that set aside every field not changed, and no pdf-lib, by the owner's decision of 1 Dec 2026, which departs from the tech stack table's pdf-lib for form filling

#### Scenario: A drawing tool is designed

- **WHEN** a tool adds page numbers, a watermark or a signature, or turns images into a PDF
- **THEN** it uses `@cantoo/pdf-lib`

#### Scenario: A rendering tool is designed

- **WHEN** a tool shows thumbnails, turns a PDF into images or extracts text
- **THEN** it uses PDF.js (`pdfjs-dist`)

#### Scenario: OCR is designed

- **WHEN** a tool reads text from a scan
- **THEN** it uses Tesseract.js

#### Scenario: Compression is designed

- **WHEN** a tool compresses a PDF
- **THEN** it uses our own recompression on qpdf, with pictures decoded and encoded by the browser in the worker, by the owner's decision of 13 Nov 2026, and no Ghostscript

### Requirement: Licence-bound dependencies wait for the owner

Ghostscript MUST NOT be added to the repo, and no `LICENSE` file SHALL be added, until the owner confirms the licence decision. Any other dependency under the AGPL SHALL be pointed out to the owner in the change that adds it. (SPEC.md: Open decisions, Licence; CLAUDE.md: Questions waiting for the owner)

#### Scenario: Compress PDF is proposed

- **WHEN** a change needs Ghostscript and the owner has not confirmed the licence
- **THEN** the change is blocked and the owner is asked

#### Scenario: Another AGPL dependency is proposed

- **WHEN** a change adds a dependency under the AGPL other than Ghostscript
- **THEN** the change says so and the owner is told

### Requirement: OCR language data loads on choice

Tesseract language data SHALL be downloaded only when the visitor picks that language. (SPEC.md: Architecture and tech stack)

#### Scenario: A visitor picks Hindi

- **WHEN** a visitor picks Hindi in OCR
- **THEN** only the Hindi language data is fetched

### Requirement: Dependencies are checked and listed

Before a library is added it SHALL be confirmed as still maintained, and its licence SHALL be noted in `LICENSES.md`. The pull request SHALL say in a sentence why it is needed. (SPEC.md: Architecture and tech stack; Build phases, 4)

#### Scenario: A dependency is added

- **WHEN** a change adds a package
- **THEN** `LICENSES.md` has a line for it and the pull request says why it is needed

### Requirement: Site stack

The site SHALL be built with Astro with static output and TypeScript, with the interface written as React components. A component with no interaction SHALL be rendered to static HTML and ship no JavaScript. Interactive parts SHALL be React islands, and on a tool page only the tool widget SHALL ship JavaScript. Styling SHALL be hand-written CSS, with no Tailwind, component kit or icon library. (SPEC.md: Architecture and tech stack; React by the owner's decision in CLAUDE.md)

#### Scenario: A style is added

- **WHEN** a style is added
- **THEN** it goes in the one global stylesheet, `src/styles/site.css`, if it is shared, or in a scoped style beside its component if it is not

#### Scenario: A tool page is built

- **WHEN** a tool page is built
- **THEN** the output is static HTML with one island for the tool widget and no other script for the page content

#### Scenario: A page with no interaction is built

- **WHEN** a page such as the 404 page or a placeholder page is built
- **THEN** the output is static HTML that loads no JavaScript

#### Scenario: The home page is built

- **WHEN** the home page is built
- **THEN** every tool is in the served HTML, and the only script on the page is the island that filters the list

### Requirement: Repo layout

Code SHALL sit where the repo layout says: `src/tools/registry.ts`, `src/engines/`, `src/workers/`, `src/components/`, `src/pages/`, `src/content/`, `src/styles/site.css`, `server/`, `tests/fixtures/`, `public/` and `LICENSES.md`. (SPEC.md: Repo layout)

#### Scenario: An engine is added

- **WHEN** a change adds an engine
- **THEN** it is one file under `src/engines/`, and any worker entry point it needs is under `src/workers/`

### Requirement: Shared components are reused

Tools SHALL reuse `ToolShell`, `FilePicker`, `PageGrid` and `Result`. A tool that needs a new shared component SHALL add it in its own pull request first. (SPEC.md: Build phases, 3)

#### Scenario: A tool needs a new shared part

- **WHEN** a tool's design calls for a shared component that does not exist
- **THEN** that component is proposed and merged as its own change before the tool's change

### Requirement: Logic is kept apart from views

Rules and state SHALL live in plain TypeScript modules and hooks that render nothing, and components SHALL receive what they show through props. A component MUST NOT read the registry, storage or the network directly when a prop can carry the value. This keeps components reusable on other pages and lets a later phone app reuse the logic with new views. (Owner request; SPEC.md: Rules for the code, 1 and 2)

#### Scenario: A rule is tested without rendering

- **WHEN** the rule that filters the list of tools is unit tested
- **THEN** the test calls a plain function in Node and renders no component

#### Scenario: A component is reused

- **WHEN** the list of tools is shown on a second page
- **THEN** the same component is used with different props, and no copy of it is made

### Requirement: Drawing on the pages of a PDF

A tool that draws on the pages of a PDF (Add page numbers, then Watermark and Sign PDF) SHALL draw with `@cantoo/pdf-lib`. Each drawing SHALL be upright as the page is shown, inside the part of the page a reader shows, and above the page's own content, which SHALL stay in the page's content and SHALL be unable to move the drawing. Nothing else in the file SHALL change. (SPEC.md: Architecture and tech stack; Definition of done)

#### Scenario: A turned page

- **WHEN** a page turned a quarter, half or three quarters by its `/Rotate` is drawn on at the bottom centre
- **THEN** the drawing is upright at the bottom centre of the page as a reader shows it

#### Scenario: Odd turns and boxes

- **WHEN** a page's turn is -90, 450, 45 or inherited from the page tree, its user unit is 2, 0 or negative, its crop box is smaller than its paper, has no area or lies off the paper, its trim box is smaller, or its paper box is offset, reversed or missing
- **THEN** the drawing lands where PDF.js shows that edge of the page, at the same size on screen, and the page's stored turn, boxes and user unit are not changed

#### Scenario: Content that leaves its drawing state unbalanced

- **WHEN** a page's content stream changes the drawing state with more `q` than `Q`, a scaling `cm` and a fill colour
- **THEN** the drawing is still at its place, at its size and in its colour

#### Scenario: Tagged and shared content

- **WHEN** pages whose content is tied to accessibility tags, or that share one content stream, are drawn on
- **THEN** each page's own content streams are still its content, unchanged and still shared, and every piece of marked content the tag tree names for a page is still in that page's content

#### Scenario: Everything else stays

- **WHEN** `rich.pdf`, `form.pdf` and `tagged.pdf` are drawn on
- **THEN** their bookmarks, links, attached files, form fields and values, tags and text are kept, and the result passes `qpdf --check`

### Requirement: A picture option is read in the worker

A picture chosen for an option SHALL be read in the tool worker, not on the page, with the shared picture reader, before the job, and the page SHALL be told only whether it is ready, with its pixels, damaged, saved in a way the tool cannot read, or over the tool's work budget, with that work. With the job, each shown, ready picture SHALL go to the worker beside the files and reach the engine as bytes under its option's key. (SPEC.md: Rules for the code, 2 to 4; owner, 7 Dec 2026)

#### Scenario: A picture is checked

- **WHEN** each picture in `tests/fixtures/pictures/` is read for a test entry's picture option of JPG and PNG
- **THEN** each gives the outcome the fixtures README gives it, read from its bytes alone, and the page receives the outcome and nothing of the picture

#### Scenario: A picture goes with the job

- **WHEN** a job starts with a shown, ready picture
- **THEN** the run message carries the picture beside the files, the worker hands its bytes to the engine under the option's key, and a hidden or unready picture is not carried

#### Scenario: A message with a bad picture entry

- **WHEN** the worker receives a run message whose pictures are not an object of plain keys to files
- **THEN** it ignores the message, as it ignores any message of the wrong shape

#### Scenario: A picture over the work budget is answered before it is unpacked

- **WHEN** Sign PDF's worker reads `bomb.png` for its picture option
- **THEN** it answers over the budget with the work counted from its header (its unpacked data plus 8 bytes a pixel), within 50 ms in Node, with no inflater made, and the page keeps that answer as its own status, not as damaged

### Requirement: Drawing on some pages only

A tool that draws on pages MAY tell the drawing step which pages to draw on. A page not chosen SHALL be left exactly as it was: no layer, no change to its dictionary, resources or content. A tool that does not say which pages to draw on SHALL have every page drawn on, as before. A tool that says but chooses no page SHALL be refused before anything is written. (SPEC.md: Definition of done, "Leaves alone what it was not asked to change"; Architecture and tech stack)

#### Scenario: Only the last page

- **WHEN** a three-page file is drawn on with only its last page chosen
- **THEN** the last page carries the drawing, the first two pages' objects are as they were in the plain copy, and the result passes `qpdf --check`

#### Scenario: Tools that draw on every page

- **WHEN** Add page numbers or Watermark runs
- **THEN** every page is drawn on, and their tests pass unchanged

#### Scenario: No page chosen

- **WHEN** a tool tells the drawing step which pages to draw on and chooses none
- **THEN** the job fails as the engine's failure before any layer is drawn or anything is written, and the plain copy is never handed back as if drawn on

#### Scenario: A long file with one page chosen

- **WHEN** the 120,000-page test file is drawn on with only its first page chosen
- **THEN** one layer is drawn, progress counts one page, and the new file is no more than a few kilobytes larger than the plain copy written with object streams

### Requirement: What every page shares, counted once

A tool MAY tell the drawing step the encoded size of what every run makes and the new file holds once (`sharedBytes`, such as Sign PDF's picture). It SHALL be counted once against the size budget, before anything is drawn. When the chosen pages alone fit the budget and the shared bytes would pass it, the job SHALL stop with the size-limit failure marked `'shared'`; when the chosen pages alone pass it, with the plain size-limit failure. (SPEC.md: Definition of done)

#### Scenario: Shared bytes that fit

- **WHEN** a 12 MB stream shared by every run is drawn on a small file
- **THEN** the new file holds it once and is inside the budget

#### Scenario: Shared bytes that pass the budget

- **WHEN** the shared bytes are as large as the budget itself and the chosen pages alone fit
- **THEN** the job stops with the size-limit failure marked `'shared'` before any run is prepared or drawn

#### Scenario: Pages that pass the budget on their own

- **WHEN** the chosen pages alone pass the budget, whatever the shared bytes
- **THEN** the job stops with the plain size-limit failure, not marked `'shared'`, so a tool never blames what is shared

### Requirement: Each tool loads one fixed set at the pick

Each engine SHALL declare what its reading uses; its thumbnail code follows from how its thumbnails are drawn. On any pick, and whenever a reading worker starts, the worker SHALL load the engine and its reading libraries, then start the thumbnail code, all before it reads any file, without waiting for the thumbnail code. Which files are loaded, and in what order, SHALL come from the tool, never from a file. (SPEC.md: Rules for the code, 3 and 4; owner, 11 and 22 Nov 2026)

#### Scenario: A file is picked on a slow connection

- **WHEN** a visitor picks a file and the set is still loading
- **THEN** the file name is shown with "Getting ready" beside it, as before, and the file is read only once the engine and its reading libraries have loaded

#### Scenario: The thumbnail code is slow or fails

- **WHEN** PDF.js is slow to arrive or cannot be fetched
- **THEN** the file is still read and listed, its blank box stays, and the main button can be used once every file is read, as before

#### Scenario: A damaged file, or one that needs a password

- **WHEN** the file picked is damaged, or needs a password that has not been given
- **THEN** the damaged file state or the password field is shown as before, and the thumbnail code has been started all the same

#### Scenario: A pick that takes no file

- **WHEN** every file picked is of a kind the page does not take
- **THEN** the file's line is shown with "Getting ready" and its Remove button ("notes.docx, Getting ready"), or for several files the summary line with "Getting ready", until the set has loaded or failed, or for at most 60 seconds; then the picker returns with the sentence saying the file cannot be used, read out in the status line, and a worker whose set has not yet loaded is left to finish loading it before it is ended

#### Scenario: Remove during that wait

- **WHEN** the visitor presses Remove on that line while the set is loading
- **THEN** the wait ends, the worker is ended, and the picker returns as it does when the last file is removed

#### Scenario: A reading worker starts again

- **WHEN** a reading worker is started again, after a job, Cancel, a failure or a thumbnail that took too long
- **THEN** it loads the same set, in the same order, before it reads any file

#### Scenario: Keyboard only

- **WHEN** a visitor picks, with the keyboard, a file of a kind the page does not take
- **THEN** focus moves to the "Getting ready" line, Tab reaches its Remove button, and when the wait ends focus moves to the picker and the sentence is read out

### Requirement: A reading worker is not ended while its set is loading

Until a reading worker's pick set, thumbnail code included, has loaded or failed, the page SHALL end it only for the visitor's own actions, and a thumbnail waiting in that time SHALL be dropped by message. The thumbnail limit SHALL start only once the set has settled. When the page stops waiting (after 60 seconds), it SHALL NOT end the worker. (SPEC.md: Privacy, limits and security; owner, 22 Nov 2026)

#### Scenario: The thumbnail limit on a slow connection

- **WHEN** PDF.js's files take more than 10 seconds to arrive and a thumbnail is waiting for them
- **THEN** the worker is not ended; the 10-second limit starts only once the set has settled

#### Scenario: Another file or a password while the set loads

- **WHEN** the visitor adds a file or types a password while the set is still loading
- **THEN** any waiting thumbnail is dropped by message, and the same worker reads the file

#### Scenario: A signature picture chosen again while the set loads

- **WHEN** a Sign PDF picture is chosen again while the set is still loading and the earlier picture is still being read
- **THEN** the old worker is ended once its set has settled, or after 60 seconds, and the new read starts after that on a fresh worker

#### Scenario: A reading failure while the set loads

- **WHEN** reading a file fails, such as by running out of memory, while the set is still loading
- **THEN** the failure is shown once the set has settled, or after 60 seconds, as before, and the worker is ended only once its set has settled

#### Scenario: A thumbnail waiting longer than the page waits

- **WHEN** a thumbnail has waited 60 seconds for a set that has not settled
- **THEN** it gives no picture and is dropped by message, and the worker is kept until its set settles

#### Scenario: Removing the last file

- **WHEN** the visitor removes the last file while any worker of the page is still finishing its set
- **THEN** every worker of the page is ended at once, and none that was given a file, a password or a picture outlives the working area

#### Scenario: The visitor's own actions

- **WHEN** the visitor presses Cancel, "Start again" or the main button, removes the last file, or leaves the page while the set is loading
- **THEN** every worker of the page, any left to finish loading included, is ended at once, as before

### Requirement: Each job loads one fixed set in a fresh worker

Pressing the main button SHALL end the reading worker and run the job in a fresh worker. Before the engine sees any file, that worker SHALL load everything the tool's job can use, the zip step included, in a fixed order, whatever the file, the options, or how the job ends. A file loaded for the pick SHALL be loaded again only if the job uses it. (SPEC.md: Rules for the code, 3 and 4; owner, 22 Nov 2026)

#### Scenario: A job that fails early

- **WHEN** a Watermark job fails before it draws anything, such as when the file's pages cannot be read at the job
- **THEN** pdf-lib was loaded before the engine read the file, as it is for a job that succeeds

#### Scenario: A Compress PDF job on a file with no lossless picture

- **WHEN** Compress PDF runs on a file with no lossless picture, or with no picture at all
- **THEN** `fflate` was loaded before the engine read the file, as it is for a file with lossless pictures

#### Scenario: A thumbnail is being drawn when the button is pressed

- **WHEN** a thumbnail is still being drawn and the visitor presses the main button
- **THEN** the drawing stops, the reading worker is ended, and the job starts in a fresh worker with its progress shown, as before

#### Scenario: The job's set cannot be fetched

- **WHEN** a file of the job's set cannot be fetched
- **THEN** the job fails with "The tool could not be loaded. Check your connection and try again.", keeping the file, as before

### Requirement: Every library an engine asks for is declared

A unit test SHALL run every engine's reading, picture reading and job against every file in `tests/fixtures/` with a recording set of libraries, and SHALL fail if an engine asks for a library outside the set it declares for that step, if an engine declares no sets, or if a tool that can give several files does not declare the zip library for its job. In the browser, the worker SHALL refuse any library not declared for the step. (SPEC.md: Definition of done; Rules for the code, 2)

#### Scenario: A new engine asks for a library for some files only

- **WHEN** an engine asks for a library that its declared set does not name, for any fixture
- **THEN** the unit test fails, naming the engine, the step, the fixture and the library

#### Scenario: An undeclared library is asked for in the browser

- **WHEN** an engine asks the worker, during a step, for a library its declaration does not name for that step
- **THEN** nothing is fetched for it and the step fails as "The tool could not be loaded. Check your connection and try again."

#### Scenario: A new engine is added

- **WHEN** a file is added to `src/engines/tools/` without a declaration of its sets
- **THEN** the unit test fails

### Requirement: Finding where a page's content is

The shared drawing step SHALL also say, for one page of an open PDF, where its content is in the page's own unturned units, or that it is blank, or that it cannot be measured safely. It SHALL draw the page in the worker as a reader shows it, at a bounded number of pixels, read the pixels and add the annotation boxes a reader shows, making no request. Thumbnails and pictures of pages SHALL be drawn as before. (SPEC.md: Architecture and tech stack; Rules for the code, 2 and 3)

#### Scenario: A page is measured in Node

- **WHEN** the unit test measures a page of `text.pdf` with the Node canvas maker
- **THEN** it gets a box in the page's units that holds every line of text, with no request made

#### Scenario: A turned page with a user unit

- **WHEN** a page with `/Rotate 90`, an offset paper box and `/UserUnit 2` is measured
- **THEN** the box is in the page's own unturned units, and drawing the page clipped to that box shows all of its ink

#### Scenario: A refused character map

- **WHEN** a page needs a character map the fixed helper data does not hold
- **THEN** that page and every later page of the same open document are called unsafe to measure

#### Scenario: Pixels are bounded

- **WHEN** a poster-sized page or a page with a user unit of 1000 is measured
- **THEN** it is drawn at no more than the fixed number of pixels, and the canvas budget of the drawing step applies as for every drawing

#### Scenario: A page too thin to draw whole

- **WHEN** a page of 1 by 100,000,000 points is measured, so its drawing at the pixel cap cannot cover the whole page
- **THEN** it is called unsafe to measure

#### Scenario: A drawing that fails

- **WHEN** drawing a page throws an error other than PDF.js stopping
- **THEN** that page is called unsafe to measure, and the next page is measured

#### Scenario: Other drawings are unchanged

- **WHEN** thumbnails, PDF to JPG and PDF to PNG run after this step is added
- **THEN** their unit and end-to-end tests pass unchanged

### Requirement: Drawing instructions are decoded within caps

The shared content reader SHALL decode drawing streams itself, never through qpdf, and only for the filters measured to reach it after the plain copy: a lone Flate, a lone RunLength, and chains of two to four of Flate, RunLength, LZW, ASCII85 and ASCIIHex holding a RunLength. Any other filter, untaken parameters or data not ending properly SHALL be reported as not decoded. It SHALL make no request. (SPEC.md: Privacy, limits and security; Rules for the code, 2)

#### Scenario: The filters that reach the reader

- **WHEN** test PDFs whose content streams have no filter, Flate, Flate with a PNG or TIFF predictor, `/Fl`, RunLength, `/RL`, LZW, ASCII85, ASCIIHex, chains of these with and without RunLength, an unknown filter, an indirect `/Filter`, and the keys `/F`, `/DP` and `/FFilter` are each put through the plain copy
- **THEN** the filters and keys left on each stream are exactly the ones recorded in the change's design, and the reader decodes every stream whose filters are in its set to the original content

#### Scenario: A filter outside the set

- **WHEN** a stream reaching the reader has `/DCTDecode`, `/CCITTFaxDecode`, an unknown filter, a lone LZW, ASCII85 or ASCIIHex, a chain without RunLength other than a lone Flate, a chain of five steps, or no filter
- **THEN** it is reported as not decoded, and no byte of it is decoded

#### Scenario: Damaged or cut-off data

- **WHEN** Flate data has a bad zlib header, a preset dictionary or ends before its last block; RunLength data has no end mark; LZW data uses a code not yet in its table, starts after a clear with a code of 256 or more, passes 4,096 entries with no clear, or has no end code; ASCII85 data has a byte outside its alphabet, a NUL, an FF, a `z` inside a group, a group past 2³² − 1 or a lone last character; or ASCIIHex data has a byte that is not a hex digit or whitespace
- **THEN** the stream is reported as not decoded and left as it is

#### Scenario: No request

- **WHEN** the reader's unit tests run with the global `fetch` replaced by a function that records and throws
- **THEN** it is never called

### Requirement: Filter keys every reader reads alike

A stream SHALL be reported as not decoded when its dictionary holds a key PDF.js reads before or instead of qpdf's (`/F`, `/FFilter`, `/FDecodeParms`, `/DP`, or `/BPC` inside `/DecodeParms`), or when its `/DecodeParms` does not match its filter's shape: a name filter takes a dictionary, `null` or none; an array filter takes an array of its length, `null` or none. (SPEC.md: Privacy, limits and security)

#### Scenario: A short key beside the long one

- **WHEN** a Flate stream has `/DP` with a predictor, `/F /FlateDecode`, `/FFilter`, or `/BPC 8` inside its `/DecodeParms`
- **THEN** it is reported as not decoded

#### Scenario: Shapes that do not match

- **WHEN** a name filter has a one-item `/DecodeParms` array, or `[/RunLengthDecode /FlateDecode]` has a dictionary `/DecodeParms`
- **THEN** it is reported as not decoded

### Requirement: Each decode step is capped and counted

Each decode step SHALL work in pieces with its output capped at 64 MiB, checked before each piece, run, group or code is added, and every byte each step gives, intermediate steps included, SHALL be passed to the caller's budget as it is made. A stream past the cap at any step SHALL be reported as too large. While decoding, memory SHALL stay under the raw data plus 3 × 64 MiB plus 2 MiB. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: A step past the cap in a chain

- **WHEN** the ASCII85 step of `[/ASCII85Decode /RunLengthDecode]` gives more than 64 MiB
- **THEN** the stream is reported as too large, though its last step was not reached

#### Scenario: A decode bomb

- **WHEN** a Flate stream of under 100 KB inflates past 64 MiB, a RunLength or ASCII85 step's output passes 64 MiB, or the LZW step of `[/LZWDecode /RunLengthDecode]` does
- **THEN** decoding stops within a megabyte past the cap and the stream is reported as too large

#### Scenario: Memory while decoding

- **WHEN** a four-step chain whose middle step reaches the cap is decoded, measured with Node's `arrayBuffers`
- **THEN** its growth stays under the raw data plus 3 × 64 MiB plus 2 MiB

#### Scenario: A predictor row longer than its input

- **WHEN** a predictor's row bytes plus one are more than the step's input, or `Colors × BPC × Columns` passes 2³¹ − 1
- **THEN** the stream is reported as not decoded and nothing is allocated for its rows

#### Scenario: The budget is spent

- **WHEN** a caller's budget refuses more bytes while a stream is decoded
- **THEN** decoding stops at once with the caller's own error, and nothing more is decoded

### Requirement: Bytes after the end of Flate data are cut short

Every inflating step, in the content reader and the shared zlib steps, SHALL, once 66.5 KiB of input in a row makes no output, push the next piece as the final one and nothing after it: data that had already ended is read as it was, data whose final block ends in that piece is read whole, and any other data is refused, so bytes after the end take no time growing with their square and the data is never cut short at a prefix. (SPEC.md: Privacy, limits and security)

#### Scenario: Blocks that make nothing, lined up with the pieces

- **WHEN** Flate data makes some drawing, then about 70 KiB of empty blocks lined up with the 1 KiB pieces, then more drawing that zlib reads
- **THEN** the reader, the shared inflate with a cap and the first-bytes step each refuse it, in under a second, and none gives the first part alone

#### Scenario: Bytes after the end of Flate data

- **WHEN** a lone Flate stream is followed by 16 MiB of other bytes, or the last Flate step of `[/FlateDecode /RunLengthDecode /FlateDecode]` (a few hundred raw bytes) by about 63 MiB
- **THEN** each decodes to its content in under a second

#### Scenario: Bytes after the end, in the shared zlib steps

- **WHEN** the shared inflate with a cap, or the first bytes, are asked of zlib data followed by 16 MiB of other bytes
- **THEN** each finishes in under a second, with the same answer as for the data alone

### Requirement: Decode steps refuse sizes that would stretch memory

A predictor row over 1 MiB and LZW input over 256 MiB SHALL be reported as not decoded, and a step's output SHALL grow from small pieces made only when written to. (SPEC.md: Privacy, limits and security)

#### Scenario: A predictor row of 1 MiB and one byte

- **WHEN** a Flate stream has a PNG predictor whose rows are 1 MiB, and another whose rows are one byte longer
- **THEN** the first decodes and the second is reported as not decoded

#### Scenario: LZW past 256 MiB

- **WHEN** the LZW step of a chain is given more than 256 MiB
- **THEN** it is reported as not decoded before a code is read

#### Scenario: A small stream

- **WHEN** a small stream, alone and in a two-step chain, is decoded with every buffer the reader makes counted
- **THEN** none is over 4 KiB and they come to under 64 KiB, as a step's pieces start at 4 KiB and are made only when written to

### Requirement: Drawing instructions are read with certainty or left

The content reader SHALL read a decoded stream in two streaming passes by ISO 32000 7.2 and 7.8.2, with constant state and no list of tokens or edits. The first pass SHALL check the stream and work out the edited length; the second SHALL write the edited copy into a buffer of exactly that length. At the first doubt the whole stream SHALL be left as it was. (SPEC.md: Privacy, limits and security; What we are building, rule 4)

#### Scenario: Bounded memory on a large stream

- **WHEN** a 64 MiB stream of `q ` is read with no edit, and again with an editor that replaces every `q` with ` q `, measured with Node's `arrayBuffers` and `heapUsed`
- **THEN** the reader's own growth beyond the decoded stream and the edited copy stays under 16 MiB, and no array of tokens is built

#### Scenario: Valid input is never doubt

- **WHEN** a stream holds any of the 73 operators with their operands, `[(a)-20(b)]TJ`, `/a/b`, `<</MCID 0>>BDC`, `true`, `false`, `null`, CR-only and CRLF line ends, FF as whitespace, comments mid-line and inside arrays, names with `#xx`, 32 mixed levels of arrays and dictionaries, or nothing at all
- **THEN** it is not doubt, and the editor sees exactly the operators and operand runs written, an array or dictionary as one operand

#### Scenario: Generated streams

- **WHEN** a seeded generator builds random valid token sequences, with and without spaces wherever tokens may touch
- **THEN** the operators and runs the reader reports equal the ones the generator built

### Requirement: What counts as doubt

Doubt SHALL include: a control or non-ASCII byte outside a string or inline data; a name byte outside 0x21–0x7E; a regular-byte run that is not a number, name, `true`, `false`, `null` or Table A.1 operator, inside `BX`/`EX` too; braces, a stray `)` or `>`; anything open, or operands waiting, at the end; nesting past 32; an operator in an array or dictionary; `ID`/`EI` outside `BI`; unbalanced `BX`/`EX`; an edited stream past 3 × 64 MiB. (SPEC.md: Privacy, limits and security)

#### Scenario: Glued tokens

- **WHEN** a stream holds `0.5 0.5 0.5rg`, `ETQ` or `1.2.3`
- **THEN** it is read as doubt and left byte for byte

#### Scenario: Each doubt case

- **WHEN** a stream holds a NUL or other control byte, a byte over 0x7F outside a string, `/A\0rg`, `{`, `}`, a stray `)`, a lone `>`, an unterminated string, array or dictionary, an unbalanced `]` or `>>`, 33 nested levels, `[ 1 rg ]`, `<< /A q >>`, `ID` or `EI` with no `BI`, `BX` with no `EX`, `EX` with no `BX`, a hex string with a byte that is not a hex digit, a name with a bad `#` or `#` at its end, a malformed number (`.`, `+`, `-.`, `1e5`, `--1`), or operands with no operator after them
- **THEN** each is read as doubt and left byte for byte

#### Scenario: Unknown operators inside BX and EX

- **WHEN** a stream holds `BX 1 0 0 rgx EX` or `BX Qf EX`, which PDF.js was drawn reading as `rg` and as `Q` then `f`
- **THEN** each is read as doubt and left byte for byte

#### Scenario: An edit that grows too much

- **WHEN** an editor's edits would make a stream longer than 3 × 64 MiB
- **THEN** the first pass reads it as doubt as soon as the length passes that, asks the editor nothing more, and no buffer for the edited copy is allocated

### Requirement: Dictionaries hold keys and values in pairs, and numbers are short

Inside `<< >>`, the content reader SHALL take a name key and then exactly one value, in turn, and read anything else as doubt; a number over 32 bytes SHALL be doubt. (SPEC.md: Privacy, limits and security)

#### Scenario: A dictionary key with no value

- **WHEN** a stream holds `/P <</A>> BDC 1 0 0 rg 0 0 9 9 re f EMC`, which PDF.js was drawn reading as nothing at all
- **THEN** it is read as doubt and left byte for byte

#### Scenario: Keys and values out of turn

- **WHEN** a stream holds `<</A>>`, `<</A 1 /B>>`, `<<1 /A 2>>` or `[<</A>>]`
- **THEN** each is read as doubt and left byte for byte

#### Scenario: A long number

- **WHEN** a stream holds a number of 33 bytes, or of 60 MiB
- **THEN** it is read as doubt, and nothing of it is copied

### Requirement: Inline pictures are stepped over only where every reader agrees

The content reader SHALL step over an inline picture (`BI … ID data EI`) only when its end found from its own size or end mark is the end PDF.js and every other reader's rule would find, and read it as doubt otherwise. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: A clear inline picture

- **WHEN** a stream holds `q 1 0 0 rg BI /W 2 /H 1 /BPC 8 /CS /G ID ab EI Q 0 1 0 rg`, or the same with `/F []`
- **THEN** the picture is stepped over and the operators on both sides of it reach the editor

### Requirement: The inline picture's dictionary and data end

The dictionary SHALL be name keys each with one name, number, boolean, array or dictionary; `W`, `H`, `BPC` whole numbers; `CS` and `BPC` given unless `/IM true`, which takes no `CS`. One whitespace byte, not CR LF, SHALL follow `ID`. With no filter the data SHALL be `H × ceil(W × BPC × n / 8)` bytes, without overflow; ASCIIHex SHALL end at the first `>`, ASCII85 at the first `~`, then `>`. Other filters, named colour spaces, a wrong `/L` SHALL be doubt. (SPEC.md: Privacy, limits and security)

#### Scenario: ASCII85 with a stray tilde

- **WHEN** an inline picture with `/F /A85` has a `~` not followed by `>`, or a second `~`
- **THEN** the stream is doubt and left byte for byte

#### Scenario: A size that would overflow

- **WHEN** an inline picture's `W`, `H` and `BPC` multiply past what the stream holds or past the largest safe whole number
- **THEN** the stream is doubt, worked out with no overflow

#### Scenario: A dictionary that is not clear

- **WHEN** an inline picture's dictionary has a key that is not a name, a key with no value, a key twice or in its short and long forms, `/IM true` with `/CS`, no `CS` or no `BPC` without `/IM true`, or `/W 2.0`
- **THEN** the stream is doubt and left byte for byte

#### Scenario: Other filters

- **WHEN** an inline picture has `/F /Fl`, `/F /DCT`, `/F [/A85 /Fl]`, a named colour space such as `/CS /CS0`, CR LF after `ID`, or a `/L` that disagrees with its data
- **THEN** the stream is doubt and left byte for byte

### Requirement: What follows an inline picture

After the data come optional whitespace, `EI`, and a space, LF, CR or the end, with no earlier `EI` in the data followed by whitespace (NUL included), a delimiter or the end. With no filter, PDF.js's three-state scan from the first data byte SHALL reach the real `EI` first, and its look-ahead SHALL accept it: 15 printable bytes, then an operator within 75 bytes after only numbers and names, with PDF.js's count, or only whitespace to the end. (SPEC.md: Privacy, limits and security)

#### Scenario: A false end inside the data

- **WHEN** an inline picture's data holds `xEI ` or `EI` before a NUL, a tab, a delimiter or the stream's end, before its real end
- **THEN** the stream is doubt and left byte for byte

#### Scenario: Data ending in E or EI

- **WHEN** an inline picture with no filter is `ID EEI Q …` with `/W 1`, or `ID aEEI Q …` or `ID EIEI Q …` with `/W 2`, which PDF.js was drawn missing the real end of
- **THEN** the stream is doubt and left byte for byte

#### Scenario: Where PDF.js would read on

- **WHEN** a clear inline picture's `EI` is followed by a tab, a form feed, a NUL or `/`, or, with no filter, by a byte outside printable ASCII within 15 bytes, or by a comment, string, `true`, `false` or `null` before the next operator
- **THEN** the stream is doubt and left byte for byte, because PDF.js may take a different end there

### Requirement: Streams in sequence

Each of a page's content streams SHALL be read on its own and end with nothing open and no operands waiting; one not the page's last SHALL also end at a token boundary, not in a comment, with any inline look-ahead inside it. A caller SHALL leave every content stream of a page when one has doubt, and a shared one for every page. A stream reached from several places SHALL be read once with its strictest place: not last, last, alone. (SPEC.md: Privacy, limits and security)

#### Scenario: A token split between streams

- **WHEN** a page's two content streams split a number, an operator, a string or a dictionary between them, or the first ends with operands waiting
- **THEN** the first stream is doubt, and the test-only caller leaves both streams byte for byte

#### Scenario: A comment across streams

- **WHEN** a page's first content stream ends with `% note` and no line end, and the second begins with `1 0 0 rg`
- **THEN** the first stream is doubt, and both are left byte for byte

#### Scenario: The last stream

- **WHEN** a page's last content stream, or a form read alone, ends with a comment and no line end, or with `Q`
- **THEN** it is not doubt for that reason

#### Scenario: A shared stream

- **WHEN** one stream is a page's first content stream and also read alone elsewhere
- **THEN** it is read once, by the rules for a stream that is not the last

### Requirement: Edits are local and every other byte is kept

The content reader SHALL take a caller's editor, which names its operators and, for each, from the operator and its run alone, gives text to put before the operands, in place of them, in place of the operator and after it, or says doubt. Pieces SHALL be whole tokens between spaces, or empty to remove. The reader SHALL ask the same in both passes, copy every other byte unchanged, and hold no rule about any tool's purpose. (SPEC.md: Rules for the code, 2; Definition of done, Each tool)

#### Scenario: A test-only editor

- **WHEN** a test-only editor that replaces `w` (after one number) with ` w 2 w `, puts ` h ` after `re`, replaces the operands of `cs` and removes `d0` commands is run over a stream that also holds strings, comments, an inline picture and operators it does not name
- **THEN** the edited stream differs from the original only at those operators, its length is the one worked out in the first pass, and PDF.js reads the same text at the same places from a page drawn with it

#### Scenario: The whole run, summarised

- **WHEN** `sc` is preceded by six operands, a name first and five numbers
- **THEN** the editor sees a count of 6, 5 numbers, the name's kind in the summary, and the last four operands' kinds and spans

#### Scenario: Edits that do not count

- **WHEN** a stream's only edits are marked as not counting
- **THEN** the reader says how many edits it made and that none of them counts, so a caller can leave the stream unwritten

#### Scenario: An editor that says doubt

- **WHEN** the editor says doubt for one operator
- **THEN** the whole stream is left byte for byte

#### Scenario: A piece that could join or open a token

- **WHEN** an editor gives a piece that does not start and end with a space, holds `%`, `(`, `<`, `[` or `BI`, or replaces the operands of an operator that has none
- **THEN** the reader refuses it as a programming error with a fixed sentence, in both passes, and no edited copy is made

#### Scenario: An editor that answers differently the second time

- **WHEN** an editor gives a longer piece in the second pass than in the first
- **THEN** the reader refuses with its fixed sentence, not a range error, and no edited copy is given

#### Scenario: No edit

- **WHEN** a stream is read with certainty and the editor asks for no change
- **THEN** the reader says it is unchanged and allocates no edited copy

#### Scenario: Names read as qpdf reads them

- **WHEN** the editor reads the names `/A#20B`, `/C#e9` and `/D#c3#a9`, and a name of 128 bytes or 60 MiB
- **THEN** it gets the first and last as qpdf's JSON keys write them, and nothing for `/C#e9`, which is not valid UTF-8, or for the long names, which are never copied

### Requirement: Removal empties a command whole

An edit SHALL remove a command only by giving empty operands and an empty operator together, or an empty operator for an operator with no operands; an empty operands or operator alone SHALL be refused as a programming error with the pieces' fixed sentence. (SPEC.md: Rules for the code, 2)

#### Scenario: Half a removal

- **WHEN** an editor empties the operands of `1 0 0 rg` but keeps its operator, or empties its operator but keeps its operands
- **THEN** the reader refuses it with its fixed sentence, and no edited copy is made

### Requirement: A page with too much drawing on it

The shared content reader's module SHALL hold an error, known to the worker by its name `PageTooLarge`, that carries the number of the page whose drawing instructions decode past 64 MiB, a whole number from 1 up, and a fixed, neutral message that holds no page text, name or value. (SPEC.md: Privacy, limits and security; States every tool handles, Failed)

#### Scenario: The error carries its page

- **WHEN** `PageTooLarge` is made for page 14
- **THEN** its name is `PageTooLarge`, its `page` is 14 and its message is "A page has too much drawing on it to work on here."

#### Scenario: A page number that is not a page

- **WHEN** it is made with 0, 1.5, −3, `NaN` or a number past the largest safe whole number
- **THEN** it refuses with a plain error and no `PageTooLarge` is made

### Requirement: Fixed sentences only

Every error the content reader and the shared zlib steps throw SHALL have a fixed sentence that holds nothing from the stream, the file or the caller's data. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: Every thrown sentence is on the list

- **WHEN** a test makes each of the modules' errors happen
- **THEN** each message equals one sentence of the fixed list written in the test

### Requirement: Shared zlib steps

Every zlib stream an engine writes, whole, in bands or row by row, SHALL go through one shared streaming writer in one shared engine file, so the rule in "Zlib data every reader reads alike" is written once. No other engine file SHALL make the compressor or write a zlib header or an Adler-32 after deflated data, except Repair PDF's one constant, empty Flate stream; reading an Adler-32 to check stored data is allowed. (SPEC.md: Rules for the code, 2; Repo layout)

#### Scenario: The tools that use them give the same files

- **WHEN** Image to PDF and Sign PDF run on every file in `tests/fixtures/` after this change
- **THEN** each output is byte for byte the output before it, encrypted outputs compared after decrypting and the trailer `/ID` aside

#### Scenario: One writer

- **WHEN** a unit test reads every file under `src/engines/`
- **THEN** only the shared zlib file makes fflate's streaming compressor or writes a zlib header or an Adler-32 after deflated data, apart from Repair PDF's constant empty Flate stream, and Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF and Extract images all write their Flate data through the shared writer

#### Scenario: Data given in pieces

- **WHEN** the shared writer is given seeded two-valued data whole, in pieces of 1 byte, 1,000, 8,193, 32,768, 65,536, 70,000 and 163,841 bytes and 1 MiB, data two-valued only after its first 40,000 bytes, and empty data, at each level it is used at
- **THEN** Node's zlib inflates every result to the data, the writer hands on no piece of a first attempt before the start of the data has been checked, it checks no more than the first 32 KiB, and data two-valued only after 40,000 bytes is never written again

#### Scenario: Data with no zero byte at its start

- **WHEN** the shared writer is given data with no zero byte in its first 32 KiB, such as drawing instructions or a document scan with no pure black
- **THEN** it writes exactly what the compressor writes, with no check, and nothing held back once the first 32 KiB have come

#### Scenario: A first try of at most 64 KiB

- **WHEN** the shared writer is given 1 KiB and then 4 MiB of data holding zero bytes near its start
- **THEN** the compressor is given at most 64 KiB in all before the start has been checked, and the rest only after

#### Scenario: A stream given a known length

- **WHEN** a caller tells the shared writer the stream's length, and then pushes more data than that, or ends it short of that
- **THEN** the writer throws a fixed sentence that holds nothing of the data; a known length of at most 32 KiB gives one stored block

#### Scenario: More data after the end

- **WHEN** the shared writer is given data after its last piece
- **THEN** it throws a fixed sentence that holds nothing of the data

### Requirement: Shared capped inflating

Inflating with a cap SHALL live in the same shared engine file and SHALL behave exactly as before it moved. A step SHALL give back the first bytes of zlib data and stop there as a success, however large the data, and give nothing for data without a zlib header or with fewer bytes; it SHALL ignore predictors, which its caller must refuse. (SPEC.md: Rules for the code, 2; Repo layout)

#### Scenario: The start of a large stream

- **WHEN** the first 20 bytes are asked of a Flate-compressed colour profile larger than 128 bytes, and of zlib data that inflates past 256 MiB
- **THEN** the 20 bytes come back, and inflating stops once they are made

#### Scenario: Not zlib data, or too short

- **WHEN** they are asked of raw deflate data with no zlib header, or of zlib data that inflates to 12 bytes
- **THEN** nothing comes back

### Requirement: The content reader loads late

The content reader and the shared zlib steps SHALL never be in the worker's own file, and no component, hook, page or layout SHALL import a value from them or load them. (SPEC.md: Rules for the code, 3 and 4)

#### Scenario: The worker file is checked

- **WHEN** `npm run check:worker` runs on the built site
- **THEN** it fails if the worker file holds a fixed sentence of the content reader or of the shared zlib steps

#### Scenario: A component imports the reader

- **WHEN** a file under `src/components/`, `src/hooks/`, `src/pages/` or `src/layouts/` imports a value from `src/engines/content` or `src/engines/zlib`, or loads one with `import()`
- **THEN** lint fails, by the rules that already cover every file under `src/engines/`

### Requirement: How WebP and TIFF to PDF reads pictures

WebP and TIFF to PDF SHALL read TIFF with our own engine code within fixed bounds and decode WebP with the browser's own decoder in the tool worker, never on the page's own thread. It SHALL NOT decode HEIC until the owner revisits the decision of 29 Nov 2026. (SPEC.md: Rules for the code, 2 and 3; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: A TIFF is converted

- **WHEN** a TIFF page is converted
- **THEN** it is read and unpacked by the engine's own code in the tool worker, with no library added

#### Scenario: A WebP is converted

- **WHEN** a WebP is converted
- **THEN** it is decoded by the browser's image decoder inside the tool worker

#### Scenario: A HEIC decoder is proposed

- **WHEN** a change would add a HEIC decoder to this tool
- **THEN** the change is blocked until the owner revisits the decision of 29 Nov 2026

### Requirement: An engine may draw its own thumbnails

An engine whose thumbnails are pictures MAY offer an optional hook that draws a thumbnail for a file it knows, through the worker's `tools`; other files SHALL fall back to the shared JPG and PNG drawer. The draw set SHALL NOT change, and no code SHALL be fetched by a dynamic import chosen from a file's type. (SPEC.md: Rules for the code, 4; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: Image to PDF's draw set

- **WHEN** a JPG is picked on `/jpg-to-pdf` after this change
- **THEN** the same thumbnail files are fetched as before

#### Scenario: The build is checked

- **WHEN** `check:worker` runs
- **THEN** it fails on any dynamic `import()` in engine or thumbnail code, on any `import()` in `tool.worker.ts` other than the listed ones (fflate, qpdf and its WebAssembly, PDF.js's data, pdf-lib, `pdfjs-dist`, the engine table by tool id, and the two thumbnail drawers), and on any file under `src/workers/` importing from `src/tools/`

#### Scenario: An outcome the engine did not declare

- **WHEN** an engine that does not declare `too-large` gives that outcome
- **THEN** the worker refuses it as an engine failure, and the registry test fails a tool whose words and declared outcomes do not match

### Requirement: A picture's size is read before it is decoded

Before any picture is decoded, for a thumbnail or a job, its width and height SHALL be read from its header, and the decoder SHALL be given nothing whose header is missing, damaged, or disagrees with its frame. (SPEC.md: Privacy, limits and security)

#### Scenario: A WebP whose frame disagrees with its canvas

- **WHEN** an extended WebP's canvas size differs from its picture's frame size
- **THEN** it is refused as damaged, and the browser's decoder is never given it

### Requirement: Zlib data every reader reads alike

Every zlib stream an engine writes SHALL be read whole, and to exactly the data the engine meant, by a strict zlib reader (one that refuses a back-reference past the start of the data), not only by PDF.js. (SPEC.md: Definition of done, "Each tool": "Produces a correct result for every file in the test set", "opens without warnings in Chrome, Firefox, Adobe Reader and macOS Preview"; What we are building, rule 4)

#### Scenario: WebP and TIFF to PDF on a picture with see-through parts

- **WHEN** WebP and TIFF to PDF converts `tests/fixtures/webp-tiff/rgba-associated.tif`
- **THEN** every `/FlateDecode` stream in the new file, the soft mask included, is inflated by Node's zlib without an error and gives the picture's samples and alpha, which before this change Node's zlib refused ("invalid distance too far back")

#### Scenario: Black-and-white pictures and see-through masks

- **WHEN** WebP and TIFF to PDF converts at least 30 seeded black-and-white lossless WebPs, WebPs whose alpha is only 0 or 255, black-and-white 8-bit TIFFs and RGBA TIFFs whose alpha is only 0 or 255
- **THEN** every `/FlateDecode` stream in every new file is inflated by Node's zlib to its samples, where before the change 13 to 25 of every 30 such files held a refused stream

#### Scenario: Compressing black-and-white scans

- **WHEN** Compress PDF, and Compress to a target size at 100 KB and 500 KB, run on at least 30 seeded PDFs each holding a large black-and-white scan stored without loss
- **THEN** every job gives its file, none stops with "qpdf could not write the new file", and every `/FlateDecode` stream in each new file is inflated by Node's zlib, where before the change 25 of every 30 jobs failed

#### Scenario: Grayscale PDF's edited drawing

- **WHEN** Grayscale PDF edits drawing instructions holding binary text codes and black-and-white inline pictures, and runs on every file in `tests/fixtures/`
- **THEN** every `/FlateDecode` stream in each new file is inflated by Node's zlib

#### Scenario: Extract images' PNGs

- **WHEN** Extract images writes PNGs from every file in `tests/fixtures/` and from at least 300 seeded pictures of rows of two values
- **THEN** every PNG's `IDAT` data is inflated by Node's zlib to exactly the PNG's rows

#### Scenario: Every fixture loop reads strictly

- **WHEN** the unit tests run Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF or Extract images over the files in `tests/fixtures/`
- **THEN** each test inflates every `/FlateDecode` stream (or PNG `IDAT` data) of every output with Node's zlib, and fails on any refusal

#### Scenario: Built code, in the browser

- **WHEN** the end-to-end test converts `rgba-associated.tif` on `/tiff-to-pdf` in the built site and downloads the result
- **THEN** every `/FlateDecode` stream in the download is inflated by Node's zlib

### Requirement: A refused first attempt is written again

An engine SHALL never hand out any part of a stream that its own check found a strict reader would refuse. When the compressor's first attempt at a stream would be refused, the engine SHALL write the stream again with its first 32 KiB (or all of it, when shorter) stored and the rest compressed with those bytes as its history, which every reader reads. (SPEC.md: What we are building, rule 4; Privacy, limits and security, Browser tools)

#### Scenario: The data written again on a refusal

- **WHEN** the compressor's first attempt at a stream would be refused, including when fewer than 32 KiB of the stream had come before the refusal was found
- **THEN** the stream given starts with its first 32 KiB (or all of it, when shorter) stored, the rest compressed with those bytes as its history, Node's zlib reads it to the data, and nothing from the refused attempt was handed out

#### Scenario: The compressor library changes

- **WHEN** the installed `fflate` is any version but 0.8.3
- **THEN** a unit test fails with a sentence saying the strict-reader trials must be run again, and the reasoning that only the first 32 KiB can be refused (design of `fix-zlib-writer`) checked against the new version, before the version is changed in the test

### Requirement: Readable outputs keep their bytes or their data

Fixing refused streams SHALL change no output's decoded data, and SHALL change its bytes only where a stream was refused, where a stream holding a zero byte in its first 32 KiB first came in pieces of more than 64 KiB (compressed in two pieces, the same data), or for Extract images' PNGs holding more than 32 KiB of rows (which no longer begin with a stored block). (SPEC.md: Definition of done, "Each tool": "Leaves alone what it was not asked to change")

#### Scenario: Readable outputs do not change

- **WHEN** Compress PDF, Compress to a target size (all five targets), Grayscale PDF and WebP and TIFF to PDF run on every file in `tests/fixtures/` before and after this change
- **THEN** Compress PDF, Compress to a target size and Grayscale PDF give every output byte for byte as before (encrypted outputs compared after decrypting, the trailer `/ID` aside); WebP and TIFF to PDF gives every output byte for byte as before except `rgba-associated.tif`'s, whose refused mask is now readable, and outputs with a picture of more than 64 KiB holding zero bytes near its start, which hold the same decoded data within 1% of their size

#### Scenario: Extract images' PNGs hold the same rows

- **WHEN** Extract images runs on every file in `tests/fixtures/` before and after this change
- **THEN** every PNG holds exactly the same rows (each inflated by Node's zlib), PNGs of at most 32 KiB of rows are byte for byte as before, and larger PNGs may differ in bytes and be smaller

### Requirement: A form's fields reach the page in one shape

An engine that declares form fields SHALL give, for every file it reads as ready, its page count, at most 2,000 field descriptions in page order, and a form key of 16 lowercase hexadecimal characters. Each description SHALL be a text box, check box, radio group, drop-down, or a field left as it is with one of five reasons, with a label, a page, and optionally its later pages and a required mark. Nothing else SHALL cross to the page. (SPEC.md: Rules for the code, 2 and 3)

#### Scenario: What the page receives

- **WHEN** a test engine that declares form fields reads a file as ready
- **THEN** the page receives the page count, the field descriptions and the form key, and no export word, state name, object number or field name beyond each label

### Requirement: Both sides check a reading outcome

The limits SHALL be written once, in one plain module. The worker, before it posts, and the page, before it takes the reading, SHALL accept a reading outcome only in exactly its shape and within those limits; any other outcome SHALL end the read as the engine's failure. Only an engine that declares form fields MAY give fields or a turned-away reason, and it SHALL give fields with every ready outcome. (SPEC.md: Rules for the code, 3; Privacy, limits and security, Browser tools)

#### Scenario: A well-formed outcome

- **WHEN** a test engine that declares form fields gives a ready outcome of one field of each kind within every limit
- **THEN** the worker posts it and the page takes it, exactly as given

#### Scenario: A limit passed by one

- **WHEN** the outcome holds 2,001 fields, a label of 201 characters, a text box whose limit is 0 or 1,001, a current value longer than its limit, 501 choices in one field, 20,001 choices in all, 21 "also on" pages, an "also on" page not after the field's own page, past the page count or out of order, a field on an earlier page than the one before it, a chosen choice past the last, a required mark other than true, or a form key that is not 16 lowercase hexadecimal characters
- **THEN** the worker does not post it and the read ends as the engine's failure, and the page's own check refuses the same outcome

#### Scenario: Characters the mark cleaning replaces

- **WHEN** a label or a choice word is empty, or a label, a current value or a choice word holds any character the shared mark cleaning replaces (U+0000 to U+0008, U+000B, U+000C, U+000E to U+001F, U+007F to U+009F, U+2028 to U+202E, U+2066 to U+2069, U+FFFE, U+FFFF, or an unpaired surrogate), or a tab, line feed or carriage return
- **THEN** the outcome is refused on both sides, and the same outcome checked twice in a row is refused both times

#### Scenario: Direction marks are accepted

- **WHEN** a label, a current value or a choice word holds U+200E, U+200F or U+061C
- **THEN** the outcome is accepted on both sides

#### Scenario: Holes and undefined keys

- **WHEN** the field list, an "also on" list or a choice list has a hole, or a field has an optional key present with the value `undefined`
- **THEN** the outcome is refused on both sides

#### Scenario: An extra key

- **WHEN** a field description or the outcome has a key that is not in its shape, such as an export word or an object number, or a field has an unknown kind, character rule or reason
- **THEN** the outcome is refused on both sides

#### Scenario: Undeclared fields

- **WHEN** an engine that does not declare form fields gives a ready outcome with fields, or a turned-away reason; or an engine that declares them gives a ready outcome without fields, or has no reader
- **THEN** the read ends as the engine's failure

#### Scenario: A several-line value

- **WHEN** a form engine reads a field whose current value holds a line feed, carriage return or tab
- **THEN** it gives that field as left as it is, never as a text box holding that value

#### Scenario: Every other tool

- **WHEN** every existing engine reads every file in `tests/fixtures/`
- **THEN** each outcome passes the worker's check unchanged, and no tool's behaviour changes

#### Scenario: A form's fields in parts

- **WHEN** a form engine gives fields (Fill a form's task 6.3)
- **THEN** the worker sends them in messages of at most 10, in order, then the outcome with an empty list and the number of parts; the page puts them back together, and a count that does not match, or more parts than 2,000 fields need, ends the read as the engine's failure

#### Scenario: The page's check in slices

- **WHEN** the page receives a form outcome
- **THEN** it checks the outcome's shape at once and every field in slices of about 8 ms, starting after one pause, with the same answers as the worker's one pass; a form the full check refuses ends the read as the engine's failure

### Requirement: Answers are checked again by the engine

A form tool SHALL send, with the job, only the changed answers as pairs of a field number (from 0, in list order) and a value, with the field count and the form key. One shared rule SHALL let an engine check them against its own reading before it writes; anything else SHALL make it refuse the job with the refused-answer error, whose message holds nothing of any answer, label or value. (SPEC.md: Rules for the code, 2; Privacy, limits and security, Browser tools)

#### Scenario: Answers the page made

- **WHEN** the page sends the answers its rules made for a test form, and the shared rule checks them against the same descriptions and form key
- **THEN** they are accepted, each text cleaned as it was sent: the same field count and form key, at least one answer, each field number once, in range and not a field left as it is, a text with no problem under its rule and limit (empty allowed), a check box true or false, and a radio group or drop-down the number of one of its choices

#### Scenario: Forged answers

- **WHEN** the answers name a field twice, a field past the last, a field left as it is, a value of the wrong kind, a choice past the last, a text with a refused character, a line break or one character too many, no answer at all, or a field count or form key that differs, or are not a plain array of pairs
- **THEN** the shared rule refuses them, and the refused-answer error's message holds none of the values sent

#### Scenario: The worker maps the refusal

- **WHEN** an engine throws the refused-answer error
- **THEN** the page is sent the `answer-refused` failure and nothing else from the error

### Requirement: PDF.js's work is bounded for each drawing

For each drawing (a thumbnail, a page drawn or measured, or its text), and for opening a file or finding a page, PDF.js SHALL refuse work before it passes 256 MiB unpacked, 512 MiB (536,870,912 bytes) of pictures at 4 bytes a pixel after PDF.js's own 16,777,216-pixel limit, 20,000,000 reading units or 8 MiB of field-name units, as design decisions 5 and 5a count them. A charge that is not finite or is negative SHALL refuse the drawing. (SPEC.md: Privacy, limits and security)

#### Scenario: A page drawing that unpacks to 1 GiB

- **WHEN** a 1 MB file whose page drawing unpacks to 1 GiB is drawn as a thumbnail
- **THEN** PDF.js stops unpacking it at the bound, within 2 seconds, without unpacking the rest

#### Scenario: A form field's drawing that unpacks to 1 GiB

- **WHEN** a page holds a widget whose own drawing unpacks to 1 GiB
- **THEN** the drawing is stopped at the same bound, whether the page is drawn with form values or without

#### Scenario: Sizes that would cancel a count

- **WHEN** a page draws a picture whose width is −1,000,000,000 or −10⁴⁰⁰, a soft mask of 0 by 10⁴⁰⁰, or a sampled function whose size is `1.` followed by 400 zeros, and then a form that unpacks to 1 GiB
- **THEN** the drawing is refused at the bad size, within 1 second, and the form is never unpacked

#### Scenario: Many large pictures or masks from little data

- **WHEN** a page draws 30 different 1-bit 4000 by 4000 grey pictures, or 100 different 4000 by 4000 picture masks
- **THEN** each picture is charged 64,000,000 bytes before its decoding, and the picture count is passed before more than its bound's worth is decoded

#### Scenario: Pictures PDF.js removes

- **WHEN** a page draws two 35-megapixel pictures, past PDF.js's own 16,777,216-pixel limit
- **THEN** the page draws as today and nothing is charged for them

#### Scenario: A page of phone photos

- **WHEN** a page draws six, or ten, 12-megapixel JPG photos
- **THEN** it is drawn as today, with nothing refused, whether the browser or PDF.js's own decoder decodes them

#### Scenario: A page of pictures past 512 MiB

- **WHEN** a page draws twelve 4096 by 4096 JPG pictures (67,108,864 bytes each at 4 bytes a pixel; eight fill 512 MiB exactly)
- **THEN** the picture count is passed at the ninth picture, before it is decoded, and the drawing step is told the drawing was past the bounds

#### Scenario: JPEG data that is not a picture

- **WHEN** a form XObject, or an embedded font file, is filtered with `/DCTDecode` and its 4 MB of data is a 32,000 by 32,000 frame
- **THEN** what PDF.js's JPEG decoder would make for the frame is charged to the unpacked count from the frame's header, before any of it is made, and the drawing is refused

#### Scenario: A JPEG picture whose frame asks more than its dictionary

- **WHEN** a picture's dictionary says 100 by 100 and its JPEG frame is 32,000 by 32,000, decoded by PDF.js's own decoder
- **THEN** what the frame asks past 12 bytes a drawn pixel is charged to the picture count before it is made, and the drawing is refused

#### Scenario: Many font dictionaries sharing one font file

- **WHEN** a page uses 5,000 font dictionaries, told apart only by their widths, that share one raw TrueType file
- **THEN** each translation is charged 4 bytes a byte of its data before the next is made, and the drawing is refused once the unpacked count is passed, with PDF.js's own memory rising by under 500 MB

#### Scenario: A mesh shading of many patches

- **WHEN** a 1 KB file draws a patch mesh of 16,000 patches
- **THEN** the points read and split are refused once they pass the bound, with PDF.js's own memory rising by under 500 MB

#### Scenario: A mesh shading whose data ends inside a patch

- **WHEN** a mesh shading's data ends part way through a patch
- **THEN** reading stops at the end of the data and the shading is drawn from the patches read, within 1 second

#### Scenario: Nested objects in one operand

- **WHEN** a page's drawing holds one operand of nested arrays holding 12 million empty dictionaries
- **THEN** parsing stops once the dictionaries pass the reading units, each dictionary counting 17, with PDF.js's own memory rising by under 500 MB

#### Scenario: A very long string or name

- **WHEN** a page's drawing holds a 100 MiB string, a 64 MiB hex string or a 100 MiB name
- **THEN** reading the token stops at 4 Mi characters for a string and 4,096 for a name, or sooner at the reading units, before the rest is held

#### Scenario: Long shared field names

- **WHEN** a page holds 800 widgets under one parent whose `/T` is 1 MiB long
- **THEN** PDF.js stops building names at the bound, before joining any name past it, for the page's widgets and for its walk of the document's fields alike

#### Scenario: A sampled function with a huge declared size

- **WHEN** a 1 KB file draws a shading through a sampled function that declares 12,000 by 12,000 samples
- **THEN** the samples are refused before any room is made for them, at 16 bytes a sample

#### Scenario: Sampled functions on many pages

- **WHEN** ten pages of a 40 KB file each draw their own sampled function of 28 million samples as thumbnails in one document
- **THEN** each page's samples are refused before they are made, and PDF.js's own memory rises by under 500 MB over all ten

#### Scenario: A character map declaring millions of entries

- **WHEN** a 1 KB file's font holds an embedded character map with one range of 16,777,215 entries
- **THEN** the entries are refused before they are made, at 64 bytes an entry, with the browser's memory rising by under 100 MB

#### Scenario: A PostScript function program

- **WHEN** a shading's Type 4 function program is 16 MiB of `1 pop `
- **THEN** the program is refused before it is parsed, since it is over 64 KiB, within 1 second

#### Scenario: Many annotations from little data

- **WHEN** a 6 MB file's page holds 250,000 small annotations in one object stream, sharing one drawing
- **THEN** the object stream's entries and the annotations made are counted, and the drawing is refused with PDF.js's own memory rising by under 500 MB

#### Scenario: Structures whose headers ask for more than their dictionary

- **WHEN** a 100 by 100 picture's JBIG2 page information, JBIG2 symbol dictionary, or fax `/Columns` and `/Rows` ask for 60,000 by 60,000 or for 2³² symbols
- **THEN** the size the header asks for is charged before the decoder runs, and the drawing is refused

#### Scenario: Cross-reference entries from little data

- **WHEN** a file's cross-reference stream holds 4 million one-byte entries
- **THEN** opening is refused once the entries pass the reading units, at 8 each

#### Scenario: One small form drawn a million times

- **WHEN** a page's drawing draws one small unfiltered form 1,000,000 times
- **THEN** drawing stops once the forms drawn pass the reading units, after about 40,000 forms

#### Scenario: Text read through a form drawn many times

- **WHEN** a page's text is read and its drawing draws a small form holding text 4 million times
- **THEN** reading stops once the forms read pass the reading units, within 3 seconds

#### Scenario: Very short instructions

- **WHEN** a page's drawing is 64 MiB of `0 0 m`
- **THEN** drawing stops once 20,000,000 reading units have been used

#### Scenario: At the bound

- **WHEN** a page's drawing unpacks to 120 MiB of spaces through the browser's inflater, which counts 240 MiB
- **THEN** it is drawn as it is today, with nothing refused

### Requirement: When the counts start afresh

The drawing counts SHALL start afresh only when a drawing starts, when a page is asked for while no drawing runs, or when a file is opened, and SHALL use the same bounds outside drawings, whatever the file's size. Once one bound is passed, every count SHALL refuse until the counts start afresh. (SPEC.md: Privacy, limits and security)

#### Scenario: A page dictionary that is a bomb

- **WHEN** a 49 KB file's page dictionary, in a packed object stream, holds 12 million empty dictionaries
- **THEN** finding the page stops at the reading bound, and the page is treated as past the bounds

#### Scenario: The same bomb behind padding

- **WHEN** the same page dictionary sits behind 100 MB of padding
- **THEN** finding the page stops at the same reading bound, with no allowance for the file's size, and PDF.js's own memory rises by under 500 MB

#### Scenario: A very large ordinary file

- **WHEN** the 120,000-page test file is opened, taking 12,360,203 reading units
- **THEN** nothing is refused, and every page drawn starts its own counts from nothing

#### Scenario: One bound passed, then another asked

- **WHEN** a drawing passes the unpacked bound and then reads an object, builds a field name or draws a picture
- **THEN** each of those is refused at once, and the next drawing starts its counts afresh

#### Scenario: A page asked for after a refused drawing

- **WHEN** page 2 of a three-page file passes a bound and page 3's dictionary has not yet been read
- **THEN** asking for page 3 starts the counts afresh and page 3 is drawn

#### Scenario: Work after a drawing has ended

- **WHEN** pictures of a drawing are still being decoded after its last task has finished
- **THEN** their cost is counted in that drawing until the next drawing starts

#### Scenario: Reading a page's text and annotations

- **WHEN** a page's text or its annotations are read rather than drawn
- **THEN** the same counts apply to that reading

### Requirement: What PDF.js keeps for a document is bounded

PDF.js SHALL keep a count for each document, started afresh only when a file is opened, of what it keeps across drawings (design decision 4: cached objects, cross-reference entries, annotations, character-map entries, translated fonts, Type 3 glyphs, cached functions). Past 32,000,000, any step that would add to it SHALL be refused, and a page that needs nothing new kept SHALL still draw. The drawing step SHALL open one document at a time. (SPEC.md: Privacy, limits and security)

#### Scenario: Large page dictionaries over many thumbnails

- **WHEN** ten pages of a 69 KB file, each with a page dictionary holding 2 million empty dictionaries in its own object stream, are drawn as thumbnails in one document
- **THEN** the pages past the document's count get no thumbnail, and PDF.js's own memory rises by under 500 MB over all ten

#### Scenario: Large annotations over many thumbnails

- **WHEN** ten pages of a 69 KB file, each with one annotation holding 2 million empty dictionaries, are drawn as thumbnails in one document
- **THEN** each annotation past the document's count is refused, and PDF.js's own memory rises by under 500 MB over all ten

#### Scenario: Fonts over many thumbnails

- **WHEN** ten pages of a 2.8 MB file, each with 1,500 font dictionaries sharing one raw TrueType file, are drawn as thumbnails in one document
- **THEN** the translations past the counts are refused, and PDF.js's own memory rises by under 500 MB over all ten

#### Scenario: Type 3 glyphs over many thumbnails

- **WHEN** ten pages of a 162 KB file, each with its own Type 3 font whose glyph holds 4 million operators, are drawn as thumbnails in one document
- **THEN** each glyph is charged to the document's count, 8 for each reading unit it used, the glyphs past it are refused, and PDF.js's own memory rises by under 500 MB over all ten

#### Scenario: A second document while one is open

- **WHEN** the drawing step is asked to open a document while another it opened is not yet closed
- **THEN** it refuses with a fixed error, and the open document's count is unchanged

#### Scenario: A long session on a very large ordinary file

- **WHEN** every page of the 120,000-page test file is drawn as a thumbnail in one document
- **THEN** nothing is refused, the document's count staying under half its bound

#### Scenario: A new document

- **WHEN** Crop PDF or PDF to text opens the file again for its next run of 2,000 pages
- **THEN** the document's count starts afresh

### Requirement: Nothing made from a refused step is kept

What PDF.js makes while a bound is passed (a stand-in font, a picture marked as missing, field objects, annotations, layers or any value it works out once) SHALL NOT be used by a later drawing of the same document: it SHALL be made again, and charged again, or refused. A page that passed a bound SHALL be refused again by the drawing step for the rest of that document. (SPEC.md: Privacy, limits and security)

#### Scenario: A font shared by two pages, refused on the first

- **WHEN** pages 1 and 2 share one embedded TrueType or Type 3 font, and page 1 passes a bound while the font is translated or its glyph is read, but page 2 alone does not
- **THEN** page 2 drawn or measured after page 1 in the same document is the same as in a fresh document, with its text

#### Scenario: A font that alone passes a bound

- **WHEN** pages 1 and 2 share a font whose translation or glyph alone passes a bound
- **THEN** both pages are refused, never drawn or measured without the font's text

#### Scenario: A picture shared by three pages, refused on the second

- **WHEN** pages 1, 2 and 3 draw one picture, and page 2 passes a bound while the picture is decoded
- **THEN** pages 1 and 3 are drawn and measured with the picture, as in a fresh document

#### Scenario: A page drawn again

- **WHEN** a page that passed a bound is drawn, drawn whole or measured again in the same document
- **THEN** it is refused again, never drawn from what PDF.js kept of it, such as its annotations

#### Scenario: The layers read after a refused step

- **WHEN** a step passes a bound and PDF.js is then asked for the file's layers before a new drawing starts
- **THEN** the layers are read with counts of their own, or refused, and never given as "no layers", so a hidden layer is never shown

#### Scenario: A layer list that itself passes a bound

- **WHEN** a file's list of layers passes a bound (an indirect `/OCGs` of one hidden group and 40,000 nulls, at a reading bound of 20,000)
- **THEN** opening the file is refused with `PageTooLarge` carrying no page, and no page is ever drawn or measured with the hidden layer shown

### Requirement: Pictures unpack only what they show

A picture whose size PDF.js knows SHALL stop unpacking once it has the bytes it shows, and the browser's own inflater SHALL be given packed data in pieces of at most 16 KiB, each only when the last has been taken, so it never unpacks a whole stream at once. What every picture shows SHALL NOT change. (SPEC.md: Privacy, limits and security; Definition of done, "Leaves alone what it was not asked to change")

#### Scenario: A picture whose data unpacks to 1 GiB

- **WHEN** a page draws a 1,000 by 1,000 RGB picture whose data unpacks to 1 GiB
- **THEN** it is drawn exactly as today, unpacking about 3 MB, with no bound reached

#### Scenario: The shared picture bomb

- **WHEN** a thumbnail of `compress-flate-bomb.pdf` is drawn
- **THEN** it is the same picture as today, and under 1 MiB is unpacked where 100 MB is today

#### Scenario: Chromium's inflater

- **WHEN** a 1 MB page drawing that unpacks to 1 GiB is drawn in Chromium
- **THEN** the browser's memory rises by under 300 MB, where it rises by about 2.2 GB today

### Requirement: The drawing step learns of a drawing past the bounds

When a drawing passes a bound, PDF.js SHALL tell the drawing step once, before that drawing ends, through the helper-data messages of that drawing's document, asking for no data and ignoring any failure. The drawing step SHALL count this apart from refused helper data: a thumbnail gives no picture, a measured page is not safe to measure, and a page drawn whole or read for text stops with `PageTooLarge` carrying its page. (SPEC.md: States every tool handles, Failed)

#### Scenario: A thumbnail past the bounds

- **WHEN** any of the crafted files above is chosen on a PDF tool's page
- **THEN** its thumbnail gives no picture, the file stays listed, and the page keeps responding

#### Scenario: Several pages, one past the bounds

- **WHEN** only page 2 of a three-page file passes a bound
- **THEN** pages 1 and 3 get their thumbnails and page 2 gets none

#### Scenario: Drawing a page whole

- **WHEN** a page drawn whole, or read for its text, passes a bound
- **THEN** the drawing step fails with `PageTooLarge` carrying that page's number, and no picture or text of that page is given

#### Scenario: Opening a file past the bounds

- **WHEN** PDF.js passes a bound while opening a file
- **THEN** the document is closed and opening fails with `PageTooLarge` carrying no page, which the worker reports as `page-too-large` with no page

#### Scenario: A page that cannot be found

- **WHEN** finding page 3 passes a bound (its page dictionary is past the bounds)
- **THEN** the step on page 3 fails with `PageTooLarge` carrying page 3, as for its drawing

#### Scenario: Refused helper data is still told apart

- **WHEN** `chinese-unembedded.pdf` is drawn, measured or read
- **THEN** its refused character map is counted as today and no bound is reported

#### Scenario: Ordinary files

- **WHEN** every page of every file in `tests/fixtures/` is drawn as a thumbnail, drawn whole, measured and read for text
- **THEN** no bound is reported and every picture, measurement and text is the same as before this change

#### Scenario: Words in the signal and errors

- **WHEN** a bound is passed
- **THEN** the signal and every error made by the guard carry only fixed text, never anything from the file

### Requirement: The guarded PDF.js worker

The site SHALL ship PDF.js's worker from the pinned package with these guards added at build time by one function that takes only the bounds and fails the build when any place is not found the expected number of times, in order; unit tests SHALL run the same function. The shipped file SHALL keep PDF.js's licence notice and version lines, say it was changed, and its added code SHALL make no request. (SPEC.md: Architecture and tech stack; Rules for the code, 3 and 4)

#### Scenario: PDF.js changes under the guard

- **WHEN** a PDF.js version is installed in which one of the guarded places reads differently or appears a different number of times
- **THEN** the build and the unit tests fail, naming the place

#### Scenario: The built site

- **WHEN** `npm run check:worker` runs on the built site
- **THEN** it fails unless exactly one PDF.js worker file is built, holding the guards, the licence notice, the version lines and the changed-file notice, the tool worker starts it, it holds no measuring hooks, and its counts of `fetch`, `XMLHttpRequest`, `import(`, `new URL` and `import.meta.url` equal those of PDF.js's own minified worker

#### Scenario: The files fetched after a pick

- **WHEN** a file is picked on any PDF tool's page, an ordinary file or one past the bounds
- **THEN** the same files are fetched as before this change, PDF.js's worker under its new name, whatever the file holds, and no request carries anything from the file

### Requirement: Form field drawings are unpacked by our own decoder

The form tools' shared field-drawing reads SHALL ask one fresh qpdf, in one call, only for the raw data of the drawings they name, and SHALL unpack each drawing with the site's shared strict decoder, every byte counted against the caller's budget as it is made. qpdf SHALL never unpack a field drawing for these reads. A drawing the decoder does not take SHALL be reported as not read. (SPEC.md: Privacy, limits and security; Rules for the code, 2)

#### Scenario: Stated sizes past the budget

- **WHEN** the drawings named state more raw data together than the budget, or any of them has a `/Length` that is not a direct whole number from 0 up (a reference, a string, a negative number or a fraction)
- **THEN** the reads report it over the budget without asking qpdf for any data, still starting their one fresh qpdf, and otherwise qpdf's file is capped at the stated sizes as base64, plus room for each drawing's dictionary as qpdf writes it and a small allowance a drawing

#### Scenario: A bomb stops at the budget

- **WHEN** the reads are asked for a drawing that unpacks to 1 GiB, with a 32 MiB budget
- **THEN** they report it over the budget after unpacking at most the budget, qpdf is called with `--decode-level=none`, and no qpdf call holds the unpacked data

#### Scenario: The same bytes as qpdf

- **WHEN** the reads are asked for every widget and comment drawing of every fixture and the five real forms, after the plain copy
- **THEN** each drawing's bytes, and each size measured, equal what qpdf unpacked with `--decode-level=generalized`

#### Scenario: Drawings the decoder does not take

- **WHEN** a drawing's Flate data ends early, is raw deflate with no zlib header, has a predictor it does not take, or carries `/F`, `/FFilter`, `/FDecodeParms` or `/DP`
- **THEN** that drawing alone is reported as not read, and the other drawings named in the same call are read

### Requirement: The form rules bring the decoder without the tokenizer

The shared decoder SHALL live in a file of its own, apart from the content tokenizer, so a form tool that reads field drawings fetches the decoder and not the tokenizer. (SPEC.md: Rules for the code, 4)

#### Scenario: The decoder without the tokenizer

- **WHEN** `npm run check:worker` runs on the built site
- **THEN** it fails if `src/engines/fields.ts` imports the content tokenizer; if the decoder's file has any run-time import but the shared zlib steps; if the decoder is not in exactly one built file of its own, or is inlined into an engine, the tokenizer's file or the worker; if Flatten PDF's built imports reach the tokenizer's file or miss the decoder's; or if the worker file holds the decoder's marker

### Requirement: Shared steps are moved before a tool uses them

A step that a tool is about to share SHALL first be moved into a shared file with no change in behaviour, and proven so, before any tool changes behaviour on it. Here that means the decoder and Flatten PDF's count of qpdf's resource copies. (SPEC.md: Build phases, How agents work, 3)

#### Scenario: Moved with no change in behaviour

- **WHEN** the decoder is moved out of the content reader's file before the reads use it
- **THEN** Grayscale PDF, Repair PDF, Fill a form and Extract images give byte-identical outputs on every fixture, their tests change only in import lines, and the built files are the same until a second file imports the decoder

#### Scenario: Flatten PDF's copy count moved

- **WHEN** Flatten PDF's weigher of qpdf's resource copies and its charge for drawing with a font from the form's own list are moved where Fill a form can use them, before Fill a form uses them
- **THEN** Flatten PDF's copy counts on the fixtures and the five real forms are the ones before (`fill-kinds.pdf` 165, IRS 1040 9, SF 2809 459, every other 0), and its read outcomes and outputs are byte-identical on every fixture

### Requirement: Placements are read on the page as shown

A placement SHALL be a list of items, each a page number and a box (left, top, width, height) in whole hundredths of a point from the top-left corner of the page as shown, after its crop box, user unit and `/Rotate`, by the rule the engines' page reading and PDF.js's viewport share. An engine SHALL refuse anything else before it reads the file, refuse an item past its page once it has, and draw each item where its box says. (SPEC.md: Rules for the code, 2; Scope notes, Edit PDF)

#### Scenario: The engine is sent something that is not a placement

- **WHEN** an engine is sent, for a placement, something that is not a plain list, an empty list, more items than its most, an item that is not a plain object with exactly the keys page, left, top, width and height, a value that is not a whole number (such as 1.5, NaN, Infinity, text, null or a big integer), a negative value, a page of 0, a side below the smallest side, or a number past 10,000,000,000
- **THEN** it refuses before it reads the file with the refused-placement error, whose message is fixed text holding no value sent, checking the list's length before any item and every key before any number, and writes nothing

#### Scenario: An item past its page

- **WHEN** an item names page 9 of an 8-page file, or a box whose right or bottom edge passes the page as shown by more than one hundredth of a point
- **THEN** the engine refuses it with the refused-placement error and writes nothing

#### Scenario: The same box on every kind of page

- **WHEN** a test entry draws a box at 10 mm from the left and top on pages turned 0, 90, 180 and 270, a page with a crop box smaller than its paper, and a page with a user unit of 2
- **THEN** on each page as a reader shows it, the box's top-left corner is 10 mm from the left and the top edge, within one hundredth of a point

#### Scenario: The preview and the engine agree on every fixture

- **WHEN** every page of every file in `tests/fixtures/` that PDF.js and qpdf both read is measured both ways
- **THEN** the page size PDF.js's viewport gives at scale 1 and the size the engines' page reading gives are the same within one hundredth of a point

### Requirement: Item contents are checked by the engine

An engine sent a placement with kinds SHALL take its contents only when they are a plain list exactly as long as the accepted places, each entry a plain object holding exactly its kind and, only when that kind holds words, a text the kind's text field would take, cleaned; otherwise it SHALL refuse before reading the file, with a fixed error that never holds a value sent. (SPEC.md: Rules for the code, 2; Privacy, limits and security)

#### Scenario: Good contents

- **WHEN** the harness engine is sent two places and the contents box, then label with "Paid"
- **THEN** it accepts both and its report lists a box and a label holding 4 characters, with each place

#### Scenario: Contents that do not match

- **WHEN** the contents are not an array, a subclass or typed array, one entry short or long, hold a hole, an entry with an unknown or missing key, `__proto__` as an own key, a prototype other than Object's, a kind not declared, a text on a kind with no words, no text on a kind with words, a text that is not a string, a text with a refused character, or a text over its limit
- **THEN** the engine refuses before reading the file, the error is the placement's fixed refusal, and the list's length is checked before any entry is read

#### Scenario: A placement with no kinds

- **WHEN** an engine with a placement that declares no kinds is sent contents
- **THEN** it ignores them and reads the places alone, as before

#### Scenario: The checks are not in the file every tool fetches

- **WHEN** the site is built and checked
- **THEN** the placement and contents checks and their fixed refusal are in no file that every tool fetches after a pick, and the check of the built site fails if they are

### Requirement: A drawing tool may remove page keys and budget by the pages it draws on

The shared drawing step SHALL let a tool remove page keys from each page it draws on, only from an allowed list held in the step (just the stored-thumbnail key for now), refusing any other key before writing; and SHALL let a tool size the update and output limit by the pages it draws on. A tool that uses neither SHALL get exactly the output it got before. (SPEC.md: Privacy, limits and security; Definition of done)

#### Scenario: A key removed from the pages drawn on

- **WHEN** a tool draws on page 2 of `grey-only.pdf` and names the stored-thumbnail key
- **THEN** page 2's stored thumbnail is gone, and every page not drawn on keeps every key

#### Scenario: A key not on the allowed list

- **WHEN** a tool names any key but `/Thumb` to remove, such as `/Resources`, `/Contents`, `/Parent`, `/Type` or `/Annots`
- **THEN** the step refuses before writing anything

#### Scenario: Budget by the pages drawn on

- **WHEN** a tool draws on 50 pages of a crafted file of 4,000 pages that all share one `/XObject` dictionary of 6,000 long names, and asks for the budget of the pages it draws on
- **THEN** the job stops with the output-limit failure before any layer is drawn, where the budget of every page would have let it through to drawing; and on 100 pages it stops under either budget

Reading a file of very many pages that share one large dictionary is slow before any budget is checked, because the page reading lists the shared `/XObject` dictionary once per page; this known gap is shared by every page tool and is left for a later change.

#### Scenario: Tools that use neither setting

- **WHEN** Add page numbers, Watermark and Sign PDF run on every fixture
- **THEN** their outputs are byte for byte as before, the trailer `/ID` aside

### Requirement: Placed items' pictures are read and checked in the worker

An item's picture SHALL be read in the tool worker, under its kind's rule, without decoding a pixel, giving its outcome, its unpacking work and its size as shown after the camera turn. Before it reads the file, an engine with picture kinds SHALL take the item pictures only as a list exactly as long as the items, holding a usable picture at each item whose kind holds one and nothing elsewhere, else refuse with a fixed message. (SPEC.md: Rules for the code, 2 and 3; Privacy, limits and security)

#### Scenario: Reading each fixture picture as an item's

- **WHEN** every picture in `tests/fixtures/pictures/` is read as a harness photo item's
- **THEN** each has the outcome the fixtures README gives for a picture option, a ready one with its pixels, its work and its shown size (`turn-6.jpg` 160 by 100, its stored frame of 100 by 160 turned; `wide.jpg` 2,000 by 1,500), `huge.jpg` and `huge.png` ready, and `data-bomb.png` damaged

#### Scenario: A picture read as an item's with an unknown kind

- **WHEN** the worker is asked to read a picture for a kind that holds no picture, a kind the placement does not have, or a tool with no picture reader
- **THEN** the answer is damaged, so nothing unread is ever called ready

#### Scenario: The engine checks the list

- **WHEN** the harness engine is sent item pictures that are not a plain array, are shorter or longer than the items, have a hole, hold something other than bytes at a photo item, hold bytes at a box item, hold a damaged picture or a picture of a type the kind does not take, or carry an extra key
- **THEN** it refuses before reading the file, with a fixed message holding nothing of a picture, and the worker reports `picture-refused`

#### Scenario: The engine takes a large picture

- **WHEN** the harness engine is sent `huge.jpg` for a photo item
- **THEN** it takes it, as a picture option takes it

#### Scenario: One read each into the worker

- **WHEN** a job is sent with item pictures, the same copy at two items among them
- **THEN** the page sends each held copy by reference, never bytes read on the page, the worker reads each distinct copy into memory once, and the engine receives them under the placement's pictures key, item *i*'s at *i*, beside the contents, with the passwords last

#### Scenario: Pictures the worker cannot hold

- **WHEN** a job's distinct item pictures add up to more than 4 GiB, or reading one fails for lack of memory
- **THEN** the worker reads none past that point and reports the out-of-memory failure

#### Scenario: Every fixture through the harness engine

- **WHEN** the harness engine runs on every PDF in `tests/fixtures/` with one box and one photo item holding `wide.jpg`, and on `mixed.pdf` with a photo item holding each fixture picture
- **THEN** each gives its report or the clear failure the fixtures README records, and the outcomes are recorded in the README

### Requirement: Placed items' pictures are counted before they are unpacked

An item's picture's unpacking work SHALL be counted from its header before any of its data is unpacked, both when it is read and in the job; a picture over the per-picture budget, or a job's pictures over the job budget, SHALL be refused without unpacking anything. (Owner decision of 6 Dec 2026, "Work budget, refuse"; SPEC.md: Privacy, limits and security)

#### Scenario: A crafted bomb is refused fast

- **WHEN** `bomb.png`, whose header claims 65,535 by 65,535 pixels at 16 bits with transparency over a long stream of packed zeros, is read as an item's picture
- **THEN** the answer is over the budget within 50 ms in Node, where reading it as a picture option's takes minutes, and nothing of its data is unpacked

#### Scenario: Packed data that unpacks to nothing

- **WHEN** `empty-blocks.png`, a 100 by 100 PNG header over about 50 MB of empty packed blocks, or a PNG whose header has colour type 5, depth 3 or interlace 2, is read as an item's picture
- **THEN** the answer is damaged within 50 ms in Node, nothing is inflated, and no count that is not a safe whole number reaches the job's work

#### Scenario: The job counts all its pictures first

- **WHEN** the harness engine is sent pictures each within the per-picture budget whose work together passes the job budget
- **THEN** it refuses before unpacking any of them and before reading the file

### Requirement: A PDF's page tree is checked when it is read

Every tool that reads PDFs SHALL check a file's page tree once qpdf reads it as ready, so PDF.js and qpdf find the same page for every page number. The page count given SHALL be the pages found; a tree that fails SHALL make the file damaged (Repair PDF reads it instead), except where Repair could not fix it (too many parts, below); no qpdf instance SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: A lying file is not listed as ready

- **WHEN** a tool other than Repair PDF reads a file whose page tree fails the check
- **THEN** the reading outcome is damaged, and the page shows no page grid, preview, page count or main button for it

#### Scenario: No qpdf instance is added

- **WHEN** a ready file, a lying file, a damaged file and a protected file are read on any PDF tool
- **THEN** each read makes exactly the qpdf instances it made before this change, and the site's own files fetched after the pick are the same for every file

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/` but `page-tree-lies.pdf` and `compress-json-bomb.pdf`
- **THEN** each outcome is what it was before this change, with the same page count

#### Scenario: A protected file

- **WHEN** a protected file with a lying tree is read without its password, then with it
- **THEN** the first outcome asks for the password as today, and the second is damaged

### Requirement: What a page tree must be to pass

From the catalog's indirect `/Pages`, with no `/Parent`, a tree SHALL pass only when: each node's `/Count` equals the pages below it; nothing is reached twice; each kid is an indirect dictionary whose `/Parent` is the node listing it; nodes and the root have no `/Type` or a direct name other than `/Page`, and every page the direct name `/Page`; and no node is over 64 levels deep. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026, "Turn them away too")

#### Scenario: Counts that lie

- **WHEN** a tool reads `page-tree-lies.pdf` (inner counts 1 and 2 for two pages and one, root 4), or a four-page file whose root `/Count` is 3 or 6, or whose inner node over two pages has no `/Count`, `(x)`, 2.5 or 0
- **THEN** the reading outcome is damaged

#### Scenario: An empty node counted right

- **WHEN** a four-page file also holds an inner node with `/Kids []` and `/Count 0`
- **THEN** the reading outcome is ready with 4 pages

#### Scenario: A node or array reached twice

- **WHEN** the root lists the same node twice, a `/Kids` points back to an ancestor, or two nodes name one indirect `/Kids` array
- **THEN** the reading outcome is damaged, and the walk ends after entering each node once

#### Scenario: Kids the two programs read differently

- **WHEN** a kid is a dictionary written in place, a reference to a missing object or a number, a dictionary typed `/Page` that also has `/Kids`, a dictionary with no `/Kids` that is not typed `/Page` (including `/Type /Pages` with `/Kids null` or `/Kids` pointing to a missing object), or `/Kids` is not an array
- **THEN** the reading outcome is damaged

#### Scenario: A `/Type` that is not a direct name

- **WHEN** a node, the root or a page has a `/Type` that is an indirect reference (to the name `/Page` or `/Pages`) or a string; among them a node over two pages whose `/Type` refers to `/Page` and that has a drawing of its own, which PDF.js 6.5.438 would show as a page in place of those two
- **THEN** the reading outcome is damaged, with the link to Repair PDF; a node or root with no `/Type` or another direct name still passes

#### Scenario: Malformed shapes both programs read alike

- **WHEN** a four-page file has a page with no `/Type`, a page dictionary written inside its parent's `/Kids`, or one page object listed by two different nodes, and its counts are right
- **THEN** the reading outcome is damaged, with the link to Repair PDF

#### Scenario: A `/Parent` that lies

- **WHEN** a page's `/Parent` names a node other than the one listing it, is written in place, or is missing; a page listed twice is listed by two different nodes; or the root has a `/Parent`
- **THEN** the reading outcome is damaged

#### Scenario: A page listed twice by the same node

- **WHEN** a four-page file lists one page object twice in the same node and its counts say 4
- **THEN** the reading outcome is damaged, with the link to Repair PDF: qpdf copies the page, and PDF.js refuses a page met twice as a loop in some layouts (its last-page check and its page lookup keep a set of the objects met), so the two can count other pages (as built)

#### Scenario: A tree deeper than 64 levels

- **WHEN** a file's only page hangs 65 levels below the root (or 66), and another file's 64 levels below
- **THEN** the first is unsupported, too many parts to check, with no link to Repair PDF (Repair PDF could not fix it without changing what its pages inherit), and the second ready with 1 page

#### Scenario: Depth beside another fault

- **WHEN** a tree deeper than 64 levels also has a wrong root `/Count` or a lying `/Parent` met before the depth
- **THEN** the walk reports the depth, not the other fault; only too many repeated listings wins over it

#### Scenario: Every file the check passes reads alike

- **WHEN** the check passes a fixture, a crafted shape above, or one of 300 seeded random files (random trees, counts right or wrong, repeated pages and nodes, shared arrays, lying `/Parent`s, null and missing-object `/Kids`, indirect `/Type`s, linearization dictionaries, a second cross-reference table, duplicate object numbers in an object stream's header, mismatched generation numbers)
- **THEN** for every page number the guarded PDF.js and qpdf find the same page object, which draws the same text; every random file the check refuses is reported with a problem code; and for every random file the walk's count of page listings is at least the pages qpdf writes

#### Scenario: Linear work on hostile trees

- **WHEN** a tree of 20,000 nodes names one indirect `/Kids` array of 20,000 entries, a chain is 64 levels deep with 20,000 pages at the bottom, or the root holds 120,000 pages
- **THEN** the walk enters each node and looks at each array entry at most once, and its time stays within `1.5 × the listing's own time + 200 ms`, timed in the same run

### Requirement: The walk follows what qpdf follows

A dictionary written in place inside a `/Kids` array SHALL fail the tree, but when it has its own `/Kids` the walk SHALL still enter it as a node, at any depth, in place inside another too, so every page listing qpdf would copy below it is counted. The walk SHALL stay linear. (SPEC.md: Privacy, limits and security)

#### Scenario: A node written in place with no repeats

- **WHEN** a four-page file has an inner node written inside the root's `/Kids`, and its counts are right
- **THEN** the reading outcome is damaged, and the walk counts the pages below that node

### Requirement: Repeated page listings are bounded

A file whose page objects are listed, in all, more than 1,000 times beyond the number of distinct pages SHALL be turned away on every tool, Repair PDF included, as too many parts to check (tool-page), with no link to Repair PDF, before qpdf copies any page. The listings SHALL be counted over every reachable `/Kids` entry, below nodes written in place too, whatever other fault the tree has, and this refusal SHALL win over any other fault. (SPEC.md: Privacy, limits and security)

#### Scenario: A page listed many times

- **WHEN** a tool reads a file whose one page object is listed 1,002 times in one node with a right count, and another listed 1,001 times
- **THEN** the first is unsupported, too many parts to check, before any job and with no link to Repair PDF, and the second is damaged, with the link to Repair PDF (a page listed twice, above)

#### Scenario: Repeats beside another fault

- **WHEN** a file lists one page object 1,002 times and also has a lying `/Parent` on page 1, or a wrong `/Count` on a node met before the repeats, or a root with a `/Parent`, or its repeats more than 64 levels down
- **THEN** the walk reports too many repeated listings, not the other fault, having looked at each reachable entry once

#### Scenario: Repeats below a node written in place

- **WHEN** a file lists one page object 1,002 times below a node written inside its parent's `/Kids`, and another file below a node written in place inside another node written in place
- **THEN** each is turned away as too many parts to check, the walk having entered each node once

### Requirement: PDF.js finds pages as qpdf does

The shipped PDF.js worker SHALL ignore a file's linearization dictionary. A reading SHALL never wait for PDF.js or be changed by it once posted. Before a file is first drawn in the worker that read it, PDF.js's page count and end pages SHALL be checked against the walk, and each page PDF.js draws there or in a job SHALL be the walked page of its number, else no picture and the damaged notice, or a failed job. (SPEC.md: Privacy, limits and security; CLAUDE.md: 7 and 11 Dec 2026)

#### Scenario: A linearization dictionary that lies

- **WHEN** a four-page file's linearization dictionary names a decoy page as its first page with `/P 1`, says 2 pages, or points to a first cross-reference table rooting a decoy catalog
- **THEN** the guarded PDF.js shows the four pages qpdf finds, in qpdf's order; the file reads as ready with 4 pages; and the build fails if the linearization place is not found exactly once in each PDF.js build

#### Scenario: PDF.js counts other pages at reading

- **WHEN** a stand-in PDF.js document reports a page count, or a first or last page object, other than the walk's
- **THEN** the reading outcome is ready, posted at once with nothing opened in PDF.js, and the walked ids never reach the page; the file's first drawing, of any page, gives no picture and shows the damaged notice

#### Scenario: PDF.js not yet ready at reading

- **WHEN** a file is read before PDF.js has settled (a first pick over a slow link), or after
- **THEN** the reading does not wait for it and is decided by the qpdf check, the same way in both cases; the count and the first and last pages are compared before the file's first drawing in that worker

#### Scenario: The ends are compared once

- **WHEN** a file is drawn several times in the worker that read it
- **THEN** its count and first and last pages are compared once, on the document the first drawing opened, and each later drawing compares only its own page; a new reading of the file compares them again

#### Scenario: A page drawn differently

- **WHEN** a thumbnail or the preview of page N, drawn in the worker that read the file, finds an object other than walked id N
- **THEN** no picture is given, and the page shows that file's damaged notice

#### Scenario: A reading worker started afresh

- **WHEN** a reading worker is started again (after a job, a thumbnail's time limit or Cancel) and draws a file another worker read
- **THEN** it has no walk for that file and its drawings are not compared (a known limit, wider than before: a file first drawn there has had no comparison at all)

#### Scenario: Jobs that draw with PDF.js

- **WHEN** PDF to JPG and PNG, PDF to text or Crop PDF find a page count or a page object other than the walk's
- **THEN** the job stops with "The pages could not be read." and gives no file

#### Scenario: A file PDF.js cannot open within its bounds

- **WHEN** the thumbnail cap refuses to open a file whose tree passes
- **THEN** the reading outcome is decided by the qpdf check alone, as no preview is shown

#### Scenario: No request changes

- **WHEN** every tool page's no-upload test and the uniform-requests test run on every fixture
- **THEN** they pass unchanged, and no request carries file contents, file names or passwords

### Requirement: One hold for reading failures

A reading failure SHALL wait for the pick set at most one hold per worker, started at the first wait, so later failures in that worker are posted at once. (SPEC.md: States every tool handles; CLAUDE.md: Owner decisions, 22 Nov and 11 Dec 2026)

#### Scenario: One hold for reading failures

- **WHEN** several files fail to read in one worker whose PDF.js set never settles
- **THEN** the first failure waits the hold once and later failures in that worker are posted at once

### Requirement: qpdf lets go before PDF.js opens

Wherever qpdf and PDF.js both read a file (the reading worker's comparison, and PDF to JPG and PNG and PDF to text jobs, which load qpdf for this), qpdf SHALL list and walk the file first, keep only the page ids, and let the listing and its instance go before PDF.js opens the file or is asked about it. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026, "Accept")

#### Scenario: Order in a job and at reading

- **WHEN** PDF to JPG and PNG or PDF to text runs a job, or the reading worker compares a file with its PDF.js document
- **THEN** the qpdf instance that listed the file has been let go, with only the page ids kept, before PDF.js opens the file or is asked about it

### Requirement: A page tree too large to check

When a file's listing passes the 64 MB cap, reading it would grow qpdf's memory past 384 MiB, its listings pass the repeat allowance, or its tree is deeper than 64 levels, every PDF tool, Repair PDF included, SHALL turn it away before any job as too large inside to check (tool-page). A listing qpdf could not write SHALL make the file damaged. This limits a file's internal listing, not its size. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 7 Dec 2026, "Turn away")

#### Scenario: Dictionaries past the listing cap

- **WHEN** a tool reads `compress-json-bomb.pdf`, whose listing passes 64 MB
- **THEN** the reading outcome is unsupported, too large inside to check, and no job starts

#### Scenario: A listing qpdf could not write

- **WHEN** qpdf counts a file's pages but writes no listing, or writes something other than its listing
- **THEN** the reading outcome is damaged, with the link to Repair PDF

#### Scenario: Past the cap is judged from the capped file

- **WHEN** qpdf's write into the capped listing is refused and qpdf still exits 0, or says no space was left
- **THEN** the reading outcome is unsupported, too large inside to check, not damaged

#### Scenario: An object stream that unpacks past the bound

- **WHEN** a tool reads a file of about 0.5 MB whose catalog names one object stored in an object stream that unpacks to 480 MiB (qpdf unpacks a whole object stream into its memory to read any object in it)
- **THEN** the reading outcome is unsupported, too large inside to check, on the reading's one qpdf instance, and qpdf's memory grows by no more than 384 MiB while it lists

#### Scenario: A page tree stored in an object stream that unpacks past the bound

- **WHEN** a tool reads a file of 0.5 to 2 MB whose catalog, page tree and page are stored in one object stream that unpacks to 480 MiB to 2 GiB, which qpdf unpacks to count the pages
- **THEN** the reading outcome is unsupported, too large inside to check, from the page count, with no listing made, and the count and any listing on that qpdf together grow its memory by no more than 384 MiB

#### Scenario: Running out of memory while listing

- **WHEN** the browser runs out of memory while qpdf lists a file or its listing is read
- **THEN** the failure is passed on as running out of memory, not as a damaged file

#### Scenario: The worst listing under the cap

- **WHEN** a tool reads a 4.4 MB file of 585,000 small dictionaries in object streams, whose listing is 66,740,226 bytes (99.45% of the 64 MiB cap), and Merge PDF reads three such files one after another
- **THEN** the file reads as ready, and the reading's peak memory in Node and in Chromium stays within the shared ceilings, as recorded in the design

### Requirement: Page reading checks the tree again in the job

When an engine reads every page of a file (`readPages`), it SHALL run the same check on the listing it holds and SHALL require the walked pages, in order, to be qpdf's page list; otherwise the job SHALL stop with "The pages could not be read." before anything is drawn or written. No qpdf instance SHALL be added. (SPEC.md: Rules for the code, 2)

#### Scenario: An engine given a lying file directly

- **WHEN** Edit PDF's engine is run on `page-tree-lies.pdf` with a rectangle on page 2, without reading it first
- **THEN** the job stops with "The pages could not be read." and no file is made

#### Scenario: Ordinary files in the job

- **WHEN** every engine that reads every page runs on every fixture
- **THEN** every output is byte for byte what it was before this change (trailer `/ID` aside, `Date.now` fixed)

### Requirement: No file contents leave the page while a tree is checked

Checking a page tree and comparing it with PDF.js SHALL happen in the tool worker; no request SHALL carry file contents, file names or passwords, the walked ids SHALL not be posted to the page, and nothing of the tree SHALL be logged or put in an error. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks `page-tree-lies.pdf` and a ready file on Delete pages and on Edit PDF, and runs a PDF to JPG job and a PDF to text job
- **THEN** no request carries the file, its name or a password, as the shared watch records; nothing is stored; and neither the page's title, its address nor its console holds the file's name

### Requirement: A listing that must pass the cap is found before qpdf writes it

When the qpdf call before a reading's listing read the file with no warning and no password, the engine SHALL first work out a lower bound on the listing's size from the file's own bytes, and SHALL give the listing's too-large outcome at once, without asking qpdf for the listing, when the bound passes the limit. Otherwise the listing SHALL run as before. (SPEC.md: Privacy, limits and security; States every tool handles; CLAUDE.md: Owner decisions, 9 Dec 2026, "Build early estimate first")

#### Scenario: Where the estimate runs

- **WHEN** a file is listed by every PDF tool's reading, by the PDF to JPG and PNG and PDF to text jobs through it, or by Repair PDF's job before its check of the file (since fix-filter-chains, before `--check` rather than after a clean one)
- **THEN** the estimate is made before the listing, and the listing is not asked for when the estimate gives the too-large outcome

#### Scenario: The crafted listing file is turned away at once

- **WHEN** any PDF tool reads `compress-json-bomb.pdf` (140 KB, a listing of about 70 MB)
- **THEN** the reading outcome is unsupported, too large inside to check, as before; qpdf is not asked for the listing; and the reading takes no more than 1.5 times a reference timed in the same run (the page count and one unpacking of the file's object streams) plus 0.2 s, and well under a second in Node

#### Scenario: The engine given the crafted file in a job

- **WHEN** the PDF to JPG and PNG or PDF to text engine is run on `compress-json-bomb.pdf` without reading it first
- **THEN** the job stops as it did before this change, and qpdf is not asked for the listing

#### Scenario: Repair PDF

- **WHEN** Repair PDF reads and is given `compress-json-bomb.pdf`, and is given every other fixture
- **THEN** each outcome is the one it gave before this change; for the crafted file the job stops before qpdf's check runs (fix-filter-chains), and qpdf is not asked for the listing

#### Scenario: A reading that was not clean

- **WHEN** the qpdf call before the listing printed a warning, needed a password, or was refused its memory
- **THEN** no estimate is made and the listing runs as before

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every outcome, page count and output is what it was before this change (trailer `/ID` aside, `Date.now` fixed), and for every fixture but `compress-json-bomb.pdf` the listing still runs

### Requirement: The early estimate is never more than qpdf's listing

The estimate SHALL count only what qpdf's listing is sure to hold: strings of objects the cross-reference places in an object stream, at the index named, where the stream's header gives that number. Anything it cannot read with certainty SHALL leave it without an answer. A crafted file whose counted strings pass the limit but which qpdf would find damaged part-way is turned away as too large inside to check. (CLAUDE.md: Owner decisions, 9 Dec 2026, "Yes, accept")

#### Scenario: What a string counts

- **WHEN** an object the estimate counts holds strings
- **THEN** each counts its decoded length (literal escapes decoded, a backslash before a line end counting nothing, a hex string two digits a byte); a string starting with a UTF-16 mark counts one for each code unit outside the surrogate range and each valid surrogate pair; a string starting with a UTF-8 mark counts nothing; and names, numbers, keys and every other part count nothing

#### Scenario: Never more than the real listing

- **WHEN** the estimate's full sum (with its early stop turned off) is made for every file in `tests/fixtures/` and for seeded random files holding object streams of literal, escaped, hex and marked strings (UTF-16 in both byte orders with random surrogates, and UTF-8), in arrays and dictionaries, behind classic tables, xref streams with and without a predictor, chains of updates, superseded and free objects, and random byte changes
- **THEN** whenever it gives an answer, the answer is no more than the length of qpdf's real listing of that file, and it calls a file over the limit only when qpdf's listing passes the limit

#### Scenario: Objects the cross-reference does not place there

- **WHEN** an object stream holds large strings in objects that a later update replaced, that no cross-reference entry names, or that an entry places in another stream or at another index
- **THEN** those strings count nothing

#### Scenario: Doubt runs today's listing

- **WHEN** a file is encrypted, does not start with `%PDF-`, is a hybrid file, has a cross-reference section that does not read in full, a loop or more than 64 sections, or an object stream with a filter other than one Flate, with decode parameters, with a stated length that is not a direct whole number, not followed by `endstream`, whose data read before the bound passes the limit does not unpack cleanly (data after that point is not read: qpdf still lists such a stream's decoded data, so the outcomes agree), whose header does not read, whose objects overlap, or holding a repeated dictionary key, nesting past 64 levels or anything it does not read
- **THEN** the estimate gives no answer and the listing runs, with the outcome it gives today

#### Scenario: No decompressor, or one that fails

- **WHEN** the engine is given no decompressor, the browser has none, starting it throws, or a write or read on it fails
- **THEN** the estimate gives no answer, nothing is left unhandled, the listing runs with the outcome it gives today, and only running out of memory is passed on as an error

#### Scenario: Shapes that read differently

- **WHEN** an object-stream header gives an object number twice, offsets that do not rise in order, or a number past 2,147,483,647, a cross-reference section gives an object number twice or one past 8,388,608, a classic-table offset past 2^32 − 1 (or, for an object in use, at or past the file's end) or a generation past 65,535, the sections hold more than 65,536 subsections and `/Index` pairs, a trailer or stream dictionary holds more than 4,096 keys, an entry places object 0 or an object past the newest `/Size` in a stream, the object stream's own entry is not generation 0, or a counted object holds a comment or a hex string with a byte that is not a hex digit
- **THEN** the estimate gives no answer, and the listing runs

#### Scenario: Two `startxref` in the tail

- **WHEN** the last 1,024 bytes of a file hold two `startxref`
- **THEN** the last one is used, as qpdf uses it, and the file is read normally

### Requirement: The early estimate is bounded on hostile files

The estimate SHALL unpack packed data a few kilobytes at a time without holding an object stream whole, read in one linear pass with no recursion, give no answer past a work budget of 256 MiB unpacked, and stop as soon as its bound passes the limit. Running out of memory SHALL be passed on as such, never as a damaged file. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: Very many small streams

- **WHEN** a file holds about 300,000 tiny object streams
- **THEN** each stream started is charged against the work budget, and the estimate ends with no answer within the times recorded in the design, in Node and in Chromium with a CPU slowed four times

#### Scenario: Little packed data

- **WHEN** a file's packed object-stream data could not pass the limit even at deflate's largest ratio
- **THEN** nothing is unpacked and the listing runs as before

#### Scenario: Data that unpacks far but holds nothing counted

- **WHEN** a file's object streams unpack to more than 256 MiB of spaces
- **THEN** the estimate stops with no answer, at the budget or once what is left could no longer pass the limit, the listing runs as before, and the estimate's own memory stays within a few megabytes over the file

#### Scenario: Many objects in one stream

- **WHEN** an object stream names a million objects, or one object holds a deeply nested array
- **THEN** the estimate's time grows in line with the bytes it reads, and nesting past 64 levels gives no answer

#### Scenario: Ordinary files cost little

- **WHEN** a tool reads `pages-500.pdf`, `multilingual.pdf`, the 110 MB file, the 120,000-page file and the 4.4 MB file of 585,000 small dictionaries in object streams
- **THEN** the reading time grows by no more than the figures recorded in the design (at most 50 ms on the first four, and at most 15% of the reading on the last)

### Requirement: The early estimate adds no request and sends nothing

The estimate SHALL run in the tool worker on the file already held, with the browser's own decompressor handed to the engine by the worker; it SHALL add no library, built file or request to any page, before or after a pick, SHALL not depend on the file for which site files are fetched, and SHALL send, log or put in an error nothing of the file. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026, "Requests must not depend on the file")

#### Scenario: Requests on every PDF tool page

- **WHEN** the uniform-requests test picks `compress-json-bomb.pdf`, a ready file and a damaged file on every PDF tool page
- **THEN** the site files fetched after each pick are the same as before this change for every file, and the no-upload watch records no request carrying the file, its name or a password

#### Scenario: Engines do not start the decompressor themselves

- **WHEN** the lint and the built-worker check run
- **THEN** they fail if any engine uses the browser's decompressor or compressor directly instead of through `tools`, or if the estimate's code is in any built file but the shared reading file

### Requirement: Streams qpdf would unpack without bound are turned away at reading

Every tool that reads PDFs SHALL check every stream dictionary in the reading's listing before the page-tree walk, and SHALL turn the file away as too large inside to check, with no Repair link and before any job, when a stream holds layered unpacking steps or a predictor row past the bound. No qpdf instance, request or page word SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles, Too large; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Two unpacking steps in one stream

- **WHEN** a tool reads a file of about 1 KB whose page drawing is `/Filter [/FlateDecode /FlateDecode]` over 256 MiB of zeros
- **THEN** the reading outcome is unsupported, too large inside to check; no job starts; and qpdf never writes the file or checks it

#### Scenario: A huge predictor row

- **WHEN** a tool reads a file of about 500 bytes whose stream has `/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 500000000 >>`
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf is asked only to count the pages and list the dictionaries

#### Scenario: Repair PDF

- **WHEN** Repair PDF reads either crafted file, or a file holding either stream beside a page tree that fails the check
- **THEN** the reading outcome is unsupported, too large inside to check, with no repair attempted

#### Scenario: Repair PDF on a file qpdf cannot list

- **WHEN** Repair PDF reads, or is given in a job, a damaged copy of either crafted file that qpdf cannot read, so pdf-lib reads it
- **THEN** the same rules are run on what pdf-lib read before its bytes reach qpdf: the reading outcome is unsupported, too large inside to check, and the job stops as too damaged, each within 5 s

#### Scenario: Repair PDF's job on a file the reading could not list

- **WHEN** Repair PDF's job is given a file holding either stream that qpdf counts but the reading could not list
- **THEN** qpdf's own view is listed and judged before qpdf checks or rewrites the file: the job stops as too damaged within 5 s, and qpdf is never asked to rewrite the file itself

#### Scenario: Repair PDF's job judges before its first check

- **WHEN** Repair PDF's job is given either crafted file straight, which qpdf reads whole
- **THEN** the job stops as too damaged with no `--check` and no rewrite asked of qpdf

#### Scenario: Jobs that read the file again

- **WHEN** the PDF to JPG and PNG or PDF to text engine is run on either crafted file without reading it first
- **THEN** the job stops with "The pages could not be read." before PDF.js opens the file

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every reading outcome and page count is what it was before this change, and every job gives the outcome it gave; Repair PDF's job changes only for a file the reading could not list, which no fixture is

#### Scenario: On the page

- **WHEN** a visitor picks the two-step crafted file on Compress PDF, a one-file tool, in Chromium and in Firefox, then an ordinary file in its place
- **THEN** the crafted file shows the shared too-many-parts notice with no Repair link and the main button stays unavailable; the ordinary file reads as ready and the main button becomes available; and no request carries either file, its name or a password

### Requirement: Which streams the filter check turns away

A stream SHALL be turned away when its `/Filter`, resolved, names two or more of `/FlateDecode`, `/LZWDecode`, `/RunLengthDecode`, `/Fl`, `/LZW`, `/RL`; or names one of `/FlateDecode`, `/LZWDecode`, `/Fl`, `/LZW` and any dictionary in its `/DecodeParms`, a dictionary or an array entry in any place, has a `/Predictor` of 2 or more whose row passes 4 MiB, or a predictor value that is not a whole number of at least 1. (SPEC.md: Privacy, limits and security)

#### Scenario: The row and its defaults

- **WHEN** a parameters dictionary with `/Predictor` 2 or more is read
- **THEN** its row is `Columns × Colors × BitsPerComponent / 8` rounded up, with 1, 1 and 8 for a missing value, and a row of 4,194,304 bytes or less (65,535 columns × 32 colours × 16 bits) passes

#### Scenario: Shapes qpdf applies loosely

- **WHEN** a lone filter name comes with a parameters array, a filter array comes with a parameters dictionary, a step's parameters sit at another place in the array, or a filter or parameter value is an indirect reference
- **THEN** each parameters dictionary is still judged, and each reference is followed as qpdf follows it: a loop, a missing object or a stream counts as null, and a chain of more than 32 references turns the file away

#### Scenario: What passes

- **WHEN** a stream has no filter, one unpacking step with or without other steps such as `/ASCII85Decode` or `/DCTDecode`, `/Predictor` 1 or none, `/DP` instead of `/DecodeParms`, or a filter value that is not a name or an array of names
- **THEN** the filter check does not turn the file away

#### Scenario: Bounded on hostile listings

- **WHEN** the listing holds many streams whose own references all lead to one shared filter or parameters array of hundreds of thousands of entries, or each stream behind a 32-long reference chain
- **THEN** the check takes time in line with the listing's size, each reference is followed once and each resolved array judged once, and no recursion is used

### Requirement: No file contents leave the page while filters are checked

The filter check SHALL run in the tool worker on the reading's listing; it SHALL send nothing, store nothing, log nothing and put nothing of the file in an error. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks the two-step crafted file and then a ready file on Compress PDF
- **THEN** no request carries the file, its name or a password, nothing is stored, and the worker's console is empty

### Requirement: Jobs check their files without unpacking them

No engine SHALL run `qpdf --check` in a job. Where a job checks a file it wrote or was given, it SHALL use the shared structural check (`checkWritten`), which reads every object, the cross-reference table, the trailer and the encryption with no stream unpacked and no drawing parsed, and SHALL judge its exit as `qpdf --check`'s was judged. Tests SHALL keep running real `qpdf --check` on every tool's output. (CLAUDE.md: entry 66; SPEC.md: Privacy, limits and security)

#### Scenario: One stream named many times

- **WHEN** every engine that checked its result with `qpdf --check` before this change runs in Node on a file of 4 pages whose `/Contents` name one 4 MiB stream ten times each (160 MiB of drawing)
- **THEN** each job finishes in under 5 s, where `main` took over a minute in its final check, and its output opens in qpdf

#### Scenario: Same exits on every fixture

- **WHEN** the structural check and `qpdf --check` run on every fixture, with and without its password
- **THEN** both give the same exit code

#### Scenario: JPG data is not decoded

- **WHEN** the structural check runs on a file whose `/DCTDecode` stream holds corrupt data that `qpdf --check` refuses
- **THEN** it finishes with exit 0

#### Scenario: No engine calls the check

- **WHEN** the engine sources are scanned
- **THEN** no call passes `'--check'` to qpdf

### Requirement: Page selection parses drawings only within a bound

Merge PDF and Reorder pages SHALL write pages with `--remove-unreferenced-resources=no`. Split PDF, Extract pages and Delete pages SHALL let qpdf drop unused resources only when qpdf's own sharing test finds nothing shared, or when the drawing it would parse, counted once per reference or naming key, is within 24 MiB; otherwise, or on any doubt, they SHALL keep the shared resources as they are. Each job SHALL start the same qpdf instances for every file. (CLAUDE.md: entry 66)

#### Scenario: A shared drawing named many times

- **WHEN** Merge PDF, Reorder pages, Split PDF, Extract pages and Delete pages run in Node on a file of 4 pages sharing one `/Resources` whose `/Contents` name one 4 MiB stream ten times each, and on a file whose root `/Pages` holds `/Resources`
- **THEN** each job finishes in under 5 s, where `main` took over 15 s in page selection, and gives files that open in qpdf

#### Scenario: Shared resources within the bound

- **WHEN** Split PDF splits a 4-page file whose pages share one `/Resources` naming four fonts, each page using one
- **THEN** each part holds only the font its page uses, as before this change

#### Scenario: Every fixture as before

- **WHEN** every page tool runs on every fixture
- **THEN** each output is byte for byte what it was before this change (trailer `/ID` aside, `Date.now` fixed), except Merge PDF on `page-tree-lies.pdf`, whose output is 23 bytes larger under `no`

#### Scenario: Doubt keeps the shared resources

- **WHEN** a form is named by ten keys of one shared `/XObject` dictionary past the budget, a form's `/Subtype` is given by reference, a `/Contents` array is shared by 20,000 pages, or the browser's decompressor fails after giving output
- **THEN** the answer is to keep the shared resources, and a part can keep pictures, fonts and drawings only left-out pages showed, which the Split, Extract and Delete pages and the Privacy draft say

#### Scenario: Same instances for every file

- **WHEN** Split PDF, Extract pages and Delete pages run on `text.pdf`, a file with shared resources and the crafted file
- **THEN** each job starts the same number of qpdf instances

### Requirement: Streams qpdf packs again are counted at reading

Every tool that reads PDFs SHALL, after the filter check, count the weighted work qpdf's default write would spend unpacking the counted streams, and the catalog's metadata, and SHALL turn the file away as too large inside to check, with no Repair link and before any job, when either passes its budget. No qpdf instance, request or page word SHALL be added. (SPEC.md: Privacy, limits and security; States every tool handles, Too large; CLAUDE.md entries 66, 67)

#### Scenario: A one-step Flate array

- **WHEN** a tool reads a file of about 300 KB whose page drawing is `/Filter [/FlateDecode]` over 256 MiB of zeros
- **THEN** the reading outcome is unsupported, too large inside to check; no job starts; and qpdf never writes the file

#### Scenario: Chains, LZW, predictors and a crypt step

- **WHEN** a tool reads a file whose stream is `[/ASCIIHexDecode /FlateDecode]`, `[/FlateDecode /ASCII85Decode]`, LZW with clear codes, `[/FlateDecode]` with `/Predictor 2` at 1 bit, or, in a protected file opened with its password, `[/Crypt /FlateDecode]`, each past the budget
- **THEN** each reading outcome is unsupported, too large inside to check

#### Scenario: Large metadata

- **WHEN** a tool reads a file of about 500 KB whose catalog `/Metadata` is `/FlateDecode` over 512 MiB, plain or encrypted
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf never writes the file

#### Scenario: Within the budget

- **WHEN** a tool reads a file whose counted streams fall within the budget, then any engine runs on it
- **THEN** the reading is ready, and the job gives the outcome it gave before this change

#### Scenario: Scans and real producers

- **WHEN** every tool reads a mostly white 1-bit scan and a grey scan stored as `[/FlateDecode]`, a ReportLab-shaped file with `[/ASCII85Decode /FlateDecode]` streams, and the 110 MB file rewritten with `[/FlateDecode]` arrays
- **THEN** each reads as ready, within the qpdf instance's growth budget
- **AND** a clean scan whose PNG predictor sits inside a Flate array may still be turned away as too many parts, as the predictor's weight counts it

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/`, and every engine runs on every fixture
- **THEN** every reading outcome and page count is what it was before this change, and every output is byte for byte what it was, apart from the trailer `/ID`

#### Scenario: No raw data read when the dictionaries settle it

- **WHEN** a tool reads a file whose listing finished cleanly and whose counted streams' dictionary bound is within the budget
- **THEN** no stream data is read for the count

#### Scenario: On the page

- **WHEN** a visitor picks the one-step Flate array file on Rotate PDF in Chromium and in Firefox, then an ordinary file in its place
- **THEN** the crafted file shows the shared too-many-parts notice with no Repair link; the ordinary file reads as ready; and no request carries either file, its name or a password

### Requirement: Streams that overlap are turned away at reading

Every tool that reads PDFs SHALL, before any stream data is read, add up the stated `/Length` of every stream in the listing, counted or not, and SHALL turn the file away as too large inside to check, with no Repair link, when the total passes the file's size plus 4 KiB, or when a length is not a whole number. Repair PDF SHALL do the same on qpdf's view in its job. (SPEC.md: Privacy, limits and security; stage 2 security review)

#### Scenario: Objects placed inside one another

- **WHEN** a tool reads a file whose cross-reference table places hundreds of stream objects each inside the previous one's data, every `/Length` right, plain Flate, unfiltered or ASCIIHex
- **THEN** the reading outcome is unsupported, too large inside to check, before any raw read and within a same-run reference bound, and Repair PDF's job stops before any check or rewrite

#### Scenario: The edge

- **WHEN** a file's stated lengths pass its size by exactly 4 KiB, and another's by one byte more
- **THEN** the first reads as ready and the second is turned away

### Requirement: Which streams count, and the budgets

The counted streams SHALL be exactly those a pin test finds qpdf's default write unpacks, and the catalog's metadata whenever its filter holds a counted step. Work SHALL be each step's output weighted 32 for predictors and 3 for ASCII85, plus 4 KiB a stream, against 32 MiB plus 64 times the file's size; the metadata against 16 MiB plus the file's size. A failed step SHALL count its output plus 1,032 times the raw bytes left. (SPEC.md: Privacy, limits and security)

#### Scenario: The dictionary bound

- **WHEN** the counted streams are found
- **THEN** each is first bounded as its raw length times its steps' largest ratios (Flate 1,032, LZW 4,096, ASCII85 4, ASCIIHex 1/2) with the weights, and raw data is read only when the listing finished cleanly and a bound passes its budget

#### Scenario: Counting by our own code

- **WHEN** raw data is read for the count
- **THEN** it is read on the reading's own qpdf after the listing is let go, under that instance's growth budget, largest bound first, through every step in turn, and the count stops once it passes the budget or the rest is known to fit

#### Scenario: The set matches qpdf

- **WHEN** the pin test writes each tested shape with `plainCopy`'s arguments
- **THEN** a shape counts exactly when qpdf's output holds it unpacked

#### Scenario: Counters match qpdf

- **WHEN** the LZW, ASCII85 and ASCIIHex counters and the decompressor failure rule are run on random and crafted data beside qpdf
- **THEN** the count is never below the bytes qpdf unpacks

### Requirement: Repair PDF counts what qpdf would pack again

Repair PDF SHALL run the re-pack count on qpdf's own view in its job, before qpdf checks or rewrites the file, and on what pdf-lib read from a file qpdf cannot list, before pdf-lib's bytes reach qpdf, as the filter check does. Past a budget, the reading SHALL be unsupported and the job SHALL stop as too damaged. (SPEC.md: Privacy, limits and security)

#### Scenario: A damaged file with a Flate array

- **WHEN** Repair PDF reads, or is given in a job, a damaged copy of the one-step Flate array file that qpdf cannot read
- **THEN** the reading outcome is unsupported, too large inside to check, and the job stops as too damaged, each within a same-run reference bound, with no qpdf write of pdf-lib's bytes

### Requirement: Merge PDF's unpacking is bounded across files

Merge PDF's write SHALL spend at most the sum, over its files, of each file's budgets, so its work is linear in the files' total size plus 32 MiB per file. (SPEC.md: Privacy, limits and security)

#### Scenario: Many crafted files

- **WHEN** Merge PDF is given 20 files each holding Flate arrays just within its budget
- **THEN** each reads as ready, and the job takes at most 20 times one file's job, plus a same-run reference margin

### Requirement: qpdf packs at level 1 unless granted

Every qpdf call SHALL start with `--compression-level=1` (`quickPack`), put there by the qpdf wrapper, or with `--compression-level=6` (`grantedPack`) when it holds a grant from the job's packing allowance (`pack.ts`: 32 MiB plus 8 times the job's input size). A grant SHALL be asked only by a write that can count what it packs. No engine SHALL ask qpdf for level 9. (SPEC.md: Definition of done; CLAUDE.md entry 68)

#### Scenario: A plain copy of data that packs slowly

- **WHEN** a page tool copies a file of about 3.2 MB holding 200 MiB of two letters repeating every 2,000 bytes behind `[/FlateDecode]`
- **THEN** the copy packs at level 1 and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: Object text that packs slowly

- **WHEN** Rotate PDF runs on a file of about 46 KB holding an 8 MiB string inside an object stream
- **THEN** each write packs at level 6 only within the allowance and at level 1 past it, and the job ends within its same-run bound (1.5 × a same-run reference that packs fast, plus the granted level-6 time, plus the level-1 time, plus 2 s; see the design's timed tests and build decisions) and under 30 s in Node

#### Scenario: Ordinary files

- **WHEN** every engine runs on every file in `tests/fixtures/`
- **THEN** outputs are byte for byte as before except those listed in the change's record, and every output passes `qpdf --check`

### Requirement: The packing guard

A guard test SHALL scan every `.ts` file under `src/engines/` and `src/workers/`, comments aside. It SHALL fail on a quoted `--compression-level` outside `quickPack` and `grantedPack` in `qpdf.ts`, on `compressionLevel`, and on a grant made or cast outside `pack.ts`, each with a positive control. An argument-capture test below the wrapper SHALL check that every qpdf call of every engine carries exactly one of the two, `grantedPack` only with a grant. (CLAUDE.md entry 68)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** every forbidden form is absent, each positive control is found, and every captured write is at level 1 or granted

### Requirement: Our deflate packs at level 1 unless granted

Every zlib stream an engine writes through fflate SHALL go through `ZlibWriter` in `zlib.ts`, at level 1, or at level 6 when it holds a deflate grant with a use left from the job's packing allowance (`pack.ts`, the allowance qpdf's writes also take from). A deflate grant SHALL be asked for the bytes it will push, and a push past them SHALL fail with a fixed sentence. No engine SHALL deflate at level 9. (SPEC.md: Definition of done; CLAUDE.md entries 68 and 69)

#### Scenario: A drawing stream that packs slowly

- **WHEN** Grayscale PDF edits a crafted drawing stream of two-valued string text larger than the job's allowance
- **THEN** the stream packs at level 1, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: Ordinary files

- **WHEN** every engine runs on every file in `tests/fixtures/`
- **THEN** outputs are byte for byte as before except those listed in the change's record, and every PDF output passes `qpdf --check`

### Requirement: Grants keep to their packer

qpdf SHALL accept only an unused single-use grant, and `ZlibWriter` only a deflate grant, whose uses SHALL be a safe integer of at least 1. Only `qpdf.ts` and `zlib.ts` SHALL spend grants. `zlib.ts` SHALL import grants as a type only, so no built file is added and no page's requests change. (CLAUDE.md entry 69)

#### Scenario: A grant given to the other packer

- **WHEN** a deflate grant reaches qpdf, or a single-use grant reaches `ZlibWriter`
- **THEN** that call packs at level 1

#### Scenario: Requests stay as they were

- **WHEN** the no-upload and uniform-requests tests run for Compress PDF, Compress to a target size, Grayscale PDF, WebP and TIFF to PDF, Extract images, Image to PDF and Sign PDF
- **THEN** they pass with the same request lists as before

### Requirement: The deflate guard

A guard test SHALL scan every `.ts` file under `src/engines/` and `src/workers/`, comments aside, and fail on a `level` given to fflate's `Deflate` outside `zlib.ts`, a numeric level given to `ZlibWriter`, any fflate level other than 0 outside `zlib.ts`, and a grant spent outside `qpdf.ts` and `zlib.ts`, each with a positive control. (CLAUDE.md entry 69)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** every forbidden form is absent and each positive control is found

### Requirement: PNG pictures reach a PDF through one bounded step

Every PNG an engine puts into a PDF SHALL go through the shared PNG step. No engine SHALL call pdf-lib's `embedPng`, only the shared step SHALL use `PngEmbedder`, and no picture engine SHALL pack with pdf-lib's `flateStream` itself. The step SHALL hand pdf-lib's own packing at most 16 MiB a job, SHALL import pdf-lib as types only, and SHALL fetch no file of its own. (CLAUDE.md entries 68 to 70)

#### Scenario: The guard runs

- **WHEN** the unit tests run
- **THEN** a scanner over every `.ts` file under `src/engines/` and `src/workers/`, comments aside, finds no `embedPng`, no `PngEmbedder` outside the shared step, no `flateStream(` in the step or `picture-pages.ts`, and no value import of pdf-lib in the step, each with a positive control

#### Scenario: The capture test runs

- **WHEN** every picture engine runs on every picture fixture and the crafted shapes, with pdf-lib's decoder, its packing and `flateStream` wrapped for the whole job
- **THEN** at most 16 MiB a job is packed by pdf-lib, every `flateStream` call is inside its packing of a decoded picture, no colour profile is packed by it, and no passed-through PNG is given to pdf-lib's decoder

#### Scenario: The built files

- **WHEN** `npm run check:worker` runs after a build
- **THEN** the step is inside `picture-*.js`, no file of its own exists, `picture-*.js` imports only `zlib-*.js`, and no page's request list changes

### Requirement: Object streams are counted before qpdf opens a file

Every tool that reads PDFs SHALL count, in its own code, the work qpdf would do unpacking and parsing the visitor's cross-reference and object streams, before its first qpdf call that opens those bytes. Past 134,217,728 units plus 2,560 units per byte of file, the file SHALL be turned away as too large inside to check, with no Repair link, and qpdf SHALL not open it. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: Many large object streams

- **WHEN** a tool reads a 5.2 MB file of 40 object streams that each unpack to 128 MiB
- **THEN** the reading outcome is unsupported, too large inside to check, with the shared too-many-parts words; qpdf is never asked to open the file; and the reading ends within 1.5 times a same-run reference plus 0.2 s, under 3 s in Node (11.2 s on `main`)

#### Scenario: Dense parsing

- **WHEN** a tool reads an 8.7 KB file whose object stream is one array of 4 million numbers, or a 6.6 KB file whose object stream is one dictionary of a repeated key
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (on `main` 1.4 s ready, and 6.0 s per job opening)

#### Scenario: Chained cross-reference streams and many entries

- **WHEN** a tool reads a 5.2 MB file whose 40 cross-reference streams each unpack to 128 MiB, or a 1.1 MB file of 40 cross-reference streams of a million entries each
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound (21.2 s and 6.4 s on `main`); a file of 40 cross-reference sections that each hold 17 million free entries is over the entry cap

#### Scenario: A predictor or a filter chain behind an object stream

- **WHEN** a tool reads a 66 KB file whose object stream unpacks to 64 MiB behind a 1-bit TIFF predictor, or a 15 KB file whose object streams carry a chain of two unpacking steps
- **THEN** the reading outcome is unsupported, too large inside to check, within the same bound

#### Scenario: Ordinary files

- **WHEN** every tool reads every file in `tests/fixtures/` except `compress-json-bomb.pdf` (a crafted file, now turned away), the five real forms and their packed copies, the 110 MB file, the 120,000-page file and its packed copy, the 585,000-dictionary file, and the protected copies named in the design
- **THEN** every outcome and page count is what it was before this change, each file charges no more than 75% of its budget, and every engine on every fixture except `compress-json-bomb.pdf` gives the output it gave before (trailer `/ID` aside, `Date.now` fixed; Compress PDF's encrypted outputs compared once decrypted)

#### Scenario: The reading's qpdf instance

- **WHEN** a tool reads any crafted shape, or a file whose chain the count cannot read
- **THEN** the reading starts the same number of qpdf instances as before this change, and only qpdf calls are withheld

### Requirement: What the opening count charges

Each stream SHALL be charged once: 16 units per unpacked byte times its predictor weight (PNG 6, TIFF 12 at 8 bits or more, 32 under), 20,000 a stream, 200 a cross-reference entry (free entries included), and for object streams 400 a token, 600 more a dictionary key, 10,500 more a repeated key and 1,000 an object. The count SHALL stop as soon as its answer is known. (SPEC.md: Privacy, limits and security)

#### Scenario: Filter chains and rows

- **WHEN** an object or cross-reference stream names two or more of the six unpacking filter names, or has a predictor row past 4 MiB
- **THEN** the count gives over at once

#### Scenario: Streams qpdf never unpacks

- **WHEN** an object stream is named by no newest entry, or its own place is missing or free
- **THEN** it costs nothing

#### Scenario: A stream named many times

- **WHEN** 2,000 entries name one object stream
- **THEN** it is charged once

#### Scenario: Deep nesting and many keys

- **WHEN** an object nests past 64 levels, or a dictionary holds more than 4,096 keys
- **THEN** the rest of that object is charged as one-byte tokens, and every further key as repeated

#### Scenario: An object stream described by reference

- **WHEN** an object stream's `/Type`, `/N` or `/First` is given by reference, and its first object opens a comment or a string
- **THEN** the stream is charged its bound in doubt, and a file whose hidden objects pass the budget is turned away as too large inside to check

### Requirement: A stream that fails to unpack is charged closed

A stream that fails to unpack SHALL be charged what was counted plus the bound of the packed bytes it did not accept, unless a fresh decompressor given exactly the bytes before a place matching its output's Adler-32 closes cleanly there, which proves junk after a clean end. (SPEC.md: Privacy, limits and security)

#### Scenario: A stream that fails part-way

- **WHEN** a stream's data stops unpacking part-way with no clean zlib end
- **THEN** it is charged what was counted plus the bound of the packed bytes not accepted

#### Scenario: Junk after a clean end

- **WHEN** an object stream's data ends cleanly and is followed by a stray line end
- **THEN** only the output before the clean end is charged, and the file reads as it did before this change

### Requirement: Cross-reference entries are capped

More than 1,048,576 cross-reference entries plus one for every two bytes of file, across all sections, SHALL be over, free entries included. (SPEC.md: Privacy, limits and security)

#### Scenario: Many free entries

- **WHEN** a tool reads a 1.09 MB file of 40 cross-reference streams of a million free entries each
- **THEN** the count gives over and the file is turned away as too large inside to check within the bound of the first requirement (3.7 s for `--show-npages` alone on `main`)

### Requirement: The cross-reference chain is read as qpdf reads it

The count SHALL read sections newest first, the first entry for an object number in a section winning, a classic table before its `/XRefStm`, free entries deleting, at most 64 sections, and SHALL charge every place any section gives for an object stream. (SPEC.md: Privacy, limits and security)

#### Scenario: An object number placed twice in one section

- **WHEN** a section places an object stream's number twice, the first at a 256 MiB stream
- **THEN** the 256 MiB stream is charged and the file is turned away as too large inside to check

#### Scenario: Older sections that place many numbers elsewhere

- **WHEN** two cross-reference streams list the same 8,000,000 numbers as in use at different offsets
- **THEN** at most 1,048,576 extra places are held, the chain past that is read by the raw-byte scan, and the count takes no longer than the same file with one place for each number

### Requirement: A chain the count cannot read

Where the count cannot read the chain, it SHALL scan the raw bytes everywhere, including other streams' data, for every dictionary that could be a cross-reference or object stream (`/N` with `/First` in any spelling, `/Type /XRef` or `/ObjStm`, or one that does not read), charging ciphertext with no key and anything that fails to unpack its bound, and SHALL let qpdf decide when they fit. (SPEC.md: States every tool handles, Damaged file)

#### Scenario: Damaged files

- **WHEN** every tool reads each of Repair PDF's damaged kinds and every damaged fixture
- **THEN** each outcome is the one it gave before this change, with the Repair link where it had one

#### Scenario: A damaged encrypted file holding object streams

- **WHEN** a file's chain cannot be read, it is encrypted, it holds object streams, and no key is known (no password, or a wrong one)
- **THEN** the streams that need no key are counted first; the rest wait for the reading's one key call, and with no key qpdf opens none of the file's objects, so the reading asks for the password as before; with the password each such stream whose header and dictionary read is decrypted and counted, and one that does not read is charged its bound

#### Scenario: A damaged file holding a large object stream

- **WHEN** a file's chain cannot be read and it holds a stream with `/Type /ObjStm` that unpacks past the budget, or a dictionary with `/N` and `/First` hidden inside another stream's data
- **THEN** the reading outcome is unsupported, too large inside to check, and qpdf is not asked

### Requirement: Encryption values in object streams are turned away

When the trailer's `/Encrypt` or `/ID`, or any value inside `/Encrypt`, resolves to an object inside an object stream, the file SHALL be turned away as too large inside to check before any qpdf call, as ISO 32000 forbids both and qpdf unpacks that stream before it checks a password. (SPEC.md: Privacy, limits and security)

#### Scenario: `/Encrypt` inside a large object stream

- **WHEN** a tool reads a 262 KB file whose `/Encrypt` sits in a 256 MiB object stream, with and without a password
- **THEN** the reading outcome is unsupported, too large inside to check, within the bound of the first requirement (31 s on `main`)

### Requirement: Encrypted files are counted with qpdf's file key

For an encrypted file the count SHALL charge the cross-reference streams first; when bounds cannot settle it, the reading SHALL ask its own qpdf once for the method and file key through one narrow reader, and the count SHALL decrypt and count each object stream in turn. qpdf's recovered password SHALL never be read, and the key SHALL never leave the count. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: With the password

- **WHEN** a tool reads AES-256 and RC4 copies, written by qpdf, of a file over its count (the catalog names an array of a million numbers in an object stream) with their password
- **THEN** each is turned away as too large inside to check, within 1.5 times a same-run reference plus 0.2 s, under 3 s in Node

#### Scenario: Without the password

- **WHEN** a tool reads the same files with no password or a wrong one
- **THEN** the reading asks for the password, as before this change, in under 1 s in Node

#### Scenario: Ordinary protected files

- **WHEN** every tool reads `password.pdf`, `restricted.pdf`, `compress-password.pdf` and the protected ordinary copies, with the opening and the owner password
- **THEN** every outcome is the one it gave before this change; any turned away stops the build

#### Scenario: The key leaves nothing behind

- **WHEN** RC4 and AES-128 copies opened with the owner password and an AES-256 copy are read, each too large for bounds to settle
- **THEN** the key call runs once, and neither the key (hex or bytes) nor the recovered password appears in the outcome, the printed text returned, any error, any worker message or the console

#### Scenario: Per-stream crypt filters

- **WHEN** a tool reads an RC4 V 4 copy of the 40-stream file whose object streams each carry `/Crypt` with `/DecodeParms /Name /Identity`
- **THEN** each object stream is counted as plain data, as qpdf 12.2 reads it (pinned: `/Identity` is not decrypted, `/StdCF` is), and the file is turned away as too large inside to check with no qpdf call, within the bound of the first requirement; built just under its budget, it reads as ready

#### Scenario: An encryption dictionary that is not one

- **WHEN** a file's trailer gives `/Encrypt null`, or an `Encrypt` name appears where qpdf finds no encryption
- **THEN** the count does not switch off: the file is counted as a plain file, and a file over its count is turned away as too large inside to check

#### Scenario: The key call in jobs

- **WHEN** Protect with a password, Remove a password and Compress PDF are run on large protected copies that bounds cannot settle
- **THEN** each job makes the key call once, through the one shared helper, on an instance it already starts; no write, rewrite or check carries any `--show-encryption` option; and neither the key nor the recovered password appears in any message, failure, the console or the output

#### Scenario: No Web Crypto

- **WHEN** the decryption key is left empty in the engine's tools
- **THEN** a stream that must be decrypted is charged its bound, and the file is turned away as too large inside to check if bounds cannot settle it

### Requirement: Openings of a file are bounded across a reading and a job

One opening allowance SHALL be made per reading or job and passed as a parameter; each qpdf call that opens the visitor's bytes, at reading or in a job, SHALL spend the file's count from it. A reading SHALL spend at most 4 budgets and a job at most 8; every job that opens the visitor's bytes SHALL count the file at its start. (SPEC.md: Privacy, limits and security)

#### Scenario: A reading near its budget

- **WHEN** a file charges about 90% of its budget and the re-pack count needs raw data from more than two calls
- **THEN** the reading makes two raw reads, no more than 4 budgets are spent, and the file is turned away as too large inside to check; the same file with a cheap count makes every raw read it needs and reads as ready

#### Scenario: Engines that open the file at reading

- **WHEN** Flatten PDF, Fill a form and Repair PDF read a file that charges about 90% of its budget, which a plain reading accepts
- **THEN** their own openings spend from the same allowance, and the file is turned away as too large inside to check; at about 50% it is not

#### Scenario: A job given a file that is over

- **WHEN** any engine's job is given a file that charges past its budget, without reading it first
- **THEN** the job stops before any qpdf call on the file with the existing output-limit failure and its shared sentence (Repair PDF with its too-damaged failure), and no new words

#### Scenario: Jobs that read the file inside them

- **WHEN** PDF to JPG and PNG or PDF to text runs a job
- **THEN** the file is counted once in that job, and the reading inside the job spends from the job's allowance

#### Scenario: Every opening is listed

- **WHEN** the capture test runs every PDF engine's reading and job on `text.pdf`, `pages-500.pdf`, `fill-kinds.pdf`, `compress-password.pdf` with its password and `damaged-xref.pdf`
- **THEN** every qpdf call naming a path that holds the visitor's bytes spends one opening from the allowance, and a stand-in job that opens the file once more without spending is caught

#### Scenario: Files with nothing to count

- **WHEN** a file charges nothing, such as the 110 MB file
- **THEN** its reading and jobs open it as before

### Requirement: The opening count adds no request and sends nothing

The count SHALL run in the tool worker with the browser's own decompressor and Web Crypto handed to the engine by the worker, inside the shared reading file, with no new qpdf instance; it SHALL send, store, log or put in an error nothing of the file, its password or its key. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload and uniform-requests tests

- **WHEN** the browser tests pick the 40-stream file, a dense file and two ready files on Rotate PDF and Compress PDF, and on Remove a password an encrypted file over its count and Protect's outputs of the 120,000-page file and of `pages-500.pdf`, each with its password, the last run through to its download
- **THEN** nothing is stored, the page and worker consoles are empty, and no request carries the file, its name, its password or its key (hex or base64); the uniform-requests test, unchanged, still passes on every PDF tool page

#### Scenario: Engines do not use Web Crypto themselves

- **WHEN** lint and the built-worker check run
- **THEN** they fail if an engine names `crypto` in any spelling, if `crypto.subtle` is used outside the tool worker's own file, or if the count's code is in any built file but the shared reading file
