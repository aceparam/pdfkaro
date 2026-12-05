# flatten-pdf Specification

## Purpose
What the Flatten PDF tool at `/flatten-pdf` does: drawing a PDF's form fields and drawn comments into its pages as they look when printed and removing them, keeping links, bookmarks, attachments, text and comments with no drawing, turning away files whose fields it cannot draw as a reader shows them, and every state the page shows, with no file data leaving the browser. Its scope is the owner's (CLAUDE.md: Owner decisions, 28 and 29 Nov 2026).

## Requirements

### Requirement: The page

The tool SHALL be served at `/flatten-pdf` with the title, heading and sentence below, and a meta description under 155 characters that says the file stays on the device and is not uploaded. It SHALL be listed under "Make smaller and fix" after Repair PDF, and the hub's words SHALL name flattening. Its words are drafts for the owner. (SPEC.md: Tool catalogue; Tool page anatomy, 1 and 2; SEO, Every tool page and Site-wide)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/flatten-pdf`
- **THEN** the title is "Flatten a PDF in your browser - PDFkaro", the heading "Flatten a PDF", the sentence "Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited. Your file stays on your device.", the picker reads "Choose a PDF file", and nothing else of the tool is shown

#### Scenario: The home page and the hub list it

- **WHEN** the site is built
- **THEN** "Flatten PDF" is listed under "Make smaller and fix" right after "Repair PDF" on the home page and on `/make-smaller-and-fix`, with the summary "Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited.", and the hub's description, under 155 characters, names making a PDF smaller, grey, repaired or flattened

### Requirement: Choosing one file

The page SHALL take one PDF from the picker, a drop anywhere on the page, or paste. When several files arrive at once the first PDF SHALL be taken and the page SHALL say the others were not added; a new file SHALL take the place of the listed one. (SPEC.md: Tool page anatomy, 3)

#### Scenario: Two files are dropped at once

- **WHEN** a visitor drops `form.pdf` and `rich.pdf` together
- **THEN** `form.pdf` is listed, and the page says "This tool takes one file, so rich.pdf was not added."

#### Scenario: A file is not a PDF

- **WHEN** a visitor chooses `not-a-pdf.pdf`
- **THEN** it is not listed, and the page says "not-a-pdf.pdf is not a PDF, so it was not added."

### Requirement: The file is read, then listed

While the engine loads and reads the file, its row SHALL show "Getting ready"; once read, the name, page count and size, with the first page's thumbnail, and "Flatten and download", which works with nothing else to choose. (SPEC.md: Tool page anatomy, 4 and 5; States every tool handles, Engine loading)

#### Scenario: A file being read

- **WHEN** a file has been chosen and the engine has not finished loading or reading it
- **THEN** its row shows "Getting ready", and the main button is shown but cannot be used yet

#### Scenario: A file has been read

- **WHEN** `form.pdf` has been read
- **THEN** its row shows "1 page" and its size, and "Flatten and download" can be used

### Requirement: A file that needs a password

When the file needs a password, the page SHALL ask for it in a labelled field naming the file, with the note that the password stays in the browser; a wrong one SHALL be reported and the field kept. A file with restrictions only SHALL ask for no password. (SPEC.md: States every tool handles, Password needed)

#### Scenario: A protected file is chosen

- **WHEN** a visitor chooses `password.pdf`
- **THEN** a password field naming it is shown with the note, the main button is not, and focus moves to the field

#### Scenario: The right and a wrong password

- **WHEN** the visitor types `nope`, then `open-sesame`
- **THEN** the page first says the password did not open the file and keeps the field, then lists the file with 3 pages

### Requirement: A damaged file, and very large files

A damaged file SHALL show the shared damaged notice with its link to Repair PDF. A file over 100 MB SHALL show the shared large-file notice and a file over 20,000 pages the shared page-count notice; neither stops the job. (SPEC.md: States every tool handles, Damaged file and Too large; Privacy, limits and security, Browser tools)

#### Scenario: A damaged file

- **WHEN** a visitor chooses `damaged-xref.pdf`
- **THEN** the page says "damaged-xref.pdf is damaged and cannot be read.", with "Choose another file" and the sentence and link to Repair PDF

#### Scenario: A file over 100 MB

- **WHEN** a visitor chooses the 110 MB file made by `make-large.mjs`
- **THEN** the large-file notice is shown and the main button can be used

