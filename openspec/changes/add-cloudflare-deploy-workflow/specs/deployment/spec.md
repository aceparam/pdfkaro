# deployment

## ADDED Requirements

### Requirement: Production is deployed only by hand

The deploy workflow SHALL run only when a person starts it, and only on `main`. It SHALL pass the full CI on a commit before it builds and deploys that same commit. (SPEC.md: Hosting; owner, 2 Jan 2027)

#### Scenario: A push to main

- **WHEN** a commit is pushed or merged to `main`
- **THEN** nothing is deployed to Cloudflare

#### Scenario: Started on another branch

- **WHEN** the workflow is started on any ref but `main`
- **THEN** it fails before CI, and nothing is built or deployed

#### Scenario: A check fails

- **WHEN** any CI check fails on the commit
- **THEN** nothing is built for production or deployed

### Requirement: The workflow uploads the published site

The workflow SHALL build the site new for `https://pdfkaro.org`, with held tools left out, and upload that folder to the production branch of the Pages project `pdfkaro`. The job that holds the Cloudflare token SHALL run no code from the repository. (SPEC.md: Hosting; owner, 2 Jan 2027)

#### Scenario: A tool is held

- **WHEN** a tool is marked `held: true`
- **THEN** the upload has no page, link or sitemap entry for it

#### Scenario: Settings are missing or wrong

- **WHEN** a secret is missing, the project cannot be read, its production branch is not `main`, or it does not have `pdfkaro.org`
- **THEN** the run fails with a sentence naming the problem, and nothing is uploaded
