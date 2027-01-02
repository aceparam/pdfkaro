# Putting the site on Cloudflare Pages

There are two ways, and both upload the same kind of folder to the same Pages project:

- **From GitHub**, by a workflow you start by hand. It needs setting up once. See "Release from GitHub" below.
- **By hand**, sections 1 to 4. You make one zip on your computer and upload it in the Cloudflare dashboard. It needs no GitHub connection, no API token and no Wrangler.

Nothing in this repository deploys to Cloudflare by itself: no push, merge or schedule does.

What Cloudflare's own pages say was read on 22 December 2026. Button names may change.

## Release from GitHub

`.github/workflows/deploy-cloudflare.yml` runs only when someone starts it, and only on `main`. It runs the full CI on that commit, builds the published site again for `https://pdfkaro.org` with the held tools left out, and uploads `dist-cloudflare/` to the production branch, `main`, of the Pages project `pdfkaro`. It uses GitHub's standard runner, which is free for a public repository.

### Set it up once

1. In Cloudflare, open **Workers & Pages**, then the project `pdfkaro`. Check that its production branch is `main` and that `pdfkaro.org` is under **Custom domains**. The workflow checks both again each time.
2. In Cloudflare, make a custom API token with one permission: **Account**, **Cloudflare Pages**, **Edit**. Tick **Edit** only; **Read** is not needed. Cloudflare's reference (read on 2 January 2027) says that reading a project takes any one of Pages Metadata Read, Pages Read or Pages Write, and Write is its API name for Edit. Limit the token to this one account, give it no zone or user permission, and give it an end date. Cloudflare has no narrower choice: the token can change or delete any Pages project in the account.
3. In the GitHub repository, open **Settings**, then **Environments**, and make one named exactly `cloudflare-production`. Do this before the first run: GitHub makes a missing environment by itself, with no protection. In it:
   - under **Deployment branches and tags**, choose selected branches and add `main` only;
   - add yourself as a **Required reviewer**. Without one, any workflow that reaches `main` could read the token with nobody pressing anything. Leave **Prevent self-review** off while you are the only reviewer, or you cannot approve your own release, and do not let administrators bypass the rules;
   - add two **environment secrets**: `CLOUDFLARE_API_TOKEN`, and `CLOUDFLARE_ACCOUNT_ID`, the 32 letters and digits Cloudflare shows as the account ID.

Keep the token out of repository secrets, files, issues and chats. With the branch rule only a run on `main` can read it, and with the reviewer only once you approve. If it may have leaked, delete it in Cloudflare first, then look through the project's **Deployments** for uploads you did not make.

`main` has no protection of its own (checked on 2 January 2027). A branch rule in GitHub that asks for a pull request and a passing CI check is worth adding.

### Release

1. Check that `main` holds what you want live. Read "Before launch, beside the upload" below.
2. In GitHub, open **Actions**, then **Deploy pdfkaro.org to Cloudflare Pages**, then **Run workflow**, with the branch `main`.
3. Allow about two hours for the checks and the build. Then approve the `deploy` job, after checking that it is this workflow and the commit you expect.

If any check fails, or a secret, the project, its production branch or its domain is not as expected, the run stops before the upload and the live site stays as it is. The secrets are read only after the checks and the build. Once you have fixed one, use **Re-run failed jobs**, which does not repeat them. The same button repeats a check that failed by chance, such as a speed test on a busy machine; read what failed first.

Running an old run again publishes that run's commit, not the newest one.

### Check it after the upload

The run keeps the folder it uploaded for 90 days. Check the live site against that folder, not one built on your computer. On the run's page, under **Artifacts**, download `dist-cloudflare`. In a copy of the repository at the same commit, after `npm ci`, empty or remove any `dist-cloudflare/` and unzip the download into a folder of that name. Then:

```bash
npm run check:live -- https://pdfkaro.org
```

What it checks is in "4. Check it" below. Until two settings under "Leave these off" are made, it fails: a line about network error logging, and `cache-control` lines on files such as `/robots.txt` and `/social.png`, which come from the Browser Cache TTL. Any other problem is new. Then use one tool in a real browser and save its result.

If the run failed in or after **Upload to production**, look at the project's **Deployments** before running it again: the upload may have gone through.

To go back to an earlier release, see "Old deployments" below.

### Keep the pins current

The workflow names exact versions of Wrangler and of the actions that run beside the token, and nothing updates them by itself. Look for newer versions and security notices every few months. Change them in a pull request, with the date beside Wrangler's version and the line in `LICENSES.md`.

## 1. Learn the address

Create a Pages project in the dashboard, or open the one you have, and copy the exact address it shows, such as `https://<name>.pages.dev`. Cloudflare adds letters when a name is taken, so do not guess it. The address goes into every page, so a wrong one tells search engines that your pages belong to someone else.

`https://pdfkaro.pages.dev` is another person's site. The build refuses it.

## 2. Make the zip

```bash
npm ci
```

```bash
SITE_ORIGIN=https://<the exact address> npm run build:cloudflare
```

For every tool, the two held back included (Pages per sheet and Booklet), add the words below. The zip is then `pdfkaro-all-tools-cloudflare.zip`, so the two are not mixed up. Uploading it releases the held tools, which is the owner's decision.

