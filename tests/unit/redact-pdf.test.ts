// The Redact PDF engine (add-picture-tools, design decisions 2 and 3): the words under a box must be nowhere in the new
// file. A file that repeats its hidden word in every place a PDF can hold one is redacted and searched, stream by
// stream and string by string; pages without a box are drawn before and after and compared; and every shared fixture
// goes through, each output read back by qpdf and PDF.js.

import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appearanceMatrix, namesIn } from '../../src/engines/kept-pages';
import { PlacementRefused } from '../../src/engines/places';
import { inspect, jpegQuality, loads, makeRun, paintBlack, pictureScale, run, type Limits } from '../../src/engines/tools/redact-pdf';
import type { EngineSignal } from '../../src/engines/types';
import { failureKind } from '../../src/workers/worker-core';
import { decryptAesCbcKey as decryptAesCbc, inflateStreamKey as inflateStream } from './listing-estimate-helpers';
import { fixture, jsonOf, open, password, qpdfOn, texts } from './stamp-helpers';
import { findWord, pdfFrom, secret, secretFile, secretPlace } from './redact-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

const tools = { ...drawingTools, inflateStream, decryptAesCbc };
type Place = typeof secretPlace;

async function redact(file: Uint8Array, places: Place[], passwords: (string | undefined)[] = [], limits?: Partial<Limits>) {
  const progress: EngineSignal[] = [];
  const outputs = await (limits ? makeRun(limits) : run)([file.slice()], { places, passwords }, (step) => progress.push(step), tools);
  expect(outputs).toHaveLength(1);
  return { output: outputs[0]!, progress };
}
const failure = (promise: Promise<unknown>) => promise.then(() => null, (caught: unknown) => caught as Error);
const joined = async (bytes: Uint8Array) => (await texts(bytes)).map((items) => items.join('').replaceAll('\0', ''));