### Requirement: What is flattened

Every form widget, and every annotation of a flattened kind that has its own drawing and is set to print, SHALL be drawn into its page where and as it prints, inside its layer if it has one, then removed, with the form. One set not to print, or hidden, SHALL be removed with nothing drawn. A drawn comment's words, other than what is drawn, SHALL NOT be kept. Drawn text SHALL stay searchable. (CLAUDE.md: Owner decisions, 28 and 29 Nov 2026; SPEC.md: What we are building, rule 4)

#### Scenario: The flattened kinds

- **WHEN** the engine decides which annotations to flatten
- **THEN** the flattened kinds are widgets (text, choice, check box, radio button, push button and signature), highlights, underlines, squiggly underlines, strike-outs, carets, notes, free text, lines, squares, circles, polygons, polylines, ink, stamps and watermark annotations, and no other

#### Scenario: The fillable form

- **WHEN** `form.pdf` is flattened
- **THEN** the new file has no form, no field and no annotation, its page shows "Sample text" in the field's place and the empty check box's look, and "Sample text" can be found by searching

#### Scenario: Every flag

- **WHEN** `flatten-kinds.pdf` is flattened
- **THEN** each drawn annotation set to print is drawn at its place and removed; one set not to print, one hidden and one marked invisible are removed and not drawn; one set to print but not shown on screen is drawn and is now visible on screen; and the words of the drawn note and of the comment on the drawn highlight are found nowhere in the new file

#### Scenario: An annotation in a hidden layer

- **WHEN** `flatten-kinds.pdf`, which holds a drawn square in a layer that is off, is flattened
- **THEN** its drawing is placed in the page through a new form that carries the same layer, and is not shown in poppler or PDF.js while the layer is off

#### Scenario: Fields a reader is asked to draw

- **WHEN** a form that asks readers to draw its fields holds a one-line text field "Filled value Café", a drop-down showing "Beta" and a list with "Two" chosen, in Helvetica
- **THEN** each value is drawn in its field's place, font, size and colour, and can be found by searching

### Requirement: What is kept

Annotations not of a flattened kind, and annotations other than widgets with no drawing of their own, SHALL be kept as they are, in their order, with their words and author; a popup SHALL stay only with a kept annotation. Bookmarks, destinations, threads, attachments, details, scripts, layers, text and tags SHALL be kept. The new file SHALL have no password or restrictions. (CLAUDE.md: Owner decisions, 28 and 29 Nov 2026; SPEC.md: Definition of done, Each tool)

#### Scenario: The kinds kept

- **WHEN** a file holds links, attached-file annotations with their files, redaction marks not yet applied, sound, video, screen, rich-media or 3D annotations, an annotation of an unknown kind, a note with no drawing and a reply with no drawing
- **THEN** each is kept as it was, with its own look, words and author, and nothing of it is drawn into the page

#### Scenario: A file with bookmarks, a link and an attachment

- **WHEN** a copy of `rich.pdf` with a drawn highlight added is flattened
- **THEN** the highlight is drawn, and the two bookmarks, the working link and the attached `note.txt` are kept

#### Scenario: A link with its own look

- **WHEN** `flatten-kinds.pdf`, which holds a link with its own drawing, is flattened
- **THEN** the link is still an annotation with its address and drawing, and nothing of it is drawn into the page

#### Scenario: A check box shown one way

- **WHEN** fields are drawn and a check box's `/V` would choose another state than the `/AS` it shows (any `/V` but `/Off` choosing its first state other than `/Off`), or the widgets of one radio group disagree on `/V`, or a radio widget's `/AS` is not the state the group's `/V` chooses
- **THEN** the file is turned away, so a box shown unchecked never prints checked

#### Scenario: Tags that pointed at removed objects

- **WHEN** a tag points at a removed widget and at a kept link, carries alternate text, and a parent field holds a name and tooltip
- **THEN** only the pointer to the link stays, the tag's `/Alt`, `/ActualText` and `/E` are gone, and the parent field's name and tooltip are not in the new file

#### Scenario: A reading thread whose bead has no type

- **WHEN** a file with a drawn square, a kept link and a thread whose bead has no `/Type` is flattened
- **THEN** the page's beads and the thread's first bead are kept, and the thread is whole

#### Scenario: Tags

