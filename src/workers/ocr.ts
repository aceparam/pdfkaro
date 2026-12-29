// Tesseract for the OCR tool (add-ocr): its script, its WebAssembly and each
// language's data, all from this site. The tool worker loads this file with
// import() at the start of an OCR job, never for another tool.
//
// Tesseract's compiled module (tesseract.js-core) is used directly. The
// tesseract.js package is not used: it fetches its parts from another host
// unless told otherwise. Here the module is given its WebAssembly's address on
// this site, and each language's data is a script of its own on this site, in
// one fixed list, so no address is ever put together from a file, an option or
// a name, and nothing is asked of any other host.
//
// Tesseract and its language data are Apache-2.0; the licence travels with them.

import coreWasm from 'tesseract.js-core/tesseract-core-simd-lstm.wasm?url';
import licence from 'tesseract.js-core/LICENSE?raw';
import notices from './ocr-data/notices.txt?raw';
import type { TesseractCore } from '../engines/ocr';

type MakeCore = (options: { locateFile(): string; print(): void; printErr(): void }) => Promise<TesseractCore>;

/** The licence of Tesseract, its compiled module and its language data, and the notices of the libraries inside the module. */
export const licences: Record<string, string> = { Tesseract: licence, 'inside the module': notices };

/** Each language's data, by Tesseract's name for it: one script each, fetched only when that language is picked. */
const languages: Record<string, () => Promise<{ default: string }>> = {
  eng: () => import('./ocr-data/ocr-eng'),
  hin: () => import('./ocr-data/ocr-hin'),
  tel: () => import('./ocr-data/ocr-tel'),
  spa: () => import('./ocr-data/ocr-spa'),
  fra: () => import('./ocr-data/ocr-fra'),
  deu: () => import('./ocr-data/ocr-deu'),
};

async function makeCore(absolute: (address: string) => string): Promise<TesseractCore> {
  const { default: make } = (await import('tesseract.js-core/tesseract-core-simd-lstm.js')) as { default: MakeCore };
  // Tesseract's own notes can hold words from the page: they are dropped, never put in the console.
  return make({ locateFile: () => absolute(coreWasm), print: () => {}, printErr: () => {} });
}

let core: Promise<TesseractCore> | undefined;

/** Tesseract, made once for the worker's life: a job's worker runs one job. */
export function loadCore(absolute: (address: string) => string): Promise<TesseractCore> {
  core ??= makeCore(absolute);
  return core;
}

/** One language's data, unpacked. A name outside the list is refused before anything is asked for. */
export async function languageData(language: string): Promise<Uint8Array> {
  const load = Object.hasOwn(languages, language) ? languages[language] : undefined;
  if (!load) throw new Error('That language has no data here.');
  const { default: address } = await load();
  const text = atob(address.slice(address.indexOf(',') + 1));
  const packed = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) packed[index] = text.charCodeAt(index);
  const unpacked = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
}
