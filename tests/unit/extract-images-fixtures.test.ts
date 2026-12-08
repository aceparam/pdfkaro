// Extract images through the real qpdf on every PDF in tests/fixtures/ (add-extract-images, task 3.2): each outcome,
// how often the drawing scan fell back to a resource list and how many drawn names it could not resolve, and each
// picture checked against what the PDF stores: PNG samples against qpdf's own decoding, JPGs against the stored
// picture's pixels and the allowed-marker list, and fax and CMYK pictures against PDF.js's drawing of a page that
// shows them at one pixel a sample.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { plainCopy } from '../../src/engines/plain';
import { openDocument } from '../../src/engines/thumbnail';
import { batchIds, extractWith, maxPairs, maxPictureBytes, maxRounds, type ExtractLimits, type ScanStats } from '../../src/engines/tools/extract-images';
import { workBudget } from '../../src/widget/budget';
import { OutputTooLarge } from '../../src/widget/zip-limits';
import { detailTexts, holds, jpegProblems, pictureKind } from './extract-helpers';
import { readPng } from './png-helpers';
import { strictPng } from './strict-flate';
import { fixture, jsonOf, makeQpdf, password, rawJsonOf } from './stamp-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

const tools = { ...drawingTools, qpdf: makeQpdf };
const pdfs = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf')).sort();
const withPassword = new Set(['password.pdf', 'compress-password.pdf']);

type Result = { outputs: Uint8Array[]; written: Map<string, Uint8Array | undefined>; order: string[]; stats?: ScanStats; error?: unknown; ms: number };
const results = new Map<string, Result>();

async function extract(name: string, limits: Partial<ExtractLimits> = {}): Promise<Result> {
  const written = new Map<string, Uint8Array | undefined>();
  const order: string[] = [];
  let stats: ScanStats | undefined;
  const started = performance.now();
  try {
    const outputs = await extractWith({
      work: workBudget,
      maxOutput: maxPictureBytes,
      maxPairs,
      maxRounds,
      batchIds,
      onScan: (found) => (stats = found),
      onWritten: (id, bytes) => {
        order.push(id);
        written.set(id, bytes);
      },
      ...limits,
    })([fixture(name)], { passwords: withPassword.has(name) ? [password] : [] }, () => {}, tools);
    return { outputs, written, order, stats, ms: performance.now() - started };
  } catch (error) {
    return { outputs: [], written, order, stats, error, ms: performance.now() - started };
  }
}

async function resultOf(name: string): Promise<Result> {
  if (!results.has(name)) results.set(name, await extract(name));
  return results.get(name)!;
}

/**
 * Each picture's dictionary as stored in the plain copy (filters kept), and its data as qpdf decodes it
 * (`--decode-level=generalized`: Flate, LZW and the text filters undone, JPG and fax data left as stored).
 */
async function decodedOf(name: string) {
  const { plain } = await plainCopy(tools, fixture(name), withPassword.has(name) ? password : undefined);
  const { objects } = await jsonOf(plain);
  const stored = await rawJsonOf(plain);
  const dict = (id: string) => stored.objects[`obj:${id}`]!.stream!.dict as Record<string, unknown>;
  const data = (id: string) => new Uint8Array(Buffer.from(objects[`obj:${id}`]!.stream!.data ?? '', 'base64'));
  return { dict, data, objects: stored.objects };
}

/** RGBA pixels of a picture file, decoded by Skia. */
async function pixelsOf(bytes: Uint8Array) {
  const image = await loadImage(Buffer.from(bytes));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data };
}

/** PDF.js's drawing of one page at one pixel a point. */
async function drawnPage(name: string, page: number) {
  const document = await openDocument(fixture(name), undefined, tools);
  try {
    const drawn = await document.draw(page, { scale: 1, maxPixels: 16_000_000, format: 'png' });
    return pixelsOf(drawn.bytes);
  } finally {
    await document.close();
  }
}

/** Whether each pixel is dark, from RGBA. */
const darkness = (data: Uint8ClampedArray) => {
  const out = new Uint8Array(data.length / 4);
  for (let at = 0; at < out.length; at++) out[at] = data[4 * at]! + data[4 * at + 1]! + data[4 * at + 2]! < 384 ? 1 : 0;
  return out;
};

