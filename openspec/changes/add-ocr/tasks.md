## 1. Build

- [x] 1.1 Pin `tesseract.js-core` and the six data packages, `--ignore-scripts`, and read them; `LICENSES.md`
- [x] 1.2 The `ocr` library, its worker file and one file for each language
- [x] 1.3 `src/engines/ocr.ts`, `ocr-text.ts` and `tools/ocr-pdf.ts`; `layerBytes` in `stamp.ts`
- [x] 1.4 The registry entry (held), option values, page text and Privacy draft paragraphs

## 2. Tests

- [x] 2.1 Engine unit tests: words, order, places, every way up, each language, protected, damaged and hostile files, and every file in `tests/fixtures/` through the engine-loads run
- [x] 2.2 Registry, options, privacy, page-text and built-file checks
- [x] 2.3 End-to-end tests at phone and desktop: a job, Cancel, a failure, no new file, keyboard, no-upload, no other host, one language's data
- [x] 2.4 The same requests whatever the file (`uniform-requests.spec.ts`)
- [x] 2.5 Screenshots at 360 and 1280

## 3. Review

- [ ] 3.1 The review panel, before a pull request
- [ ] 3.2 Hand checks: Adobe Reader, Preview, Chrome, Firefox, Safari, a phone, a real scan, a reader of Hindi and of Telugu, a screen reader; the owner's review of the page text and the Privacy draft
