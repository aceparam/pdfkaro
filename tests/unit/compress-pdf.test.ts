// The Compress PDF engine: which pictures are candidates, the pixel limit, the
// picture steps with their limits, and real runs on every file in the test set
// and on the files made for this tool, with the same qpdf the browser uses.
// Pictures are decoded and drawn through @napi-rs/canvas in place of the
// worker's createImageBitmap and OffscreenCanvas, and pages drawn by PDF.js.
// Which side of the 10% line a JPG that is not too large falls on depends on
// the encoder, so it is not asserted here; the end-to-end test checks it in Chromium.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from '@cantoo/pdf-lib';
import { Deflate, Inflate } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createQpdf, OutputLimit, type Qpdf } from '../../src/engines/qpdf';
import type { ObjectEntry } from '../../src/engines/qpdf-json';
import { PackAllowance } from '../../src/engines/pack';
import { scaleDown } from '../../src/engines/resample';
import {
  canShrink,
  keepBelow,
  losslessBudgetFor,
  losslessOptions,
  losslessWork,
  losslessWorkBase,
  losslessWorkPerByte,
  newDictionary,
  pastLosslessBudget,
  pictureContext,
  pixelLimit,
  scaledWeight,
  shrinkJpeg,
  shrinkLossless,
  unpackedSize,
  type Candidate,
} from '../../src/engines/shrink';
import { openDocument } from '../../src/engines/thumbnail';
import { inspect, run } from '../../src/engines/tools/compress-pdf';
import type { EngineSignal, EngineTools } from '../../src/engines/types';
import { shownProgress } from './signals';
import { progressFraction, progressLine } from '../../src/widget/format';
import { strictPdf } from './strict-flate';
import { jpegCanvasMaker, pictureDecoder, tools as drawingTools } from './thumbnail-helpers';
import { splitWalked } from '../../src/workers/worker-core';
import { decryptAesCbcKey as decryptAesCbc, inflateStreamKey as inflateStream } from './listing-estimate-helpers';
import { buildPdf } from './opening-helpers';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));
const password = 'open-sesame';

/** Every byte fflate's Inflate gives out, counted, so a test can see no data was inflated past its limit. */
const inflated = { bytes: 0, calls: 0 };
class CountingInflate {
  private readonly inner: Inflate;
  constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
    inflated.calls++;
    this.inner = new Inflate((chunk, final) => {
      inflated.bytes += chunk.length;
      ondata(chunk, final);
    });
  }
  push(chunk: Uint8Array, final?: boolean) {
    this.inner.push(chunk, final);
  }
}
// The browser's decompressor, which the worker always gives (the --recompress-flate count needs it, bound-stream-unpacking).
const tools: EngineTools = { ...drawingTools, qpdf: makeQpdf, fflate: async () => ({ Inflate: CountingInflate, Deflate }), inflateStream, decryptAesCbc };

async function compress(file: Uint8Array, passwords: (string | undefined)[] = []) {
  const progress: EngineSignal[] = [];
  const outputs = await run([file], { passwords }, (step) => progress.push(step), tools);
  return { output: outputs[0], outputs, progress };
}

async function qpdfOn(bytes: Uint8Array, args: string[]): Promise<{ code: number; out: string; printed: string }> {
  const qpdf: Qpdf = await makeQpdf();
  qpdf.write('/check.pdf', bytes);
  return qpdf.call([...args, '/check.pdf']);
}
const passwordArgs = (given?: string) => (given === undefined ? [] : [`--password=${given}`]);

type Stream = { id: string; dict: Record<string, unknown>; data: Buffer };
/** Every stream in a file: its dictionary and its data, raw (as stored) or decoded. */
async function streamsOf(bytes: Uint8Array, { decoded = false, given }: { decoded?: boolean; given?: string } = {}): Promise<{ streams: Stream[]; objects: Record<string, { value?: unknown; stream?: { dict: Record<string, unknown> } }> }> {
  const level = decoded ? 'generalized' : 'none';
  const { out } = await qpdfOn(bytes, [...passwordArgs(given), '--json=2', '--json-key=qpdf', `--decode-level=${level}`, '--json-stream-data=inline']);
  const objects = (JSON.parse(out) as { qpdf: [unknown, Record<string, { value?: unknown; stream?: { dict: Record<string, unknown>; data?: string } }>] }).qpdf[1];
  const streams = Object.entries(objects).flatMap(([key, entry]) => (entry.stream ? [{ id: key.slice(4), dict: entry.stream.dict, data: Buffer.from(entry.stream.data ?? '', 'base64') }] : []));
  return { streams, objects };
}
const images = (streams: Stream[]) => streams.filter((stream) => stream.dict['/Subtype'] === '/Image');
/** A dictionary without its length and with references blanked, so the same picture compares equal in two files. */
const shape = (dict: Record<string, unknown>) =>
  JSON.stringify(Object.fromEntries(Object.entries(dict).filter(([key]) => key !== '/Length').map(([key, value]) => [key, JSON.stringify(value).replace(/\d+ \d+ R/g, 'ref')])));

/** The whole file with object streams undone and its streams decoded, as text. */
async function decodedText(bytes: Uint8Array, given?: string): Promise<string> {
  const qpdf = await makeQpdf();
  qpdf.write('/r.pdf', bytes);
  qpdf.call([...passwordArgs(given), '--qdf', '--object-streams=disable', '--decode-level=generalized', '/r.pdf', '/q.pdf']);
  return Buffer.from(qpdf.read('/q.pdf')).toString('latin1');
}

/** A page drawn by PDF.js, as RGBA pixels, inside a 200 by 283 box. */
async function drawn(bytes: Uint8Array, page: number, given?: string) {
  // PDF.js takes the bytes it is given, so it gets a copy.
  const doc = await openDocument(bytes.slice(), given, drawingTools);
  try {
    const image = await loadImage(Buffer.from(await doc.render(page, { width: 200, height: 283 })));
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.getContext('2d').getImageData(0, 0, image.width, image.height);
  } finally {
    await doc.close();
  }
}
/** The mean difference of two drawings of the same size, from 0 to 255. */
function meanDifference(a: { data: Uint8ClampedArray; width: number; height: number }, b: { data: Uint8ClampedArray; width: number; height: number }) {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let sum = 0;
  for (let at = 0; at < a.data.length; at += 4) for (let c = 0; c < 3; c++) sum += Math.abs(a.data[at + c]! - b.data[at + c]!);
  return sum / ((a.data.length / 4) * 3);
}

