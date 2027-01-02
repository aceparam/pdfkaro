# PDF to Word, Excel and PowerPoint, in the browser

## Why

The other half of the owner's request of 2 Jan 2027 (quoted in `add-office-to-pdf`): PDF to Word, PDF to PowerPoint and PDF to Excel. `SPEC.md` calls these "the hardest tools on the list" and its default is open-source conversion "with the page saying it works best on simple text documents". As in `add-office-to-pdf`, they run in the browser because the site promises no upload.

## What Changes

- `/pdf-to-word`: one PDF in, one `.docx` out, whose words can be edited: headings, paragraphs, bold, italics, colour, lists, tables and pictures.
- `/pdf-to-excel`: one PDF in, one `.xlsx` out, a sheet a page, with tables put into cells and numbers as numbers.
- `/pdf-to-powerpoint`: one PDF in, one `.pptx` out, a slide a page: the page's pictures and drawing as the slide's background, with its words as text boxes on top.
- A shared step reads each page's words with their place, font, size and colour, its ruled lines and its pictures.
- Three new output kinds: `docx`, `xlsx`, `pptx`.

## Capabilities

### New Capabilities

- `pdf-to-office`: the three tools.

### Modified Capabilities

None here: the site-wide deltas for both changes (`tool-scope`, `conversion-server`, `tool-registry`, `tool-page`) are in `add-office-to-pdf`, and the two are archived together.

## Impact

- New engines and shared files; `thumbnail.ts` gains one way to study a page; three registry entries in "Convert from PDF"; three page texts; Privacy draft paragraphs; tests.
- Every tool is held, as in `add-office-to-pdf`.
- No new dependency, request to another host or Content Security Policy change.
