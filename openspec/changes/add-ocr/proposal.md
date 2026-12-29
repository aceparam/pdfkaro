# Make a scan searchable (OCR)

## Why

A scan is a picture of words: it cannot be searched, selected or copied. `SPEC.md` "Tool catalogue" lists OCR first under "Read and check" (phase 2), read by Tesseract in the browser. The owner asked for the rest of the phase 2 tools to be built and held (batch brief, Dec 2026).

## What Changes

- A new tool, `ocr-pdf`, at `/ocr-pdf`: one PDF in, `report-searchable.pdf` out. Each page that has no text is drawn, read by Tesseract, and given an invisible layer of the words over their places in the picture. How the pages look does not change.
- One option, "Language of the pages": English (first), Hindi, Telugu, Spanish, French, German. Hindi and Telugu are read together with English.
- A new library name, `ocr`: Tesseract compiled to WebAssembly, loaded only by an OCR job, from this site.
- `stampPages` takes an optional `layerBytes`, so long text layers fit its size budget. Other tools do not set it and are unchanged.
- The entry carries `held: true`: the published build has no page, link or sitemap entry for it.

## Out of scope

Arabic, Urdu, Chinese, Japanese and Korean; more than one language besides English; straightening or cleaning a scan; handwriting; replacing text a scan already has; a text file of the words (PDF to text gives one).

## Capabilities

### New Capabilities

- `ocr-pdf`: what the page and its job do.

### Modified Capabilities

- `tool-engines`: OCR's language data loads by the visitor's choice; long drawing layers and the size budget.
- `privacy`: one request that follows the visitor's choice, never the file.

## Impact

- Processed in the browser. No request to any other host. One new request depends on what the visitor picks: the language's data.
- New dependencies: `tesseract.js-core` 7.0.0 and six `@tesseract.js-data/*` 1.0.0 packages, in `LICENSES.md`.
- Open decisions touched: none. No `LICENSE` file is added.
