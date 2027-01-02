# Licences

Every dependency the project adds is listed here, with why it is needed. Check that a library is still maintained before adding it, then add a line.

The project's own licence is not set yet. It waits on the owner's decision under "Open decisions" in `SPEC.md`.

## Shipped to visitors

| Package | Licence | Why |
| --- | --- | --- |
| `react` | MIT | Components |
| `react-dom` | MIT | Renders components to HTML at build time and wakes interactive ones in the browser |
| `@astrojs/react` | MIT | Lets Astro render React components; ships a small loader on pages with an interactive part |
| `pdfjs-dist` | Apache-2.0 | PDF.js, the library `SPEC.md` names for rendering. Draws page thumbnails in a worker, fetched only after a file is picked. Pinned to an exact version. Last release Nov 2026. **Its worker is shipped changed:** PDFkaro's bounds on its work are added at build time by `scripts/pdfjs-guard.mjs` (`add-thumbnail-cap`, owner's "Yes, modify it", 2 Dec 2026), and one more change makes it ignore a file's linearization dictionary, so it finds pages as qpdf does (`fix-page-tree-counts`, owner's "Yes, ignore it", 7 Dec 2026), and the build adds, before its first line, our own versions of the built-in functions older browsers lack, used only where they are missing (`src/workers/older-browsers.ts`, `add-picture-tools`); the shipped file says so at its top, after PDF.js's own licence notice and version lines (Apache-2.0 §4(b)). No dependency is added for it |
| `tesseract.js-core` | Apache-2.0; the compiled module also holds Leptonica (BSD-2-Clause), libwebp (BSD-3-Clause), libtiff (libtiff licence), libjpeg (IJG), libpng and zlib | Tesseract 5, the library `SPEC.md` names for OCR, compiled to WebAssembly (`add-ocr`). Fetched only when an OCR job starts. Pinned to 7.0.0, released 15 Dec 2025, which `tesseract.js` 7 is built on; the registry's `latest` tag is 6.1.2, a back-port of the same day. No dependencies and no install script. One of its builds is shipped (SIMD, neural net only), driven by our own code: `tesseract.js` is not used, as it fetches from another host by default. The licence and the notices travel in `src/workers/ocr.ts` |
| `@tesseract.js-data/eng`, `hin`, `tel`, `spa`, `fra`, `deu` | MIT (package); Apache-2.0 (Tesseract's data) | Tesseract's data for English, Hindi, Telugu, Spanish, French and German (`4.0.0_best_int`), from the same maintainers. Pinned to 1.0.0, released Sept 2023; the data itself has not changed upstream since. Each is a script of its own, fetched only when the visitor picks a language read with it |
| GlyphLessFont, from Tesseract | Apache-2.0 | A 572-byte font with one blank shape, put in files made by OCR so their invisible words can be found and copied. In `src/engines/ocr-text.ts` |
| PDF.js's standard fonts, from `pdfjs-dist` | Foxit fonts: BSD-style (PDFium). Liberation Sans: **GPL v2 with a font exception** | Drawn into thumbnails of PDFs that do not embed a font. Shipped unchanged, bundled as data with their licence texts in `src/workers/pdfjs-data.ts`, by the owner's decision of 11 Nov 2026. Shipping them as separate data does not bind the project's licence |
| PDF.js's JBIG2 and JPEG 2000 decoders, from `pdfjs-dist` | BSD-style (PDFium JBIG2, OpenJPEG) and Apache-2.0 (PDF.js's wrappers) | Draw scanned images in thumbnails. Bundled as data with their licence texts in `src/workers/pdfjs-data.ts` |
| `@neslinesli93/qpdf-wasm` | ISC (the wrapper); qpdf itself is Apache-2.0 | qpdf compiled to WebAssembly, the library `SPEC.md` names for page structure. Merges, counts pages and opens protected files. Fetched only after a file is picked. Pinned to an exact version: it is a prebuilt binary from one maintainer. Last release Nov 2026 |
| `@cantoo/pdf-lib` | MIT | The maintained fork of pdf-lib that `SPEC.md` names for "images to PDF", "numbers", "watermark" and "signature". Writes Image to PDF's PDF and draws Add page numbers' numbers, Watermark's text and Sign PDF's signature (a typed name in the standard Times Italic, a drawing, or a picture read once) in the tool worker, from its own file (`pdflib-<hash>.js`, about 243 KB by gzip), fetched only at the main button. Also reads damaged files in Repair PDF, under run-time guards on its parser and decoders (add-repair-pdf), fetched after a pick on that page; any upgrade must re-run Repair PDF's tests (`tests/unit/repair-hostile.test.ts` and `tests/unit/repair-pdf.test.ts`). Also makes the shared test PDFs. Pinned to an exact version. Last release 15 Sep 2026; 20 releases in 2026, six maintainers |
| Adobe's Core 14 AFM metrics (advance widths only), read through `@cantoo/pdf-lib/standard-fonts` | Adobe Core 14 AFM licence (permissive, keep notices, note changes) | Fill a form measures answers in centred, right-aligned, comb and several-line boxes whose font is a standard Helvetica or Times with no widths of its own (add-form-box-drawing). `scripts/standard-widths.mjs` keeps only the widths of WinAnsi codes 32 to 255 for the 8 Helvetica and Times fonts (Courier is 600 throughout) in the generated `src/engines/standard-widths.ts`, inlined into `fill-pdf-form-<hash>.js` (about 1.1 KB by gzip, plus 0.7 KB for the notices). Its header, a legal comment the build keeps in the shipped file, carries the AFM files' copyright notices, Adobe's paragraph unmodified, and a note of how the file was derived; `check:worker` checks the shipped file keeps them. No AFM file is copied or shipped, and nothing under `src/` imports the standard-fonts export. No package added |
| `culori` | MIT | Colour conversions, brought in by `@cantoo/pdf-lib`. Pinned to 4.0.2 under `overrides` |
| `node-html-better-parser` | MIT | An HTML parser pdf-lib uses to draw SVG, brought in by `@cantoo/pdf-lib`; the bundler cannot leave it out, so it is inside pdf-lib's file, unused by Image to PDF. Pinned to 1.5.9 under `overrides` |
| `html-entities` | MIT | Brought in by `node-html-better-parser`. Pinned to 2.6.0 under `overrides` |
| `tslib` | 0BSD | Helpers for compiled TypeScript, brought in by `@cantoo/pdf-lib`. Pinned to 2.9.1 under `overrides` |
| `fflate` | MIT | Joins several results into one zip, in the tool worker, by the owner's decision of 12 Nov 2026. Fetched only when a tool that can give several files runs, and with pdf-lib, which imports it; Image to PDF also uses its streaming `Inflate` to read a PNG's colour profile with a size limit, and Sign PDF to check a signature picture's data fits its header. Fill a form and Flatten PDF fetch it after every pick, and in every job, to unpack form field drawings with its streaming `Inflate` within a limit, so qpdf never unpacks them whole (fix-field-drawing-reads). Pinned to an exact version. Last release Jul 2026 |
| `node-forge` | BSD-3-Clause or GPL-2.0, used here under BSD-3-Clause | Reads the certificate file in Sign with a certificate: its ASN.1 reader, and the Triple DES, RC2 and hash steps of older .p12 files, which the browser's Web Crypto does not have. Only those files and the seven helpers they need are shipped, never its network, TLS or key-making code; Web Crypto does the rest and makes the signature. Has no dependencies of its own. Fetched only on that tool's page, after a file is picked. Pinned to 1.5.0, the first version with no advisory known to `npm audit` on 29 Dec 2026. Last release Dec 2026 |

