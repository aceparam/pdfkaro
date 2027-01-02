# Tasks

- [x] 1. `.github/workflows/deploy-cloudflare.yml`
- [x] 2. `DEPLOY.md`, `CLAUDE.md` and `LICENSES.md`
- [x] 2b. `tests/unit/deploy-workflow.test.ts`, each rule seen failing on a broken copy
- [x] 3. Without installing anything: read the workflow as YAML, check its shell, run the configuration check against a stand-in for Cloudflare's answer, and run the build command's refusal rules, taken out of its file because `fflate` is not installed; run the guard test through a small stand-in for Vitest
- [ ] 4. With packages installed: `npm run lint`, `npm run check`, `npm test`, `npm run build:cloudflare` and `npm run spec`
- [ ] 5. Review panel (stage 1 and 2 questions read together on 2 Jan 2027, after the build, not before it), then the pull request
- [ ] 6. Owner: make the environment, token and secrets, start the first run, and check it with `check:live`