/** Checks a PNG's samples against the PDF's decoded samples, inverted for an inverting /Decode. */
function samePng(png: Uint8Array, dict: Record<string, unknown>, decoded: Uint8Array) {
  const read = readPng(png);
  const width = dict['/Width'] as number;
  const height = dict['/Height'] as number;
  expect([read.width, read.height]).toEqual([width, height]);
  const mask = dict['/ImageMask'] === true;
  const bits = mask ? 1 : (dict['/BitsPerComponent'] as number);
  expect(read.depth).toBe(bits);
  const space = dict['/ColorSpace'];
  const channels = read.colourType === 2 ? 3 : 1;
  const rowBytes = Math.ceil((width * channels * bits) / 8);
  const decode = dict['/Decode'] as number[] | undefined;
  const inverted = decode !== undefined && decode[0] === 1 && decode[1] === 0;
  const spare = (8 - ((width * channels * bits) % 8)) % 8;
  const keep = (0xff << spare) & 0xff;
  for (let y = 0; y < height; y++) {
    const want = decoded.subarray(y * rowBytes, (y + 1) * rowBytes);
    const got = read.rows[y]!;
    for (let x = 0; x < rowBytes; x++) {
      const last = x === rowBytes - 1;
      const expected = (inverted ? want[x]! ^ 0xff : want[x]!) & (last ? keep : 0xff);
      if ((got[x]! & (last ? keep : 0xff)) !== expected) throw new Error(`sample byte ${x} of row ${y} differs`);
    }
  }
  return { read, space };
}

describe('every fixture through the real qpdf', () => {
  it('gives the outcome recorded for each, and falls back to a resource list only where a drawn name is not in the page’s resources', { timeout: 600_000 }, async () => {
    const outcomes: Record<string, string> = {};
    for (const name of pdfs) {
      const result = await resultOf(name);
      const kinds = result.outputs.map(pictureKind).join(' ');
      outcomes[name] = result.error ? `failed (${(result.error as Error).name})` : result.outputs.length === 0 ? 'no file' : `${result.outputs.length}: ${kinds}`;
      const fallbacks = result.stats ? Object.entries(result.stats.fallbacks).filter(([, count]) => count > 0) : [];
      if (name === 'grey-only.pdf') {
        // pdf-lib named the page's pictures /Im-… and /Fm-… while its drawing says /Im and /Fm: four names on two pages
        // that no resource holds, so each page's list is given (one grey picture; the form lists none).
        expect(result.stats!.unresolved).toBe(4);
        expect(fallbacks).toEqual([['unknown-name', 2]]);
      } else if (result.stats) {
        expect(result.stats.unresolved, name).toBe(0);
        expect(fallbacks, name).toEqual([]);
      }
    }
    expect(outcomes).toEqual({
      'chinese-unembedded.pdf': 'no file',
      'compress-bomb-attachment.pdf': 'no file',
      'compress-flate-bomb.pdf': 'no file',
      'compress-jpeg-mismatch.pdf': 'no file',
      'compress-json-bomb.pdf': 'failed (OutputTooLarge)',
      'compress-kinds.pdf': '7: jpg png png png png png png',
      'compress-lossless.pdf': '1: png',
      'compress-packed.pdf': 'no file',
      'compress-password.pdf': '1: jpg',
      'compress-scans.pdf': '3: jpg jpg png',
      'compress-small-jpg.pdf': '1: jpg',
      'compress-text.pdf': 'no file',
      'damaged-cut.pdf': 'failed (Error)',
      'damaged-xref.pdf': 'failed (Error)',
      'extract-kinds.pdf': '25: jpg jpg png png png png png png png png png png png jpg png png png png png png png png png png png',
      'fill-kinds.pdf': 'no file',
      'fill-xfa.pdf': 'no file',
      'flatten-cannot-draw.pdf': 'no file',
      'flatten-kinds.pdf': 'no file',
      'form.pdf': 'no file',
      'grey-only.pdf': '1: png',
      'images.pdf': 'no file',
      'mixed.pdf': 'no file',
      'multilingual.pdf': 'no file',
      'not-a-pdf.pdf': 'failed (Error)',
      // Its page tree's counts lie: read as damaged; given straight to the job, the page reading refuses it
      // (fix-page-tree-counts), which this tool says as for any page reading it cannot do.
      'page-tree-lies.pdf': 'failed (OutputTooLarge)',
      'pages-500.pdf': 'no file',
      'password.pdf': 'no file',
      'restricted.pdf': 'no file',
      'rich.pdf': 'no file',
      'scanned.pdf': '2: png png',
      'tagged.pdf': 'no file',
      'text.pdf': 'no file',
      'warning.pdf': 'no file',
    });
  });

  it('stops compress-json-bomb.pdf, whose dictionaries pass the 64 MB the listing reads, with OutputTooLarge and no limit', { timeout: 120_000 }, async () => {
    const result = await resultOf('compress-json-bomb.pdf');
    expect(result.error).toBeInstanceOf(OutputTooLarge);
    expect((result.error as OutputTooLarge).limit).toBeUndefined();
    // Recorded in the fixtures README: about 12 s on the build machine.
    expect(result.ms).toBeLessThan(60_000);
  });

  it('gives every JPG only the allowed markers and no detail, and every PNG only its four chunk types', { timeout: 600_000 }, async () => {
    for (const name of pdfs) {
      for (const output of (await resultOf(name)).outputs) {
        for (const text of detailTexts) expect(holds(output, text), `${name}: ${text}`).toBe(false);
        if (pictureKind(output) === 'jpg') expect(jpegProblems(output), name).toEqual([]);
        else {
          readPng(output);
          // The IDAT data read by Node's strict zlib to exactly its rows' length (fix-zlib-writer).
          expect(strictPng(output), name).toMatchObject({ ok: true });
        }
      }
    }
  });
});

