// The harness tools' test engine (add-page-placement, design decision 9), and the one rule for where a box is: the
// same place drawn by the shared drawing step lands at the same spot on every kind of page, as a reader shows it.

import { describe, expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { harnessEngines } from '../../src/harness/engine';
import { harnessTools } from '../../src/harness/tools';
import { plainCopy } from '../../src/engines/plain';
import { readPages } from '../../src/engines/pages';
import { placeToLayer } from '../../src/engines/places';
import { stampPages } from '../../src/engines/stamp';
import { hundredthsOf } from '../../src/widget/placement';
import * as bombs from './pdfjs-bombs';
import { readFileSync } from 'node:fs';
import * as fflate from 'fflate';
import { pictureWork } from '../../src/engines/picture-work';
import { fflateTool, fixture, tools as baseTools } from './stamp-helpers';
import { PackAllowance } from '../../src/engines/pack';

const tools = { ...baseTools, fflate: fflateTool };

const engine = harnessEngines['harness-placement']!;
const noProgress = () => {};
const run = (file: Uint8Array, places: unknown) => engine.run([file], { places, passwords: [undefined] }, noProgress, tools);
const report = async (file: Uint8Array, places: unknown) => new TextDecoder().decode((await run(file, places))[0]!);

describe('the harness test engine', { timeout: 120_000 }, () => {
  it('has one engine per harness tool, loading qpdf only, and fflate too for the tool whose items hold pictures', () => {
    expect(Object.keys(harnessEngines).sort()).toEqual(harnessTools.map((tool) => tool.id).sort());
    for (const [id, each] of Object.entries(harnessEngines)) {
      expect(each.loads, id).toEqual(id === 'harness-placement-pictures' ? { read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] } : { read: ['qpdf'], job: ['qpdf'] });
      expect(typeof each.inspectPicture, id).toBe(id === 'harness-placement-pictures' ? 'function' : 'undefined');
    }
  });

  it("lists each item as it read and fitted it, in the layer's points from the bottom-left", async () => {
    const text = await report(fixture('text.pdf'), [{ page: 2, left: 2835, top: 2835, width: 5000, height: 1500 }]);
    expect(text).toMatch(/^1 page 2 layer \d+\.\d\d \d+\.\d\d turn 0 box 28\.35 \d+\.\d\d 50\.00 15\.00 hundredths 2835 2835 5000 1500\n$/);
  });

  it("follows each page's turn and size on mixed.pdf", async () => {
    const places = [1, 2, 3, 4].map((page) => ({ page, left: 2835, top: 2835, width: 2000, height: 1200 }));
    const lines = (await report(fixture('mixed.pdf'), places)).trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines.map((line) => line.match(/turn (\d+)/)?.[1])).toEqual(['0', '0', '90', '180']);
    expect(lines[1]).toMatch(/layer 792\.00 612\.00/);
  });

  it('refuses a crafted list before it reads the file, and an item past its page after', async () => {
    const notAPdf = new TextEncoder().encode('not a pdf at all');
    for (const crafted of [undefined, [], 'x', [{ page: 1, left: 0, top: 0, width: 1, height: 1 }], [{ page: 1, left: 0.5, top: 0, width: 5000, height: 5000 }]]) {
      // Refused as a placement, not as an unreadable file: the file is never read.
      await expect(run(notAPdf, crafted)).rejects.toMatchObject({ name: 'PlacementRefused' });
    }
    await expect(run(fixture('text.pdf'), [{ page: 9, left: 0, top: 0, width: 5000, height: 5000 }])).rejects.toMatchObject({ name: 'PlacementRefused' });
    await expect(run(fixture('text.pdf'), [{ page: 1, left: 9_000_000, top: 0, width: 5000, height: 5000 }])).rejects.toMatchObject({ name: 'PlacementRefused' });
  });
});

