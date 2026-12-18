# extract-images Specification

## Purpose
Extract images, at `/extract-images-from-pdf`: the visitor picks one PDF and gets the pictures its pages draw, each once, as JPG or PNG files holding the stored picture data without loss or redrawing, with the kinds the tool cannot copy out named, no file when there are none, and work and memory bounded against hostile files.

## Requirements

### Requirement: One page, its own words

The tool SHALL be served at `/extract-images-from-pdf` from one registry entry in "Convert from PDF", after PDF to text, with its own title tag, meta description, heading and sentence, the sentence ending "Your file stays on your device.", and no option on the page. (SPEC.md: Tool catalogue; Tool page anatomy, 1, 2 and 5; SEO, Every tool page)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/extract-images-from-pdf`
- **THEN** the title tag is "Extract images from a PDF in your browser - PDFkaro", the meta description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded.", the heading "Extract images from a PDF", the sentence "Save the pictures inside a PDF as JPG and PNG files. Your file stays on your device.", and the main button, once a file is listed, "Extract images and download"

#### Scenario: The home page lists it

- **WHEN** the home page is built
- **THEN** "Extract images" is listed under "Convert from PDF" after "PDF to text", linking to `/extract-images-from-pdf`

### Requirement: The text below the tool

The text below the tool SHALL be 250 to 500 words, marked as a draft for the owner, with how-to steps and real questions. It SHALL say plainly what comes out and how, the full list of kinds not copied out, what a picture may reveal, and that the file is not uploaded, and SHALL hold nothing from "Banned patterns". (SPEC.md: Tool page anatomy, 7; SEO, Every tool page; What we are building, rule 4)

#### Scenario: The page text is read

- **WHEN** the text below the tool is read
- **THEN** it says, in plain words: that pictures come out in page order, JPGs with the same picture data and other pictures as PNG without loss; that drawn shapes and text are not pictures and PDF to JPG makes a picture of each whole page; the kinds not copied out (JPEG 2000, JBIG2, CMYK stored without loss, spot colours, Lab, damaged pictures, very large pictures, small pictures written inside a page's drawing, pictures inside comments, stamps, form fields, patterns and fonts), its last item pictures stored in other unusual ways; that see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides; that a picture comes out whole, at its stored size and possibly sideways, including parts outside a crop, under a box or a redaction mark not yet applied, or in a hidden layer; that where a page's drawing cannot be read every picture it lists comes out; that camera details inside JPGs are left out; that the tool copies pictures even from a file set to forbid copying, and only pictures one is allowed to copy should be copied; and that the file is not uploaded
- **AND** it has no exclamation mark and no banned word

### Requirement: Choosing one file

The page SHALL take one PDF from the picker, a drop or paste; a second file SHALL replace the first, and a file that is not a PDF SHALL be refused with a sentence naming it. Once read, the file SHALL be listed as one row with a thumbnail of its first page, its page count and its size. (SPEC.md: Tool page anatomy, 3 and 4)

#### Scenario: A file is chosen

- **WHEN** a visitor chooses `report.pdf` of 3 pages
- **THEN** it is listed as one row with "3 pages" and its size, and the main button is shown

#### Scenario: Not a PDF

- **WHEN** a visitor chooses `photo.jpg`
- **THEN** the page says it is not a PDF and the main button is not shown

### Requirement: The pictures the pages draw

The job SHALL copy out each picture object a page draws, found by reading the page's drawing instructions and the drawing of every form it draws, each object once, in page order and, within a page, in the order first drawn. Masks, stored page thumbnails, inline pictures, and pictures inside comments, stamps, form fields, patterns and Type 3 fonts SHALL NOT be copied out. (CLAUDE.md: owner decision B4, 1 Dec 2026)

#### Scenario: One picture on many pages

- **WHEN** a file whose 5,000 pages each draw the same picture object is extracted
- **THEN** one picture comes out

#### Scenario: A picture inside a form

- **WHEN** a page draws a form that draws a picture
- **THEN** that picture comes out, at that page's place in the order

#### Scenario: A picture a page lists but never draws

- **WHEN** a page whose drawing can be read lists a picture in its resources that it never draws
- **THEN** that picture does not come out

#### Scenario: Masks

- **WHEN** `compress-kinds.pdf` is extracted
- **THEN** its two soft masks do not come out as pictures of their own, and its seven drawn pictures come out in page order

### Requirement: Drawing that cannot be read

Where a page's or a form's drawing cannot be read with certainty (the reader is in doubt, cannot decode it or finds it too large, a drawn name is not in its resources, or forms nest deeper than 32), every picture that page or form lists in its resources SHALL be copied out instead, and the page text, a result note and the Privacy page SHALL say a picture a page lists but may not show can come out this way. (CLAUDE.md: owner decision B4; owner question N14)

#### Scenario: A page whose drawing is in doubt

- **WHEN** a page's drawing holds an operator the reader does not know, and its resources list two pictures
- **THEN** both pictures come out, and result note 2 says pictures a page lists can come out where its drawing could not be read

### Requirement: JPG pictures come out with the same picture data

A JPG picture SHALL come out as a `.jpg` holding the same picture data byte for byte, with only the parts needed to draw it: no camera details, places, comments, thumbnails, colour profile, second picture or trailing data. A JPG that does not match the PDF's description, that the tool cannot read, of more than 1,000 scans, or CMYK read differently by viewers than by the PDF, SHALL be left out. (CLAUDE.md: owner decision B3; owner questions N13 and N15)

#### Scenario: A JPG with camera details

- **WHEN** `compress-scans.pdf` is extracted
- **THEN** its two JPG pictures decode to exactly the pixels of the stored ones, and neither holds a `SECRET-` marker, its camera maker or model, or its GPS place

#### Scenario: A JPG carrying every kind of detail

- **WHEN** the JPG made from `pictures/details.jpg` in `extract-kinds.pdf` (XMP, extended XMP, IPTC, a comment, APP11 and APP15, a JFIF and JFXX thumbnail, MPF, a second photo after its end and `SECRET-TRAILING-BYTES`) and the one carrying a colour profile are extracted
- **THEN** each output holds only SOI, DQT, DHT, DAC, DRI, SOF0 to SOF2, SOS with its data and restart markers, an APP14 segment of exactly 14 bytes and EOI, and no `SECRET-` marker or colour profile

#### Scenario: A JPG that does not match its description

- **WHEN** `compress-jpeg-mismatch.pdf` is extracted
- **THEN** neither of its JPGs comes out, and the page says no pictures could be copied out

### Requirement: Other pictures come out as PNG without loss

A picture stored without loss, at 1, 2, 4, 8 or 16 bits, in grey, RGB or a palette of either, SHALL come out as a `.png` holding exactly its samples at its own bit depth. Black-and-white fax scans and image masks SHALL come out as one-bit PNGs, black where the page paints. A decode setting that inverts a picture SHALL be applied; any other SHALL leave it out. (CLAUDE.md: owner questions N10 and N12)

#### Scenario: A screenshot stored without loss

- **WHEN** `compress-lossless.pdf` is extracted
- **THEN** one PNG of 2560 by 1440 comes out whose pixels are exactly the stored samples

#### Scenario: A lossless scan with PNG-style rows

- **WHEN** the third picture of `compress-scans.pdf`, stored with a PNG predictor, is extracted
- **THEN** it comes out as a PNG of 2480 by 3508 whose pixels are exactly the stored samples

#### Scenario: A fax scan

- **WHEN** the Group 4 picture in `compress-kinds.pdf` is extracted
- **THEN** it comes out as a one-bit PNG of 800 by 600 that matches, pixel for pixel, the picture as PDF.js draws it

#### Scenario: A palette picture

- **WHEN** a 4-bit palette picture whose palette holds fewer than 16 colours is extracted
- **THEN** its PNG palette holds 16 entries, the last colour repeated, and every pixel shows the colour the PDF shows

#### Scenario: A palette whose colour table is written as text

- **WHEN** a palette picture's colour table is a string the file's reader gives as text, such as `<FEFF004100420043>`
- **THEN** the picture is left out as stored in an unusual way, never given with colours read from the text

### Requirement: Kinds not copied out are said so

JPEG 2000, JBIG2, CMYK stored without loss, spot colours, Lab, damaged pictures, very large pictures, small pictures written inside a page's drawing, and pictures stored in other unusual ways SHALL be left out and named in the text below the tool, and a result note SHALL say some kinds are not copied out and the list is below the tool. The page SHALL never claim every picture was copied out. (CLAUDE.md: owner decisions B2 and B5)

#### Scenario: A JPEG 2000 picture

- **WHEN** `images.pdf`, whose only picture is JPEG 2000, is extracted
- **THEN** no file is made, and the no-pictures heading and advice are shown

#### Scenario: A picture whose data is damaged

- **WHEN** a picture's stored data unpacks to more than its description says (`compress-flate-bomb.pdf`)
- **THEN** that picture is left out, unpacking stops at the described size, and the job goes on with the rest

#### Scenario: The note and the page agree

- **WHEN** result note 3 and the text below the tool are read
- **THEN** the note says some kinds of pictures are not copied out and the list is below the tool, the text names JPEG 2000, JBIG2, CMYK stored without loss, spot colours, Lab, damaged pictures, very large pictures and small pictures written inside a page's drawing, and neither says every picture was copied out

### Requirement: Very large pictures are left out

A picture over 100 million pixels in total, or over 65,535 pixels on a side, SHALL be left out before any of its data is read, and named among very large pictures. (CLAUDE.md: owner decision B5, 1 Dec 2026; WebP and TIFF to PDF limits, 30 Nov 2026)

#### Scenario: A picture over 100 million pixels

- **WHEN** a file holds a picture of 12,000 by 9,000 pixels and a small one
- **THEN** only the small one comes out

#### Scenario: A fax picture at the side limit

- **WHEN** a fax picture 65,535 pixels wide and one 65,536 pixels wide are extracted
- **THEN** the first is decoded with working memory the size of its rows, and the second is left out unread

### Requirement: Transparency is not kept

A picture with a soft mask or a mask SHALL come out as stored, without its mask, and the page SHALL say see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides. Masks SHALL NOT come out as pictures of their own. (CLAUDE.md: owner decision B1)

#### Scenario: A picture with a soft mask

- **WHEN** the picture with a soft mask in `compress-kinds.pdf` is extracted
- **THEN** it comes out as an RGB PNG of its stored samples with no transparency, and result note 4 is shown

#### Scenario: Masked-out pixels hold a marker

- **WHEN** a picture in `extract-kinds.pdf` whose soft mask hides a corner holding the text `SECRET-MASKED` is extracted
- **THEN** the PNG holds that corner's stored pixels, so the marker is visible in it

### Requirement: Pictures come out whole and unturned

Each picture SHALL come out at its stored size, whole and not turned, whatever part of it a page shows, covers, turns, flips, scales or keeps in a hidden layer. The PDF itself SHALL NOT be changed. (CLAUDE.md: owner question N5)

#### Scenario: A picture a page shows only part of

- **WHEN** a page in `extract-kinds.pdf` shows only a corner of a picture, the rest cut off by its crop box or covered by a white box
- **THEN** the whole picture comes out

#### Scenario: A picture under a redaction mark not yet applied

- **WHEN** a page in `extract-kinds.pdf` has a redaction mark, not yet applied, over a picture
- **THEN** the whole picture comes out, and result note 2 and the page text name redaction marks not yet applied

### Requirement: The result

One picture SHALL give that file alone (`report.jpg` or `report.png`); several SHALL give `report.zip`, numbered in order, padded to the width of the total. The result SHALL show the name, the size, the files in a zip, Download, "Start again" and four fixed notes. Nothing SHALL download on its own. (SPEC.md: Tool page anatomy, 6; Details that apply everywhere)

#### Scenario: Several pictures

- **WHEN** `compress-scans.pdf` is extracted
- **THEN** the result is `compress-scans.zip` holding `compress-scans-picture-1.jpg`, `compress-scans-picture-2.jpg` and `compress-scans-picture-3.png`, in page order, with "3 files" and its size, under the heading "Your download is ready"

#### Scenario: Twelve pictures

- **WHEN** a file of twelve pictures is extracted
- **THEN** the zip holds `report-picture-01` to `report-picture-12`, each `.jpg` or `.png` by what it holds

#### Scenario: One picture

- **WHEN** `compress-lossless.pdf` is extracted
- **THEN** the result is `compress-lossless.png`, downloaded as a PNG

### Requirement: No pictures found

A file with no pictures this tool can copy out SHALL give no file, with the heading "No pictures could be copied out of this file." and the advice "Text and drawn shapes are not pictures, and some kinds of picture cannot be copied out (listed below). PDF to JPG can make a picture of each whole page.", with "Start again". (CLAUDE.md: owner question N8)

#### Scenario: A file of text

- **WHEN** `text.pdf` is extracted
- **THEN** no file is made, and that heading and advice are shown

### Requirement: Progress and cancel

While the job runs the page SHALL show "Reading the file", then "Picture 3 of 12", with a Cancel button. Cancel SHALL stop the work and return to the file. The page MUST stay responsive. (SPEC.md: States every tool handles; Rules for the code, 3)

#### Scenario: A job is running

- **WHEN** a file of 25 scans is extracted
- **THEN** the page shows which picture of 25 is being copied, a bar that never goes back, and Cancel, and no task of the page's own code blocks for more than 100 ms

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel before the result is made
- **THEN** the work stops and the file is listed as before

### Requirement: A file that needs a password

A protected file SHALL show the password field with the note that the password stays in the browser; a wrong password SHALL say so; the pictures SHALL be read with the right password. A file with restrictions but no opening password SHALL be read without asking, and its restrictions SHALL NOT stop the job. (SPEC.md: States every tool handles; CLAUDE.md: owner question N9)

#### Scenario: A protected file

- **WHEN** `compress-password.pdf` is extracted with its password
- **THEN** its one JPG picture comes out

#### Scenario: Restrictions only

- **WHEN** `restricted.pdf` is chosen
- **THEN** no password is asked for

### Requirement: A damaged file

A file that cannot be read SHALL be shown as damaged, naming it, with "Choose another file" and the link to Repair PDF that every PDF tool shows. (SPEC.md: States every tool handles; CLAUDE.md: Owner decisions, 28 Nov 2026)

#### Scenario: A damaged file is chosen

- **WHEN** `damaged-xref.pdf` is chosen
- **THEN** the page says it is damaged and cannot be read, and links to Repair PDF

### Requirement: A job that fails

When reading fails, the engine cannot be fetched or memory runs out, the page SHALL say what happened in one sentence and one thing to try, keeping the file. (SPEC.md: States every tool handles)

#### Scenario: Out of memory

- **WHEN** the engine runs out of memory
- **THEN** the page says the browser ran out of memory and what to try

### Requirement: Work and memory are bounded against hostile files

Before reading picture data, the job SHALL check the described work, with a cost for every row, against the shared work budget, and the count against one zip. Drawing SHALL be read within caps; data SHALL be unpacked with a cap at the described size and never held whole; what is given SHALL stop at 256 MiB; each stream and object SHALL be read once. Past a limit the job SHALL stop with one sentence. (SPEC.md: Privacy, limits and security; CLAUDE.md: owner question N7)

#### Scenario: A small file that unpacks to huge pictures

- **WHEN** a small file holds pictures whose descriptions add up to more than the work budget
- **THEN** the job stops before any picture data is read, saying "This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts.", and the tab keeps working

#### Scenario: A tall picture of tiny rows

- **WHEN** a fax picture with no data is 1 pixel wide and 65,535 rows tall, many times over
- **THEN** each row is charged its fixed cost in the plan, and the white rows after the data ends are made once

#### Scenario: Pictures past 256 MiB

- **WHEN** the pictures given would pass 256 MiB
- **THEN** the job stops saying "This file has too much in it to copy its pictures out, more than the 256 MB this tool makes at once. Use Split PDF first, then extract images from the parts.", and nothing is downloaded; a PNG that would pass what is left stops while it is being packed, never made whole first

#### Scenario: More pictures than one zip holds

- **WHEN** a file draws more than 65,535 pictures
- **THEN** the job stops before any picture data is read, saying it would make more than 65,535 files, more than one zip can hold, with "Split the file first, then extract images from the parts."

#### Scenario: Shared resources on many pages

- **WHEN** 20,000 pages, each with its own resources pointing at one shared list of a thousand forms and pictures, are extracted
- **THEN** each list, stream and object is read once, and the work grows linearly with the file

#### Scenario: One drawing read with many resources

- **WHEN** many pages, each with its own resources, draw forms that have no resources of their own and draw each other across several rounds
- **THEN** each (drawing, resources) pair is charged the drawing's decoded bytes again plus a fixed cost, even where one decode serves several pairs, and once a million pairs are read the rest are found from their resource lists, so the job either finishes or stops with the work sentence, within the work budget

#### Scenario: One drawing of many names read with many resources

- **WHEN** 40 drawings of 20,000 names each are read with 100 different lists of those pictures (4,000 pairs)
- **THEN** each pair is charged for every name it resolves before it keeps any, all pairs together keep at most four million names, and a pair that would pass that is found from its resource list, so the scan finishes in seconds with memory bounded, or stops with the work sentence

#### Scenario: A stored check that fails late

- **WHEN** a picture's PNG-style stored data passes every check but its last four bytes
- **THEN** it is unpacked again straight into new rows, no piece of the first pass is kept, and memory stays the size of its rows

### Requirement: Large files

A file over 100 MB, or over 20,000 pages, SHALL show the notice the other tools show, and the job SHALL still run. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 13 Nov 2026)

#### Scenario: The file passes 100 MB

- **WHEN** a 106 MB file of scans is listed
- **THEN** the notice is shown, the main button works, and its 25 JPGs come out

### Requirement: Nothing is uploaded

No request that leaves the page SHALL carry the file's contents, its name, its password or any picture from it, and no picture SHALL gain details the file did not hold. After a pick, and after the main button, the page SHALL fetch only the site's own files the tool needs, the same for every file apart from the named qpdf instance count, which the Privacy page explains. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026; owner question N11)

#### Scenario: The no-upload test

- **WHEN** the no-upload test extracts `compress-scans.pdf` under a telling name, `extract-kinds.pdf`, and `compress-password.pdf` with its password, and downloads each result
- **THEN** every request is to the site's own files on an exact list taken from the build, and no request, header, console line, page title or address holds the file name, its stem, the password or any `SECRET-` marker
- **AND** every downloaded PNG holds only `IHDR`, `PLTE`, `IDAT` and `IEND`, and every downloaded JPG only the allowed markers

#### Scenario: The same requests for every file

- **WHEN** the uniform-requests test picks `text.pdf`, `damaged-xref.pdf`, `password.pdf`, `not-a-pdf.pdf` and `multilingual.pdf`, and runs jobs that give files (`compress-scans.pdf`, `extract-kinds.pdf`) and that give no file (`text.pdf`, `images.pdf`)
- **THEN** the same site files are requested after each pick, and after each main button, apart from the named count of qpdf instances

### Requirement: Keyboard and screen reader use

Every part of the tool SHALL work with a keyboard alone and with a screen reader: the picker, the password field, the main button, Cancel, Download and Start again; progress, the result and the no-pictures sentence are announced. (SPEC.md: Definition of done)

#### Scenario: The job is done by keyboard

- **WHEN** a visitor uses only Tab, Enter and Space
- **THEN** they can choose a file, extract its pictures and download them

#### Scenario: No pictures, with a screen reader

- **WHEN** a screen reader user extracts `text.pdf`
- **THEN** the no-pictures heading and advice are announced and focus moves to the heading

### Requirement: PNG packing is counted

Extract images SHALL charge the bytes its PNG writer packs, at level 1, against its work budget, so a file past it stops or is refused with the existing words. (SPEC.md: Definition of done; CLAUDE.md entry 69)

#### Scenario: Pictures that pack slowly

- **WHEN** a file of many pictures of two-valued rows, at the full work budget, is extracted
- **THEN** the job ends, or stops, within 30 s in Node, or within the bound recorded in the change's record

#### Scenario: Ordinary scans

- **WHEN** the 106 MB scans file is extracted
- **THEN** every picture extracted on `main` is extracted
