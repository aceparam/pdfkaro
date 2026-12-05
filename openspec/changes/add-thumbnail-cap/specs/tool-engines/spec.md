## ADDED Requirements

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
