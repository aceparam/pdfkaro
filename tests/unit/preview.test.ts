// The larger page preview (add-page-placement, design decision 5): a page's size as shown, read without drawing, and
// the page drawn at the preview's size by the same bounded drawing step as thumbnails, with its own canvas budget.

import { describe, expect, it } from 'vitest';
import { measurePixels, openDocument, previewPixels } from '../../src/engines/thumbnail';
import { previewLimits } from '../../src/workers/messages';
import * as bombs from './pdfjs-bombs';
import { fixture, look, tools } from './thumbnail-helpers';

/** One page with these page-dictionary entries and a black square in its lower-left corner of its own box. */
const page = (entries: string) =>
  bombs.onePage(async (pdf) => ({ page: `${entries} /Contents ${pdf.add(bombs.stream('', '0 0 0 rg 0 0 50 50 re f'))} 0 R` }));

describe("a page's size as shown", () => {
  it('follows the turn, the crop box and the user unit, as PDF.js shows the page', async () => {
    const doc = await openDocument(fixture('mixed.pdf'), undefined, tools);
    try {
      const sizes = [];
      for (let n = 1; n <= doc.pages; n += 1) sizes.push(await doc.size(n));
      // A4, Letter on its side, A5 turned a quarter, A4 upside down.
      expect(sizes.map((s) => [Math.round(s.width), Math.round(s.height)])).toEqual([
        [595, 842],
        [792, 612],
        [595, 420],
        [595, 842],
      ]);
    } finally {
      await doc.close();
    }
    for (const [entries, width, height] of [
      ['/MediaBox [0 0 600 800] /Rotate 90', 800, 600],
      ['/MediaBox [0 0 600 800] /Rotate 180', 600, 800],
      ['/MediaBox [0 0 600 800] /Rotate 270', 800, 600],
      ['/MediaBox [0 0 600 800] /CropBox [50 100 350 500]', 300, 400],
      ['/MediaBox [0 0 600 800] /UserUnit 2', 1200, 1600],
      ['/MediaBox [0 0 600 800] /CropBox [50 100 350 500] /Rotate 90 /UserUnit 2', 800, 600],
    ] as const) {
      const one = await openDocument(await page(entries), undefined, tools);
      try {
        const size = await one.size(1);
        expect([size.width, size.height], entries).toEqual([width, height]);
      } finally {
        await one.close();
      }
    }
  });

  it('is still given for a page whose drawing passes the thumbnail cap', async () => {
    const doc = await openDocument(await bombs.onePage(bombs.pageDrawing(300 * 1024 * 1024)), undefined, tools);
    try {
      expect(await doc.size(1)).toEqual({ width: 600, height: 800 });
      await expect(doc.preview(1, { width: 600, height: 800 })).rejects.toThrow();
      // Asked again after the refused drawing, the size is the one read before it.
      expect(await doc.size(1)).toEqual({ width: 600, height: 800 });
    } finally {
      await doc.close();
    }
  }, 60_000);

  it('refuses a page that does not exist', async () => {
    const doc = await openDocument(fixture('text.pdf'), undefined, tools);
    try {
      await expect(doc.size(0)).rejects.toThrow();
      await expect(doc.size(doc.pages + 1)).rejects.toThrow();
    } finally {
      await doc.close();
    }
  });
});

describe('the preview drawing', () => {
  it('draws the page to fit the box, turned as a reader turns it', async () => {
    const doc = await openDocument(fixture('mixed.pdf'), undefined, tools);
    try {
      const upright = await look(await doc.preview(1, { width: 984, height: 1392 }));
      expect([upright.width, upright.height]).toEqual([984, 1392]);
      const side = await look(await doc.preview(2, { width: 984, height: 1392 }));
      expect(side.width).toBe(984);
      expect(side.height).toBe(Math.round((984 * 612) / 792));
    } finally {
      await doc.close();
    }
  });

  it('has the same pixel cap the worker checks, the same as measuring a page', () => {
    expect(previewPixels).toBe(previewLimits.pixels);
    expect(previewPixels).toBe(measurePixels);
  });

  it('holds PDF.js scratch canvases to four times its own pixels, not four times 16 million', async () => {
    // Six nested transparency groups, each a canvas the size of the drawing: 1 + 6 = 7 drawings' worth of canvases.
    const file = await bombs.onePage(async (pdf) => {
      let inner = pdf.add(bombs.stream('/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Group << /S /Transparency /I true /K true >>', '0 0 1 rg 0 0 600 800 re f'));
      for (let level = 0; level < 5; level += 1) {
        inner = pdf.add(
          bombs.stream(`/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Group << /S /Transparency /I true /K true >> /Resources << /XObject << /G ${inner} 0 R >> >>`, '/G Do'),
        );
      }
      return { page: `/MediaBox [0 0 600 800] /Resources << /XObject << /G ${inner} 0 R >> >> /Contents ${pdf.add(bombs.stream('', '/G Do'))} 0 R` };
    });
    const doc = await openDocument(file.slice(), undefined, tools);
    try {
      // At a 2,000-pixel-wide box the page is 3.6 million pixels: seven of those are past 4 × 4 million.
      await expect(doc.preview(1, { width: 1732, height: 2309 })).rejects.toThrow();
    } finally {
      await doc.close();
    }
    // At a smaller box the same seven canvases fit the budget, so the refusal above is the budget's.
    const small = await openDocument(file.slice(), undefined, tools);
    try {
      expect((await look(await small.preview(1, { width: 600, height: 800 }))).width).toBe(600);
    } finally {
      await small.close();
    }
    // The same page converted (draw, 16 million pixels a picture, four times that for its canvases) is drawn.
    const again = await openDocument(file.slice(), undefined, tools);
    try {
      const drawn = await again.draw(1, { scale: 1732 / 600, maxPixels: 16 * 1024 * 1024, format: 'png' });
      expect(drawn.width).toBe(1732);
    } finally {
      await again.close();
    }
  }, 60_000);
});

