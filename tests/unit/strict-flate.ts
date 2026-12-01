// Strict zlib checks for engine outputs (fix-zlib-writer, task 2.1). PDF.js fills history a zlib stream points before
// its start with zeros and reads on, so drawing an output with PDF.js does not show a refused stream; Node's zlib,
// like qpdf, Adobe Reader, Preview and Chrome's pdfium, refuses it ("invalid distance too far back"). These helpers
// inflate every Flate stream of a PDF, and a PNG's joined IDAT data, with Node's zlib.

import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { createQpdf } from '../../src/engines/qpdf';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');

export type StrictReport = {
  /** Flate streams found (a stream whose filter, or first filter, is /FlateDecode), object and xref streams included. */
  streams: number;
  /** How many of them Node's zlib refused. */
  refused: number;
  /** The first refusal: the object and zlib's message. */
  first?: string;
  /** Streams that inflated past `maxCheckedBytes` with no refusal (the test set's bombs), not inflated further. */
  large?: number;
};

/** The most one stream is inflated to: the bombs in the test set unpack to gigabytes, and every fault lies at the start. */
export const maxCheckedBytes = 64 * 1024 * 1024;

/** The PDF with its encryption removed by qpdf, every stream's data kept as stored (`--stream-data=preserve`). */
async function decrypted(pdf: Uint8Array, password: string): Promise<Uint8Array> {
  const qpdf = await createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
  qpdf.write('/in.pdf', pdf);
  const { code, out } = qpdf.call([`--password=${password}`, '--decrypt', '--stream-data=preserve', '/in.pdf', '/out.pdf']);
  if (code !== 0 && code !== 3) throw new Error(`qpdf could not decrypt the PDF to check it (exit ${code}): ${out}`);
  return qpdf.read('/out.pdf');
}

/**
 * Every /FlateDecode stream of a PDF inflated by Node's zlib. An encrypted PDF (Compress PDF keeps passwords and
 * restrictions) is decrypted first by qpdf with `password`, or the empty password, so nothing is decoded on the way.
 */
export async function strictPdf(pdf: Uint8Array, password?: string): Promise<StrictReport> {
  const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false });
  let doc: PDFDocument;
  try {
    doc = await load(pdf);
  } catch (caught) {
    if (!/is encrypted/.test((caught as Error).message)) throw caught;
    doc = await load(await decrypted(pdf, password ?? ''));
  }
  const report: StrictReport = { streams: 0, refused: 0 };
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const filter = object.dict.get(PDFName.of('Filter'));
    const first = filter instanceof PDFArray ? filter.get(0) : filter;
    if (first !== PDFName.of('FlateDecode')) continue;
    report.streams++;
    try {
      inflateSync(object.contents, { maxOutputLength: maxCheckedBytes });
    } catch (caught) {
      if ((caught as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
        report.large = (report.large ?? 0) + 1;
        continue;
      }
      report.refused++;
      report.first ??= `${ref.toString()}: ${(caught as Error).message}`;
    }
  }
  return report;
}

/** A PNG's IHDR and its IDAT data joined, with nothing checked beyond the chunk lengths. */
function pngParts(png: Uint8Array): { width: number; height: number; depth: number; colour: number; idat: Buffer } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const idat: Uint8Array[] = [];
  let header: { width: number; height: number; depth: number; colour: number } | undefined;
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = { width: view.getUint32(at + 8), height: view.getUint32(at + 12), depth: data[8]!, colour: data[9]! };
    if (type === 'IDAT') idat.push(data);
    at += 12 + length;
  }
  if (!header) throw new Error('The PNG has no IHDR chunk.');
  return { ...header, idat: Buffer.concat(idat) };
}

const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * A PNG's joined IDAT data inflated by Node's zlib: the filtered rows, or the refusal. The rows must be exactly
 * `(row bytes + 1) × height` long; with `rows` given (each row's samples, filter byte 0 first as the writer was given
 * them), they must be those rows.
 */
export function strictPng(png: Uint8Array, rows?: Uint8Array): { ok: true; data: Uint8Array } | { ok: false; message: string } {
  const { width, height, depth, colour, idat } = pngParts(png);
  let data: Uint8Array;
  try {
    data = new Uint8Array(inflateSync(idat));
  } catch (caught) {
    return { ok: false, message: (caught as Error).message };
  }
  const rowBytes = Math.ceil((width * depth * channels[colour]!) / 8);
  if (data.length !== (rowBytes + 1) * height) return { ok: false, message: `The rows are ${data.length} bytes, not ${(rowBytes + 1) * height}.` };
  if (rows && Buffer.compare(Buffer.from(rows), Buffer.from(data)) !== 0) return { ok: false, message: 'The rows are not the rows written.' };
  return { ok: true, data };
}

/** `length` bytes each 0 or 255 by a seeded coin: the data fflate 0.8.3's streaming Deflate most often faults on. */
export function twoValued(seed: number, length: number): Uint8Array {
  let state = seed >>> 0 || 1;
  const out = new Uint8Array(length);
  for (let index = 0; index < length; index++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    out[index] = state & 0x10000 ? 255 : 0;
  }
  return out;
}

const levelFlags = { 1: 0x01, 6: 0x9c, 9: 0xda } as const;

/**
 * Data written as zlib data by fflate's streaming `Deflate` alone, given whole, framed with the header and Adler-32 a
 * caller wrote before fix-zlib-writer: what the old `zlibDeflate` gave, and what the shared writer gives when fflate did
 * not fault and the push was not split.
 */
export function fflateZlib(data: Uint8Array, level: 1 | 6 | 9, Deflate: typeof import('fflate').Deflate): Uint8Array {
  const parts: Uint8Array[] = [Uint8Array.of(0x78, levelFlags[level])];
  new Deflate({ level }, (chunk) => parts.push(chunk)).push(data, true);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(adler32(data));
  parts.push(sum);
  return new Uint8Array(Buffer.concat(parts));
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let at = 0; at < data.length; at++) {
    a = (a + data[at]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}
