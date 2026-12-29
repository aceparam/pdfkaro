// The certificate library for Sign with a certificate (add-certificate-signing): the few parts of node-forge that read
// a .p12 or .pfx file (ASN.1, the old Triple DES and RC2 ciphers, and the hashes its password step needs), and the
// browser's own Web Crypto for everything it can do itself (PBKDF2, AES, SHA-256 and the signature). The tool worker
// loads this file with import() only for that tool, so it is one chunk of its own, certificates-<hash>.js. The parts
// are imported one by one, never node-forge's index, which would bring its TLS, HTTP and key-making code.
/*!
 * Parts of node-forge 1.5.0, unchanged but for being bundled and shortened, used under this licence:
 *
 * New BSD License (3-clause)
 * Copyright (c) 2010, Digital Bazaar, Inc.
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *     - Redistributions of source code must retain the above copyright
 *       notice, this list of conditions and the following disclaimer.
 *     - Redistributions in binary form must reproduce the above copyright
 *       notice, this list of conditions and the following disclaimer in the
 *       documentation and/or other materials provided with the distribution.
 *     - Neither the name of Digital Bazaar, Inc. nor the
 *       names of its contributors may be used to endorse or promote products
 *       derived from this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
 * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
 * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL DIGITAL BAZAAR BE LIABLE FOR ANY
 * DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
 * (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
 * ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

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
