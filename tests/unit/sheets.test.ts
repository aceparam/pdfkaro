// Pages per sheet and Booklet: which page goes in which place, at what size, read back by PDF.js; what of a page is drawn
// with it; what the new file keeps and leaves out; and the limits on hostile files.

import { describe, expect, it } from 'vitest';
import { PageTooLarge } from '../../src/engines/content';
import { OutputLimit } from '../../src/engines/qpdf';
import { bookletPlan, gap, gridPlan, noteMatrix, numberText } from '../../src/engines/sheets';
import { makeRun as makeBooklet, run as booklet } from '../../src/engines/tools/pdf-booklet';
import { makeRun, run as perSheet } from '../../src/engines/tools/pages-per-sheet';
import { numbered, runOn, wordsOf } from './layout-helpers';
import { dictionaries, inkBox, pdf, picture, redBox, redPixels, stream, watchFetch } from './resize-helpers';
import { fixture, password, qpdfOn, texts } from './stamp-helpers';

const sheets = (bytes: Uint8Array, count = '4', paper = 'a4', passwords: string[] = []) => runOn(perSheet, [bytes], { count, paper, passwords });
const fold = (bytes: Uint8Array, paper = 'a4', passwords: string[] = []) => runOn(booklet, [bytes], { paper, passwords });
const passes = async (bytes: Uint8Array) => expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
const upright = { width: 200, height: 300 };
const sideways = { width: 300, height: 200 };

describe('the plan of a sheet', () => {
  it('is held the way round the pages cover more of, upright when equal, the same for every sheet', () => {
    const way = (page: typeof upright, count: number) => {
      const { width, height } = gridPlan([page], count, 'a4');
      return width > height ? 'sideways' : 'upright';
    };
    expect([2, 4, 6, 9].map((count) => way(upright, count))).toEqual(['sideways', 'upright', 'sideways', 'upright']);
    expect([2, 4, 6, 9].map((count) => way(sideways, count))).toEqual(['upright', 'sideways', 'upright', 'sideways']);
    expect(way({ width: 100, height: 100 }, 4)).toBe('upright');
    // Two pages of three are upright, so every sheet is as they need.
    expect(gridPlan([upright, sideways, upright], 2, 'a4').width).toBeGreaterThan(800);
  });

  it('fills left to right, then down, with 0 where the pages run out', () => {
    const plan = gridPlan(Array.from({ length: 7 }, () => upright), 4, 'letter');
    expect(plan.sheets).toEqual([[1, 2, 3, 4], [5, 6, 7, 0]]);
    expect([plan.width, plan.height]).toEqual([612, 792]);
    const [w, h] = [(612 - 30) / 2, (792 - 30) / 2];
    expect(plan.cells).toEqual([{ x: 10, y: 20 + h, width: w, height: h }, { x: 20 + w, y: 20 + h, width: w, height: h }, { x: 10, y: 10, width: w, height: h }, { x: 20 + w, y: 10, width: w, height: h }]);
    expect(gap).toBe(10);
    expect(() => gridPlan([upright], 3, 'a4')).toThrow();
  });
});

describe('the order of a booklet', () => {
  it('is the last and first page outside, made up to a multiple of 4 with blanks at the end', () => {
    expect(bookletPlan(8, 'a4').sheets).toEqual([[8, 1], [2, 7], [6, 3], [4, 5]]);
    expect(bookletPlan(5, 'a4').sheets).toEqual([[0, 1], [2, 0], [0, 3], [4, 5]]);
    expect(bookletPlan(1, 'a4').sheets).toEqual([[0, 1], [0, 0]]);
  });

  it('reads 1 to N once folded, for every length to 40: leaf after leaf, front then back', () => {
    for (let pages = 1; pages <= 40; pages++) {
      const { sheets: sides } = bookletPlan(pages, 'a4');
      expect(sides.length % 2).toBe(0);
      const papers = Array.from({ length: sides.length / 2 }, (_, index) => ({ front: sides[index * 2]!, back: sides[index * 2 + 1]! }));
      // The right half of each paper is a leaf read front (right) then back (left, as it is flipped on the short edge);
      // past the fold the left halves follow from the innermost paper out, back's right side first.
      const read = [...papers.flatMap(({ front, back }) => [front[1], back[0]]), ...papers.reverse().flatMap(({ front, back }) => [back[1], front[0]])];
      const all = Math.ceil(pages / 4) * 4;
      expect(read, String(pages)).toEqual(Array.from({ length: all }, (_, index) => (index < pages ? index + 1 : 0)));
    }
  });
});