// ---------------------------------------------------------------------------

describe('which pictures are candidates', () => {
  const objects = new Map<string, ObjectEntry>([
    ['20 0 R', { stream: { dict: { '/N': 3 } } }],
    ['21 0 R', { stream: { dict: { '/N': 1 } } }],
    ['22 0 R', { stream: { dict: { '/N': 4 } } }],
    ['30 0 R', { stream: { dict: { '/Subtype': '/Image', '/Width': 10, '/Height': 10, '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 8 } } }],
    ['31 0 R', { stream: { dict: { '/Subtype': '/Image', '/Width': 10, '/Height': 10, '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 8, '/Matte': [0, 0, 0] } } }],
    // A picture that names 40 0 R as its soft mask and 41 0 R as its mask.
    ['50 0 R', { stream: { dict: { '/Subtype': '/Image', '/SMask': '40 0 R', '/Mask': '41 0 R' } } }],
  ]);
  const all = pictureContext(objects);
  const jpeg = { '/Type': '/XObject', '/Subtype': '/Image', '/Width': 2480, '/Height': 3508, '/ColorSpace': '/DeviceRGB', '/BitsPerComponent': 8, '/Filter': '/DCTDecode', '/Length': 9 };
  const lossless = { ...jpeg, '/Filter': '/FlateDecode' };
  const check = (dict: Record<string, unknown>, id = '9 0 R') => canShrink(id, dict, all);

  it('takes 8-bit grey and RGB JPGs, and RGB ICC profiles', () => {
    expect(check(jpeg)).toEqual<Candidate>({ kind: 'jpeg', width: 2480, height: 3508, components: 3, deviceGray: false, predictor: false });
    expect(check({ ...jpeg, '/ColorSpace': '/DeviceGray' })).toMatchObject({ kind: 'jpeg', components: 1, deviceGray: true });
    expect(check({ ...jpeg, '/ColorSpace': ['/ICCBased', '20 0 R'] })).toMatchObject({ components: 3, deviceGray: false });
    expect(check({ ...jpeg, '/Filter': ['/DCTDecode'] })).toMatchObject({ kind: 'jpeg' });
  });

  it('takes pictures stored without loss, with no predictor or a PNG predictor that matches', () => {
    expect(check(lossless)).toMatchObject({ kind: 'lossless', predictor: false });
    for (const predictor of [10, 12, 15]) {
      expect(check({ ...lossless, '/DecodeParms': { '/Predictor': predictor, '/Colors': 3, '/BitsPerComponent': 8, '/Columns': 2480 } })).toMatchObject({ kind: 'lossless', predictor: true });
    }
    expect(check({ ...lossless, '/ColorSpace': '/DeviceGray', '/DecodeParms': { '/Predictor': 15, '/Columns': 2480 } })).toMatchObject({ components: 1, predictor: true });
  });

  it('keeps the allowed keys and its own soft mask with no /Matte', () => {
    const allowed = { ...jpeg, '/Interpolate': true, '/Intent': '/Perceptual', '/Metadata': '60 0 R', '/StructParent': 3, '/ID': 'b:00', '/Name': '/Im1', '/OC': '61 0 R', '/SMask': '30 0 R' };
    expect(check(allowed)).toMatchObject({ kind: 'jpeg' });
  });

  it('leaves alone every other picture', () => {
    const refused: [string, Record<string, unknown>, string?][] = [
      ['not a picture', { ...jpeg, '/Subtype': '/Form' }],
      ['1 bit', { ...jpeg, '/BitsPerComponent': 1 }],
      ['16 bits', { ...jpeg, '/BitsPerComponent': 16 }],
      ['a colour-key mask', { ...jpeg, '/Mask': [0, 10, 0, 10, 0, 10] }],
      ['a mask picture', { ...jpeg, '/Mask': '41 0 R' }],
      ['a decode array', { ...jpeg, '/Decode': [1, 0, 1, 0, 1, 0] }],
      ['an image mask', { ...jpeg, '/ImageMask': true }],
      ['alternates', { ...jpeg, '/Alternates': [] }],
      ['OPI', { ...jpeg, '/OPI': {} }],
      ['a soft mask in its data', { ...jpeg, '/SMaskInData': 1 }],
      ['an unknown key', { ...jpeg, '/Whatever': 1 }],
      ['no width', { ...jpeg, '/Width': undefined }],
      ['a width of 0', { ...jpeg, '/Width': 0 }],
      ['a width that is not whole', { ...jpeg, '/Width': 10.5 }],
      ['a width given by reference', { ...jpeg, '/Width': '12 0 R' }],
      ['more than 50 million pixels', { ...jpeg, '/Width': 10_000, '/Height': 5_001 }],
      ['CMYK', { ...jpeg, '/ColorSpace': '/DeviceCMYK' }],
      ['indexed', { ...jpeg, '/ColorSpace': ['/Indexed', '/DeviceRGB', 1, 'b:000000ffffff'] }],
      ['a grey ICC profile', { ...jpeg, '/ColorSpace': ['/ICCBased', '21 0 R'] }],
      ['a CMYK ICC profile', { ...jpeg, '/ColorSpace': ['/ICCBased', '22 0 R'] }],
      ['an ICC profile that is not there', { ...jpeg, '/ColorSpace': ['/ICCBased', '99 0 R'] }],
      ['a colour space by reference', { ...jpeg, '/ColorSpace': '23 0 R' }],
      ['JPEG 2000', { ...jpeg, '/Filter': '/JPXDecode' }],
      ['CCITT', { ...jpeg, '/Filter': '/CCITTFaxDecode' }],
      ['JBIG2', { ...jpeg, '/Filter': '/JBIG2Decode' }],
      ['two filters', { ...jpeg, '/Filter': ['/FlateDecode', '/DCTDecode'] }],
      ['no filter', { ...jpeg, '/Filter': undefined }],
      ['a JPG with decode parameters', { ...jpeg, '/DecodeParms': { '/ColorTransform': 0 } }],
      ['a TIFF predictor', { ...lossless, '/DecodeParms': { '/Predictor': 2, '/Colors': 3, '/Columns': 2480 } }],
      ['a predictor with the wrong colours', { ...lossless, '/DecodeParms': { '/Predictor': 15, '/Colors': 1, '/Columns': 2480 } }],
      ['a predictor with the wrong columns', { ...lossless, '/DecodeParms': { '/Predictor': 15, '/Colors': 3, '/Columns': 2479 } }],
      ['a predictor with the wrong bits', { ...lossless, '/DecodeParms': { '/Predictor': 15, '/Colors': 3, '/BitsPerComponent': 16, '/Columns': 2480 } }],
      ['an unknown decode parameter', { ...lossless, '/DecodeParms': { '/Predictor': 15, '/Colors': 3, '/Columns': 2480, '/EarlyChange': 0 } }],
      ['decode parameters with no predictor', { ...lossless, '/DecodeParms': {} }],
      ['its soft mask has /Matte', { ...jpeg, '/SMask': '31 0 R' }],
      ['its soft mask is not there', { ...jpeg, '/SMask': '99 0 R' }],
      ['its soft mask is not a reference', { ...jpeg, '/SMask': '/None' }],
      ['it is another picture’s soft mask', jpeg, '40 0 R'],
      ['it is another picture’s mask', jpeg, '41 0 R'],
    ];
    for (const [what, dict, id] of refused) expect(check(dict, id), what).toBeNull();
  });
});

describe('the pixel limit', () => {
  const page = (dict: Record<string, unknown>): [string, ObjectEntry] => [`${Math.random()}`.slice(2, 6) + ' 0 R', { value: { '/Type': '/Page', ...dict } }];

  it('is 150 pixels to the inch across the largest page, rounded up', () => {
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, 595.28, 841.89] })]))).toBe(1754);
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, 72, 72] }), page({ '/MediaBox': [0, 0, 612, 792] })]))).toBe(1650);
    expect(pixelLimit(new Map([page({ '/MediaBox': [100, 100, 28, 64] })]))).toBe(150);
  });

  it('takes the crop box before the media box, either inherited, and scales by /UserUnit', () => {
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, 595, 842], '/CropBox': [0, 0, 72, 144] })]))).toBe(300);
    const tree = new Map<string, ObjectEntry>([
      ['1 0 R', { value: { '/Type': '/Pages', '/MediaBox': [0, 0, 144, 72], '/Parent': '2 0 R' } }],
      ['2 0 R', { value: { '/Type': '/Pages', '/CropBox': [0, 0, 36, 36] } }],
      ['3 0 R', { value: { '/Type': '/Page', '/Parent': '1 0 R' } }],
    ]);
    expect(pixelLimit(tree)).toBe(75);
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, 72, 72], '/UserUnit': 2 })]))).toBe(300);
  });

  it('ignores boxes that are not four finite numbers, survives a loop in the tree, and is undefined with no box', () => {
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, 'x', 72] }), page({ '/MediaBox': [0, 0, 72, 72] })]))).toBe(150);
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, Number.POSITIVE_INFINITY, 72] })]))).toBeUndefined();
    expect(pixelLimit(new Map([page({ '/MediaBox': [0, 0, 72] })]))).toBeUndefined();
    const loop = new Map<string, ObjectEntry>([
      ['1 0 R', { value: { '/Type': '/Pages', '/Parent': '2 0 R' } }],
      ['2 0 R', { value: { '/Type': '/Pages', '/Parent': '1 0 R' } }],
      ['3 0 R', { value: { '/Type': '/Page', '/Parent': '1 0 R' } }],
    ]);
    expect(pixelLimit(loop)).toBeUndefined();
    expect(pixelLimit(new Map())).toBeUndefined();
  });
});