- **WHEN** `tagged.pdf` is flattened
- **THEN** the tags are kept, no tag points to a removed field, the note `SECRET-NOTE` (no drawing of its own) and its tag are kept, the link and its tag are kept, and the removed fields' names and values are not in the new file except as drawn text

#### Scenario: Alternate text of an emptied tag

- **WHEN** `flatten-kinds.pdf`, whose tag for a drawn comment has `/Alt`, `/ActualText` and `/E` holding `SECRET-` text, is flattened
- **THEN** the tag left with no kids has none of those keys, and the strings are not in the new file

#### Scenario: A protected file

- **WHEN** a copy of `password.pdf` or `restricted.pdf` with a drawn highlight is flattened
- **THEN** the new file opens with no password and has no restrictions

### Requirement: What is removed with the form

The new file SHALL hold no form, field or widget object, no signature value, `/Perms` or `/DSS`, and no removed annotation object, wherever else it was pointed to from. (CLAUDE.md: Owner decisions, 28 and 29 Nov 2026; SPEC.md: Privacy, limits and security)

#### Scenario: A signed file

- **WHEN** a file with a signed signature field (its drawing, signer name, reason and certificate bytes marked `SECRET-`), `/Perms` with `/DocMDP` and `/DSS` is flattened
- **THEN** the signature's look is drawn, none of the marked strings, `/ByteRange`, `/Perms` or `/DSS` is in the new file, and the result note says "A digital signature is removed; only its look is kept."

#### Scenario: Other pointers to removed objects

- **WHEN** a file holds a reply with no drawing whose `/IRT` points to a drawn note, a kept link whose action is a form submit naming fields, a kept link with a hide action naming a field, a bookmark with a reset-form action, and tags 70 deep pointing to a widget
- **THEN** the reply and links are kept, an attachment annotation's popup is kept, every drawn form object a page refers to is still a stream, and no field name, value or drawn note's words marked `SECRET-` is anywhere in the new file

### Requirement: Text under drawn marks

Drawing a mark into the page SHALL NOT remove what is under it, and the page SHALL say so. (SPEC.md: What we are building, rule 4)

#### Scenario: A black box over text

- **WHEN** a file with a drawn black square and an unapplied redaction mark over the text `SECRET-UNDER` is flattened
- **THEN** the square is drawn, the redaction mark is kept as it is, `SECRET-UNDER` can still be found by searching, and a result note says that text under drawn marks can still be found and copied

### Requirement: Fields this tool cannot draw as a reader shows them

When qpdf would draw fields itself, every widget it would draw SHALL be judged as qpdf reads it, up the widget's own `/Parent` chain, and the file SHALL be turned away before the job, with the tool's notice, if any cannot be drawn as a reader shows it, or the form is drawn by XFA alone. The engine SHALL judge again before writing. (CLAUDE.md: Owner decisions, 28 Nov 2026; SPEC.md: What we are building, rule 4)

#### Scenario: What cannot be drawn

- **WHEN** a widget qpdf would draw is a password field; holds a character outside the shared standard-font set or its font's encoding, in its value or any `/Opt` entry; has several lines, centring, right alignment or a comb; holds rich text or a script format; has a `/DA` that is not numbers, one font and size, and one grey, RGB or CMYK colour, or is over 256 bytes; names a font that neither its own drawing nor the form holds, or one not simple with a standard encoding; holds text that is not decoded exactly as qpdf decodes it; has an `/Ff` that is not a whole number from 0 to 4,294,967,295; is not reachable from `/Fields`, or has a looping or too-deep `/Parent` chain; or is a check box or radio button that is on with no drawing
- **THEN** the file is turned away, and no new file ever holds `?` in place of a field's letters or a password field's value

#### Scenario: A font only in the field's own drawing

- **WHEN** a form asks readers to draw its fields, and a text field holding `it's` names `/Helv`, which only the field's own drawing lists, as Helvetica with WinAnsi encoding (the form's font list has no `/Helv`)
- **THEN** the file is not turned away, and the new file draws `it's` in that font, found as typed by searching

#### Scenario: The drawing's font differs from the form's

- **WHEN** a form asks readers to draw its fields, the form's font list names `/Helv` as Helvetica with WinAnsi encoding, and a text field's own drawing names `/Helv` as Symbol (holding `abc`), or as Helvetica with no encoding (holding `it's`)
- **THEN** each file is turned away at read time and the job refuses it, so no new file shows `αβχ` or a curly quote in place of what the field holds

