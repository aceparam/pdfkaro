# Tasks

## 0. Before building

- [ ] 0.1 Put owner questions 3 (character maps for this page) and 4 (`/ActualText`) to the owner at stage 1 and record the answers in proposal.md and CLAUDE.md's owner decisions; if either is answered "b", update proposal, specs, design and these tasks first (design decision 14), before any code. Verified by the change validating with `npm run spec` after the update

## 1. Registry entry and shared pieces

- [ ] 1.1 Add the `pdf-to-text` entry after `pdf-to-images` in `src/tools/registry.ts`, with the page, words, `noSmaller`, result notes and related tools of design decision 1, and the "Convert from PDF" hub words; the registry, catalogue, SEO and site tests pass with the entry at PDF to text's catalogue place (phase 2, after PDF to PNG), the hub listing three pages, the title and description limits, and four related links shown
- [ ] 1.2 `txt` in `outputExtensions` and `outputType('txt')` as `text/plain;charset=utf-8` in `src/widget/format.ts`; format and message tests: `report.pdf` gives `report.txt` typed as UTF-8 text, every other tool's names and types unchanged, `isZipNaming` still refusing extensions outside the list
- [ ] 1.3 The `too-much-text` failure kind in `src/widget/state.ts`, the `failed` message guard and `src/widget/failures.ts`, its sentence built from `maxTextBytes`; failure and message tests, other kinds' sentences unchanged

## 2. Engine

- [ ] 2.1 In `src/engines/thumbnail.ts`: `text(page, take)` on the open document (design decision 3): `streamTextContent` read chunk by chunk under the guard, items turned into `TextPiece`s, the stream cancelled when `take` throws, `cleanup()` in a `finally`; `streamTextContent` optional in `PdfjsModule`'s page type; thumbnail tests show `render`, `draw` and `measure` unchanged
- [ ] 2.2 Write `src/engines/tools/pdf-to-text.ts`: `loads`, `inspect = inspectPdf`, `run` as design decision 4, and the plain steps of decisions 5 to 8 (lines, right-to-left order, presentation forms, marking, tidying, page lines, the budget with `TooMuchText`, `hasText`); verified by the unit tests of group 3 and the type check

## 3. Engine unit tests

- [ ] 3.1 `tests/unit/pdf-to-text.test.ts`, plain steps without PDF.js: line joining on `eol`; right-to-left lines ordered by `x` (Arabic, Arabic with digits and a Latin word, a mixed line kept, ties kept), left-to-right lines kept; presentation forms to letters and Chinese full-width punctuation kept; U+0000, other controls, U+FFFE/FFFF and lone surrogates to U+FFFD; CR and LF inside a piece; trailing spaces, empty-line runs and page edges; page lines for every page; UTF-8 with no byte order mark and no CR; `hasText` with white space only and with U+FFFD; the budget refusing before a line ends and after many lines, with `TooMuchText`
- [ ] 3.2 The engine through the real PDF.js and the fixed helper data on every PDF file in `tests/fixtures/`, recording each outcome in the fixtures README under a new "PDF to text" section: `text.pdf` and `restricted.pdf` word for word; `pages-500.pdf` with 500 page lines and its time; `password.pdf` with `open-sesame`; `multilingual.pdf` with Chinese and English word for word, Arabic in plain letters and right-to-left order, U+FFFD where letters are missing, and no U+0000; `chinese-unembedded.pdf`, `scanned.pdf` and `compress-json-bomb.pdf` giving no file, and no request outside memory; `form.pdf` without the field value; `flatten-kinds.pdf` with both `SECRET-UNDER` lines; `mixed.pdf`'s four labels; the three damaged files refused by `inspect`; and crafted files, recorded: invisible text (render mode 3) over a picture, white text, text outside the crop box, text clipped away, text in a layer that is off; and `make-large.mjs`'s 100 MB file by hand with its time and peak
- [ ] 3.3 Hostile files, crafted in the test: a small file drawing one form of text a very large number of times stops with `TooMuchText` (a small budget in the test; its time and peak at the real 256 MiB recorded), the stream cancelled; one line of millions of pieces counted before it ends; a stand-in PDF.js worker that stops while text is read fails the job at once; a stand-in PDF.js without `streamTextContent` fails with its sentence; `cleanup` called after each page; the 120,000-page file from `make-many-pages.mjs` by hand, time and peak recorded
- [ ] 3.4 `engine-loads-*` tests run the new engine against every fixture within its declared sets, and `engines-match-registry` finds it

