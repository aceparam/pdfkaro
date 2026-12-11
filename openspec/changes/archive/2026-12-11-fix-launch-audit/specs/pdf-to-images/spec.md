## MODIFIED Requirements

### Requirement: Two pages, one tool

The tool SHALL be served at `/pdf-to-jpg` and `/pdf-to-png` from one registry entry. Each page SHALL set its format through its preset, with no option on the page, and SHALL have its own title tag, meta description, heading and sentence, the sentence ending "Your file stays on your device." (SPEC.md: Tool catalogue; Tool page anatomy, 1 and 2; SEO, Every tool page)

#### Scenario: The JPG page is opened

- **WHEN** a visitor opens `/pdf-to-jpg`
- **THEN** the title tag is "Convert PDF to JPG in your browser - PDFkaro", the heading "Convert PDF to JPG", the sentence "Turn each page of a PDF into a JPG picture. Your file stays on your device.", and the main button "Convert to JPG and download"

#### Scenario: The PNG page is opened

- **WHEN** a visitor opens `/pdf-to-png`
- **THEN** the title tag is "Convert PDF to PNG in your browser - PDFkaro", the heading "Convert PDF to PNG", the sentence "Turn each page of a PDF into a PNG picture. Your file stays on your device.", and the main button "Convert to PNG and download"
