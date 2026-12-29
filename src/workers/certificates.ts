// The certificate library for Sign with a certificate (add-certificate-signing): the few parts of node-forge that read
// a .p12 or .pfx file (ASN.1, the old Triple DES and RC2 ciphers, and the hashes its password step needs), and the
// browser's own Web Crypto for everything it can do itself (PBKDF2, AES, SHA-256 and the signature). The tool worker
// loads this file with import() only for that tool, so it is one chunk of its own, certificates-<hash>.js. The parts
// are imported one by one, never node-forge's index, which would bring its TLS, HTTP and key-making code.

import forge from 'node-forge/lib/forge.js';
import 'node-forge/lib/asn1.js';
import 'node-forge/lib/des.js';
import 'node-forge/lib/rc2.js';
import 'node-forge/lib/sha1.js';
import 'node-forge/lib/sha256.js';
import 'node-forge/lib/sha512.js';
import type { CertificateLibrary } from '../engines/certificate';

/** What the engine is given. `subtle` is undefined where the browser gives no Web Crypto (an address that is not https). */
export const certificateLibrary: CertificateLibrary = {
  forge: forge as CertificateLibrary['forge'],
  subtle: globalThis.crypto?.subtle,
  random: (size) => crypto.getRandomValues(new Uint8Array(size)),
};