#### Scenario: An entry that is not a font

- **WHEN** a form asks readers to draw its fields, the form's font list names `/Helv` as Helvetica with WinAnsi encoding, and a text field's own drawing lists `/Helv` as a number or a stream
- **THEN** the file is turned away; but where the drawing lists `/Helv` as `null` or as a reference to an object the file lacks, the form's Helvetica is judged, as qpdf then takes it

#### Scenario: Fields whose fonts are only in the form's list

- **WHEN** a form asks readers to draw its fields and its text fields have no drawing of their own, their fonts in the form's font list
- **THEN** each field is judged with the form's font exactly as before this change

#### Scenario: Letters in other scripts

- **WHEN** a visitor chooses `flatten-cannot-draw.pdf`, a form that asks readers to draw its fields and holds Hindi, Telugu, Arabic and Chinese values
- **THEN** the file's row says "Cannot be flattened by this tool", and the page says "flatten-cannot-draw.pdf cannot be flattened by this tool." with the tool's advice (fields it cannot draw yet, too many comments on a page, or a file too large to check) and "Choose another file", and shows no main button

#### Scenario: A file too large to check

- **WHEN** a visitor chooses `compress-json-bomb.pdf`, whose dictionaries pass the shared 64 MB cap
- **THEN** it is turned away with the same row words, heading and advice, none of which claims the file has fields or comments

#### Scenario: Settings read through the widget's own parent

- **WHEN** a widget sits in field A's `/Kids` but its `/Parent` is field B, a password field holding `SECRETPWKIDS`; or `/Fields` is empty and an orphan text widget is a password field holding `SECRETORPHAN`
- **THEN** each file is turned away at read time and the job refuses it, and neither string is ever drawn

#### Scenario: Fields that already carry their drawing

- **WHEN** a form that does not ask readers to draw its fields holds a Hindi value in a field whose own drawing shows it
- **THEN** the file is not turned away, and the field's own drawing is drawn as it is

#### Scenario: Forms that do not ask for drawing

- **WHEN** a form does not ask readers to draw its fields and every field carries its own drawing, its font listed only in that drawing, as `form.pdf`, `tagged.pdf` and `flatten-kinds.pdf` are
- **THEN** no font is judged, the file is not turned away for its fonts, and each field's own drawing is flattened as it is

### Requirement: Where a widget's font is found

Each widget's font SHALL be judged where qpdf takes it when it draws: from the widget's own drawing's font list first, and from the form's font list (`/AcroForm /DR`) only when the drawing has none of that name; an entry in the drawing's list that is there but is not a font SHALL count as a font that cannot draw. (SPEC.md: What we are building, rule 4)

#### Scenario: A drawing's entry that is not a font

- **WHEN** a widget qpdf would draw has a drawing whose font list names its font with something that is not a font
- **THEN** the file is turned away before the job, and the form's font list is not consulted

### Requirement: A file with nothing to flatten

A file with no widget and no drawn annotation of a flattened kind SHALL give no new file, with "There is nothing to flatten in this file." and "No new file was made. It has no form fields, and no comments with a drawing of their own. This tool does not flatten links, bookmarks or attached files." and "Start again". (SPEC.md: What we are building, rule 4)

#### Scenario: Plain text, links and comments with no drawing

- **WHEN** `text.pdf`, `rich.pdf`, `multilingual.pdf` or a file whose only comments have no drawing is flattened
- **THEN** no file is given and the no-new-file words are shown as a heading with their advice

### Requirement: Bounded work on hostile files

The read and the job SHALL take time and memory proportional to the file: walks linear, shared parts visited once, and field text work, qpdf's resource copies and every update's size bounded before they are made. Past a bound the file SHALL be turned away before the job, or the job SHALL stop with the shared sentence for that limit. (SPEC.md: Definition of done, Each tool; Privacy, limits and security)

#### Scenario: The annotation bounds

- **WHEN** more than 1,000 `/Annots` entries would be left on one page for the flattening, or more than 100,000 in all, or more than 100,000 set-aside entries in all, counting every entry including repeats, popups and entries that are not dictionaries
- **THEN** the file is turned away before the job, the count stopping as soon as a bound is passed

#### Scenario: One annotation listed many times

- **WHEN** a 30 KB file lists one drawn square 5,000 times on one page
- **THEN** it is turned away within the time of reading the file, and qpdf is never asked to flatten it

