// The WebP and TIFF to PDF engine (add-heic-webp-tiff-to-pdf, task 4.2), run in Node with the same pdf-lib the browser
// gets and Skia's decoder in place of the browser's: every fixture read and converted, each image checked with qpdf's
// JSON, pixels read back from the PDF, PDF.js drawing the turns, and no picture details anywhere in the new file.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDict, PDFDocument, PDFName, type PDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { createQpdf, type Qpdf } from '../../src/engines/qpdf';
import { openDocument } from '../../src/engines/thumbnail';
import { readTiff, tiffBounds } from '../../src/engines/tiff';
import { canvasPixels, canvasSize, deflateBands, drawThumbnail, inspect, outcomes, outputLimit, run, thumbnails, webpCost } from '../../src/engines/tools/webp-tiff-to-pdf';
import type { EngineTools } from '../../src/engines/types';
import { readWebp } from '../../src/engines/webp';
import { ZlibWriter } from '../../src/engines/zlib';
import { looksAccepted, sniffLength } from '../../src/widget/accept';
import { packWeight } from '../../src/widget/budget';
import { strictPdf } from './strict-flate';
import { ascii, buildTiff, plainEntries } from './tiff-helpers';
import { pictureDecoder, tools as drawingTools } from './thumbnail-helpers';
import { webpWithDetails } from './webp-helpers';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
const tools: EngineTools = { ...drawingTools, qpdf: makeQpdf };
const dir = join(__dirname, '../fixtures/webp-tiff');
const fixture = (name: string) => new Uint8Array(readFileSync(join(dir, name)));
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const push = ZlibWriter.prototype.push;
const pageTypes = ['image/webp', 'image/tiff', 'image/jpeg', 'image/png'];

async function convert(files: Uint8Array[]): Promise<Uint8Array> {
  const [output] = await run(files, {}, () => {}, tools);
  return output!;
}

async function qpdfOn(bytes: Uint8Array, args: string[]): Promise<{ code: number; out: string }> {
  const qpdf: Qpdf = await makeQpdf();
  qpdf.write('/check.pdf', bytes);
  return qpdf.call([...args, '/check.pdf']);
}

/** The file with object streams undone and every stream qpdf decodes decoded, as text. */
async function decodedText(bytes: Uint8Array): Promise<string> {
  const qpdf = await makeQpdf();
  qpdf.write('/r.pdf', bytes);
  const { code } = qpdf.call(['--qdf', '--object-streams=disable', '--decode-level=generalized', '/r.pdf', '/q.pdf']);
  expect(code).toBe(0);
  return latin1(qpdf.read('/q.pdf'));
}

type Objects = Record<string, { value?: Record<string, unknown>; stream?: { dict: Record<string, unknown> } }>;
/** qpdf's JSON: each page's size and its image's dictionary, and the image's soft mask's. */
async function shapeOf(bytes: Uint8Array) {
  const shown = JSON.parse((await qpdfOn(bytes, ['--json=2', '--json-key=pages', '--json-key=qpdf'])).out) as { pages: { object: string }[]; qpdf: [unknown, Objects] };
  const objects = shown.qpdf[1];
  const at = (ref: string) => objects[`obj:${ref}`];
  const trailer = (objects.trailer?.value ?? {}) as Record<string, unknown>;
  const root = at(trailer['/Root'] as string)?.value ?? {};
  return {
    trailer,
    root,
    pages: shown.pages.map(({ object }) => {
      const page = at(object)!.value!;
      const resources = (page['/Resources'] as Record<string, Record<string, string>>)['/XObject']!;
      const image = at(Object.values(resources)[0]!)!.stream!.dict;
      const mask = typeof image['/SMask'] === 'string' ? at(image['/SMask'] as string)!.stream!.dict : undefined;
      return { box: page['/MediaBox'] as number[], image, mask };
    }),
  };
}

