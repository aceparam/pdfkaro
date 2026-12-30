// Header and footer and Bates numbering: where a line goes, how the numbers count, what is refused before any work,
// and real runs with the qpdf and pdf-lib the browser gets, read back and drawn by PDF.js.

import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { capHeight, drawnWidth, edgePlace, fullHeight, type EdgeLine } from '../../src/engines/edge-text';
import * as bates from '../../src/engines/tools/bates-numbering';
import * as headerFooter from '../../src/engines/tools/header-footer';
import type { EngineTools } from '../../src/engines/types';
import { failureKind } from '../../src/workers/worker-core';
import { boxes, made, runOne } from './details-helpers';
import { allTools } from './engine-loads-helpers';
import { changed, fixture, jsonOf, open, pageStreams, password, pictures, storedPlaces, streamText, texts } from './stamp-helpers';

const { batesNumber } = bates;
const both = { where: 'both', header: 'Élan & Co.', headerPlace: 'left', footer: 'Page foot AVAVAVAV', footerPlace: 'right' };
/** Each page's text items that are not blank: PDF.js gives this layer's lines last. */
const lastTwo = (page: string[]) => page.slice(-2);

describe('where a line goes', async () => {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const widthOf = (text: string, size: number) => drawnWidth(font, text, size);
  const sizes = [[595.28, 841.89], [841.89, 595.28], [297.64, 419.53], [2383.94, 3370.39], [32, 8], [10, 2000], [2000, 10]] as const;

  it('is inside the margins on every page size, for a short and a long line, at the side and edge asked for', () => {
    for (const [width, height] of sizes)
      for (const text of ['A', 'W'.repeat(100)])
        for (const edge of ['top', 'bottom'] as const)
          for (const side of ['left', 'centre', 'right'] as const) {
            const label = `${width}×${height} ${text.length} ${edge} ${side}`;
            const { x, y, size } = edgePlace({ width, height }, { text, edge, side }, widthOf);
            const margin = Math.min(width, height) / 20;
            const run = widthOf(text, size);
            expect(size, label).toBeGreaterThan(0);
            expect(x, label).toBeGreaterThanOrEqual(margin - 1e-6);
            expect(x + run, label).toBeLessThanOrEqual(width - margin + 1e-6);
            if (side === 'left') expect(x, label).toBeCloseTo(margin, 6);
            if (side === 'right') expect(x + run, label).toBeCloseTo(width - margin, 6);
            if (side === 'centre') expect(x + run / 2, label).toBeCloseTo(width / 2, 6);
            if (edge === 'bottom') expect(y, label).toBeCloseTo(margin, 6);
            else expect(y + capHeight * size, label).toBeCloseTo(height - margin, 6);
            expect(size * fullHeight, label).toBeLessThanOrEqual(height - 2 * margin + 1e-6);
          }
  });

  it('is measured as it is drawn, without the closer pairs pdf-lib counts', () => {
    expect(drawnWidth(font, 'AVAVAV', 1000)).toBeCloseTo(6 * 667, 0);
    expect(font.widthOfTextAtSize('AVAVAV', 1000)).toBeLessThan(6 * 667 - 100);
  });

  it('is about 10 points on A4, never under 8 for want of a large page, at most 72', () => {
    const size = (width: number, height: number) => edgePlace({ width, height }, { text: 'A', edge: 'top', side: 'left' } satisfies EdgeLine, widthOf).size;
    expect(size(595.28, 841.89)).toBeCloseTo(9.92, 2);
    expect(size(300, 400)).toBe(8);
    expect(size(9000, 9000)).toBe(72);
  });
});

describe('the count', () => {
  it('goes up from the last digits, keeps their width, and grows past it', () => {
    expect([0, 1, 877].map((index) => batesNumber('ABC000123', index))).toEqual(['ABC000123', 'ABC000124', 'ABC001000']);
    expect(batesNumber('ABC999', 1)).toBe('ABC1000');
    expect(batesNumber('CASE-7-0001', 1)).toBe('CASE-7-0002');
    expect(batesNumber('7', 3)).toBe('10');
    // More digits than an ordinary number holds exactly.
    expect(batesNumber('9'.repeat(40), 1)).toBe(`1${'0'.repeat(40)}`);
    expect(batesNumber(`A${'1'.repeat(30)}`, 1)).toBe(`A${'1'.repeat(29)}2`);
  });
});

describe('what is sent', { timeout: 60_000 }, () => {
  it('is refused before any work when it is not what the page can send, and never said', async () => {
    let asked = 0;
    const watched: EngineTools = { ...allTools, qpdf: async () => (asked++, allTools.qpdf!()) };
    const file = fixture('text.pdf');
    const refused = async (engine: typeof bates | typeof headerFooter, options: object) =>
      (engine.run as typeof headerFooter.run)([file], options, () => {}, watched).then(() => null, (error: unknown) => error as Error);
    for (const first of [undefined, '', 'ABC', 'ABC1x', '1 a', 'मसौदा1', '1'.repeat(41), 5, '١٢٣', 'A\u202E1']) {
      const error = await refused(bates, { first, position: 'top-left' });
      expect(failureKind(error), String(first)).toBe('text-refused');
      if (typeof first === 'string' && first) expect(error!.message).not.toContain(first);
    }
    expect(await refused(bates, { first: 'A1', position: 'middle' })).toBeInstanceOf(Error);
    for (const options of [{ ...both, header: '' }, { ...both, footer: 'x'.repeat(101) }, { ...both, footer: 'Łódź' }]) expect(failureKind(await refused(headerFooter, options))).toBe('text-refused');
    for (const options of [{}, { ...both, where: 'side' }, { ...both, footerPlace: 'top' }, { ...both, headerPlace: undefined }]) expect(await refused(headerFooter, options)).toBeInstanceOf(Error);
    expect(asked).toBe(0);
  });

  it('for one part is only that part: a text left over from the other is never drawn', async () => {
    for (const [where, kept, left] of [['header', both.header, both.footer], ['footer', both.footer, both.header]] as const) {
      const { output } = await runOne(headerFooter, fixture('text.pdf'), { ...both, where });
      for (const page of await texts(output)) {
        expect(page.at(-1)).toBe(kept);
        expect(page).not.toContain(left);
      }
    }
  });
});

