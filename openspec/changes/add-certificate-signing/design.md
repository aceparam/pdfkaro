# Design

## Context

A PDF signature is a CMS message stored inside the file, over every byte except its own place. The visitor's key sits in a PKCS#12 file, encrypted with a password. qpdf cannot sign, and any rewrite of a signed file breaks its signatures.

## Decisions

### 1. node-forge 1.5.0, pinned

Compared with `pkijs` and `asn1js`: those bring several packages and do not read the old RC2 and Triple DES files many issuers still give out. `node-forge` has no runtime dependencies, is BSD-3-Clause (or GPL-2.0; we take BSD), is still released, and 1.5.0 has no advisory known to npm on 29 Dec 2026. 1.6.0 came out the same day, so it was not taken. The files used were read: no request, no `eval`. Only its ASN.1 reader and old ciphers and hashes are built in, with our own strict reader on top (`certificate.ts`). It is used to read the certificate file. Web Crypto derives newer keys, decrypts AES and makes the signature; the private key is imported as not extractable.

node-forge's `estimateCores` holds a `new Worker` that nothing here calls. `check:worker` allows that one place in that one file, and refuses any source that names `estimateCores`.

### 2. What the signature is

`/Filter /Adobe.PPKLite`, `/SubFilter /adbe.pkcs7.detached`, SHA-256, one signer. Signed attributes: content type, message digest and signing certificate (version 2). RSA keys sign with PKCS#1 v1.5, P-256 and P-384 with ECDSA. The certificates in the file that lead to the issuer go in too. The time is `/M`, from the device's clock; the page says so. Before the file is given back, the engine checks the signature with the certificate's public key and checks the file with qpdf.

### 3. Added after the file, not a rewrite

`incremental.ts` adds new objects and a cross-reference section of the same kind as the file's newest one. The visitor's bytes come first, unchanged, so an earlier signature still checks. The signature field has no size and is on page 1, so nothing is drawn.

A file with a password or restrictions, or one whose end cannot be added to safely, is first written again by qpdf (`plainCopy`), with neither. If such a file is already signed, that copy would break the signature, so it is turned away at reading. So is a file whose earlier signature allows no changes.

### 4. Reading a hostile certificate file

The file is at most 1 MiB. Its parts nest at most 32 deep, and it holds at most 8 keys and 32 certificates. Key-stretching rounds are at most 2,000,000 for the old scheme and 10,000,000 for the new, counted before any work. The checksum over the file is checked before anything is opened. Errors are fixed kinds; none holds a byte, a name or the password.

### 5. What is turned away, and what is only warned about

Turned away with a sentence: a file that is no certificate, a key kind or protection not read here (P-521, RSA-PSS, AES-192, PBMAC1), no key, and a certificate whose own usage rules out signing. An expired or not yet valid certificate signs, after a notice: readers judge that, and hiding or refusing it would not be honest.

### 6. The option

`certificate` is an option kind holding words only. `PictureField` draws the file button and `PasswordField` the password, so there is no new component. The password field is uncontrolled, so the password is never in the markup. A certificate with an empty password asks for none.

The worker reads one thing at a time. Choosing another certificate while one is being read ends that worker once its files have arrived and starts another, which can fetch the reading files again: the same named exception as for a placed item's picture.

### 7. How long the page holds it

The certificate's bytes and password live in refs in `useToolRun`, never in state. They are kept through Cancel, a failure and another PDF, and forgotten when a job gives a file, on "Start again", when the last PDF is removed, when another certificate is chosen or it is left out, and when the page is left. The worker ends after each job.

### 8. No request for time or revocation

A timestamp server and a revocation check would each send a request to another company. The page says neither is done.

### 9. Next step

Every tool here that gives a PDF writes it again and breaks the signature, so the only next step is PDF to JPG, and a result note says why.

## Known limits

- The signature is not drawn on a page, and an empty signature box in the file stays empty.
- Whether a reader trusts it depends on the issuer. Adobe Reader, Preview and other readers have not been tried by hand; `openssl`, Node and Poppler's `pdfsig` were.
- Keys on a USB token or smart card, or in the system's store, cannot be used.
- The certificate, with the name in it, can be read by anyone who has the file.
- XFA forms and files with usage rights have not been tried with real files.
- With no timestamp, some readers stop calling the signature valid once the certificate expires.