describe('compress-scans.pdf', () => {
  it('gives two JPGs decoding to exactly the stored pixels, without camera details or places, and a PNG holding the stored data byte for byte', { timeout: 120_000 }, async () => {
    const result = await resultOf('compress-scans.pdf');
    const { data } = await decodedOf('compress-scans.pdf');
    const [colour, grey, lossless] = result.order;
    // Only the colour scan carries details (the EXIF of pictures/details.jpg).
    expect(holds(data(colour!), 'SECRET-')).toBe(true);
    for (const id of [colour!, grey!]) {
      const output = result.written.get(id)!;
      const stored = data(id);
      const [mine, theirs] = await Promise.all([pixelsOf(output), pixelsOf(stored)]);
      expect([mine.width, mine.height]).toEqual([2480, 3508]);
      expect(Buffer.compare(Buffer.from(mine.data), Buffer.from(theirs.data))).toBe(0);
      for (const text of ['SECRET-CAMERA-MAKE', 'SECRET-CAMERA-MODEL', 'SECRET-GPS-PLACE', 'Exif\0\0', 'GPS']) expect(holds(output, text), text).toBe(false);
    }
    // The PNG's IDAT is the PDF's stored zlib data, as it is (the stored path).
    const raw = (await rawOf('compress-scans.pdf'))(lossless!);
    const read = readPng(result.written.get(lossless!)!);
    expect(read.types).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(Buffer.compare(Buffer.from(read.idat), Buffer.from(raw))).toBe(0);
    expect([read.width, read.height, read.depth, read.colourType]).toEqual([2480, 3508, 8, 2]);
  });
});

/** Each stream's raw data in the plain copy, as stored. */
async function rawOf(name: string) {
  const { plain } = await plainCopy(tools, fixture(name), withPassword.has(name) ? password : undefined);
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', plain);
  qpdf.call(['--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=inline', '/in.pdf', '/raw.json']);
  const parsed = JSON.parse(new TextDecoder().decode(qpdf.read('/raw.json'))) as { qpdf: [unknown, Record<string, { stream?: { data?: string } }>] };
  return (id: string) => new Uint8Array(Buffer.from(parsed.qpdf[1][`obj:${id}`]!.stream!.data!, 'base64'));
}

