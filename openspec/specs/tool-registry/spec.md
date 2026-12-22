# tool-registry Specification

## Purpose

The single registry file that declares every tool, and everything generated from it: tool pages, navigation, the home page list, group hub pages and the sitemap. Derived from "Tool catalogue", "Architecture and tech stack" and "SEO" in `SPEC.md`, which stays the source of truth if the two ever differ.

## Requirements

### Requirement: One registry declares every tool

The site SHALL declare each tool exactly once, in `src/tools/registry.ts`. Each entry MUST carry the slug or slugs it serves, a name, a page title and description for each URL, group, where it runs (browser or server), phase, accepted file types and related tools, and MAY carry a hold mark. A catalogue row with several URLs is declared once, and each URL it serves gets its own page, title and description. (SPEC.md: Rules for the code, 1; SEO, Specific-search pages; CLAUDE.md: 11 Dec 2026)

#### Scenario: A tool is added

- **WHEN** a new entry with no hold mark is added to the registry and the site is built
- **THEN** the tool has a page at its slug, appears on the home page list under its group, appears on its group hub page and is listed in the sitemap, with no hand-written list of tools, slugs or titles in any page, the navigation, the home page or the sitemap

#### Scenario: A held tool is added

- **WHEN** a new entry with the hold mark is added and both builds are made
- **THEN** the published build has no page, listing, link or sitemap entry for it, and the full test build has all of them

#### Scenario: A row has several URLs

- **WHEN** a tool serves several URLs, such as the compress presets
- **THEN** each URL has its own page with its own title, description and text

### Requirement: Pages are generated from the registry

The site SHALL generate one page for each URL of each published tool, from `src/pages/[slug].astro`, and SHALL generate the home page list, the navigation, hub pages, `sitemap.xml` and `robots.txt` from the registry at build time. The sitemap SHALL list the home page, hub pages, published tool pages and site pages the owner wrote or approved, and no held tool's page, placeholder, unapproved draft or 404 page. (SPEC.md: Rules for the code, 1; SEO; Definition of done; CLAUDE.md: 11 Dec 2026)

#### Scenario: The sitemap matches the registry

- **WHEN** the site is built
- **THEN** `sitemap.xml` lists every published tool page, every group hub page and every published site page except the 404 page, pages still showing an owner placeholder and pages still showing a draft line, and nothing else

#### Scenario: The published build's sitemap

- **WHEN** the published build is made while the eleven Phase 2 tools are held and no footer page is written
- **THEN** `sitemap.xml` lists 24 addresses: the home page, the six hub pages and the 17 Phase 1 tool pages

#### Scenario: The owner writes a placeholder page

- **WHEN** the owner's About page replaces its placeholder and the page is marked as written
- **THEN** the next build lists `/about` in the sitemap and drops its `noindex`

#### Scenario: The owner approves the Privacy draft

- **WHEN** the owner approves the Privacy page, its draft line is removed and the page is marked as written
- **THEN** the next build lists `/privacy` in the sitemap and drops its `noindex`

### Requirement: Registry entries match the catalogue

Each registry entry SHALL use the name, URL, group, "runs in" value and phase given for that tool in the "Tool catalogue" tables of `SPEC.md`. A tool MUST NOT be added to the registry unless it is in the catalogue. (SPEC.md: Tool catalogue)

#### Scenario: An entry is checked against the catalogue

- **WHEN** a registry entry is reviewed
- **THEN** its slug, group, runs-in value and phase equal the catalogue row for that tool

#### Scenario: A tool is not in the catalogue

- **WHEN** a change proposes a tool that the catalogue does not list
- **THEN** the change is stopped and the owner is asked

### Requirement: Seven groups

The registry SHALL place every tool in exactly one of seven groups: Organise pages, Make smaller and fix, Convert to PDF, Convert from PDF, Edit and sign, Protect, Read and check. Each group SHALL declare its hub page's address, title, description, sentence and whether its words claim the device, and SHALL have a hub page once it has a published tool, at an address that is no tool slug or site page. (SPEC.md: Tool catalogue; SEO, Site-wide)

#### Scenario: A hub page is opened

- **WHEN** a visitor opens a group hub page
- **THEN** the page lists every published tool in that group as a text link with a one-line description

#### Scenario: A hub URL matches a tool slug

- **WHEN** a hub page URL would equal a tool slug
- **THEN** the build is not accepted until one of them is changed

#### Scenario: The hub page's parts

- **WHEN** the "Organise pages" hub page is built in the published build
- **THEN** it has one `h1` "Organise pages", the group's launch sentence, and its six published tools' pages in registry order (Merge PDF, Split PDF, Extract pages, Delete pages, Reorder pages, Rotate PDF), each a link with its summary, in the served HTML, with no script, and nothing else between the header and the footer; in the full test build it has the group's own sentence and also Crop PDF and Resize pages to A4 or Letter, in that order, after Rotate PDF

#### Scenario: A group with no published tool