describe('the new dictionary', () => {
  it('keeps every allowed key but those written afresh, and changes the colour space only when asked', () => {
    const old = { '/Type': '/XObject', '/Subtype': '/Image', '/Width': 9, '/Height': 9, '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 8, '/Filter': '/FlateDecode', '/DecodeParms': { '/Predictor': 15 }, '/Length': 99, '/Interpolate': true, '/Metadata': '7 0 R', '/SMask': '8 0 R', '/Odd': 1 };
    expect(newDictionary(old, { width: 3, height: 4 }, '/DCTDecode', '/DeviceRGB')).toEqual({
      '/Type': '/XObject',
      '/Subtype': '/Image',
      '/Width': 3,
      '/Height': 4,
      '/ColorSpace': '/DeviceRGB',
      '/BitsPerComponent': 8,
      '/Filter': '/DCTDecode',
      '/Interpolate': true,
      '/Metadata': '7 0 R',
      '/SMask': '8 0 R',
    });
    expect(newDictionary(old, { width: 3, height: 4 }, '/FlateDecode')['/ColorSpace']).toBe('/DeviceGray');
  });
});

describe('data stored without loss', () => {
  const candidate: Candidate = { kind: 'lossless', width: 400, height: 400, components: 3, deviceGray: false, predictor: false };
  const dict = { '/Subtype': '/Image', '/Width': 400, '/Height': 400, '/ColorSpace': '/DeviceRGB', '/BitsPerComponent': 8, '/Filter': '/FlateDecode' };
  const fflate = { Inflate: CountingInflate, Deflate };

  it('is inflated no further than its exact size: data that inflates to 100 MB stops just past 480,000 bytes', () => {
    inflated.bytes = 0;
    expect(shrinkLossless(new Uint8Array(deflateSync(Buffer.alloc(100 * 1024 * 1024), { level: 9 })), dict, candidate, 150, fflate)).toBeUndefined();
    expect(inflated.bytes).toBeLessThan(400 * 400 * 3 + 2 * 1024 * 1024);
  });

  it('counts one predictor byte per row, and refuses data that inflates to less or more', () => {
    const rows = Buffer.alloc((400 * 3 + 1) * 400);
    const withPredictor = { ...candidate, predictor: true };
    expect(shrinkLossless(new Uint8Array(deflateSync(rows)), dict, withPredictor, 150, fflate)).toMatchObject({ dict: { '/Width': 150, '/Height': 150 } });
    expect(shrinkLossless(new Uint8Array(deflateSync(rows)), dict, candidate, 150, fflate)).toBeUndefined();
    expect(shrinkLossless(new Uint8Array(deflateSync(rows.subarray(1))), dict, withPredictor, 150, fflate)).toBeUndefined();
    expect(shrinkLossless(new Uint8Array(deflateSync(Buffer.alloc(400 * 400 * 3 - 1))), dict, candidate, 150, fflate)).toBeUndefined();
  });

  it('is redone only when too large for the page, and only when smaller', () => {
    const data = new Uint8Array(deflateSync(Buffer.alloc(400 * 400 * 3, 7)));
    expect(shrinkLossless(data, dict, candidate, 400, fflate)).toBeUndefined();
    let seed = 1;
    const noisy = new Uint8Array(deflateSync(Buffer.from(Uint8Array.from({ length: 400 * 400 * 3 }, () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 0xff))));
    expect(shrinkLossless(noisy, dict, candidate, 200, fflate)).toMatchObject({ dict: { '/Width': 200, '/Height': 200, '/Filter': '/FlateDecode' } });
  });
});

describe('lossless pictures under the packing allowance and the lossless work budget (bound-fflate-packing)', () => {
  const candidate: Candidate = { kind: 'lossless', width: 400, height: 400, components: 3, deviceGray: false, predictor: false };
  const dict = { '/Subtype': '/Image', '/Width': 400, '/Height': 400, '/ColorSpace': '/DeviceRGB', '/BitsPerComponent': 8, '/Filter': '/FlateDecode' };
  const fflate = { Inflate, Deflate };
  let seed = 3;
  const noisy = new Uint8Array(deflateSync(Buffer.from(Uint8Array.from({ length: 400 * 400 * 3 }, () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 0xff))));

  it('asks one deflate grant of the scaled size once the picture is read, packing at level 6, and level 1 with none', () => {
    const allowance = new PackAllowance(0);
    const before = allowance.left;
    const granted = shrinkLossless(noisy, dict, candidate, 200, fflate, allowance)!;
    expect(before - allowance.left).toBe(200 * 200 * 3);
    expect(granted.data[1]).toBe(0x9c);
    const quick = shrinkLossless(noisy, dict, candidate, 200, fflate)!;
    expect(quick.data[1]).toBe(0x01);
    // Past the allowance: no grant, level 1, nothing taken.
    const spent = new PackAllowance(0);
    expect(spent.deflateGrant(spent.left)).toBeDefined();
    expect(shrinkLossless(noisy, dict, candidate, 200, fflate, spent)!.data[1]).toBe(0x01);
  });

  it('asks no grant for a picture that cannot be read', () => {
    const allowance = new PackAllowance(0);
    const before = allowance.left;
    expect(shrinkLossless(new Uint8Array(deflateSync(Buffer.alloc(10))), dict, candidate, 200, fflate, allowance)).toBeUndefined();
    expect(allowance.left).toBe(before);
  });

  it('counts the source and three times the scaled size, and nothing for a picture not scaled', () => {
    expect(losslessWork(candidate, 200)).toBe(400 * 400 * 3 + scaledWeight * 200 * 200 * 3);
    expect(losslessWork({ ...candidate, predictor: true }, 200)).toBe((400 * 3 + 1) * 400 + scaledWeight * 200 * 200 * 3);
    expect(losslessWork(candidate, 400)).toBe(0);
    expect(losslessWork({ ...candidate, kind: 'jpeg' }, 200)).toBe(0);
  });

  it('leaves the pictures past the budget, largest work first, ties in listing order', () => {
    const listed = (id: string, side: number) => ({ id, dict: {}, candidate: { ...candidate, width: side, height: side } });
    const pictures = [listed('a', 400), listed('b', 800), listed('c', 400), listed('d', 300), listed('e', 100)];
    const work = (side: number) => losslessWork({ ...candidate, width: side, height: side }, 200);
    expect(pastLosslessBudget(pictures, 200, work(800) + work(400))).toEqual(new Set(['c', 'd']));
    expect(pastLosslessBudget(pictures, 200, work(800) + work(400) + work(300))).toEqual(new Set(['c']));
    // A picture past what is left is left, and smaller ones after it still fit.
    expect(pastLosslessBudget(pictures, 200, work(800) - 1)).toEqual(new Set(['b', 'd']));
    expect(pastLosslessBudget(pictures, 200, losslessBudgetFor(0))).toEqual(new Set());
  });

  it('fits the 106 MB lossless scans: 12 A4 pages of RGB at 300 ppi, with a predictor, on A4 pages', () => {
    const scan = { id: '', dict: {}, candidate: { ...candidate, width: 2480, height: 3508, predictor: true } };
    const limit = Math.ceil((842 / 72) * 150);
    const pictures = Array.from({ length: 12 }, (_, at) => ({ ...scan, id: String(at) }));
    expect(12 * losslessWork(scan.candidate, limit)).toBeLessThanOrEqual(losslessWorkBase);
    expect(pastLosslessBudget(pictures, limit, losslessBudgetFor(106_440_092))).toEqual(new Set());
  });

  it('grows the budget with the file: 576 MiB and 16 bytes for each byte of the file (stage 2)', () => {
    expect(losslessWorkBase).toBe(576 * 1024 * 1024);
    expect(losslessWorkPerByte).toBe(16);
    expect(losslessBudgetFor(0)).toBe(losslessWorkBase);
    expect(losslessBudgetFor(21_193_495)).toBe(losslessWorkBase + 16 * 21_193_495);
    // A picture that fits a larger file's budget but not a small one's.
    const scan = { id: 's', dict: {}, candidate: { ...candidate, width: 2480, height: 3508, predictor: true } };
    const limit = Math.ceil((842 / 72) * 150);
    const pictures = Array.from({ length: 14 }, (_, at) => ({ ...scan, id: String(at) }));
    expect(pastLosslessBudget(pictures, limit, losslessBudgetFor(0)).size).toBeGreaterThan(0);
    expect(pastLosslessBudget(pictures, limit, losslessBudgetFor(14 * 8_870_000))).toEqual(new Set());
  });

  it('asks a deflate grant of exactly the bytes the scaled picture holds, for 1, 3 and 4 components (stage 2)', () => {
    // A grant asked for fewer bytes than our deflate pushes would throw in `take`; for more, it would hold back bytes
    // nothing packs. `unpackedSize` must be the length `scaleDown` gives, the length `encodeLossless` deflates.
    for (const components of [1, 3, 4]) {
      for (const [width, height, toWidth, toHeight] of [
        [400, 400, 200, 200],
        [401, 333, 157, 131],
        [3300, 2550, 1650, 1275],
        [7, 5, 1, 1],
      ] as const) {
        const samples = new Uint8Array(width * height * components);
        for (let at = 0; at < samples.length; at++) samples[at] = (at * 37) & 255;
        expect(scaleDown(samples, width, height, components, toWidth, toHeight).length, `${components} ${width}x${height}`).toBe(unpackedSize({ width: toWidth, height: toHeight }, { components }));
      }
    }
  });
});

describe('lossless pictures the final write packs again (bound-fflate-packing, stage 2)', () => {
  it('keeps a scaled picture larger than its stored data when the final write packs it again, and leaves it otherwise', async () => {
    // A scan of clean text on white with no grain: the scanner's packing finds its repeated letters, but scaled, the
    // letters' edges turn grey at two offsets, and our level 1 packs it larger than what the file stored. With the final
    // write packing it again, the whole file is judged instead.
    const { nearWhiteScan } = await import('./packing-helpers');
    const raw = new Uint8Array(deflateSync(nearWhiteScan(5, 0), { level: 6 }));
    const candidate: Candidate = { kind: 'lossless', width: 2480, height: 3508, components: 1, deviceGray: true, predictor: false };
    const dict = { '/Subtype': '/Image', '/Width': 2480, '/Height': 3508, '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 8, '/Filter': '/FlateDecode' };
    const fflate = { Inflate, Deflate };
    expect(shrinkLossless(raw, dict, candidate, 1755, fflate)).toBeUndefined();
    const kept = shrinkLossless(raw, dict, candidate, 1755, fflate, undefined, true)!;
    expect(kept.data.length).toBeGreaterThanOrEqual(raw.length);
    expect(kept.dict['/Width']).toBe(1241);
  });

  it(
    'gives a smaller file from 12 near-white grey A4 scans, every picture scaled, the final write granted and no picture deflate granted',
    async () => {
      const { nearWhiteScans, packingTools, withGrants } = await import('./packing-helpers');
      const file = nearWhiteScans(12);
      const capture = packingTools();
      const { value: outputs, deflated } = await withGrants(() => run([file], {}, () => {}, { ...tools, qpdf: capture.tools.qpdf }));
      expect(outputs).toHaveLength(1);
      expect(outputs[0]!.length).toBeLessThanOrEqual(file.length * keepBelow);
      // The final write repacks every picture (--recompress-flate), so the pictures pack at level 1 and ask no grant,
      // and the write keeps the allowance for itself.
      expect(deflated).toEqual([]);
      expect(capture.grantedWrites()).toBe(1);
      const qpdf = await makeQpdf();
      qpdf.write('/s.pdf', outputs[0]!);
      const objects = JSON.parse(qpdf.call(['--json=2', '--json-key=qpdf', '--json-stream-data=none', '/s.pdf']).out).qpdf[1] as Record<string, { stream?: { dict: Record<string, unknown> } }>;
      const sizes = Object.values(objects).flatMap(({ stream }) => (stream?.dict['/Subtype'] === '/Image' ? [`${stream.dict['/Width']}x${stream.dict['/Height']}`] : []));
      // Each scaled to 150 pixels to the inch across the page's longer side (841.89 points, rounded up: 1,755 pixels).
      expect(sizes).toEqual(Array.from({ length: 12 }, () => '1241x1755'));
    },
    180_000,
  );
});

describe('a large JPG that would come out bigger', () => {
  it('is left as it was when saving it again at its new size makes it bigger', async () => {
    const canvas = createCanvas(400, 400);
    const context = canvas.getContext('2d');
    for (let index = 0; index < 400; index++) {
      context.fillStyle = `hsl(${(index * 37) % 360}, 70%, ${30 + (index % 40)}%)`;
      context.fillRect((index * 97) % 400, (index * 53) % 400, 40, 30);
    }
    const raw = new Uint8Array(await canvas.encode('jpeg', 10));
    const candidate: Candidate = { kind: 'jpeg', width: 400, height: 400, components: 3, deviceGray: false, predictor: false };
    const dict = { '/Subtype': '/Image', '/Width': 400, '/Height': 400, '/ColorSpace': '/DeviceRGB', '/BitsPerComponent': 8, '/Filter': '/DCTDecode' };
    // An encoder that writes far more than the old picture: quality 100 whatever it is asked for.
    const generous = { ...jpegCanvasMaker, jpeg: (target: unknown) => jpegCanvasMaker.jpeg(target, 1) };
    const scaled = createCanvas(300, 300);
    scaled.getContext('2d').drawImage(canvas, 0, 0, 300, 300);
    expect((await generous.jpeg(scaled)).length).toBeGreaterThan(raw.length);
    expect(await shrinkJpeg(raw, dict, candidate, 300, pictureDecoder, generous)).toBeUndefined();
    // The same picture with an encoder that writes less is made smaller.
    const sparing = { ...jpegCanvasMaker, jpeg: (target: unknown) => jpegCanvasMaker.jpeg(target, 0.01) };
    expect(await shrinkJpeg(raw, dict, candidate, 300, pictureDecoder, sparing)).toMatchObject({ dict: { '/Width': 300, '/Height': 300 } });
  });
});

describe('a large JPG in a file that needs a password', () => {
  it('is made smaller, and the file keeps its password and restrictions', async () => {
    const file = fixture('compress-password.pdf');
    await expect(compress(file)).rejects.toThrow();
    const { output } = await compress(file, [password]);
    expect((await qpdfOn(output!, ['--check'])).code).toBe(2);
    expect((await qpdfOn(output!, [`--password=${password}`, '--check'])).code).toBe(0);
    expect((await qpdfOn(output!, [`--password=${password}`, '--show-encryption'])).out).toBe((await qpdfOn(file, [`--password=${password}`, '--show-encryption'])).out);
    const [picture] = images((await streamsOf(output!, { given: password })).streams);
    expect(picture!.dict).toMatchObject({ '/Width': 600, '/Height': 600, '/Filter': '/DCTDecode' });
  });
});

describe('a JPG whose header disagrees with its dictionary', () => {
  it('is never decoded: a 20,000 by 20,000 frame under 100 by 100, or four colours under RGB', async () => {
    const before = pictureDecoder.calls;
    // A JPG frame that says 20,000 by 20,000, with nothing behind it.
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x4e, 0x20, 0x4e, 0x20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]), Buffer.from([0xff, 0xda, 0, 12, 3, 1, 0, 2, 0, 3, 0, 0, 63, 0, 0x12, 0x34, 0xff, 0xd9])]);
    const small: Candidate = { kind: 'jpeg', width: 100, height: 100, components: 3, deviceGray: false, predictor: false };
    const dict = { '/Subtype': '/Image', '/Width': 100, '/Height': 100, '/ColorSpace': '/DeviceRGB', '/BitsPerComponent': 8, '/Filter': '/DCTDecode' };
    expect(await shrinkJpeg(new Uint8Array(big), dict, small, 50, pictureDecoder, jpegCanvasMaker)).toBeUndefined();
    const cmyk = new Uint8Array(readFileSync(join(__dirname, '../fixtures/pictures/cmyk.jpg')));
    expect(await shrinkJpeg(cmyk, { ...dict, '/Width': 200 }, { ...small, width: 200 }, 50, pictureDecoder, jpegCanvasMaker)).toBeUndefined();
    expect(pictureDecoder.calls).toBe(before);
  });

  it('in a file: never decoded, and kept as stored, so a new file fails qpdf --check as the file itself does', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([36, 36]);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x4e, 0x20, 0x4e, 0x20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]), Buffer.from([0xff, 0xda, 0, 12, 3, 1, 0, 2, 0, 3, 0, 0, 63, 0, 0x12, 0x34, 0xff, 0xd9])]);
    const ref = doc.context.register(doc.context.stream(big, { Type: 'XObject', Subtype: 'Image', Width: 100, Height: 100, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }));
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(36, 0, 0, 36, 0, 0), drawObject(page.node.newXObject('Im', ref)), popGraphicsState());
    const file = await doc.save();
    expect((await qpdfOn(file, ['--check'])).code).toBe(2);
    const before = pictureDecoder.calls;
    // The job's own check is structural (bound-final-check) and never decodes a picture, so the file's own bad JPG is
    // no longer the job's failure: it goes into any new file as it was.
    const { output } = await compress(file);
    expect(pictureDecoder.calls).toBe(before);
    // qpdf repacks the rest of the file, so a new file is given; it keeps the bad JPG as stored.
    expect(output).toBeDefined();
    expect((await qpdfOn(output!, ['--check'])).code).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Real runs.

