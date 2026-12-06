// The Edit PDF engine (add-edit-pdf): places and words checked before the file is read, the five kinds drawn where
// they were placed, in kind order, above each page's own content, and real runs with the same qpdf and pdf-lib the
// browser gets, each result read back by qpdf and drawn by PDF.js at 288 pixels to the inch.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as PdfLib from '@cantoo/pdf-lib';
import { PDFDocument, PDFName, PDFNumber, PDFOperator, StandardFonts } from '@cantoo/pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { plainCopy } from '../../src/engines/plain';
import { PlacementRefused } from '../../src/engines/places';
import { descent, fullHeight, inspect, kindOrder, loads, run, textPlace } from '../../src/engines/tools/edit-pdf';
import type { EngineTools, Progress } from '../../src/engines/types';
import { failureKind } from '../../src/workers/worker-core';
import { fixture, jsonOf, open, pageStreams, password, qpdfOn, streamText, texts, tools } from './stamp-helpers';

type Item = { kind: string; text?: string; page: number; left: number; top: number; width: number; height: number };

/** Millimetres to whole hundredths of a point. */
const mm = (value: number) => Math.round((value * 72 * 100) / 25.4);

async function edit(file: Uint8Array, items: Item[], passwords: (string | undefined)[] = [], given: EngineTools = tools) {
  const progress: Progress[] = [];
  const places = items.map(({ page, left, top, width, height }) => ({ page, left, top, width, height }));
  const contents = items.map(({ kind, text }) => (text === undefined ? { kind } : { kind, text }));
  const outputs = await run([file], { places, items: contents, passwords }, (step) => progress.push(step), given);
  return { output: outputs[0]!, outputs, progress };
}

/** A failure, or null. */
const failure = (promise: Promise<unknown>) => promise.then(() => null, (caught: unknown) => caught as Error);

/** Tools that count each library asked for. */
function counting() {
  const asked = { qpdf: 0, pdflib: 0 };
  const given: EngineTools = {
    ...tools,
    qpdf: async () => (asked.qpdf++, tools.qpdf()),
    pdflib: async () => (asked.pdflib++, tools.pdflib!()),
  };
  return { asked, given };
}

type Picture = { data: Uint8ClampedArray; width: number; height: number };

