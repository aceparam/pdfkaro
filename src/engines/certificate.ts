// Reads a visitor's certificate file (.p12 or .pfx, PKCS#12, RFC 7292) and gives the one key and certificate to sign
// with (Sign with a certificate, add-certificate-signing). The file is untrusted: its size, its nesting, how many keys
// and certificates it holds, and the work its password step may ask for are all bounded before that work is done.
// node-forge reads the ASN.1 and runs the old Triple DES and RC2 ciphers; the browser's Web Crypto does the rest.
//
// The password and the key never go into an error, a log or a message: every error here is one of a few fixed words.

import { markUnnamed } from '../widget/marks';

/** One ASN.1 value as node-forge reads it: text holds one byte a character. */
export type Asn1 = { tagClass: number; type: number; constructed: boolean; value: string | Asn1[]; receivedBytes?: string };
type ForgeBuffer = { getBytes(): string; length(): number; data: string };
type Hash = { start(): Hash; update(bytes: string): Hash; digest(): ForgeBuffer; digestLength: number; blockLength: number };
type Decipher = { start(iv: string): void; update(input: ForgeBuffer): void; finish(): boolean; output: ForgeBuffer };

/** The parts of node-forge used here, and the browser's Web Crypto. Filled in by the worker or a test. */
export type CertificateLibrary = {
  forge: {
    asn1: {
      fromDer(bytes: string, options: { strict: boolean; parseAllBytes: boolean; decodeBitStrings: boolean; maxDepth: number }): Asn1;
      derToOid(bytes: string): string;
      oidToDer(oid: string): ForgeBuffer;
      utcTimeToDate(text: string): Date;
      generalizedTimeToDate(text: string): Date;
    };
    md: { sha1: { create(): Hash }; sha256: { create(): Hash }; sha384: { create(): Hash }; sha512: { create(): Hash } };
    des: { createDecryptionCipher(key: string): Decipher };
    rc2: { createDecryptionCipher(key: string, bits: number): Decipher };
    util: { createBuffer(bytes: string): ForgeBuffer };
  };
  subtle: SubtleCrypto | undefined;
  /** Random bytes, from the browser. */
  random(size: number): Uint8Array;
};

/** The largest certificate file read. A real one is a few KB; with a long chain, tens of KB. */
export const maxCertificateFile = 1024 * 1024;
/** The deepest nesting read in it. */
const maxDepth = 32;
/** The most keys and certificates looked at. */
export const maxKeys = 8;
export const maxCertificates = 32;
/** The most rounds of the old password step (run in script, about 1.5 µs each) and of PBKDF2 (run by the browser). */
export const maxOldRounds = 2_000_000;
export const maxRounds = 10_000_000;
/** The most characters of a certificate's name shown on the page. */
export const nameLength = 120;

/** Why a certificate file gives nothing to sign with. The worker posts the kind alone. */
export type CertificateProblem = 'needs-password' | 'wrong-password' | 'damaged' | 'unsupported' | 'no-key' | 'not-for-signing';
export class CertificateRefused extends Error {
  override name = 'CertificateRefused';
  constructor(readonly kind: CertificateProblem) {
    super('The certificate file cannot be used.');
  }
}

/** The key and certificate to sign with. The key can be used, never read back out. */
export type Signer = {
  key: CryptoKey;
  publicKey: CryptoKey;
  algorithm: 'RSA' | 'EC';
  /** The certificate as it was in the file, then the ones that vouch for it, nearest first. */
  certificate: Certificate;
  chain: Certificate[];
};

export type Certificate = {
  /** The whole certificate, byte for byte. */
  raw: string;
  /** Its issuer's name and its own, and its serial number, each byte for byte with its header. */
  issuer: string;
  subject: string;
  serial: string;
  name: string;
  issuerName: string;
  /** In milliseconds. */
  from: number;
  until: number;
  maySign: boolean;
  authority: boolean;
  spki: string;
  /** Its public key: RSA's two numbers, or a point on a curve. */
  publicKey: { kind: 'RSA'; n: string; e: string } | { kind: 'EC'; curve: 'P-256' | 'P-384'; x: string; y: string } | undefined;
};

