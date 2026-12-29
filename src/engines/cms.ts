// The signature a PDF holds (add-certificate-signing): a detached CMS SignedData (RFC 5652) over the document's bytes,
// with SHA-256, the signer's certificate and the ones that vouch for it, and the hash of the signer's certificate
// inside what is signed (RFC 5035), so the certificate cannot be swapped. No signing time is put here (the PDF's own
// /M holds it, from the visitor's clock) and no timestamp: a timestamp server would have to be asked.

import { binary, bytesOf, der, signWith, type Signer } from './certificate';

const sequence = (...parts: string[]) => der(0x30, parts.join(''));
const objectId = (body: string) => der(6, body);
const nul = der(5, '');
// Object ids, as their DER bodies.
const sha256 = objectId('\x60\x86\x48\x01\x65\x03\x04\x02\x01');
const data = objectId('\x2a\x86\x48\x86\xf7\x0d\x01\x07\x01');
const signedData = objectId('\x2a\x86\x48\x86\xf7\x0d\x01\x07\x02');
const contentType = objectId('\x2a\x86\x48\x86\xf7\x0d\x01\x09\x03');
const messageDigest = objectId('\x2a\x86\x48\x86\xf7\x0d\x01\x09\x04');
const signingCertificateV2 = objectId('\x2a\x86\x48\x86\xf7\x0d\x01\x09\x10\x02\x2f');
const sha256WithRsa = objectId('\x2a\x86\x48\x86\xf7\x0d\x01\x01\x0b');
const ecdsaWithSha256 = objectId('\x2a\x86\x48\xce\x3d\x04\x03\x02');

const digestAlgorithm = sequence(sha256, nul);

/** A whole number from `bytes`, as DER writes one: no spare zeros, and one zero before a high first bit. */
function integer(bytes: string): string {
  let at = 0;
  while (at < bytes.length - 1 && bytes.charCodeAt(at) === 0) at++;
  const body = bytes.slice(at);
  return der(2, body.charCodeAt(0) > 127 ? `\0${body}` : body);
}

/** Web Crypto's ECDSA answer (two numbers of one size, end to end) as CMS holds it: a DER pair. */
export function ecdsaDer(raw: string): string {
  const half = raw.length / 2;
  return sequence(integer(raw.slice(0, half)), integer(raw.slice(half)));
}

/** What is signed about the document, in the order DER asks of a set. */
export function signedAttributes(documentDigest: string, certificateDigest: string): string {
  return [
    sequence(contentType, der(0x31, data)),
    sequence(messageDigest, der(0x31, der(4, documentDigest))),
    sequence(signingCertificateV2, der(0x31, sequence(sequence(sequence(der(4, certificateDigest)))))),
  ]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .join('');
}

/** The signature for a document whose SHA-256 is `documentDigest`, made and then checked with the certificate's own public key. */
export async function signDigest(subtle: SubtleCrypto, signer: Signer, documentDigest: string): Promise<string> {
  const certificateDigest = binary(new Uint8Array(await subtle.digest('SHA-256', bytesOf(signer.certificate.raw))));
  const attributes = signedAttributes(documentDigest, certificateDigest);
  // Signed as a set; written below under the tag [0], as RFC 5652 (5.4) asks.
  const toSign = bytesOf(der(0x31, attributes));
  const made = await subtle.sign(signWith(signer.algorithm), signer.key, toSign);
  if (!(await subtle.verify(signWith(signer.algorithm), signer.publicKey, made, toSign))) throw new Error('The signature did not pass its check.');
  const raw = binary(new Uint8Array(made));
  const signature = signer.algorithm === 'RSA' ? raw : ecdsaDer(raw);
  const signatureAlgorithm = signer.algorithm === 'RSA' ? sequence(sha256WithRsa, nul) : sequence(ecdsaWithSha256);
  const signerInfo = sequence(
    der(2, '\x01'),
    sequence(signer.certificate.issuer, signer.certificate.serial),
    digestAlgorithm,
    der(0xa0, attributes),
    signatureAlgorithm,
    der(4, signature),
  );
  const certificates = [signer.certificate, ...signer.chain].map((each) => each.raw).join('');
  return sequence(signedData, der(0xa0, sequence(der(2, '\x01'), der(0x31, digestAlgorithm), sequence(data), der(0xa0, certificates), der(0x31, signerInfo))));
}

/** The most bytes a signature by this signer can take: its certificates, its largest signature, and room for the rest. */
export function signatureRoom(signer: Signer): number {
  let certificates = 0;
  for (const each of [signer.certificate, ...signer.chain]) certificates += each.raw.length;
  const { publicKey } = signer.certificate;
  const signature = publicKey?.kind === 'RSA' ? publicKey.n.length : 120;
  return certificates + signature + signer.certificate.issuer.length + signer.certificate.serial.length + 512;
}
