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
import { fixture, tools } from './stamp-helpers';

const engine = harnessEngines['harness-placement']!;
const noProgress = () => {};
const run = (file: Uint8Array, places: unknown) => engine.run([file], { places, passwords: [undefined] }, noProgress, tools);
const report = async (file: Uint8Array, places: unknown) => new TextDecoder().decode((await run(file, places))[0]!);

describe('the harness test engine', { timeout: 120_000 }, () => {
  it('has one engine per harness tool, loading qpdf only', () => {
    expect(Object.keys(harnessEngines).sort()).toEqual(harnessTools.map((tool) => tool.id).sort());
    for (const each of Object.values(harnessEngines)) expect(each.loads).toEqual({ read: ['qpdf'], job: ['qpdf'] });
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
    const drawn = await stampPages(tools, { plain }, {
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
