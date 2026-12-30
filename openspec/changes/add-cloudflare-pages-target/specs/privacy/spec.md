# privacy

## ADDED Requirements

### Requirement: The Privacy page names the host it is served by

The Privacy page SHALL name the company that serves the build it is in, how long that host lets a browser keep its copies, and what that host may add on its own, such as reports of failed requests or a check for robots. Builds for different hosts SHALL differ only in sentences about the host. Until the owner approves the page it SHALL NOT be built or linked. (SPEC.md: Whole site)

#### Scenario: The Cloudflare build

- **WHEN** the Privacy page is rendered for the Cloudflare build
- **THEN** it says Cloudflare serves the site and receives the visitor's IP address, that it may ask for reports of failed requests and may set a cookie when it checks for robots, and it does not name GitHub

#### Scenario: The preview

- **WHEN** the Privacy page is rendered for the GitHub Pages preview
- **THEN** its words are unchanged

#### Scenario: An unknown host

- **WHEN** a build names a host the site has no words for
- **THEN** the build stops

## RENAMED Requirements

- FROM: `### Requirement: The Privacy draft says what following a link tells GitHub`
- TO: `### Requirement: The Privacy draft says what following a link tells the host`

## MODIFIED Requirements

### Requirement: The test of what the host sees

An end-to-end test SHALL serve each built site (both builds) from a local server sending the cache headers of the host the build is for and recording each request. For every tool page it SHALL pick several different inputs, each in a new browser, run a job where one can and fail unless the server's record after the pick and after the main button is the same for every input. A slow mode SHALL repeat key comparisons, and every request SHALL pass the no-upload watcher. (SPEC.md: Browser tools; Definition of done)

#### Scenario: Every tool page is covered

- **WHEN** the test runs
- **THEN** it covers every tool page in the registry, each against the build that publishes it (Phase 1 pages against the published build, held pages against the full test build), and a tool page with no inputs listed in its table fails the test

#### Scenario: An engine fetches something for some files only

- **WHEN** a change makes a tool fetch a file for some inputs and not others, such as `fflate` only for files with lossless pictures
- **THEN** the test fails, naming the page and the inputs, with the requests expected and those received

#### Scenario: Slow mode

- **WHEN** the server holds back PDF.js's files for longer than the thumbnail limit
- **THEN** the test compares `text.pdf` with `damaged-xref.pdf` on one PDF page, and one file with three on Merge PDF, and fails if any request differs or is repeated

#### Scenario: Each request is checked for file data

- **WHEN** the test records the requests of a pick and a job
- **THEN** each one passes the no-upload watcher against that tool's exact list of files, built from the engine's declared libraries and its static imports, with the file names and any password as secrets

#### Scenario: Files the browser already holds

- **WHEN** the browser answers a request from its own cache within the cache lifetime the server sends
- **THEN** the server records nothing for it, as the host would record nothing, because no compared browser context routes or replays requests

### Requirement: The Privacy draft says what following a link tells the host

While it is a draft, the Privacy page SHALL say what following a next step, or the Repair link where Repair PDF is published, can tell the host the build names, as the scenarios list, and that nothing of the file goes with it; each tool it names SHALL be published in that build. (SPEC.md: Whole site; CLAUDE.md: Owner decisions, 7 Dec 2026 and 11 Dec 2026)

#### Scenario: The next-steps paragraph

- **WHEN** the unit tests read the Privacy page's section on what the host can tell
- **THEN** it says, as a draft, that a next step shows only when a job gave one file and never for a zip, text or no new file; that one file on Split PDF means the file had one page; where Compress to a target size is published, that on its pages the links show whether or not the target was reached; that the time of the request tells roughly when the job finished; and that nothing of the file goes with it

#### Scenario: Pictures with next steps

- **WHEN** the unit tests read the paragraph while PDF to JPG and PNG, and Extract images where it is published, name Image to PDF
- **THEN** it also says that one file there means one page, and, where Extract images is published, exactly one picture this tool copies, and that Extract images uses the same link for a JPG and a PNG

