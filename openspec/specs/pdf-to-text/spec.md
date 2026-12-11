# pdf-to-text Specification

## Purpose
PDF to text, at `/pdf-to-text`: the visitor picks one PDF and gets the text of every page, in order, as one plain UTF-8 text file read by PDF.js in the browser, with missing letters marked, no file when there is no text, and memory bounded against hostile files.

## Requirements

### Requirement: One page, its own words

The tool SHALL be served at `/pdf-to-text` from one registry entry in "Convert from PDF", after PDF to JPG and PDF to PNG, with its own title tag, meta description, heading and sentence, the sentence ending "Your file stays on your device.", and no option on the page. (SPEC.md: Tool catalogue; Tool page anatomy, 1, 2 and 5; SEO, Every tool page)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/pdf-to-text`
- **THEN** the title tag is "Convert PDF to text in your browser - PDFkaro", the meta description "Copy the text of a PDF into a plain text file. The file stays on your device and is not uploaded.", the heading "Convert PDF to text", the sentence "Copy the text of a PDF into a plain text file. Your file stays on your device.", and the main button, once a file is listed, "Convert to text and download"

#### Scenario: The home page lists it

- **WHEN** the home page is built
- **THEN** "PDF to text" is listed under "Convert from PDF" after "PDF to PNG", linking to `/pdf-to-text`

### Requirement: The text below the tool

The text below the tool SHALL be 250 to 500 words, marked as a draft for the owner, with how-to steps and real questions. It SHALL say plainly what the tool copies out, what it leaves out and what may come out wrong, and that the file is not uploaded, and SHALL hold nothing from "Banned patterns". (SPEC.md: Tool page anatomy, 7; SEO, Every tool page; What we are building, rule 4)

#### Scenario: The page text is read

- **WHEN** the text below the tool is read
- **THEN** it says, in plain words: that a scan has no text to copy; that columns and tables come out in the order the file stores them; that hidden text, white text, text under a black box, text under redaction marks not yet applied and text in hidden layers are copied out too, and that text placed outside the part of a page that shows, such as text an earlier crop hid, is usually left out, though accent and vowel marks and letters at or across the edge can still come out, so a crop does not remove text; that form fields and comments are not included; that letters in Hindi, Telugu, Arabic and other scripts with joined letters may come out missing or out of order; that Chinese, Japanese or Korean text in some files cannot be read; that the tool copies text even from a file set to forbid copying, and only text one is allowed to copy should be copied; and that the file is not uploaded
- **AND** it has no exclamation mark and no banned word

### Requirement: Choosing one file

The page SHALL take one PDF from the picker, a drop or paste; a second file SHALL replace the first, and a file that is not a PDF SHALL be refused with a sentence naming it. Once read, the file SHALL be listed as one row with a thumbnail of its first page, its page count and its size. (SPEC.md: Tool page anatomy, 3 and 4)

#### Scenario: A file is chosen

- **WHEN** a visitor chooses `report.pdf` of 3 pages
- **THEN** it is listed as one row with "3 pages" and its size, and the main button is shown

#### Scenario: Not a PDF

- **WHEN** a visitor chooses `not-a-pdf.pdf`
- **THEN** it is not listed, and the page says it is not a PDF

### Requirement: The text of every page, in order

Pressing the main button SHALL read the text of every page, in page order, as PDF.js reads it from the page's drawing, using the owner's fixed helper data with no character maps. Within a page the text SHALL follow the order the file stores it, broken into lines where PDF.js ends a line, with no columns or tables rearranged. The PDF itself SHALL not be changed. (SPEC.md: Tool catalogue; Architecture and tech stack, PDF.js for text extraction; CLAUDE.md: Owner decisions, 11 Nov 2026)

#### Scenario: An ordinary text document

- **WHEN** `text.pdf` is converted
- **THEN** the file holds each page's heading and its lines, in order, word for word, one line of the PDF to one line of text

#### Scenario: Chinese in an embedded font

- **WHEN** `multilingual.pdf` is converted
- **THEN** page 4's heading and lines are word for word as in `multilingual-text.json`, and page 5's English labels are word for word

#### Scenario: Turned pages

- **WHEN** `mixed.pdf` is converted
- **THEN** each page's label is given on its own page, whatever the page's turn or size

### Requirement: Right-to-left lines and Arabic letters

A line whose letters are mostly written right to left SHALL be given in reading order, from the position of its pieces. Arabic letters stored as presentation forms SHALL be given as plain letters. Other lines SHALL keep the order PDF.js gives. (SPEC.md: Tool catalogue; What we are building, rule 4)

#### Scenario: A right-to-left line

- **WHEN** a line of Arabic is converted
- **THEN** its pieces are given from the rightmost to the leftmost, and no letter in the Arabic presentation-form ranges is left in the file

#### Scenario: A left-to-right line

- **WHEN** a line of English, Hindi or Chinese is converted
- **THEN** its pieces keep the order PDF.js gives

### Requirement: The text file

The result SHALL be one text file named after the PDF (`report.txt`), in UTF-8 with no byte order mark, each line ending in LF. The result SHALL show the name and the size, a Download button, "Start again" and fixed notes, and nothing SHALL download until the visitor presses Download. (SPEC.md: Tool page anatomy, 6; Details that apply everywhere)

#### Scenario: A 3-page file

- **WHEN** a 3-page `report.pdf` is converted
- **THEN** the result is `report.txt` with its size, and no download has started

#### Scenario: The file's bytes

- **WHEN** the text file is downloaded
- **THEN** its type is plain text in UTF-8, it decodes as UTF-8 with no error, it does not start with a byte order mark, and it holds no CR

#### Scenario: The result notes

- **WHEN** the result is shown
- **THEN** its notes say that the PDF was not changed, that a page which is a scan or a picture has no text to copy, that letters in scripts with joined letters may be missing (each shown as the replacement mark �) or out of order, so the text should be checked before use, and what a "Some text on page N may be missing" line means

### Requirement: How the text file is laid out

Each page SHALL start with a line `--- Page N ---`, with an empty line before it except on the first page, and a page with no text SHALL keep its line. Spaces at the end of a line SHALL be dropped, and no more than one empty line SHALL follow another. (SPEC.md: Details that apply everywhere)

#### Scenario: Page lines

- **WHEN** a 3-page file is converted
- **THEN** the file starts with `--- Page 1 ---` and holds `--- Page 2 ---` and `--- Page 3 ---` in order, each after an empty line

#### Scenario: A page with no text

- **WHEN** a file whose second page is a scan is converted
- **THEN** `--- Page 2 ---` is followed directly by the empty line and `--- Page 3 ---`

### Requirement: Letters the tool cannot name are marked

A letter PDF.js gives as U+0000, and every other control character (C0, DEL and C1) except a tab and the line ends the tool writes, SHALL be written as U+FFFD, so a missing letter shows in the text instead of vanishing. Text with an unpaired surrogate SHALL be written with U+FFFD in its place. (SPEC.md: What we are building, rule 4, Honest about limits)

#### Scenario: Hindi shaped by its program

- **WHEN** `multilingual.pdf` is converted
- **THEN** page 1 holds Hindi text in which each letter PDF.js could not name is U+FFFD, and the file holds no U+0000 and no other control character but LF and tab

#### Scenario: DEL and C1 characters

- **WHEN** a piece holds U+007F or U+0085
- **THEN** each is written as U+FFFD

### Requirement: Which text is included

The file SHALL hold all the text PDF.js reads in each page's drawing: text drawn invisibly, white text, text covered by a shape, text clipped away, text under redaction marks not yet applied and text in hidden layers included. Text held only in form fields, comments or other annotations SHALL not be included. (SPEC.md: Tool catalogue; What we are building, rule 4)

#### Scenario: Text under a black box

- **WHEN** `flatten-kinds.pdf` is converted
- **THEN** the file holds "SECRET-UNDER the black box" and "SECRET-UNDER the redaction mark"

#### Scenario: Invisible text

- **WHEN** a page whose text is drawn invisibly over a picture, as in a scan made searchable, is converted
- **THEN** that text is in the file

#### Scenario: A filled form

- **WHEN** `form.pdf`, whose field `name` holds "Sample text", is converted
- **THEN** the file holds the page's own labels and not "Sample text"

### Requirement: A crop is not relied on to hide text

Text placed outside a page's shown part (its crop box) is mostly not read by PDF.js, but accent and vowel marks and letters at or across the edge can still come out. The page text and the Privacy draft SHALL say that such text is usually left out, name what can still come out, and SHALL not say that a crop hides or removes text. (SPEC.md: What we are building, rule 4; Privacy, limits and security)

#### Scenario: Text outside the crop box

- **WHEN** a page whose crop box leaves out part of its text, as an earlier crop does, is converted
- **THEN** the text inside the crop box is in the file and the letters placed outside it are not

#### Scenario: Marks outside the crop box

- **WHEN** a page's crop box leaves out a line of Devanagari letters with vowel signs and virama
- **THEN** the letters are not in the file, but the vowel signs and virama can be, and the page text says a crop does not remove text

### Requirement: Direction controls are marked

The direction controls U+202A–U+202E and U+2066–U+2069 and the line and paragraph separators U+2028 and U+2029 SHALL be written as U+FFFD, so a file cannot reorder or split what an editor shows. (SPEC.md: Privacy, limits and security)

#### Scenario: Direction controls and separators

- **WHEN** a piece holds U+202E or U+2028
- **THEN** each is written as U+FFFD

### Requirement: No text found

When no page gives any character other than white space, the job SHALL give no file. The page SHALL show "No text was found in this file." with one piece of advice naming scans and the Chinese, Japanese and Korean case, and "Start again". (SPEC.md: What we are building, rule 4; States every tool handles)

#### Scenario: A scan

- **WHEN** `scanned.pdf` is converted
- **THEN** no file is given, and the page says "No text was found in this file." with its advice

#### Scenario: Chinese through a character map that is not shipped

- **WHEN** `chinese-unembedded.pdf` is converted
- **THEN** no file is given, the advice names Chinese, Japanese and Korean, and no request leaves the page for a character map

### Requirement: Text the tool cannot read is said so

The page SHALL say, in the text below the tool, in the result notes and in the no-text advice, which text may come out wrong or not at all: scans, Chinese, Japanese or Korean text in some files, and letters in scripts with joined letters. It SHALL never claim that the text is complete. (SPEC.md: What we are building, rule 4; CLAUDE.md: Owner decisions, 11 Nov 2026)

#### Scenario: The words are checked

- **WHEN** the page text, the result notes and the no-text advice are read
- **THEN** each of those cases is named in at least one of them, and none says that all of a file's text was copied

#### Scenario: A page whose character map is not shipped, in a file with other text

- **WHEN** a file with English on page 1 and Chinese needing a character map that is not shipped on page 2 is converted
- **THEN** the English is in the file, and page 2's text is followed by the line `--- Some text on page 2 may be missing ---`, as is every later page's, and no request leaves the page for a character map

### Requirement: Progress and cancel

While the job runs the page SHALL show "Page 3 of 12" with a Cancel button. Cancel SHALL stop the work and return to the file. The page MUST stay responsive. (SPEC.md: States every tool handles; Rules for the code, 3)

#### Scenario: A job is running

- **WHEN** a 500-page file is converted
- **THEN** the page shows which page of 500 is being read, a bar that never goes back, and Cancel, and no task of the page's own code blocks for more than 100 ms

#### Scenario: Cancel is pressed

- **WHEN** the visitor presses Cancel before the file is made
- **THEN** the work stops and the file is listed as before

### Requirement: A file that needs a password

A protected file SHALL show the password field with the note that the password stays in the browser; a wrong password SHALL say so; the text SHALL be read with the right password. A file with restrictions but no opening password SHALL be read without asking for one. (SPEC.md: States every tool handles)

#### Scenario: A protected file

- **WHEN** `password.pdf` is converted with its password
- **THEN** its three pages' text is in the file

#### Scenario: Restrictions only

- **WHEN** `restricted.pdf` is chosen
- **THEN** no password is asked for and its three pages' text is in the file

### Requirement: A damaged file

A file that cannot be read SHALL be shown as damaged, naming it, with "Choose another file" and the link to Repair PDF that every PDF tool shows. (SPEC.md: States every tool handles; CLAUDE.md: Owner decisions, 28 Nov 2026)

#### Scenario: A damaged file is chosen

- **WHEN** `damaged-xref.pdf` is chosen
- **THEN** the page says it is damaged and cannot be read, and links to Repair PDF

### Requirement: A job that fails

When reading fails, the engine cannot be fetched, memory runs out or PDF.js's worker stops, the page SHALL say what happened in one sentence and one thing to try, keeping the file; the job SHALL never be left waiting on a PDF.js worker that has stopped. (SPEC.md: States every tool handles)

#### Scenario: PDF.js stops

- **WHEN** PDF.js's worker stops while a page is read
- **THEN** the job fails at once with one sentence, not left on "Page n of m"

#### Scenario: Out of memory

- **WHEN** the engine runs out of memory
- **THEN** the page says the browser ran out of memory and what to try

### Requirement: Memory is bounded against hostile files

The text SHALL be written as PDF.js gives it, and the job SHALL count the bytes it really holds, after expanding and marking, and a work count of every piece that is never given back. Past 256 MiB held, or past the work limit, the job SHALL stop with its own sentence naming the limit and one thing to try, and the tab SHALL keep working. A held line SHALL be capped, and PDF.js's document cache SHALL be cleared every 50 pages. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: A small file that holds a huge amount of text

- **WHEN** a small file draws the same text a very large number of times
- **THEN** the job stops once the text passes the limit, saying "This file has too much text to copy, more than the 256 MB this tool makes at once. Use Split PDF first, then convert the parts.", and the tab keeps working

#### Scenario: A file that hands over endless spaces

- **WHEN** a file makes PDF.js hand over more pieces than the work limit, most of them spaces or empty lines
- **THEN** the job stops saying "This file has too much text to copy at once. Use Split PDF first, then convert the parts.", with no size named, and the tab keeps working

#### Scenario: One line of a great many pieces

- **WHEN** a page draws millions of pieces of text on one line
- **THEN** the pieces count against the budget before the line ends, the line stops being reordered past 65,536 pieces or 1 MiB, and the job stops at the limit instead of holding them all

#### Scenario: Forms that grow when made plain

- **WHEN** a line is made of a great many U+FDF2 pieces
- **THEN** each counts by the bytes it is written as, after it grows, and the job stops at the limit

#### Scenario: Forms fanning out to single letters

- **WHEN** forms nested 9 deep and 8 wide each draw one letter
- **THEN** every chunk PDF.js hands over adds a fixed work cost, so the work count stops the job in minutes, not hours

#### Scenario: Spaces and empty lines without end

- **WHEN** a small file gives a great many pieces of only spaces, or empty lines
- **THEN** the work count stops the job with the same sentence, though tidying would leave little to write

#### Scenario: Many pages sharing one font

- **WHEN** thousands of pages each have their own font dictionary pointing at one embedded font
- **THEN** PDF.js's document cache is cleared every 50 pages and the job's memory stays flat

### Requirement: Long files are read in runs of pages

The document SHALL be opened afresh every 2,000 pages, so PDF.js lets go of the pages it has read, and the "may be missing" marking SHALL carry on from the first refused request in any earlier run. (SPEC.md: Privacy, limits and security; Definition of done, Each tool)

#### Scenario: A file of a great many pages

- **WHEN** the 120,000-page test file is converted
- **THEN** the document is opened afresh every 2,000 pages, the text is the same as from one document, and the job's memory does not grow with the pages read

#### Scenario: A refusal in an earlier run

- **WHEN** a character map is refused on a page in the first 2,000 pages and later pages are read in a document opened afresh
- **THEN** every page from the refused one on still ends with its "may be missing" line

### Requirement: Large files

A file over 100 MB, or over 20,000 pages, SHALL show the notice the other tools show, and the job SHALL still run. (SPEC.md: Privacy, limits and security; CLAUDE.md: Owner decisions, 13 Nov 2026)

#### Scenario: The file passes 100 MB

- **WHEN** a 110 MB file is listed
- **THEN** the notice is shown and the main button works

### Requirement: Nothing is uploaded

No request that leaves the page SHALL carry the file's contents, its name, its password or its text. After a pick, and after the main button, the page SHALL fetch only the site's own files the tool needs, the same for every file. (SPEC.md: Privacy, limits and security, Browser tools; CLAUDE.md: Owner decisions, 22 Nov 2026)

#### Scenario: The no-upload test

- **WHEN** the no-upload test converts `rich.pdf` under a telling name, `tagged.pdf`, and `password.pdf` with its password, and downloads each result
- **THEN** each downloaded text file holds its known line (`Visit example.org` from `rich.pdf`, `SECRET-PAGE-TWO-TEXT` from `tagged.pdf`, a line of `password.pdf`), every request is to the site's own files on an exact list taken from the build (with qpdf at the pick, PDF.js, its worker and data and the engine, and no `fflate` and no pdf-lib), and no request, header, console line, page title or address holds the file name, its stem, the password, those lines, `rich.pdf`'s bookmark titles or attachment name, `tagged.pdf`'s other `SECRET-` markers, or a font name from a fixture
- **AND** none of those lines is in the page's HTML at the result or after "Start again"

#### Scenario: The same requests for every file

- **WHEN** the uniform-requests test picks `text.pdf`, `damaged-xref.pdf`, `password.pdf`, `not-a-pdf.pdf` and `multilingual.pdf` on `/pdf-to-text`, and runs jobs that give a file and that give no file (`scanned.pdf`, `chinese-unembedded.pdf`)
- **THEN** the same site files are requested after each pick, and after each main button

### Requirement: Keyboard and screen reader use

Every part of the tool SHALL work with a keyboard alone and with a screen reader: the picker, the password field, the main button, Cancel, Download and Start again; progress, the result and the no-text sentence are announced. (SPEC.md: Definition of done)

#### Scenario: The job is done by keyboard

- **WHEN** a visitor uses only Tab, Enter and Space
- **THEN** they can choose a file, convert it and download the text

#### Scenario: No text, with a screen reader

- **WHEN** a scan is converted with a screen reader running
- **THEN** focus moves to "No text was found in this file." and its advice is read with it

### Requirement: A page with too much drawing on it

When reading a page's text passes PDF.js's bounds for one reading (tool-engines: PDF.js's work is bounded), the job SHALL stop, give no file, and say which page, with what to do, keeping the file. (SPEC.md: States every tool handles, Failed; Privacy, limits and security)

#### Scenario: A page drawing that unpacks to 1 GiB

- **WHEN** a three-page file whose page 2 drawing unpacks to 1 GiB is converted to text
- **THEN** within 10 seconds the job stops, no file is given, and the page says "Page 2 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest."

#### Scenario: Opening the file passes a bound

- **WHEN** PDF.js passes a bound while opening the file for the job
- **THEN** the job stops, no file is given, and the page says "A page of this file has too much drawing on it to convert here. Split the file, and convert the parts one at a time.", naming no page to delete

#### Scenario: Keyboard and screen reader

- **WHEN** the job stops this way
- **THEN** the sentence is read by the page's status announcement and focus moves as for any failed job, with "Go back to your file" reachable by keyboard

#### Scenario: Ordinary files

- **WHEN** every file in `tests/fixtures/` that this tool reads today is read
- **THEN** every text file is byte for byte the same as before this change
