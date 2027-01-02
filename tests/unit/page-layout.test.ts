// Putting a page's parts in order (src/engines/page-layout.ts): what becomes a paragraph, a list, a table or a column, and
// that a crafted page cannot make it slow.
import { describe, expect, it } from 'vitest';
import { layoutOf, textOf, type Item } from '../../src/engines/page-layout';
import type { Parts, Word } from '../../src/engines/page-parts';

const word = (text: string, x: number, y: number, more: Partial<Word> = {}): Word => ({
  text, x, y, width: text.length * 5, size: 10, font: 'Arial', family: 'sans', bold: false, italic: false, colour: '000000', behind: undefined, bar: false, unseen: false, covered: false, turn: 0, spaced: true, rtl: false, underline: false, strike: false, note: false, ...more,
});
const page = (more: Partial<Parts>): Parts => ({ width: 600, height: 800, words: [], rules: [], fills: [], pictures: [], drawings: [], cuts: false, ...more });
/** Words on a line, each straight after the one before. */
const line = (text: string, x: number, y: number, more: Partial<Word> = {}): Word[] => {
  let at = x;
  return text.split(' ').map((each) => {
    const made = word(each, at, y, more);
    at += made.width + 3;
    return made;
  });
};
const paragraphs = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'paragraph' ? [textOf(item)] : []));
const tables = (items: readonly Item[]) => items.flatMap((item) => (item.kind === 'table' ? [item] : []));

describe('putting a page in order', () => {
  it('joins the lines of one paragraph and keeps the next apart', () => {
    const long = 'these words fill the whole line of the page from one edge to the other edge of it';
    const found = paragraphs(layoutOf(page({ words: [...line(long, 50, 100), ...line(long, 50, 112), ...line('and end here', 50, 124), ...line('Another one', 50, 160)] })).items);
    expect(found).toEqual([`${long} ${long} and end here`, 'Another one']);
  });

  it('reads the left of two columns before the right', () => {
    const words = Array.from({ length: 12 }, (_, row) => [...line('left side words that fill the column', 50, 100 + row * 12), ...line('right side words that fill it too', 320, 100 + row * 12)]).flat();
    const found = paragraphs(layoutOf(page({ words })).items).join(' ');
    expect(found.lastIndexOf('left')).toBeLessThan(found.indexOf('right'));
  });

  it('makes a table of ruled lines, a cell over two columns as one', () => {
    const across = [100, 120, 140].map((at) => ({ across: true, at, from: 50, to: 350 }));
    const down = [50, 350].map((at) => ({ across: false, at, from: 100, to: 140 })).concat([150, 250].map((at) => ({ across: false, at, from: 120, to: 140 })));
    const words = [...line('Over all three', 60, 114), word('a', 60, 134), word('b', 160, 134), word('c', 260, 134)];
    const [table, ...rest] = tables(layoutOf(page({ words, rules: [...across, ...down] })).items);
    expect(rest).toEqual([]);
    expect(table!.cells.map((cell) => [cell.row, cell.column, cell.columns, cell.lines.map(textOf).join()])).toEqual([[0, 0, 3, 'Over all three'], [1, 0, 1, 'a'], [1, 1, 1, 'b'], [1, 2, 1, 'c']]);
  });

  it('makes a table of words that stand under each other with no lines', () => {
    const rows = [['Item', 'Count', 'Price'], ['Bolts', '12', '1,250'], ['Nuts', '40', '85'], ['Delivery', '1', '900']];
    const words = rows.flatMap((row, index) => row.map((text, column) => word(text, 50 + column * 150, 100 + index * 16)));
    const [table] = tables(layoutOf(page({ words })).items);
    expect([table?.rows.length, table?.columns.length].map((edges) => edges! - 1)).toEqual([4, 3]);
  });

  it('calls a page a scan when a picture covers it and hardly any words show', () => {
    expect(layoutOf(page({ pictures: [{ x: 0, y: 0, width: 600, height: 800 }] })).scanned).toBe(true);
    expect(layoutOf(page({ words: line('words '.repeat(25).trim(), 50, 100), pictures: [{ x: 0, y: 0, width: 600, height: 800 }] })).scanned).toBe(false);
  });

  it('calls a page unreadable when one letter in fifty could not be read, and three at least', () => {
    expect(layoutOf(page({ words: line('a� b� c words', 50, 100) })).unreadable).toBe(false);
    expect(layoutOf(page({ words: line('a� b� c� words', 50, 100) })).unreadable).toBe(true);
    expect(layoutOf(page({ words: [...line('a� b� c�', 50, 100), ...line('w'.repeat(200), 50, 130)] })).unreadable).toBe(false);
  });

  it('keeps words that stand on their side apart, with their turn', () => {
    const layout = layoutOf(page({ words: [word('side', 300, 20, { turn: 90 }), ...line('plain words', 50, 100)] }));
    expect(paragraphs(layout.items)).toEqual(['plain words']);
    expect(layout.turned.map(({ line: each, turn }) => [textOf(each), turn])).toEqual([['side', 90]]);
  });
});