#### Scenario: One list shared by many pages

- **WHEN** 120,000 pages share one list of 500 links
- **THEN** the set-aside total is passed and the file is turned away before any update is built

#### Scenario: Resource names on flattened pages

- **WHEN** the flattened pages' resource names add up to more than 1,000,000 (a shared dictionary counted on every page), or their entries times names, plus their widget entries times the names in `/AcroForm /DR`, to more than 20,000,000
- **THEN** the file is turned away before the job, the names of each dictionary counted once

#### Scenario: Radio groups walked when fields are drawn

- **WHEN** fields are drawn and the widget entries' radio-group kids add up to more than 20,000,000
- **THEN** the file is turned away before the job

#### Scenario: A field drawing that unpacks to a bomb

- **WHEN** fields are drawn and the redrawn fields' existing drawings, measured whenever their guessed size would pass the 32 MiB text work, pass it, or one uses a filter the plain copy leaves, or one cannot be unpacked with certainty (its data ends early, it has an `/F` key, or it is not zlib data)
- **THEN** the file is turned away before qpdf flattens it

#### Scenario: Drawings with predictor parameters are always measured

- **WHEN** fields are drawn and a redrawn field's lone Flate drawing has `/DecodeParms`, whatever its guessed size: a PNG predictor (`/Predictor 12`), a TIFF predictor (`/Predictor 2`), or a predictor asking for rows of 500,000,000 columns
- **THEN** it is measured by the site's own decoder before qpdf flattens; the first two are flattened as before, with the same bytes; the third is turned away at read time within about 150 MB of the test's own memory, and qpdf is never asked to flatten it (on the earlier build the 1.2 KB file planned to flatten and the job peaked at 1.92 GB, then qpdf failed)

#### Scenario: A 1 GiB drawing measured

- **WHEN** a one-page form asking readers to draw its fields has a field with a value whose drawing unpacks to 1 GiB (a 1 MB file)
- **THEN** the drawing is unpacked only until it passes the 32 MiB text work, the file is turned away at read time in well under a second in Node with no more than about 100 MB above the test's own memory, qpdf is never asked to unpack the drawing, and one qpdf is started to judge the file, as for any other (on the earlier build the read took 1.8 s at a 1.16 GB peak)

#### Scenario: Measured sizes as before

- **WHEN** every widget and comment drawing of every fixture and of the five real forms of the design's measurements is measured
- **THEN** each size is the one qpdf gave before, and every read outcome and flattened file is the same as on the earlier build, the trailer `/ID` included with the clock fixed

#### Scenario: Ordinary field drawings

- **WHEN** a form asking readers to draw its 600 one-line fields has an ordinary compressed drawing for each
- **THEN** the drawings are measured, and the file is flattened

#### Scenario: Many field drawings measured

- **WHEN** a form asks readers to draw 100,000 widget entries, each with its own compressed drawing, or 20 pages of 1,000 such fields
- **THEN** every drawing's raw data is read in one qpdf call and unpacked in the tool's worker, judging the first in well under a minute (measured as built: 6.4 to 6.6 s for 80,000 drawings, against 4.4 s when qpdf unpacked them), and reading and flattening the second takes time that grows with the file, not its square

#### Scenario: One drawing redrawn for many fields