- **WHEN** the site is built while "Read and check" has no published tool
- **THEN** it has no hub page, no home heading and no sitemap entry, and its first tool's change adds them with no hand-written list

#### Scenario: The hub rules rest on open owner questions

- **WHEN** hub pages are built after the owner's "Accept all the defaults" of 11 Dec 2026
- **THEN** the hub addresses (`/organise-pages`, `/make-smaller-and-fix`, `/convert-to-pdf`, `/convert-from-pdf`, `/edit-and-sign`, `/protect`, later `/read-and-check`) and the rule that a group with no published tool has no hub page are the owner's, fixed once launched (questions 1 and 3 of `add-search-basics` are answered with these defaults, and no longer open), and the "Definition of done, The site" hub item is no longer held open by them

#### Scenario: The registry test checks the groups

- **WHEN** the registry test runs
- **THEN** it fails unless every hub address is lowercase with hyphens, unique, and equal to no catalogue slug, footer page path, `/404`, `/sitemap.xml` or `/robots.txt`, and every hub title is under 60 characters and ends with the brand, every hub description is under 155 characters, and the titles and descriptions of tool pages and hub pages all differ from each other

#### Scenario: A hub's words claim the device

- **WHEN** a group's title, sentence or description matches `/device|browser|upload|never leaves|not sent/i`
- **THEN** the registry test fails unless that group declares that its words claim the device, and fails if a group that declares so has any published tool that does not run in the browser

#### Scenario: A server tool joins a group that claims the device

- **WHEN** a test entry adds a server tool to a group whose words claim the device
- **THEN** the registry test fails and names the group

#### Scenario: Keyboard and screen reader

- **WHEN** a hub page is used with a keyboard and a screen reader
- **THEN** Tab reaches every tool link in order with a visible focus outline, the heading is announced as level 1, and the list is announced as a list with its count

### Requirement: Tool URLs are search phrases and never change

A tool URL SHALL be the search phrase for the job, lowercase with hyphens, at the site root. Once a URL is published it MUST NOT change. (SPEC.md: SEO, Every tool page)

#### Scenario: A published slug is edited

- **WHEN** a change alters the slug of a tool that has shipped
- **THEN** the change is rejected

### Requirement: Related tools are chosen in the registry

Each registry entry SHALL name four to six related tools, chosen from the catalogue. A page SHALL link only to related tools that are published. (SPEC.md: SEO, Every tool page)

#### Scenario: Few tools have shipped

- **WHEN** Merge PDF is the only published tool
- **THEN** its page links to no related tool, and no link points to a page that does not exist

#### Scenario: A related tool is not in the catalogue

- **WHEN** an entry names a related tool that the catalogue does not list
- **THEN** the change is not done until the entry names only catalogue tools

### Requirement: Tools ship in phase and catalogue order

Tools SHALL be built in catalogue order within a phase, Merge PDF first. No phase SHALL start before the one before it passes its gate, except Phase 2 browser tools, which MAY precede the Phase 1 gate (owner, 23 Nov 2026); a Phase 2 server tool SHALL wait for the owner's server host and budget decision. Launch needs the Phase 1 gate and ships Phase 1 tools only; later tools built before it are held back (owner, 11 Dec 2026). (SPEC.md: Build phases; CLAUDE.md: 23 Nov and 11 Dec 2026)

#### Scenario: A later-phase tool is proposed early

- **WHEN** a change proposes a phase 3 tool before the phase 2 gate has passed
- **THEN** the change is blocked until the gate passes

#### Scenario: The first Phase 2 tool

- **WHEN** a change proposes Crop PDF, the first Phase 2 browser tool in catalogue order, while the Phase 1 gate is still open
- **THEN** the change is not blocked by the gate, and the Phase 1 gate's open items stay open

#### Scenario: A Phase 2 server tool

- **WHEN** a change proposes a Phase 2 server tool before the owner has decided the server host and budget
- **THEN** the change is blocked until the owner decides

#### Scenario: Launch

- **WHEN** the site launches
- **THEN** the published build holds the Phase 1 tools only, and a held tool is released later by its own change, at the owner's word

### Requirement: Images to PDF is one tool with three pages

Image to PDF, JPG to PDF and PNG to PDF SHALL be one registry entry, `images-to-pdf`, in the "Convert to PDF" group, with three pages: `/jpg-to-pdf`, `/png-to-pdf` and `/image-to-pdf`, by the owner's decision of 13 Nov 2026. `/image2pdf` SHALL NOT be published. (CLAUDE.md: Owner decisions; SPEC.md: Tool catalogue)

#### Scenario: The home page lists the pages

- **WHEN** the home page is built
- **THEN** "JPG to PDF", "PNG to PDF" and "Image to PDF" are listed under "Convert to PDF", each linking to its own page

#### Scenario: The catalogue test runs