const universal = 0;
const context = 0x80;
const oid = {
  data: '1.2.840.113549.1.7.1',
  encryptedData: '1.2.840.113549.1.7.6',
  keyBag: '1.2.840.113549.1.12.10.1.1',
  shroudedKeyBag: '1.2.840.113549.1.12.10.1.2',
  certBag: '1.2.840.113549.1.12.10.1.3',
  x509: '1.2.840.113549.1.9.22.1',
  pbes2: '1.2.840.113549.1.5.13',
  pbkdf2: '1.2.840.113549.1.5.12',
  rsa: '1.2.840.113549.1.1.1',
  ec: '1.2.840.10045.2.1',
} as const;
/** The old PKCS#12 ciphers: which one, and its key's bytes. */
const oldCiphers: Record<string, { cipher: 'des' | 'rc2'; key: number }> = {
  '1.2.840.113549.1.12.1.3': { cipher: 'des', key: 24 },
  '1.2.840.113549.1.12.1.4': { cipher: 'des', key: 16 },
  '1.2.840.113549.1.12.1.5': { cipher: 'rc2', key: 16 },
  '1.2.840.113549.1.12.1.6': { cipher: 'rc2', key: 5 },
};
const hashes: Record<string, 'sha1' | 'sha256' | 'sha384' | 'sha512'> = {
  '1.3.14.3.2.26': 'sha1',
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};
const hmacs: Record<string, string> = {
  '1.2.840.113549.2.7': 'SHA-1',
  '1.2.840.113549.2.9': 'SHA-256',
  '1.2.840.113549.2.10': 'SHA-384',
  '1.2.840.113549.2.11': 'SHA-512',
};
const newCiphers: Record<string, { cipher: 'aes' | 'des'; key: number }> = {
  '2.16.840.1.101.3.4.1.2': { cipher: 'aes', key: 16 },
  '2.16.840.1.101.3.4.1.42': { cipher: 'aes', key: 32 },
  '1.2.840.113549.3.7': { cipher: 'des', key: 24 },
};
const curves: Record<string, { name: 'P-256' | 'P-384'; bytes: number }> = {
  '1.2.840.10045.3.1.7': { name: 'P-256', bytes: 32 },
  '1.3.132.0.34': { name: 'P-384', bytes: 48 },
};

const damaged = () => new CertificateRefused('damaged');
const unsupported = () => new CertificateRefused('unsupported');

/** Bytes as text with one byte a character, in pieces, so a long one never overflows the call. */
export function binary(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return text;
}
export function bytesOf(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at);
  return bytes;
}
/** One DER value: its tag, its length, then `body`. */
export function der(tag: number, body: string): string {
  const size = body.length;
  if (size < 128) return String.fromCharCode(tag, size) + body;
  let length = '';
  for (let left = size; left > 0; left = Math.floor(left / 256)) length = String.fromCharCode(left % 256) + length;
  return String.fromCharCode(tag, 0x80 | length.length) + length + body;
}
const base64url = (text: string) => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const trimZeros = (text: string) => {
  let at = 0;
  while (at < text.length - 1 && text.charCodeAt(at) === 0) at++;
  return text.slice(at);
};

const isSequence = (node: Asn1 | undefined): node is Asn1 & { value: Asn1[] } => node !== undefined && node.tagClass === universal && node.type === 16 && Array.isArray(node.value);
const isContext = (node: Asn1 | undefined, number: number): node is Asn1 => node !== undefined && node.tagClass === context && node.type === number;

/** A reader over one library: what a file holds, by shape, refusing anything else as damaged. */
function reader({ forge }: CertificateLibrary) {
  const parse = (bytes: string): Asn1 => {
    try {
      return forge.asn1.fromDer(bytes, { strict: true, parseAllBytes: true, decodeBitStrings: false, maxDepth });
    } catch {
      throw damaged();
    }
  };
  const items = (node: Asn1 | undefined): Asn1[] => {
    if (!node || !Array.isArray(node.value)) throw damaged();
    return node.value;
  };
  const sequence = (node: Asn1 | undefined): Asn1[] => {
    if (!isSequence(node)) throw damaged();
    return node.value;
  };
  const text = (node: Asn1 | undefined, type: number): string => {
    if (!node || node.tagClass !== universal || node.type !== type || typeof node.value !== 'string') throw damaged();
    return node.value;
  };
  const objectId = (node: Asn1 | undefined): string => {
    try {
      return forge.asn1.derToOid(text(node, 6));
    } catch {
      throw damaged();
    }
  };
  /** An octet string's bytes; one in pieces (BER) is joined. `parse` holds the nesting to `maxDepth`. */
  const octets = (node: Asn1 | undefined, tagClass = universal, type = 4): string => {
    if (!node || node.tagClass !== tagClass || node.type !== type) throw damaged();
    if (typeof node.value === 'string') return node.value;
    return node.value.map((part) => octets(part)).join('');
  };
  /** A whole number from 0 to 2^31 - 1. */
  const whole = (node: Asn1 | undefined): number => {
    const bytes = text(node, 2);
    if (bytes.length === 0 || bytes.length > 4 || bytes.charCodeAt(0) > 127) throw unsupported();
    let value = 0;
    for (let at = 0; at < bytes.length; at++) value = value * 256 + bytes.charCodeAt(at);
    return value;
  };
  return { parse, items, sequence, text, objectId, octets, whole };
}
type Reader = ReturnType<typeof reader>;