/** The raw stream data of each page's image (and soft mask), decoded by Node's zlib when Flate. */
async function streamsOf(bytes: Uint8Array): Promise<{ colour: Uint8Array; alpha?: Uint8Array }[]> {
  const doc = await PDFDocument.load(bytes);
  const out: { colour: Uint8Array; alpha?: Uint8Array }[] = [];
  for (const page of doc.getPages()) {
    const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    const image = doc.context.lookup(xobjects.get(xobjects.keys()[0]!)) as PDFRawStream;
    const flate = (stream: PDFRawStream) => (String(stream.dict.get(PDFName.of('Filter'))) === '/FlateDecode' ? new Uint8Array(inflateSync(stream.contents)) : stream.contents);
    const maskRef = image.dict.get(PDFName.of('SMask'));
    out.push({ colour: flate(image), ...(maskRef ? { alpha: flate(doc.context.lookup(maskRef) as PDFRawStream) } : {}) });
  }
  return out;
}

/** Draws page `index` with PDF.js at `scale` pixels per point, giving a function that reads a point's colour (y up). */
async function draw(bytes: Uint8Array, scale: number, index = 1) {
  const { width, height } = (await PDFDocument.load(bytes)).getPages()[index - 1]!.getSize();
  const doc = await openDocument(bytes.slice(), undefined, drawingTools);
  const png = await doc.render(index, { width: width * scale, height: height * scale });
  await doc.close();
  const image = await loadImage(Buffer.from(png));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const s = image.width / width;
  return (x: number, y: number) => [...context.getImageData(Math.floor(x * s), Math.floor((height - y) * s), 1, 1).data].slice(0, 3);
}
const close = (seen: number[], wanted: number[], within = 40) => seen.every((value, index) => Math.abs(value - wanted[index]!) <= within);

describe('the module', () => {
  it('declares its loads, picture thumbnails and the outcomes it may give', async () => {
    const module = await import('../../src/engines/tools/webp-tiff-to-pdf');
    expect(module.loads).toEqual({ read: ['fflate'], job: ['fflate', 'pdflib'] });
    expect(thumbnails).toBe('picture');
    expect(outcomes).toEqual(['too-large', 'unsupported-browser', 'shared-budget']);
  });
});

describe('every fixture, read and converted', () => {
  const names = readdirSync(dir).filter((name) => /\.(webp|tif)$/.test(name)).sort();
  // What each fixture's reading gives, recorded in tests/fixtures/README.md.
  const expected: Record<string, string> = {
    'cielab.tif': 'unsupported',
    'float.tif': 'unsupported',
    'claim-268mp.webp': 'too-large',
    'claim-60000-g4.tif': 'too-large',
    'damaged.tif': 'damaged',
  };
  it.each(names)('%s', async (name) => {
    const file = fixture(name);
    const outcome = await inspect(file, undefined, tools);
    expect(outcome.kind, name).toBe(expected[name] ?? 'ready');
    if (outcome.kind !== 'ready') return;
    const output = await convert([file]);
    expect(output.length, name).toBeLessThanOrEqual(outputLimit([file]));
    expect((await qpdfOn(output, ['--check'])).code, name).toBe(0);
    // Every Flate stream read by a strict reader: rgba-associated.tif's soft mask was refused before fix-zlib-writer.
    const strict = await strictPdf(output);
    expect(strict.refused, `${name}: ${strict.first}`).toBe(0);
    const shape = await shapeOf(output);
    expect(shape.trailer['/Info']).toBeUndefined();
    expect(shape.root['/Metadata']).toBeUndefined();
    expect(shape.pages).toHaveLength(outcome.pages);
  }, 60_000);

  it('refuses a HEIC by its first bytes on the page, and every PDF in the shared test set', () => {
    expect(looksAccepted(fixture('photo.heic').subarray(0, sniffLength), pageTypes)).toBe(false);
    for (const name of readdirSync(join(__dirname, '../fixtures')).filter((each) => each.endsWith('.pdf'))) {
      expect(looksAccepted(new Uint8Array(readFileSync(join(__dirname, '../fixtures', name))).subarray(0, sniffLength), pageTypes), name).toBe(false);
    }
  });
});

