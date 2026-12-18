# privacy Specification

## Purpose

The promise from `SPEC.md`, which must be literally true: browser tools never send the file anywhere, and server tools delete it within an hour. This capability covers how the code keeps it for browser tools, the site-wide rules on scripts and tracking, and the Privacy page. Derived from "Privacy, limits and security" in `SPEC.md`, which stays the source of truth if the two ever differ. Rules for the conversion server are in the `conversion-server` capability.

## Requirements

### Requirement: Browser tools send no file data

For a browser tool, no request that leaves the page or one of its workers SHALL carry file contents, file names or passwords. (SPEC.md: Browser tools)

#### Scenario: A job runs in a browser tool

- **WHEN** a visitor chooses a file and runs a job in a browser tool
- **THEN** no request made from the page or its workers carries any part of the file, its name or a password

### Requirement: The no-upload test

Each browser tool SHALL have an automated test that fails the build if the tool makes any upload while processing. The test SHALL watch every request from the page, its workers and its service worker, from file pick to download. (SPEC.md: Browser tools; Definition of done)

#### Scenario: A request carries a body

- **WHEN** a request with a body is made between file pick and download, even if the body is encoded or compressed
- **THEN** the no-upload test fails and the build fails

#### Scenario: File data is put in an address

- **WHEN** code sends the file, text or metadata taken from it, its name or a password in a query string, an image address or a socket message
- **THEN** the no-upload test fails and the build fails

#### Scenario: A request goes to another origin

- **WHEN** a request goes to any origin other than the site's own between file pick and download
- **THEN** the no-upload test fails, unless the change names that origin and the owner has approved it

#### Scenario: A browser tool is finished

- **WHEN** a browser tool is called done
- **THEN** its no-upload test exists, runs in CI and passes

### Requirement: Passwords stay in the browser

Passwords typed into Protect or Unlock SHALL stay in the browser. They MUST NOT be stored, logged, put in a URL or sent anywhere. (SPEC.md: Browser tools)

#### Scenario: A password is typed

- **WHEN** a visitor types a password and the job finishes
- **THEN** the password is in no request from the page, a worker or the service worker, no URL, no console message and no browser storage

### Requirement: No fixed size limit, with a warning

Browser tools SHALL have no fixed size limit. Above 100 MB the page SHALL warn that the job may be slow or run out of memory on a phone. (SPEC.md: Browser tools)

#### Scenario: A 150 MB file is chosen

- **WHEN** a visitor chooses a 150 MB file in a browser tool
- **THEN** the page shows the warning and still lets the job run

### Requirement: Offline use

From phase 2, a service worker SHALL cache tool pages and engines so that browser tools work with no connection. It MUST NOT cache the visitor's files. (SPEC.md: Browser tools)

#### Scenario: The connection drops

- **WHEN** a visitor who has used a browser tool before opens it with no connection
- **THEN** the page loads and the job runs

#### Scenario: The cache is inspected

- **WHEN** the service worker's cache is listed after a job
- **THEN** it holds only the site's own pages and engines, and none of the visitor's files

### Requirement: Content Security Policy

The site SHALL send a strict Content Security Policy that allows scripts from the site's own origin only, plus what WebAssembly needs. Without headers, it SHALL be a meta tag on every page, before any stylesheet or script. It SHALL deny by default, allow no `'unsafe-inline'` or `'unsafe-eval'`, allow an inline block only by its hash, and allow requests to the site's own origin only. (SPEC.md: Privacy, limits and security, Whole site)

#### Scenario: A third-party script is added

- **WHEN** a page tries to load a script from another origin
- **THEN** the browser blocks it under the policy

#### Scenario: An inline script or eval is tried

- **WHEN** a page runs an inline script or calls `eval`
- **THEN** the browser blocks it, and only what WebAssembly needs is allowed beyond the site's own scripts

#### Scenario: Every page carries the policy

- **WHEN** any built page, including the 404 page, is read as served
- **THEN** it has exactly one policy tag, straight after the character set tag and before any stylesheet, script or link, and the policy denies by default

#### Scenario: Only the page's own runnable inline blocks are allowed

- **WHEN** a page's policy is read
- **THEN** its script and style allowances are the site's own origin plus the hash of each inline script and style block on that page that the browser would run or apply, and no other hash; a data block such as JSON-LD is not hashed, and a page with no such block lists no hash

#### Scenario: Requests and loads from another origin

- **WHEN** a page or one of its workers tries `fetch`, `XMLHttpRequest`, `sendBeacon`, a WebSocket or an EventSource to another origin, or the page tries to load a script, stylesheet, image, font, frame or object from another origin
- **THEN** the browser blocks it under the policy

#### Scenario: What the policy does not stop

