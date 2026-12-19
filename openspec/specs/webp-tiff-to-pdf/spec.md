# webp-tiff-to-pdf Specification

## Purpose
WebP and TIFF to PDF (the catalogue's "HEIC, WebP, TIFF to PDF", with HEIC left out by the owner): the visitor lists WebP and TIFF pictures, with JPG and PNG, in the order they choose, and gets one PDF with one A4 page per picture or TIFF page, made in the browser, with no picture details copied.

## Requirements

### Requirement: Pages of the tool

The tool SHALL be served at `/webp-to-pdf` and `/tiff-to-pdf` from one registry entry, each with its own title tag, meta description, heading and sentence, saying the files stay on the device. `/heic-to-pdf` SHALL NOT be published. (SPEC.md: Tool catalogue; Tool page anatomy, 1 and 2; SEO, Every tool page; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: The WebP page is opened

- **WHEN** a visitor opens `/webp-to-pdf`
- **THEN** the title tag is "Convert WebP to PDF in your browser - PDFkaro", the heading "Convert WebP to PDF", and the sentence "Turn one or more WebP pictures into one PDF. Files stay on your device."

#### Scenario: The TIFF page is opened

- **WHEN** a visitor opens `/tiff-to-pdf`
- **THEN** the title tag is "Convert TIFF to PDF in your browser - PDFkaro", the heading "Convert TIFF to PDF", and the sentence "Turn TIFF scans and faxes into one PDF, every page included. Files stay on your device."

#### Scenario: There is no HEIC page

- **WHEN** the site is built
- **THEN** `/heic-to-pdf` is not published, not in the sitemap and not linked

#### Scenario: The descriptions and summaries are read

- **WHEN** the meta descriptions and home-page summaries are read
- **THEN** each description is under 155 characters, names its kind of picture and says the files stay on the device, and the summaries are "Turn WebP pictures into one PDF." and "Turn TIFF scans and faxes into one PDF."

### Requirement: Each page has its own text

The text below the tool SHALL be 250 to 500 words on each page, written for that page's search, with steps and questions people ask about that kind of picture, and marked as a draft for the owner. No text SHALL be another with a word swapped. (SPEC.md: SEO, Every tool page and Specific-search pages)

#### Scenario: The texts are compared

- **WHEN** the WebP and TIFF texts are read side by side
- **THEN** the WebP text answers questions about pictures saved from the web, animated WebP and turned photos, the TIFF text about scans, faxes and pages of one file, and neither is the other with a word swapped

### Requirement: Which pictures are taken

Every page SHALL take WebP, TIFF, JPG and PNG pictures, judged by their first bytes, from the picker, a drop anywhere on the page and paste. The picker's `accept` attribute SHALL name their media types and the extensions `.webp`, `.tif`, `.tiff`, `.jpg`, `.jpeg` and `.png`. A file that is none of these SHALL never reach the worker. (SPEC.md: Tool page anatomy, 3)

#### Scenario: A JPG is dropped on the WebP page

- **WHEN** a visitor drops `photo.jpg` on `/webp-to-pdf`
- **THEN** it is listed and converted as Image to PDF converts a JPG

#### Scenario: A file is not a picture

- **WHEN** a visitor chooses a text file renamed `scan.tif`
- **THEN** it is not listed, it is never sent to the worker, and the page says "scan.tif is not a WebP, TIFF, JPG or PNG picture, so it was not added." then "To add a picture of another kind, save it as a JPG or PNG first."

### Requirement: HEIC files are refused with their own words

A HEIC file, known by its first bytes whatever its name, SHALL be refused on the page and never sent to the worker, with one sentence naming each HEIC, then the HEIC advice once. In a mixed refusal, the HEIC sentences and advice SHALL come first, then the ordinary not-a-picture sentences, then the ordinary advice once. (CLAUDE.md: Owner decisions, 29 Nov 2026; SPEC.md: How the words should read)

#### Scenario: One HEIC is dropped

- **WHEN** a visitor drops `IMG_0042.HEIC` on `/webp-to-pdf` or `/tiff-to-pdf`
- **THEN** nothing is listed, no inspect message reaches the worker, and the page says "IMG_0042.HEIC is a HEIC photo, which this tool cannot read." then "Open it in a photo app, save a copy as a JPG, and add the copy."

#### Scenario: Several HEICs and a text file

- **WHEN** `a.heic`, `b.heic` and `notes.tif` (a text file) are dropped together
- **THEN** the page says "a.heic is a HEIC photo, which this tool cannot read.", "b.heic is a HEIC photo, which this tool cannot read.", "Open them in a photo app, save copies as JPGs, and add the copies.", then "notes.tif is not a WebP, TIFF, JPG or PNG picture, so it was not added." and "To add a picture of another kind, save it as a JPG or PNG first."

#### Scenario: A HEIC renamed as a WebP

- **WHEN** a HEIC file is named `photo.webp`
- **THEN** it is refused with the HEIC sentence

#### Scenario: Other tools are unchanged

- **WHEN** a HEIC is dropped on `/jpg-to-pdf` or `/merge-pdf`
- **THEN** it gets that tool's ordinary refusal, word for word as before

### Requirement: Each picture is read before the job

While the engine loads, each file SHALL show "Getting ready" beside its name with a Remove button naming it. A file that has been read SHALL show its page count when it has more than one page, then its size, and a thumbnail of its first picture as it comes into view. The summary SHALL give the files, the total pages and the total size. (SPEC.md: States every tool handles; Details that apply everywhere)

#### Scenario: The engine is loading

- **WHEN** a picture has been picked and the engine has not finished loading
- **THEN** its name is shown with "Getting ready" beside it, and a "Remove scan.tif" button

#### Scenario: A TIFF of three pages and a WebP

- **WHEN** `scan.tif` (three pages, 1.2 MB) and `cover.webp` (300 KB) have been read
- **THEN** the rows show "3 pages, 1.2 MB" and "300 KB", and the summary reads "2 files, 4 pages, 1.5 MB."

#### Scenario: A WebP stored with an EXIF turn

- **WHEN** a WebP whose EXIF says Orientation 6 is listed and converted
- **THEN** its thumbnail and its page both show it as stored, unturned, and the WebP page text says turned WebP photos may need Rotate PDF afterwards

### Requirement: The visitor sets the order

Files SHALL become pages in the order listed, a TIFF's pages in their own order. Each file SHALL have "Move up", "Move down" and "Remove", and drag, each naming its file to a screen reader. (SPEC.md: Details that apply everywhere)

#### Scenario: A file is moved with the keyboard

- **WHEN** a visitor focuses "Move down" on the first file and presses Enter
- **THEN** the file moves to second place, focus stays on a button of that file, and the new place is announced

### Requirement: Converting

The main button SHALL read "Convert and download" and work with one file listed. It SHALL give one PDF with one page per picture and per TIFF page, in order, named after the first file with its extension replaced by `.pdf`. The result MUST pass `qpdf --check`. (SPEC.md: Tool page anatomy, 5 and 6; Definition of done)

#### Scenario: A WebP and a two-page TIFF

- **WHEN** `cover.webp` and `scan.tif` of two pages are converted in that order
- **THEN** the result is `cover.pdf` with three pages: the WebP, then the TIFF's first and second pages

### Requirement: How a picture sits on its page

Each picture or TIFF page SHALL sit on an A4 page as Image to PDF places a picture: upright or on its side by its shape as shown, centred, as large as fits, never larger than its original size at 96 pixels to the inch. A TIFF page SHALL be turned by its Orientation tag; a WebP SHALL NOT be turned. (SPEC.md: Tool page anatomy, 4)

#### Scenario: A TIFF page with a turn

- **WHEN** a TIFF page with Orientation 6 and four coloured corners is converted
- **THEN** the page, drawn by PDF.js, has its corners where a reader that applies TIFF orientation shows them

#### Scenario: A small WebP

- **WHEN** a 300 by 200 pixel WebP is converted
- **THEN** it is drawn 225 by 150 points, centred on an A4 page on its side

### Requirement: TIFF pages stay lossless and unscaled

A TIFF page stored uncompressed or with PackBits, LZW, Deflate, CCITT Group 3 or Group 4 SHALL be stored without loss and never scaled: every pixel SHALL equal the source's. Bit depths of 1 and 8 SHALL be kept; 2 and 4 SHALL be widened to 8; 16 SHALL be stored at 8. (SPEC.md: Definition of done; owner questions 2b and 4)

#### Scenario: A 600 dpi A4 fax page

- **WHEN** a Group 4 page of 4,960 by 7,016 pixels (600 dpi A4, 34.8 million pixels) is converted
- **THEN** the PDF holds one one-bit picture of 4,960 by 7,016 pixels whose pixels equal the TIFF's, read by PDF.js

#### Scenario: A palette TIFF

- **WHEN** an LZW TIFF with a colour palette is converted
- **THEN** its pixels are kept exactly

### Requirement: Pictures drawn through a canvas

A WebP, and a JPEG-in-TIFF page that is not one whole JPG, SHALL be decoded by the browser and drawn on a canvas, scaled down keeping its shape only above 16,777,216 pixels; this scaling rule applies before the lossless rule. A lossy one SHALL then be saved once as JPG at quality 92; a lossless WebP SHALL be stored without loss at the drawn size. (SPEC.md: Definition of done; owner questions 1 and 2b)

#### Scenario: A lossy WebP photo

- **WHEN** a lossy WebP of 12 megapixels is converted
- **THEN** the page holds one JPG picture of the same pixel size, and the result is about twice the WebP's size, not twenty times

#### Scenario: A lossless WebP over the cap

- **WHEN** a lossless WebP of 8,192 by 6,144 pixels is converted
- **THEN** its picture is scaled to fit 16,777,216 pixels with the same shape, and stored without loss at that size

#### Scenario: A lossless WebP with see-through parts

- **WHEN** a lossless WebP whose see-through parts fade from 0 to 255 is converted
- **THEN** each pixel drawn over white differs from the source drawn over white by at most 1 in each colour

#### Scenario: A lossy WebP with see-through parts

- **WHEN** a lossy WebP with a soft see-through edge is converted
- **THEN** its colours are blended over white with the soft mask marked `/Matte [1 1 1]`, so the edge shows no dark fringe in PDF.js

#### Scenario: A TIFF that holds one whole JPG

- **WHEN** a TIFF page stored as one baseline JPEG strip covering the whole page is converted
- **THEN** the PDF holds that JPG's frame and scan data, rebuilt with only the parts needed to draw it, not saved again

### Requirement: Several pictures in one file

Every main page of a TIFF SHALL become a page; reduced-size copies and sub-pictures SHALL be skipped. An animated WebP SHALL give its first picture, and its page text SHALL say so. (SPEC.md: Tool page anatomy, 4; owner question 3)

#### Scenario: An animated WebP

- **WHEN** an animated WebP of two pictures is converted
- **THEN** the result has one page, holding the first picture

#### Scenario: A TIFF with a reduced-size copy and a sub-picture

- **WHEN** a TIFF holds a main page, a reduced-size copy of it and a SubIFD picture, each with different marker pixels
- **THEN** the result has one page with one picture, holding only the main page's pixels

### Requirement: Picture details are not copied

The PDF SHALL NOT carry the pictures' details: no EXIF (MakerNote included), XMP, IPTC, Photoshop data, TIFF text tags, GPS, unknown chunks or tags, bytes after a WebP's RIFF, or document information. Only a colour profile's colour data SHALL be kept, as Image to PDF keeps it. (SPEC.md: Privacy, limits and security)

#### Scenario: Details in every place they hide

- **WHEN** a WebP with marker text in its EXIF (with a MakerNote), XMP, an unknown chunk and bytes after the RIFF, and a TIFF with marker text in Artist, Software, DateTime, ImageDescription, HostComputer, Make, Model, DocumentName, PageName, Copyright, XMP, IPTC, tags 34377 and 37724 and a GPS directory, are converted
- **THEN** no marker text and no GPS value appears in the PDF, read with its streams decoded, and the PDF has no `/Info` and no `/Metadata`

#### Scenario: Profiles with text and dates

- **WHEN** a WebP `ICCP` profile and a TIFF tag 34675 profile carry marker text in `desc`, `cprt`, `dmnd` and `dmdd` and a creation date
- **THEN** the PDF's profiles hold none of them

#### Scenario: Details inside JPEG-in-TIFF

- **WHEN** a JPEG-in-TIFF with marker text in COM and APP1 segments inside its JPEGTables and inside its strip is converted, once as a whole-page JPG and once redrawn
- **THEN** no marker text appears in either PDF

### Requirement: Pictures that cannot be converted

A picture SHALL be refused by name, with a way to leave it out or choose another, when its structure is damaged or it is coded in a way this tool does not read. Structure SHALL be checked when the file is read; damage inside compressed data that is found only while converting SHALL fail the job naming the file. (SPEC.md: States every tool handles, "Damaged file"; Definition of done)

#### Scenario: A TIFF coded in a way this tool cannot read

- **WHEN** a TIFF with old-style JPEG, progressive JPEG, LZMA or floating-point samples is listed
- **THEN** the page says "odd.tif is saved in a way this tool cannot read." and "Open it in a photo or scanning app, save a copy as a PNG or JPG, and add the copy."

#### Scenario: A damaged TIFF

- **WHEN** a TIFF whose strip runs past the end of the file, or whose strips overlap, is listed with a good picture
- **THEN** the page says "broken.tif is damaged and cannot be read." and offers "Leave this file out"

#### Scenario: Damage found while converting

- **WHEN** a TIFF whose structure passes but whose compressed data is damaged is converted with another picture
- **THEN** the job stops, the list is as it was with that file's row reading "Damaged and cannot be read", the page says "broken.tif is damaged and cannot be read." then "Open it in a photo app, save a copy, and add the copy.", and offers "Leave this file out" (or "Choose another file" when it is alone)

#### Scenario: A WebP that the browser cannot decode

- **WHEN** a WebP whose structure passes but whose data the browser refuses is converted
- **THEN** the page says "cover.webp is damaged and cannot be read.", then "Open it in a photo app, save a copy, and add the copy.", then offers "Leave this file out" (or "Choose another file" when it is alone), and the list is as it was

#### Scenario: A browser that cannot decode WebP in a worker

- **WHEN** the browser's worker cannot decode even a known-good 1-pixel WebP
- **THEN** every WebP's row reads "Cannot be read in this browser", the page says "cover.webp cannot be read in this browser." then "Try another browser, or save it as a PNG or JPG first.", "Leave this file out" (or "Choose another file" when it is alone) is offered, and no request is made for the check

### Requirement: Very large pictures

Sizes SHALL be read from headers before any decoding. A picture or TIFF page of over 50 million pixels SHALL get no thumbnail and the large-picture notice, and the job SHALL run unless the work budget refuses it; a JPG or PNG is refused only by that budget. A WebP, or a JPEG-in-TIFF page that must be redrawn, of over 100 million pixels SHALL be refused when read. (SPEC.md: States every tool handles, "Too large"; departs from "There is no fixed size limit" by the owner's 30 Nov 2026 decision)

#### Scenario: A WebP of 50.3 million pixels

- **WHEN** a WebP of 8,192 by 6,144 pixels is listed
- **THEN** nothing is decoded on listing, its blank box stays, the notice "big.webp has 50 million pixels" says "Converting it may be slow, and a phone may run out of memory. You can still go ahead.", and the main button works

#### Scenario: A small WebP that claims a huge size

- **WHEN** a 10 KB WebP that claims 16,383 by 16,383 pixels is listed
- **THEN** nothing is decoded, its row reads "Too large to convert", the page says "huge.webp has 268 million pixels. This tool can convert pictures of up to 100 million pixels." then "Open it in a photo app, save a smaller copy, and add the copy.", and "Leave this file out" (or "Choose another file" when it is alone) is offered

#### Scenario: A WebP just over the limit

- **WHEN** a WebP of 100,000,001 pixels is listed
- **THEN** the page says "edge.webp has 100.1 million pixels. This tool can convert pictures of up to 100 million pixels.", never "100 million pixels" twice

#### Scenario: An animated WebP whose canvas is too large

- **WHEN** an animated WebP claims a canvas wider or taller than 16,383 pixels
- **THEN** it is refused as damaged and never given to the decoder

#### Scenario: A JPEG-in-TIFF whose frame does not match the page

- **WHEN** a 64 by 64 TIFF holds a JPEG whose frame says 20,000 by 20,000 pixels
- **THEN** it is refused as damaged when read, and its JPEG is never given to the browser's decoder, for a thumbnail or the job

#### Scenario: A PNG that claims a huge picture

- **WHEN** a small PNG whose zero-filled data sits under a header claiming 60,000 by 60,000 pixels is listed
- **THEN** with nothing inflated, its row reads "Too large to convert" and the page gives the existing work-budget words

### Requirement: Bounds on TIFF size and work

A TIFF page SHALL be at most 65,535 pixels a side and 256 MiB decoded, computed from its header. A job's decoding work, read-time checks included, SHALL be at most 2 GiB, worked out at read time before decoding. Past any bound the file SHALL be refused with words in pixels. The output SHALL fail with the output-limit sentence past its limit. (Departs from SPEC.md: Privacy, limits and security, "There is no fixed size limit", by CLAUDE.md: Owner decisions, 30 Nov 2026)

#### Scenario: A fax claiming 60,000 by 60,000 pixels

- **WHEN** a 390 KB Group 4 TIFF claiming 60,000 by 60,000 pixels (450 MB at one bit) is listed
- **THEN** within 0.1 s and with nothing decoded, its row reads "Too large to convert", the page says "scan.tif has a page of 60,000 by 60,000 pixels, which would take about 429.2 MB of memory. This tool can convert pages that take up to 256 MB." then "Open it in a scanning app, save a smaller copy, and add the copy.", and "Leave this file out" (or "Choose another file" when it is alone) is offered

#### Scenario: A page wider than 65,535 pixels

- **WHEN** a TIFF holds a page of 70,000 by 1 pixels
- **THEN** its row reads "Too large to convert" and the page says "scan.tif has a page of 70,000 by 1 pixels. This tool can convert pages of up to 65,535 pixels across and down."

#### Scenario: A colour page over 256 MiB decoded

- **WHEN** a TIFF holds an RGB page of 12,000 by 9,000 pixels (309 MiB decoded) within 65,535 a side
- **THEN** it gets the same row and advice, and the page says "scan.tif has a page of 12,000 by 9,000 pixels, which would take about 309.0 MB of memory. This tool can convert pages that take up to 256 MB."

#### Scenario: Pages that together pass the work budget

- **WHEN** TIFFs whose pages each fit but together need more than 2 GiB of decoding are listed
- **THEN** before the main button, the file that passes the budget is listed with the row "Too large to convert", the page says "scan.tif would take this tool past what it can convert in one go." then "Convert it on its own, or in a second PDF.", and "Leave this file out" is offered

#### Scenario: One file over the work budget by itself

- **WHEN** a TIFF whose pages each fit but together need more than 2 GiB of decoding, or more than 10,000 browser decodes, is listed, alone or with other files
- **THEN** its row reads "Too large to convert", the page says "scan.tif would take this tool past what it can convert in one go." then "Open it in a scanning app, save it as several smaller files, and add those.", and "Leave this file out" (or "Choose another file" when it is alone) is offered

#### Scenario: Very many small pages

- **WHEN** a TIFF of 100,000 one-pixel pages is listed
- **THEN** each page counts at least 64 KiB against the work budget, so it is refused when read as over the budget by itself ("scan.tif would take this tool past what it can convert in one go."), and nothing is converted

#### Scenario: The job finds the files together over the budget

- **WHEN** a job is sent whose files together pass the work budget (only a page out of step with its files could send one)
- **THEN** nothing is decoded and the page says "These files would take this tool past what it can convert in one go. Convert fewer files at a time."

#### Scenario: A very long TIFF

- **WHEN** a TIFF of 20,001 pages that fits the budget is listed
- **THEN** the notice "scan.tif has more than 20,000 pages" is shown and the main button works

### Requirement: The work budget is given back when a file is removed

The shared work budget SHALL be added up over the listed files, in list order, whenever a file is added, removed, left out or moved, without reading any file again. A file over the shared budget only because of other files SHALL become ready again once it fits; a file over the budget by itself SHALL stay refused. The job SHALL check the total again before decoding. (SPEC.md: Tool page anatomy, 4; CLAUDE.md: Owner decisions, 30 Nov 2026)

#### Scenario: Another file is removed

- **WHEN** `scan.tif` is over the shared budget because other listed files take part of it, and the visitor removes one of them, or leaves it out, so that `scan.tif` now fits
- **THEN** with no new reading and no new request, its row shows its pages and size, its refusal is gone, the main button works, and the change is announced; a file over the budget by itself stays refused

#### Scenario: Files are reordered

- **WHEN** two big TIFFs together pass the budget and the visitor moves the second above the first
- **THEN** the one now second is the one marked over the shared budget

### Requirement: Bounds on TIFF structure

A TIFF SHALL be read within fixed bounds counted before any work: at most 100,000 directories, 1,000 entries per directory and 2,000,000 in all, 1,000,000 strips or tiles, tile counts matching the picture, every offset inside the file, and strip and tile ranges that do not overlap. A file past a bound SHALL be refused as damaged. (SPEC.md: Privacy, limits and security)

#### Scenario: A directory loop

- **WHEN** a TIFF whose last directory points back to its first is listed
- **THEN** it is refused as damaged at once, with each directory read once

#### Scenario: Strips that overlap

- **WHEN** a TIFF whose two strips share bytes is listed
- **THEN** it is refused as damaged

#### Scenario: A stream made only of filler

- **WHEN** a TIFF page's CCITT data is only fill bits and end-of-line codes, or its LZW data only clear codes, or its PackBits data only no-op bytes
- **THEN** converting it ends, damaged or padded with white, in time linear in the data

### Requirement: Progress and cancel

While the job runs the page SHALL show progress in real units, with a Cancel button that stops the work and returns to the list until the job has made its file; once it has, Cancel does nothing and the result is shown (tool-page, "Working state"). No task of the page's own SHALL block the page for more than 100 ms. (SPEC.md: States every tool handles; Definition of done; CLAUDE.md: Owner decisions, 30 Nov 2026, "Our code only")

#### Scenario: A job is running

- **WHEN** a TIFF of 12 pages is being converted
- **THEN** the page shows "Page 3 of 12", then "Writing the PDF", and a Cancel button

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel during a job, before it has made its file
- **THEN** the work stops, no result is shown, and the list is as it was

#### Scenario: Cancel is pressed once the file is made

- **WHEN** the visitor presses Cancel after the job has made its file, before the result is shown
- **THEN** nothing is cancelled and the result is shown

#### Scenario: Many pictures on a slow phone

- **WHEN** 200 pictures and the 20,001-page TIFF are listed and converted with the CPU slowed four times
- **THEN** no long task on the page passes 100 ms

### Requirement: The result

When the job is done the page SHALL show the result's name, size and page count, a Download button, "Start again" and the result note that picture details are not copied. Nothing SHALL download until Download is pressed. (SPEC.md: Tool page anatomy, 6)

#### Scenario: A job finishes

- **WHEN** the job finishes while a screen reader is in use
- **THEN** the screen reader announces that the file is ready, focus moves to the result, and no download has started

### Requirement: A job that fails

When the engine fails, runs out of memory in our own code, or cannot be fetched, the page SHALL say what happened in one sentence and one thing to try, keeping the list as it was. (SPEC.md: States every tool handles, "Failed")

#### Scenario: The engine cannot be fetched

- **WHEN** the engine's file cannot be fetched
- **THEN** the page says the tool could not be loaded and to check the connection and try again

#### Scenario: Out of memory in the engine

- **WHEN** an allocation in the engine fails
- **THEN** the page says "Your browser ran out of memory. Try fewer pictures, or smaller ones." and the list is as it was

### Requirement: Large files

When the files add up to more than 100 MB, the page SHALL warn that the job may be slow or run out of memory on a phone, and SHALL still let it run. (SPEC.md: Privacy, limits and security, Browser tools; States every tool handles, "Too large")

#### Scenario: The files pass 100 MB

- **WHEN** TIFFs adding up to 120 MB, within the budget, are listed
- **THEN** the notice "These files add up to more than 100 MB" is shown and the main button works

### Requirement: Nothing is uploaded

No request that leaves the page SHALL carry a picture's contents, its name or its details. After a pick the page SHALL fetch the same set of the site's own files whatever the file, taken from the build. Nothing about a picture SHALL be written to the console. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks a WebP, a TIFF and a HEIC under secret names, one with a camera name and a GPS place in its details, reorders, converts and downloads, and also converts a WebP the browser cannot decode
- **THEN** every request is to the site's own files on an exact list taken from the build, with no qpdf, `plain`, `shrink` or PDF.js, no request, console line or page title holds a file name, its stem, the camera name or the place, and the PDF holds neither

#### Scenario: The same files for every pick

- **WHEN** the uniform-requests test picks a WebP, a TIFF, a damaged TIFF, a HEIC and a text file on each page
- **THEN** the files fetched after each pick are the same

### Requirement: Keyboard and screen reader use

Every part of the tool SHALL work with a keyboard alone and with a screen reader: the picker, each file's buttons, the main button, Cancel, Download and Start again. Thumbnails SHALL be hidden from screen readers. (SPEC.md: Definition of done)

#### Scenario: The job is done by keyboard

- **WHEN** a visitor uses only Tab, Enter and Space
- **THEN** they can choose pictures, reorder them, convert and download

#### Scenario: A screen reader reads a TIFF row

- **WHEN** a screen reader reads a listed three-page TIFF
- **THEN** it hears its name, "3 pages, 1.2 MB", and buttons such as "Move scan.tif down", and no thumbnail

### Requirement: Packing is level 1 and counted

WebP and TIFF to PDF SHALL pack every stream at level 1, and SHALL charge what it packs against its decoding work budget, refusing a file past it with the existing over-budget words where the size is known from headers. (SPEC.md: Definition of done; CLAUDE.md entry 69. This narrows in effect the owner's 30 Nov 2026 limit of 2 GiB of decoding work a job: a 256 MiB Deflate page now counts 1,280 MiB.)

#### Scenario: Pages that pack slowly

- **WHEN** a TIFF of many pages of two-valued rows repeating every 32,000 bytes, at the full work budget, is converted
- **THEN** the job ends, or is refused, within 30 s in Node, or within the bound recorded in the change's record

#### Scenario: Ordinary pictures

- **WHEN** the largest 256 MiB page and 100 MB of 25 pages are converted
- **THEN** they convert as before, with outputs listed in the change's record

### Requirement: A WebP is charged what is packed

A WebP SHALL be charged for packing exactly what its job packs: three bytes a drawn pixel for a lossless picture, one for an alpha channel, and its colour profile. (CLAUDE.md entry 69)

#### Scenario: What a WebP is charged

- **WHEN** a lossy WebP with no alpha, a lossy WebP with alpha, and lossless WebPs with and without alpha are read
- **THEN** each is charged for packing exactly the bytes its job pushes through our deflate

### Requirement: JPG and PNG inputs are charged and packed within bounds

A PNG or JPG listed in WebP and TIFF to PDF SHALL go into the file through the same shared step as Image to PDF. When read, before any of its data is inflated, it SHALL be charged against the job's decoding work budget from its header, as the change's design sets: a PNG its unpacked data, plus decoding and packing when it is decoded, and a colour profile its packing. A file past the budget SHALL be refused with the existing over-budget words. (CLAUDE.md entries 69 and 70)

#### Scenario: Each input's cost

- **WHEN** a PNG or JPG is read
- **THEN** a passed-through PNG costs its unpacked data; a decoded PNG its unpacked data, 4 bytes a pixel and `packWeight` times the colour and alpha bytes it may pack; a colour profile `packWeight` times its most inflated size; a JPG nothing else; and a PNG of more than 64 MiB unpacked is not inflated at reading, its damage, if any, found in the job with the file named

#### Scenario: A PNG that packs slowly

- **WHEN** an RGB PNG of identical two-valued rows (120 KB, 6,000 by 6,000) is listed beside TIFF pages and converted
- **THEN** it is passed through, and the job ends within its same-run reference bound and under 30 s in Node

#### Scenario: One file past the budget in the job

- **WHEN** one file is listed and the job finds it past the budget
- **THEN** the failure names the file with the tool's over-budget words, whose advice speaks of a scanning app even when the file is a PNG; that advice is for the owner's text review (issue #7)

#### Scenario: PNGs past the budget

- **WHEN** crafted RGBA PNGs are listed until their cost passes the budget
- **THEN** the files past it are refused when read, with the existing over-budget words

### Requirement: PNG input palette and transparency chunks a PNG can hold

A PNG listed in WebP and TIFF to PDF SHALL be damaged when its PLTE is over 768 bytes or not a whole number of 3-byte entries, its tRNS is over 256 bytes on colour type 3, not exactly 2 bytes on type 0 or not exactly 6 on type 2, or it has any tRNS on types 4 and 6, so pdf-lib never copies such a chunk outside the picture work count. (bound-png-embedding, Build decision 19; SPEC.md: Privacy, limits and security)

#### Scenario: A 99 MB palette

- **WHEN** a 1 by 1 palette PNG with a 99 MB PLTE, a palette PNG with 257 bytes of tRNS, or a grey-alpha PNG with a tRNS chunk is listed
- **THEN** it is shown as damaged when read, and a job sent it stops with the file named
