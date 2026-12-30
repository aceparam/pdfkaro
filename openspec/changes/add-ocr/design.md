# Design: OCR

## Decisions

1. **`tesseract.js-core`, not `tesseract.js`.** `tesseract.js` 7 brings a worker, a cache, `node-fetch` and an install-time funding package, and fetches its parts from jsDelivr unless told otherwise. We use only the compiled module it is built on (Apache-2.0, 7.0.0 of 15 Dec 2025, no dependencies, no install script, same maintainers) and drive it from `src/engines/ocr.ts`. No code that knows another host's address is in the build. The registry's `latest` tag points at 6.1.2, a back-port of the same day; `tesseract.js` itself, at 7.0.0, asks for core 7. One build of the module is shipped: SIMD with the neural net engine only (2.9 MB, 1.1 MB packed). Every browser that has the OffscreenCanvas the site's tools need has SIMD.
2. **Language data** from `@tesseract.js-data/{eng,hin,tel,spa,fra,deu}` 1.0.0 (package MIT, data Apache-2.0, Sept 2023; Tesseract's own data has not changed since 2021), the `4.0.0_best_int` files. Each is one script of base64, as PDF.js's fonts are, so no `fetch` is written in worker code and the address list is fixed at build time. Sizes are in decision 8.
3. **Hindi and Telugu are read with English.** On the test page that mixes them, Hindi data alone turns "Four languages" into noise; with English both are read. So a pick of Hindi or Telugu fetches two languages' data, and the choice says "with any English words". This refines `SPEC.md`'s "only when the visitor picks that language".
4. **Requests.** The engine asks for Tesseract and the picked language's data as its first step, before it looks at the file, so a damaged file, a file full of text and a scan lead to the same requests. The host can see which language was picked. The page and the Privacy draft say so.
5. **Which pages.** A page where PDF.js finds any letter is left alone (the brief). So a scan with a typed page number is left alone; the page says so. A page with no words read is left alone. With no page changed, no file is given.
6. **Which way up.** Tesseract's own way of telling needs its old engine and more data. Instead a page that has words but is on average less than 70 sure is read three more times, turned, and another way is taken only when it is at least 70 sure and 10 surer. A page read well the first time costs nothing more. The page itself is never turned.
7. **The layer** is written as Tesseract's own PDF writer does it: text mode 3, one font (GlyphLessFont, 572 bytes, Apache-2.0) whose one shape is blank, two-byte codes equal to UTF-16, and a `/ToUnicode` map that says so, each word stretched to its width along the line's slope. So Hindi and Telugu come back letter for letter with no font for them in the file. It goes on through `stampPages`, which leaves the page's own content, tags and links as they are. Words less than 30 sure are left out, as are controls and direction marks.
8. **Sizes.** Script and WebAssembly about 1.2 MB packed by the host; English 3.9 MB, Hindi 1.9, Telugu 2.2, Spanish 2.7, French 0.9, German 1.7 (base64). No file is near the 25 MB a Cloudflare file may have. Nothing is added before a pick, and nothing at the pick beyond the engine itself.
9. **Bounds.** A page is drawn at 300 pixels to the inch, at most 9 million pixels, and one picture is held at a time. PDF.js's own bounds stop a page with too much drawing (`page-too-large`). At most 20,000 words a page and 128 MB of layers a job (about 2,000 pages of small print), then `output-too-large`. PDF.js's document is opened afresh every 2,000 pages. There is no time limit: progress names the page and Cancel ends the worker. Measured in Chromium: about 4 s a dense A4 page; the page's memory grows by about 700 MB over the first 60 pages, as the browser lets go of pictures late, then stays level to page 300. Tesseract itself does not grow (176 MB).
   Looking for text reads a page's text to its end. Stopping at the first letter was built first and hung in Chromium: PDF.js does not answer a stop that crosses the end of a short page.
10. **`layerBytes`.** The drawing step's budget is 2 KB a page, for a line of text. OCR counts its layers first and raises the budget by exactly that much.
11. **Errors** hold no words read from a page; Tesseract's own notes are dropped, not logged.

## Threats

Hostile file: the reading checks every PDF tool runs, PDF.js's bounds, and the bounds above. Tesseract sees only a PNG our own canvas made, never the file. Words read cannot leave the hexadecimal string they are written in (tested). A picture made to be slow costs time only, and Cancel works.

## Known limits

- Accuracy is Tesseract's. The heading of the Hindi test page is missed and one digit is doubled.
- Two columns are usually read one after the other; tables may come out in an odd order.
- A long file is slow: several seconds a page.
- A reader that ignores `/ToUnicode` finds nothing. PDF.js and qpdf were checked; Adobe Reader, Preview and a phone are hand checks.

## Departures

- Tesseract's script names Node's own modules; a small build plugin in `astro.config.mjs` gives it empty ones of its own, so qpdf's file, and what the other tools fetch, stay as they were.
- Vite copies the language and WebAssembly files of a held tool into the published build as files no page names, as for every held tool.
