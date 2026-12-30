---
status: Draft. Waiting for the owner to review this wording before the tool is called done.
---

## How to sign a PDF with a certificate

1. Choose the PDF file. You can also drop it anywhere on this page, or paste it.
2. Press “Choose a certificate file” and choose your .p12 or .pfx file. If it has a password, type it and press “Open the certificate”.
3. Check the name and dates shown, then press “Sign and download”. When the new file is ready, press Download.

## Questions

### Is my certificate uploaded?

No. The PDF is signed in your browser, on your device. The PDF, the certificate, its private key and its password are not uploaded. The page lets go of the certificate and its password once the signed file is ready, when you press Start again, or when you leave this page.

### Where do I get a certificate?

From a company or authority that issues them, or from your employer. This tool does not make one. A certificate kept on a USB token or smart card cannot be used here, because its key never leaves the device.

### Will PDF readers trust my signature?

That depends on who issued your certificate. A reader checks that the file has not changed, and then whether it knows the issuer. If it does not, it may say the signer is unknown. This tool signs with an expired certificate too, after telling you, and readers may then call the signature not valid.

### Does it check whether my certificate was cancelled, or add a trusted time?

No. Both would mean sending a request to another company’s server. The time in the signature comes from your device’s clock.

### Can I see the signature on the page?

No. It shows in the signature panel of a PDF reader. For a drawn or typed signature, use Sign PDF first, then sign here. An empty signature box in the file stays empty.

### What if the file is already signed?

The new signature is added after the end of the file, so an earlier one is still valid. If the earlier signature allows no changes, or the file is signed and also has a password or restrictions, it is turned away.

### What if the file has a password?

Type it when asked. The signed file has no password and no restrictions.

### Which certificates work?

RSA, P-256 and P-384 keys, in a .p12 or .pfx file, including files saved by older programs. Other kinds are turned away with a sentence.

### Is my original file changed?

No. Signing report.pdf gives a new file, report-signed.pdf. Your certificate is part of that file, with your name and anything else in it, such as an email address, and so are the time on your device and any issuers’ certificates. The private key is not.