- **WHEN** the catalogue test compares `catalogue.ts` with `SPEC.md`
- **THEN** it passes with `image-to-pdf` added and `image2pdf` dropped, and fails on any other difference, until the next export of `SPEC.md` carries both

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks that tools are declared in catalogue order
- **THEN** `images-to-pdf` counts at the catalogue place of Image to PDF, after Rotate PDF

### Requirement: PDF to JPG and PDF to PNG are one tool with two pages

PDF to JPG and PDF to PNG SHALL be one registry entry, `pdf-to-images`, in the "Convert from PDF" group, with the pages `/pdf-to-jpg` and `/pdf-to-png`, each setting its picture format through its preset. This is the agent's choice, after the owner's Image to PDF decision and `SPEC.md`'s own one tool with preset pages for target sizes; the owner may undo it. (SPEC.md: Tool catalogue; Scope notes for specific tools)

#### Scenario: The home page lists the pages

- **WHEN** the home page is built
- **THEN** "PDF to JPG" and "PDF to PNG" are listed under "Convert from PDF", each linking to its own page

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `pdf-to-images` counts at the place of PDF to JPG, after Compress PDF

### Requirement: A tool with several pages links its pages to each other

A tool with several pages MAY name its own other pages among its related tools. Each page SHALL link to the others it names and never to itself, and SHALL show four to six related links. (SPEC.md: SEO, Every tool page)

#### Scenario: The related links of PDF to JPG

- **WHEN** `/pdf-to-jpg` is built
- **THEN** its related links include "PDF to PNG" and do not include "PDF to JPG"

### Requirement: Options are declared in the registry

A tool's options SHALL be declared in its registry entry: for a choice, a key, a legend, the values with their labels and the value chosen at first; for a text, a key, a label, a hint and its sentences. What each tool accepts, a choice's values or a text's limit and character rule, SHALL be written once, in a plain module its engine reads to check what it is sent. No page preset SHALL use an option's key. (SPEC.md: Rules for the code, 1 and 2; Tool page anatomy, 4)

#### Scenario: The registry test runs

- **WHEN** the registry test checks a tool with options
- **THEN** it fails unless the option keys are unique, each value is listed once with a label, the starting value is among them, and the values are exactly those the accepted-values module gives for that tool and key

#### Scenario: The registry test checks a text

- **WHEN** the registry test checks a tool with a text
- **THEN** it fails unless the label, hint and sentences are plain and not empty, the accepted-values module has a line for that tool and key with a most characters from 1 to 200 and a known character rule, every text line in that module belongs to a text the registry shows, a hint that names a number of characters names that most characters, and the hint ends with what its character rule takes, in the rule's own words

#### Scenario: A preset uses an option's key

- **WHEN** a page's preset has a key that is also one of its tool's option keys
- **THEN** the registry test fails

#### Scenario: The engine is sent a value it does not accept

- **WHEN** an engine is sent a value for an option that is not among the accepted values, or no value
- **THEN** it refuses before it reads the file, and writes nothing

#### Scenario: The engine is sent a text it does not accept

- **WHEN** an engine is sent, for a text, something that is not a string, is empty or only spaces once trimmed, is longer than its limit, or has a character its rule does not take
- **THEN** it refuses before it reads the file with the refused-text error, writes nothing, and its error does not hold the text

#### Scenario: The character rule matches the fonts

- **WHEN** the unit tests check the standard fonts' character rule
- **THEN** every character it takes is drawn by pdf-lib's standard Helvetica, Helvetica Bold, Times and Courier as itself and not as a question mark, and a sample of characters it refuses (Devanagari, Telugu, Arabic, Chinese, Polish, an emoji, a tab, a soft hyphen) is refused

### Requirement: An option's condition is declared in the registry

An option MAY name, in its registry entry, a condition: an earlier choice of the same tool and one of that choice's values. The first option SHALL have no condition, and an option named by a condition SHALL itself have none. (SPEC.md: Rules for the code, 1; Tool page anatomy, 4)

#### Scenario: The registry test checks a condition

- **WHEN** the registry test checks a tool whose options name conditions
- **THEN** it fails unless each condition names a choice listed earlier in the same tool, one of that choice's values, and a choice with no condition of its own, and unless the tool's first option has no condition

#### Scenario: A condition that cannot hold

- **WHEN** a test entry names a condition on a key that is not an earlier choice, on a value the choice does not have, or on its own first option
- **THEN** the registry test fails for each

### Requirement: Drawings are declared in the registry

A drawing SHALL be declared in its tool's registry entry by its words only: a key, a label, a hint, the Clear button's words and its sentences. The pad's units and each tool's most lines and points SHALL be written once, in the plain module its engine reads. The engine SHALL refuse, before it reads the file, anything that is not a drawing within them. (SPEC.md: Rules for the code, 1 and 2; Tool page anatomy, 4)

#### Scenario: The registry test checks a drawing

- **WHEN** the registry test checks a tool with a drawing
- **THEN** it fails unless the words are plain and not empty, the module has a line for that tool and key with most lines and most points within their bounds, every drawing line in the module belongs to a drawing the registry shows, and the tool's first option is not a drawing