```bash
SITE_ORIGIN=https://<the exact address> npm run build:cloudflare -- --all-tools
```

It builds into `dist-cloudflare/`, runs every check, and writes `pdfkaro-cloudflare.zip`. It prints the number of files, a SHA-256 to compare, and the pages that are not ready for launch. If any check fails there is no zip.

## 3. Upload it

For a new project: **Workers & Pages**, **Create application**, then the **Pages** option to drag and drop your files. Give the project its name, drop `pdfkaro-cloudflare.zip`, and choose **Deploy site**.

For a project that already has a deployment: open it, choose **Create a new deployment**, then **Production**, drop the zip, and choose **Save and Deploy**.

Check that the address shown is exactly the one you built for. If it is not, build again with the right one and upload again.

A project made this way cannot be connected to Git later; you would make a new project for that.

## 4. Check it

Straight after the upload:

```bash
npm run check:live -- https://<the exact address>
```

It reads every page and program with plain requests and compares them with `dist-cloudflare/`. It fails if anything was changed, added or left out on the way, or if a header is wrong. For one deployment's own address, give the project's address second:

```bash
npm run check:live -- https://<deployment>.<name>.pages.dev https://<name>.pages.dev
```

Then use one tool in a real browser and save its result.

It cannot show that no visitor is ever given a robot check or a cookie. The Privacy page says that Cloudflare may do that.

## The site's own domain: pdfkaro.org

The owner registered it in Cloudflare on 22 December 2026. Build for it with `SITE_ORIGIN=https://pdfkaro.org`. The same upload also answers on the project's `pages.dev` addresses, which stay out of search; on `pdfkaro.org` nothing asks search engines to stay away.

1. Switch off what the next section lists, for the domain. Cloudflare's own pages say Speed Brain is on by default on the Free plan and that Web Analytics sets itself up on domains it proxies.
2. In the Pages project, upload the zip as a new production deployment.
3. Under **Custom domains**, choose **Set up a custom domain** and enter `pdfkaro.org`. For a domain already on Cloudflare it makes the DNS record itself; do not make one by hand first.
4. When it shows as active, run `npm run check:live -- https://pdfkaro.org`. It fails if any of those switches is still on.

`www.pdfkaro.org` does not work unless it is added too. If it is, redirect it to `pdfkaro.org`.

## Leave these off

Each of these adds something to the pages or to what visitors send, and would make the Privacy page untrue. Most exist only on your own domain.

- Web Analytics, and Zaraz
- Rocket Loader, Email Obfuscation and Automatic HTTPS Rewrites
- Speed Brain and Early Hints
- The managed `robots.txt` (Bot Preference Sync), which adds lines to the site's own
- Bot Fight Mode and JavaScript detections, and Under Attack mode unless the site is being attacked
- Network error logging. On a `pages.dev` address there is probably no switch for it, and the Privacy page says it may happen. Turn it off on your own domain; `check:live` fails there until you do.
- Browser Cache TTL, under **Caching**, then **Configuration**: choose **Respect Existing Headers**. Any other value can make browsers keep pages and files longer than the site asks, and `check:live` fails until it is set.

Also leave out `_worker.js`, a `functions` folder, `_redirects` and `_routes.json`. The build refuses them.

## A `pages.dev` address is a trial

The upload asks search engines to leave out every `pages.dev` address, as Cloudflare also does for each deployment's own. To launch, add your own domain under the project's **Custom domains**, build again with `SITE_ORIGIN` set to that domain, and upload the new zip. A bare domain such as `example.org` must be on Cloudflare; a subdomain such as `www.example.org` needs only a CNAME record, added after the domain is added in Pages.

Turn on an HTTPS-only (HSTS) rule only once the domain has worked for a while. It is hard to undo, so the upload does not set one.

## Before launch, beside the upload

A working upload is not a launch. The upload of 30 December 2026 adds 27 tools to the 14 already live; Pages per sheet and Booklet are held back. Still open:

- Changes, Known problems and Contact are not written, so they are not in the upload and nothing links to them. To show one, drop the `_` from its file name in `src/pages/` and set `hidden: false` and `written: true` for it in `src/site.ts`.
- The Privacy page was written from the code by the agent. Read it before the upload: its text is in `src/components/PrivacyDraft/PrivacyDraft.astro`, with the words about Cloudflare in `hosts.ts` beside it.
- The hand checks in issue #7: PDF readers, Safari, Firefox, Edge, phones and a screen reader.
- The licence.

## Old deployments

To go back, open the project's **Deployments**, find the earlier production deployment, and choose **Rollback to this deployment** in its menu. Cloudflare deletes deployments older than 30 days, except the 100 newest. Uploading the earlier zip again does the same, and so does uploading an earlier run's `dist-cloudflare` download by hand as a new production deployment. Then run `check:live` against that release's folder.

Going back changes nothing in GitHub. Put `main` right before the next release, or it publishes the fault again.

Every deployment keeps its own public address. After an upload that fixes a security fault, delete the older deployments in the project's list. If you went back because of a security fault, delete the faulty deployment too, and do not run its workflow run again or upload its download.

Browsers keep the programs for up to a day (`Cache-Control` in `deploy/cloudflare/_headers`). Their names change whenever they change, so a new upload is seen at once.
