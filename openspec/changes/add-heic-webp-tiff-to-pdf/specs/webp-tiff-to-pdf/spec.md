# Spec Delta

## Purpose

WebP and TIFF to PDF (the catalogue's "HEIC, WebP, TIFF to PDF", with HEIC left out by the owner): the visitor lists WebP and TIFF pictures, with JPG and PNG, in the order they choose, and gets one PDF with one A4 page per picture or TIFF page, made in the browser, with no picture details copied.

## ADDED Requirements

### Requirement: Pages of the tool

The tool SHALL be served at `/webp-to-pdf` and `/tiff-to-pdf` from one registry entry, each with its own title tag, meta description, heading and sentence, saying the files stay on the device. `/heic-to-pdf` SHALL NOT be published. (SPEC.md: Tool catalogue; Tool page anatomy, 1 and 2; SEO, Every tool page; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: The WebP page is opened

- **WHEN** a visitor opens `/webp-to-pdf`
- **THEN** the title tag is "Convert WebP to PDF in your browser - PDFkaro", the heading "Convert WebP to PDF", and the sentence "Turn one or more WebP pictures into one PDF. Files stay on your device."

#### Scenario: The TIFF page is opened

- **WHEN** a visitor opens `/tiff-to-pdf`
- **THEN** the title tag is "Convert TIFF to PDF in your browser - PDFkaro", the heading "Convert TIFF to PDF", and the sentence "Turn TIFF scans and pictures, every page of them, into one PDF. Files stay on your device."

#### Scenario: There is no HEIC page

- **WHEN** the site is built
- **THEN** `/heic-to-pdf` is not published, not in the sitemap and not linked

#### Scenario: The descriptions are read

- **WHEN** the meta descriptions are read
- **THEN** each is under 155 characters, names its kind of picture, and says the files stay on the device and are not uploaded

### Requirement: Each page has its own text

The text below the tool SHALL be 250 to 500 words on each page, written for that page's search, with steps and questions people ask about that kind of picture, and marked as a draft for the owner. No text SHALL be another with a word swapped. (SPEC.md: SEO, Every tool page and Specific-search pages)

#### Scenario: The texts are compared

- **WHEN** the WebP and TIFF texts are read side by side
- **THEN** the WebP text answers questions about pictures saved from the web and animated WebP, the TIFF text about scans, faxes and pages of one file, and neither is the other with a word swapped

### Requirement: Which pictures are taken

Every page SHALL take WebP, TIFF, JPG and PNG pictures, from the picker, a drop anywhere on the page and paste. The picker's accepted list SHALL name their types and the extensions `.webp`, `.tif`, `.tiff`, `.jpg`, `.jpeg` and `.png`. A HEIC file, known by its first bytes, SHALL be refused with a sentence to save it as a JPG first; any other file whose first bytes are none of these SHALL be refused naming it. (SPEC.md: Tool page anatomy, 3; CLAUDE.md: Owner decisions, 29 Nov 2026)

#### Scenario: A JPG is dropped on the WebP page

- **WHEN** a visitor drops `photo.jpg` on `/webp-to-pdf`
- **THEN** it is listed and converted as Image to PDF converts a JPG

#### Scenario: A HEIC is dropped

- **WHEN** a visitor drops `IMG_0042.HEIC` on `/webp-to-pdf` or `/tiff-to-pdf`
- **THEN** it is not listed, nothing of it is decoded, and the page says "IMG_0042.HEIC is a HEIC photo, which this tool cannot read yet. Save it as a JPG first, then add it."

#### Scenario: A HEIC renamed as a WebP

- **WHEN** a HEIC file is named `photo.webp`
- **THEN** it is recognised by its first bytes and refused with the same HEIC sentence

#### Scenario: A file is not a picture

- **WHEN** a visitor chooses a text file renamed `scan.tif`
- **THEN** it is not listed, and the page says "scan.tif is not a WebP, TIFF, JPG or PNG picture, so it was not added."

### Requirement: Each picture is read before the job

While the engine loads, each file SHALL show "Getting ready" beside its name. A file that has been read SHALL show its size, and for a TIFF of more than one page its page count, and a thumbnail of its first picture as it comes into view, turned as its file records. (SPEC.md: States every tool handles; Details that apply everywhere)

#### Scenario: The engine is loading

- **WHEN** a picture has been picked and the engine has not finished loading
- **THEN** its name is shown with "Getting ready" beside it, and a Cancel button

#### Scenario: A TIFF of three pages

- **WHEN** a TIFF of three pages of 1.2 MB has been read
- **THEN** its row shows "1.2 MB, 3 pages" and a thumbnail of its first page

#### Scenario: A WebP of one picture

- **WHEN** a WebP of 300 KB has been read
- **THEN** its row shows "300 KB", with no page count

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

Each picture or TIFF page SHALL sit on an A4 page as Image to PDF places a picture: upright or on its side by its shape as shown, centred, as large as fits, never larger than its size at 96 pixels to the inch, turned and mirrored by the turn its file records. (SPEC.md: Tool page anatomy, 4)

#### Scenario: A TIFF page with a turn

- **WHEN** a TIFF page with Orientation 6 and four coloured corners is converted
- **THEN** the page, drawn by PDF.js, has its corners where the browser draws them for that turn

#### Scenario: A small WebP

- **WHEN** a 300 by 200 pixel WebP is converted
- **THEN** it is drawn 225 by 150 points, centred on an A4 page on its side

### Requirement: Lossless pictures stay lossless

A lossless WebP, and a TIFF page stored uncompressed or with PackBits, LZW, Deflate, CCITT Group 3 or Group 4, SHALL be stored without loss: drawn over the white page, every pixel SHALL be as the source drawn over white. Bit depths of 1 and 8 SHALL be kept; 2 and 4 SHALL be widened to 8; 16 SHALL be stored at 8. (SPEC.md: Definition of done, "Produces a correct result")

#### Scenario: A Group 4 fax page

- **WHEN** a one-bit Group 4 TIFF page is converted
- **THEN** the PDF holds a one-bit picture whose pixels equal the TIFF's, read by PDF.js

#### Scenario: A lossless WebP with see-through parts

- **WHEN** a lossless WebP whose see-through parts fade from 0 to 255 is converted
- **THEN** each pixel drawn over white differs from the source drawn over white by at most 1 in each colour

#### Scenario: A palette TIFF

- **WHEN** an LZW TIFF with a colour palette is converted
- **THEN** its pixels are kept exactly

### Requirement: Lossy pictures are saved once as JPG

A lossy WebP, and a JPEG-compressed TIFF page that is not one whole JPG, SHALL be decoded and saved once as JPG at quality 92, keeping their colours; a TIFF page that is one whole JPG SHALL go in as its own data. See-through parts SHALL be kept, without loss, as a soft mask. (SPEC.md: Definition of done; owner question 1)

#### Scenario: A lossy WebP photo

- **WHEN** a lossy WebP of 12 megapixels is converted
- **THEN** the page holds one JPG picture of the same pixel size, and the result is about twice the WebP's size, not twenty times

#### Scenario: A TIFF that holds one whole JPG

- **WHEN** a TIFF page stored as one JPEG strip covering the whole page is converted
- **THEN** the PDF holds that JPG's frame and scan data as they are, not saved again

#### Scenario: A lossy WebP with see-through parts

- **WHEN** a lossy WebP with a see-through background is converted
- **THEN** the page shows the picture on white, with its see-through parts as a soft mask

### Requirement: Several pictures in one file

Every page of a TIFF SHALL become a page, skipping reduced-size copies of a page. An animated WebP SHALL give its first picture, and its page text SHALL say so. (SPEC.md: Tool page anatomy, 4; owner question 3)

#### Scenario: An animated WebP

- **WHEN** an animated WebP of two pictures is converted
- **THEN** the result has one page, holding the first picture

#### Scenario: A TIFF with a reduced-size copy

- **WHEN** a TIFF holds a page and a reduced-size copy of it marked as such
- **THEN** the result has one page

### Requirement: Picture details are not copied

The PDF SHALL NOT carry the pictures' details: no EXIF, XMP, IPTC, TIFF text tags (artist, software, date, description, host computer), GPS, or document information. Only a colour profile's colour data SHALL be kept, as Image to PDF keeps it. (SPEC.md: Privacy, limits and security)

#### Scenario: Details in every place they hide

- **WHEN** a WebP with marker text in its EXIF and XMP chunks, and a TIFF with marker text in its Artist, Software, DateTime, ImageDescription, HostComputer, XMP and IPTC tags and a GPS directory, are converted
- **THEN** no marker text and no GPS value appears in the PDF, read with its streams decoded, and the PDF has no `/Info` and no `/Metadata`

### Requirement: Pictures that cannot be converted

A picture SHALL be refused by name, with a way to leave it out or choose another, when its structure is damaged or it is coded in a way this tool does not read, found from its bytes before anything is decoded. (SPEC.md: States every tool handles, "Damaged file"; Definition of done)

#### Scenario: A TIFF coded in a way this tool cannot read

- **WHEN** a TIFF with old-style JPEG, LZMA or floating-point samples is listed
- **THEN** the page says "odd.tif is saved in a way this tool cannot read." and "Open it in a photo or scanning app, save a copy as a TIFF or PNG, and add the copy."

#### Scenario: A damaged TIFF

- **WHEN** a TIFF whose strip runs past the end of the file is listed with a good picture
- **THEN** the page says "broken.tif is damaged and cannot be read." and offers "Leave this file out"

#### Scenario: A TIFF whose data unpacks to more than its size says

- **WHEN** a 20 KB Deflate TIFF of 1 by 1 pixels whose strip inflates to 20 MB is listed
- **THEN** the page says it is damaged before the main button, and no more than the strip's stated size plus 1 KB is ever unpacked

#### Scenario: A WebP that the browser cannot decode

- **WHEN** a WebP whose structure passes but whose data the browser refuses is converted
- **THEN** the page names the file as damaged and keeps the list as it was

### Requirement: Very large pictures

A picture or TIFF page of more than 50 million pixels SHALL get no thumbnail and a notice naming the file and its pixels, and the job SHALL still run. Any decoded picture of more than 16,777,216 pixels SHALL be scaled down, keeping its shape, to fit that before it is saved. Sizes SHALL be read from the header before any decoding. (SPEC.md: Privacy, limits and security, Browser tools; owner question 2)

#### Scenario: A small WebP that claims a huge size

- **WHEN** a 10 KB WebP that claims 16,383 by 16,383 pixels is listed
- **THEN** nothing is decoded on listing, its blank box stays, the notice "huge.webp has 268 million pixels" says "Converting it may be slow, and a phone may run out of memory. You can still go ahead.", and the main button works

#### Scenario: A 48-megapixel photo

- **WHEN** a lossy WebP of 8,064 by 6,048 pixels is converted
- **THEN** its picture in the PDF is at most 16,777,216 pixels, with the same shape

#### Scenario: It runs out of memory

- **WHEN** the worker runs out of memory during a job
- **THEN** the page says "Your browser ran out of memory. Try fewer pictures, or smaller ones." and the list is as it was

### Requirement: Bounds on TIFF structure

A TIFF SHALL be read within fixed bounds counted before any work: at most 100,000 directories, 1,000 entries per directory, 1,000,000 strips or tiles in all, every offset inside the file, and every strip or tile unpacked to no more than its stated size. A file past a bound SHALL be refused as damaged. (SPEC.md: Privacy, limits and security)

#### Scenario: A directory loop

- **WHEN** a TIFF whose last directory points back to its first is listed
- **THEN** it is refused as damaged at once, with each directory read once

#### Scenario: A very long TIFF

- **WHEN** a TIFF of 20,001 pages is listed
- **THEN** the shared notice for files of more than 20,000 pages is shown and the main button works, as for the page tools (owner, 13 Nov 2026)

### Requirement: Progress and cancel

While the job runs the page SHALL show progress in real units, with a Cancel button that stops the work and returns to the list. The page MUST stay responsive. (SPEC.md: States every tool handles; Rules for the code, 3)

#### Scenario: A job is running

- **WHEN** a TIFF of 12 pages is being converted
- **THEN** the page shows "Page 3 of 12", then "Writing the PDF", and a Cancel button

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel during a job
- **THEN** the work stops, no result is shown, and the list is as it was

### Requirement: The result

When the job is done the page SHALL show the result's name, size and page count, a Download button, "Start again" and the result note that picture details are not copied. Nothing SHALL download until Download is pressed. (SPEC.md: Tool page anatomy, 6)

#### Scenario: A job finishes

- **WHEN** the job finishes while a screen reader is in use
- **THEN** the screen reader announces that the file is ready, focus moves to the result, and no download has started

### Requirement: A job that fails

When the engine fails or cannot be fetched, the page SHALL say what happened in one sentence and one thing to try, keeping the list as it was. (SPEC.md: States every tool handles, "Failed")

#### Scenario: The engine cannot be fetched

- **WHEN** the engine's file cannot be fetched
- **THEN** the page says the tool could not be loaded and to check the connection and try again

### Requirement: Large files

When the files add up to more than 100 MB, the page SHALL warn that the job may be slow or run out of memory on a phone, and SHALL still let it run. (SPEC.md: Privacy, limits and security, Browser tools; States every tool handles, "Too large")

#### Scenario: The files pass 100 MB

- **WHEN** TIFFs adding up to 120 MB are listed
- **THEN** the notice "These files add up to more than 100 MB" is shown and the main button works

### Requirement: Nothing is uploaded

No request that leaves the page SHALL carry a picture's contents, its name or its details. After a pick the page SHALL fetch the same set of the site's own files whatever the file. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload test

- **WHEN** the no-upload test picks a WebP and a TIFF, one with a camera name and a GPS place in its details, reorders them, converts and downloads
- **THEN** every request is to the site's own files on an exact list taken from the build, with no qpdf and no PDF.js, no request, console line or page title holds either file name, its stem, the camera name or the place, and the PDF holds neither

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
- **THEN** it hears its name, size and "3 pages", and buttons such as "Move scan.tif down", and no thumbnail