#### Scenario: The engine is sent something that is not a drawing

- **WHEN** an engine is sent, for a drawing, something that is not a list of lines, no lines, a line with an odd count or no points, a value that is not a whole number (such as NaN, Infinity, text or null) or lies outside the pad, a line that is not a plain list, or more lines or points than its limits
- **THEN** it refuses before it reads the file with the refused-drawing error, and writes nothing

### Requirement: Pictures are declared in the registry

A picture SHALL be declared in its tool's registry entry by its words only: a key, a label, the button's words, a hint, the words for what it takes and its sentences. Each tool's types and notice sizes in bytes and pixels SHALL be written once, in the plain module the page and its engine read. (SPEC.md: Rules for the code, 1 and 2; Tool page anatomy, 4)

#### Scenario: The registry test checks a picture

- **WHEN** the registry test checks a tool with a picture
- **THEN** it fails unless the words are plain and not empty, the module has a line for that tool and key with JPG, PNG or both as types and notice sizes within their bounds, every picture line in the module belongs to a picture the registry shows, a hint that names a size names that notice size, and the tool's engine can read a picture before the job

#### Scenario: The engine is sent something that is not an accepted picture

- **WHEN** an engine is sent, for a picture, something that is not bytes, a picture of another type, damaged, or saved in a way it cannot read
- **THEN** it refuses before it reads the PDF with the refused-picture error, and writes nothing

### Requirement: New passwords are declared in the registry

A new password SHALL be declared in its tool's registry entry by its words only. Each tool's most characters, from 1 to 127, and its character rule SHALL be written once, in the plain module its engine reads. The one rule for now SHALL be printable ASCII (U+0020 to U+007E) with no space first or last. The engine SHALL refuse anything else before it reads the file, and use an accepted password exactly as sent. (SPEC.md: Rules for the code, 1 and 2; Tool page anatomy, 4)

#### Scenario: The registry test checks a new password

- **WHEN** the registry test checks a tool with a new password
- **THEN** it fails unless the key is a plain word not used by another option, a preset, the page's items or the worker (`passwords`), the words are plain and not empty with no exclamation mark, the module has a line for that tool and key with a most characters from 1 to 127 and a known character rule, every password line in the module belongs to a new password the registry shows, a hint that names a number of characters names that most characters, and the hint ends with what its character rule takes, in the rule's own words

#### Scenario: A test entry breaks a check

- **WHEN** a test entry has a new password whose key is `passwords`, whose words are empty, whose line is missing or whose limit is 0 or 128, or the module has a line no registry entry shows
- **THEN** the registry test fails for each

#### Scenario: The engine is sent a password it does not accept

- **WHEN** an engine is sent, for a new password, something that is not a string, is empty, starts or ends with a space, is longer than its limit, or has a character its rule does not take
- **THEN** it refuses before it reads the file with the refused-password error, writes nothing, and its error does not hold the password

#### Scenario: The rule matches the readers

- **WHEN** the unit tests encrypt a small PDF with this repo's qpdf at 256-bit AES, using a password made of every character the rule takes (spaces inside only), and also passwords that start with "--" or "@"
- **THEN** each file opens with its password, and with no other, in qpdf and in PDF.js

### Requirement: Unlock PDF is named "Remove a password"

The catalogue's Unlock PDF SHALL be the registry entry `unlock-pdf`, at `/unlock-pdf`, in the "Protect" group, run in the browser, phase 1, as the catalogue gives it, and SHALL take the name "Remove a password" in place of the catalogue's name, by the owner's decision of 22 Nov 2026, because "unlock" is a banned word. No page SHALL show "unlock". (CLAUDE.md: Owner decisions; SPEC.md: Tool catalogue; Banned patterns)

#### Scenario: The home page lists it

- **WHEN** the home page is built
- **THEN** "Remove a password" is listed second under "Protect", linking to `/unlock-pdf`

#### Scenario: The entry is checked against the catalogue

- **WHEN** the registry test checks catalogue order and each entry's slug, group, runs-in value and phase
- **THEN** `unlock-pdf` counts at the catalogue place of Unlock PDF, after Protect with a password, and its name is "Remove a password"

### Requirement: Compress to a target size is one tool with five pages

Compress to a target size SHALL be one registry entry, `compress-to-target`, in the "Make smaller and fix" group, with five pages, `/compress-pdf-to-100kb`, `-200kb`, `-500kb`, `-1mb` and `-2mb`, each setting its target through its preset, as `SPEC.md`'s "one tool with preset pages" asks. The owner may undo the choice of one entry. (SPEC.md: Tool catalogue; Scope notes for specific tools)

#### Scenario: The home page lists the pages

- **WHEN** the home page is built
- **THEN** "Compress PDF to 100 KB", "Compress PDF to 200 KB", "Compress PDF to 500 KB", "Compress PDF to 1 MB" and "Compress PDF to 2 MB" are listed under "Make smaller and fix", after Compress PDF, each linking to its own page

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** the test reads the first address of every catalogue row, including the row that lists several, and `compress-to-target` counts after Compress PDF and before PDF to JPG

