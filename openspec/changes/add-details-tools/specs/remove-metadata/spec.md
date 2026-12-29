## ADDED Requirements

### Requirement: What a file stores about itself is taken out

The tool at `/remove-pdf-metadata` SHALL take one PDF and give a new one without its information dictionary, every XMP record in any part, `/PieceInfo`, `/LastModified`, stored page thumbnails, the old file ID and earlier saved versions. It SHALL always give a new file, with no password and no restrictions. (SPEC.md: Tool catalogue, Protect)

#### Scenario: Records in several places

- **WHEN** a file has XMP records on the document, a page, a picture and a font
- **THEN** no part of the new file links to one, and none of their words can be found in it

#### Scenario: A name that is not a record

- **WHEN** a page calls a font or a picture "/Metadata"
- **THEN** the page still draws it

### Requirement: Details in JPG pictures

A JPG stored as it is SHALL lose its camera details, places, comments and small copies, with its picture data kept byte for byte. One that cannot be read with certainty, or whose colours depend on what would be removed, SHALL be left. (SPEC.md: Definition of done, The result)

#### Scenario: A photo with a place

- **WHEN** a file holds a JPG with camera details and a place
- **THEN** the new file's JPG holds neither, and draws the same

### Requirement: What stays is said

The page and the result SHALL name what stays: what pages show, comments, form fields, bookmarks, tags, scripts, attached files, and details in other kinds of picture. (SPEC.md: Wording)

#### Scenario: The result

- **WHEN** a job finishes
- **THEN** its notes list what was removed and what is still in the file

### Requirement: Nothing of a cleaned file is sent

No request SHALL carry the file, its name, its password or its metadata. (SPEC.md: Privacy, limits and security, Browser tools)

#### Scenario: The no-upload test for Remove metadata

- **WHEN** the end-to-end test cleans a file with a known title and author
- **THEN** only the site's own files are fetched and no request holds them