- **WHEN** the page navigates, opens a window, follows a link, is sent elsewhere by a meta refresh, uses WebRTC or prefetches a name, or a request goes to the site's own origin (on the preview, the whole `github.io` origin of the account), with or without a body
- **THEN** the policy does not stop it, and the no-upload test remains the guard that no file data leaves the page

#### Scenario: Pictures the site draws

- **WHEN** a tool shows a page thumbnail or a picture's thumbnail
- **THEN** it is shown from a `blob:` address of the page, which the policy allows, and no `data:` address is allowed for images

#### Scenario: No base address and no form sending

- **WHEN** a page tries to set a `<base>` address or submit a form
- **THEN** the browser refuses it under the policy

#### Scenario: Pages look and work the same

- **WHEN** any page is opened, with or without a keyboard or a screen reader, and any tool's job is run
- **THEN** the page looks, reads and behaves as before the policy, and every existing end-to-end and no-upload test passes with no change beyond importing the shared watching fixture (in tests that open their own browser context, calling its watch helper), and, in test helpers that fetched a `blob:` address, read a worker's own address or listed every `Blob` the page made, an equivalent check that keeps the same assertion, or a wait for a thumbnail where starting PDF.js's worker now takes one more step

#### Scenario: What a meta tag cannot carry

- **WHEN** the policy is a meta tag
- **THEN** it carries no `frame-ancestors`, `report-uri`, `report-to` or `sandbox` directive, because browsers ignore them there, and the gap is recorded so that a host that sends headers at launch can send the policy as a header with `frame-ancestors 'none'`

#### Scenario: A preview under a sub-path

- **WHEN** the site is built under a sub-path for the preview
- **THEN** every page carries the same policy, the preview's `noindex` tag is still there, and every link, script and worker still works

### Requirement: No advertising or tracking

The site SHALL carry no advertising or tracking scripts. It SHALL make no request to any origin other than its own, apart from the conversion server for a server tool, cookieless analytics if used, and any origin the owner has approved. Analytics MUST set no cookies and MUST NOT record file names or anything about a file, and until the owner decides otherwise SHALL be cookieless page counts. (SPEC.md: Whole site; Architecture and tech stack, Analytics; Open decisions)

#### Scenario: A page is loaded

- **WHEN** any page is loaded
- **THEN** no cookie is set and no request goes to an origin other than the site's own, the conversion server, cookieless analytics if the owner has chosen it, or an origin the owner has approved

#### Scenario: More than page counts is proposed

- **WHEN** a change proposes analytics beyond cookieless page counts
- **THEN** the change is stopped and the owner is asked

### Requirement: No pop-ups

The site SHALL show no pop-up of any kind, including a cookie banner, newsletter prompt, chat bubble, "rate us" or upgrade prompt. (SPEC.md: Banned patterns; What we are building, rule 3)

#### Scenario: A first visit and a finished job

- **WHEN** a visitor opens the site for the first time, and again when a job finishes
- **THEN** nothing appears over the page

### Requirement: The Privacy page matches the code

The Privacy page SHALL say in plain words what happens to a file for each kind of tool, and SHALL be checked against the code before each release. (SPEC.md: Whole site; Build phases)

#### Scenario: A release is prepared

- **WHEN** a release is prepared
- **THEN** each statement on the Privacy page is checked against the code, and any that is no longer true blocks the release

### Requirement: Money

Until the owner decides otherwise the site SHALL carry no adverts. A donation link, as a plain text link, is allowed, and where it sits is the owner's call. (SPEC.md: Open decisions, Money)

#### Scenario: Adverts are proposed

- **WHEN** a change proposes adverts
- **THEN** the change is stopped and the owner is asked

### Requirement: Typed text stays in the browser

Text a visitor types into a tool's field SHALL go only to the tool worker, with the job. It MUST NOT be written to browser storage, the page address, the title or the console, be sent with a form, be kept by the browser's form memory, or be offered to an online spell checker. The status line MAY name up to three refused characters, never the text. A tool that takes a text SHALL treat it as a secret in its no-upload test. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The field's markup

- **WHEN** the field of a test entry's text is drawn
- **THEN** it has no name, sits in no form, and has `autocomplete="off"` and `spellcheck="false"`

#### Scenario: A tool with a text is tested

- **WHEN** the no-upload test of a tool that takes a text types a marked text and runs the job
- **THEN** the text, and each word of it, is in no request, header, address, title, console message or browser storage

### Requirement: Drawings stay in the browser

What a visitor draws SHALL go only to the tool worker, with the job, as numbers. It MUST NOT be written to browser storage, the page address, the title or the console, and the page MUST NOT turn it into a picture or a data address. A tool that takes a drawing SHALL check in its no-upload test that no request carries anything once something is drawn. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The pad's code