type Picture = { data: Uint8ClampedArray; width: number; height: number };
async function drawPage(bytes: Uint8Array, number: number, scale = 1): Promise<Picture> {
  const doc = await open(bytes);
  const page = await doc.getPage(number);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise;
  const picture = { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  await doc.loadingTask.destroy();
  return picture;
}
/** The share of pixels that differ clearly between two drawings of the same size. */
function difference(a: Picture, b: Picture): number {
  expect([b.width, b.height]).toEqual([a.width, a.height]);
  let changed = 0;
  for (let at = 0; at < a.data.length; at += 4) if (Math.abs(a.data[at]! - b.data[at]!) + Math.abs(a.data[at + 1]! - b.data[at + 1]!) + Math.abs(a.data[at + 2]! - b.data[at + 2]!) > 96) changed++;
  return changed / (a.width * a.height);
}
/** Every page's own objects of the new file, by page. */
async function pagesOf(bytes: Uint8Array) {
  const { pages, objects } = await jsonOf(bytes);
  return { objects, dicts: pages.map((page) => objects[`obj:${page.object}`]!.value as Record<string, unknown>) };
}

describe('the hidden word is gone', () => {
  it('is found by the search in the file before, in many places', async () => {
    const found = await findWord(secretFile(), secret);
    expect(found.length).toBeGreaterThan(30);
    expect((await joined(secretFile()))[1]).toContain(secret);
  });

  it('is nowhere in the new file: no stream, string, name, detail, bookmark, tag, field, comment, layer or attached file', async () => {
    const { output } = await redact(secretFile(), [secretPlace]);
    expect(await findWord(output, secret)).toEqual([]);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    const { objects, dicts } = await pagesOf(output);
    const trailer = objects.trailer!.value as Record<string, unknown>;
    // The rest is qpdf's own cross-reference stream.
    const stream = ['/DecodeParms', '/Filter', '/Index', '/Length', '/Type', '/W'];
    expect(Object.keys(trailer).filter((key) => !stream.includes(key)).sort()).toEqual(['/ID', '/Root', '/Size']);
    const catalog = objects[`obj:${trailer['/Root'] as string}`]!.value as Record<string, unknown>;
    expect(Object.keys(catalog).sort()).toEqual(['/OCProperties', '/Pages', '/Type']);
    // The hidden page is one picture and nothing else.
    expect(Object.keys(dicts[1]!).sort()).toEqual(['/Contents', '/MediaBox', '/Parent', '/Resources', '/Type']);
    const image = objects[`obj:${(dicts[1]!['/Resources'] as { '/XObject': { '/Page': string } })['/XObject']['/Page']}`]!.stream!;
    expect(image.dict).toMatchObject({ '/Filter': '/DCTDecode', '/Width': Math.round((595 * 200) / 72), '/Height': Math.round((842 * 200) / 72) });
    // Its text is gone, and the other pages' text is as it was, with the fields and comments drawn in.
    const words = await joined(output);
    expect(words[1]).toBe('');
    expect(words[0]).toContain('OPEN ONE');
    expect(words[0]).toContain('LETTERHEAD');
    expect(words[0]).toContain('FIELD WORDS');
    expect(words[2]).toContain('OPEN THREE');
  });

  it('is black where the box was, in the saved picture itself, and the rest of that page still shows', async () => {
    const { output } = await redact(secretFile(), [secretPlace]);
    const before = await drawPage(secretFile(), 2, 2);
    const after = await drawPage(output, 2, 2);
    const at = (picture: Picture, x: number, y: number) => picture.data[(Math.round(y * 2) * picture.width + Math.round(x * 2)) * 4]!;
    for (let x = 64; x < 356; x += 7) for (let y = 64; y < 146; y += 5) expect(at(after, x, y)).toBeLessThan(12);
    expect(difference(before, { ...after })).toBeLessThan(0.2);
    expect(at(after, 20, 20)).toBeGreaterThan(245);
  });

  it('leaves pages without a box looking as they did, the link to the web working and no other annotation', async () => {
    const { output } = await redact(secretFile(), [secretPlace]);
    for (const page of [1, 3]) expect(difference(await drawPage(secretFile(), page, 2), await drawPage(output, page, 2))).toBeLessThan(0.0005);
    const doc = await open(output);
    const annotations = await (await doc.getPage(1)).getAnnotations();
    expect(annotations.map((each: { subtype: string; url?: string }) => [each.subtype, each.url])).toEqual([['Link', 'https://example.org/open']]);
    expect(await (await doc.getPage(3)).getAnnotations()).toEqual([]);
    expect(await doc.getOutline()).toBeNull();
    expect(await doc.getAttachments()).toBeNull();
    expect((await doc.getMetadata()).info).not.toHaveProperty('Title');
    // The layer hidden before stays hidden, under a name of its own.
    const layers = await doc.getOptionalContentConfig();
    expect(JSON.stringify([...(layers as unknown as Iterable<[string, { name: string; visible: boolean }]>)].map(([, layer]) => [layer.name, layer.visible]))).toBe('[["Layer 1",true],["Layer 2",false]]');
    await doc.loadingTask.destroy();
  });

  it('is gone when the page tree, an earlier saved version or a password held it', async () => {
    // An earlier saved version: the hidden page's old text, replaced by a later one appended to the file.
    const first = secretFile();
    const text = Buffer.from(first).toString('latin1');
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    const object = `9 0 obj\n<< /Length 41 >>\nstream\nBT /F1 24 Tf 60 750 Td (OPEN THREE) Tj ET\nendstream\nendobj\n`;
    const at = first.length;
    const added = `${object}xref\n9 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 61 /Root 1 0 R /Info 60 0 R /Prev ${start} >>\nstartxref\n${at + object.length}\n%%EOF\n`;
    const { output } = await redact(Uint8Array.from(text + added, (letter) => letter.charCodeAt(0)), [secretPlace]);
    expect(await findWord(output, secret)).toEqual([]);
    expect((await joined(output))[2]).toContain('OPEN THREE');
  });

  it('leaves nothing under any of several boxes on several pages, and nothing on a file whose every page has one', async () => {
    const { output, progress } = await redact(secretFile(), [
      { page: 1, left: 1000, top: 1000, width: 2000, height: 2000 },
      secretPlace,
      { page: 3, left: 0, top: 0, width: 84200, height: 59500 },
      { page: 2, left: 0, top: 80000, width: 1000, height: 1000 },
    ]);
    expect(await findWord(output, secret)).toEqual([]);
    expect(await joined(output)).toEqual(['', '', '']);
    const last = await drawPage(output, 3);
    // Page 3 is turned: its picture is as wide as the page is shown, and wholly black.
    expect([last.width, last.height]).toEqual([842, 595]);
    expect(last.data.every((value, at) => at % 4 === 3 || value < 12)).toBe(true);
    expect(progress.filter((step) => (step as { stage: string }).stage === 'working')).toEqual([1, 2, 3].map((done) => ({ stage: 'working', unit: 'page', done, total: 3, writesAfter: true })));
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });
});

describe('a page that cannot be read with certainty becomes a picture too', () => {
  const small = (contents: string, more = '', objects: Record<number, string | [string, string]> = {}) =>
    pdfFrom(
      {
        1: `<< /Type /Catalog /Pages 2 0 R ${more} >>`,
        2: '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> /XObject << /Hidden 8 0 R >> >> >>',
        3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Annots [9 0 R] >>',
        4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
        5: ['', contents],
        6: ['', '/Hidden Do'],
        7: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        8: ['/Type /XObject /Subtype /Form /BBox [0 0 300 300]', `BT /F1 20 Tf 50 200 Td (${secret}) Tj ET`],
        9: '<< /Type /Annot /Subtype /Text /Rect [0 0 10 10] /Contents (a note) >>',
        ...objects,
      },
      '/Root 1 0 R',
    );
  const box = { page: 2, left: 4000, top: 7000, width: 20000, height: 4000 };
  const cases: [string, Uint8Array][] = [
    ['drawing instructions with an unknown operator', small('BT /F1 20 Tf 50 200 Td (SEEN) Tj ET /Hidden Dq')],
    ['a form field a reader redraws', small('BT /F1 20 Tf 50 200 Td (SEEN) Tj ET', '/AcroForm << /NeedAppearances true /Fields [9 0 R] >>', { 9: `<< /Type /Annot /Subtype /Widget /FT /Tx /T (a) /V (typed) /Rect [50 50 200 80] /AP << /N 8 0 R >> >>` })],
    ['a comment with no stored drawing', small('BT /F1 20 Tf 50 200 Td (SEEN) Tj ET', '', { 9: '<< /Type /Annot /Subtype /Square /Rect [50 50 200 80] /C [1 0 0] >>' })],
  ];
  it.each(cases)('%s', async (_, file) => {
    const { output } = await redact(file, [box]);
    expect(await findWord(output, secret)).toEqual([]);
    expect(await joined(output)).toEqual(['', '']);
    const page = await drawPage(output, 1);
    expect(page.data.some((value, at) => at % 4 === 0 && value < 80)).toBe(true);
  });

  it('while a page read with certainty stays text, with a note that shows nothing left out', async () => {
    const { output } = await redact(small('BT /F1 20 Tf 50 200 Td (SEEN) Tj ET'), [box]);
    expect(await joined(output)).toEqual(['SEEN', '']);
    expect(await findWord(output, secret)).toEqual([]);
    expect(await findWord(output, 'a note')).toEqual([]);
  });

  it('a form with no resources of its own keeps what it draws through its page, and nothing else', async () => {
    const file = small('/Borrow Do', '', {
      2: '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> /XObject << /Hidden 8 0 R /Borrow 10 0 R /Inner 11 0 R >> >> >>',
      10: ['/Type /XObject /Subtype /Form /BBox [0 0 300 300]', '/Inner Do'],
      11: ['/Type /XObject /Subtype /Form /BBox [0 0 300 300]', 'BT /F1 20 Tf 50 200 Td (BORROWED) Tj ET'],
    });
    const { output } = await redact(file, [box]);
    expect((await joined(output))[0]).toBe('BORROWED');
    expect(await findWord(output, secret)).toEqual([]);
  });
});

describe('what may be placed', () => {
  it('refuses places it was not made for, a page the file does not have, and a box past the page', async () => {
    const good = secretPlace;
    for (const places of [undefined, [], [{ ...good, page: 0 }], [{ ...good, extra: 1 }], [{ ...good, width: 100 }], [{ ...good, page: 4 }], [{ ...good, left: 59000 }], Array.from({ length: 101 }, () => good)]) {
      const error = await failure(run([secretFile()], { places } as never, () => {}, tools));
      expect(error).toBeInstanceOf(PlacementRefused);
      expect(failureKind(error)).toBe('placement-refused');
    }
    expect(await failure(run([secretFile(), secretFile()], { places: [good] }, () => {}, tools))).toBeInstanceOf(Error);
  });

  it('stops when the pictures together pass the limit', async () => {
    const error = await failure(redact(secretFile(), [secretPlace], [], { maxPicturesBytes: 1000 }));
    expect(failureKind(error)).toBe('output-too-large');
  });

  it('saves nothing when a box did not come out black', () => {
    const canvas = createCanvas(100, 100);
    const context = canvas.getContext('2d');
    const page = { width: 100, height: 100 };
    const place = { page: 1, left: 1050, top: 1050, width: 1010, height: 1010 };
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, 100, 100);
    paintBlack(context as never, { width: 100, height: 100 }, [place], page);
    const at = (x: number, y: number) => context.getImageData(x, y, 1, 1).data[0];
    // Grown outwards to whole pixels: 10.5 to 20.6 covers 10 to 21.
    expect([at(10, 10), at(20, 20), at(9, 10), at(21, 20)]).toEqual([0, 0, 255, 255]);
    const broken = { ...{ save() {}, restore() {}, setTransform() {}, fillRect() {}, globalAlpha: 1, globalCompositeOperation: '', fillStyle: '' }, getImageData: (x: number, y: number, w: number, h: number) => context.getImageData(x, y, w, h) };
    expect(() => paintBlack(broken as never, { width: 100, height: 100 }, [{ ...place, left: 5000 }], page)).toThrow('A box was not painted black.');
  });
});