#### Scenario: Each page links to the other targets

- **WHEN** `/compress-pdf-to-200kb` is built
- **THEN** its related links are the 500 KB and 1 MB pages, Compress PDF, Delete pages and Split PDF, and never itself

### Requirement: Size-target presets are checked

A tool whose widget words declare a size target SHALL have, on every page, a preset whose `target` names one of the targets in `src/widget/option-values.ts`, with that target's label in the page's heading, sentence, title and main button; no other tool's page SHALL set `target`. (SPEC.md: Rules for the code, 1)

#### Scenario: A page without a valid target

- **WHEN** a test entry with a size target has a page whose preset has no target, or `'300kb'`
- **THEN** the registry test fails and names the page

#### Scenario: A heading without its label

- **WHEN** a test entry's 500 KB page has the heading "Compress a PDF"
- **THEN** the registry test fails and names the page

### Requirement: WebP and TIFF to PDF is one tool with two pages

The catalogue's "HEIC, WebP, TIFF to PDF" SHALL be one registry entry, `webp-tiff-to-pdf`, in the "Convert to PDF" group after Image to PDF, with the pages `/webp-to-pdf` and `/tiff-to-pdf`. `/heic-to-pdf` SHALL NOT be published: HEIC is left out for now. Image to PDF's entry SHALL NOT change. (SPEC.md: Tool catalogue; CLAUDE.md: Owner decisions, 13 Nov 2026 and 29 Nov 2026)

#### Scenario: The home page lists the pages

- **WHEN** the home page is built
- **THEN** "WebP to PDF" and "TIFF to PDF" are listed under "Convert to PDF" after "Image to PDF", each linking to its own page, and no "HEIC to PDF" is listed

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `webp-tiff-to-pdf` counts at the catalogue place of HEIC, WebP, TIFF to PDF, after PNG to PDF

#### Scenario: The catalogue test runs

- **WHEN** the catalogue test compares the registry with `catalogue.ts`
- **THEN** `/heic-to-pdf` is named as left out by the owner's decision of 29 Nov 2026, not as missing, and a published `/heic-to-pdf` fails the test

### Requirement: Every accepted type has a first-bytes check

A tool's `accepts` in the registry SHALL list media types only, and every one SHALL have a first-bytes check, so no file of another kind reaches the worker. The picker's `accept` attribute SHALL add the extensions for those types from one map kept beside the first-bytes checks, used only for that attribute. Which files are taken SHALL be decided by first bytes, never by name. (SPEC.md: Tool page anatomy, 3; Privacy, limits and security)

#### Scenario: A media type with no check

- **WHEN** a registry entry accepts a media type that has no first-bytes check
- **THEN** the registry test fails

#### Scenario: The TIFF picker

- **WHEN** `/tiff-to-pdf` is built
- **THEN** its picker's `accept` attribute is `image/webp,image/tiff,image/jpeg,image/png,.webp,.tif,.tiff`, checked in the built HTML

#### Scenario: Other pages' pickers

- **WHEN** every other tool page is built after this change
- **THEN** its picker's `accept` attribute is exactly what it was before, including Sign PDF's picture field

#### Scenario: A renamed file

- **WHEN** a PNG is named `scan.tif`
- **THEN** it is taken as a PNG, from its first bytes

### Requirement: A tool's own words for a recognised file it refuses

