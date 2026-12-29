// The Scan to PDF engine (add-picture-tools, design decision 4), run in Node with the pdf-lib and fflate the browser
// gets and Skia as the picture decoder. New files are checked with qpdf and drawn with PDF.js.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { createQpdf } from '../../src/engines/qpdf';
import { openDocument } from '../../src/engines/thumbnail';
import { run as imageRun } from '../../src/engines/tools/images-to-pdf';
import { blackAndWhite, inspect, maxPixels, run } from '../../src/engines/tools/scan-to-pdf';
import { png } from './png-image-helpers';
import { tools } from './thumbnail-helpers';

const require = createRequire(import.meta.url);
const picture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures/pictures', name)));
const scan = async (files: Uint8Array[], look: string) => (await run(files, { look }, () => {}, tools))[0]!;

async function checked(bytes: Uint8Array): Promise<number> {
  const qpdf = await createQpdf(async () => require('@neslinesli93/qpdf-wasm'), require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'));
  qpdf.write('/r.pdf', bytes);
  return qpdf.call(['--check', '/r.pdf']).code;
}

/** Each page's size and its one image's dictionary and data. */
async function imagesOf(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const images = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    expect(images.keys()).toHaveLength(1);
    const image = images.lookup(images.keys()[0]!) as PDFRawStream;
    return { size: [Math.round(page.getWidth()), Math.round(page.getHeight())], dict: image.dict.toString(), contents: image.contents };
  });
}

/** Page `index` drawn by PDF.js at a pixel a point: gives the grey at a place from the top left. */
async function drawn(bytes: Uint8Array, index: number) {
  const doc = await openDocument(bytes.slice(), undefined, tools);
  const image = await loadImage(Buffer.from(await doc.render(index, { width: 842, height: 842 })));
  await doc.close();
  const canvas = createCanvas(image.width, image.height);
  canvas.getContext('2d').drawImage(image, 0, 0);
  return { width: image.width, height: image.height, at: (x: number, y: number) => canvas.getContext('2d').getImageData(Math.round(x * image.width), Math.round(y * image.height), 1, 1).data[0]! };
}

/** A photo of a page: grey paper darkening to the right as under a shadow, one black bar at the top left, one thin line in the shadow. */
function shadowedPage(width = 900, height = 1200): Canvas {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  const paper = context.createLinearGradient(0, 0, width, 0);
  paper.addColorStop(0, 'rgb(215,212,205)');
  paper.addColorStop(1, 'rgb(105,103,98)');
  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);
  context.fillStyle = 'rgb(30,30,34)';
  context.fillRect(width * 0.1, height * 0.1, width * 0.3, height * 0.15);
  context.fillStyle = 'rgb(55,55,55)';
  context.fillRect(width * 0.85, height * 0.6, 6, height * 0.2);
  return canvas;
}
const jpg = (canvas: Canvas) => new Uint8Array(canvas.toBuffer('image/jpeg', 92));

describe('Scan to PDF, as taken', () => {
  it('gives what Image to PDF gives, byte for byte, a page for each picture in order', async () => {
    const files = ['details.jpg', 'small.png', 'turn-6.jpg', 'cmyk.jpg'].map(picture);
    const ours = await scan(files, 'taken');
    expect(Buffer.from(ours).equals(Buffer.from((await imageRun(files, {}, () => {}, tools))[0]!))).toBe(true);
    expect(await checked(ours)).toBe(0);
    expect(await imagesOf(ours)).toHaveLength(4);
  });

  it('refuses a look it does not have, and no pictures', async () => {
    await expect(run([picture('small.png')], {}, () => {}, tools)).rejects.toThrow('The way the pages should look is not valid.');
    await expect(run([picture('small.png')], { look: 'neon' }, () => {}, tools)).rejects.toThrow('not valid');
    await expect(run([], { look: 'taken' }, () => {}, tools)).rejects.toThrow('at least one');
  });
});