describe('pictures stored without loss', () => {
  it('gives PNGs whose samples equal qpdf’s own decoding, on every fixture', { timeout: 600_000 }, async () => {
    let checked = 0;
    for (const name of ['compress-scans.pdf', 'compress-lossless.pdf', 'compress-kinds.pdf', 'scanned.pdf', 'grey-only.pdf', 'extract-kinds.pdf']) {
      const result = await resultOf(name);
      const { dict, data } = await decodedOf(name);
      for (const id of result.order) {
        const output = result.written.get(id);
        if (!output || pictureKind(output) !== 'png' || dict(id)['/Filter'] === '/CCITTFaxDecode') continue;
        samePng(output, dict(id), data(id));
        checked++;
      }
    }
    expect(checked).toBe(1 + 1 + 5 + 2 + 1 + 19);
  });

  it('gives compress-lossless.pdf as one PNG of 2560 by 1440', async () => {
    const [png] = (await resultOf('compress-lossless.pdf')).outputs;
    expect(readPng(png!)).toMatchObject({ width: 2560, height: 1440, depth: 8, colourType: 2 });
  });

  it('pads a palette of fewer colours to 2^bits entries with its last colour, reads lookups from a stream and a binary string, and leaves out one qpdf writes as text', async () => {
    const result = await resultOf('extract-kinds.pdf');
    const { dict, objects } = await decodedOf('extract-kinds.pdf');
    const [four, one] = result.order.slice(2, 4).map((id) => readPng(result.written.get(id)!));
    expect([four!.colourType, four!.depth]).toEqual([3, 4]);
    expect([...four!.palette!]).toEqual([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 40, 40, 40, ...Array.from({ length: 11 }, () => [40, 40, 40]).flat()]);
    expect([...one!.palette!]).toEqual([255, 128, 0, 0, 32, 128]);
    // The grey palette in the string (0@p): qpdf writes it as "u:" text, whose text is not always its bytes (stage 2).
    const textual = Object.keys(objects)
      .filter((key) => key.startsWith('obj:'))
      .map((key) => key.slice(4))
      .filter((id) => {
        const space = objects[`obj:${id}`]!.stream?.dict['/ColorSpace'];
        return Array.isArray(space) && space[0] === '/Indexed' && space[1] === '/DeviceGray';
      });
    expect(textual).toHaveLength(1);
    expect((dict(textual[0]!)['/ColorSpace'] as unknown[])[3]).toBe('u:0@p');
    expect(result.order).not.toContain(textual[0]);
    expect(result.written.has(textual[0]!)).toBe(false);
  });
});

describe('compress-kinds.pdf', () => {
  it('gives its seven drawn pictures in page order, and not its two soft masks', async () => {
    const result = await resultOf('compress-kinds.pdf');
    const { dict } = await decodedOf('compress-kinds.pdf');
    expect(result.outputs).toHaveLength(7);
    const masks = new Set(result.order.flatMap((id) => [dict(id)['/SMask']].filter(Boolean)));
    expect(masks.size).toBe(2);
    for (const id of result.order) expect(masks.has(id)).toBe(false);
    expect(result.order.map((id) => dict(id)['/Filter'])).toEqual(['/DCTDecode', '/CCITTFaxDecode', '/FlateDecode', '/FlateDecode', '/FlateDecode', '/FlateDecode', '/FlateDecode']);
    // The picture with a soft mask comes out as its stored RGB samples, with no transparency.
    const withMask = result.order.find((id) => dict(id)['/Interpolate'] === true)!;
    expect(readPng(result.written.get(withMask)!).colourType).toBe(2);
  });

  it('gives its Group 4 scan as a one-bit PNG of 800 by 600 matching PDF.js’s drawing pixel for pixel', { timeout: 120_000 }, async () => {
    const result = await resultOf('compress-kinds.pdf');
    const fax = readPng(result.outputs[1]!);
    expect([fax.width, fax.height, fax.depth, fax.colourType]).toEqual([800, 600, 1, 0]);
    // extract-kinds.pdf page 13 shows the same strip at one pixel a sample (with /Height 640: its first 600 rows).
    const drawn = darkness((await drawnPage('extract-kinds.pdf', 13)).data);
    const mine = darkness((await pixelsOf(result.outputs[1]!)).data);
    let differ = 0;
    for (let at = 0; at < 800 * 600; at++) if (mine[at] !== drawn[at]) differ++;
    expect(differ).toBe(0);
  });

  it('gives its CMYK JPG as stored, with its Adobe segment, matching PDF.js’s drawing within the colour conversions’ differences', { timeout: 120_000 }, async () => {
    const result = await resultOf('compress-kinds.pdf');
    const jpeg = result.outputs[0]!;
    expect(jpegProblems(jpeg)).toEqual([]);
    expect(holds(jpeg, 'Adobe')).toBe(true);
    // extract-kinds.pdf page 15 shows the same JPG, with the same /Decode, at one pixel a sample.
    const drawn = (await drawnPage('extract-kinds.pdf', 15)).data;
    const mine = (await pixelsOf(jpeg)).data;
    let same = 0;
    let inverted = 0;
    for (let at = 0; at < 200 * 100 * 4; at++) {
      if (at % 4 === 3) continue;
      same += Math.abs(mine[at]! - drawn[at]!);
      inverted += Math.abs(255 - mine[at]! - drawn[at]!);
    }
    // PDF.js and Skia turn CMYK into RGB each its own way (PDF.js's pure cyan is 0 185 242, Skia's 0 255 255), so the
    // channels differ by up to about 100 levels (37 on average, measured); read the other way round, by about 190 on
    // average. The JPG is read as the page shows it, not inverted.
    expect(same / 60_000).toBeLessThan(48);
    expect(inverted / 60_000).toBeGreaterThan(150);
  });
});