/** Each file in the test set and what compressing it gives: a smaller file, or none. */
const outcomes: [string, 'smaller' | 'none', string?][] = [
  ['text.pdf', 'smaller'],
  ['pages-500.pdf', 'smaller'],
  ['scanned.pdf', 'smaller'],
  ['password.pdf', 'smaller', password],
  ['restricted.pdf', 'smaller'],
  ['warning.pdf', 'smaller'],
  ['form.pdf', 'smaller'],
  ['mixed.pdf', 'smaller'],
  ['rich.pdf', 'smaller'],
  ['images.pdf', 'smaller'],
  ['tagged.pdf', 'smaller'],
  ['compress-scans.pdf', 'smaller'],
  ['compress-lossless.pdf', 'smaller'],
  ['compress-small-jpg.pdf', 'smaller'],
  ['compress-kinds.pdf', 'smaller'],
  ['compress-text.pdf', 'smaller'],
  ['compress-packed.pdf', 'none'],
  ['compress-jpeg-mismatch.pdf', 'smaller'],
  ['compress-flate-bomb.pdf', 'none'],
  ['compress-password.pdf', 'smaller', password],
];

describe('compressing every file in the test set', () => {
  it.each(outcomes)('%s: %s, passing qpdf --check, with the same pages', async (name, expected, given) => {
    const file = fixture(name);
    const { output, outputs } = await compress(file, [given]);
    if (expected === 'none') expect(outputs).toEqual([]);
    if (expected === 'smaller') expect(output).toBeDefined();
    if (!output) return;
    expect(output.length).toBeLessThanOrEqual(file.length * keepBelow);
    const check = await qpdfOn(output, [...passwordArgs(given), '--check']);
    expect(check.code, check.printed).toBe(0);
    // Every Flate stream, the new pictures included, read by a strict reader (fix-zlib-writer).
    const strict = await strictPdf(output, given);
    expect(strict.refused, strict.first).toBe(0);
    const pages = async (bytes: Uint8Array) => (await qpdfOn(bytes, [...passwordArgs(given), '--show-npages'])).out.trim();
    expect(await pages(output)).toBe(await pages(file));
  }, 60_000);

  it('refuses damaged files and anything that is not a PDF', async () => {
    for (const name of ['damaged-xref.pdf', 'damaged-cut.pdf', 'not-a-pdf.pdf']) await expect(compress(fixture(name)), name).rejects.toThrow();
  });

  it('reads files as the other PDF tools do', async () => {
    await expect(inspect(fixture('password.pdf'), undefined, tools)).resolves.toEqual({ kind: 'needs-password' });
    expect(splitWalked(await inspect(fixture('compress-scans.pdf'), undefined, tools)).outcome).toEqual({ kind: 'ready', pages: 3 });
  });
});