describe('the harness test engine with kinds (add-placement-contents)', { timeout: 120_000 }, () => {
  const kindsEngine = harnessEngines['harness-placement-kinds']!;
  const places = [
    { page: 1, left: 2835, top: 2835, width: 7200, height: 7200 },
    { page: 2, left: 2835, top: 12000, width: 5000, height: 1500 },
  ];
  const runKinds = (file: Uint8Array, items: unknown, placed: unknown = places) => kindsEngine.run([file], { places: placed, items, passwords: [undefined] }, noProgress, tools);

  it('lists each item with its kind and the length of its words, never the words', async () => {
    const words = 'Jq5label Vx2word';
    const text = new TextDecoder().decode((await runKinds(fixture('text.pdf'), [{ kind: 'box' }, { kind: 'label', text: words }]))[0]!);
    const lines = text.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^1 page 1 layer .* hundredths 2835 2835 7200 7200 kind box$/);
    expect(lines[1]).toMatch(/^2 page 2 layer .* hundredths 2835 12000 5000 1500 kind label characters 16$/);
    for (const word of words.split(' ')) expect(text).not.toContain(word);
    expect(text).not.toContain(words);
    const paid = new TextDecoder().decode((await runKinds(fixture('text.pdf'), [{ kind: 'box' }, { kind: 'label', text: 'Paid' }]))[0]!);
    expect(paid).toMatch(/kind box\n.*kind label characters 4\n$/);
  });

  it('refuses contents that do not match before it reads the file', async () => {
    const notAPdf = new TextEncoder().encode('not a pdf at all');
    for (const crafted of [undefined, [], [{ kind: 'box' }], [{ kind: 'box' }, { kind: 'label' }], [{ kind: 'box' }, { kind: 'label', text: 'Paid' }, { kind: 'box' }], [{ kind: 'box', text: 'x' }, { kind: 'label', text: 'Paid' }], [{ kind: 'circle' }, { kind: 'box' }], [{ kind: 'box' }, { kind: 'label', text: 'a'.repeat(21) }]]) {
      await expect(runKinds(notAPdf, crafted)).rejects.toMatchObject({ name: 'PlacementRefused', message: 'The placement was refused.' });
    }
  });

  it('ignores contents on a placement with no kinds, as before', async () => {
    const text = new TextDecoder().decode((await engine.run([fixture('text.pdf')], { places: [places[1]], items: 'anything', passwords: [undefined] }, noProgress, tools))[0]!);
    expect(text).toMatch(/^1 page 2 layer .* hundredths 2835 12000 5000 1500\n$/);
  });
});

describe('the same box on every kind of page', { timeout: 120_000 }, () => {
  /** Turned pages, a crop box smaller than the paper, and a user unit of 2, each 600 by 800 before its turn. */
  const kinds = [
    '/MediaBox [0 0 600 800]',
    '/MediaBox [0 0 600 800] /Rotate 90',
    '/MediaBox [0 0 600 800] /Rotate 180',
    '/MediaBox [0 0 600 800] /Rotate 270',
    '/MediaBox [0 0 600 800] /CropBox [50 100 350 500]',
    '/MediaBox [0 0 600 800] /UserUnit 2',
  ];

  it("draws a box placed 10 mm from the left and top at 10 mm on each page as a reader shows it, within one hundredth of a point's place", async () => {
    const file = await bombs.pages(kinds.map((entries) => async (pdf) => ({ page: `${entries} /Contents ${pdf.add(bombs.stream('', ''))} 0 R` })));
    const plain = (await plainCopy(tools, file, undefined)).plain;
    const { pages } = await readPages(tools, plain);
    const place = { page: 1, left: hundredthsOf(10), top: hundredthsOf(10), width: hundredthsOf(30), height: hundredthsOf(20) };
    const drawn = await stampPages(tools, { plain }, new PackAllowance(file.length), {
      prepare: async () => undefined,
      draw(layer, area, index, _run, lib) {
        const box = placeToLayer(place, pages[index]!.place);
        expect(area.width).toBeCloseTo(pages[index]!.place.width, 6);
        layer.drawRectangle({ x: box.x, y: box.y, width: box.width, height: box.height, color: lib.rgb(0, 0, 0) });
      },
    });
    // Each page drawn by PDF.js at 288 pixels to the inch (4 pixels a point): the ink's top-left corner sits at 10 mm.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({ data: drawn });
    const doc = await task.promise;
    const expected = (10 * 72) / 25.4 * 4;
    try {
      for (let n = 1; n <= doc.numPages; n += 1) {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: 4 });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        await page.render({ canvas: canvas as never, canvasContext: context as never, viewport, background: '#ffffff' }).promise;
        const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
        let left = width;
        let top = height;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if (data[(y * width + x) * 4]! < 128) {
              left = Math.min(left, x);
              top = Math.min(top, y);
            }
          }
        }
        expect(Math.abs(left - expected), `${kinds[n - 1]}: left`).toBeLessThanOrEqual(1);
        expect(Math.abs(top - expected), `${kinds[n - 1]}: top`).toBeLessThanOrEqual(1);
      }
    } finally {
      await task.destroy();
    }
  });
});

