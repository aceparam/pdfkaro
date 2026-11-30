# Tasks

## 0. Before building

- [ ] 0.1 Put the blocking owner questions B1 (transparency), B2 (kinds a JPG or PNG cannot hold as stored), B3 (details inside JPGs) and B4 (which pictures) to the owner and record the answers in proposal.md and CLAUDE.md's owner decisions; if any is answered other than (a), update proposal, specs, design (decision 16 says what each alternative takes) and these tasks first, and run `openspec validate add-extract-images --strict`

## 1. Registry entry and shared pieces

- [ ] 1.1 Add the `extract-images` entry after `pdf-to-text` in `src/tools/registry.ts`, with the page, words, `noSmaller`, result notes and related tools of design decision 1, and the "Convert from PDF" hub words; the registry, catalogue, SEO and site tests pass, with the catalogue place after PDF to text, phase 2, and the hub listing four tools
- [ ] 1.2 `pictureExtension` and the `'picture'` value of `outputExtension` in `src/widget/format.ts` and the registry type; per-output naming in `src/workers/worker-core.ts` and `isZipNaming` in `src/workers/messages.ts`; single-output naming and type in `src/hooks/useToolRun.ts` (design decision 9); format, message and worker-core tests: a JPG, a PNG and a JPG give `report-picture-1.jpg`, `report-picture-2.png`, `report-picture-3.jpg`; one PNG gives `report.png` typed `image/png`; an output that is neither fails the job as `engine`; every other tool's names and types unchanged
- [ ] 1.3 Move `OutputTooLarge` whole to `src/widget/output-limits.ts` and import it from there in `pdf-to-text.ts` (design decision 8); PDF to text's unit and end-to-end tests pass unchanged, and its outputs on every fixture are byte for byte as before
- [ ] 1.4 The exported `Adler32` and `zlibWriter` in `src/engines/zlib.ts`, with `zlibDeflate` built on them (design decision 7); zlib tests for the streaming writer (pieces of any size give the same bytes as `zlibDeflate`, empty input, Adler-32 against Node's `zlib`), and Compress PDF, Compress to a target size, Image to PDF, Sign PDF and WebP and TIFF to PDF give byte-identical outputs on every fixture (trailer `/ID` aside where qpdf writes a fresh one)

## 2. Engine

- [ ] 2.1 Write `src/engines/png.ts` (design decision 6): signature, `IHDR`, `PLTE`, `IDAT`, `IEND` and CRC-32 only; the stored path with its checks (zlib header, exact size, filter bytes 0 to 4, Adler-32 against the stored end); the rows path with inversion and row-by-row unfiltering; grey 1, 2, 4, 8 and 16 bits, RGB 8 and 16, palette 1 to 8, image masks; `tests/unit/png.test.ts` reads each PNG chunk by chunk, checks every CRC, and decodes it to exactly the samples given
- [ ] 2.2 Write `src/engines/tools/extract-images.ts`: `loads`, `inspect = inspectPdf`, `run` as design decision 2, the walk of decision 3, `kindOf` of decision 4, the JPG rule of decision 5 (rebuilt with `jpegForPdf`, frames checked, the CMYK Adobe rule), the fax path of decision 6 through `decodeCcitt`, palette lookups read with their picture's batch, and the limits of decision 8 (count and work checked before any data is read, the 1 GiB stop, a listing failure as `OutputTooLarge()`); the engine imports no other tool, no PDF.js, pdf-lib, `shrink.ts` or `picture-pages.ts`

## 3. Engine unit tests

- [ ] 3.1 `tests/unit/extract-images.test.ts`, plain steps: `kindOf` on crafted dictionaries for every accepted and refused shape of decision 4 (filters, colour spaces, bits, Decode arrays, predictors, fax parameters, palette sizes, row bytes at and past 64 MiB); the walk on crafted object maps (a picture on many pages listed once at its first page, a picture in a form, a form loop, shared resources and shared `/XObject` dictionaries, masks, `/Thumb`, annotation appearances and patterns not followed); the plan's work and count sums
- [ ] 3.2 The engine through the real qpdf on every PDF file in `tests/fixtures/`, recording each outcome in the fixtures README under a new "Extract images" section: `compress-scans.pdf` gives two JPGs whose decoded pixels equal the stored ones' and hold no `SECRET-` marker, EXIF, XMP or GPS, and a PNG through the stored path holding the PDF's compressed data byte for byte; `compress-kinds.pdf` seven pictures, its CMYK JPG and Group 4 scan matching PDF.js's drawing of their pages in Chromium; `compress-lossless.pdf`, `scanned.pdf` and `grey-only.pdf` PNGs equal to qpdf's own decoding (the 8×8 picture once); `compress-jpeg-mismatch.pdf`, `compress-flate-bomb.pdf`, `images.pdf`, every text-only fixture and `multilingual.pdf` no file; `compress-password.pdf` with its password one JPG; `compress-json-bomb.pdf` stopped with `OutputTooLarge` and timed. Add `extract-kinds.pdf` to `make.mjs` (a palette picture with a lookup stream, 1-, 2-, 4- and 16-bit grey, 16-bit RGB, an inverted grey picture, a fax picture with `/BlackIs1 true` and one with `/K 0`, a picture shown only in part by its crop box and under a white box, a picture inside a form, LZW, ASCII85, ASCIIHex and RunLength pictures and one with no filter) and measure which filters survive `plainCopy`; if that differs from design decision 4, update the design and specs first
- [ ] 3.3 Hostile and large files, crafted in the test or by `make-large.mjs` and `make-many-pages.mjs`: pictures whose described work passes the budget stop before any raw data is read (no qpdf batch made; a small budget in the test and the real 2 GiB one timed); 65,536 listed pictures stop with `TooBigForZip('files')` before reading; outputs past 1 GiB stop (a small cap in the test); a row past 64 MiB left out; a Flate bomb capped at its described size; a fax picture with damage left out; 20,000 pages each with its own resources pointing at one shared `/XObject` dictionary of 1,000 forms and pictures listed in linear time; the 5,000-page shared picture once. Measure time and peak memory in Node and Chromium on the 106 MB scans and lossless files, the shared-picture file, the 120,000-page file and the worst crafted file at the budget, record them in the fixtures README, and if any job passes five minutes on the computer or the 1.19 GB Node ceiling, lower the budget and record the figure for owner question N7
- [ ] 3.4 `engine-loads-*` tests run the new engine against every fixture within its declared sets, and `engines-match-registry` finds it

## 4. Worker wiring

- [ ] 4.1 `check-worker.mjs` and `page-weight.mjs`: the engine is its own late file, holds its own sentences, imports no other tool, and pulls in no PDF.js, pdf-lib, `shrink` or `picture-pages` code; `png.ts` is imported only by this engine; `npm run build`, `npm run weigh` and `npm run check:worker` pass; record the engine's gzip size, the built files a job fetches, `zlib-*.js` before and after, and the new "most fetched after a pick", for the pull request

## 5. Page and page text

- [ ] 5.1 Check `/extract-images-from-pdf` renders its heading, sentence, title, description and, once a file is listed, its main button; the home page and the "Convert from PDF" hub list it after PDF to text; `npm run check:seo` and `check:csp` pass
- [ ] 5.2 Write `src/content/tools/extract-images-from-pdf.md` as design decision 12 lists, 250 to 500 words, marked as a draft; check it against "Banned patterns" and that it names every kind left out and that pictures come out whole
- [ ] 5.3 Add the Privacy draft paragraph of design decision 11 and its guards in `tests/unit/privacy-page.test.ts`; `check-seo` still finds the draft line on the unwritten page

## 6. End-to-end test

- [ ] 6.1 `tests/e2e/extract-images.spec.ts` at 360px and 1280px: the page's words and meta description; a keyboard-only pass (Tab, Enter and Space only: choose a file through the picker, extract, Download, Start again); a second file replacing the first; not a PDF refused; `compress-scans.pdf` giving `compress-scans.zip` with its three named files and "3 files"; `compress-lossless.pdf` giving `compress-lossless.png` typed `image/png`; `text.pdf` giving the no-pictures heading and advice, announced, focus on the heading; `password.pdf` asking for its password and `restricted.pdf` not; `damaged-xref.pdf` with the Repair link; Cancel during a long job on a progress line; the 100 MB notice; the `output-too-large` sentence (a small budget through a test hook, as PDF to text's test does)