/** One page drawn by PDF.js as shown, on white, at `scale` (4 is 288 pixels to the inch). */
async function drawPage(bytes: Uint8Array, number: number, scale = 4): Promise<Picture> {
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

/** The box of pixels that differ between two drawings of a page, in pixels from the top-left: [left, top, right, bottom). */
function changedBox(before: Picture, after: Picture): [number, number, number, number] | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let y = 0; y < after.height; y++) {
    for (let x = 0; x < after.width; x++) {
      const k = (y * after.width + x) * 4;
      if (Math.abs(after.data[k]! - before.data[k]!) + Math.abs(after.data[k + 1]! - before.data[k + 1]!) + Math.abs(after.data[k + 2]! - before.data[k + 2]!) < 48) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  return left === Infinity ? null : [left, top, right, bottom];
}

/** A pixel's red, green and blue. */
const pixel = (picture: Picture, x: number, y: number) => {
  const k = (Math.round(y) * picture.width + Math.round(x)) * 4;
  return [picture.data[k]!, picture.data[k + 1]!, picture.data[k + 2]!];
};

/** How many pixels inside a box (in points from the top-left, at `scale`) are near black. */
function darkIn(picture: Picture, box: { left: number; top: number; width: number; height: number }, scale = 4): number {
  let n = 0;
  for (let y = Math.ceil(box.top * scale); y < Math.floor((box.top + box.height) * scale); y++) {
    for (let x = Math.ceil(box.left * scale); x < Math.floor((box.left + box.width) * scale); x++) {
      const [r, g, b] = pixel(picture, x, y);
      if (r! < 100 && g! < 100 && b! < 100) n++;
    }
  }
  return n;
}

/** The page objects of a file, by page order, without references qpdf renumbers, with their content streams' text. */
async function pageObjects(bytes: Uint8Array) {
  const { pages, objects } = await jsonOf(bytes);
  return pages.map((page) => {
    const dict = { ...(objects[`obj:${page.object}`]!.value as Record<string, unknown>) };
    delete dict['/Parent'];
    delete dict['/Contents'];
    return { dict, contents: page.contents.map((id) => streamText(objects, id)) };
  });
}

/** The drawing added to a page: the decoded stream of the form the last content stream draws. */
async function layerText(bytes: Uint8Array, pageIndex: number): Promise<string> {
  const { pages, objects } = await jsonOf(bytes);
  const page = objects[`obj:${pages[pageIndex]!.object}`]!.value as Record<string, Record<string, Record<string, string>>>;
  const draw = streamText(objects, pages[pageIndex]!.contents.at(-1)!);
  const name = /\/(PDFkaro\d*) Do/.exec(draw)![1]!;
  return streamText(objects, page['/Resources']!['/XObject']![`/${name}`]!);
}

const outline = async (bytes: Uint8Array) => (JSON.parse((await qpdfOn(bytes, ['--json=2', '--json-key=outlines'])).out) as { outlines: { title: string; destpageposfrom1: number }[] }).outlines;
const attachments = async (bytes: Uint8Array) => Object.keys((JSON.parse((await qpdfOn(bytes, ['--json=2', '--json-key=attachments'])).out) as { attachments: object }).attachments);
/** Each field's full name and value; a value that is a reference (a signature's) as "a reference", since qpdf numbers objects afresh. */
const fields = async (bytes: Uint8Array) =>
  (JSON.parse((await qpdfOn(bytes, ['--json=2', '--json-key=acroform'])).out) as { acroform: { fields: { fullname: string; value: unknown }[] } }).acroform.fields.map((field) => [
    field.fullname,
    typeof field.value === 'string' && /^\d+ \d+ R$/.test(field.value) ? 'a reference' : field.value,
  ]);
const encryption = async (bytes: Uint8Array) => (await qpdfOn(bytes, ['--show-encryption'])).out;

type Size = { width: number; height: number };

/** A box as shares of a page shown `size` points, each side at least 6 points and held inside the page, in hundredths. */
function boxOn(size: Size, fx: number, fy: number, fw: number, fh: number) {
  const W = Math.floor(size.width * 100);
  const H = Math.floor(size.height * 100);
  const width = Math.min(W, Math.max(600, Math.floor(fw * W)));
  const height = Math.min(H, Math.max(600, Math.floor(fh * H)));
  return { left: Math.min(Math.floor(fx * W), W - width), top: Math.min(Math.floor(fy * H), H - height), width, height };
}

/** Each page's shown size, as the engine reads it. */
async function shownSizes(bytes: Uint8Array, given?: string): Promise<Size[]> {
  const { readPages } = await import('../../src/engines/pages');
  const { plain } = await plainCopy(tools, bytes, given);
  return (await readPages(tools, plain)).pages.map((page) => ({ width: page.place.width, height: page.place.height }));
}

/** One of each kind on page 1 and a text on the last page, placed by shares of each page, so they fit every page of the set (the smallest is 32 by 8 points). */
function everyKindOn(sizes: Size[]): Item[] {
  const first = sizes[0]!;
  const last = sizes.length;
  return [
    { kind: 'whiteout', page: 1, ...boxOn(first, 0.05, 0.05, 0.4, 0.05) },
    { kind: 'highlight', page: 1, ...boxOn(first, 0.05, 0.15, 0.4, 0.04) },
    { kind: 'rectangle', page: 1, ...boxOn(first, 0.05, 0.25, 0.4, 0.1) },
    { kind: 'line', page: 1, ...boxOn(first, 0.05, 0.4, 0.4, 0.02) },
    { kind: 'text', text: 'Paid in full', page: 1, ...boxOn(first, 0.05, 0.5, 0.5, 0.05) },
    { kind: 'text', text: 'Last page', page: last, ...boxOn(sizes[last - 1]!, 0.05, 0.05, 0.4, 0.05) },
  ];
}

/** `everyKindOn` for a file with `last` pages of A4 or larger. */
const everyKind = (last: number): Item[] => everyKindOn(Array.from({ length: last }, () => ({ width: 300, height: 300 })));

// ---------------------------------------------------------------------------

describe('what the engine loads and its text rule', () => {
  it('loads qpdf to read, and qpdf and pdf-lib for the job, as Watermark', () => {
    expect(loads).toEqual({ read: ['qpdf'], job: ['qpdf', 'pdflib'] });
  });

  it("uses Helvetica's full height from its FontBBox, −225 to 931 thousandths", async () => {
    const { Font } = await import('@cantoo/pdf-lib/standard-fonts');
    const box = Font.load('Helvetica').FontBBox as number[];
    expect(fullHeight).toBeCloseTo((box[3]! - box[1]!) / 1000, 6);
    expect(descent).toBeCloseTo(-box[1]! / 1000, 6);
  });

  it('draws whiteouts, then highlights, rectangles, lines and text', () => {
    expect(kindOrder).toEqual(['whiteout', 'highlight', 'rectangle', 'line', 'text']);
  });

  it('sizes text by the box: its full height when the words are short, its width when they are long, centred up and down', () => {
    const widthOf = (text: string) => text.length * 0.5;
    const short = textPlace({ x: 10, y: 20, width: 200, height: 23.12 }, 'Hi', widthOf);
    expect(short.size).toBeCloseTo(20, 3);
    expect(short.x).toBe(10);
    // The font's full reach fills the box exactly: from the descender at the bottom to the top of its box at the top.
    expect(short.y - descent * short.size).toBeCloseTo(20, 3);
    expect(short.y + (fullHeight - descent) * short.size).toBeCloseTo(43.12, 3);
    const long = textPlace({ x: 10, y: 20, width: 50, height: 40 }, 'x'.repeat(200), widthOf);
    expect(long.size).toBeCloseTo(0.5, 3);
    expect(200 * 0.5 * long.size).toBeLessThanOrEqual(50.0001);
    // Centred up and down: as far from the bottom as from the top.
    const below = long.y - descent * long.size - 20;
    const above = 60 - (long.y + (fullHeight - descent) * long.size);
    expect(below).toBeCloseTo(above, 3);
  });
});

describe('places and words checked before the file is read', { timeout: 60_000 }, () => {
  const ok: Item = { kind: 'whiteout', page: 1, left: 1000, top: 1000, width: 5000, height: 2000 };
  const cases: [string, Record<string, unknown>][] = [
    ['101 items', { places: Array.from({ length: 101 }, () => ({ page: 1, left: 0, top: 0, width: 1000, height: 1000 })), items: Array.from({ length: 101 }, () => ({ kind: 'line' })) }],
    ['an item with a sixth key', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000, colour: 1 }], items: [{ kind: 'line' }] }],
    ['contents one entry short', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }, { page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'line' }] }],
    ['a text of 201 characters', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'text', text: 'a'.repeat(201) }] }],
    ['a text with a refused character', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'text', text: 'Привет' }] }],
    ['a text that is not clean', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'text', text: ' Paid ' }] }],
    ['a text with no words', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'text', text: '' }] }],
    ['a text item with no text', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'text' }] }],
    ['a whiteout with a text', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'whiteout', text: 'x' }] }],
    ['an unknown kind', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }], items: [{ kind: 'image' }] }],
    ['a side under 6 points', { places: [{ page: 1, left: 0, top: 0, width: 599, height: 1000 }], items: [{ kind: 'line' }] }],
    ['no items', { places: [], items: [] }],
    ['no contents', { places: [{ page: 1, left: 0, top: 0, width: 1000, height: 1000 }] }],
    ['places that are not a list', { places: 'all', items: [{ kind: 'line' }] }],
  ];
  for (const [name, options] of cases) {
    it(`${name}: PlacementRefused, with no qpdf made and nothing of what was sent in the error`, async () => {
      const { asked, given } = counting();
      const error = await failure(run([fixture('text.pdf')], { ...options, passwords: [] }, () => {}, given));
      expect(error).toBeInstanceOf(PlacementRefused);
      expect(failureKind(error)).toBe('placement-refused');
      expect(error!.message).toBe('The placement was refused.');
      expect(asked).toEqual({ qpdf: 0, pdflib: 0 });
    });
  }

  it('an item on page 4 of a three-page file: refused once the file is read, before pdf-lib is asked for or anything is drawn', async () => {
    const { asked, given } = counting();
    const error = await failure(edit(fixture('text.pdf'), [ok, { ...ok, page: 4 }], [], given));
    expect(error).toBeInstanceOf(PlacementRefused);
    expect(asked.pdflib).toBe(0);
  });

  it('a box larger than its page, or more than one hundredth past its edge: refused', async () => {
    // The page's shown width in whole hundredths, as the page and the engine count it.
    const doc = await open(fixture('text.pdf'));
    const W = Math.floor((await doc.getPage(1)).getViewport({ scale: 1 }).width * 100 + 1e-6);
    await doc.loadingTask.destroy();
    for (const item of [
      { ...ok, width: W + 1, left: 0 },
      { ...ok, left: W - 5000 + 2 },
    ]) {
      expect(await failure(edit(fixture('text.pdf'), [item]))).toBeInstanceOf(PlacementRefused);
    }
    // One hundredth over is taken and held inside.
    const { output } = await edit(fixture('text.pdf'), [{ ...ok, left: W - 5000 + 1 }]);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
  });

  it('the typed words go into no error or progress message', async () => {
    const secret = 'Jq5word Vx2edit';
    const progress: Progress[] = [];
    const error = await failure(run([fixture('text.pdf')], { places: [{ ...ok, page: 9 }], items: [{ kind: 'text', text: secret }], passwords: [] }, (step) => progress.push(step), tools));
    expect(String(error)).not.toContain('Jq5word');
    expect(JSON.stringify(progress)).not.toContain('Jq5word');
    const done = await edit(fixture('text.pdf'), [{ ...ok, kind: 'text', text: secret }]);
    expect(JSON.stringify(done.progress)).not.toContain('Jq5word');
  });
});

