// The page-tree check in jobs (fix-page-tree-counts, tasks 5.1 and 5.2): the page reading every page tool shares
// refuses a plain copy whose tree fails; Crop PDF, PDF to JPG and PNG and PDF to text stop when PDF.js counts or finds
// another page than the walk; and the two that load qpdf in their job let it go before PDF.js opens the file.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PdfjsModule } from '../../src/engines/thumbnail';
import { run as addNumbers } from '../../src/engines/tools/add-page-numbers';
import { run as crop } from '../../src/engines/tools/crop-pdf';
import { run as edit } from '../../src/engines/tools/edit-pdf';
import { run as ocr } from '../../src/engines/tools/ocr-pdf';
import { run as toImages } from '../../src/engines/tools/pdf-to-images';
import { run as toText } from '../../src/engines/tools/pdf-to-text';
import type { Engine, EngineTools } from '../../src/engines/types';
import { ocrFromDisk } from './ocr-helpers';
import { tools as stampTools } from './stamp-helpers';
import { tools } from './thumbnail-helpers';

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));
const allTools: EngineTools = { ...tools, ...stampTools, qpdf: tools.qpdf! };
const lies = () => fixture('page-tree-lies.pdf');

describe('the shared page reading on a lying plain copy (task 5.1)', { timeout: 120_000 }, () => {
  it('stops Edit PDF, Add page numbers and Crop PDF given page-tree-lies.pdf straight, before anything is drawn', async () => {
    const rectangle = { places: [{ page: 2, left: 1000, top: 1000, width: 5000, height: 3000 }], items: [{ kind: 'rectangle' }], passwords: [undefined] };
    await expect((edit as Engine<Record<string, unknown>>)([lies()], rectangle, () => {}, allTools)).rejects.toThrow('The pages could not be read.');
    await expect((addNumbers as Engine<Record<string, unknown>>)([lies()], { position: 'bottom-centre', passwords: [undefined] }, () => {}, allTools)).rejects.toThrow('The pages could not be read.');
    let opened = 0;
    const counting: EngineTools = { ...allTools, pdfjs: async () => (opened++, allTools.pdfjs!()) };
    await expect((crop as Engine<Record<string, unknown>>)([lies()], { passwords: [undefined] }, () => {}, counting)).rejects.toThrow('The pages could not be read.');
    expect(opened).toBe(0);
  });
});

/** The real PDF.js, with one page found as another object, or another page count. */
async function lyingPdfjs({ swap, count }: { swap?: number; count?: number }): Promise<PdfjsModule> {
  const real = (await tools.pdfjs!()) as PdfjsModule;
  return {
    ...real,
    getDocument(options) {
      const task = real.getDocument(options);
      return {
        destroy: () => task.destroy(),
        promise: task.promise.then((doc) => ({
          ...doc,
          numPages: count ?? doc.numPages,
          getData: doc.getData?.bind(doc),
          cleanup: doc.cleanup?.bind(doc),
          getOptionalContentConfig: doc.getOptionalContentConfig?.bind(doc),
          getPage: async (number: number) => {
            const page = await doc.getPage(number);
            const ref = number === swap ? { num: 9999, gen: 0 } : page.ref;
            return Object.assign(Object.create(Object.getPrototypeOf(page) as object) as object, page, { ref }) as typeof page;
          },
        })),
      };
    },
  } as PdfjsModule;
}

describe('jobs that draw with PDF.js compare its pages with the walk (task 5.2)', { timeout: 120_000 }, () => {
  it('Crop PDF stops when PDF.js finds another page object than the page reading', async () => {
    const given: EngineTools = { ...allTools, pdfjs: async () => lyingPdfjs({ swap: 2 }) };
    await expect((crop as Engine<Record<string, unknown>>)([fixture('text.pdf')], { passwords: [undefined] }, () => {}, given)).rejects.toThrow('The pages could not be read.');
  });

  it('OCR stops when PDF.js counts other pages, or finds another page object (add-ocr)', async () => {
    for (const lie of [{ count: 2 }, { swap: 2 }]) {
      const given: EngineTools = { ...allTools, ocr: async () => ocrFromDisk(), pdfjs: async () => lyingPdfjs(lie) };
      await expect((ocr as Engine<Record<string, unknown>>)([fixture('text.pdf')], { language: 'english', passwords: [undefined] }, () => {}, given), JSON.stringify(lie)).rejects.toThrow('The pages could not be read.');
    }
  });

  it.each([
    ['PDF to JPG and PNG', toImages as Engine<Record<string, unknown>>, { format: 'png' }],
    ['PDF to text', toText as Engine<Record<string, unknown>>, {}],
  ] as const)('%s stops when PDF.js counts other pages, or finds another page object, and gives no file', async (_name, engine, options) => {
    for (const lie of [{ count: 2 }, { count: 4 }, { swap: 1 }, { swap: 3 }]) {
      const given: EngineTools = { ...allTools, pdfjs: async () => lyingPdfjs(lie) };
      await expect(engine([fixture('text.pdf')], { ...options, passwords: [undefined] }, () => {}, given), JSON.stringify(lie)).rejects.toThrow('The pages could not be read.');
    }
    // Unchanged, it works.
    expect(await engine([fixture('text.pdf')], { ...options, passwords: [undefined] }, () => {}, allTools)).not.toHaveLength(0);
  });

  it.each([
    ['PDF to JPG and PNG', toImages as Engine<Record<string, unknown>>, { format: 'png' }],
    ['PDF to text', toText as Engine<Record<string, unknown>>, {}],
  ] as const)('%s lists and walks with qpdf, and is done with it, before PDF.js opens the file; a lying tree never reaches PDF.js', async (_name, engine, options) => {
    const events: string[] = [];
    const given: EngineTools = {
      ...allTools,
      qpdf: async () => {
        const qpdf = (await allTools.qpdf!()) as { call(args: string[], options?: { growth?: number }): unknown };
        events.push('qpdf made');
        const call = qpdf.call.bind(qpdf);
        qpdf.call = (args: string[], options?: Parameters<typeof call>[1]) => (events.push('qpdf call'), options === undefined ? call(args) : call(args, options));
        return qpdf;
      },
      pdfjs: async () => {
        const real = (await allTools.pdfjs!()) as PdfjsModule;
        return { ...real, getDocument: (o: Record<string, unknown>) => (events.push('PDF.js opened'), real.getDocument(o)) } as PdfjsModule;
      },
    };
    await engine([fixture('text.pdf')], { ...options, passwords: [undefined] }, () => {}, given);
    expect(events.filter((event) => event === 'qpdf made')).toHaveLength(1);
    const opened = events.indexOf('PDF.js opened');
    expect(opened).toBeGreaterThan(0);
    expect(events.slice(opened)).not.toContain('qpdf call');
    events.length = 0;
    await expect(engine([lies()], { ...options, passwords: [undefined] }, () => {}, given)).rejects.toThrow('The pages could not be read.');
    expect(events).not.toContain('PDF.js opened');
  });
});