describe('crafted pages', () => {
  const many = <T,>(count: number, make: (index: number) => T) => Array.from({ length: count }, (_, index) => make(index));
  /** Each shape at the most a page can hold (page-parts.ts). */
  const shapes: Record<string, (share: number) => Parts> = {
    'every word on one line': (n) => page({ words: many(100_000 * n, (i) => word('ab', i * 12, 100)) }),
    'every word in one place': (n) => page({ words: many(100_000 * n, (i) => word(`w${i % 7}`, 100, 100)) }),
    'a word a line': (n) => page({ words: many(100_000 * n, (i) => word('ab', 50, i * 12)) }),
    'many looks on one line': (n) => page({ words: many(100_000 * n, (i) => word('ab', i * 12, 100, { bold: i % 2 === 0 })) }),
    'wide gaps on one line': (n) => page({ words: many(100_000 * n, (i) => word('ab', i * 40, 100)) }),
    'columns that cross': (n) => page({ words: many(100_000 * n, (i) => word('ab', (i % 300) * 40, Math.floor(i / 300) * 12)) }),
    'columns that lean': (n) => page({ words: many(100_000 * n, (i) => word('ab', (i % 10) * 60 + (Math.floor(i / 10) % 50), Math.floor(i / 10) * 12)) }),
    'words on marks': (n) => page({ words: many(50_000 * n, (i) => word('ab', (i % 50) * 12, Math.floor(i / 50) * 12)), fills: many(20_000 * n, (i) => ({ x: i % 600, y: i % 800, width: 100, height: 100, colour: 'AABBCC', index: i })) }),
    'a grid at its most': (n) => page({ words: many(50_000 * n, (i) => word('ab', i % 600, i % 800)), rules: many(2_000 * n, (i) => ({ across: i % 2 === 0, at: i * 0.5, from: 0, to: 1_000 })) }),
    'rules past the most': (n) => page({ words: many(20_000 * n, (i) => word('ab', i % 600, i % 800)), rules: many(20_000 * n, (i) => ({ across: i % 2 === 0, at: i * 0.05, from: 0, to: 1_000 })) }),
    'small tables': (n) => page({ words: many(20_000 * n, (i) => word('ab', (i % 50) * 12, Math.floor(i / 50) * 12)), rules: many(2_000 * n, (i) => ({ across: i % 4 < 2, at: i % 4 < 2 ? Math.floor(i / 4) * 30 + (i % 2) * 10 : 50 + (i % 2) * 20, from: i % 4 < 2 ? 50 : Math.floor(i / 4) * 30, to: i % 4 < 2 ? 70 : Math.floor(i / 4) * 30 + 10 })) }),
    'drawings and pictures': (n) => page({ words: many(20_000 * n, (i) => word('ab', (i % 50) * 12, Math.floor(i / 50) * 12)), pictures: many(20_000 * n, (i) => ({ x: (i % 200) * 30, y: Math.floor(i / 200) * 30, width: 20, height: 20 })), drawings: many(20_000 * n, (i) => ({ x: (i % 200) * 30 + 5, y: Math.floor(i / 200) * 30, width: 20, height: 20 })) }),
    'a table of every word, on every mark and line': (n) => page({ words: many(100_000 * n, (i) => word('ab', (i % 2) * 200, Math.floor(i / 2) * 12)), fills: many(20_000 * n, (i) => ({ x: 0, y: i, width: 1, height: 1, colour: 'AABBCC', index: i })), rules: many(20_000 * n, (i) => ({ across: true, at: i * 50, from: 0, to: 5 })) }),
    'marks for a list': (n) => page({ words: many(100_000 * n, (i) => word(i % 2 ? 'ab' : '•', 50 + (i % 2) * 20, Math.floor(i / 2) * 12)) }),
  };
  it.each(Object.keys(shapes))('%s: at most 5 s, and not as the square of its size', (name) => {
    const time = (share: number) => {
      const parts = shapes[name]!(share);
      const start = performance.now();
      layoutOf(parts);
      return performance.now() - start;
    };
    time(0.1);
    const [half, whole] = [Math.min(time(0.5), time(0.5)), time(1)];
    if (process.env.SHOW) console.log(name, Math.round(half), Math.round(whole));
    expect(whole).toBeLessThan(5_000);
    expect(whole).toBeLessThan(3.2 * half + 300);
  }, 60_000);
});
