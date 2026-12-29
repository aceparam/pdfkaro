// Certificate files for the tests of Sign with a certificate, made afresh with the `openssl` on this machine into a
// folder of the test's own and never committed: a small authority, and people's certificates given by it. No name,
// key or password here belongs to anyone.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const certificatePassword = 'Cx4 pw#%é Tz9';

const dir = mkdtempSync(join(tmpdir(), 'pdfkaro-certificates-'));
export const certificateDir = dir;
export const openssl = (...args: string[]): Buffer => execFileSync('openssl', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, P: certificatePassword } });

const config = `
[ca]
default_ca = d
[d]
dir = .
database = ./index.txt
new_certs_dir = ./issued
rand_serial = yes
default_md = sha256
policy = any
unique_subject = no
copy_extensions = none
[any]
commonName = optional
organizationName = optional
[req]
distinguished_name = dn
prompt = no
string_mask = utf8only
utf8 = yes
[dn]
CN = unused
[authority]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
[person]
basicConstraints = CA:FALSE
keyUsage = critical,digitalSignature,nonRepudiation
[closed]
basicConstraints = CA:FALSE
keyUsage = critical,keyEncipherment
`;
mkdirSync(join(dir, 'issued'));
writeFileSync(join(dir, 'index.txt'), '');
writeFileSync(join(dir, 'c.cnf'), config);
openssl('req', '-x509', '-config', 'c.cnf', '-extensions', 'authority', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '7300', '-subj', '/O=PDFkaro tests/CN=Made-up Test Authority', '-sha256');

export type KeyKind = 'rsa' | 'p256' | 'p384' | 'p521' | 'rsa-pss';
const keyArgs: Record<KeyKind, string[]> = {
  rsa: ['-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048'],
  'rsa-pss': ['-algorithm', 'RSA-PSS', '-pkeyopt', 'rsa_keygen_bits:2048'],
  p256: ['-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256'],
  p384: ['-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-384'],
  p521: ['-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-521'],
};

/** Makes a key and its certificate, given by the authority, as `<id>.key` and `<id>.pem`. */
export function person(id: string, { key = 'rsa' as KeyKind, name = 'Asha Example', use = 'person', from = '20240101000000Z', until = '20440101000000Z' } = {}): void {
  openssl('genpkey', ...keyArgs[key], '-out', `${id}.key`);
  openssl('req', '-new', '-config', 'c.cnf', '-key', `${id}.key`, '-subj', `/O=PDFkaro tests/CN=${name}`, '-utf8', '-out', `${id}.csr`);
  openssl('ca', '-batch', '-notext', '-config', 'c.cnf', '-extensions', use, '-cert', 'ca.pem', '-keyfile', 'ca.key', '-in', `${id}.csr`, '-out', `${id}.pem`, '-startdate', from, '-enddate', until, '-utf8');
}

/** The certificate file made from `<id>.key` and `<id>.pem`, with more `openssl pkcs12` options after them. */
export function packed(id: string, ...options: string[]): Uint8Array<ArrayBuffer> {
  const args = options.some((each) => each === '-passout') ? options : ['-passout', 'env:P', ...options];
  openssl('pkcs12', '-export', '-inkey', `${id}.key`, '-in', `${id}.pem`, '-out', `${id}.p12`, ...args);
  return new Uint8Array(readFileSync(join(dir, `${id}.p12`)));
}

/** The whole CMS a signature's room holds, cut at its own DER length (the room is padded with zeros). */
function cmsOf(room: Buffer): Buffer {
  const first = room[1]!;
  if (first < 128) return room.subarray(0, 2 + first);
  let length = 0;
  for (let at = 0; at < (first & 127); at++) length = length * 256 + room[2 + at]!;
  return room.subarray(0, 2 + (first & 127) + length);
}

export type FoundSignature = {
  /** The bytes the signature covers, and whether they are the whole file but its own room. */
  signed: Buffer;
  whole: boolean;
  cms: Buffer;
};

/** Every signature in a file, in its order in the bytes, found by its /ByteRange as a reader finds it. */
export function signaturesIn(file: Uint8Array): FoundSignature[] {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  const text = bytes.toString('latin1');
  return [...text.matchAll(/\/ByteRange ?\[(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].map((found) => {
    const [a, b, c, d] = found.slice(1).map(Number) as [number, number, number, number];
    if (a !== 0 || text[b] !== '<' || text[c - 1] !== '>') throw new Error('The /ByteRange does not fit around the /Contents.');
    return { signed: Buffer.concat([bytes.subarray(0, b), bytes.subarray(c, c + d)]), whole: c + d === bytes.length, cms: cmsOf(Buffer.from(text.slice(b + 1, c - 1), 'hex')) };
  });
}

let made = 0;
/** Whether `openssl cms` accepts the signature over these bytes, with the test authority trusted; else what it said. */
export function opensslVerify({ signed, cms }: { signed: Buffer; cms: Buffer }, ...options: string[]): true | string {
  const id = `v${++made}`;
  writeFileSync(join(dir, `${id}.bin`), signed);
  writeFileSync(join(dir, `${id}.der`), cms);
  try {
    openssl('cms', '-verify', '-binary', '-inform', 'DER', '-in', `${id}.der`, '-content', `${id}.bin`, '-CAfile', 'ca.pem', '-purpose', 'any', '-out', `${id}.out`, ...options);
    return true;
  } catch (error) {
    return String((error as { stderr?: Buffer }).stderr);
  }
}
