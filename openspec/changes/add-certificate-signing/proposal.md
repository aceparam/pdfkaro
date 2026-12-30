# Sign with a certificate

## Why

`SPEC.md` "Tool catalogue" lists "Sign with a certificate" (`/digitally-sign-pdf`, browser, phase 3). Sign PDF draws a name on a page; it does not prove who signed or that the file is unchanged. A person with a certificate file can do both, and it can be done without sending the certificate, its key or its password anywhere.

## What Changes

- A new tool at `/digitally-sign-pdf`, fifth under "Protect". The visitor chooses one PDF and their own `.p12` or `.pfx` file, types its password, and gets `report-signed.pdf` with a PDF signature.
- It is held back (`held: true`) like every tool after Phase 1, so the published build is the same for visitors.
- A new kind of option, `certificate`: a file chosen beside the PDF, with a password of its own.
- A new package, `node-forge` 1.5.0 (BSD-3-Clause), loaded only on this page and only after a file is picked.
- The Privacy draft gains a part on certificates, shown only where the tool is.

## Capabilities

### New Capabilities

- `certificate-sign`: what the tool does with a PDF, a certificate and its password.

### Modified Capabilities

- `tool-page`: a certificate a tool needs.
- `tool-registry`: certificates are declared in the registry.
- `tool-engines`: the certificate library.
- `privacy`: a certificate and its password stay in the browser.

## Impact

- New: `src/engines/tools/certificate-sign.ts`, `certificate.ts`, `cms.ts`, `incremental.ts`; `src/workers/certificates.ts`; the page text; tests.
- Shared: the worker's messages and client, `useToolRun`, `run-job`, widget state and option rules, `ToolWorkspace`, `PictureField`, `PasswordField`, the registry's option types, `check-worker`.
- Every tool page fetches about 1.7 KB more after a pick (the shared workspace and worker files). No page changes before a pick, and nothing visitors see on a published page changes.
- The unit tests need `openssl` on the machine: it makes the test certificates and checks the signatures. No certificate or key is committed.