A tool MAY carry, in its registry words, a sentence and advice for HEIC files, and words for too-large and browser refusals exactly when its engine declares those outcomes; shared code SHALL use them only when present and SHALL NOT check a tool's id. Without them a HEIC SHALL get the tool's ordinary refusal. (SPEC.md: Rules for the code, 1; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: Other tools' words

- **WHEN** the refusal words of every other tool are rendered for a HEIC and a text file
- **THEN** they are word for word as before this change

### Requirement: PDF to text is one tool with one page

PDF to text SHALL be one registry entry, `pdf-to-text`, in the "Convert from PDF" group after PDF to JPG and PDF to PNG, with the one page `/pdf-to-text`. The group's hub words SHALL name text as well as pictures, still say that the file stays on the device, and still pass the registry test's limits. (SPEC.md: Tool catalogue; SEO, Site-wide; add-search-basics: a tool that joins a group with a hub updates that group's words)

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `pdf-to-text` counts at the catalogue place of PDF to text, after PDF to PNG, and its phase is 2

#### Scenario: The hub page is built

- **WHEN** the "Convert from PDF" hub page is built
- **THEN** it lists PDF to JPG, PDF to PNG and PDF to text in that order, its sentence and description name pictures and text, and its title is under 60 characters and its description under 155

#### Scenario: Related tools

- **WHEN** the page's related links are built
- **THEN** it shows four to six links to published tools, never to itself, and a related tool named in the entry that is not yet published is not shown

### Requirement: Extract images is one tool with one page

Extract images SHALL be one registry entry, `extract-images`, in the "Convert from PDF" group after PDF to text, with the one page `/extract-images-from-pdf`. The group's hub words SHALL name the pictures inside a PDF as well as pictures of pages and text, still say that the file stays on the device, and still pass the registry test's limits. (SPEC.md: Tool catalogue; SEO, Site-wide; add-search-basics: a tool that joins a group with a hub updates that group's words)

#### Scenario: The catalogue order is checked

- **WHEN** the registry test checks catalogue order
- **THEN** `extract-images` counts at the catalogue place of Extract images, after PDF to text, and its phase is 2

#### Scenario: The hub page is built

- **WHEN** the "Convert from PDF" hub page is built
- **THEN** it lists PDF to JPG, PDF to PNG, PDF to text and Extract images in that order, its sentence and description name the pictures inside a PDF, and its title is under 60 characters and its description under 155

#### Scenario: Related tools

- **WHEN** the page's related links are built
- **THEN** it shows four to six links to published tools, never to itself, and a related tool named in the entry that is not yet published is not shown

### Requirement: Form words are declared in the registry

A tool whose engine declares form fields SHALL carry its form words in its registry entry: the list heading, the character note, a sentence for each plain-letter rule, the character advice, the two hold sentences, "No choice", a sentence for each reason a field is left, the no-fields heading and advice, the advice for each reason a file is turned away, and a turned-away heading. (SPEC.md: Rules for the code, 1; Tool page anatomy, 4)

#### Scenario: The registry test checks a form tool

- **WHEN** the registry test checks a test entry with form words
- **THEN** it fails unless every form sentence is plain, not empty and has no exclamation mark, there is a sentence for each of the five reasons and each of the three turned-away reasons, the turned-away heading is present, and the sentence for the plain rule without quote marks names apostrophes

#### Scenario: Words and engine agree

- **WHEN** a tool has form words and its engine does not declare form fields, or its engine declares them and it has no form words
- **THEN** the registry test fails

### Requirement: A form tool takes one file and no other inputs

A tool whose engine declares form fields SHALL take one file, have no registry options, and list its items as files with no item controls, item toggle or item turns, so nothing else competes with the form's answers. (SPEC.md: Rules for the code, 1)

#### Scenario: The registry test checks a form tool's inputs

- **WHEN** the registry test checks test entries with form words that take two files, have an option, list pages, have item controls, an item toggle or item turns
- **THEN** each fails, and an entry with one file, no options, items as files and none of the item extras passes

### Requirement: The form keys are reserved

The keys `answers`, `fieldCount` and `formKey` SHALL be used by no option and no page preset of any tool, and the plain-letter rules SHALL be for form answers only. (SPEC.md: Rules for the code, 1)

#### Scenario: A reserved key

- **WHEN** any tool's option, or any page's preset, uses `answers`, `fieldCount` or `formKey`
- **THEN** the registry test fails

#### Scenario: Text options keep their rule

- **WHEN** a tool's typed text names the plain-ASCII rule or the plain-ASCII rule without quote marks
- **THEN** the registry test fails: those rules are for form answers only

### Requirement: Placements are declared in the registry

A placement SHALL be declared in its tool's registry entry by its words only: a key, a label, a hint, an item name for one and for several, the add button's words and its sentences. Each tool's most items, smallest side, starting size and whether a box keeps its shape SHALL be written once, in the plain module its engine reads. A tool with a placement SHALL take one PDF and draw its thumbnails with PDF.js. (SPEC.md: Rules for the code, 1 and 2; Tool page anatomy, 4)

#### Scenario: The registry test checks a placement

- **WHEN** the registry test checks a tool with a placement
- **THEN** it fails unless the words are plain, not empty and have no exclamation mark; the module has a line for that tool and key with most items from 1 to 1,000, a smallest side from 1 to 144 points and a starting size no smaller than the smallest side; every placement line in the module belongs to a placement the registry or one of the harness tools shows; the tool accepts PDF only, takes one file and its engine leaves `thumbnails` to PDF.js; and the key is used by no preset and no other option

#### Scenario: Only a test entry uses it

- **WHEN** the registry of this change is built
- **THEN** no published tool has a placement, the registry holds no harness entry and no build flag, and every published page's words and props are unchanged

#### Scenario: The harness tools are checked

- **WHEN** the registry test runs, with the harness build's flag unset
- **THEN** it imports the harness tools' entries directly and runs each through the placement checks above

### Requirement: Kinds of item are declared in the registry

A placement's kinds SHALL be declared in its registry entry by their words only (an optional note among them), with the key their contents are sent under; each kind's rule (whether it holds words, their limit and character rule, its own starting size) SHALL be written once, in the plain module its engine reads, inside the placement's line. Every placement SHALL give its item name with its article. (SPEC.md: Rules for the code, 1 and 2)

#### Scenario: The registry test checks kinds

- **WHEN** the registry test checks a placement with kinds
- **THEN** it fails unless every kind's words are plain, not empty and have no exclamation mark; kind values are unique lower-case words; the kinds in the registry and in the module's line are the same set; a kind holds a text field's words exactly when its rule holds a text rule, whose limit is from 1 to 1,000 and whose character rule is a known one; a kind's own starting size is no smaller than the placement's smallest side; a kind's note, when given, is plain and not empty; and the contents key is not `passwords` (the key the worker sends), not a key the page's items send (`cuts`, `pages`, `turns`, `order`), and is used by no preset, no other option and no form key, each with a failing case

#### Scenario: A placement with no kinds

- **WHEN** the registry test checks a placement that declares no kinds
- **THEN** it fails if the placement gives a contents key or its module line gives kinds, and passes with its item name with an article

#### Scenario: Only harness tools use it

- **WHEN** the registry of this change is built
- **THEN** no published tool has a placement, the third harness tool's entry is checked by importing it directly, and every published page's words and props are unchanged

### Requirement: Pictures for placed items are declared in the registry

A placement kind that holds a picture SHALL declare its picture's words in the registry only, and its rule (the picture types and the notice sizes) SHALL be written once, inside the placement's line in the plain module its engine reads. A placement with such a kind SHALL declare the key its pictures are sent under, and its engine SHALL read pictures and load fflate both when it reads files and in its job. (SPEC.md: Rules for the code, 1 and 2)

#### Scenario: The registry test checks picture kinds

- **WHEN** the registry test checks a placement whose kinds hold pictures
- **THEN** it fails unless a kind declares picture words exactly when its rule holds a picture rule; no kind holds both words and a picture; every picture word is plain, not empty and has no exclamation mark; the types are one or both of JPG and PNG with no repeat; the notice sizes are a whole number of megabytes from 1 to 50 and a whole number of millions of pixels from 1 to 100; a hint naming a size in MB names the kind's notice size; the placement's most items is at most the shared item cap; and the tool's engine has a picture reader, `fflate` in its read set and `fflate` in its job set; each with a failing case

#### Scenario: The pictures key is checked like an option key

- **WHEN** the registry test checks a placement's pictures key
- **THEN** it fails unless the key is given exactly when a kind holds a picture, is a plain word, and is not `passwords`, not a key the page's items send (`cuts`, `pages`, `turns`, `order`), not the placement's own key or contents key, and is used by no preset, no other option and no form key, each with a failing case

#### Scenario: Only the harness uses it

- **WHEN** the registry of this change is built
- **THEN** no published tool has a kind that holds a picture, the fourth harness tool's entry is checked by importing it directly, and every published page's words and props are unchanged

### Requirement: Next steps are chosen in the registry

Each registry entry SHALL name its next steps: at most three catalogue pages, in the order the result shows them, none repeated and none a page of the same tool. A page SHALL link only to the next steps that are published. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1; CLAUDE.md: Owner decisions, 7 Dec 2026)

#### Scenario: Too many next steps

- **WHEN** an entry names four next steps, names one twice, or names one of its own pages
- **THEN** the registry test fails and names the tool

#### Scenario: A next step is not published yet

- **WHEN** an entry names a catalogue page that has no registry entry
- **THEN** the registry test passes, and no page links to it until it is published

### Requirement: A next step takes what each page gives

For each page of a tool, judged by that page's own output extension, every published next step SHALL accept at least one kind of file the page can give, by the next step's own accepted types. A page that can give a PDF SHALL have at least one published next step. A page that gives only text MAY have none. (SPEC.md: Tool page anatomy, 6; Rules for the code, 1)

#### Scenario: A next step that cannot take the file

- **WHEN** PDF to text names Merge PDF as a next step
- **THEN** the registry test fails, because no output of PDF to text is a PDF

#### Scenario: A page that forgets its next steps

- **WHEN** a published tool whose pages give PDFs names no next step
- **THEN** the registry test fails and names the tool and page

#### Scenario: A page that gives text

- **WHEN** PDF to text names no next step
- **THEN** the registry test passes

#### Scenario: Each page is judged by its own output

- **WHEN** PDF to JPG and PNG names a step that takes JPG but not PNG
- **THEN** the registry test fails for `/pdf-to-png` and names that page

### Requirement: A page that gives pictures names Image to PDF

A page that can give a picture SHALL name Image to PDF (`image-to-pdf`) as a next step, so a single JPG or PNG lists it. (SPEC.md: Tool page anatomy, 6; CLAUDE.md: Owner decisions, 7 Dec 2026, "A single picture links Image to PDF")

#### Scenario: Pages that give pictures

- **WHEN** PDF to JPG and PNG or Extract images does not name Image to PDF
- **THEN** the registry test fails and names the tool and page

### Requirement: A tool can be held back from the published build

A registry entry SHALL be able to carry one mark that holds its tool back. A held tool SHALL keep its entry, engine, tests and page text, and SHALL NOT be published by the published build. A full test build SHALL publish every declared tool. A Phase 1 tool SHALL never be held. (SPEC.md: Tool catalogue, "Seventeen ship at launch"; Build phases, Phase 1; CLAUDE.md: Owner decisions, 11 Dec 2026, "Hold back Phase 2 tools")

#### Scenario: The tools held at launch

- **WHEN** the registry is read after this change
- **THEN** exactly Crop PDF, Resize pages to A4 or Letter, Compress to a target size, Grayscale PDF, Repair PDF, Flatten PDF, WebP and TIFF to PDF, PDF to text, Extract images, Fill a form and Edit PDF are held, and every Phase 1 tool is not; this scenario records the set today, and a release edits it with its one line of code (no test pins the set)

#### Scenario: A Phase 1 tool is marked held

- **WHEN** a test entry marks a Phase 1 tool as held
- **THEN** the registry test fails and names the tool

#### Scenario: The published build

- **WHEN** `npm run build` writes `dist/`
- **THEN** it holds a page for each of the 17 pages of the 14 Phase 1 tools and for none of the 16 held pages, and a held page's address answers with the 404 page

#### Scenario: The full test build

- **WHEN** the full test build writes its own folder
- **THEN** it holds a page for each of the 33 declared pages, listed, linked and in its sitemap as if no tool were held

#### Scenario: A new tool built during the hold

- **WHEN** a change adds a Phase 2 or later tool while launch ships Phase 1 only
- **THEN** its entry carries the hold mark until the owner asks for the tool to be released, and its pull request says so

### Requirement: A published tool is declared and not held in that build

Wherever a requirement speaks of a published tool or page, or of a tool that has or lacks a registry entry for what a page shows or links, it SHALL mean, for each build, a tool declared in the registry that is not held, or any declared tool in the full test build. Every list, link and sentence the site builds from the registry SHALL take its tools from one rule. (SPEC.md: Rules for the code, 1; CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Lists, links and words in the published build

- **WHEN** the published build is made
- **THEN** no page, hub list, related link, next step, Repair link, JSON-LD block, sitemap entry or Privacy sentence names or links a held tool, and the same rule decides each of them

#### Scenario: Repair PDF is held

- **WHEN** a file is damaged on any PDF tool page of the published build
- **THEN** the notice says "<name> is damaged and cannot be read." with its button and no Repair sentence or link, as in a build where Repair PDF has no entry

### Requirement: Bringing a held tool back is one line

Releasing a held tool SHALL need only one line of code changed, its hold mark removed: its page, hub listing, sitemap entry, related links and next steps that name it, the Repair link (for Repair PDF), its Privacy paragraphs and its end-to-end tests in the published build SHALL then follow with no other edit. (CLAUDE.md: Owner decisions, 11 Dec 2026)

#### Scenario: Repair PDF is released

- **WHEN** the hold mark is removed from Repair PDF alone and the site is built
- **THEN** `/repair-pdf` is built, listed on the home page and the "Make smaller and fix" hub, in the sitemap and in the related tools of every published tool that names it, every other PDF tool's damaged notice shows the Repair sentence and link, the Privacy draft shows its Repair paragraphs, and its end-to-end tests run against the published build

#### Scenario: The release is checked

- **WHEN** a test removes the hold mark from a copy of a held entry
- **THEN** the publishing rule, the hub pages and the sitemap paths include that tool's pages, and nothing else in the registry or the page files needs changing

### Requirement: A partly held group shows its launch words

A group MAY declare launch words (title, description, sentence) naming only what its published tools do. In a build where any of the group's declared tools is held, its hub page SHALL use its launch words; otherwise its own words. A group with at least one held and one published tool SHALL declare them. Both sets SHALL meet every rule for hub words. (SPEC.md: SEO, Site-wide; Rules for the code, 1)

#### Scenario: The five groups with held tools

- **WHEN** the published build makes the "Organise pages", "Make smaller and fix", "Convert to PDF", "Convert from PDF" and "Edit and sign" hub pages
- **THEN** each shows its launch words: they name only combining, splitting, copying out, removing, reordering and turning pages; making a file smaller by shrinking its pictures ("A tool that makes a PDF file smaller.", true of its one launch tool); JPG and PNG pictures; JPG or PNG pictures of pages; and page numbers, a watermark or a signature

#### Scenario: The full test build

- **WHEN** the full test build makes the same hub pages
- **THEN** each shows the group's own words, which name every declared tool in it

#### Scenario: A group with held tools and no launch words

- **WHEN** a group has at least one held and at least one published tool and declares no launch words
- **THEN** the registry test fails and names the group; a group whose tools are all held has no hub page and needs none

#### Scenario: Launch words checked like any hub words

- **WHEN** the registry test runs
- **THEN** each group's launch title is under 60 characters and ends with the brand, its description under 155 characters, every hub and tool page title and description differ from each other in both builds, and launch words that claim the device need the group's device mark