## 4. Worker wiring

- [ ] 4.1 `check-worker.mjs` and `page-weight.mjs`: the engine is its own late file, holds its own sentences, imports no other tool, and pulls in no qpdf, pdf-lib or `fflate` code; `npm run build`, `npm run weigh` and `npm run check:worker` pass, with the page's weight and the engine's size recorded

## 5. Page and page text

- [ ] 5.1 Check `/pdf-to-text` renders its heading, sentence, title, description and, once a file is listed, its main button; the home page and the "Convert from PDF" hub list it after PDF to PNG; `npm run check:seo` and `check:csp` pass
- [ ] 5.2 Write `src/content/tools/pdf-to-text.md` as design decision 11 lists, 250 to 500 words, marked as a draft; check it and the widget words against "Banned patterns" and "How the words should read"
- [ ] 5.3 Add the Privacy draft sentence of design decision 11; `tests/unit/privacy-page.test.ts` passes and the page stays `noindex`

## 6. End-to-end test

- [ ] 6.1 `tests/e2e/pdf-to-text.spec.ts` at 360px and 1280px: the page's words; choosing a file, a second file replacing it, not a PDF; `text.pdf` converted, the download named `text.txt`, typed as UTF-8 text, its bytes decoded and checked (page lines, a line word for word, no byte order mark, no CR); "Page n of m" and Cancel; `password.pdf` with right and wrong passwords; `restricted.pdf` with no password asked; `damaged-xref.pdf` with the Repair PDF link; `scanned.pdf` giving "No text was found in this file." with focus on it and its advice read with it; an engine-load failure; the 100 MB notice; `pages-500.pdf` with no task of our own code over 100 ms (`performance.spec.ts`); the other tools' end-to-end tests still pass

## 7. No-upload and uniform-requests tests

- [ ] 7.1 The tool's no-upload test: its exact allowlist from the build, with positive checks that qpdf (at the pick), PDF.js and the engine were fetched and `fflate` and pdf-lib were not; runs on `rich.pdf` under a telling name, `tagged.pdf` and `password.pdf` with its password; no request, header, console line or title holds the name, stem, password, bookmark titles, attachment name, `SECRET-` markers, a line of the file's text or a fixture font name; nothing stored, address with no query or hash
- [ ] 7.2 `/pdf-to-text` in `uniform-requests.spec.ts` and `tool-files.ts`: the same files after picks of `text.pdf`, `damaged-xref.pdf`, `password.pdf`, `not-a-pdf.pdf` and `multilingual.pdf`, and after jobs that give a file and no file (`scanned.pdf`, `expect: 'no-file'`); `csp.spec.ts` runs a PDF to text job with no policy violation

## 8. Screenshots

- [ ] 8.1 Screenshots of `/pdf-to-text` at 360px and 1280px, light and dark: empty, getting ready, listed, working, result, no text found, password, damaged with the Repair link, failed; check 200% text and that nothing scrolls sideways

## 9. Checks and review

- [ ] 9.1 No `LICENSES.md` line: no dependency or shipped data added (unless 0.1 chose character maps, then its line is added and checked against `pdfjs-dist`'s `cmaps/LICENSE`)
- [ ] 9.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh`, `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off`, `npm audit` and `npm run spec`; all pass, with the real output in the pull request
- [ ] 9.3 Add the tool's hand checks to issue #7: the text file opened in Notepad, TextEdit and the Android and iOS files apps; the multilingual file's text read by a reader of each script; a real scan made searchable; a real right-to-left document; browsers and phones; keyboard and screen reader
- [ ] 9.4 Run the review panel (see the review-panel skill), stage 2, and resolve its findings. The pull request names the agent's choices (page lines, LF and no byte order mark, the right-to-left rule, presentation forms, U+FFFD marking, the 256 MiB stop, the names), the three shared pieces riding along, repeats owner questions 1 to 11 with their defaults, and does not call the tool done while its hand checks and page text review are open

## Workflow follow-up

- After the pull request is merged: archive the change (`/opsx:archive`), add the entry to "Where the project stands" in CLAUDE.md, and move the answered owner questions to "Owner decisions" and the open ones to "Questions waiting for the owner".
