// Sign with a certificate (add-certificate-signing): adds a digital signature, made with the visitor's own certificate
// file, to a PDF. The file's own bytes are kept and the signature is added after them (incremental.ts), so an earlier
// signature still checks. A protected file, or one whose end cannot be added to, is first written again by qpdf with no
// password; one that also holds an earlier signature is turned away when it is read, as that copy would break it.
// The certificate file, its password and its key are used here only: never in an error, a log or a request.

import { binary, bytesOf, CertificateRefused, readSigner, type CertificateLibrary, type Signer } from '../certificate';
import { signatureRoom, signDigest } from '../cms';
import { addSignatureField, digestAround, signRoute, type SignRoute } from '../incremental';
import { certificateEncrypted, countJob, readPdf, spendOpening } from '../inspect';
import type { OpeningAllowance } from '../opening';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { checkWritten, finished } from '../qpdf';
import { listBounded, type Dictionaries } from '../qpdf-dicts';
import { passwordArgsFor } from '../qpdf-json';
import type { CertificateOutcome, Engine, EngineModule, EngineTools, Inspector } from '../types';

export const loads: EngineModule['loads'] = { read: ['qpdf', 'certificates'], job: ['qpdf', 'certificates'] };

type Options = { passwords?: unknown; certificate?: unknown };

async function libraryFrom(tools: EngineTools): Promise<CertificateLibrary> {
  const make = tools.certificates;
  if (!make) throw new Error('The certificate library was not given to this engine.');
  return ((await make()) as { certificateLibrary: CertificateLibrary }).certificateLibrary;
}

/** Every object's dictionary, from a qpdf made and let go here. Spends one opening of a visitor's file when given its allowance. */
async function listingOf(tools: EngineTools, bytes: Uint8Array, password: string | undefined, allowance: OpeningAllowance | undefined): Promise<Dictionaries | 'over' | 'failed'> {
  if (allowance && !allowance.spend()) return 'over';
  return listBounded(await freshQpdf(tools, bytes), passwordArgsFor(password));
}

/** Reads the PDF as every tool does, then how it could be signed: one that cannot be, without breaking an earlier signature, is turned away. */
export const inspect: Inspector = async (file, password, tools) => {
  const { outcome, printed, allowance } = await readPdf(file, password, tools);
  if (outcome.kind === 'damaged' && certificateEncrypted(printed)) return { kind: 'unsupported' };
  if (outcome.kind !== 'ready') return outcome;
  const listing = await listingOf(tools, file, password, allowance);
  if (listing === 'over') return { kind: 'unsupported', reason: 'too-many-parts' };
  if (listing === 'failed') return { kind: 'damaged' };
  return signRoute(file, listing) === 'refuse' ? { kind: 'unsupported' } : outcome;
};

/** Reads the certificate file beside the PDF: who it signs as, or why it cannot. Nothing else of it leaves the worker. */
export async function inspectCertificate(bytes: Uint8Array, password: string | undefined, tools: EngineTools, now: number): Promise<CertificateOutcome> {
  let signer: Signer;
  try {
    signer = await readSigner(await libraryFrom(tools), bytes, password, now);
  } catch (error) {
    if (error instanceof CertificateRefused) return { kind: error.kind };
    throw error;
  }
  const { name, issuerName, from, until } = signer.certificate;
  return { kind: 'ready', name, issuer: issuerName, from, until, dates: now < from ? 'early' : now > until ? 'expired' : 'current' };
}

function certificateFrom(options: Options): { bytes: Uint8Array; password: string | undefined } {
  const given = options.certificate as { bytes?: unknown; password?: unknown } | undefined;
  if (!(given?.bytes instanceof Uint8Array)) throw new Error('No certificate was given.');
  return { bytes: given.bytes, password: typeof given.password === 'string' ? given.password : undefined };
}

/** The bytes to add the signature to and their listing: the file itself, or a copy with no password. */
async function base(tools: EngineTools, file: Uint8Array, password: string | undefined): Promise<{ bytes: Uint8Array; listing: Dictionaries; allowance: OpeningAllowance }> {
  const reader = await freshQpdf(tools, file);
  const allowance = await countJob(reader, file, passwordArgsFor(password), tools);
  spendOpening(allowance);
  const listing = await listBounded(reader, passwordArgsFor(password));
  if (typeof listing === 'string') throw new Error('qpdf could not read the file.');
  const route: SignRoute = signRoute(file, listing);
  if (route === 'append') return { bytes: file, listing, allowance };
  if (route === 'refuse') throw new Error('An earlier signature would be broken.');
  const { plain } = await plainCopy(tools, file, password, allowance);
  const copied = await listBounded(await freshQpdf(tools, plain), []);
  if (typeof copied === 'string' || signRoute(plain, copied) !== 'append') throw new Error('The copy could not be signed.');
  return { bytes: plain, listing: copied, allowance };
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const [file] = files;
  if (files.length !== 1 || file === undefined) throw new Error('This tool takes one file.');
  const given = certificateFrom(options);
  const now = Date.now();
  const library = await libraryFrom(tools);
  const { subtle } = library;
  if (!subtle) throw new Error('This browser gives no Web Crypto.');
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  const signer = await readSigner(library, given.bytes, given.password, now);
  const { bytes, listing, allowance } = await base(tools, file, passwordFrom(options));
  onProgress({ stage: 'writing', percent: 30 });

  // The new file's identifier: 16 bytes no other signing of it gives.
  const id = binary(library.random(16));
  const unsigned = addSignatureField(bytes, listing, signatureRoom(signer), now, id);
  const digest = binary(new Uint8Array(await digestAround(subtle, unsigned)));
  const signature = await signDigest(subtle, signer, digest);
  if (2 * signature.length > unsigned.length) throw new Error('The signature did not fit its place.');
  const { out, at } = unsigned;
  const digits = '0123456789abcdef';
  for (const [each, byte] of bytesOf(signature).entries()) {
    out[at + 2 * each] = digits.charCodeAt(byte >> 4);
    out[at + 2 * each + 1] = digits.charCodeAt(byte & 15);
  }
  onProgress({ stage: 'writing', percent: 70 });

  // A file added to still begins with the visitor's own bytes, so opening it is one more opening of them; a copy qpdf wrote is not.
  if (bytes === file) spendOpening(allowance);
  if (!finished(checkWritten(await freshQpdf(tools, out), '/in.pdf').code)) throw new Error("The new file did not pass qpdf's check.");
  onProgress({ stage: 'writing', percent: 100 });
  return [out];
};
