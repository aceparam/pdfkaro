# Design

1. **One trigger.** `workflow_dispatch` only. GitHub offers that on any branch, so the first job fails on any ref but `refs/heads/main`, the deploy job repeats the condition, and the environment should allow `main` only.
2. **The same commit.** `ci.yml` is called as a reusable workflow, which checks out the run's own commit; the build checks out `github.sha`. A push to `main` during a run changes neither.
3. **A build of its own.** `npm run build:cloudflare` with `SITE_ORIGIN=https://pdfkaro.org` and no argument. That command already refuses `PDFKARO_ALL_TOOLS`, `SITE_BASE` and the harness, and its search check refuses a held tool's page. The GitHub Pages preview's files are never used.
4. **The token is kept from the repo's code.** The build job installs packages and runs scripts, and has no secret. The deploy job has the secrets, no checkout, no repo code and no GitHub permission. The folder passes between them as an artifact, whose contents are public anyway.
5. **Missing or wrong settings stop it.** Before the upload the deploy job checks both secrets, then reads the project and checks that its production branch is `main` and that it has `pdfkaro.org`. The secrets belong to an environment, so they cannot be read before the deploy job without asking a required reviewer twice. So a missing one is found after CI; "Re-run failed jobs" then starts from there. One token permission, Cloudflare Pages Edit, covers both the read and the upload: the API reference for `GET /accounts/{account_id}/pages/projects/{project_name}` accepts any one of Pages Metadata Read, Pages Read and Pages Write (read 2 Jan 2027).
6. **Pinned.** The step given the token uses `cloudflare/wrangler-action` at the commit of v4.1.3 and Wrangler 4.177.0 (MIT or Apache-2.0, released 22 Dec 2026). Wrangler's own dependencies are resolved when it is installed, so they are not pinned. GitHub's own actions stay at `@v4`, as in the other workflows.
7. **No live check in the workflow.** `check:live` fails on the domain until the owner changes two Cloudflare settings, so it would turn good releases red. `DEPLOY.md` has it as a step by hand.

## Risks

- Anyone who can write to the repository can start the workflow on `main`. A required reviewer on the environment narrows that.
- An old run started again publishes its old commit. `DEPLOY.md` says so.
- If Wrangler fails after Cloudflare took the files, the run is red and the site is new. `DEPLOY.md` says to look first.
- Hostile files, page weight and WebAssembly loading: not touched.
