# Tasks

All work is local: no push, pull request, workflow run, install or deploy until the owner says so.

## 1. Build
- [ ] 1.1 `PDFKARO_HOST` in `astro.config.mjs`, `env.d.ts` and both Vitest settings, with unit tests of its refusals
- [ ] 1.2 `hosts.ts`, `PrivacyDraft.astro` and `privacy.astro`; every Privacy guard run on both hosts and both tool sets
- [ ] 1.3 `deploy/cloudflare/_headers`, `scripts/check-cloudflare.mjs` and its unit tests, each rule failing first
- [ ] 1.4 `scripts/build-cloudflare.mjs`, its refusals and its zip, tested; `.gitignore`, ESLint and TypeScript leave the new folder out

- [ ] 1.5 Hide About, Privacy, Changes, Known problems and Contact: `hidden` in `src/site.ts`, files not built, `check:seo` and tests

## 2. Serve and check
- [ ] 2.1 `scripts/pages-rules.mjs` and `scripts/serve-pages.mjs`, with unit tests of their answers
- [ ] 2.2 `scripts/check-live.mjs`, tested against the local server and broken copies
- [ ] 2.3 `E2E_HOST=cloudflare` for Playwright, both folder helpers, the request log and the written addresses, and a framing test

## 3. Words and checks
- [ ] 3.1 `DEPLOY.md`; the commands and the hosting decision in `CLAUDE.md`; the build in CI (not run until a push)
- [ ] 3.2 Lint, type check, unit tests, all builds and checks
- [ ] 3.3 The launch end-to-end tests on the Cloudflare build, no-upload and uniform requests included; name any browser not on the machine
- [ ] 3.4 Screenshots of the home page and a tool page with no footer at 360px and 1280px
- [ ] 3.5 Review panel, stage 2
- [ ] 3.6 Hand over the zip: path, size, number of files, SHA-256, address, and the pages not ready for launch
