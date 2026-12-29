## 1. Shared pieces

- [x] 1.1 A text that ends with a digit, a condition with several values, any-letters boxes, a form list with no page headings, the trailer in the update writer
- [x] 1.2 `edge-text.ts` and `document.ts`

## 2. Tools

- [x] 2.1 Registry entries, all held, with hub and launch words
- [x] 2.2 Engines: edit-metadata, header-footer, bates-numbering, edit-bookmarks, remove-metadata
- [x] 2.3 Page texts and Privacy draft paragraphs, marked as drafts

## 3. Tests

- [x] 3.1 Unit tests: results read back by PDF.js and qpdf, crafted and damaged files, protected files, the multilingual file, every fixture through the engine-loads tests
- [ ] 3.2 End-to-end tests at phone and desktop size, with the no-upload test, and the uniform-requests inputs
- [ ] 3.3 Screenshots at 360 and 1280 pixels looked at

## 4. Checks

- [ ] 4.1 Lint, type check, both builds with their checks, `npm run spec`
- [ ] 4.2 Review panel, stage 2, before a pull request
- [ ] 4.3 Hand checks and page text review by the owner (issue #7)