- **WHEN** fields are drawn and more than 50 widget entries, counted on every page that lists them, have their fields redrawn over one shared drawing
- **THEN** the file is turned away before the job (qpdf's WebAssembly fails at job time from about 200)

#### Scenario: Field text work

- **WHEN** a list box with 100,000 `/Opt` entries is shared by 1,000 widgets, or a 100 KB `/DA` by 1,000 widgets, or a long value by 100,000 widgets
- **THEN** the `/Opt` total of 1,000,000, the 256-byte `/DA` limit or the 32 MiB text-work limit is passed and the file is turned away before the job

#### Scenario: A result past its size budget

- **WHEN** a crafted file's flattened result would pass its size budget
- **THEN** the job stops with the shared output-limit sentence and no file

#### Scenario: One font list shared by many field drawings

- **WHEN** 1,000 text widgets' drawings share one font list of 30,000 entries, the form's own font list naming the field font, whether or not fields are drawn, whether the drawings' resources are shared or each their own, and whether the shared list also holds the field font
- **THEN** the copies qpdf would make of that list, counted for every widget entry and once more for each field qpdf draws with a font from the form's list, pass the bound and the file is turned away at read time in about a second, with the tool's existing notice ("<name> cannot be flattened by this tool."), and qpdf is never asked to flatten it (on `main` this file ran 15 to 25 s and 1.4 to 2.2 GB, then failed)

#### Scenario: One resources list shared by many field drawings

- **WHEN** 1,000 text widgets' drawings share one resources list of 30,000 entries holding no fonts, the form's own font list naming the field font, whether or not fields are drawn
- **THEN** the copies qpdf would make of that list, counted for every widget entry and once more for each field qpdf draws with a font from the form's list, pass the bound and the file is turned away at read time in about a second, with the tool's existing notice, and qpdf is never asked to flatten it (on `main` this file ran 10 to 10.5 s at 2.2 GB, then failed)

#### Scenario: Comments sharing a font list

- **WHEN** 1,000 drawn square comments' drawings share one font list of 30,000 entries, with no form field
- **THEN** nothing is counted for them, as qpdf copies the form's resources only into field drawings, and the file is flattened

#### Scenario: The form's own resources copied into every field drawing

- **WHEN** 1,000 text widgets' drawings have empty resources and the form's resource list (`/AcroForm /DR`) holds a font list of 1,000 entries, a `/ProcSet` of 100,000 names, a direct array of 100,000 items or a string of 1 MB; or 1,000 text widgets with values and no normal drawing (no `/AP`, an empty `/AP`, or an `/AP` holding only a down drawing) are drawn by qpdf with a form font list of 1,000 entries
- **THEN** what qpdf would copy from the form's list into each drawing, the drawing it makes for a widget with none included, is counted for every widget entry, passes the bound, and the file is turned away at read time in about a second, with the tool's existing notice, and qpdf is never asked to flatten it (on `main` these files ran up to about 12 s, or failed at about 2 GB)

#### Scenario: Deep copies of the resources

- **WHEN** 1,000 text widgets' drawings share an indirect resources list holding a 100,000-item array, or the form's resource list holds, in a type the drawings lack or in its font list, a dictionary or nested arrays around a 100,000-item array, a 1,000,000-byte name or a 1,000,000-digit number
- **THEN** each copy qpdf makes is counted at its full size, every value nested inside it down to the next separate object, names and numbers by their bytes, the bound is passed and the file is turned away at read time in about a second, with the tool's existing notice, and qpdf is never asked to flatten it (on the earlier build these files planned to flatten, then reached 1.3 to 2.4 GB)

#### Scenario: Page resources copied onto every page

- **WHEN** 2,000 pages share one resource list, or inherit one from the page tree, whose font list holds 2,000 entries, and one page has a drawn comment
- **THEN** the copies qpdf would make of that list on every page after the first are counted, beyond a small allowance a page, the page-copy bound is passed and the file is turned away at read time, with the tool's existing notice

#### Scenario: Page resources that are not a list, and shared object lists

- **WHEN** 1,000 pages share, or inherit, a page resource entry that is an array of 100,000 items or a long string; or 1,000 pages with a drawn comment or a field each name one shared object list holding a 100,000-item array, through their own resources, shared or inherited ones
- **THEN** each copy qpdf would make on every page after the first is counted, beyond a small allowance a copy, the page-copy bound is passed and the file is turned away at read time, with the tool's existing notice

#### Scenario: Page resources inherited through a very deep page tree

- **WHEN** 1,000 pages inherit, from a page-tree node more than 64 levels above them, a resource entry that is an array of 100,000 items, or a resource list whose object list is shared by reference
- **THEN** the file is turned away at read time in about a second, with the tool's existing notice, as its copies cannot be counted within the depth the tool reads, and qpdf is never asked to flatten it; the same files 63 levels deep are counted as any other

#### Scenario: A long name in the form's resource list

- **WHEN** the form's resource list holds a type whose name is 1,000,000 bytes long, beside 1,000 field drawings
- **THEN** the name is counted by its bytes for every drawing it would be copied into, the bound is passed and the file is turned away at read time

#### Scenario: Ordinary forms and their font lists

- **WHEN** a form's field drawings each hold the few resources they use, as the fixtures and the measured real forms do (at most 459 counted in a whole file, and no page resources copied)
- **THEN** the copy count stays far below the bound and the file is judged as before


### Requirement: Measured field drawings unpacked by the site's own decoder

Field drawings that are measured SHALL be unpacked by the site's own decoder from their raw data, every byte counted against the 32 MiB text work as it is made, never by qpdf. (SPEC.md: Privacy, limits and security)

#### Scenario: A drawing that unpacks past the text work

- **WHEN** a field drawing that must be measured unpacks past the 32 MiB text work
- **THEN** the file is turned away before the job, and qpdf never unpacks that drawing

### Requirement: Working, done and failed

While the job runs the page SHALL show "Reading the file", then the writing progress, with Cancel. When done it SHALL show the result block with `report-flattened.pdf`, its size, Download and the result notes. A failure SHALL say what happened in one sentence with "Go back to your file". (SPEC.md: Tool page anatomy, 6; States every tool handles; Details that apply everywhere)

#### Scenario: A job runs to the end

- **WHEN** a visitor flattens `form.pdf`
- **THEN** progress is shown with Cancel, "Reading the file" only before writing starts, then "Your flattened file is ready", `form-flattened.pdf` with its size, Download, and the result notes

#### Scenario: Cancel

- **WHEN** the visitor presses Cancel while the job runs
- **THEN** the job stops, the file stays listed, and the main button can be used again

#### Scenario: Out of memory

- **WHEN** the worker runs out of memory
- **THEN** the page says so with "Try on a computer."

### Requirement: Nothing is uploaded

No request SHALL carry the file's contents, its name, a field's name or value, a comment's words or a password, and no page, worker or error message SHALL hold or log them. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test

- **WHEN** the end-to-end test flattens `qz7form.pdf`, a protected form with `SECRET-` field names and values, a drawn note, a reply, a link and a bookmark, opened with its password, and picks `qz7away.pdf` (turned away, with Hindi and `SECRET-` field values) and `qz7plain.pdf` (nothing to flatten)
- **THEN** no request, header, title, storage entry, address or console line holds any file name or stem, the password or any marked string, plain or URL-encoded, and every request is in the allowlist read from the build

#### Scenario: Error messages

- **WHEN** the engine fails, refuses a file or stops at a bound in the unit tests
- **THEN** no thrown message holds a field name or value, a comment's words, a password or a file name

### Requirement: Which requests can differ

Which site files the page fetches SHALL depend on the tool only: the read set (qpdf and `fflate`) and the draw set after every pick, and the job set (qpdf and `fflate`) in every job, whether or not any drawing is measured. The differences in the qpdf instance count, at read time and in the job, and that starting a job shows the file was not turned away, SHALL be named. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The uniform-requests test

- **WHEN** `uniform-requests.spec.ts` runs `/flatten-pdf` with `form.pdf`, `flatten-kinds.pdf`, `text.pdf` (no new file), `flatten-cannot-draw.pdf` (turned away), `damaged-xref.pdf`, `password.pdf` and a form asking for its fields to be drawn whose field drawing unpacks to 1 GiB (built in the test, turned away by measuring) (no real file is read as ready and then fails in the job, as the read runs the job's own plan)
- **THEN** each phase fetches the same set of files for every input, apart from the named instance count

#### Scenario: The differences are named

- **WHEN** the pull request is opened and the Privacy draft is built
- **THEN** both say that the qpdf instance count can tell whether a file was damaged, waiting for a password or too large to check at read time, and whether it had anything to flatten in the job, that it does not follow how many fields or comments the file has, and that starting a job tells GitHub the file was not turned away

#### Scenario: One qpdf to judge every file

- **WHEN** a file is judged, at read time or in the job, whether its fields' drawings are measured or not, and whether it is flattened, has nothing to flatten or is turned away
- **THEN** exactly one qpdf is started to judge it, every drawing that needs measuring has its raw data read in one call, and `fflate` and the shared decoder's file were fetched before the file was read, whether or not anything is measured

### Requirement: Keyboard and screen reader

The whole flow SHALL work with a keyboard alone and with a screen reader. (SPEC.md: Definition of done, Each tool)

#### Scenario: Keyboard only

- **WHEN** a keyboard user chooses `form.pdf` with the picker, tabs to the main button and presses Enter
- **THEN** the job runs and the result is reached without a mouse, with a visible focus outline at each step, and Download is reached by Tab

#### Scenario: Screen reader

- **WHEN** a screen reader user chooses `form.pdf` and runs a job, and then chooses `flatten-cannot-draw.pdf`
- **THEN** the status region says the file's name, page count and size once read, progress is announced as on every tool, focus moves to the result heading, and the turned-away notice is read with its heading and advice

### Requirement: Page text and the Privacy draft

The text below the tool SHALL be 250 to 500 words, marked as a draft for the owner, plain, with nothing from the banned patterns. The Privacy draft SHALL gain a Flatten paragraph and the request sentences, guarded by a test. (SPEC.md: Tool page anatomy, 7; How the words should read; Banned patterns; Privacy, limits and security, Whole site)

#### Scenario: What the text says

- **WHEN** the text is written
- **THEN** it says what is drawn and removed, as printed, and that marks set to print only become visible on screen; that links, attached files and redaction marks not yet applied are left as they are; that drawn comments lose the words written in them, other than what is drawn on the page, and comments with no drawing keep theirs; that text under drawn marks, and the hidden part of a long field value, can still be found and copied; which fields cannot be flattened yet and what to try; that a screen reader may not read the drawn values; that a digital signature is removed and only its look kept; and that the file has no password

#### Scenario: The Privacy paragraph

- **WHEN** the site is built
- **THEN** the Privacy draft says, marked as a draft: drawn values and marks become searchable page content, including hidden parts of long values; text under drawn marks stays; comments with no drawing stay with their words; content in hidden layers stays; scripts, details, attachments, links and bookmarks stay; earlier saved versions are dropped; and the request sentences above

#### Scenario: The text is built

- **WHEN** the site is built
- **THEN** `/flatten-pdf` holds the text as plain HTML with the draft mark, the question "Why can my form not be flattened?", and no banned word or pattern

### Requirement: Full field names counted before flattening

Before any flattening call, at read time and in the job, the engine SHALL count the full field names qpdf will build: every node reached from `/Fields` and every widget on a page, each name's length plus its parent steps. Past the bound, with a field tree deeper than 32 levels, or a parent chain that loops, passes 32 steps or is given inline, the file SHALL be turned away as too large to check. (SPEC.md: Definition of done, Each tool; Privacy, limits and security)

#### Scenario: A long name shared by many fields

- **WHEN** a visitor chooses a file whose one ordinary field sits beside a node in `/Fields` with a 512 KB `/T` over 2,000 kids that are not widgets
- **THEN** its row says "Cannot be flattened by this tool", the page says "<name> cannot be flattened by this tool." with the tool's advice and "Choose another file", and no main button is shown; the engine's read gives that outcome within 5 s with no qpdf call asked to flatten annotations

#### Scenario: The job judges again

- **WHEN** the engine is given that file directly, as the job is
- **THEN** it refuses with the tool's one refusal sentence within 5 s, with no qpdf call asked to flatten annotations

#### Scenario: Other shapes of the same cost

- **WHEN** each kid's own `/T` points to one shared 512 KB string, or the long `/T` is a UTF-16 string, or widgets on the page that `/Fields` does not reach sit under a long-named parent
- **THEN** each file is turned away the same way, at read time and in the job

#### Scenario: No widget on any page

- **WHEN** a file's only flattened annotation is a drawn square, and its `/Fields` holds the long-named node over 2,000 kids
- **THEN** it is turned away the same way, as qpdf names every field in `/Fields` whenever it flattens

#### Scenario: Trees too deep and loops

- **WHEN** a file's `/Kids` tree under `/Fields` holds anything more than 32 levels down, or a field node's `/Parent` chain loops or passes 32 steps, whether or not any widget is on a page
- **THEN** it is turned away as too large to check, at read time and in the job, while a tree exactly 32 levels deep is not turned away for its depth

#### Scenario: A parent given inline is turned away

- **WHEN** a file's field nodes, or a widget on a page, have a `/Parent` that is a dictionary given inline rather than a reference, as above a long name shared by 2,000 kids
- **THEN** it is turned away as too large to check, at read time and in the job, within 5 s and with no qpdf call asked to flatten annotations

#### Scenario: Ordinary forms still flatten

- **WHEN** `form.pdf`, `flatten-kinds.pdf`, every other fixture that flattens today, a form of 20 pages of 1,000 fields, or a form of 100,000 widgets with full names of about 35 units over 3 to 4 levels is flattened
- **THEN** none is turned away by this bound, and each fixture gives the same file, byte for byte, as before it