- **WHEN** the pad's source is checked by a unit test
- **THEN** it never makes a picture or a data address of the canvas and never writes to storage

#### Scenario: A tool with a drawing is tested

- **WHEN** the no-upload test of a tool that takes a drawing draws in the box and runs the job
- **THEN** no request has a body or goes to another origin, and storage, the title and the address hold nothing new

### Requirement: A chosen picture stays in the browser

A picture chosen for an option SHALL go only to the tool worker. Its bytes MUST NOT be held in the widget's state, and neither they nor its name SHALL be sent in a request or written to browser storage, the page address, the title or the console; the page MUST NOT make an address for it. A tool that takes a picture SHALL treat its name as a secret in its no-upload test. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: A tool with a picture is tested

- **WHEN** the no-upload test of a tool that takes a picture chooses a picture with a marked name and runs the job
- **THEN** no request has a body or goes to another origin, the name is in no request, header, address, title, console message or browser storage, and no `blob:` address is made for the picture

#### Scenario: The field's code

- **WHEN** the source of `PictureField` and of the page's picking code is checked by a unit test
- **THEN** neither calls `URL.createObjectURL` or writes to storage

### Requirement: A new password stays in the browser

A new password SHALL go only to the tool worker, with the job, and only the first field's copy. It MUST NOT be held in the widget's state, written to browser storage, the page address, the title or the console, put in any sentence, or sent with a form. The page SHALL forget it when the job finishes, on "Start again", when the last file is removed and when the page is left. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The fields' markup

- **WHEN** the fields of a test entry's new password are drawn
- **THEN** each is `type="password"` with `autocomplete="new-password"`, has no name and no `maxlength`, and sits in no form

#### Scenario: The widget's state

- **WHEN** a test entry's new password is typed and a job is started, then finishes
- **THEN** the widget's state never holds either field's value, only the first field's value is in the worker's run message, and once the job has finished the page holds neither

#### Scenario: No sentence holds the password

- **WHEN** the unit tests make every sentence and status message for many passwords built around a marked string, such as "Qz7#Kw", in each case the rules know (empty, refused characters, a space first or last, too long, the second field part-typed or different, refused by the engine)
- **THEN** none holds the password, the marked string, or any refused character

#### Scenario: A tool with a new password is tested

- **WHEN** the no-upload test of a tool that takes a new password types a marked password in both fields and runs the job
- **THEN** the password is in no request, header, address, title, console message or browser storage

### Requirement: The policy reaches every worker

Every worker the site starts, the tool worker and any worker started inside it, SHALL run under the page's policy, by being started from a `blob:` address of the page whose script holds only an import of the site's own worker file, never file data. No code SHALL start a worker any other way: the site's own code SHALL start workers only through one start helper, and the built files SHALL show no other worker start. (SPEC.md: Privacy, limits and security, Whole site and Browser tools)

#### Scenario: Eval inside a worker

- **WHEN** code running in a worker started the site's way, or in a worker it starts, calls `eval`
- **THEN** the browser blocks it and reports a violation, while WebAssembly still compiles there

#### Scenario: A worker tries another origin

- **WHEN** code running in a worker started the site's way, or in a worker it starts, tries to fetch from another origin
- **THEN** the browser blocks the request before it is sent, reports a violation on that worker, and the other origin receives nothing

#### Scenario: A worker started another way