// Real runs through qpdf, pdf-lib and PDF.js: slow on a busy machine, so each test has two minutes.
describe('what each kind draws', { timeout: 120_000 }, () => {
  it('a text 60 by 10 mm on A4: black Helvetica, one line, left-aligned, centred, as large as fits; no font in the file; PDF.js reads it back', async () => {
    const input = fixture('text.pdf');
    const item: Item = { kind: 'text', text: 'Paid in full', page: 2, left: mm(20), top: mm(150), width: mm(60), height: mm(10) };
    const { output, progress } = await edit(input, [item]);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    const after = await texts(output);
    expect(after[1]).toContain('Paid in full');
    // No font file goes in: the font is a standard Type 1 Helvetica with no descriptor.
    const { objects } = await jsonOf(output);
    const fonts = Object.values(objects).filter((entry) => (entry.value as Record<string, unknown> | undefined)?.['/BaseFont'] === '/Helvetica');
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect((font.value as Record<string, unknown>)['/FontDescriptor']).toBeUndefined();
    expect(JSON.stringify(objects)).not.toMatch(/FontFile/);
    // The words' size: the box's full height (28.35 / 1.156 = 24.5 pt) unless too wide; "Paid in full" at 24.5 pt is about 120 pt, under 170.
    const layer = await layerText(output, 1);
    const tf = /\/[\w-]+ ([\d.]+) Tf/.exec(layer)!;
    expect(Number(tf[1])).toBeCloseTo(mm(10) / 100 / fullHeight, 2);
    expect(layer).toMatch(/0 0 0 rg/);
    // Drawn: dark pixels inside the box, none outside it that were not there before.
    const before = await drawPage(input, 2);
    const drawn = await drawPage(output, 2);
    const box = changedBox(before, drawn)!;
    const scale = 4;
    expect(box[0]).toBeGreaterThanOrEqual(Math.floor((item.left / 100) * scale) - 1);
    expect(box[1]).toBeGreaterThanOrEqual(Math.floor((item.top / 100) * scale) - 1);
    expect(box[2]).toBeLessThanOrEqual(Math.ceil(((item.left + item.width) / 100) * scale) + 1);
    expect(box[3]).toBeLessThanOrEqual(Math.ceil(((item.top + item.height) / 100) * scale) + 1);
    // Left-aligned: the ink starts within 2 pt of the box's left edge.
    expect(box[0] / scale - item.left / 100).toBeLessThan(2);
    // Progress: reading, the page, writing up to 100.
    expect(progress[0]).toEqual({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    expect(progress).toContainEqual({ stage: 'working', unit: 'page', done: 1, total: 1, writesAfter: true });
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });

  it('a text of 200 characters in a box 30 mm wide: one line, small enough for the width', async () => {
    const text = 'abcdefghij'.repeat(20);
    const item: Item = { kind: 'text', text, page: 1, left: mm(20), top: mm(20), width: mm(30), height: mm(10) };
    const { output } = await edit(fixture('text.pdf'), [item]);
    const layer = await layerText(output, 0);
    expect(layer.match(/ Tj/g)).toHaveLength(1);
    const size = Number(/\/[\w-]+ ([\d.]+) Tf/.exec(layer)![1]);
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(font.widthOfTextAtSize(text, size)).toBeLessThanOrEqual(mm(30) / 100 + 0.01);
    expect(font.widthOfTextAtSize(text, size)).toBeGreaterThan(mm(30) / 100 - 0.2);
  });

  it('a rectangle and a line in a box 80 by 20 mm: a black outline 1.5 pt wide inside the box, not filled; a black line across the middle', async () => {
    const input = fixture('text.pdf');
    const rect: Item = { kind: 'rectangle', page: 1, left: mm(30), top: mm(200), width: mm(80), height: mm(20) };
    const line: Item = { kind: 'line', page: 3, left: mm(30), top: mm(200), width: mm(80), height: mm(20) };
    const { output } = await edit(input, [rect, line]);
    const scale = 4;
    const at = (item: Item) => ({ l: (item.left / 100) * scale, t: (item.top / 100) * scale, r: ((item.left + item.width) / 100) * scale, b: ((item.top + item.height) / 100) * scale });
    const r = at(rect);
    const page1 = await drawPage(output, 1);
    const box1 = changedBox(await drawPage(input, 1), page1)!;
    for (const [got, want] of [[box1[0], r.l], [box1[1], r.t], [box1[2], r.r], [box1[3], r.b]] as const) expect(Math.abs(got - want)).toBeLessThanOrEqual(1);
    // Black on the edge, white in the middle (not filled).
    expect(pixel(page1, r.l + 3, (r.t + r.b) / 2).every((value) => value < 80)).toBe(true);
    expect(pixel(page1, (r.l + r.r) / 2, (r.t + r.b) / 2)).toEqual([255, 255, 255]);
    const layer1 = await layerText(output, 0);
    expect(layer1).toMatch(/1\.5 w/);
    expect(layer1).not.toMatch(/\bf\b/);
    const l = at(line);
    const page3 = await drawPage(output, 3);
    const box3 = changedBox(await drawPage(input, 3), page3)!;
    expect(Math.abs(box3[0] - l.l)).toBeLessThanOrEqual(1);
    expect(Math.abs(box3[2] - l.r)).toBeLessThanOrEqual(1);
    // 1.5 pt thick across the middle: 6 pixels, centred on the box's middle.
    expect(Math.abs((box3[1] + box3[3]) / 2 - (l.t + l.b) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(box3[3] - box3[1] - 1.5 * scale)).toBeLessThanOrEqual(1);
  });

  it('a line in a box taller than wide runs up and down through its middle', async () => {
    const input = fixture('text.pdf');
    const line: Item = { kind: 'line', page: 1, left: mm(150), top: mm(100), width: mm(4), height: mm(60) };
    const { output } = await edit(input, [line]);
    const box = changedBox(await drawPage(input, 1), await drawPage(output, 1))!;
    const scale = 4;
    expect(Math.abs(box[1] - (line.top / 100) * scale)).toBeLessThanOrEqual(1);
    expect(Math.abs(box[3] - ((line.top + line.height) / 100) * scale)).toBeLessThanOrEqual(1);
    expect(Math.abs((box[0] + box[2]) / 2 - ((line.left + line.width / 2) / 100) * scale)).toBeLessThanOrEqual(1);
    expect(Math.abs(box[2] - box[0] - 1.5 * scale)).toBeLessThanOrEqual(1);
  });

  it('a highlight over a line of black text: yellow where the page was white, the text still black and still read', async () => {
    const input = fixture('text.pdf');
    const before = await drawPage(input, 1);
    const words = (await texts(input))[0]!;
    // Find the first text line from PDF.js: a box around it.
    const doc = await open(input);
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const first = (await page.getTextContent()).items.find((each) => 'str' in each && each.str.trim() !== '') as { transform: number[]; width: number; height: number };
    const [, , , , e, f] = first.transform as [number, number, number, number, number, number];
    const [vx, vy] = viewport.convertToViewportPoint(e, f) as [number, number];
    await doc.loadingTask.destroy();
    const item: Item = { kind: 'highlight', page: 1, left: Math.round((vx - 4) * 100), top: Math.round((vy - first.height - 4) * 100), width: Math.round((first.width + 8) * 100), height: Math.round((first.height + 8) * 100) };
    const { output } = await edit(input, [item]);
    const after = await drawPage(output, 1);
    const area = { left: item.left / 100, top: item.top / 100, width: item.width / 100, height: item.height / 100 };
    expect(darkIn(after, area)).toBeGreaterThan(0.9 * darkIn(before, area));
    expect(darkIn(before, area)).toBeGreaterThan(50);
    // A corner of the box, white before, is now yellow: full red, most green, little blue.
    const [r, g, b] = pixel(after, (area.left + 1) * 4, (area.top + 1) * 4);
    expect(pixel(before, (area.left + 1) * 4, (area.top + 1) * 4)).toEqual([255, 255, 255]);
    expect(r).toBeGreaterThan(240);
    expect(g).toBeGreaterThan(220);
    expect(b).toBeLessThan(90);
    expect((await texts(output))[0]).toEqual(words);
    const layer = await layerText(output, 0);
    expect(layer).toMatch(/\/Artifact BMC/);
    const { objects } = await jsonOf(output);
    expect(JSON.stringify(objects)).toMatch(/"\/BM":"\/Multiply"/);
  });

  it('a text added first and a whiteout second, over the same place on a page with text: the whiteout covers it, the text shows on top', async () => {
    const input = fixture('text.pdf');
    const place = { page: 1, left: mm(15), top: mm(15), width: mm(120), height: mm(40) };
    const { output } = await edit(input, [
      { kind: 'text', text: 'On top', ...place, left: place.left + mm(5), top: place.top + mm(10), width: mm(50), height: mm(12) },
      { kind: 'whiteout', ...place },
    ]);
    const before = await drawPage(input, 1);
    const after = await drawPage(output, 1);
    const area = { left: place.left / 100, top: place.top / 100, width: place.width / 100, height: place.height / 100 };
    expect(darkIn(before, area)).toBeGreaterThan(100);
    // The added text shows inside its own box, and nothing else dark is left in the whiteout outside it.
    const textBox = { left: (place.left + mm(5)) / 100, top: (place.top + mm(10)) / 100, width: mm(50) / 100, height: mm(12) / 100 };
    expect(darkIn(after, textBox)).toBeGreaterThan(50);
    expect(darkIn(after, area)).toBe(darkIn(after, textBox));
    // In the drawing, the white fill comes before the text.
    const layer = await layerText(output, 0);
    expect(layer.indexOf('1 1 1 rg')).toBeGreaterThanOrEqual(0);
    expect(layer.indexOf('1 1 1 rg')).toBeLessThan(layer.indexOf('BT'));
    // The covered words are still in the page's text, and its own streams are as before.
    const words = await texts(output);
    for (const word of (await texts(input))[0]!) expect(words[0]).toContain(word);
    const own = await pageStreams(input);
    expect((await pageStreams(output))[0]!.slice(1, -2)).toEqual(own[0]);
  });

  it('kind order, whatever the order added: whiteouts, highlights, rectangles, lines, then text', async () => {
    const place = { page: 1, left: mm(20), top: mm(20), width: mm(50), height: mm(20) };
    const added: Item[] = [
      { kind: 'text', text: 'T', ...place },
      { kind: 'line', ...place },
      { kind: 'rectangle', ...place },
      { kind: 'highlight', ...place },
      { kind: 'whiteout', ...place },
      { kind: 'text', text: 'U', ...place },
      { kind: 'whiteout', ...place, top: place.top + 100 },
    ];
    const { output } = await edit(fixture('text.pdf'), added);
    const layer = await layerText(output, 0);
    const marks = [...layer.matchAll(/1 1 1 rg|\/[\w-]+ gs|1\.5 w|BT/g)].map((match) => match[0]);
    // Two white fills, then the highlight's state, the rectangle's and line's widths, then two texts.
    const order = marks.map((mark) => (mark === '1 1 1 rg' ? 'whiteout' : mark === 'BT' ? 'text' : mark === '1.5 w' ? 'stroke' : 'highlight'));
    const firstOf = (kind: (typeof order)[number]) => order.indexOf(kind);
    const lastOf = (kind: (typeof order)[number]) => order.lastIndexOf(kind);
    expect(lastOf('whiteout')).toBeLessThan(firstOf('highlight'));
    expect(lastOf('highlight')).toBeLessThan(firstOf('stroke'));
    expect(lastOf('stroke')).toBeLessThan(firstOf('text'));
    expect(order.filter((kind) => kind === 'text')).toHaveLength(2);
    // Texts in the order added: T before U.
    expect(layer.indexOf('<54>')).toBeLessThan(layer.indexOf('<55>'));
  });

  it('mixed.pdf: a rectangle 10 mm from the left and top of each page is upright at that place as each page is shown', async () => {
    const input = fixture('mixed.pdf');
    const items: Item[] = [1, 2, 3, 4].map((page) => ({ kind: 'rectangle', page, left: mm(10), top: mm(10), width: mm(30), height: mm(15) }));
    const { output } = await edit(input, items);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    const scale = 4;
    for (const page of [1, 2, 3, 4]) {
      const box = changedBox(await drawPage(input, page), await drawPage(output, page))!;
      const want = [mm(10), mm(10), mm(40), mm(25)].map((value) => (value / 100) * scale);
      box.forEach((got, index) => expect(Math.abs(got - want[index]!), `page ${page} edge ${index}`).toBeLessThanOrEqual(1));
    }
  });

  it('a page whose crop box shows part of its paper, and content that leaves its own drawing state: items where placed, in their colours', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const cropped = doc.addPage([612, 792]);
    cropped.node.set(PDFName.of('CropBox'), doc.context.obj([100, 100, 500, 700]));
    cropped.drawText('Cropped page', { x: 120, y: 650, size: 12, font });
    const bad = doc.addPage([595, 842]);
    bad.drawText('Bad state', { x: 50, y: 800, size: 12, font });
    const gs = doc.context.obj({ ca: 0.1, CA: 0.1 });
    bad.node.set(PDFName.of('Resources'), doc.context.obj({ ExtGState: { Low: gs }, Font: { F1: font.ref } }));
    bad.pushOperators(op('q'), op('gs', [PDFName.of('Low')]), op('cm', [0.3, 0, 0, 0.3, 200, 0].map((n) => PDFNumber.of(n))), op('rg', [1, 0, 0].map((n) => PDFNumber.of(n))));
    const input = await doc.save({ useObjectStreams: false });
    const items: Item[] = [
      { kind: 'rectangle', page: 1, left: mm(10), top: mm(10), width: mm(30), height: mm(15) },
      { kind: 'whiteout', page: 2, left: mm(10), top: mm(30), width: mm(30), height: mm(15) },
      { kind: 'highlight', page: 2, left: mm(10), top: mm(60), width: mm(30), height: mm(15) },
      { kind: 'rectangle', page: 2, left: mm(10), top: mm(90), width: mm(30), height: mm(15) },
    ];
    const { output } = await edit(input, items);
    expect((await qpdfOn(output, ['--check'])).code).toBe(0);
    const scale = 4;
    const page1 = changedBox(await drawPage(input, 1), await drawPage(output, 1))!;
    [mm(10), mm(10), mm(40), mm(25)].forEach((value, index) => expect(Math.abs(page1[index]! - (value / 100) * scale)).toBeLessThanOrEqual(1));
    const after = await drawPage(output, 2);
    const centre = (item: Item) => [((item.left + item.width / 2) / 100) * scale, ((item.top + item.height / 2) / 100) * scale] as const;
    // Over a page that set a low opacity and a red fill and scaled everything: a full yellow, a solid black edge.
    const [hx, hy] = centre(items[2]!);
    const [r, g, b] = pixel(after, hx, hy);
    expect([r! > 240, g! > 220, b! < 90]).toEqual([true, true, true]);
    expect(pixel(after, ((items[3]!.left / 100) + 0.4) * scale, centre(items[3]!)[1]).every((value) => value < 80)).toBe(true);
  });
});

describe('what the new file keeps', { timeout: 120_000 }, () => {
  it('pages with no item are exactly as in the plain copy', async () => {
    const input = fixture('text.pdf');
    const plain = (await plainCopy(tools, input, undefined)).plain;
    const { output } = await edit(input, [{ kind: 'line', page: 2, left: mm(10), top: mm(10), width: mm(40), height: mm(4) }]);
    const before = await pageObjects(plain);
    const after = await pageObjects(output);
    expect(after[0]).toEqual(before[0]);
    expect(after[2]).toEqual(before[2]);
    expect(after[1]!.contents.slice(1, -2)).toEqual(before[1]!.contents);
  });

  it('grey-only.pdf: page 2 loses its stored thumbnail when it has an item, and keeps it when only page 1 has one', async () => {
    const input = fixture('grey-only.pdf');
    const thumbOf = async (bytes: Uint8Array) => {
      const { pages, objects } = await jsonOf(bytes);
      return pages.map((page) => (objects[`obj:${page.object}`]!.value as Record<string, unknown>)['/Thumb']);
    };
    // Every picture stream, the thumbnail among them (a stored thumbnail need not name its /Subtype).
    const pictureCount = async (bytes: Uint8Array) => Object.values((await jsonOf(bytes)).objects).filter((entry) => entry.stream?.dict['/Width'] !== undefined).length;
    expect(typeof (await thumbOf(input))[1]).toBe('string');
    const onPage2 = (await edit(input, [{ kind: 'whiteout', page: 2, left: 1000, top: 1000, width: 3000, height: 1000 }])).output;
    expect((await thumbOf(onPage2))[1]).toBeUndefined();
    // The thumbnail's picture object is gone with it: nothing else points to it.
    expect(await pictureCount(onPage2)).toBe((await pictureCount(input)) - 1);
    const onPage1 = (await edit(input, [{ kind: 'whiteout', page: 1, left: 1000, top: 1000, width: 3000, height: 1000 }])).output;
    expect(typeof (await thumbOf(onPage1))[1]).toBe('string');
    expect(await pictureCount(onPage1)).toBe(await pictureCount(input));
  });

  it('rich.pdf, form.pdf, fill-kinds.pdf and tagged.pdf with one item of each kind: bookmarks, link, attachment, fields, tags kept, text as before', async () => {
    for (const name of ['rich.pdf', 'form.pdf', 'fill-kinds.pdf', 'tagged.pdf']) {
      const input = fixture(name);
      const last = Number((await qpdfOn(input, ['--show-npages'])).out.trim());
      const { output } = await edit(input, everyKind(last));
      expect((await qpdfOn(output, ['--check'])).code, name).toBe(0);
      const titles = async (bytes: Uint8Array) => (await outline(bytes)).map((item) => [item.title, item.destpageposfrom1]);
      expect(await titles(output), name).toEqual(await titles(input));
      expect(await attachments(output), name).toEqual(await attachments(input));
      expect(await fields(output), name).toEqual(await fields(input));
      const before = await texts(input);
      const after = await texts(output);
      before.forEach((words, index) => {
        for (const word of words) expect(after[index], `${name} page ${index + 1}`).toContain(word);
      });
      const all = JSON.stringify((await jsonOf(output)).objects);
      const allBefore = JSON.stringify((await jsonOf(input)).objects);
      for (const kept of ['SECRET-ALT-TEXT', 'SECRET-ACTUAL-TEXT', 'SECRET-DEST-NAME', 'SECRET-THREAD-TITLE', 'SECRET-NOTE', 'SECRET-LINK', '/StructTreeRoot', '/Threads', '/Dests', '/URI']) {
        if (allBefore.includes(kept)) expect(all, `${name} ${kept}`).toContain(kept);
      }
    }
  });

  it('rich.pdf: a whiteout over its link keeps the link annotation unchanged, above the drawing', async () => {
    const input = fixture('rich.pdf');
    const links = (json: Awaited<ReturnType<typeof jsonOf>>) =>
      Object.values(json.objects)
        .map((entry) => entry.value as Record<string, unknown> | undefined)
        .filter((value) => value?.['/Subtype'] === '/Link')
        .map((value) => JSON.stringify({ rect: value!['/Rect'], action: value!['/A'] }));
    const before = await jsonOf(input);
    const link = Object.values(before.objects).map((entry) => entry.value as Record<string, unknown> | undefined).find((value) => value?.['/Subtype'] === '/Link')!;
    const [x0, , x1, y1] = link['/Rect'] as number[];
    // rich.pdf's pages are 612 by 792 points, not turned: the link's box from the top-left.
    const item: Item = { kind: 'whiteout', page: 1, left: Math.round(x0! * 100) - 200, top: Math.round((792 - y1!) * 100) - 200, width: Math.round((x1! - x0!) * 100) + 400, height: 3000 };
    const { output } = await edit(input, [item]);
    expect(links(await jsonOf(output))).toEqual(links(before));
    const doc = await open(output);
    const annotations = await (await doc.getPage(1)).getAnnotations();
    expect(annotations.some((each) => each.subtype === 'Link')).toBe(true);
    await doc.loadingTask.destroy();
  });

  it('tagged.pdf with a text and a rectangle: tags kept, the rectangle an artifact, the text page content outside the tags', async () => {
    const input = fixture('tagged.pdf');
    const { output } = await edit(input, [
      { kind: 'rectangle', page: 2, left: mm(10), top: mm(10), width: mm(30), height: mm(15) },
      { kind: 'text', text: 'Added words', page: 2, left: mm(10), top: mm(30), width: mm(60), height: mm(10) },
    ]);
    const kinds = (json: Awaited<ReturnType<typeof jsonOf>>) =>
      Object.values(json.objects)
        .map((entry) => (entry.value as Record<string, unknown> | undefined)?.['/S'])
        .filter(Boolean)
        .sort();
    expect(kinds(await jsonOf(output))).toEqual(kinds(await jsonOf(input)));
    const layer = await layerText(output, 1);
    // The rectangle sits inside /Artifact BMC … EMC, and the text after the last EMC, in no marked content.
    const artifact = layer.indexOf('/Artifact BMC');
    const end = layer.indexOf('EMC', artifact);
    expect(artifact).toBeGreaterThanOrEqual(0);
    expect(layer.slice(artifact, end)).toMatch(/1\.5 w/);
    expect(layer.lastIndexOf('EMC')).toBeLessThan(layer.indexOf('BT'));
    expect(layer).not.toMatch(/MCID/);
    const doc = await open(output);
    const content = await (await doc.getPage(2)).getTextContent({ includeMarkedContent: true });
    let depth = 0;
    let inside: boolean | null = null;
    for (const item of content.items) {
      if ('type' in item) depth += item.type.startsWith('begin') ? 1 : item.type === 'endMarkedContent' ? -1 : 0;
      else if (item.str === 'Added words') inside = depth > 0;
    }
    expect(inside).toBe(false);
    await doc.loadingTask.destroy();
  });

  it('password.pdf with its password and restricted.pdf: no password and no restrictions', async () => {
    expect(await failure(edit(fixture('password.pdf'), everyKind(3)))).toBeInstanceOf(Error);
    expect(await failure(edit(fixture('password.pdf'), everyKind(3), ['wrong']))).toBeInstanceOf(Error);
    const opened = await edit(fixture('password.pdf'), everyKind(3), [password]);
    expect(await encryption(opened.output)).toMatch(/File is not encrypted/);
    expect(await encryption(fixture('restricted.pdf'))).toMatch(/print/i);
    const restricted = await edit(fixture('restricted.pdf'), everyKind(3));
    expect(await encryption(restricted.output)).toMatch(/File is not encrypted/);
  });

  it('pages that share one content stream, each with an item: the stream stays one, shared and unchanged', async () => {
    const input = handMade(5);
    const items: Item[] = [1, 2, 3, 4, 5].map((page) => ({ kind: 'whiteout', page, left: 1000, top: 1000, width: 2000, height: 2000 }));
    const { output } = await edit(input, items);
    const { pages, objects } = await jsonOf(output);
    const shared = new Set(pages.map((page) => page.contents[1]));
    expect(shared.size).toBe(1);
    expect(streamText(objects, [...shared][0]!)).toBe('0 0 0 rg 20 20 160 160 re f');
  });

  it("damaged files and a file that is not a PDF: read as damaged, and a run on one fails as the engine's failure", async () => {
    for (const name of ['damaged-xref.pdf', 'damaged-cut.pdf', 'not-a-pdf.pdf']) {
      expect(await inspect(fixture(name), undefined, tools), name).toMatchObject({ kind: 'damaged' });
      const error = await failure(edit(fixture(name), everyKind(1)));
      expect(failureKind(error), name).toBe('engine');
    }
  });
});

describe('crafted files', { timeout: 300_000 }, () => {
  it('200 pages inheriting one large /Resources, items on 100 pages: output-limit before any layer is drawn', async () => {
    // About 400 KB of resources a page once copied: 100 copies pass the budget of 100 pages, 2 × the plain copy + 16 MB.
    const fonts = Array.from({ length: 5000 }, (_, n) => `/F${'f'.repeat(60)}${n} 4 0 R`).join(' ');
    const input = handMade(200, { treeResources: `<< /Font << ${fonts} >> >>`, extra: ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'] });
    const items: Item[] = Array.from({ length: 100 }, (_, n) => ({ kind: 'line', page: n + 1, left: 1000, top: 1000, width: 2000, height: 1000 }));
    const error = await failure(edit(input, items));
    expect(failureKind(error)).toBe('output-limit');
  });

  it('4,000 tiny pages sharing one /XObject dictionary of about 0.45 MB: items on 50, then 100 pages, stop with output-limit, budgeted by the pages drawn on', async () => {
    // As tests/unit/stamp.test.ts's budget test: 50 copies pass the budget of every page and not that of the 50 pages
    // drawn on. The plan's 120,000-page shape takes hours to read (design.md, departures).
    const forms = Array.from({ length: 6000 }, (_, n) => `/X${'x'.repeat(60)}${n} 5 0 R`).join(' ');
    const input = handMade(4000, { treeResources: '<< /XObject 4 0 R >>', extra: [`<< ${forms} >>`, '<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Length 0 >>\nstream\n\nendstream'] });
    for (const count of [50, 100]) {
      const items: Item[] = Array.from({ length: count }, (_, n) => ({ kind: 'whiteout', page: n * 40 + 1, left: 1000, top: 1000, width: 2000, height: 1000 }));
      const started = Date.now();
      const error = await failure(edit(input, items));
      expect(failureKind(error), String(count)).toBe('output-limit');
      console.log(`crafted shared /XObject, ${count} pages: output-limit in ${Date.now() - started} ms`);
    }
  });

  it('a page tree whose inner counts lie but whose total is right: records which page PDF.js shows as page 2 and which page qpdf draws on', async () => {
    const input = lyingCounts();
    // PDF.js finds page 2 by skipping the first inner node by its /Count (1), so it shows "three" as page 2 (and "four" as page 3
    // too); qpdf walks /Kids and counts "two" as page 2. Recorded, not fixed (design.md Threats): an item placed on the
    // preview of page 2 is drawn on qpdf's page 2, "two".
    const preview = await texts(input);
    expect(preview.map((words) => words[0])).toEqual(['one', 'three', 'four', 'four']);
    const { output } = await edit(input, [{ kind: 'rectangle', page: 2, left: 1000, top: 1000, width: 5000, height: 3000 }]);
    // qpdf keeps the tree and its counts: by qpdf's walk, page 2 of the new file is "two", and it carries the rectangle;
    // PDF.js still shows "three" as page 2 of the new file, unchanged.
    const streams = await pageStreams(output);
    expect(streams.map((page) => /\((\w+)\) Tj/.exec(page.join('\n'))![1])).toEqual(['one', 'two', 'three', 'four']);
    expect(streams.map((page) => page.length)).toEqual([1, 4, 1, 1]);
    expect((await texts(output)).map((words) => words[0])).toEqual(['one', 'three', 'four', 'four']);
  });
});

describe('every file in the shared test set', { timeout: 300_000 }, () => {
  it('one item of each kind on page 1 and a text on the last page: an output that passes qpdf --check with its own page streams unchanged, or its failure', async () => {
    const names = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf')).sort();
    const outcomes: Record<string, string> = {};
    for (const name of names) {
      const input = fixture(name);
      if (['damaged-xref.pdf', 'damaged-cut.pdf', 'not-a-pdf.pdf'].includes(name)) {
        expect((await inspect(input, undefined, tools)).kind, name).toBe('damaged');
        outcomes[name] = 'damaged';
        continue;
      }
      const given = name === 'password.pdf' || name === 'compress-password.pdf' ? password : undefined;
      if (name === 'compress-json-bomb.pdf') {
        await expect(edit(input, everyKind(1)), name).rejects.toThrow('The pages could not be read.');
        outcomes[name] = 'pages could not be read';
        continue;
      }
      const sizes = await shownSizes(input, given);
      const pages = sizes.length;
      const { output } = await edit(input, everyKindOn(sizes), [given]).catch((error: unknown) => {
        throw new Error(`${name}: ${String(error)}`);
      });
      expect((await qpdfOn(output, ['--check'])).code, name).toBe(0);
      expect(await encryption(output), name).toMatch(/File is not encrypted/);
      expect((await qpdfOn(output, ['--show-npages'])).out.trim(), name).toBe(String(pages));
      const before = await pageStreams(input, given);
      const after = await pageStreams(output);
      after.forEach((streams, index) => {
        const changed = index === 0 || index === pages - 1;
        if (changed) expect(streams.slice(1, -2), `${name} page ${index + 1}`).toEqual(before[index]);
        else expect(streams, `${name} page ${index + 1}`).toEqual(before[index]);
      });
      outcomes[name] = `edited, ${input.length} → ${output.length} bytes`;
    }
    console.log(JSON.stringify(outcomes, null, 1));
  });
});

// ---------------------------------------------------------------------------

/** An operator by its name, for content pdf-lib has no helper for. */
function op(name: string, args: Parameters<typeof PDFOperator.of>[1] = []) {
  return PDFOperator.of(name as PdfLib.PDFOperatorNames, args);
}

/**
 * Four pages, "one" to "four", whose inner page-tree nodes give the wrong counts while the root's is right: the first
 * node says 1 and holds two pages, the second says 2 and holds one, and "four" hangs from the root. PDF.js, skipping
 * nodes by their counts, still finds the last page, so it does not fall back to walking the tree.
 */
function lyingCounts(): Uint8Array {
  const parts: string[] = ['%PDF-1.7\n'];
  const offsets: number[] = [];
  let size = parts[0]!.length;
  const object = (number: number, body: string) => {
    offsets[number] = size;
    const text = `${number} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    size += text.length;
  };
  const content = (word: string) => {
    const text = `BT /F1 24 Tf 72 700 Td (${word}) Tj ET`;
    return `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  };
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count 4 /Kids [3 0 R 4 0 R 9 0 R] /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> >>');
  object(3, '<< /Type /Pages /Parent 2 0 R /Count 1 /Kids [6 0 R 7 0 R] >>');
  object(4, '<< /Type /Pages /Parent 2 0 R /Count 2 /Kids [8 0 R] >>');
  object(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  object(6, '<< /Type /Page /Parent 3 0 R /Contents 10 0 R >>');
  object(7, '<< /Type /Page /Parent 3 0 R /Contents 11 0 R >>');
  object(8, '<< /Type /Page /Parent 4 0 R /Contents 12 0 R >>');
  object(9, '<< /Type /Page /Parent 2 0 R /Contents 13 0 R >>');
  object(10, content('one'));
  object(11, content('two'));
  object(12, content('three'));
  object(13, content('four'));
  const count = 14;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  parts.push(table, `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  return new TextEncoder().encode(parts.join(''));
}

/** A PDF of `pages` pages written by hand, every page drawing one shared content stream, with these resources. */
function handMade(pages: number, { treeResources = '', extra = [] as string[] }: { treeResources?: string; extra?: string[] } = {}): Uint8Array {
  const parts: string[] = ['%PDF-1.7\n'];
  const offsets: number[] = [];
  let size = parts[0]!.length;
  const object = (number: number, body: string) => {
    offsets[number] = size;
    const text = `${number} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    size += text.length;
  };
  const first = 4 + extra.length;
  const kids = Array.from({ length: pages }, (_, n) => `${first + n} 0 R`).join(' ');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages} /Kids [${kids}]${treeResources ? ` /MediaBox [0 0 200 200] /Resources ${treeResources}` : ''} >>`);
  const content = '0 0 0 rg 20 20 160 160 re f';
  object(3, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  extra.forEach((body, index) => object(4 + index, body));
  for (let n = 0; n < pages; n++) object(first + n, `<< /Type /Page /Parent 2 0 R${treeResources ? '' : ' /MediaBox [0 0 200 200] /Resources << >>'} /Contents 3 0 R >>`);
  const count = first + pages;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  parts.push(table, `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  return new TextEncoder().encode(parts.join(''));
}
