# Tasks

The build, `check:*`, `weigh` and the end-to-end tests run in a scratchpad worktree with `SITE_ORIGIN` and `E2E_PORT` set to a free port from 4391 to 4397. Unit tests run one file at a time with `--maxWorkers=2`.

## 1. Registry

- [x] 1.1 Change the sentence of Split PDF, Extract pages, Delete pages, PDF to JPG, PDF to PNG, PDF to text and Extract images to end "Your file stays on your device."; add a registry test that every browser tool page says "Your file stays on your device." when its picker takes one file and "Files stay on your device." when it takes several; verify it fails on the old registry (split-pdf) and passes now.

## 2. Page and page text

- [x] 2.1 Add `public/favicon.ico` (16 by 16, 32-bit, every pixel see-through) and link it from `src/layouts/Base.astro` through `withBase`; verify Lighthouse's `errors-in-console` passes on `/` and `/merge-pdf` and Best Practices is 100.
- [x] 2.2 Trim `src/content/tools/sign-pdf.md` to 500 words or fewer without losing a fact, keeping "status: Draft" (514 to 499; the password answer keeps "the password stays in your browser").
- [x] 2.3 Add `tests/unit/page-text-length.test.ts`: one text file per published page, each 250 to 500 words; verify all 33 pass and the old Sign PDF text fails.

## 3. End-to-end tests

- [x] 3.1 Update the sentence in `pdf-to-text.spec.ts`, `pdf-to-images.spec.ts` and `extract-images.spec.ts`; add a `site.spec.ts` test that every page, the 404 page included, links one same-site icon that answers 200 as a 16 by 16 ICO with every pixel see-through.
- [x] 3.2 Add own-task 100 ms checks for PDF to JPG and Extract pages to `performance.spec.ts`; verify each passes 4 times.
- [x] 3.3 Run lint, type check, the touched unit files, `weigh`, `check:worker`, `check:csp`, `check:seo`, `check:base`, `npm run spec`, and e2e for `site.spec.ts`, `csp.spec.ts`, `uniform-requests.spec.ts` and the three touched tool specs; all pass.

## 4. Screenshots

- [x] 4.1 Screenshots at 360 px and 1280 px of `/sign-pdf`'s text and `/delete-pdf-pages`' sentence in `.github/pr-screenshots/launch-fixes/`.

## 5. Review and archive

- [ ] 5.1 Run the review panel, stage 2, and settle every must-fix finding.
- [ ] 5.2 After the pull request is merged, archive this change.
