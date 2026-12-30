# deployment

## ADDED Requirements

### Requirement: One command makes the Cloudflare upload

`npm run build:cloudflare` SHALL build the launch site into a folder of its own and make one zip for Cloudflare Pages Direct Upload, with the site's files at its root. It SHALL need no account, credential, network request or added package, and SHALL deploy nothing. (SPEC.md: Hosting; owner, 22 Dec 2026)

#### Scenario: A real address is given

- **WHEN** it runs with `SITE_ORIGIN` set to a plain `https` origin
- **THEN** every absolute address uses that origin, every built-site check passes, and the zip holds the folder's files and nothing else

#### Scenario: A build that must not be uploaded

- **WHEN** `SITE_ORIGIN` is missing, a localhost address or an address known to belong to someone else, or a sub-path, the test pages, offline support or an argument it does not know is asked for, or `PDFKARO_ALL_TOOLS` is set by hand
- **THEN** the command stops with a sentence and makes no zip

#### Scenario: Every tool is asked for

- **WHEN** it runs with exactly `--all-tools`
- **THEN** it packs every declared tool, held ones included, into a zip of another name, `pdfkaro-all-tools-cloudflare.zip`, says how many tools and pages it holds, and passes the same checks; uploading that zip releases the held tools, which only the owner decides

#### Scenario: A check fails

- **WHEN** any check of the built folder fails
- **THEN** the command fails, and no zip from this or an earlier run is left

#### Scenario: Owner pages are not written

- **WHEN** a footer page is still a placeholder or a draft
- **THEN** the zip is made, and the command names each such page as not ready for launch

### Requirement: The upload holds only what belongs in it

The check SHALL fail on more than 1,000 files, a file over 25 MiB, a file Cloudflare would run or treat as redirects or routes, a dotfile, link, source map or unlisted file type, a path of the build machine, a file under `_astro/` with no hash in its name, or a missing 404 page. (SPEC.md: Hosting)

#### Scenario: A file grows too large

- **WHEN** a built file passes 25 MiB
- **THEN** the check fails and names it

#### Scenario: Scripts are the ones already tested

- **WHEN** the Cloudflare folder and the ordinary published build are compared
- **THEN** their `_astro/` files are the same, byte for byte

### Requirement: Headers the host sends

The upload SHALL carry a `_headers` file that refuses framing, stops type guessing, lets browsers keep files with a hash in their name for a day, and asks search engines to leave out every `pages.dev` address. It SHALL NOT loosen the page's own Content Security Policy. (SPEC.md: Privacy, limits and security, Whole site)

#### Scenario: Another site frames a page

- **WHEN** a page of the Cloudflare site is put in a frame on another site
- **THEN** the browser refuses to show it

#### Scenario: A tool runs under the headers

- **WHEN** a tool's job runs on the site served with these headers
- **THEN** it gives the same result as without them, with no policy violation in the page or its workers

### Requirement: A trial address is not a launch

For a `pages.dev` address the command and `DEPLOY.md` SHALL say that the upload is a trial that search engines are asked to leave out, and that launch needs the owner's domain and a new build. (SPEC.md: Site-wide; Open decisions, Domain)

#### Scenario: The project's address

- **WHEN** the site is built for `https://pdfkaro-cen.pages.dev`
- **THEN** the command says so beside the list of pages not ready for launch

### Requirement: The published address is checked

`npm run check:live` SHALL read a published address with plain `GET` requests and fail on a page or program that differs from the built file, a wrong or missing header, a cookie, an added `Speculation-Rules` or `Link` header, an uncompressed program or a canonical address other than the expected one. Error-reporting headers SHALL fail it on an own domain and be named on `pages.dev`. It SHALL change nothing. (SPEC.md: Whole site)

#### Scenario: Cloudflare adds a script

- **WHEN** a served page holds anything the built page does not
- **THEN** the check fails and names the page
