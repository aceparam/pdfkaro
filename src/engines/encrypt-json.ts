// The one narrow reader of qpdf's `--json-key=encrypt` answer (bound-object-streams, design decision 5). qpdf's answer
// can hold the file key (only when asked with `--show-encryption-key`, which only `countOpening` in inspect.ts does)
// and, for an R 2 to 4 file opened with its permissions password, the recovered opening password (`recovereduserpassword`),
// which this reader never reads. Only whether the file is encrypted, its methods, V, R, bits and the key are kept; the
// parsed object and the text are let go when this returns. A parse that fails gives undefined: its error is dropped,
// never carried, so nothing of the answer can reach an error, a log or a message. Running out of memory goes through
// unchanged, so the page says so.

import { outOfMemoryHere as outOfMemory } from './qpdf-dicts';

/** What is kept of the answer: `key` only when qpdf was asked for it, as bytes. */
export type EncryptAnswer = {
  encrypted: boolean;
  method: string | undefined;
  streamMethod: string | undefined;
  V: number | undefined;
  R: number | undefined;
  bits: number | undefined;
  key: Uint8Array | undefined;
};

const isDict = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.length <= 32 ? value : undefined);
const whole = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4096 ? value : undefined);

/** The key's hexadecimal digits as bytes (at most 32), or undefined. */
function keyBytes(value: unknown): Uint8Array | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64 || value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) return undefined;
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Reads qpdf's `--json=2 --json-key=encrypt` answer, or gives undefined when it is not understood. */
export function readEncryptAnswer(out: string): EncryptAnswer | undefined {
  let answer: unknown;
  try {
    answer = JSON.parse(out);
  } catch (error) {
    if (outOfMemory(error)) throw error;
    return undefined;
  }
  if (!isDict(answer) || !isDict(answer.encrypt) || typeof answer.encrypt.encrypted !== 'boolean') return undefined;
  const { encrypt } = answer;
  const parameters = isDict(encrypt.parameters) ? encrypt.parameters : {};
  return {
    encrypted: encrypt.encrypted as boolean,
    method: text(parameters.method),
    streamMethod: text(parameters.streammethod),
    V: whole(parameters.V),
    R: whole(parameters.R),
    bits: whole(parameters.bits),
    key: keyBytes(parameters.key),
  };
}