describe('the shared test files', () => {
  const names = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf'));
  it.each(names)('%s: read as ready, it gives a sound file, its first page a picture and the rest as before', { timeout: 120_000 }, async (name) => {
    const given = name.includes('password') ? password : undefined;
    const file = fixture(name);
    const outcome = await inspect(file.slice(), given, tools);
    if (outcome.kind !== 'ready') return;
    const { output } = await redact(file, [{ page: 1, left: 100, top: 100, width: 600, height: 600 }], [given]);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    expect((await qpdfOn(output, ['--is-encrypted'])).code).not.toBe(0);
    const { dicts, objects } = await pagesOf(output);
    expect(dicts).toHaveLength(outcome.pages);
    expect(JSON.stringify(Object.values(objects))).not.toMatch(/"\/(Metadata|AcroForm|Outlines|StructTreeRoot|EmbeddedFiles|PieceInfo|JS|Thumb|Info)"/);
    const [before, after] = [await openTexts(file, given), await joined(output)];
    expect(after[0]).toBe('');
    // Pages 2 and on: the same words, or a picture when the page could not be read with certainty.
    const kept = after.slice(1).filter((words, at) => words !== '' || before[at + 1] === '').length;
    if (name === 'pages-500.pdf' || name === 'text.pdf' || name === 'multilingual.pdf') {
      expect(after.slice(1)).toEqual(before.slice(1));
      expect(kept).toBe(outcome.pages - 1);
    }
    for (const page of [2, outcome.pages]) {
      if (page < 2 || page > outcome.pages || name === 'compress-json-bomb.pdf') continue;
      const [old, now] = [await drawPage(await decrypted(file, given), page), await drawPage(output, page)];
      expect(difference(old, now)).toBeLessThan(0.01);
    }
  });

  async function decrypted(file: Uint8Array, given: string | undefined) {
    if (!given) return file;
    const { plainCopy } = await import('../../src/engines/plain');
    return (await plainCopy(tools, file.slice(), given)).plain;
  }
  async function openTexts(file: Uint8Array, given: string | undefined) {
    return joined(await decrypted(file, given));
  }
});