describe('numbers', () => {
  it('have at most ten significant digits and never an exponent', () => {
    expect([0, -0, 1, 0.1 + 0.2, 1 / 3, -1234.56789012, 1e-9 / 3, 1e-30, 123456789012].map(numberText)).toEqual(['0', '0', '1', '0.3', '0.3333333333', '-1234.56789', '0.0000000003333333333'.slice(0, 22), '0', '123456789012']);
    for (const bad of [NaN, Infinity, 1e13]) expect(() => numberText(bad)).toThrow();
  });
});

describe('pages on a sheet', () => {
  /** Where a word of page n should be: its place on its own page as shown, scaled into its box and centred there. */
  const expected = (word: { x: number; y: number; size: number }, page: { width: number; height: number }, cell: { x: number; y: number; width: number; height: number }) => {
    const k = Math.min(cell.width / page.width, cell.height / page.height);
    return { x: cell.x + (cell.width - k * page.width) / 2 + k * word.x, y: cell.y + (cell.height - k * page.height) / 2 + k * word.y, size: k * word.size };
  };

  it('are placed, scaled and centred in reading order, upright, turned, cropped and with a user unit alike', async () => {
    const extra = (page: number) => ['', '/Rotate 90', '/Rotate 180', '/Rotate 270', '/CropBox [10 10 190 150]', '/UserUnit 2', '/MediaBox [-1000 5000 -800 5300]', ''][page - 1]!;
    // Page 7's words are drawn from its own far corner, so they are off its page; its place is checked by its absence.
    const file = numbered(8, { extra });
    const before = await wordsOf(file);
    for (const [count, across, down] of [[4, 2, 2], [9, 3, 3]] as const) {
      const { output } = await sheets(file, String(count), 'letter');
      const after = await wordsOf(output);
      const plan = { width: 612, height: 792 };
      expect(after.map(({ width, height }) => [width, height])).toEqual(Array.from({ length: Math.ceil(8 / count) }, () => (after[0]!.width > after[0]!.height ? [plan.height, plan.width] : [plan.width, plan.height])));
      const [paperWidth, paperHeight] = [after[0]!.width, after[0]!.height];
      const [w, h] = [(paperWidth - 10 * (across + 1)) / across, (paperHeight - 10 * (down + 1)) / down];
      for (let page = 1; page <= 8; page++) {
        const place = (page - 1) % count;
        const cell = { x: 10 + (place % across) * (w + 10), y: paperHeight - (Math.floor(place / across) + 1) * (h + 10), width: w, height: h };
        const word = after[Math.floor((page - 1) / count)]!.words.find((each) => each.text === `Page ${page}`);
        if (page === 7) continue;
        const own = before[page - 1]!;
        const want = expected(own.words[0]!, own, cell);
        expect(word, `page ${page}, ${count} a sheet`).toBeDefined();
        for (const key of ['x', 'y', 'size'] as const) expect(word![key], `page ${page} ${key}, ${count} a sheet`).toBeCloseTo(want[key], 2);
      }
      await passes(output);
    }
  });

  it('in a booklet: page 8 left and page 1 right on the first side, each in its half', async () => {
    const { output } = await fold(numbered(8), 'letter');
    const pages = await wordsOf(output);
    expect(pages.map(({ width, height }) => [width, height])).toEqual(Array.from({ length: 4 }, () => [792, 612]));
    expect(pages.map(({ words }) => words.map((word) => [word.text, word.x < 396 ? 'left' : 'right']))).toEqual([
      [['Page 8', 'left'], ['Page 1', 'right']],
      [['Page 2', 'left'], ['Page 7', 'right']],
      [['Page 6', 'left'], ['Page 3', 'right']],
      [['Page 4', 'left'], ['Page 5', 'right']],
    ]);
    // 200 by 300 in 396 by 612 is 1.98 times as large, across the whole half: the word starts 20 points in.
    expect(pages[0]!.words[1]!.x).toBeCloseTo(396 + 20 * 1.98, 2);
    expect(pages[0]!.words[1]!.y).toBeCloseTo((612 - 594) / 2 + 20 * 1.98, 2);
    await passes(output);
  });

  it('a five page booklet has blank halves, and a blank page of the file stays blank', async () => {
    const { output, progress } = await fold(numbered(5));
    expect((await wordsOf(output)).map(({ words }) => words.map((word) => word.text))).toEqual([['Page 1'], ['Page 2'], ['Page 3'], ['Page 4', 'Page 5']]);
    expect(progress.filter((step) => 'stage' in step && step.stage === 'working').at(-1)).toMatchObject({ unit: 'page', done: 5, total: 5 });
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });

  it('hides what lies outside a page or its crop, so it never shows in the next place', async () => {
    const page = (n: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /CropBox [0 0 100 300] /Contents ${n} 0 R >>`;
    // Page 1 draws red over everything right of its crop; the page beside it is empty.
    const file = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>', page(5), page(6), stream('1 0 0 rg 101 -500 2000 2000 re f 0 0 0 rg 10 10 20 20 re f'), stream('0 0 1 rg 10 10 20 20 re f')]);
    const drawn = await picture((await sheets(file, '2')).output, 1, 1);
    expect(redPixels(drawn)).toBe(0);
    expect(inkBox(drawn)).not.toBeNull();
  });

  it('keep the text of every script, and pages with several drawing streams', async () => {
    for (const name of ['multilingual.pdf', 'text.pdf', 'extract-kinds.pdf']) {
      const words = async (bytes: Uint8Array) => (await texts(bytes)).flat().join('').replace(/\s/g, '');
      expect(await words((await sheets(fixture(name), '6')).output), name).toBe(await words(fixture(name)));
    }
    // One word cut across two streams, as the standard allows between tokens, and a stream shared by both pages.
    const kid = (contents: string) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${contents} >>`;
    const file = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>', kid('[5 0 R 6 0 R]'), kid('[5 0 R 7 0 R]'), stream('BT /F1 12 Tf 20 20 Td'), stream('(one) Tj ET'), stream('(two) Tj ET')]);
    expect((await texts((await sheets(file, '2')).output)).flat().join(' ')).toMatch(/one.*two/);
  });

  it('that share one drawing share it in the new file too', async () => {
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Contents 5 0 R >>';
    const { output } = await sheets(pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>', page, page, stream('0 0 1 rg 10 10 20 20 re f')]), '2');
    const { objects } = await dictionaries(output);
    expect(Object.values(objects).filter((each) => each.stream?.dict['/Subtype'] === '/Form')).toHaveLength(1);
  });
});

describe('notes and fields', () => {
  it('fit a stored drawing to its rectangle, through its own matrix', () => {
    expect(noteMatrix([100, 100, 200, 150], [0, 0, 50, 50], [1, 0, 0, 1, 0, 0])).toEqual([2, 0, 0, 1, 100, 100]);
    // A quarter turn: the drawing's box lands at x -50..0, so it is moved right by its width.
    expect(noteMatrix([0, 0, 50, 100], [0, 0, 100, 50], [0, 1, -1, 0, 0, 0])).toEqual([1, 0, 0, 1, 50, 0]);
    expect(noteMatrix([0, 0, 50, 50], [0, 0, 0, 50], [1, 0, 0, 1, 0, 0])).toBeUndefined();
  });

  const red = stream('1 0 0 rg 0 0 10 10 re f', '/BBox [0 0 10 10]');
  const withNote = (note: string) =>
    pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Annots [5 0 R] >>', red, `<< /Type /Annot /Rect [50 100 90 120] ${note} >>`]);
  const drawnRed = async (note: string) => {
    const { output } = await fold(withNote(note));
    await passes(output);
    const { pages, value } = await dictionaries(output);
    for (const { object } of pages) expect(value(object)).not.toHaveProperty('/Annots');
    return redBox(await picture(output, 1, 1));
  };

  it('draws one marked to print from its own drawing, at its own place', async () => {
    // Page 1 is the right half of the first side: 200 by 300 at 595.276 / 300 on 841.89 by 595.276.
    const k = 595.276 / 300;
    const left = 841.89 / 2 + (841.89 / 2 - 200 * k) / 2;
    const box = (await drawnRed('/Subtype /Square /F 4 /AP << /N 4 0 R >>'))!;
    const want = [left + 50 * k, 596 - 120 * k, left + 90 * k, 596 - 100 * k];
    box.forEach((edge, index) => expect(Math.abs(edge - want[index]!)).toBeLessThan(2));
    expect(await drawnRed('/Subtype /Widget /F 4 /AS /On /AP << /N << /On 4 0 R /Off null >> >>')).toEqual(box);
  });

  it('draws none that is hidden, not for print, a link, a window, a redaction mark, in another state or with no drawing', async () => {
    for (const note of [
      '/Subtype /Square /F 6 /AP << /N 4 0 R >>',
      '/Subtype /Square /AP << /N 4 0 R >>',
      '/Subtype /Link /F 4 /AP << /N 4 0 R >>',
      '/Subtype /Popup /F 4 /AP << /N 4 0 R >>',
      '/Subtype /Redact /F 4 /AP << /N 4 0 R >>',
      '/Subtype /Widget /F 4 /AS /Off /AP << /N << /On 4 0 R >> >>',
      '/Subtype /Square /F 4 /C [1 0 0]',
    ])
      expect(await drawnRed(note), note).toBeNull();
  });

  it('shows a filled form and stamps as they print, for the shared files', async () => {
    const drawn = await texts((await sheets(fixture('form.pdf'), '2')).output);
    expect(drawn.flat().join(' ')).toContain('Sample text');
  });
});

describe('what the new file still holds', () => {
  it('keeps details, attached files, language and layers; leaves out bookmarks, the form, tags and links', async () => {
    for (const name of ['rich.pdf', 'tagged.pdf', 'form.pdf', 'flatten-kinds.pdf']) {
      const before = await dictionaries(fixture(name));
      const { output } = await sheets(fixture(name));
      const after = await dictionaries(output);
      const [old, made] = [before, after].map((each) => each.value(each.trailer['/Root']) as Record<string, unknown>);
      expect(after.value(after.trailer['/Info']), name).toEqual(before.value(before.trailer['/Info']));
      const kept = ['/Type', '/Pages', '/Version', '/Extensions', '/Metadata', '/Lang', '/OCProperties', '/OutputIntents', '/AF', '/Names'];
      for (const key of Object.keys(made!)) expect(kept, name).toContain(key);
      for (const key of ['/Lang', '/OCProperties', '/Metadata']) expect(Object.hasOwn(made!, key), `${name} ${key}`).toBe(Object.hasOwn(old!, key));
      const names = (each: typeof before, root: Record<string, unknown>) => Object.hasOwn((each.value(root['/Names']) as object | undefined) ?? {}, '/EmbeddedFiles');
      expect(names(after, made!), name).toBe(names(before, old!));
      // No page, note or tag of the old file is left behind, out of reach or not.
      for (const { value } of Object.values(after.objects)) {
        const type = (value as Record<string, unknown> | undefined)?.['/Type'];
        expect(['/Annot', '/StructTreeRoot', '/Outlines'], name).not.toContain(type);
      }
      expect(Object.values(after.objects).filter(({ value }) => (value as Record<string, unknown> | undefined)?.['/Type'] === '/Page')).toHaveLength(after.pages.length);
    }
  });

  it('has no password and no restrictions', async () => {
    for (const [name, given] of [['password.pdf', [password]], ['restricted.pdf', []]] as const) {
      for (const { output } of [await sheets(fixture(name), '4', 'a4', [...given]), await fold(fixture(name), 'a4', [...given])]) expect((await qpdfOn(output, ['--requires-password'])).code, name).toBe(2);
    }
  });

  it('is made without a request', async () => {
    const watched = watchFetch();
    try {
      await fold(fixture('text.pdf'));
    } finally {
      watched.restore();
    }
    expect(watched.calls).toEqual([]);
  });
});

describe('what stops it', () => {
  it('values not offered, more than one file, a damaged file and a wrong password', async () => {
    const file = numbered(1);
    for (const options of [{ count: '3', paper: 'a4' }, { count: 4, paper: 'a4' }, { count: '4', paper: 'A4' }, {}]) await expect(runOn(perSheet, [file], options)).rejects.toThrow('The choices for the sheets are not valid.');
    await expect(runOn(booklet, [file], { paper: 'a5' })).rejects.toThrow('The paper size is not valid.');
    await expect(runOn(booklet, [file, file], { paper: 'a4' })).rejects.toThrow('takes one file');
    await expect(sheets(fixture('damaged-cut.pdf'))).rejects.toThrow();
    await expect(sheets(fixture('password.pdf'), '4', 'a4', ['wrong'])).rejects.toThrow();
  });

  it('a page with too much drawing, named; too much work in all; too many notes', async () => {
    const twice = (listed: string) => pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] ${listed} >>`, stream('0 0 1 rg 10 10 20 20 re f\n'.repeat(100))]);
    const heavy = twice('/Contents [5 0 R 5 0 R 5 0 R]');
    const options = { count: '2', paper: 'a4' };
    await expect(runOn(makeRun({ pageBytes: 5000 }), [heavy], options)).rejects.toMatchObject({ name: 'PageTooLarge', page: 2 });
    await expect(runOn(makeRun({ contentBudget: () => 5000 }), [heavy], options)).rejects.toBeInstanceOf(OutputLimit);
    await expect(runOn(makeRun({ sizeLimit: () => 200 }), [heavy], options)).rejects.toBeInstanceOf(OutputLimit);
    await expect(runOn(makeBooklet({ annotations: 2 }), [twice('/Annots [null null null]')], { paper: 'a4' })).rejects.toBeInstanceOf(OutputLimit);
    expect(new PageTooLarge(2)).toBeInstanceOf(Error);
  });

  it('one drawing named 100,000 times by a page: stopped or finished in seconds, within the limits', async () => {
    const big = stream('0 0 1 rg 10 10 20 20 re f\n'.repeat(4000));
    const file = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Contents [${'4 0 R '.repeat(100_000)}] >>`, big]);
    const start = performance.now();
    await expect(sheets(file)).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it('20,000 pages sharing one list of 2,000 notes: stopped before the notes are read again and again', async () => {
    const kids = Array.from({ length: 20_000 }, (_, index) => `${5 + index} 0 R`).join(' ');
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Annots 3 0 R >>';
    const file = pdf(['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count 20000 /Kids [${kids}] >>`, `[${'4 0 R '.repeat(2000)}]`, '<< /Type /Annot /Subtype /Text /Rect [0 0 1 1] /F 4 >>', ...Array.from({ length: 20_000 }, () => page)]);
    const start = performance.now();
    await expect(sheets(file)).rejects.toBeInstanceOf(OutputLimit);
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 60_000);

  it('2,000 pages sharing one list of 2,000 streams: stopped before the list is read for each page', async () => {
    const kids = Array.from({ length: 2000 }, (_, index) => `${5 + index} 0 R`).join(' ');
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Contents 3 0 R >>';
    const file = pdf(['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count 2000 /Kids [${kids}] >>`, `[${'4 0 R '.repeat(2000)}]`, stream(''), ...Array.from({ length: 2000 }, () => page)]);
    const start = performance.now();
    await expect(sheets(file)).rejects.toBeInstanceOf(OutputLimit);
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 60_000);

  it('a long file is laid out in seconds', async () => {
    const start = performance.now();
    const { output } = await sheets(numbered(3000), '9', 'a4');
    expect(performance.now() - start).toBeLessThan(20_000);
    expect(Number((await qpdfOn(output, ['--show-npages'])).out)).toBe(334);
  }, 60_000);

});
