## MODIFIED Requirements

### Requirement: One page, its own words

The tool SHALL be served at `/pdf-to-text` from one registry entry in "Convert from PDF", after PDF to JPG and PDF to PNG, with its own title tag, meta description, heading and sentence, the sentence ending "Your file stays on your device.", and no option on the page. (SPEC.md: Tool catalogue; Tool page anatomy, 1, 2 and 5; SEO, Every tool page)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/pdf-to-text`
- **THEN** the title tag is "Convert PDF to text in your browser - PDFkaro", the meta description "Copy the text of a PDF into a plain text file. The file stays on your device and is not uploaded.", the heading "Convert PDF to text", the sentence "Copy the text of a PDF into a plain text file. Your file stays on your device.", and the main button, once a file is listed, "Convert to text and download"

#### Scenario: The home page lists it

- **WHEN** the home page is built
- **THEN** "PDF to text" is listed under "Convert from PDF" after "PDF to PNG", linking to `/pdf-to-text`