describe('its parts', () => {
  it('loads qpdf to read, and qpdf, fflate and PDF.js to work', () => {
    expect(loads).toEqual({ read: ['qpdf'], job: ['qpdf', 'fflate', 'pdfjs'] });
    expect(pictureScale).toBeCloseTo(200 / 72);
    expect(jpegQuality).toBe(0.9);
  });

  it('reads the names a drawing uses, and nothing written in its text', () => {
    const read = (text: string, room = 100) => namesIn(new TextEncoder().encode(text), () => {}, room);
    const names = read('BT /F1 12 Tf (/NotOne Do) Tj ET /Im#31 Do /GS gs /CS0 cs /P0 scn /Sh sh /OC /L BDC EMC /Span <</MCID 0>> BDC EMC');
    expect(Object.fromEntries([...names!.by].map(([key, set]) => [key, [...set]]))).toEqual({
      '/Font': ['/F1'], '/XObject': ['/Im1'], '/ExtGState': ['/GS'], '/ColorSpace': ['/CS0'], '/Pattern': ['/P0'], '/Shading': ['/Sh'], '/Properties': ['/L'],
    });
    expect(names!.inline).toBe(false);
    expect(read('BI /W 1 /H 1 /BPC 8 /CS /G ID x EI')?.inline).toBe(true);
    expect(read('/A Do /B Do', 1)).toBeUndefined();
    expect(read('/A Dx')).toBeUndefined();
  });

  it('puts an appearance onto its rectangle', () => {
    expect(appearanceMatrix([100, 200, 300, 220], [0, 0, 100, 10], [1, 0, 0, 1, 0, 0])).toEqual([2, 0, 0, 2, 100, 200]);
    // Turned a quarter: its box is 10 wide and 100 high.
    expect(appearanceMatrix([0, 0, 10, 100], [0, 0, 100, 10], [0, 1, -1, 0, 0, 0])).toEqual([1, 0, 0, 1, 10, 0]);
    expect(appearanceMatrix([0, 0, 0, 100], [0, 0, 100, 10], [1, 0, 0, 1, 0, 0])).toBeNull();
  });

  it('gives a real document its other pages untouched and a word under a box gone, with fonts put inside the file', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    for (const words of ['A letter to nobody', secret, 'The last page']) doc.addPage([420, 595]).drawText(words, { x: 40, y: 500, size: 20, font, color: rgb(0, 0, 0) });
    doc.setTitle(secret);
    const file = await doc.save();
    const { output } = await redact(file, [{ page: 2, left: 3000, top: 7000, width: 30000, height: 4000 }]);
    expect(await findWord(output, secret)).toEqual([]);
    expect(await joined(output)).toEqual(['A letter to nobody', '', 'The last page']);
    const image = Object.values((await jsonOf(output)).objects).find((entry) => entry.stream?.dict['/Subtype'] === '/Image')!.stream!;
    expect(image.dict['/Width']).toBe(Math.round((420 * 200) / 72));
  });
});