## 7. No-upload and uniform-requests tests

- [ ] 7.1 The tool's no-upload test: its exact allowlist from the build, with positive checks that qpdf (at the pick and in the job), PDF.js (at the pick), `fflate` and the engine were fetched and pdf-lib was not; runs on `compress-scans.pdf` under a telling name and `compress-password.pdf` with its password; no request, header, console line, title or address holds the name, stem, password or any `SECRET-` marker; every PNG in the downloads holds only the four chunk types and every JPG no EXIF, XMP, comment or colour profile segment
- [ ] 7.2 `/extract-images-from-pdf` in `uniform-requests.spec.ts` and `tool-files.ts`: the same files after picks of `text.pdf`, `damaged-xref.pdf`, `password.pdf`, `not-a-pdf.pdf` and `multilingual.pdf`, and after jobs that give a file (`compress-scans.pdf`) and no file (`text.pdf`, `images.pdf`), with the qpdf instance count named as the file-dependent exception; `csp.spec.ts` and `performance.spec.ts` run a job on the page

## 8. Screenshots

- [ ] 8.1 Screenshots of `/extract-images-from-pdf` at 360px and 1280px, light and dark: empty, getting ready, listed, the 100 MB notice, working, result (zip and one picture), no pictures found, password, damaged with the Repair link, failed showing the `output-too-large` sentence; each checked against "Banned patterns"

## 9. Checks and review

- [ ] 9.1 No `LICENSES.md` line: no dependency or shipped data is added (confirmed by `git diff package.json package-lock.json` showing no change)
- [ ] 9.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off`, `npm audit` and `npm run spec`; all pass, with their real output in the pull request
- [ ] 9.3 Add the tool's hand checks to issue #7: the zip and pictures opened in Windows Photos, macOS Preview and the Android and iOS galleries and files apps; a real print PDF's CMYK JPG compared with the page in Adobe Reader; a real fax-scan PDF; browsers and phones; keyboard and screen reader; the page text review
- [ ] 9.4 Run the review panel (see the review-panel skill), stage 2, and resolve its findings; the pull request names the agent's choices (non-blocking owner questions N1 to N13) and the shared pieces that rode along

## Workflow follow-up

- After the pull request is merged: run `/opsx:archive` so the spec deltas join `openspec/specs/`, and record the tool in CLAUDE.md's "Where the project stands".