describe('Scan to PDF, black and white', () => {
  it('turns shaded paper white and keeps a filled shape and a thin line in the shadow black', async () => {
    const out = await scan([jpg(shadowedPage())], 'black-white');
    expect(await checked(out)).toBe(0);
    const [image] = await imagesOf(out);
    expect(image!.size).toEqual([595, 842]);
    expect(image!.dict).toContain('/ColorSpace /DeviceGray');
    expect(image!.dict).toContain('/BitsPerComponent 1');
    // One bit a point, every row whole.
    expect(inflateSync(image!.contents)).toHaveLength(Math.ceil(900 / 8) * 1200);
    const page = await drawn(out, 1);
    // The photo is 900 by 1200, so it fills the page's width; its top is (842 - 794) / 2 points down.
    const at = (x: number, y: number) => page.at(x, (24 + y * 793.7) / 841.9);
    for (const [x, y] of [[0.05, 0.5], [0.5, 0.5], [0.95, 0.5], [0.95, 0.95]] as const) expect(at(x, y), `paper at ${x}, ${y}`).toBeGreaterThan(240);
    expect(at(0.25, 0.17), 'the middle of the bar').toBeLessThan(15);
    expect(at(0.85 + 3 / 900, 0.7), 'the line in the shadow').toBeLessThan(140);
  });

  it('turns a photo upright from its camera turn, and draws no more than 300 pixels to the inch', async () => {
    const [turned] = await imagesOf(await scan([picture('turn-6.jpg')], 'black-white'));
    const asTaken = (await imagesOf(await scan([picture('turn-6.jpg')], 'taken')))[0]!;
    expect(turned!.size).toEqual(asTaken.size);
    const upright = await drawn(await scan([picture('turn-6.jpg')], 'taken'), 1);
    const cleaned = await drawn(await scan([picture('turn-6.jpg')], 'black-white'), 1);
    expect([cleaned.width, cleaned.height]).toEqual([upright.width, upright.height]);
    const [large] = await imagesOf(await scan([jpg(shadowedPage(3000, 4000))], 'black-white'));
    expect(large!.dict).toContain('/Width 2480');
    expect(large!.dict).toContain('/Height 3307');
  });

  it('takes a see-through PNG as paper, a CMYK JPG and a one-pixel-wide picture, and copies no details', async () => {
    const files = ['alpha.png', 'cmyk.jpg', 'details.jpg', 'details.png'].map(picture);
    const out = await scan([...files, png({ width: 1, height: 40, colourType: 0, depth: 8 })], 'black-white');
    expect(await checked(out)).toBe(0);
    expect(await imagesOf(out)).toHaveLength(5);
    const doc = await PDFDocument.load(out);
    const text = doc.context.enumerateIndirectObjects().map(([, each]) => (each instanceof PDFRawStream ? Buffer.from(each.contents).toString('latin1') : each.toString())).join(' ') + Buffer.from(out).toString('latin1');
    expect(text).not.toContain('SECRET');
  });

  it('counts the square around each point by hand on small pictures, whatever their shape', () => {
    for (const [width, height] of [[1, 1], [7, 3], [40, 1], [23, 31]] as const) {
      const rgba = new Uint8ClampedArray(width * height * 4);
      const grey: number[] = [];
      for (let index = 0; index < width * height; index++) {
        const value = (index * 7919 + 13) % 251;
        grey.push(value);
        rgba.set([value, value, value, 255], index * 4);
      }
      const reach = 8;
      let paper = 255;
      const sorted = [...grey].sort((a, b) => b - a);
      for (let seen = grey.filter((each) => each === 255).length; seen < grey.length / 10; seen += grey.filter((each) => each === paper).length) paper--;
      expect(sorted).toContain(paper);
      const bits = blackAndWhite(rgba, width, height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let sum = 0;
          let count = 0;
          for (let row = Math.max(0, y - reach); row <= Math.min(height - 1, y + reach); row++) {
            for (let column = Math.max(0, x - reach); column <= Math.min(width - 1, x + reach); column++) {
              sum += grey[row * width + column]!;
              count++;
            }
          }
          const value = grey[y * width + x]!;
          const white = value >= paper * 0.35 && value * 100 * count >= sum * 86;
          expect(((bits[y * ((width + 7) >> 3) + (x >> 3)]! >> (7 - (x & 7))) & 1) === 1, `${width}x${height} at ${x},${y}`).toBe(white);
        }
      }
    }
  });
});

describe('Scan to PDF, files it cannot use', () => {
  it('says what is wrong when a picture is read', async () => {
    expect(await inspect(picture('small.png'), undefined, tools)).toEqual({ kind: 'ready', pages: 1 });
    expect(await inspect(picture('broken.jpg'), undefined, tools)).toEqual({ kind: 'damaged' });
    expect(await inspect(picture('broken.png'), undefined, tools)).toEqual({ kind: 'damaged' });
    expect(await inspect(picture('arithmetic.jpg'), undefined, tools)).toEqual({ kind: 'unsupported' });
    expect(await inspect(picture('data-bomb.png'), undefined, tools)).toEqual({ kind: 'damaged' });
  });

  it('refuses a picture over 100 million pixels from its header, at reading and in the job, decoding nothing', async () => {
    // A small JPG with its frame header claiming 20,000 by 20,000 pixels.
    const claimed = jpg(shadowedPage(40, 40));
    const frame = claimed.findIndex((byte, index) => byte === 0xff && claimed[index + 1] === 0xc0 && claimed[index + 2] === 0 && claimed[index + 4] === 8);
    claimed.set([0x4e, 0x20, 0x4e, 0x20], frame + 5);
    expect(await inspect(claimed, undefined, tools)).toEqual({ kind: 'too-large', reason: 'pixels', pixels: 400_000_000 });
    expect(maxPixels).toBe(100_000_000);
    let decoded = 0;
    const counting = { ...tools, decodePicture: async () => ({ decode: async () => (decoded++, { image: {}, close: () => {} }) }) };
    await expect(run([picture('small.png'), claimed], { look: 'black-white' }, () => {}, counting)).rejects.toThrow('A picture is too large.');
    await expect(run([picture('small.png'), picture('broken.jpg')], { look: 'black-white' }, () => {}, counting)).rejects.toMatchObject({ name: 'FileDamaged', file: 2 });
    expect(decoded).toBe(0);
  });
});
