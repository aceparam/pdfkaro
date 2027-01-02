// For the tests of the Office and web page converters: the test files, changed copies of them, and a PDF read back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { EngineModule } from '../../src/engines/types';
import { makeQpdf } from './stamp-helpers';
import { convert } from './text-helpers';
import { tools } from './thumbnail-helpers';

export const office = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures/office', name)));
export const utf8 = (text: string) => new TextEncoder().encode(text);

/** A zip's parts as text, by path. */
export const partsOf = (file: Uint8Array): Record<string, string> => Object.fromEntries(Object.entries(unzipSync(file)).map(([path, data]) => [path, strFromU8(data)]));

/** A copy of an Office test file with some of its parts changed: text, bytes, or a function of the part's own text. */
export function changed(name: string, parts: Record<string, string | Uint8Array | ((text: string) => string)>): Uint8Array {
  const all: Record<string, Uint8Array> = unzipSync(office(name));
  for (const [path, part] of Object.entries(parts)) all[path] = typeof part === 'string' ? strToU8(part) : typeof part === 'function' ? strToU8(part(strFromU8(all[path]!))) : part;
  return zipSync(all, { level: 1 });
}

export type ToPdf = Pick<EngineModule, 'run' | 'inspect'>;
export const make = async (engine: ToPdf, file: Uint8Array, options: Record<string, unknown> = {}) => (await engine.run([file.slice()], options, () => {}, tools))[0];
export const reading = (engine: ToPdf, file: Uint8Array) => engine.inspect!(file.slice(), undefined, tools);

/** The made PDF, which `qpdf --check` passes: its text as PDF.js reads it, and every string and stream in it, unpacked. */
export async function read(file: Uint8Array | undefined): Promise<{ text: string; inside: string; pages: number }> {
  if (!file) throw new Error('No file was made.');
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  const checked = qpdf.call(['--check', '/in.pdf']);
  if (checked.code !== 0) throw new Error(checked.printed);
  qpdf.call(['--qdf', '--object-streams=disable', '/in.pdf', '/out.pdf']);
  const inside = Buffer.from(qpdf.read('/out.pdf')).toString('latin1');
  const pages = Number(qpdf.call(['--show-npages', '/in.pdf']).printed.trim());
  return { text: (await convert(file.slice())).text ?? '', inside, pages };
}