describe('the harness test engine with item pictures (add-placement-pictures)', { timeout: 120_000 }, () => {
  const picturesEngine = harnessEngines['harness-placement-pictures']!;
  const pictureFile = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/${name === 'bomb.png' || name === 'narrow.png' ? 'item-pictures' : 'pictures'}/${name}`, import.meta.url)));
  const places = [
    { page: 1, left: 2835, top: 2835, width: 7200, height: 7200 },
    { page: 1, left: 2835, top: 12000, width: 14400, height: 10800 },
    { page: 2, left: 2835, top: 12000, width: 9000, height: 14400 },
  ];
  const items = [{ kind: 'box' }, { kind: 'photo' }, { kind: 'photo' }];
  const runPictures = (file: Uint8Array, pictures: unknown, sentItems: unknown = items) => picturesEngine.run([file], { places, items: sentItems, pictures, passwords: [undefined] }, noProgress, tools);
  const notAPdf = new TextEncoder().encode('not a pdf at all');

  it("reports each photo's picture type and shown size, never its name or bytes", async () => {
    // A JPG comment and a PNG text chunk carrying markers, so the report is checked to hold neither.
    const jpg = pictureFile('turn-6.jpg');
    const markedJpg = new Uint8Array([...jpg.subarray(0, 2), 0xff, 0xfe, 0x00, 0x12, ...new TextEncoder().encode('MARK-JPG-BYTES-1'), ...jpg.subarray(2)]);
    const png = pictureFile('small.png');
    const text = new TextDecoder().decode((await runPictures(fixture('text.pdf'), [null, markedJpg, png]))[0]!);
    const lines = text.trim().split('\n');
    expect(lines[0]).toMatch(/kind box$/);
    expect(lines[1]).toMatch(/kind photo picture jpeg 160 100$/);
    expect(lines[2]).toMatch(/kind photo picture png 300 200$/);
    expect(text).not.toContain('MARK-JPG-BYTES');
    expect(text).not.toMatch(/turn-6|small\.png|\.jpg/);
  });

  it('refuses item pictures that do not match before it reads the file', async () => {
    const wide = pictureFile('wide.jpg');
    // eslint-disable-next-line no-sparse-arrays -- a hole on purpose
    const holed = [null, , wide];
    for (const crafted of [undefined, 'x', [null, wide], [null, wide, wide, null], holed, [wide, wide, wide], [null, null, wide], [null, 'wide.jpg', wide], [null, wide, pictureFile('broken.png')], [null, wide, pictureFile('bomb.png')], Object.assign([null, wide, wide], { extra: 1 })]) {
      await expect(runPictures(notAPdf, crafted)).rejects.toMatchObject({ name: 'PictureRefused', message: 'The picture was refused.' });
    }
    // A large picture within the budget is taken.
    const text = new TextDecoder().decode((await runPictures(fixture('text.pdf'), [null, pictureFile('huge.jpg'), wide]))[0]!);
    expect(text).toMatch(/picture jpeg 16000 16000/);
  });

  it("refuses a job's pictures past the job budget before any inflate and before it reads the file", async () => {
    const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const chunk = (type: string, data: number[] | Uint8Array) => [...be32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
    const big = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...be32(25_000), ...be32(20_000), 8, 0, 0, 0, 0]), ...chunk('IDAT', fflate.zlibSync(new Uint8Array(1))), ...chunk('IEND', [])]);
    expect(pictureWork(big)! * 5).toBeGreaterThan(2 * 1024 ** 3);
    const fivePlaces = Array.from({ length: 5 }, () => places[0]!);
    let made = 0;
    class Inflate extends fflate.Inflate {
      constructor(...args: ConstructorParameters<typeof fflate.Inflate>) {
        super(...args);
        made += 1;
      }
    }
    const counted = { ...tools, fflate: async () => ({ Inflate, Deflate: fflate.Deflate }) };
    await expect(
      picturesEngine.run([notAPdf], { places: fivePlaces, items: Array.from({ length: 5 }, () => ({ kind: 'photo' })), pictures: [big, big, big, big, big], passwords: [undefined] }, noProgress, counted),
    ).rejects.toMatchObject({ name: 'PictureRefused' });
    expect(made).toBe(0);
  });

  it('reads an item picture under its kind, and calls one for no kind, a kind with no picture or an unknown kind damaged', async () => {
    const read = picturesEngine.inspectPicture!;
    expect(await read('places', pictureFile('wide.jpg'), tools, 'photo')).toMatchObject({ kind: 'ready', pixels: 3_000_000, width: 2000, height: 1500, work: 0 });
    expect(await read('places', pictureFile('bomb.png'), tools, 'photo')).toMatchObject({ kind: 'over-budget' });
    for (const kind of [undefined, 'box', 'label', 'toString']) expect(await read('places', pictureFile('wide.jpg'), tools, kind), String(kind)).toEqual({ kind: 'damaged' });
    expect(await read('other', pictureFile('wide.jpg'), tools, 'photo')).toEqual({ kind: 'damaged' });
  });
});

describe('the item-picture harness engine on every fixture (add-placement-pictures, task 6.1)', { timeout: 300_000 }, async () => {
  const { readdirSync } = await import('node:fs');
  const picturesEngine = harnessEngines['harness-placement-pictures']!;
  const fixtures = readdirSync(new URL('../fixtures/', import.meta.url)).filter((name) => name.endsWith('.pdf')).sort();
  const wide = new Uint8Array(readFileSync(new URL('../fixtures/pictures/wide.jpg', import.meta.url)));
  const place = { page: 1, left: 0, top: 0, width: 1200, height: 1200 };
  const outcome = async (file: Uint8Array, picture: Uint8Array, password?: string) => {
    try {
      const out = await picturesEngine.run([file], { places: [place, place], items: [{ kind: 'box' }, { kind: 'photo' }], pictures: [null, picture], passwords: [password] }, noProgress, tools);
      return new TextDecoder().decode(out[0]!).trim().split('\n').at(-1)!.replace(/^.* kind /, 'kind ');
    } catch (error) {
      return (error as Error).name;
    }
  };

  it('gives its report, or a clear failure, for every PDF with a box and a photo holding wide.jpg', async () => {
    const results: Record<string, string> = {};
    for (const name of fixtures) results[name] = await outcome(fixture(name), wide, name.includes('password') ? 'open-sesame' : undefined);
    // Every readable fixture reports the photo's picture; the damaged and wrong-kind files fail as the engine's reading does.
    for (const [name, said] of Object.entries(results)) expect(said, name).toMatch(/^kind photo picture jpeg 2000 1500$|^(Error|QpdfError|PlacementRefused)$/);
    expect(results['text.pdf']).toBe('kind photo picture jpeg 2000 1500');
    expect(results['password.pdf']).toBe('kind photo picture jpeg 2000 1500');
  });

  it('on mixed.pdf, takes every ready fixture picture and refuses the rest with PictureRefused', async () => {
    const folder = new URL('../fixtures/pictures/', import.meta.url);
    const results: Record<string, string> = {};
    for (const name of readdirSync(folder).sort()) results[name] = await outcome(fixture('mixed.pdf'), new Uint8Array(readFileSync(new URL(name, folder))));
    for (const name of ['bomb.png', 'narrow.png']) results[name] = await outcome(fixture('mixed.pdf'), new Uint8Array(readFileSync(new URL(`../fixtures/item-pictures/${name}`, import.meta.url))));
    expect(results['bomb.png']).toBe('PictureRefused');
    expect(results['data-bomb.png']).toBe('PictureRefused');
    expect(results['broken.png']).toBe('PictureRefused');
    expect(results['arithmetic.jpg']).toBe('PictureRefused');
    expect(results['huge.png']).toBe('kind photo picture png 16000 16000');
    expect(results['turn-6.jpg']).toBe('kind photo picture jpeg 160 100');
  });
});