describe('extract-kinds.pdf', () => {
  it('gives the JPG carrying every kind of detail, and the one with a colour profile, rebuilt from the allowed markers, decoding to the stored pixels', { timeout: 120_000 }, async () => {
    const result = await resultOf('extract-kinds.pdf');
    const { data } = await decodedOf('extract-kinds.pdf');
    const [details, profiled] = result.order;
    for (const id of [details!, profiled!]) {
      const output = result.written.get(id)!;
      expect(jpegProblems(output)).toEqual([]);
      for (const text of detailTexts) expect(holds(output, text), text).toBe(false);
    }
    expect(holds(data(details!), 'SECRET-TRAILING-BYTES')).toBe(true);
    expect(holds(data(profiled!), 'ICC_PROFILE')).toBe(true);
    const [mine, theirs] = await Promise.all([pixelsOf(result.written.get(details!)!), pixelsOf(data(details!))]);
    expect(Buffer.compare(Buffer.from(mine.data), Buffer.from(theirs.data))).toBe(0);
    expect([(await pixelsOf(result.written.get(profiled!)!)).width]).toEqual([200]);
  });

  it('gives fax pictures as PDF.js draws them: /BlackIs1 true, an end-of-block before /Height, and one-dimensional Group 3', { timeout: 120_000 }, async () => {
    const result = await resultOf('extract-kinds.pdf');
    const { dict } = await decodedOf('extract-kinds.pdf');
    const faxes = result.order.filter((id) => dict(id)['/Filter'] === '/CCITTFaxDecode');
    expect(faxes).toHaveLength(3);
    for (const [index, id] of faxes.entries()) {
      const page = 12 + index;
      const drawn = await drawnPage('extract-kinds.pdf', page);
      const png = result.written.get(id)!;
      const read = readPng(png);
      expect([read.width, read.height]).toEqual([drawn.width, drawn.height]);
      const mine = darkness((await pixelsOf(png)).data);
      const theirs = darkness(drawn.data);
      // Page 13's strip holds 600 rows and then an end-of-block, under /Height 640. The rows after the data's end are
      // white here (design decision 7); PDF.js leaves them as its buffer's zeros, which it draws black, so only the
      // rows the data holds are compared, and the rest must be white.
      const rows = page === 13 ? 600 : read.height;
      let differ = 0;
      for (let at = 0; at < rows * read.width; at++) if (mine[at] !== theirs[at]) differ++;
      expect(differ, `page ${page}`).toBe(0);
      for (let at = rows * read.width; at < mine.length; at++) if (mine[at] !== 0) throw new Error(`page ${page}: a dark pixel after the data's end`);
    }
  });

  it('gives whole pictures a page shows only in part, under a box, under a redaction mark not yet applied, or with a soft mask hiding a marker', async () => {
    const result = await resultOf('extract-kinds.pdf');
    const { dict, data } = await decodedOf('extract-kinds.pdf');
    const rgbFlate = result.order.filter((id) => dict(id)['/ColorSpace'] === '/DeviceRGB' && dict(id)['/BitsPerComponent'] === 8 && dict(id)['/Filter'] === '/FlateDecode');
    const sizes = rgbFlate.map((id) => [dict(id)['/Width'], dict(id)['/Height']]);
    expect(sizes).toEqual([
      [64, 64],
      [48, 48],
      [96, 64],
    ]);
    for (const id of rgbFlate) samePng(result.written.get(id)!, dict(id), data(id));
    // The corner the soft mask hides holds the drawn marker's dark pixels, as stored.
    const masked = readPng(result.written.get(rgbFlate[2]!)!);
    const corner = masked.rows.slice(0, 16).flatMap((row) => [...row.subarray(0, 96 * 3)]);
    expect(corner.some((byte) => byte < 100)).toBe(true);
    expect(dict(rgbFlate[2]!)['/SMask']).toBeDefined();
  });

  it('gives pictures in a layer switched off when the file opens, drawn inside /OC marked content or naming the layer in their own /OC', async () => {
    const result = await resultOf('extract-kinds.pdf');
    const { dict, data, objects } = await decodedOf('extract-kinds.pdf');
    const sized = (width: number, height: number) => result.order.filter((id) => dict(id)['/Width'] === width && dict(id)['/Height'] === height && dict(id)['/ColorSpace'] === '/DeviceGray');
    const [marked] = sized(6, 8);
    const [own] = sized(8, 6);
    expect(marked).toBeDefined();
    expect(own).toBeDefined();
    // The layer the picture names is the one the file switches off when it opens.
    const catalog = Object.values(objects).find((entry) => (entry as { value?: Record<string, unknown> }).value?.['/OCProperties']) as { value: { '/OCProperties': { '/D': { '/OFF': unknown[] } } } };
    expect(catalog.value['/OCProperties']['/D']['/OFF']).toEqual([dict(own!)['/OC']]);
    expect(dict(marked!)['/OC']).toBeUndefined();
    // The last two pictures, in page order.
    expect(result.order.slice(-2)).toEqual([marked, own]);
    for (const id of [marked!, own!]) samePng(result.written.get(id)!, dict(id), data(id));
  });

  it('gives the picture inside a form at its page’s place, leaves out the one a page lists but never draws, and the RunLength one', async () => {
    const result = await resultOf('extract-kinds.pdf');
    const { dict, objects } = await decodedOf('extract-kinds.pdf');
    const pictures = Object.keys(objects)
      .filter((key) => objects[key]!.stream?.dict['/Subtype'] === '/Image')
      .map((key) => key.slice(4));
    const notGiven = pictures.filter((id) => !result.order.includes(id));
    // The soft mask, the picture a page lists but never draws, the RunLength picture, and the palette whose lookup
    // qpdf writes as text, left out when planned.
    expect(notGiven.map((id) => [dict(id)['/Filter'], dict(id)['/Width']])).toEqual(
      expect.arrayContaining([
        ['/FlateDecode', 96],
        ['/RunLengthDecode', 8],
        ['/FlateDecode', 8],
        ['/FlateDecode', 16],
      ]),
    );
    expect(notGiven).toHaveLength(4);
  });
});

describe('the password and files with no pictures', () => {
  it('reads compress-password.pdf with its password and gives its one JPG', async () => {
    const result = await resultOf('compress-password.pdf');
    expect(result.outputs.map(pictureKind)).toEqual(['jpg']);
  });

  it('gives no file for mismatched JPGs, a Flate bomb, JPEG 2000 alone, text and the multilingual file, with the bomb unpacked only to its described size', async () => {
    for (const name of ['compress-jpeg-mismatch.pdf', 'compress-flate-bomb.pdf', 'images.pdf', 'text.pdf', 'multilingual.pdf', 'chinese-unembedded.pdf']) {
      expect((await resultOf(name)).outputs, name).toEqual([]);
    }
    const bomb = await resultOf('compress-flate-bomb.pdf');
    expect([...bomb.written.values()]).toEqual([undefined]);
  });
});