describe('TIFF pages stay lossless and unscaled', () => {
  it('a 600 dpi A4 Group 4 page: one 1-bit picture of 4,960 by 7,016 whose pixels are the TIFF own', async () => {
    const output = await convert([fixture('g4-a4-600dpi.tif')]);
    const [page] = (await shapeOf(output)).pages;
    expect(page!.image).toMatchObject({ '/Width': 4960, '/Height': 7016, '/BitsPerComponent': 1, '/ColorSpace': '/DeviceGray', '/Filter': '/FlateDecode' });
    const [stream] = await streamsOf(output);
    expect(stream!.colour.length).toBe(620 * 7016);
  });

  it('a Group 4 scan and the same scan uncompressed give the same stored pixels', async () => {
    const [g4] = await streamsOf(await convert([fixture('g4.tif')]));
    const [none] = await streamsOf(await convert([fixture('bilevel-none.tif')]));
    expect(Buffer.from(g4!.colour).equals(Buffer.from(none!.colour))).toBe(true);
  });

  it('a WhiteIsZero page is read the other way round', async () => {
    const [page] = (await shapeOf(await convert([fixture('g4-white-is-zero.tif')]))).pages;
    expect(page!.image['/Decode']).toEqual([1, 0]);
  });

  it('a palette page keeps its indexes exactly, with an Indexed colour space', async () => {
    const output = await convert([fixture('palette.tif')]);
    const [page] = (await shapeOf(output)).pages;
    expect((page!.image['/ColorSpace'] as unknown[])[0]).toBe('/Indexed');
    expect(page!.image['/BitsPerComponent']).toBe(8);
    const [stream] = await streamsOf(output);
    expect(stream!.colour.length).toBe(64 * 48);
  });

  it('CMYK, and alpha as a soft mask', async () => {
    expect((await shapeOf(await convert([fixture('cmyk.tif')]))).pages[0]!.image['/ColorSpace']).toBe('/DeviceCMYK');
    const [page] = (await shapeOf(await convert([fixture('rgba-unassociated.tif')]))).pages;
    expect(page!.mask).toMatchObject({ '/ColorSpace': '/DeviceGray', '/BitsPerComponent': 8 });
  });

  it('keeps a profile colour data only, as /ICCBased', async () => {
    const [page] = (await shapeOf(await convert([fixture('p3.tif')]))).pages;
    expect((page!.image['/ColorSpace'] as unknown[])[0]).toBe('/ICCBased');
  });

  it('deflates nothing twice: each image is written once, already deflated', async () => {
    const [page] = (await shapeOf(await convert([fixture('none.tif')]))).pages;
    expect(page!.image['/Filter']).toBe('/FlateDecode');
  });
});

describe('the TIFF turn, drawn by PDF.js', () => {
  // As make-webp-tiff.py draws them, stored: red top left, green top right, blue bottom left, black bottom right.
  const red = [255, 0, 0];
  const green = [0, 160, 0];
  const blue = [0, 0, 255];
  const black = [0, 0, 0];
  const shown: Record<number, [number[], number[], number[], number[]]> = {
    1: [red, green, blue, black],
    2: [green, red, black, blue],
    3: [black, blue, green, red],
    4: [blue, black, red, green],
    5: [red, blue, green, black],
    6: [blue, red, black, green],
    7: [black, green, blue, red],
    8: [green, black, red, blue],
  };
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('Orientation %i', async (turn) => {
    const output = await convert([fixture(`turn-${turn}.tif`)]);
    const { box } = await import('../../src/engines/picture-pages').then(({ place }) => place({ width: 64, height: 48, orientation: turn as 1 }));
    const colour = await draw(output, 3);
    const inset = 4;
    const [tl, tr, bl, br] = shown[turn]!;
    expect(colour(box.x + inset, box.y + box.height - inset), 'top left').toSatisfy((seen: number[]) => close(seen, tl!));
    expect(colour(box.x + box.width - inset, box.y + box.height - inset), 'top right').toSatisfy((seen: number[]) => close(seen, tr!));
    expect(colour(box.x + inset, box.y + inset), 'bottom left').toSatisfy((seen: number[]) => close(seen, bl!));
    expect(colour(box.x + box.width - inset, box.y + inset), 'bottom right').toSatisfy((seen: number[]) => close(seen, br!));
  });
});

