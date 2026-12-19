// Remove a password (the catalogue's Unlock PDF, at /unlock-pdf): writes one PDF
// again with no encryption, so it opens with no password and carries no print,
// copy or edit restrictions.
//
// A fresh qpdf first reads whether the file is encrypted at all, from its JSON
// `encrypt` answer, keeping only that yes or no: the answer can hold the opening
// password qpdf recovered from a permissions password (revision 2 to 4), so the
// parsed object and qpdf's output are let go at once. A file with no encryption
// gives no file ("nothing to remove"). Otherwise one capped qpdf write with
// `--decrypt` makes the new file, and a fresh qpdf checks it before it is given
// back: not encrypted, and qpdf's structural check passing (`checkWritten`),
// with no password given.
//
// Only a password the visitor typed is used, once in the reading and once in the
// write, and only in qpdf's in-memory argument list in the named form
// (`--password=`, through passwordArgsFor). Nothing guesses or tries passwords. A
// file with restrictions only opens without one, as the format lets any program.
// qpdf's option that prints the encryption (with the password) is never used,
// nor an argument file; a unit test reads this file to make sure. Every error is
// a fixed sentence: what qpdf prints is never passed on.
//
// The file is written afresh, so earlier saved versions inside it are not kept
// and a digital signature stops being valid, as the page says.

import { readEncryptAnswer } from '../encrypt-json';
import { countJob, inspectPdfNamingCertificates, openingStep, spendOpening } from '../inspect';
import type { OpeningAllowance } from '../opening';
import { freshQpdf, passwordFrom } from '../plain';
import { checkWritten, finished, oneFileLimit, rewrite, rewriteArgs, saidInvalidPassword, type Qpdf } from '../qpdf';
import { passwordArgsFor } from '../qpdf-json';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';
import { outOfMemory } from '../../widget/memory';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

type Options = { passwords?: unknown };

/** qpdf's own option for the one write: the file written with no encryption. */
const decrypt = ['--decrypt'];

/** qpdf's arguments for the one write: the typed password if any, then the file written with no encryption. */
export function unprotectArgs(password: string | undefined): string[] {
  return rewriteArgs(passwordArgsFor(password), decrypt);
}

const unreadable = 'qpdf could not read the file.';
const wrongPassword = 'A password did not open the file.';

/**
 * Whether qpdf reads /in.pdf of this qpdf as encrypted. Only `encrypt.encrypted` is taken from qpdf's answer;
 * nothing else of it is kept, returned or put in an error. qpdf will not write JSON on an instance that has
 * written, so the instance must not have written yet.
 */
export function encryptedIn(reader: Qpdf, password: string | undefined): boolean {
  const { code, out, printed } = reader.call([...passwordArgsFor(password), '--json=2', '--json-key=encrypt', '/in.pdf']);
  if (!finished(code)) throw new Error(saidInvalidPassword(printed) ? wrongPassword : unreadable);
  // The shared narrow reader keeps only what it names (running out of memory goes through unchanged).
  const encrypted = readEncryptAnswer(out)?.encrypted;
  if (typeof encrypted !== 'boolean') throw new Error(unreadable);
  return encrypted;
}

/** Whether qpdf reads these bytes as encrypted, on a fresh qpdf of its own. */
export async function isEncrypted(tools: EngineTools, bytes: Uint8Array, password: string | undefined): Promise<boolean> {
  return encryptedIn(await freshQpdf(tools, bytes), password);
}

/**
 * The file written with no encryption, capped at `limit` (twice the input and 16 MB unless given; decrypting removes
 * bytes), by the shared one-file rewrite, which lets the input go before the output is held.
 */
export function unprotectedBytes(
  tools: EngineTools,
  file: Uint8Array,
  password: string | undefined,
  onWriting: (percent: number) => void,
  limit: number = oneFileLimit(file.length),
  allowance?: OpeningAllowance,
): Promise<Uint8Array> {
  // The writer spends one opening of the job's allowance, or, with none, counts the file first (bound-object-streams).
  const opening = openingStep(file, passwordArgsFor(password), tools, allowance);
  return rewrite(tools, file, passwordArgsFor(password), decrypt, onWriting, { failed: 'qpdf could not write the unprotected file.', limit, opening });
}

const notChecked = 'The unprotected file did not pass its check.';

/**
 * Checks the new file with no password, moving progress to 55 and 100 as each step passes: it is read as not
 * encrypted (quick), then the structural check (every object, no stream unpacked; bound-final-check), both on a fresh qpdf holding only the new file.
 */
async function verify(tools: EngineTools, out: Uint8Array, onStep: (percent: number) => void): Promise<void> {
  // One fresh qpdf holds only the new file for both steps: the JSON reading first, as it must come before any write.
  const checker = await freshQpdf(tools, out);
  // A reading that fails is the check failing, with the check's own sentence; running out of memory goes through
  // unchanged, by the test the worker uses (`outOfMemory`), so the page says so.
  let encrypted: boolean | undefined;
  try {
    encrypted = encryptedIn(checker, undefined);
  } catch (error) {
    if (outOfMemory(error)) throw error;
  }
  if (encrypted !== false) throw new Error(notChecked);
  onStep(55);
  if (!finished(checkWritten(checker, '/in.pdf').code)) throw new Error(notChecked);
  onStep(100);
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const [file] = files;
  if (files.length !== 1 || file === undefined) throw new Error('This tool takes one file.');
  const password = passwordFrom(options);
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // A file with no password and no restrictions: nothing to remove, so no new file (owner, 22 Nov 2026).
  // The job's count, on the first instance it starts, before qpdf opens the file (bound-object-streams).
  const reader = await freshQpdf(tools, file);
  const allowance = await countJob(reader, file, passwordArgsFor(password), tools);
  spendOpening(allowance);
  if (!encryptedIn(reader, password)) return [];
  const out = await unprotectedBytes(tools, file, password, (percent) => onProgress({ stage: 'writing', percent: percent * 0.5 }), undefined, allowance);
  await verify(tools, out, (percent) => onProgress({ stage: 'writing', percent }));
  return [out];
};

export const inspect: Inspector = inspectPdfNamingCertificates;
