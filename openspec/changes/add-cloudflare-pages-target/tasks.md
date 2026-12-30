# Tasks

The work was local until the owner approved the push (29 Dec 2026) and the pull request (30 Dec 2026). Nothing is deployed by the agent. Evidence: the full CI run on 98057792 passed, the Cloudflare step included; the owner's uploads were read back byte for byte on 22 and 23 Dec.

## 1. Build
- [x] 1.1 `PDFKARO_HOST` in `astro.config.mjs`, `env.d.ts` and both Vitest settings, with unit tests of its refusals
- [x] 1.2 `hosts.ts`, `PrivacyDraft.astro` and `privacy.astro`; every Privacy guard run on both hosts and both tool sets
- [x] 1.3 `deploy/cloudflare/_headers`, `scripts/check-cloudflare.mjs` and its unit tests, each rule failing first
- [x] 1.4 `scripts/build-cloudflare.mjs`, its refusals and its zip, tested; `.gitignore`, ESLint and TypeScript leave the new folder out

- [x] 1.5 Hide Privacy, Changes, Known problems and Contact (and About until the owner gave its words on 23 Dec; now linked, held word for word by `about.spec.ts`): `hidden` in `src/site.ts`, files not built, `check:seo` and tests

## 2. Serve and check
- [x] 2.1 `scripts/pages-rules.mjs` and `scripts/serve-pages.mjs`, with unit tests of their answers
- [x] 2.2 `scripts/check-live.mjs`, tested against the local server and broken copies
- [x] 2.3 `E2E_HOST=cloudflare` for Playwright, both folder helpers, the request log and the written addresses, and a framing test

## 3. Words and checks
- [x] 3.1 `DEPLOY.md`; the commands and the hosting decision in `CLAUDE.md`; the build in CI (not run until a push)
- [x] 3.2 Lint, type check, unit tests, all builds and checks
- [x] 3.3 The launch end-to-end tests on the Cloudflare build, no-upload and uniform requests included; name any browser not on the machine
- [x] 3.4 Screenshots of the home page and a tool page with the footer's one link at 360px and 1280px
- [x] 3.5 Review panel, stage 2 (30 Dec 2026, all six approved)
- [x] 3.6 Hand over the zip: path, size, number of files, SHA-256, address, and the pages not ready for launch

## 4. Every tool in one zip (owner, 30 Dec 2026)
- [x] 4.1 `--all-tools`, its own zip name, the refusals kept, `@launch` tags, unit tests, `DEPLOY.md`
- [x] 4.2 Browser tests on that upload (30 Dec 2026, engine code of `1187218c`: 1,778 passed; 2 failed only because the test still expected a text file to be called damaged, and passed once corrected; the 24 speed checks passed). CI builds and checks the upload but does not run them
- [x] 4.3 `PDFKARO_OFFLINE` refused, and the build in CI (from the review of 30 Dec 2026)