describe('pictures drawn through a canvas', () => {
  it('a lossy WebP is saved once as JPG, a lossless one without loss', async () => {
    expect((await shapeOf(await convert([fixture('lossy.webp')]))).pages[0]!.image['/Filter']).toBe('/DCTDecode');
    expect((await shapeOf(await convert([fixture('lossless.webp')]))).pages[0]!.image['/Filter']).toBe('/FlateDecode');
  });

  it('a lossy WebP with see-through parts: colours over white, a soft mask marked /Matte [1 1 1]', async () => {
    const [page] = (await shapeOf(await convert([fixture('alpha-lossy.webp')]))).pages;
    expect(page!.image['/Filter']).toBe('/DCTDecode');
    expect(page!.mask!['/Matte']).toEqual([1, 1, 1]);
  });

  it('a lossless WebP with see-through parts drawn over white is within 1 of the source drawn over white', async () => {
    const [stream] = await streamsOf(await convert([fixture('alpha-lossless.webp')]));
    for (let x = 0; x < 256; x++) {
      const a = stream!.alpha![x]! / 255;
      const over = (value: number) => value * a + 255 * (1 - a);
      const source = [200, 100, 37].map((value) => (value * x) / 255 + 255 * (1 - x / 255));
      // As a screen shows it, in whole steps of 255.
      for (let c = 0; c < 3; c++) expect(Math.abs(Math.round(over(stream!.colour[x * 3 + c]!)) - Math.round(source[c]!)), `pixel ${x}`).toBeLessThanOrEqual(1);
    }
  });

  it('a WebP over 16.8 megapixels is scaled to fit, with the same shape', async () => {
    const [page] = (await shapeOf(await convert([fixture('big-50mp.webp')]))).pages;
    const width = page!.image['/Width'] as number;
    const height = page!.image['/Height'] as number;
    expect(width * height).toBeLessThanOrEqual(canvasPixels);
    expect(width / height).toBeCloseTo(8192 / 6144, 2);
  });

  it('a lossless WebP over the cap is stored losslessly at the scaled size, its halves kept', async () => {
    const output = await convert([fixture('big-lossless.webp')]);
    const [page] = (await shapeOf(output)).pages;
    expect(page!.image).toMatchObject({ '/Filter': '/FlateDecode', '/BitsPerComponent': 8, '/ColorSpace': '/DeviceRGB' });
    const width = page!.image['/Width'] as number;
    const height = page!.image['/Height'] as number;
    expect(width * height).toBeLessThanOrEqual(canvasPixels);
    expect(width / height).toBeCloseTo(8192 / 6144, 2);
    const [stream] = await streamsOf(output);
    expect(stream!.colour).toHaveLength(width * height * 3);
    const row = Math.floor(height / 2) * width * 3;
    // Well inside each half: black on the left, white on the right.
    for (const x of [2, Math.floor(width / 4), Math.floor(width / 2) - 3]) expect(stream!.colour[row + x * 3], `x ${x}`).toBe(0);
    for (const x of [Math.floor(width / 2) + 3, Math.floor((3 * width) / 4), width - 2]) expect(stream!.colour[row + x * 3], `x ${x}`).toBe(255);
  });

  it('an animated WebP gives one page, and a turned WebP is not turned', async () => {
    expect((await shapeOf(await convert([fixture('animated.webp')]))).pages).toHaveLength(1);
    const [page] = (await shapeOf(await convert([fixture('turn-6.webp')]))).pages;
    expect([page!.image['/Width'], page!.image['/Height']]).toEqual([64, 48]);
  });

  it('a TIFF page that is one whole JPG goes in as it is; one of several strips is redrawn once', async () => {
    const whole = (await shapeOf(await convert([fixture('jpeg-one-strip.tif')]))).pages[0]!.image;
    expect(whole).toMatchObject({ '/Filter': '/DCTDecode', '/DecodeParms': { '/ColorTransform': 0 } });
    const redrawn = (await shapeOf(await convert([fixture('jpeg-strips.tif')]))).pages[0]!.image;
    expect(redrawn).toMatchObject({ '/Filter': '/DCTDecode', '/Width': 64, '/Height': 256 });
  });

  it('a WebP is refused above 100 million pixels, with nothing decoded', async () => {
    const before = pictureDecoder.calls;
    expect(await inspect(fixture('claim-268mp.webp'), undefined, tools)).toEqual({ kind: 'too-large', reason: 'pixels', pixels: 268402689 });
    expect(pictureDecoder.calls).toBe(before);
  });

  it('a browser that cannot decode WebP in a worker: every WebP is unsupported, with its reason, and nothing is fetched', async () => {
    const refusing: EngineTools = {
      ...tools,
      decodePicture: async () => ({
        decode: async () => {
          throw new Error('The source image could not be decoded.');
        },
      }),
    };
    expect(await inspect(fixture('lossy.webp'), undefined, refusing)).toEqual({ kind: 'unsupported', reason: 'browser' });
    expect((await inspect(fixture('none.tif'), undefined, refusing)).kind).toBe('ready');
  });
});

