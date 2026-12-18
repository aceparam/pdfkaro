## MODIFIED Requirements

### Requirement: The file is written again without loss

After the pictures, the file SHALL be written by qpdf with object streams, every compressed stream compressed again, uncompressed streams compressed, and resources nothing uses removed. The write SHALL pack at level 6 when what it packs fits the job's packing allowance, and at level 1 past it. Pages, text, links, form fields with their values, bookmarks, attached files, tags and the document's details SHALL stay. The result MUST pass `qpdf --check`. (SPEC.md: Definition of done; CLAUDE.md entry 68)

#### Scenario: A file with no pictures

- **WHEN** a text-only file with uncompressed content streams is compressed
- **THEN** the file is smaller, and its text, links and bookmarks are as they were

#### Scenario: A file with everything

- **WHEN** `rich.pdf` and `form.pdf` are compressed
- **THEN** bookmarks, the link, `note.txt`, the form fields and their values, and the document's title are kept

#### Scenario: Data that packs slowly

- **WHEN** a file of about 1.3 MB holding one `/FlateDecode` stream of 240 MiB of two letters repeating every 2,000 bytes is compressed
- **THEN** the write is refused a grant and packs at level 1, the job ends within its same-run reference bound and under 30 s in Node, and the output passes `qpdf --check`

#### Scenario: An ordinary file

- **WHEN** `compress-text.pdf` is compressed
- **THEN** the write holds a grant and packs at level 6