## Used to build and test only

| Package | Licence | Why |
| --- | --- | --- |
| `astro` | MIT | Builds the static site |
| `typescript` | Apache-2.0 | Type check. Held at version 6, the newest the lint and check tools accept |
| `@astrojs/check` | MIT | Type check for `.astro` files |
| `@types/react`, `@types/react-dom` | MIT | Types for React |
| `@types/node` | MIT | Types for Node, used by the test and build configuration |
| `eslint`, `@eslint/js` | MIT | Lint |
| `globals` | MIT | Names of browser and Node globals for lint |
| `typescript-eslint` | MIT | Lint for TypeScript |
| `eslint-plugin-astro` | MIT | Lint for `.astro` files |
| `eslint-plugin-react-hooks` | MIT | Lint for React hooks |
| `vitest` | MIT | Unit tests |
| `@playwright/test` | Apache-2.0 | End-to-end tests. Pinned to an exact version so it matches the installed browser |
| `@fission-ai/openspec` | MIT | Checks OpenSpec changes and specs |
| `@napi-rs/canvas` | MIT | Draws pages in Node for the thumbnail unit tests. Also installed by npm as PDF.js's optional dependency. A native package that is never shipped; PDF.js loads it only in Node. Pinned to an exact version |
| Noto Sans Devanagari, Noto Sans Telugu, Noto Naskh Arabic and Noto Sans SC, from `@fontsource/noto-sans-devanagari` 5.3.0, `@fontsource/noto-sans-telugu` 5.3.0, `@fontsource/noto-naskh-arabic` 5.3.0 and `@fontsource/noto-sans-sc` 5.3.1 | OFL-1.1 | Make the test file `tests/fixtures/multilingual.pdf`, with real text in the scripts `SPEC.md` lists. Not in `package.json`: `tests/fixtures/make-multilingual.mjs` fetches them at pinned versions with checked SHA-512 into a temporary folder and deletes it. Never committed or shipped; only the subsets Chromium embeds in that one test PDF are kept, which the OFL allows in documents. Released Jul and Oct 2026 |

`minimatch` (BlueOak-1.0.0) is not used directly. It is pinned to a patched version in `package.json` under `overrides`, because the version the lint tools ask for (`^10`) has a known advisory, GHSA-g3hv-75wg-m249. Remove the override once ESLint and `typescript-eslint` ask for version 11 themselves.

`culori`, `node-html-better-parser`, `html-entities` and `tslib` are pinned under `overrides` because pdf-lib asks for open ranges (`>=4`, `>=1.5.9`, `>=2`), and a lockfile refresh must not take a new major version into shipped code. All are MIT or 0BSD with no install scripts.

In CI, Playwright downloads Chromium and Firefox builds from Microsoft's servers. Firefox runs only the Content Security Policy checks (`tests/e2e/csp.spec.ts`), to show that workers started from a `blob:` address run under the page's policy in that engine too. These downloads are outside `package-lock.json`, are used only by the tests and are never shipped.

The workflow that deploys to Cloudflare Pages (`.github/workflows/deploy-cloudflare.yml`) uses `cloudflare/wrangler-action` (MIT or Apache-2.0), pinned to the commit of v4.1.3, which installs `wrangler` 4.177.0 (MIT or Apache-2.0, released 22 Dec 2026). The owner asked for Cloudflare's own action. Both run only on GitHub's runner, are outside `package.json` and are never shipped. They are updated by hand, as `DEPLOY.md` says.