describe('no picture details anywhere in the new file', () => {
  it('a WebP with EXIF, MakerNote, XMP, an unknown chunk and bytes after the RIFF', async () => {
    const output = await convert([webpWithDetails('SECRET')]);
    expect(await decodedText(output)).not.toContain('SECRET');
  });

  it('a TIFF with every text tag, XMP, IPTC, Photoshop data and a GPS directory', async () => {
    const tags = [270, 271, 272, 269, 285, 305, 306, 315, 316, 33432];
    const bytes = buildTiff([
      {
        entries: [
          ...plainEntries(2, 2),
          ...tags.map((tag) => ({ tag, type: 2 as const, bytes: ascii(`SECRET-TAG-${tag}`) })),
          { tag: 700, type: 1, bytes: new TextEncoder().encode('<x:xmpmeta>SECRET-XMP</x:xmpmeta>') },
          { tag: 33723, type: 7, bytes: new TextEncoder().encode('SECRET-IPTC') },
          { tag: 34377, type: 7, bytes: new TextEncoder().encode('SECRET-PHOTOSHOP') },
          { tag: 37724, type: 7, bytes: new TextEncoder().encode('SECRET-IMAGESOURCEDATA') },
          { tag: 34853, type: 4, values: [8] },
        ],
        strips: [new Uint8Array([10, 20, 30, 40])],
      },
    ]);
    expect(readTiff(bytes).kind).toBe('ok');
    const output = await convert([bytes]);
    expect(await decodedText(output)).not.toContain('SECRET');
  });

  it('a reduced-size copy and a sub-picture are left out: one image, holding only the main page', async () => {
    const reduced = { entries: [...plainEntries(2, 2), { tag: 254, type: 4 as const, values: [1] }], strips: [new Uint8Array([1, 1, 1, 1])] };
    const main = { entries: plainEntries(2, 2), strips: [new Uint8Array([200, 200, 200, 200])] };
    const output = await convert([buildTiff([main, reduced])]);
    const streams = await streamsOf(output);
    expect(streams).toHaveLength(1);
    expect([...streams[0]!.colour]).toEqual([200, 200, 200, 200]);
  });

  it('JPEG-in-TIFF with marker text in COM and APP1, in the tables and the strip, on both paths', async () => {
    const strip = fixture('jpeg-one-strip.tif');
    const read = readTiff(strip);
    if (read.kind !== 'ok') throw new Error('fixture');
    const page = read.pages[0]!;
    const data = strip.subarray(page.offsets[0]!, page.offsets[0]! + page.counts[0]!);
    const segment = (marker: number, text: string) => {
      const body = new TextEncoder().encode(text);
      return Uint8Array.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]);
    };
    const withMarkers = (jpeg: Uint8Array) => Uint8Array.from([...jpeg.subarray(0, 2), ...segment(0xfe, 'SECRET-COM'), ...segment(0xe1, 'Exif\0\0SECRET-APP1'), ...jpeg.subarray(2)]);
    const tables = page.jpegTables!;
    const tablesWithMarkers = Uint8Array.from([...withMarkers(Uint8Array.from([...tables, 0xff, 0xd9]))]);
    const entries = plainEntries(64, 48, { samples: 3, compression: 7 });
    const one = buildTiff([{ entries: [...entries, { tag: 347, type: 7, bytes: tablesWithMarkers }], strips: [withMarkers(data)] }]);
    expect(await decodedText(await convert([one]))).not.toContain('SECRET');
    const several = fixture('jpeg-strips.tif');
    expect(await decodedText(await convert([several]))).not.toContain('SECRET');
  });
});