/** The rounds one file's password steps may still take: spent before each step starts. */
class Rounds {
  private old = maxOldRounds;
  private browser = maxRounds;
  spendOld(rounds: number) {
    this.old -= rounds;
    if (this.old < 0) throw unsupported();
  }
  spendBrowser(rounds: number) {
    this.browser -= rounds;
    if (this.browser < 0) throw unsupported();
  }
}

/** The old PKCS#12 password step (RFC 7292, appendix B): `size` bytes for `purpose` (1 a key, 2 a start value, 3 a check). */
function oldKey(library: CertificateLibrary, hash: keyof CertificateLibrary['forge']['md'], password: string, salt: string, purpose: number, rounds: number, size: number, budget: Rounds): string {
  if (rounds < 1) throw damaged();
  const md = library.forge.md[hash].create();
  const u = md.digestLength;
  const v = md.blockLength;
  const blocks = Math.ceil(size / u);
  // A round of the 64-bit hashes takes about four times as long as one of SHA-1.
  budget.spendOld(blocks * rounds * (v > 64 ? 4 : 1));
  const fill = (from: string) => (from.length === 0 ? '' : from.repeat(Math.ceil((v * Math.ceil(from.length / v)) / from.length)).slice(0, v * Math.ceil(from.length / v)));
  const input = bytesOf(fill(salt) + fill(password));
  const lead = String.fromCharCode(purpose).repeat(v);
  let out = '';
  for (let block = 0; block < blocks; block++) {
    let digest = md.start().update(lead + binary(input)).digest().getBytes();
    for (let round = 1; round < rounds; round++) digest = md.start().update(digest).digest().getBytes();
    out += digest;
    if (block === blocks - 1) break;
    // Each piece of the input plus the digest plus one, as one large number of `v` bytes.
    const add = digest.repeat(Math.ceil(v / u)).slice(0, v);
    for (let piece = 0; piece < input.length; piece += v) {
      let carry = 1;
      for (let at = v - 1; at >= 0; at--) {
        carry += input[piece + at]! + add.charCodeAt(at);
        input[piece + at] = carry & 255;
        carry >>= 8;
      }
    }
  }
  return out.slice(0, size);
}

/** The password as the old step takes it: two bytes a character and two zero bytes. */
const oldPassword = (password: string) => {
  let out = '';
  for (let at = 0; at < password.length; at++) out += String.fromCharCode(password.charCodeAt(at) >> 8, password.charCodeAt(at) & 255);
  return `${out}\0\0`;
};

function desDecrypt({ forge }: CertificateLibrary, key: string, iv: string, data: string): string | undefined {
  if (iv.length !== 8 || data.length === 0 || data.length % 8 !== 0) throw damaged();
  const cipher = forge.des.createDecryptionCipher(key.length === 16 ? key + key.slice(0, 8) : key);
  cipher.start(iv);
  cipher.update(forge.util.createBuffer(data));
  return cipher.finish() ? cipher.output.getBytes() : undefined;
}

