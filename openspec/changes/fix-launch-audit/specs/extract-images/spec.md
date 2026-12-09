## MODIFIED Requirements

### Requirement: One page, its own words

The tool SHALL be served at `/extract-images-from-pdf` from one registry entry in "Convert from PDF", after PDF to text, with its own title tag, meta description, heading and sentence, the sentence ending "Your file stays on your device.", and no option on the page. (SPEC.md: Tool catalogue; Tool page anatomy, 1, 2 and 5; SEO, Every tool page)

#### Scenario: The page is opened

- **WHEN** a visitor opens `/extract-images-from-pdf`
- **THEN** the title tag is "Extract images from a PDF in your browser - PDFkaro", the meta description "Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded.", the heading "Extract images from a PDF", the sentence "Save the pictures inside a PDF as JPG and PNG files. Your file stays on your device.", and the main button, once a file is listed, "Extract images and download"

#### Scenario: The home page lists it

- **WHEN** the home page is built
- **THEN** "Extract images" is listed under "Convert from PDF" after "PDF to text", linking to `/extract-images-from-pdf`