#### Scenario: Tools that give no new file when there is nothing to change

- **WHEN** the unit tests read the paragraph while Compress PDF, Crop PDF, Resize pages, Grayscale PDF, Repair PDF, Flatten PDF or Remove a password is published and names a next step
- **THEN** it also says that on each of those published pages a job gives a new file only when there was something to change, so following a link there can tell the host the file had something to change, and on Remove a password that it had a password or restrictions; a unit test fails if a tool with that outcome names a step and the sentence leaves its page out

#### Scenario: How GitHub can tell

- **WHEN** the unit tests read the next-steps paragraph, and the Repair paragraph where Repair PDF is published
- **THEN** each says the host, by its name, can tell this for example through the address the browser sends, and that dropping that address would not stop requests being linked by IP address and timing, with no absolute claim and no word from "Banned patterns"

#### Scenario: Next steps are removed

- **WHEN** no published tool names a next step but the paragraph is still on the page
- **THEN** a unit test fails and says to remove or reword it

### Requirement: The Privacy draft names only tools published in its build

Each paragraph, sentence or phrase of the Privacy page that names a tool, or speaks of an input or behaviour only a held tool has, SHALL be shown only in a build that publishes that tool. The page built for launch SHALL describe the published tools only; the full test build SHALL show every paragraph. Releasing a tool SHALL show its words with no edit to the page. (SPEC.md: Whole site; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: The launch draft

- **WHEN** the published build makes `/privacy` while the eleven Phase 2 tools are held
- **THEN** it names no held tool and none of their pages (Crop PDF, Resize pages, the Compress PDF to 100 KB to 2 MB pages, Grayscale PDF, Repair PDF, Flatten PDF, WebP to PDF and TIFF to PDF, PDF to text, Extract images, Fill a form, Edit PDF), says nothing of form answers, placed items, whiteout, the Repair link or a text file result, and keeps every sentence about the Phase 1 tools, passwords, text, drawings, pictures, the browser, the policy and the host

#### Scenario: Lists of tools in one sentence

- **WHEN** a sentence lists several tools, such as the tools that give no new file when there is nothing to change
- **THEN** it lists only the published ones, built from the same rule as the pages, and reads as a whole sentence in both builds (in the published build: Compress PDF and Remove a password)

#### Scenario: The full test build

- **WHEN** the full test build makes `/privacy`
- **THEN** it shows every paragraph of the draft as it is before this change

#### Scenario: A held tool is released

- **WHEN** a tool's hold mark is removed
- **THEN** its paragraphs and phrases show on the published build's Privacy page with no other edit, and the Privacy guards in the unit tests check them

#### Scenario: The guards follow the build

- **WHEN** the unit tests render the Privacy page's body once with the published build's tools and once with every declared tool
- **THEN** every guard runs on each rendered text against that build's published tools (the next-steps, names and picture guards included, and the something-to-change list built by the page's own rule filtered to published tools), and a test fails if any phrase in the per-tool table of a tool not published in that build (its names, and held-only words such as "form answer", "where you place things", "the program that reads damaged files", "a text file") appears, or if the full build's text lacks any

#### Scenario: Starting a job, said once for every tool

- **WHEN** either build renders the Privacy page
- **THEN** under "Who serves the site" it says, as a draft, that on every tool page a file that cannot be used when chosen starts no job, so when a job's programs are fetched the host, by its name, can tell the file was not turned away, and that nothing of the file's contents, name or size goes with them

#### Scenario: Lists keep their order

- **WHEN** the full build renders a sentence that lists tools
- **THEN** its words are exactly today's, in today's order

#### Scenario: A screen reader user reads the launch draft

- **WHEN** a screen reader user moves through the launch draft by headings
- **THEN** every heading still has at least one paragraph under it, and no empty paragraph, list item or stray comma is left where words were removed
