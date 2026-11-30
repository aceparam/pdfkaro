## Purpose

Extract images, at `/extract-images-from-pdf`: the visitor picks one PDF and gets the pictures stored inside it, each once, as JPG or PNG files without loss or redrawing, with the kinds the tool cannot copy out named, no file when there are none, and work and memory bounded against hostile files.

## ADDED Requirements

### Requirement: One page, its own words

The tool SHALL be served at `/extract-images-from-pdf` from one registry entry in "Convert from PDF", after PDF to text, with its own title tag, meta description, heading and sentence, the sentence ending "Files stay on your device.", and no option on the page. (SPEC.md: Tool catalogue; Tool page anatomy, 1, 2 and 5; SEO, Every tool page)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/extract-images-from-pdf`
- **THEN** the title tag is "Extract images from a PDF in your browser - PDFkaro", the meta description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded.", the heading "Extract images from a PDF", the sentence "Save the pictures inside a PDF as JPG and PNG files. Files stay on your device.", and the main button, once a file is listed, "Extract images and download"

#### Scenario: The home page lists it

- **WHEN** the home page is built
- **THEN** "Extract images" is listed under "Convert from PDF" after "PDF to text", linking to `/extract-images-from-pdf`

### Requirement: The text below the tool

The text below the tool SHALL be 250 to 500 words, marked as a draft for the owner, with how-to steps and real questions. It SHALL say plainly what comes out and how, what is left out and what a picture may reveal, and that the file is not uploaded, and SHALL hold nothing from "Banned patterns". (SPEC.md: Tool page anatomy, 7; SEO, Every tool page; What we are building, rule 4)

#### Scenario: The page text is read

- **WHEN** the text below the tool is read
- **THEN** it says, in plain words: that JPG pictures come out as JPGs looking exactly as stored, and other pictures as PNGs without loss; that drawn shapes and text are not pictures, and PDF to JPG makes a picture of a whole page; that JPEG 2000, JBIG2, CMYK pictures stored without loss, spot colours, Lab, small pictures written inside a page's drawing, and pictures inside comments, stamps, form fields, patterns and fonts are left out; that see-through parts may show as black; that a picture comes out whole, at its own size and turn, even where a page shows only part of it, covers it or keeps it in a hidden layer; that camera details and places stored inside a JPG are left out; that the tool copies pictures even from a file set to forbid copying, and only pictures one is allowed to copy should be copied; and that the file is not uploaded
- **AND** it has no exclamation mark and no banned word

### Requirement: Choosing one file

The page SHALL take one PDF from the picker, a drop or paste; a second file SHALL replace the first, and a file that is not a PDF SHALL be refused with a sentence naming it. Once read, the file SHALL be listed as one row with a thumbnail of its first page, its page count and its size. (SPEC.md: Tool page anatomy, 3 and 4)

#### Scenario: A file is chosen

- **WHEN** a visitor chooses `report.pdf` of 3 pages
- **THEN** it is listed as one row with "3 pages" and its size, and the main button is shown

#### Scenario: Not a PDF

- **WHEN** a visitor chooses `photo.jpg`
- **THEN** the page says it is not a PDF and the main button is not shown

### Requirement: Which pictures are copied out

The job SHALL copy out each picture object that a page draws through its resources or the forms it draws, each object once, in the order of the first page that reaches it and, within a page, by the name the page gives it. Pictures no page reaches, masks, stored page thumbnails, and pictures inside comments, stamps, form fields, patterns and Type 3 fonts SHALL NOT be copied out. (SPEC.md: Tool catalogue; CLAUDE.md: owner question B4, default a)

#### Scenario: One picture on many pages

- **WHEN** a file whose 5,000 pages each show the same picture object is extracted
- **THEN** one picture comes out

#### Scenario: A picture inside a form

- **WHEN** a page draws a form that draws a picture
- **THEN** that picture comes out, counted at that page

#### Scenario: Masks and left-overs

- **WHEN** `compress-kinds.pdf` is extracted
- **THEN** its two soft masks do not come out as pictures of their own, and its seven drawn pictures that this tool can write come out in page order

### Requirement: JPG pictures come out as stored

A picture stored as a JPG SHALL come out as a `.jpg` whose coded picture data is byte for byte the stored data, so it looks exactly as stored, with camera details, places, comments, thumbnails and colour profiles stored inside it left out. A JPG that does not match the PDF's description of it, that this tool cannot read, or that is CMYK read differently by picture viewers than by the PDF, SHALL be left out. (SPEC.md: Tool page anatomy, 6; CLAUDE.md: owner questions B3, default a, and N13)

#### Scenario: A JPG with camera details

- **WHEN** `compress-scans.pdf` is extracted
- **THEN** its two JPG pictures come out as JPGs that decode to exactly the pixels of the stored ones, and neither holds any of the file's `SECRET-` markers, its camera maker or model, or its GPS place

#### Scenario: A JPG that does not match its description

- **WHEN** `compress-jpeg-mismatch.pdf` is extracted
- **THEN** neither of its JPGs comes out, and the page says no pictures were found

### Requirement: Other pictures come out as PNG without loss

A picture stored without loss, at 1, 2, 4, 8 or 16 bits, in grey, RGB or a palette of either, SHALL come out as a `.png` holding exactly its samples at its own bit depth. Black-and-white fax scans and image masks SHALL come out as one-bit PNGs, black where the page paints. A decode setting that inverts a picture SHALL be applied; any other SHALL leave the picture out. (SPEC.md: Tool page anatomy, 6; CLAUDE.md: owner questions N10 and N12)

#### Scenario: A screenshot stored without loss

- **WHEN** `compress-lossless.pdf` is extracted
- **THEN** one PNG of 2560 by 1440 comes out whose pixels are exactly the stored samples

#### Scenario: A lossless scan with PNG-style rows

- **WHEN** the third picture of `compress-scans.pdf`, stored with a PNG predictor, is extracted
- **THEN** it comes out as a PNG of 2480 by 3508 whose pixels are exactly the stored samples

#### Scenario: A fax scan

- **WHEN** the Group 4 picture in `compress-kinds.pdf` is extracted
- **THEN** it comes out as a one-bit PNG of 800 by 600 that matches, pixel for pixel, the picture as PDF.js draws it

### Requirement: Pictures the tool cannot copy out are said so

Pictures stored as JPEG 2000 or JBIG2, in CMYK without loss, in spot colours or Lab, with damaged data, or written inside a page's drawing SHALL be left out, and the page SHALL name these kinds in the text below the tool and in a fixed result note. It SHALL never claim that every picture was copied out. A file whose only pictures are left out SHALL give no file. (SPEC.md: What we are building, rule 4; CLAUDE.md: owner question B2, default a)

#### Scenario: A JPEG 2000 picture

- **WHEN** `images.pdf`, whose only picture is JPEG 2000, is extracted
- **THEN** no file is made and the page says no pictures were found, with advice naming the kinds left out

#### Scenario: A picture whose data is damaged

- **WHEN** a picture's stored data unpacks to more, or less, than its description says (`compress-flate-bomb.pdf`)
- **THEN** that picture is left out, the unpacking stops at the described size, and the job goes on with the rest

### Requirement: Transparency is not kept

A picture with a soft mask or a mask SHALL come out as stored, without its mask, and the page SHALL say that see-through parts may show in another colour, often black. Masks SHALL NOT come out as pictures of their own. (CLAUDE.md: owner question B1, default a)

#### Scenario: A picture with a soft mask

- **WHEN** the picture with a soft mask in `compress-kinds.pdf` is extracted
- **THEN** it comes out as an RGB PNG of its stored samples with no transparency, and a result note says transparent parts are not kept

### Requirement: Pictures come out whole and unturned

Each picture SHALL come out at its own stored size, whole and not turned, whatever part of it a page shows, covers, turns, flips, scales or keeps in a hidden layer. The PDF itself SHALL NOT be changed. (CLAUDE.md: owner question N5)

#### Scenario: A picture a page shows only part of

- **WHEN** a page shows only a corner of a picture, the rest cut off by its crop box or covered by a white box
- **THEN** the whole picture comes out, and the page text says a picture comes out whole even where a page hides part of it

### Requirement: The result

One picture SHALL give that file alone (`report.jpg` or `report.png`); several SHALL give one zip, `report.zip`, of `report-picture-01.jpg`, `report-picture-02.png` and so on, in order. The result SHALL show the name, the size, the files in a zip, Download, "Start again" and fixed notes on how pictures were copied and what is left out. Nothing SHALL download on its own. (SPEC.md: Tool page anatomy, 6; Details that apply everywhere)

#### Scenario: Several pictures

- **WHEN** `compress-scans.pdf` is extracted
- **THEN** the result is `compress-scans.zip` holding `compress-scans-picture-1.jpg`, `compress-scans-picture-2.jpg` and `compress-scans-picture-3.png`, in page order, with "3 files" and its size

#### Scenario: One picture

- **WHEN** `compress-lossless.pdf` is extracted
- **THEN** the result is `compress-lossless.png`, downloaded as a PNG

### Requirement: No pictures found

A file with no pictures this tool can copy out SHALL give no file, with the heading "No pictures were found in this file." and advice that drawn shapes and text are not pictures and that some kinds of pictures are left out, with "Start again". (SPEC.md: What we are building, rule 4; CLAUDE.md: owner question N8)

#### Scenario: A file of text

- **WHEN** `text.pdf` is extracted
- **THEN** no file is made, the heading says no pictures were found, and the advice is shown

### Requirement: Progress and cancel

While the job runs the page SHALL show "Reading the file", then "Picture 3 of 12", with a Cancel button. Cancel SHALL stop the work and return to the file. The page MUST stay responsive. (SPEC.md: States every tool handles; Rules for the code, 3)

#### Scenario: A job is running

- **WHEN** a file of 25 scans is extracted
- **THEN** the page shows which picture of 25 is being copied, a bar that never goes back, and Cancel, and no task of the page's own code blocks for more than 100 ms

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel before the result is made
- **THEN** the work stops and the file is listed as before

### Requirement: A file that needs a password

A protected file SHALL show the password field with the note that the password stays in the browser; a wrong password SHALL say so; the pictures SHALL be read with the right password. A file with restrictions but no opening password SHALL be read without asking for one, and its restrictions SHALL NOT stop the job. (SPEC.md: States every tool handles; CLAUDE.md: owner question N9)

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

Before reading picture data, the job SHALL check the pictures' described work against the shared work budget and their count against one zip. Data SHALL be unpacked with a cap at the described size and never held whole; what is given SHALL stop at 1 GiB; the walk SHALL read each dictionary and object once. Past any limit the job SHALL stop with one sentence and one thing to try. (SPEC.md: Privacy, limits and security; CLAUDE.md: owner question N7)

#### Scenario: A small file that unpacks to a huge picture

- **WHEN** a small file holds pictures whose descriptions add up to more than the work budget
- **THEN** the job stops before any picture data is read, saying "This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts.", and the tab keeps working

#### Scenario: Pictures past 1 GiB

- **WHEN** the pictures given would pass 1 GiB
- **THEN** the job stops with the same sentence, and nothing is downloaded

#### Scenario: More pictures than one zip holds

- **WHEN** a file lists more than 65,535 pictures
- **THEN** the job stops before any picture data is read, saying it would make more than 65,535 files, more than one zip can hold, with "Split the file first, then extract images from the parts."

#### Scenario: Shared resources on many pages

- **WHEN** a file of 20,000 pages, each with its own resources dictionary pointing at one shared list of a thousand forms and pictures, is extracted
- **THEN** each list and each object is read once, and the walk takes time linear in the file

### Requirement: Large files

A file over 100 MB, or over 20,000 pages, SHALL show the notice the other tools show, and the job SHALL still run. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 13 Nov 2026)

#### Scenario: The file passes 100 MB

- **WHEN** a 106 MB file of scans is listed
- **THEN** the notice is shown, the main button works, and its 25 JPGs come out

### Requirement: Nothing is uploaded

No request that leaves the page SHALL carry the file's contents, its name, its password or any picture from it, and no picture SHALL gain details the file did not hold. After a pick, and after the main button, the page SHALL fetch only the site's own files the tool needs, the same for every file. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload test

- **WHEN** the no-upload test extracts `compress-scans.pdf` under a telling name, and `compress-password.pdf` with its password, and downloads each result
- **THEN** each download holds the expected pictures, every request is to the site's own files on an exact list taken from the build (qpdf at the pick and in the job, PDF.js, its worker and data at the pick, `fflate` and the engine in the job, no pdf-lib), and no request, header, console line, page title or address holds the file name, its stem, the password, or any `SECRET-` marker from the file
- **AND** no PNG written holds any chunk but `IHDR`, `PLTE`, `IDAT` and `IEND`, and no JPG written holds an EXIF, XMP, comment or colour profile segment

#### Scenario: The same requests for every file

- **WHEN** the uniform-requests test picks `text.pdf`, `damaged-xref.pdf`, `password.pdf`, `not-a-pdf.pdf` and `multilingual.pdf` on `/extract-images-from-pdf`, and runs jobs that give a file (`compress-scans.pdf`) and that give no file (`text.pdf`, `images.pdf`)
- **THEN** the same site files are requested after each pick, and after each main button, apart from the named count of qpdf instances in a job

### Requirement: Keyboard and screen reader use

Every part of the tool SHALL work with a keyboard alone and with a screen reader: the picker, the password field, the main button, Cancel, Download and Start again; progress, the result and the no-pictures sentence are announced. (SPEC.md: Definition of done)

#### Scenario: The job is done by keyboard

- **WHEN** a visitor uses only Tab, Enter and Space
- **THEN** they can choose a file, extract its pictures and download them

#### Scenario: No pictures, with a screen reader

- **WHEN** a screen reader user extracts `text.pdf`
- **THEN** the no-pictures heading and advice are announced and focus moves to the heading