describe('the new file', { timeout: 120_000 }, () => {
  it('has the lines on every page, upright at the edge and side as the page is shown, its own content unchanged', async () => {
    const input = fixture('mixed.pdf');
    const { output, progress } = await runOne(headerFooter, input, both);
    for (const page of await texts(output)) expect(lastTwo(page)).toEqual([both.header, both.footer]);
    const doc = await open(output);
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const items = ((await page.getTextContent()).items as { str: string; transform: number[]; width: number }[]).filter((item) => item.str.trim() !== '').slice(-2);
      const margin = Math.min(viewport.width, viewport.height) / 20;
      const [header, footer] = items.map((item) => {
        const [a, b, , , e, f] = item.transform as [number, number, number, number, number, number];
        const along = Math.hypot(a, b);
        const from = viewport.convertToViewportPoint(e, f) as [number, number];
        const to = viewport.convertToViewportPoint(e + (a / along) * item.width, f + (b / along) * item.width) as [number, number];
        return { from, to };
      }) as unknown as [{ from: number[]; to: number[] }, { from: number[]; to: number[] }];
      expect(header.to[1], `page ${number}`).toBeCloseTo(header.from[1]!, 1);
      expect(header.to[0]!, `page ${number}`).toBeGreaterThan(header.from[0]!);
      expect(Math.abs(header.from[0]! - margin), `page ${number}`).toBeLessThan(0.5);
      expect(Math.abs(viewport.width - margin - footer.to[0]!), `page ${number}`).toBeLessThan(0.5);
      expect(header.from[1]!, `page ${number}`).toBeLessThan(viewport.height / 2);
      expect(Math.abs(viewport.height - margin - footer.from[1]!), `page ${number}`).toBeLessThan(0.5);
    }
    await doc.loadingTask.destroy();
    expect(await storedPlaces(output)).toEqual(await storedPlaces(input));
    const before = await pageStreams(input);
    (await pageStreams(output)).forEach((streams, index) => expect(streams.slice(1, -2)).toEqual(before[index]));
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
    expect(JSON.stringify(progress)).not.toContain('Co.');
  });

  it('marks each line as a header or a footer, in Helvetica that is not put inside the file', async () => {
    const { objects } = await jsonOf((await runOne(headerFooter, fixture('text.pdf'), both)).output);
    const forms = Object.entries(objects).filter(([, entry]) => entry.stream?.dict['/Subtype'] === '/Form');
    for (const [id] of forms) expect(streamText(objects, id.replace(/^obj:/, '')).replace(/\s+/g, ' ')).toMatch(/^\/Artifact << \/Type \/Pagination \/Subtype \/Header >> BDC .* EMC \/Artifact << \/Type \/Pagination \/Subtype \/Footer >> BDC .* EMC $/);
    expect(forms.length).toBeGreaterThan(0);
  });

  it('is black, and nothing else on the page changes', async () => {
    const input = await made(1);
    const { output } = await runOne(bates, input, { first: 'XX0001', position: 'top-right' });
    const box = changed((await pictures(input))[0]!, (await pictures(output))[0]!);
    expect(box.left).toBeGreaterThan(0.75);
    expect(box.bottom).toBeLessThan(0.1);
    expect(box.n).toBeGreaterThan(20);
  });

  it('counts on every page of a long file and of the multilingual one, and takes a protected one', async () => {
    const long = await texts((await runOne(bates, fixture('pages-500.pdf'), { first: 'ABC000998', position: 'bottom-left' })).output);
    expect(long.map((page) => page.at(-1))).toEqual(Array.from({ length: 500 }, (_, index) => `ABC${String(998 + index).padStart(6, '0')}`));
    const input = fixture('multilingual.pdf');
    const pages = await texts((await runOne(bates, input, { first: 'M1', position: 'bottom-centre' })).output);
    expect(pages.map((page) => page.slice(0, -1))).toEqual(await texts(input));
    const opened = await texts((await runOne(bates, fixture('password.pdf'), { first: '9', position: 'bottom-centre', passwords: [password] })).output);
    expect(opened[0]!.at(-1)).toBe('9');
  });

  it('is not made from a damaged file or one without its password', async () => {
    for (const engine of [bates, headerFooter]) {
      expect((await boxes(engine as never, fixture('damaged-cut.pdf'))).outcome.kind).toBe('damaged');
      expect((await boxes(engine as never, fixture('password.pdf'))).outcome.kind).toBe('needs-password');
    }
    await expect(runOne(bates, fixture('password.pdf'), { first: '1', position: 'top-left' })).rejects.toThrow();
  });
});
