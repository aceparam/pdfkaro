// Ordinary files stay inside PDF.js's bounds (add-thumbnail-cap, design decision 5 and task 3.4; the upgrade procedure
// in scripts/pdfjs-guard.mjs, step 4): every file of the shared test set is drawn, measured and read with PDF.js's
// worker guarded with the default bounds and with PDF.js's own worker, each in its own copy of PDF.js, and every result
// is the same, failures included. No drawing sends the guard's signal. Thumbnails, Crop PDF's measuring and PDF to text
// cover every page; PDF to JPG and PNG's drawing, the costliest, covers the first `drawnPages` pages of each file.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { maxImagePixels, openDocument, type OpenDocument } from '../../src/engines/thumbnail';
import { jpegQuality, pictureScale } from '../../src/engines/tools/pdf-to-images';
import type { EngineTools } from '../../src/engines/types';
import { toolsWith } from './guarded-pdfjs';
import { onePage, pageDrawing } from './pdfjs-bombs';
import { box, fixture } from './thumbnail-helpers';

const fixtures = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf'));
const passwordOf = (name: string) => (name === 'password.pdf' || name === 'compress-password.pdf' ? 'open-sesame' : undefined);
const drawnPages = 12;

type Signals = { limited: number };

/** `given` with its copy of PDF.js counting the guard's signals, which the drawing step answers and never shows. */
async function counting(given: EngineTools, signals: Signals): Promise<EngineTools> {
  type Factory = new () => { fetch(asked: { kind: string; filename: string }): Promise<Uint8Array> };
  const pdfjs = (await given.pdfjs!()) as { getDocument(options: { BinaryDataFactory: Factory }): unknown };
  const counted = {
    ...pdfjs,
    getDocument(options: { BinaryDataFactory: Factory }) {
      const Given = options.BinaryDataFactory;
      class Counted extends Given {
        override fetch(asked: { kind: string; filename: string }) {
          if (asked.kind === 'pdfkaroLimit') signals.limited++;
          return super.fetch(asked);
        }
      }
      return pdfjs.getDocument({ ...options, BinaryDataFactory: Counted });
    },
  };
  return { ...given, pdfjs: async () => counted };
}

const outcome = (error: unknown) => ({ failed: error instanceof Error ? error.name : String(error) });
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/** Everything the four callers get from `file`, page by page, or how opening failed. */
async function everything(file: Uint8Array, password: string | undefined, given: EngineTools): Promise<unknown> {
  let doc: OpenDocument;
  try {
    doc = await openDocument(file.slice(), password, given);
  } catch (error) {
    return { opening: outcome(error) };
  }
  const pages: unknown[] = [];
  try {
    for (let page = 1; page <= doc.pages; page++) {
      const result: Record<string, unknown> = {};
      result.render = await doc.render(page, box).then(hex, outcome);
      if (page <= drawnPages) {
        for (const format of ['jpg', 'png'] as const) {
          result[format] = await doc.draw(page, { scale: pictureScale, maxPixels: maxImagePixels, format, quality: jpegQuality }).then((drawn) => hex(drawn.bytes), outcome);
        }
      }
      const measured = await doc.measure(page);
      result.measure = 'error' in measured && measured.error !== undefined ? { ...measured, error: outcome(measured.error) } : measured;
      const pieces: unknown[] = [];
      result.text = await doc.text(page, (got) => pieces.push(...got)).then((read) => ({ read, pieces }), outcome);
      pages.push(result);
    }
  } finally {
    await doc.close();
  }
  return { pages };
}

describe("every fixture with PDF.js's worker guarded and as PDF.js ships it", () => {
  it("counts the guard's signal when a bound is passed (so its absence below means something)", async () => {
    const signals: Signals = { limited: 0 };
    const given = await counting(await toolsWith({ unpacked: 1000 }), signals);
    const doc = await openDocument(await onePage(pageDrawing(100_000)), undefined, given);
    try {
      await expect(doc.render(1, box)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
    } finally {
      await doc.close();
    }
    expect(signals.limited).toBe(1);
  }, 60000);

  it.each(fixtures)('%s: the same thumbnails, pictures, measures and text, with no signal', async (name) => {
    const signals: Signals = { limited: 0 };
    const guarded = await counting(await toolsWith({}), signals);
    const own = await toolsWith(null);
    const file = fixture(name);
    const withGuard = await everything(file, passwordOf(name), guarded);
    const withoutGuard = await everything(file, passwordOf(name), own);
    expect(withGuard).toEqual(withoutGuard);
    expect(signals.limited).toBe(0);
  }, 600000);
});