/** Decrypts one part of the file, or gives undefined when the password did not fit. */
async function decrypt(library: CertificateLibrary, read: Reader, algorithm: Asn1 | undefined, data: string, password: string, old: string, budget: Rounds): Promise<string | undefined> {
  const [id, parameters] = read.sequence(algorithm);
  const kind = read.objectId(id);
  const { forge, subtle } = library;
  const oldCipher = Object.hasOwn(oldCiphers, kind) ? oldCiphers[kind] : undefined;
  if (oldCipher) {
    const [saltNode, roundsNode] = read.sequence(parameters);
    const salt = read.octets(saltNode);
    const rounds = read.whole(roundsNode);
    const key = oldKey(library, 'sha1', old, salt, 1, rounds, oldCipher.key, budget);
    const iv = oldKey(library, 'sha1', old, salt, 2, rounds, 8, budget);
    if (oldCipher.cipher === 'des') return desDecrypt(library, key, iv, data);
    if (data.length === 0 || data.length % 8 !== 0) throw damaged();
    const cipher = forge.rc2.createDecryptionCipher(key, oldCipher.key * 8);
    cipher.start(iv);
    cipher.update(forge.util.createBuffer(data));
    return cipher.finish() ? cipher.output.getBytes() : undefined;
  }
  if (kind !== oid.pbes2) throw unsupported();
  const [stepNode, cipherNode] = read.sequence(parameters);
  const [stepId, stepParameters] = read.sequence(stepNode);
  if (read.objectId(stepId) !== oid.pbkdf2 || !subtle) throw unsupported();
  const [saltNode, roundsNode, ...rest] = read.sequence(stepParameters);
  const salt = read.octets(saltNode);
  const rounds = read.whole(roundsNode);
  if (rounds < 1) throw damaged();
  // The hash is left out when it is SHA-1; a key length, when given, comes before it.
  const hashNode = rest.find((node) => isSequence(node));
  const hash = hashNode ? hmacs[read.objectId(read.sequence(hashNode)[0])] : 'SHA-1';
  const [cipherId, ivNode] = read.sequence(cipherNode);
  const cipher = newCiphers[read.objectId(cipherId)];
  if (!hash || !cipher) throw unsupported();
  const iv = read.octets(ivNode);
  budget.spendBrowser(rounds * Math.ceil(cipher.key / (hash === 'SHA-1' ? 20 : 32)));
  const material = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const key = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash, salt: bytesOf(salt), iterations: rounds }, material, cipher.key * 8));
  if (cipher.cipher === 'des') return desDecrypt(library, binary(key), iv, data);
  if (iv.length !== 16 || data.length === 0 || data.length % 16 !== 0) throw damaged();
  const aes = await subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']);
  try {
    return binary(new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv: bytesOf(iv) }, aes, bytesOf(data))));
  } catch {
    return undefined;
  }
}

const nameParts = { common: '2.5.4.3', organisation: '2.5.4.10', email: '1.2.840.113549.1.9.1' } as const;

/** A name to show from a certificate's subject or issuer: its common name, else its organisation, else its email. */
function shownName(read: Reader, name: Asn1): string {
  const found = new Map<string, string>();
  for (const set of read.items(name)) {
    for (const pair of read.items(set)) {
      const [id, value] = read.sequence(pair);
      const kind = read.objectId(id);
      if (!value || typeof value.value !== 'string' || found.has(kind)) continue;
      // UTF-8 text, or one byte a character; forge has already read two-byte text as text.
      const raw = value.value;
      found.set(kind, value.type === 12 ? new TextDecoder().decode(bytesOf(raw)) : raw);
    }
  }
  const text = found.get(nameParts.common) ?? found.get(nameParts.organisation) ?? found.get(nameParts.email) ?? '';
  const characters = [...markUnnamed(text.slice(0, 4 * nameLength)).replace(/\s+/g, ' ').trim()];
  return characters.length > nameLength ? `${characters.slice(0, nameLength - 1).join('')}…` : characters.join('');
}