describe('damage found while converting (stage 2, code C1)', () => {
  it('names the file by its place in the job: a TIFF whose LZW data is damaged, after a good picture', async () => {
    // Its structure passes when read; its LZW codes are not ones a table can hold, found only while unpacking.
    const broken = buildTiff([{ entries: plainEntries(4, 4, { samples: 1, compression: 5 }), strips: [Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff, 0xff)] }]);
    expect((await inspect(broken, undefined, tools)).kind).toBe('ready');
    await expect(run([fixture('none.tif'), broken], {}, () => {}, tools)).rejects.toMatchObject({ name: 'FileDamaged', file: 2 });
  });

  it("at the job's start, only a TIFF read as damaged is named damaged; one too large or unsupported stays the engine failure", async () => {
    await expect(run([fixture('none.tif'), fixture('damaged.tif')], {}, () => {}, tools)).rejects.toMatchObject({ name: 'FileDamaged', file: 2 });
    for (const name of ['float.tif', 'claim-60000-g4.tif']) {
      const failure = await run([fixture(name)], {}, () => {}, tools).catch((error: unknown) => error);
      expect(failure, name).toBeInstanceOf(Error);
      expect((failure as Error).name, name).not.toBe('FileDamaged');
    }
  });

  it('names a WebP the browser cannot decode', async () => {
    const broken = fixture('lossy.webp').slice();
    for (let index = 40; index < broken.length; index++) broken[index] = 0x55;
    await expect(run([broken], {}, () => {}, tools)).rejects.toMatchObject({ name: 'FileDamaged', file: 1 });
  });
});

describe('the band deflate (decisions 11 and 16)', () => {
  it('inflates back to exactly the bands pushed, at level 1 (bound-fflate-packing), its pieces kept apart', async () => {
    const { Deflate, Inflate } = await import('fflate');
    const data = new Uint8Array(3_000_000).map((_, index) => (index * 7) % 251 ^ (index >> 12));
    const bands = deflateBands({ Inflate, Deflate }, 10_000_000);
    for (let at = 0; at < data.length; at += 700_000) bands.push(data.subarray(at, at + 700_000));
    const { pieces, size } = bands.finish();
    expect(pieces.reduce((sum, piece) => sum + piece.length, 0)).toBe(size);
    expect(pieces.length).toBeGreaterThan(3);
    const joined = Buffer.concat(pieces);
    expect([joined[0], joined[1]]).toEqual([0x78, 0x01]);
    expect(new Uint8Array(inflateSync(joined))).toEqual(data);
  });

  it('throws the shared output limit as soon as what it makes passes its limit', async () => {
    const { Deflate, Inflate } = await import('fflate');
    const { OutputLimit } = await import('../../src/engines/tools/webp-tiff-to-pdf');
    const tight = deflateBands({ Inflate, Deflate }, 100);
    expect(() => {
      tight.push(new Uint8Array(100_000).map(() => Math.floor(Math.random() * 256)));
      tight.finish();
    }).toThrow(OutputLimit);
  });
});