describe('the scans', () => {
  it('scales each 300 pixels-to-the-inch scan to 150 across A4, with progress in real units that never goes back', async () => {
    const file = fixture('compress-scans.pdf');
    const before = pictureDecoder.calls;
    const { output, progress } = await compress(file);
    expect(pictureDecoder.calls - before).toBe(2);
    expect(progress[0]).toEqual({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    expect(shownProgress(progress).map((step) => progressLine(step, 'Writing the compressed file'))).toEqual([
      'Reading the file',
      'Picture 1 of 3',
      'Picture 2 of 3',
      'Picture 3 of 3',
      'Writing the compressed file',
    ]);
    const fractions = shownProgress(progress).map(progressFraction);
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    // Writing sits at 0.8 and never reports full; the result follows at once.
    expect(fractions.at(-1)).toBeCloseTo(0.8);
    const pictures = images((await streamsOf(output!)).streams).map((image) => image.dict);
    expect(pictures.map((dict) => [dict['/Width'], dict['/Height'], dict['/Filter'], dict['/ColorSpace'], dict['/DecodeParms']]).sort()).toEqual([
      [1240, 1754, '/DCTDecode', '/DeviceRGB', undefined],
      [1240, 1754, '/DCTDecode', '/DeviceRGB', undefined],
      [1240, 1754, '/FlateDecode', '/DeviceRGB', undefined],
    ]);
    // Long side 1754, as 150 pixels to the inch across A4's 841.89 points gives.
    expect(output!.length).toBeLessThan(file.length / 2);
  }, 60_000);

  it('drops the camera and place markers, and each page looks as it did; the grey scan still draws grey', async () => {
    const file = fixture('compress-scans.pdf');
    expect(Buffer.from(file).toString('latin1')).toContain('SECRET-CAMERA-MAKE');
    const { output } = await compress(file);
    const text = await decodedText(output!);
    expect(text).not.toMatch(/SECRET-|Exif/);
    for (const page of [1, 2, 3]) {
      const was = await drawn(file, page);
      const now = await drawn(output!, page);
      expect(meanDifference(was, now), `page ${page}`).toBeLessThan(4);
      if (page === 2) {
        let colour = 0;
        for (let at = 0; at < now.data.length; at += 4) colour = Math.max(colour, Math.abs(now.data[at]! - now.data[at + 1]!), Math.abs(now.data[at + 1]! - now.data[at + 2]!));
        expect(colour).toBeLessThanOrEqual(3);
      }
    }
  }, 120_000);
});

describe('pictures stored without loss', () => {
  it('a large screenshot is scaled to 150 across A4 and stored without loss again, looking as it did', async () => {
    const file = fixture('compress-lossless.pdf');
    const { output } = await compress(file);
    const [picture] = images((await streamsOf(output!)).streams);
    expect(picture!.dict).toMatchObject({ '/Width': 1754, '/Height': 987, '/Filter': '/FlateDecode', '/ColorSpace': '/DeviceRGB', '/BitsPerComponent': 8 });
    expect(picture!.dict['/DecodeParms']).toBeUndefined();
    expect(meanDifference(await drawn(file, 1), await drawn(output!, 1))).toBeLessThan(4);
  }, 60_000);
});

describe('pictures that are left alone', () => {
  it('CMYK, CCITT, an image mask, a colour-key mask, grey ICC and a soft mask with /Matte stay as they were; an RGB ICC picture is made smaller, its soft mask not', async () => {
    const file = fixture('compress-kinds.pdf');
    const before = { raw: await streamsOf(file), decoded: await streamsOf(file, { decoded: true }) };
    const { output } = await compress(file);
    const after = { raw: await streamsOf(output!), decoded: await streamsOf(output!, { decoded: true }) };
    const find = (streams: Stream[], test: (dict: Record<string, unknown>) => boolean) => {
      const found = streams.filter((stream) => test(stream.dict));
      expect(found).toHaveLength(1);
      return found[0]!;
    };
    const kinds: [string, (dict: Record<string, unknown>) => boolean, 'raw' | 'decoded'][] = [
      ['CMYK JPG', (dict) => dict['/ColorSpace'] === '/DeviceCMYK', 'raw'],
      ['CCITT scan', (dict) => dict['/Filter'] === '/CCITTFaxDecode', 'raw'],
      ['image mask', (dict) => dict['/ImageMask'] === true, 'decoded'],
      ['colour-key mask', (dict) => Array.isArray(dict['/Mask']), 'decoded'],
      ['soft mask with /Matte', (dict) => '/Matte' in dict, 'decoded'],
      ['picture over a /Matte mask', (dict) => dict['/ColorSpace'] === '/DeviceRGB' && '/SMask' in dict, 'decoded'],
      ['grey soft mask', (dict) => dict['/ColorSpace'] === '/DeviceGray' && dict['/BitsPerComponent'] === 8 && !('/Matte' in dict), 'decoded'],
    ];
    for (const [what, test, how] of kinds) {
      const was = find(images(before[how].streams), test);
      const now = find(images(after[how].streams), test);
      expect(shape(now.dict), what).toBe(shape(was.dict));
      expect(now.data.equals(was.data), what).toBe(true);
    }
    // The grey ICC picture, found by its profile's /N.
    const greyIcc = (side: typeof before.raw) =>
      find(images(side.streams), (dict) => Array.isArray(dict['/ColorSpace']) && (side.objects[`obj:${(dict['/ColorSpace'] as string[])[1]}`]?.stream?.dict['/N'] as number) === 1);
    expect(greyIcc(after.decoded).data.equals(greyIcc(before.decoded).data)).toBe(true);
    expect(greyIcc(after.raw).dict['/Width']).toBe(400);
    // The RGB ICC picture: made smaller, its profile, /Interpolate and soft mask kept.
    const rgbIcc = find(images(after.raw.streams), (dict) => Array.isArray(dict['/ColorSpace']) && (after.raw.objects[`obj:${(dict['/ColorSpace'] as string[])[1]}`]?.stream?.dict['/N'] as number) === 3);
    expect(rgbIcc.dict).toMatchObject({ '/Width': 150, '/Height': 150, '/Filter': '/FlateDecode', '/Interpolate': true });
    const mask = after.raw.objects[`obj:${rgbIcc.dict['/SMask'] as string}`]!.stream!.dict;
    expect(mask).toMatchObject({ '/Width': 400, '/Height': 400 });
  }, 60_000);

  it('JPGs whose header disagrees with the dictionary are never decoded and stay byte for byte', async () => {
    const file = fixture('compress-jpeg-mismatch.pdf');
    const was = images((await streamsOf(file)).streams);
    const before = pictureDecoder.calls;
    const { output } = await compress(file);
    expect(pictureDecoder.calls).toBe(before);
    expect(output).toBeDefined();
    const now = images((await streamsOf(output!)).streams);
    expect(now.map((image) => image.data.toString('base64')).sort()).toEqual(was.map((image) => image.data.toString('base64')).sort());
  }, 60_000);

  it('a JPEG 2000 picture stays byte for byte', async () => {
    const file = fixture('images.pdf');
    const { output } = await compress(file);
    expect(output).toBeDefined();
    const jpx = (streams: Stream[]) => images(streams).find((image) => image.dict['/Filter'] === '/JPXDecode')!.data;
    expect(jpx((await streamsOf(output!)).streams).equals(jpx((await streamsOf(file)).streams))).toBe(true);
  });
});

describe('what the file keeps', () => {
  it('text that was never compressed is compressed, and kept', async () => {
    const file = fixture('compress-text.pdf');
    const { output } = await compress(file);
    expect(output!.length).toBeLessThan(file.length / 4);
    expect(await decodedText(output!)).toContain('(Page 2, line 3: plain text in a stream that was never compressed.) Tj');
  });

  it('a file already packed gives no file', async () => {
    expect((await compress(fixture('compress-packed.pdf'))).outputs).toEqual([]);
  });

  it('rich.pdf keeps its bookmarks, link, attached file and title', async () => {
    const { output } = await compress(fixture('rich.pdf'));
    const outline = JSON.parse((await qpdfOn(output!, ['--json=2', '--json-key=outlines'])).out) as { outlines: { title: string; destpageposfrom1: number }[] };
    expect(outline.outlines.map((item) => [item.title, item.destpageposfrom1])).toEqual([['Chapter one', 1], ['Chapter two', 2]]);
    expect(Object.keys((JSON.parse((await qpdfOn(output!, ['--json=2', '--json-key=attachments'])).out) as { attachments: object }).attachments)).toEqual(['note.txt']);
    const text = await decodedText(output!);
    expect(text).toContain('A note kept inside the PDF.');
    expect(text).toMatch(/\/Subtype \/Link/);
    expect(text).toContain('https://example.org/');
    expect((await PDFDocument.load(output!)).getTitle()).toBe('Bookmarks, a link and an attachment');
  });

  it('form.pdf keeps its fields and their values', async () => {
    const { output } = await compress(fixture('form.pdf'));
    const form = (await qpdfOn(output!, ['--json=2', '--json-key=acroform'])).out;
    expect(form).toContain('"fullname": "name"');
    expect(form).toContain('"fullname": "agree"');
    expect(form).toContain('Sample text');
  });

  it('tagged.pdf keeps everything', async () => {
    const { output } = await compress(fixture('tagged.pdf'));
    const text = await decodedText(output!);
    for (const kept of ['SECRET-PAGE-TWO-TEXT', 'SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE', 'SECRET-NOTE', 'SECRET-LINK', '/StructTreeRoot']) expect(text, kept).toContain(kept);
    // Field values are written as UTF-16, so they are read through qpdf's form JSON.
    expect((await qpdfOn(output!, ['--json=2', '--json-key=acroform'])).out).toContain('SECRET-TAGGED-VALUE');
  });

  it('password.pdf is written with the same password and restrictions; restricted.pdf keeps its restrictions with no password', async () => {
    await expect(compress(fixture('password.pdf'))).rejects.toThrow();
    const { output } = await compress(fixture('password.pdf'), [password]);
    expect((await qpdfOn(output!, ['--check'])).code).toBe(2);
    expect((await qpdfOn(output!, ['--password=wrong', '--check'])).code).toBe(2);
    expect((await qpdfOn(output!, [`--password=${password}`, '--show-encryption'])).out).toBe((await qpdfOn(fixture('password.pdf'), [`--password=${password}`, '--show-encryption'])).out);
    const restricted = (await compress(fixture('restricted.pdf'))).output!;
    const shown = (await qpdfOn(restricted, ['--show-encryption'])).out;
    expect(shown).toBe((await qpdfOn(fixture('restricted.pdf'), ['--show-encryption'])).out);
    expect(shown).toMatch(/print/i);
    expect((await qpdfOn(restricted, ['--check'])).code).toBe(0);
  });

  it('is written with the lossless options and never decrypted', () => {
    expect(losslessOptions).toEqual(['--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--remove-unreferenced-resources=yes']);
    expect(losslessOptions.join(' ')).not.toContain('--compression-level');
    expect(losslessOptions.join(' ')).not.toContain('decrypt');
  });
});

describe('hostile files', () => {
  it('a picture whose data inflates to 100 MB is inflated no further than its size and left as it was', async () => {
    const file = fixture('compress-flate-bomb.pdf');
    inflated.bytes = 0;
    const { outputs } = await compress(file);
    expect(inflated.bytes).toBeLessThan(400 * 400 * 3 + 2 * 1024 * 1024);
    // Left alone, the file is not made 1% smaller, so no file is given.
    expect(outputs).toEqual([]);
  }, 60_000);

  it('an attachment that inflates to 1 GB is never decoded by the pictures step, and the job ends', async () => {
    const file = fixture('compress-bomb-attachment.pdf');
    inflated.calls = 0;
    const { outputs } = await compress(file);
    expect(inflated.calls).toBe(0);
    expect(outputs).toEqual([]);
  }, 180_000);

  it('a file whose JSON of dictionaries is over 64 MB is over the opening count: the job stops before any picture', async () => {
    // bound-object-streams: the reading turns it away as too many parts; a job sent it anyway stops with the
    // output-limit failure before qpdf opens it (before, the pictures step was skipped and no smaller file given).
    const file = fixture('compress-json-bomb.pdf');
    inflated.calls = 0;
    const progress: EngineSignal[] = [];
    await expect(run([file], { passwords: [] }, (step) => progress.push(step), tools)).rejects.toBeInstanceOf(OutputLimit);
    expect(inflated.calls).toBe(0);
    expect(progress.some((step) => 'stage' in step && step.stage === 'working')).toBe(false);
  }, 180_000);

  it('a file whose listing passes 64 MB, from a plain string, skips the pictures step and keeps its picture', async () => {
    // The coverage compress-json-bomb.pdf gave before the opening count turned it away (stage 2): a plain dictionary
    // holds 34 MiB of control bytes, each written as two hex digits in the listing, which the count charges nothing,
    // and the page draws a 400 by 400 grey picture the pictures step would otherwise scale down.
    const picture = deflateSync(Buffer.from(Array.from({ length: 400 * 400 }, (_, index) => (index * 7) & 0xff)));
    const file = buildPdf({
      plain: [
        [1, '<< /Type /Catalog /Pages 2 0 R /X 6 0 R >>'],
        [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
        [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << /XObject << /Im 5 0 R >> >> /Contents 4 0 R >>'],
        [4, '<< /Length 27 >>\nstream\nq 72 0 0 72 0 0 cm /Im Do Q\nendstream'],
        [5, `<< /Type /XObject /Subtype /Image /Width 400 /Height 400 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${picture.length} >>\nstream\n${picture.toString('latin1')}\nendstream`],
        [6, `<< /S (${'\x01'.repeat(34 * 1024 * 1024)}) >>`],
      ],
    });
    inflated.calls = 0;
    const { outputs, progress } = await compress(file);
    expect(inflated.calls).toBe(0);
    expect(progress.some((step) => 'stage' in step && step.stage === 'working')).toBe(false);
    // Its picture is left at 400 by 400; the rest is written again losslessly (here smaller, so a file is given).
    expect(outputs.length).toBeLessThanOrEqual(1);
    for (const output of outputs) expect(Buffer.from(output).toString('latin1')).toMatch(/\/Width 400\b/);
  }, 180_000);
});