/** Reads one certificate (X.509, RFC 5280), or undefined when it is not one. */
function readCertificate(library: CertificateLibrary, read: Reader, raw: string): Certificate | undefined {
  try {
    const [tbs] = read.sequence(read.parse(raw));
    const parts = read.sequence(tbs);
    const at = isContext(parts[0], 0) ? 1 : 0;
    const serialNode = parts[at];
    const issuer = parts[at + 2];
    const validity = read.sequence(parts[at + 3]);
    const subject = parts[at + 4];
    const spki = parts[at + 5];
    if (!isSequence(issuer) || !isSequence(subject) || !isSequence(spki)) return undefined;
    const time = (node: Asn1 | undefined) => {
      if (!node || typeof node.value !== 'string') throw damaged();
      const date = node.type === 23 ? library.forge.asn1.utcTimeToDate(node.value) : library.forge.asn1.generalizedTimeToDate(node.value);
      if (Number.isNaN(date.getTime())) throw damaged();
      return date.getTime();
    };
    let maySign = true;
    let authority = false;
    const extensions = parts.slice(at + 6).find((node) => isContext(node, 3));
    if (extensions) {
      for (const extension of read.sequence(read.items(extensions)[0])) {
        const fields = read.sequence(extension);
        const kind = read.objectId(fields[0]);
        if (kind !== '2.5.29.15' && kind !== '2.5.29.19') continue;
        const inner = read.parse(read.octets(fields[fields.length - 1]));
        if (kind === '2.5.29.15') {
          // The first bit: signing; the second: signing that stands as the person's word.
          const bits = read.text(inner, 3);
          maySign = bits.length > 1 && (bits.charCodeAt(1) & 0xc0) !== 0;
        } else {
          const first = read.sequence(inner)[0];
          authority = first !== undefined && first.type === 1 && first.value !== '\0';
        }
      }
    }
    const [algorithm, bits] = read.sequence(spki);
    const [keyKind, curveNode] = read.sequence(algorithm);
    const keyBits = read.text(bits, 3).slice(1);
    let publicKey: Certificate['publicKey'];
    const kind = read.objectId(keyKind);
    if (kind === oid.rsa) {
      const [n, e] = read.sequence(read.parse(keyBits));
      publicKey = { kind: 'RSA', n: trimZeros(read.text(n, 2)), e: trimZeros(read.text(e, 2)) };
    } else if (kind === oid.ec && curveNode?.type === 6) {
      const curve = curves[read.objectId(curveNode)];
      if (curve && keyBits.length === 1 + 2 * curve.bytes && keyBits.charCodeAt(0) === 4) {
        publicKey = { kind: 'EC', curve: curve.name, x: keyBits.slice(1, 1 + curve.bytes), y: keyBits.slice(1 + curve.bytes) };
      }
    }
    const serial = read.text(serialNode, 2);
    if (issuer.receivedBytes === undefined || subject.receivedBytes === undefined || spki.receivedBytes === undefined) return undefined;
    return {
      raw,
      issuer: issuer.receivedBytes,
      subject: subject.receivedBytes,
      serial: der(2, serial),
      name: shownName(read, subject),
      issuerName: shownName(read, issuer),
      from: time(validity[0]),
      until: time(validity[1]),
      maySign,
      authority,
      spki: spki.receivedBytes,
      publicKey,
    };
  } catch {
    return undefined;
  }
}

/** A private key as the file gives it, by kind, before it is matched to a certificate. */
type PrivateKey = { kind: 'RSA'; n: string; pkcs8: string } | { kind: 'EC'; curve: 'P-256' | 'P-384'; d: string } | { kind: 'other' };

function readKey(read: Reader, bytes: string): PrivateKey {
  const [, algorithm, inner] = read.sequence(read.parse(bytes));
  const [kindNode, curveNode] = read.sequence(algorithm);
  const kind = read.objectId(kindNode);
  if (kind === oid.rsa) {
    const node = read.parse(read.octets(inner));
    const numbers = read.sequence(node);
    // Nine numbers: a key of two primes. One of more primes is not one the browser takes.
    if (numbers.length !== 9 || node.receivedBytes === undefined) return { kind: 'other' };
    // Written again with no attributes, which some browsers refuse.
    const pkcs8 = der(0x30, der(2, '\0') + der(0x30, `\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\0`) + der(4, node.receivedBytes));
    return { kind: 'RSA', n: trimZeros(read.text(numbers[1], 2)), pkcs8 };
  }
  if (kind === oid.ec && curveNode?.type === 6) {
    const curve = curves[read.objectId(curveNode)];
    if (!curve) return { kind: 'other' };
    const d = trimZeros(read.octets(read.sequence(read.parse(read.octets(inner)))[1]));
    if (d.length > curve.bytes) throw damaged();
    return { kind: 'EC', curve: curve.name, d: d.padStart(curve.bytes, '\0') };
  }
  return { kind: 'other' };
}

const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;
const ecdsa = { name: 'ECDSA', hash: 'SHA-256' } as const;
export const signWith = (algorithm: 'RSA' | 'EC') => (algorithm === 'RSA' ? rsa : ecdsa);