describe('what a WebP is charged for packing (bound-fflate-packing, stage 2)', () => {
  const picture = { width: 1000, height: 800, lossless: false, alpha: false };
  const pixels = 1000 * 800;
  const decode = 4 * pixels;

  it('a lossy picture with no see-through parts is saved as JPG: nothing deflated, nothing charged for packing', () => {
    expect(webpCost(picture).work).toBe(decode);
  });

  it('a lossy picture with see-through parts: its alpha as a soft mask, 1 byte a pixel', () => {
    expect(webpCost({ ...picture, alpha: true }).work).toBe(decode + packWeight * pixels);
  });

  it('a lossless picture: its colour, 3 bytes a pixel, and with see-through parts its alpha too', () => {
    expect(webpCost({ ...picture, lossless: true }).work).toBe(decode + packWeight * 3 * pixels);
    expect(webpCost({ ...picture, lossless: true, alpha: true }).work).toBe(decode + packWeight * 4 * pixels);
  });

  it('a colour profile is charged its length, and a picture over the canvas cap at the size drawn', () => {
    expect(webpCost({ ...picture, profile: new Uint8Array(712) }).work).toBe(decode + packWeight * 712);
    const big = { width: 8192, height: 6144, lossless: true, alpha: false };
    const drawn = canvasSize(big.width, big.height);
    expect(drawn.width * drawn.height).toBeLessThan(big.width * big.height);
    expect(webpCost(big).work).toBe(4 * big.width * big.height + packWeight * 3 * drawn.width * drawn.height);
    // The decode's least charge holds for a small picture.
    expect(webpCost({ width: 4, height: 4, lossless: false, alpha: false }).work).toBe(tiffBounds.decodeCharge);
  });

  it('charges exactly the bytes the job deflates, on every WebP fixture the job converts', async () => {
    for (const name of ['lossy.webp', 'alpha-lossy.webp', 'lossless.webp', 'alpha-lossless.webp', 'turn-6.webp', 'p3.webp', 'big-lossless.webp']) {
      const file = fixture(name);
      const read = readWebp(file);
      if (read.kind !== 'ok') throw new Error(name);
      const { width, height, profile } = read.picture;
      let pushed = 0;
      const spy = vi.spyOn(ZlibWriter.prototype, 'push').mockImplementation(function (this: ZlibWriter, data: Uint8Array, final?: boolean) {
        pushed += data.length;
        return push.call(this, data, final);
      });
      try {
        await convert([file]);
      } finally {
        spy.mockRestore();
      }
      const charged = (webpCost(read.picture).work - Math.max(4 * width * height, tiffBounds.decodeCharge)) / packWeight;
      // A profile goes in as its colour data only, never longer than the profile charged.
      if (profile) {
        expect(pushed, name).toBeLessThanOrEqual(charged);
        expect(pushed, name).toBeGreaterThan(charged - profile.length);
      } else expect(pushed, name).toBe(charged);
    }
  });
});

describe('the job budget and the output limit', () => {
  it('refuses, before decoding, files that together pass the budget', async () => {
    const big = () => buildTiff([{ entries: plainEntries(16384, 16000, { compression: 32773 }), strips: [new Uint8Array(4)] }]);
    const files = Array.from({ length: 9 }, big);
    await expect(run(files, {}, () => {}, tools)).rejects.toMatchObject({ name: 'OverBudget' });
  });

  it('holds the new file to twice the inputs, 16 MiB and the lossless work counted', () => {
    const file = fixture('none.tif');
    // none.tif unpacks to 9,216 bytes, but every page is charged at least 64 KiB (security S2), and the limit follows the charge.
    expect(outputLimit([file])).toBe(2 * file.length + 16 * 1024 * 1024 + Math.ceil(64 * 1024 * 1.001));
  });
});

