# Add a hand-started deploy workflow

## Why

The owner uploads each release to Cloudflare Pages by hand. On 2 Jan 2027 the owner asked for a GitHub Actions workflow that does the upload, "deliberately manual (workflow_dispatch on main only), never automatic on push", after the existing CI on the same commit. It implements `SPEC.md` "Hosting". It is not a tool and has no phase or catalogue position.

## What Changes

- A new workflow, `.github/workflows/deploy-cloudflare.yml`: CI, a new build for `https://pdfkaro.org` with held tools left out, then an upload of `dist-cloudflare/` to the production branch of the Pages project `pdfkaro` with Cloudflare's own action.
- `DEPLOY.md` gains setup, release, check and roll back steps. Uploading by hand stays.

## Capabilities

### New Capabilities

- `deployment`: adds the workflow's rules to the capability `add-cloudflare-pages-target` introduces. Archive that change first.

## Impact

- No page, script, engine, header or package of the site changes, and no request is added. Files are still processed in the browser.
- Wrangler runs on GitHub's runner only; it is not added to `package.json`. `LICENSES.md` names it and its action.
- Out of scope: making the token, secrets or environment, running the workflow, any account setting, releasing held tools.
- Owner questions touched: none settled. The licence is still open. The free runner and the environment's rules rely on the repository being public, as it was on 2 Jan 2027; nothing about that changes.