/** The browser's key pair for a key and a certificate, or undefined when they do not belong together. */
async function pair(subtle: SubtleCrypto, key: PrivateKey, certificate: Certificate): Promise<Pick<Signer, 'key' | 'publicKey' | 'algorithm'> | undefined> {
  const shown = certificate.publicKey;
  if (!shown || shown.kind !== key.kind) return undefined;
  let made: Pick<Signer, 'key' | 'publicKey' | 'algorithm'>;
  try {
    if (key.kind === 'RSA' && shown.kind === 'RSA') {
      if (key.n !== shown.n) return undefined;
      made = {
        algorithm: 'RSA',
        key: await subtle.importKey('pkcs8', bytesOf(key.pkcs8), rsa, false, ['sign']),
        publicKey: await subtle.importKey('jwk', { kty: 'RSA', n: base64url(shown.n), e: base64url(shown.e), ext: true }, rsa, true, ['verify']),
      };
    } else if (key.kind === 'EC' && shown.kind === 'EC') {
      if (key.curve !== shown.curve) return undefined;
      const curve = { name: 'ECDSA', namedCurve: shown.curve };
      const point = { kty: 'EC', crv: shown.curve, x: base64url(shown.x), y: base64url(shown.y), ext: true };
      made = {
        algorithm: 'EC',
        key: await subtle.importKey('jwk', { ...point, d: base64url(key.d) }, curve, false, ['sign']),
        publicKey: await subtle.importKey('jwk', point, curve, true, ['verify']),
      };
    } else return undefined;
    // One signature made and checked, so a key that does not fit its certificate is found here, never in a signed file.
    const probe = new Uint8Array(32);
    const signature = await subtle.sign(signWith(made.algorithm), made.key, probe);
    return (await subtle.verify(signWith(made.algorithm), made.publicKey, signature, probe)) ? made : undefined;
  } catch {
    return undefined;
  }
}

/** The certificates that vouch for `first`, nearest first, from the ones in the file. */
function chainOf(first: Certificate, all: readonly Certificate[]): Certificate[] {
  const chain: Certificate[] = [];
  let last = first;
  while (chain.length < maxCertificates && last.issuer !== last.subject) {
    const next = all.find((each) => each.subject === last.issuer && each !== first && !chain.includes(each));
    if (!next) break;
    chain.push(next);
    last = next;
  }
  return chain;
}

/**
 * Reads a certificate file with the password given (none is an empty one) and gives what signs. Throws
 * `CertificateRefused` with why not: a password is needed or wrong, the file is not a certificate file or is broken, it
 * is saved in a way this tool cannot read, it holds no key with its certificate, or its certificate is not one for
 * signing. `now` picks a certificate in date over one that is not when the file holds several.
 */