describe('the preview and the engine agree on every fixture', { timeout: 300_000 }, async () => {
  const { readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { plainCopy } = await import('../../src/engines/plain');
  const { readPages } = await import('../../src/engines/pages');
  const { layerHundredths } = await import('../../src/widget/option-values');
  const stamp = await import('./stamp-helpers');
  const passwords: Record<string, string> = { 'password.pdf': 'open-sesame', 'compress-password.pdf': 'open-sesame' };
  const names = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf'));
  /** Each fixture's outcome, written to the console for the pull request. */
  const outcomes: string[] = [];

  for (const name of names) {
    it(`${name}: each page's size as PDF.js shows it is the size the engines read, within one hundredth`, async () => {
      const bytes = fixture(name);
      const password = passwords[name];
      let read: Awaited<ReturnType<typeof readPages>> | undefined;
      try {
        read = await readPages(stamp.tools, (await plainCopy(stamp.tools, bytes.slice(), password)).plain);
      } catch {
        read = undefined;
      }
      let doc: Awaited<ReturnType<typeof openDocument>> | undefined;
      try {
        doc = await openDocument(bytes.slice(), password, tools);
      } catch {
        doc = undefined;
      }
      try {
        if (!read || !doc) {
          outcomes.push(`${name}: no size (${!read ? 'qpdf' : ''}${!read && !doc ? ' and ' : ''}${!doc ? 'PDF.js' : ''} could not read it)`);
          return;
        }
        expect(doc.pages).toBe(read.pages.length);
        let worst = 0;
        for (let n = 1; n <= doc.pages; n += 1) {
          const shown = await doc.size(n);
          const place = read.pages[n - 1]!.place;
          worst = Math.max(worst, Math.abs(layerHundredths(shown.width) - layerHundredths(place.width)), Math.abs(layerHundredths(shown.height) - layerHundredths(place.height)));
        }
        expect(worst, name).toBeLessThanOrEqual(1);
        // Page 1 drawn at a phone's preview size, or answered with no picture, never thrown past the drawing step.
        const drawn = await doc.preview(1, { width: 984, height: 1392 }).then(
          () => 'drawn',
          () => 'no picture',
        );
        outcomes.push(`${name}: ${doc.pages} pages agree (largest difference ${worst} hundredths); page 1 ${drawn}`);
      } finally {
        await doc?.close();
      }
    });
  }

  it('a slow page of many full-page fills is drawn or refused at preview size, never hangs', async () => {
    const fills = '0 0 1 rg 0 0 600 800 re f 1 0 0 rg 0 0 600 800 re f\n';
    const file = await bombs.onePage(async (pdf) => ({ page: `/MediaBox [0 0 600 800] /Contents ${pdf.add(await bombs.flateStream('', bombs.repeatCount(fills, 2_000)))} 0 R` }));
    const doc = await openDocument(file, undefined, tools);
    const started = performance.now();
    try {
      const outcome = await doc.preview(1, { width: 1500, height: 2000 }).then(
        () => 'drawn',
        () => 'refused',
      );
      outcomes.push(`many-fill page (4,000 full-page fills): ${outcome} in ${Math.round(performance.now() - started)} ms at 1500 by 2000`);
    } finally {
      await doc.close();
    }
    console.log(outcomes.join('\n'));
  });
});
