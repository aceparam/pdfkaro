# Tasks

## 1. Engine

- [x] 1.1 Vet and pin `node-forge`; add its line to `LICENSES.md`
- [x] 1.2 `certificate.ts`: a bounded, strict reader for `.p12` and `.pfx` files
- [x] 1.3 `cms.ts`: the signed message, RSA and EC
- [x] 1.4 `incremental.ts`: the signature field and cross-reference section after the file's own bytes
- [x] 1.5 `tools/certificate-sign.ts`: reading, the certificate's own reading, the job, and its check before the file is given
- [x] 1.6 Unit tests with `openssl`, Node, `qpdf --check` and every fixture

## 2. Page

- [x] 2.1 Registry: the `certificate` option kind and the held entry
- [x] 2.2 State, option rules, `useToolRun`, worker messages and client
- [x] 2.3 `ToolWorkspace`, with `PictureField` and `PasswordField`
- [x] 2.4 Page text and the Privacy draft's part

## 3. Checks

- [x] 3.1 `check:worker`, the lists of built files
- [x] 3.2 End-to-end tests, with the no-upload test and the uniform requests of the page
- [x] 3.3 Screenshots at 360 and 1280 pixels wide, looked at
- [ ] 3.4 By hand: the signature panel in Adobe Reader and Preview; Firefox, Safari and phones; a screen reader; a real issuer's certificate
- [ ] 3.5 The owner's review of the page text and the Privacy draft's part