export async function readSigner(library: CertificateLibrary, file: Uint8Array, password: string | undefined, now: number): Promise<Signer> {
  if (file.length > maxCertificateFile || file[0] !== 0x30) throw damaged();
  const { subtle } = library;
  if (!subtle) throw unsupported();
  const read = reader(library);
  const wrong = () => new CertificateRefused(password === undefined ? 'needs-password' : 'wrong-password');
  const budget = new Rounds();
  const given = password ?? '';
  const [versionNode, contentNode, macNode] = read.sequence(read.parse(binary(file)));
  if (read.whole(versionNode) !== 3) throw unsupported();
  const [contentKind, contentBody] = read.sequence(contentNode);
  // A file signed rather than closed by a password (public-key integrity) is not read.
  if (read.objectId(contentKind) !== oid.data) throw unsupported();
  if (!isContext(contentBody, 0)) throw damaged();
  const safe = read.octets(read.items(contentBody)[0]);

  // The file's own check of the password. An empty password is written two ways; both are tried.
  let old = oldPassword(given);
  if (macNode) {
    const [digestNode, saltNode, roundsNode] = read.sequence(macNode);
    const [hashNode, expectedNode] = read.sequence(digestNode);
    const hash = hashes[read.objectId(read.sequence(hashNode)[0])];
    if (!hash) throw unsupported();
    const salt = read.octets(saltNode);
    const rounds = roundsNode ? read.whole(roundsNode) : 1;
    const expected = read.octets(expectedNode);
    const size = library.forge.md[hash].create().digestLength;
    let fits = false;
    for (const candidate of given === '' ? [old, ''] : [old]) {
      const key = bytesOf(oldKey(library, hash, candidate, salt, 3, rounds, size, budget));
      const hmac = await subtle.importKey('raw', key, { name: 'HMAC', hash: `SHA-${size === 20 ? 1 : size * 8}` }, false, ['verify']);
      if (await subtle.verify('HMAC', hmac, bytesOf(expected), bytesOf(safe))) {
        fits = true;
        old = candidate;
        break;
      }
    }
    if (!fits) throw wrong();
  }

  const keys: PrivateKey[] = [];
  const certificates: Certificate[] = [];
  let seen = 0;
  const open = async (algorithm: Asn1 | undefined, data: string): Promise<string> => {
    const opened = await decrypt(library, read, algorithm, data, given, old, budget);
    // With no check of its own in the file, a part that does not open is the password's doing.
    if (opened === undefined) throw macNode ? damaged() : wrong();
    return opened;
  };
  const bags = async (contents: string) => {
    let list: Asn1[];
    try {
      list = read.sequence(read.parse(contents));
    } catch (error) {
      throw macNode ? error : wrong();
    }
    for (const bag of list) {
      const [kindNode, bodyNode] = read.sequence(bag);
      const kind = read.objectId(kindNode);
      if (!isContext(bodyNode, 0)) continue;
      const body = read.items(bodyNode)[0];
      if (++seen > 4 * maxCertificates) throw unsupported();
      if (kind === oid.keyBag || kind === oid.shroudedKeyBag) {
        if (keys.length >= maxKeys) throw unsupported();
        if (kind === oid.keyBag) {
          if (body?.receivedBytes === undefined) throw damaged();
          keys.push(readKey(read, body.receivedBytes));
        } else {
          const [algorithm, data] = read.sequence(body);
          const opened = await open(algorithm, read.octets(data));
          try {
            keys.push(readKey(read, opened));
          } catch (error) {
            // About one wrong password in 256 leaves an ending that reads as sound, so with no check of its own in the
            // file, a key that then reads as nonsense is the password's doing too.
            throw !macNode && error instanceof CertificateRefused && error.kind === 'damaged' ? wrong() : error;
          }
        }
      } else if (kind === oid.certBag) {
        const [certKind, certBody] = read.sequence(body);
        if (read.objectId(certKind) !== oid.x509 || !isContext(certBody, 0)) continue;
        if (certificates.length >= maxCertificates) throw unsupported();
        const certificate = readCertificate(library, read, read.octets(read.items(certBody)[0]));
        if (certificate) certificates.push(certificate);
      }
    }
  };
  for (const part of read.sequence(read.parse(safe))) {
    const [kindNode, bodyNode] = read.sequence(part);
    const kind = read.objectId(kindNode);
    if (!isContext(bodyNode, 0)) throw damaged();
    const body = read.items(bodyNode)[0];
    if (kind === oid.data) await bags(read.octets(body));
    else if (kind === oid.encryptedData) {
      const [, inner] = read.sequence(body);
      const [, algorithm, data] = read.sequence(inner);
      await bags(await open(algorithm, read.octets(data, context, 0)));
    } else throw unsupported();
  }

  if (keys.length === 0 || certificates.length === 0) throw new CertificateRefused('no-key');
  const inDate = (certificate: Certificate) => certificate.from <= now && now <= certificate.until;
  // The best certificate first: one that may sign, that is no authority's own, and that is in date.
  const rank = (certificate: Certificate) => (certificate.maySign ? 0 : 4) + (certificate.authority ? 2 : 0) + (inDate(certificate) ? 0 : 1);
  let matched = false;
  for (const certificate of [...certificates].sort((a, b) => rank(a) - rank(b))) {
    for (const key of keys) {
      const made = await pair(subtle, key, certificate);
      if (!made) continue;
      matched = true;
      if (!certificate.maySign) continue;
      return { ...made, certificate, chain: chainOf(certificate, certificates) };
    }
  }
  if (matched) throw new CertificateRefused('not-for-signing');
  // A key of a kind the browser cannot use (another curve, RSA-PSS, DSA) is said as such; otherwise none fits.
  if (keys.some((key) => key.kind === 'other') || certificates.every((each) => !each.publicKey)) throw unsupported();
  throw new CertificateRefused('no-key');
}