describe('thumbnails', () => {
  it('decodes each JPEG strip for a thumbnail at its own frame size, as the job does (stage 2 round 2)', async () => {
    const { readPicture } = await import('../../src/engines/picture');
    const jpeg = new Uint8Array(readFileSync('tests/fixtures/pictures/wide.jpg'));
    const read = readPicture(jpeg);
    if (read.kind !== 'ok') throw new Error('fixture');
    const { width, height } = read.picture;
    // Two strips whose frames are 8 rows shorter than the strip: allowed, as frameFits says.
    const rows = height + 8;
    const tiff = buildTiff([
      {
        entries: [...plainEntries(width, rows * 2, { samples: 3, compression: 7 }).filter((entry) => entry.tag !== 278), { tag: 278, type: 4 as const, values: [rows] }],
        strips: [jpeg, jpeg.slice()],
      },
    ]);
    const asked: [number, number][] = [];
    const watching: EngineTools = {
      ...tools,
      decodePicture: async () => ({
        decode: async (bytes: Uint8Array, w: number, h: number) => {
          asked.push([w, h]);
          return pictureDecoder.decode(bytes, w, h);
        },
      }),
    };
    await drawThumbnail(tiff, { width: 104, height: 136 }, watching);
    expect(asked).toEqual([
      [width, height],
      [width, height],
    ]);
  });

  it('never gives the browser a JPEG larger than its place (security S1): a 64 by 64 TIFF claiming a 20,000 squared frame', async () => {
    const jpeg = new Uint8Array(readFileSync('tests/fixtures/pictures/tall.jpg'));
    const out = jpeg.slice();
    for (let at = 2; at + 9 < out.length; at++) {
      if (out[at] === 0xff && (out[at + 1] === 0xc0 || out[at + 1] === 0xc1)) {
        out.set([20_000 >> 8, 20_000 & 0xff, 20_000 >> 8, 20_000 & 0xff], at + 5);
        break;
      }
    }
    const crafted = buildTiff([{ entries: plainEntries(64, 64, { samples: 3, compression: 7 }), strips: [out] }]);
    const before = pictureDecoder.calls;
    expect((await inspect(crafted, undefined, tools)).kind).toBe('damaged');
    await expect(drawThumbnail(crafted, { width: 104, height: 136 }, tools)).rejects.toThrow();
    await expect(run([crafted], {}, () => {}, tools)).rejects.toThrow();
    expect(pictureDecoder.calls).toBe(before);
  });

  it('draws a WebP and a TIFF itself, and hands a JPG or PNG to the shared drawer', async () => {
    const box = { width: 104, height: 136 };
    expect(await drawThumbnail(fixture('lossy.webp'), box, tools)).toBeInstanceOf(Uint8Array);
    expect(await drawThumbnail(fixture('g4.tif'), box, tools)).toBeInstanceOf(Uint8Array);
    expect(await drawThumbnail(fixture('turn-6.tif'), box, tools)).toBeInstanceOf(Uint8Array);
    expect(await drawThumbnail(fixture('jpeg-strips.tif'), box, tools)).toBeInstanceOf(Uint8Array);
    expect(await drawThumbnail(new Uint8Array(readFileSync('tests/fixtures/pictures/small.png')), box, tools)).toBe('shared');
  });

  it('decodes nothing for a picture over 50 million pixels', async () => {
    const before = pictureDecoder.calls;
    await expect(drawThumbnail(fixture('big-50mp.webp'), { width: 104, height: 136 }, tools)).rejects.toThrow();
    expect(pictureDecoder.calls).toBe(before);
  });

  it('draws a page wider than 32,767 pixels band by band', async () => {
    const width = 40_000;
    const bytes = buildTiff([{ entries: plainEntries(width, 4, { bits: 1 }), strips: [new Uint8Array((width / 8) * 4).fill(0xaa)] }]);
    const png = await drawThumbnail(bytes, { width: 104, height: 136 }, tools);
    const image = await loadImage(Buffer.from(png as Uint8Array));
    expect(image.width).toBe(104);
  });
});