- **WHEN** the site's source starts a worker outside the start helper, or a built file contains a worker start outside the helper's code (other than PDF.js's own display file, which the site configures never to start one)
- **THEN** lint or the built-file check fails

#### Scenario: Every tool's job under the policy

- **WHEN** each tool's end-to-end tests run their jobs, with thumbnails, WebAssembly and zip output
- **THEN** every job finishes as before and no policy violation is seen in the page or any worker

#### Scenario: Other browser engines

- **WHEN** CI runs the policy checks in Firefox
- **THEN** eval and a request to another origin are blocked in a worker started the site's way and in one nested in it, and one ordinary job of each engine kind finishes with no violation

### Requirement: The policy is checked on every build and in every end-to-end test

A build check SHALL fail if any built page lacks the policy tag or has it after a stylesheet or script, or if a page carries a runnable inline script or style whose hash the policy lacks, a `style` attribute, an inline event handler or a `javascript:` address. Every end-to-end test SHALL fail if the page or one of its workers reports a policy violation. CI SHALL run both. (SPEC.md: Privacy, limits and security, Whole site; Build phases)

#### Scenario: An inline script without a hash

- **WHEN** a built page carries a runnable inline script or style whose hash is not in its policy
- **THEN** the build check names the page and the block, and fails

#### Scenario: A style attribute or event handler in the HTML

- **WHEN** a built page carries a `style` attribute, an `on…` event handler attribute or a `javascript:` address
- **THEN** the build check names the page and fails

#### Scenario: A violation during a test

- **WHEN** any end-to-end test sees a `securitypolicyviolation` event on the page or on the scope of one of its workers
- **THEN** that test fails and names the directive and what was blocked

#### Scenario: The checks run in CI

- **WHEN** a pull request is opened or updated
- **THEN** the build check runs on the root build and on the sub-path build, and the end-to-end tests run with the violation watch

### Requirement: A file's own password is forgotten when it is no longer needed

On every tool, the password a visitor types to open a protected input file SHALL be kept only in the memory of the page and its workers while that file is listed, through Cancel and a failure, and SHALL be forgotten when a job ends with a file or with no new file, on "Start again", when the file is replaced or left out, and when the page is left. A wrong try is kept until replaced and forgotten in the same cases. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: After a result

- **WHEN** a job on a protected file ends with a file, or with no new file
- **THEN** the file's password is no longer held, and choosing the same file again after "Start again" asks for it again

#### Scenario: After a failure or Cancel

- **WHEN** a job on a protected file fails or is cancelled
- **THEN** the password is still held, and "Go back to your file" runs again without typing it

#### Scenario: Leaving

- **WHEN** the visitor presses "Start again", replaces or removes the file, or leaves the page
- **THEN** the file's password is no longer held

### Requirement: The Privacy page draft says what happens for each kind of tool

Until the owner has reviewed it, the Privacy page SHALL be an agent's draft, written from what the code does. In plain words it SHALL say where every published tool processes a file; what the page and its worker hold and when they let go; what happens to passwords, typed text, drawings and pictures given to a tool; what the site does not do; what the browser itself may do; what the Content Security Policy blocks and does not; and who serves the site. (SPEC.md: Whole site; Build phases, Phase 1)

#### Scenario: The page is read

- **WHEN** a visitor opens `/privacy`
- **THEN** it has one heading, "Privacy", and a section for each topic above, in served HTML with no script

#### Scenario: Every published tool runs in the browser

- **WHEN** every tool in the registry runs in the browser, as today
- **THEN** the page says that no tool on the site runs on a server today, and describes no upload, server limit, deletion time or other behaviour of a later phase

#### Scenario: Kinds of input are named by the tools that take them

- **WHEN** the page speaks of typed text, drawings, pictures or passwords
- **THEN** it names exactly the published tools whose registry options take them (and Remove a password for an input file's password), by their registry names, and says what the page does with each, as the code does it

#### Scenario: A password is kept, and forgotten

- **WHEN** the page describes when a password is forgotten
- **THEN** it says a failed or cancelled job keeps it, and names only the moments the code forgets it: a job that made a new file or told the visitor no new file was needed, the file replaced or removed, "Start again", and leaving the page

### Requirement: The Privacy draft is marked and kept from search engines

While the owner has not approved it, the Privacy page SHALL begin, under its heading, with one plain line saying it is a draft written from what the site's code does and not yet checked by the person who runs the site. It SHALL carry `noindex` when built at the site's root, and SHALL be left out of the sitemap. Approval is marked by the owner's word, in a change that removes the line and marks the page written. (SPEC.md: Build phases, 6; owner decision 13 Nov 2026)

#### Scenario: The draft at the site's root

- **WHEN** the site is built at its root and the Privacy page still shows the draft line
- **THEN** the page carries `noindex`, keeps its canonical and social tags, and `sitemap.xml` does not list it

#### Scenario: A draft marked written by mistake

- **WHEN** the Privacy page is marked written while it still shows the draft line, or marked not written while it shows neither the draft line nor a placeholder sentence
- **THEN** the build check names the page and fails

### Requirement: Every sentence on the Privacy page is literally true

Each statement on the Privacy page SHALL be true of the code as built, and the change that writes it SHALL list each claim with the code that makes it true and the test or release check that proves it. The page MUST NOT make an absolute claim ("100%", "never", "secure" and the like), invent a person, contact or motive, or claim the policy reaches the file-reading workers in a browser not yet checked. (SPEC.md: Privacy, limits and security; Banned patterns)

#### Scenario: The page's words are checked

- **WHEN** the unit tests read the Privacy page, without its frontmatter and comments
- **THEN** they find no absolute claim from the list in design.md, no word from "Banned patterns", no exclamation mark and no email address

#### Scenario: The policy section

- **WHEN** the unit tests read the section on the Content Security Policy
- **THEN** its unconditional sentence speaks of the page only and names no worker; workers are named only where it says the tests check them in Chrome and Firefox; it says the policy has not yet been checked in Safari; and it names what the policy does not stop (links, opening another page, WebRTC, DNS prefetch, requests to the site's own address)

#### Scenario: Safari has not been checked by hand

- **WHEN** the hand check in issue #7 that the policy reaches PDF.js's worker in Safari has not been done
- **THEN** a unit test fails if the Safari sentence is removed without the guard being changed in the same change

#### Scenario: A server tool is added

- **WHEN** a tool whose registry entry runs on the server is added while the page says that every tool works in the browser or that no tool runs on a server
- **THEN** a unit test fails with a message saying to update the Privacy page and ask the owner before the tool ships

#### Scenario: The browser-only sentences are reworded away

- **WHEN** every published tool runs in the browser but the page no longer holds any of the listed browser-only sentences
- **THEN** a unit test fails, so the server guard cannot switch off silently

#### Scenario: A tool gains a text, drawing, picture or new-password option

- **WHEN** a published tool gains such an option, or a named tool is renamed, and the page's section for that kind does not name exactly the matching tools
- **THEN** a unit test fails and names the tools to add or remove

### Requirement: No page stores anything in the browser

No page SHALL set a cookie or write to `localStorage`, `sessionStorage`, IndexedDB or the origin private file system, on load or after a job. Until the offline service worker ships, no page SHALL write a Cache API entry; after that, the cache SHALL hold only the site's own pages and engines, never a visitor's file. (SPEC.md: Whole site; Privacy, limits and security, Browser tools)

#### Scenario: Every page is opened

- **WHEN** the site end-to-end test opens each built page, including the 404 page, and waits for the network to settle
- **THEN** the browser holds no cookie for the site, those stores are empty, and every request was a `GET` with no body and no query string, to the site's own origin and a path that exists in the build

#### Scenario: A job finishes

- **WHEN** a tool's no-upload test finishes its job
- **THEN** the browser holds no cookie for the site and those stores are empty, as each tool's test already checks

#### Scenario: The offline service worker ships

- **WHEN** a later change adds the phase 2 service worker cache
- **THEN** that change rewrites the Privacy page's storage sentences and lets the checks find only the site's own pages and engines in the cache

### Requirement: Which site files a tool page requests does not depend on the file

While the browser keeps the copies the host's cache headers allow, the site files a tool page requests after a pick, and after the main button, SHALL be chosen by the tool, not by what the visitor's file holds: its kind, damage, password, pages, size, pictures, how many files there are, or how the job ends. Only the visitor's own actions may change them. The known exceptions SHALL be named. (SPEC.md: Privacy, limits and security; owner, 22 Nov 2026)

#### Scenario: A PDF that reads and one that is damaged

- **WHEN** a visitor picks `text.pdf` on a PDF tool page, and in a fresh browser picks `damaged-xref.pdf` on the same page
- **THEN** the same site files are requested after each pick, PDF.js's files among them, although the damaged file draws no thumbnail

#### Scenario: A file that needs a password

- **WHEN** a visitor picks `password.pdf` and has not yet typed its password, then types it
- **THEN** the files requested after the pick are the same as for a file with no password, and typing the password requests no further file

#### Scenario: A file of the wrong kind

- **WHEN** a visitor picks a file the page does not take, such as `not-a-pdf.pdf` on a PDF tool page or a PDF on an Image to PDF page
- **THEN** the same site files are requested as for a file the page takes, and the page then says the file cannot be used

#### Scenario: A JPG and a PNG

- **WHEN** a visitor picks a JPG, and in a fresh browser a PNG, or a picture that cannot be read, on any Image to PDF page
- **THEN** the same site files are requested after each pick, `fflate` and the picture thumbnail step among them

#### Scenario: One file and several

- **WHEN** a visitor picks one file on a tool that takes several, and in a fresh browser picks three
- **THEN** the same site files are requested after each pick, the same number of times

#### Scenario: A slow connection

- **WHEN** the site's files arrive slowly, so that PDF.js's files take longer than the 10-second thumbnail limit
- **THEN** a readable file and a damaged file, and one file and three, still lead to the same requests, each made once; and when they take longer than the page waits (60 seconds), no worker is ended before its files have arrived, so none is asked for again because of the file

#### Scenario: Jobs that end differently

- **WHEN** jobs run on files that give a new file, give no new file (Compress PDF on a file it cannot make smaller) or fail
- **THEN** the same site files are requested after the main button for each, with `fflate` for every Compress PDF job and pdf-lib for every Add page numbers, Watermark and Sign PDF job

#### Scenario: A signature picture

- **WHEN** a visitor chooses a signature picture in Sign PDF that is a JPG, a PNG, or a file of the wrong kind
- **THEN** no site file is requested for the picture itself

#### Scenario: The known exceptions

- **WHEN** the browser has no usable cache, its copies are older than the cache lifetime (10 minutes on GitHub Pages), a page of the file is slow to draw, the main button is pressed while PDF.js's files are still arriving, a worker crashes while reading, or a job runs longer than the cache lifetime
- **THEN** a program may be asked for again, and how often may depend on the file; design.md names each case and the Privacy page does not claim them closed

#### Scenario: What the host can still see

- **WHEN** someone reads the host's log of a visit
- **THEN** it can show which tool page was opened and when, when a pick was made, and on some tools when a job was started, and this is what the Privacy page says the host can see

### Requirement: The test of what the host sees

An end-to-end test SHALL serve each built site (both builds) from a local server sending GitHub Pages' cache headers and recording each request. For every tool page it SHALL pick several different inputs, each in a new browser, run a job where one can and fail unless the server's record after the pick and after the main button is the same for every input. A slow mode SHALL repeat key comparisons, and every request SHALL pass the no-upload watcher. (SPEC.md: Browser tools; Definition of done)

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

### Requirement: The Privacy page says what the host can see of a file

The Privacy page draft SHALL say: which programs a tool page fetches is chosen by the tool, not by what the visitor's file holds, damaged, protected and wrong-kind files included; a program can be asked for more than once, and in a few named cases how often can depend on the file; and what the host can see from the requests. Each sentence SHALL be tied in the change's claim table to code and a test. (SPEC.md: Whole site; owner, 22 Nov 2026)

#### Scenario: The page is read

- **WHEN** a visitor reads "What happens to your file" and "Who serves the site"
- **THEN** they find these sentences in plain words, marked with the rest of the draft for the owner's review, claiming no order of requests and no identical requests, with no absolute claim, banned word or exclamation mark

#### Scenario: The code stops making it true

- **WHEN** a change makes a tool page request a file for some inputs only
- **THEN** the test of what the host sees fails, and the sentence must not ship until the code is fixed or the sentence is removed

#### Scenario: A screen reader user reads the page

- **WHEN** a screen reader user moves through the Privacy page by headings
- **THEN** the new sentences are plain paragraphs under their headings, with no script, link or hidden text

### Requirement: Form answers stay in the browser

A form's labels, values and choice words, and the visitor's answers, SHALL be held only in the page's memory and the tool's worker. Answers SHALL go to the tool's worker only with the job, never to PDF.js's worker. They MUST NOT be written to browser storage, the address, the title, the console or an HTML `value` attribute, or be sent with a form, and the page SHALL ask the browser not to remember them. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The list's markup

- **WHEN** a test entry's form is drawn
- **THEN** no text field, check box or drop-down has a `name`, each radio group's buttons share only a page-local name made from the widget id and the field number, no control sits in a form, every control has `autocomplete="off"`, and text fields have `spellcheck="false"` and no `value` attribute

#### Scenario: Where answers go

- **WHEN** a test entry's answers are sent through the real client with a fake worker
- **THEN** they appear once, in the run message's options, and in no thumbnail, close, prepare or inspect message

#### Scenario: Leaving the page

- **WHEN** the page is left by `pagehide`
- **THEN** the state no longer holds the form's fields or any answer

#### Scenario: A form tool is tested

- **WHEN** the no-upload test of a tool that lists form fields types a marked answer and runs the job on a form with marked labels and values
- **THEN** no marked string is in any request, header, address, title, console message or browser storage

### Requirement: Sentences about an answer hold nothing of it

A problem sentence, shown or read out, MAY name up to three refused characters and the answer's length, never the answer or any word of it; the failure sentence SHALL hold nothing of it. A form tool's no-upload test SHALL treat labels, values and answers as secrets. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: Sentences about an answer

- **WHEN** a marked answer is typed that is too long, or holds refused characters, and when the engine refuses the answers
- **THEN** the field's sentence, the status line and the main button's tied sentence hold at most three refused characters and the answer's length, and no other part of the answer; the failure sentence holds none of it

### Requirement: Placements and page previews stay in the browser

Placements SHALL be kept only in the page's memory and sent only to the tool worker with the job. A preview SHALL be made only by the tool worker and shown only through a `blob:` address revoked when it is replaced, when the file is forgotten and when the page is left. Neither SHALL be stored, put in the address or title, logged or sent in any request. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries a placement or a preview

- **WHEN** the harness page is used to pick a file, add, drag, type and remove items, change pages and run the job, with every request recorded and the file's name and a word from its page text as the secrets
- **THEN** every request after the pick passes the shared no-upload rules: only `GET` requests with no body, no query, no header set by a script and no cookie, each for a file on the exact list of the harness build's files for the pick and job phases, none holding a secret; and no cookie, storage entry or address change is made

#### Scenario: A preview's address is revoked

- **WHEN** the shown page changes, the file is removed, or the page is left
- **THEN** the old preview's `blob:` address no longer loads

### Requirement: A placement tool's requests do not depend on the file

Which site files a placement tool fetches SHALL not depend on the file, even when a fetch of the placer's code fails. (SPEC.md: Privacy, limits and security, Browser tools; owner decision of 22 Nov 2026, requests must not depend on the file)

#### Scenario: The placer's code is fetched for every pick

- **WHEN** a test entry with a placement is picked with an ordinary, a damaged, a protected and a wrong-kind file
- **THEN** the placer's code and styles are fetched at the pick in every case, before the file is read, and no other site file is fetched because of what the file holds

#### Scenario: A failed fetch of the placer's code

- **WHEN** the first fetch of the placer's code fails
- **THEN** it is not fetched again by a later render or a later pick on that page, and the page shows the same failure whatever the file holds

### Requirement: Item contents stay in the browser

The words and kinds of placed items SHALL be kept only in the page's memory and sent only to the tool worker with the job. They SHALL never be stored, put in the address or title, logged, or sent in any request, and the harness engine's report SHALL never hold an item's words. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries an item's words

- **WHEN** the harness page is used to pick a file, add a box and a label, type "Jq5label Vx2word" in the label, run the job and download its report, with every request recorded and the file's name, a word from its page text and both typed words as the secrets
- **THEN** every request after the pick passes the shared no-upload rules for the harness build's files, none holds a secret, no cookie, storage entry or address change is made, the console holds no typed word, and the downloaded report holds the label's length and no typed word

### Requirement: Placed items' pictures stay in the browser

A picture chosen for a placed item SHALL go only to the tool worker. Its bytes MUST NOT be held in the widget's state or read on the page beyond its first 1,024 bytes; neither they nor its name SHALL be sent in a request or written to browser storage, the page address, the title or the console; the page MUST NOT make an address for it; and the page SHALL forget it whenever its item is forgotten. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: No request carries an item's picture

- **WHEN** the harness page is used to pick a file, add a box and two photos, choose a picture with a marked name, marked bytes and a size no other Blob on the page has for each photo, run the job and download its report, with every request recorded and the file's name, a word from its page text, both picture names and both byte markers as the secrets
- **THEN** every request after the pick passes the shared no-upload rules for the harness build's files, none holds a secret, no cookie, storage entry or address change is made, no `blob:` address is made for a picture (checked by the shared page-script watcher), the console holds no picture name, and the report holds each picture's type and shown size and no name or byte marker

#### Scenario: The run message holds only the remaining pictures

- **WHEN** the visitor removes one of two photo items, picks a new picture for the other and runs the job, with the page's messages to its workers watched
- **THEN** the run message's item pictures are exactly the remaining item's new picture (by size and byte marker), no item content carries a token, and no Blob in it carries a file name

#### Scenario: The picking code

- **WHEN** the source of the item picture slot and of the page's item-picture picking code is checked by a unit test
- **THEN** neither calls `URL.createObjectURL`, reads a picture past its first 1,024 bytes, or writes to storage

#### Scenario: Forgotten with its item

- **WHEN** an item holding a picture is removed, its picture is replaced by a new pick, or the file is replaced, removed or read again (other than for its password asked again after the result), "Start again" is pressed or the page is left
- **THEN** the page no longer holds the old picture, and a read of it still running in the worker is ended once its files have settled, so it is never read again

#### Scenario: Kept when the password is asked again

- **WHEN** a protected file is read again after the result because "Go back to your file" asked for its password
- **THEN** every item keeps its picture, and no picture is read again

### Requirement: A placement tool's requests do not depend on its pictures

Which site files a placement tool with a picture kind fetches SHALL not depend on the pictures chosen for its items, with one named exception: replacing a picture, or removing its item, while its read is still running ends the reading worker, and a fresh one fetches the read set again at a moment that depends on how long the picture took to read. (SPEC.md: Privacy, limits and security, Browser tools; owner decision of 22 Nov 2026, requests must not depend on the file)

#### Scenario: The same files whatever the pictures

- **WHEN** the harness tool with a picture kind is picked with the same PDF, each case in a fresh browser context against the stand-in host, and its photo items are given no picture, a JPG, a PNG, a damaged picture, a file of the wrong type or a picture over the work budget, each run to the job where it can start
- **THEN** the site files fetched, and how many times each, are the same after the pick and before the job in every case, reading a picture fetches nothing, and every job fetches the same list

#### Scenario: Replacing or removing after a read has finished

- **WHEN** a photo's picture has been read and the visitor picks another for it, or removes the item, in a fresh context
- **THEN** the files fetched and their counts are the same as with no replacement

#### Scenario: The named exception is recorded

- **WHEN** a photo's picture is still being read (a slow PNG within the budget) and the visitor picks another for it, or removes the item, in a fresh context
- **THEN** the test records at most one more fetch of each file of the read set, and nothing else, and the case is named in the design as the exception

### Requirement: Next steps carry nothing of the file

A next step SHALL be a plain link holding nothing of the file, its name or a password. Showing the next steps SHALL make no request and store nothing, and the site asks for no prefetch. Following one SHALL start only the request for that page and then that page's own files. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026 and 7 Dec 2026)

#### Scenario: The result with next steps is shown

- **WHEN** a job finishes and its result lists next steps, and the page is watched for one second while the pointer rests on each link in turn
- **THEN** no request is made from the page or its workers, and no cookie, storage entry or Cache API entry exists

#### Scenario: A next step is followed

- **WHEN** a visitor finishes a merge of a file whose name holds a marker and follows "Compress PDF"
- **THEN** it starts one `GET` for the Compress PDF page with no body, no query and no `Sec-Purpose` or `Purpose` header, whose `Referer` is Merge PDF's plain page address with no query or fragment, and then only Compress PDF's own files before a pick; judged against Merge PDF's tool files and Compress PDF's page files, the no-upload watcher finds no violation from the pick to the new page's load

#### Scenario: Nothing of the result survives the link

- **WHEN** the visitor has followed a next step and then goes Back, whether or not the browser restores the page from its back-forward cache
- **THEN** the result's `blob:` address no longer gives the file, Merge PDF shows its empty picker, and neither page's title nor HTML holds the marker

#### Scenario: The no-upload test

- **WHEN** each tool's existing no-upload test reaches the result
- **THEN** it also checks that every next step's address is a plain page address on the site's own origin holding no part of the file or its name

### Requirement: The Privacy draft says what following a link tells GitHub

While it is a draft, the Privacy page SHALL say what following a next step, or the Repair link where Repair PDF is published, can tell GitHub, as the scenarios list, and that nothing of the file goes with it; each tool it names SHALL be published in that build. (SPEC.md: Whole site; CLAUDE.md: Owner decisions, 7 Dec 2026 and 11 Dec 2026)

#### Scenario: The next-steps paragraph

- **WHEN** the unit tests read the Privacy page's section on what GitHub can tell
- **THEN** it says, as a draft, that a next step shows only when a job gave one file and never for a zip, text or no new file; that one file on Split PDF means the file had one page; where Compress to a target size is published, that on its pages the links show whether or not the target was reached; that the time of the request tells roughly when the job finished; and that nothing of the file goes with it

#### Scenario: Pictures with next steps

- **WHEN** the unit tests read the paragraph while PDF to JPG and PNG, and Extract images where it is published, name Image to PDF
- **THEN** it also says that one file there means one page, and, where Extract images is published, exactly one picture this tool copies, and that Extract images uses the same link for a JPG and a PNG

#### Scenario: Tools that give no new file when there is nothing to change

- **WHEN** the unit tests read the paragraph while Compress PDF, Crop PDF, Resize pages, Grayscale PDF, Repair PDF, Flatten PDF or Remove a password is published and names a next step
- **THEN** it also says that on each of those published pages a job gives a new file only when there was something to change, so following a link there can tell GitHub the file had something to change, and on Remove a password that it had a password or restrictions; a unit test fails if a tool with that outcome names a step and the sentence leaves its page out

#### Scenario: How GitHub can tell

- **WHEN** the unit tests read the next-steps paragraph, and the Repair paragraph where Repair PDF is published
- **THEN** each says GitHub can tell this for example through the address the browser sends, and that dropping that address would not stop requests being linked by IP address and timing, with no absolute claim and no word from "Banned patterns"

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
- **THEN** under "Who serves the site" it says, as a draft, that on every tool page a file that cannot be used when chosen starts no job, so when a job's programs are fetched GitHub can tell the file was not turned away, and that nothing of the file's contents, name or size goes with them

#### Scenario: Lists keep their order

- **WHEN** the full build renders a sentence that lists tools
- **THEN** its words are exactly today's, in today's order

#### Scenario: A screen reader user reads the launch draft

- **WHEN** a screen reader user moves through the launch draft by headings
- **THEN** every heading still has at least one paragraph under it, and no empty paragraph, list item or stray comma is left where words were removed

### Requirement: Kept shared resources are said where they happen

Split PDF, Extract pages and Delete pages SHALL each say that a new file can keep pictures, fonts and drawings only left-out pages showed, and the Privacy draft SHALL say so whenever any of the three is published. A test SHALL fail, naming the page, if any of these sentences is missing while the three tools are published. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: A sentence is removed

- **WHEN** the kept-resources sentence is removed from one of the three pages or from the Privacy draft
- **THEN** the guard test fails, naming the page
