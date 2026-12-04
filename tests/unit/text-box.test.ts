// Fill a form's own drawing of centred, right-aligned, comb and several-line boxes (add-form-box-drawing, design
// decisions 3 and 4): character codes, widths and their refusals, each layout's numbers worked by hand, automatic size
// at its edges, wrapping that always ends, the text state, the number writer, escaping, and that what is written reads
// back as one /Tx part with the strict tokenizer.

import { describe, expect, it } from 'vitest';
import { Encodings } from '@cantoo/pdf-lib/standard-fonts';
import { codesOf, daParts, escapeCodes, fontWidths, layoutAnswer, minSize, textPart, winAnsiCode, writeNumber, type Box, type Shape, type Widths } from '../../src/engines/text-box';
import { drawingTextPart } from '../../src/engines/tools/fill-pdf-form';
import { characterRules } from '../../src/widget/option-values';

const resolve = (value: unknown) => value;
const all = characterRules['standard-font'];
const ascii = characterRules['plain-ascii'];

/** A font dict whose every code from 32 to 255 is `width` wide. */
const flatFont = (width: number) => ({ '/Type': '/Font', '/Subtype': '/TrueType', '/BaseFont': '/Flat', '/FirstChar': 32, '/Widths': Array.from({ length: 224 }, () => width) });
const flat = (width: number) => fontWidths(flatFont(width), all, resolve)!;
const helvetica = fontWidths({ '/Type': '/Font', '/Subtype': '/Type1', '/BaseFont': '/Helvetica', '/Encoding': '/WinAnsiEncoding' }, all, resolve)!;
const box = (w: number, h: number): Box => ({ x: 0, y: 0, w, h });
const codes = (text: string) => codesOf(text);
const lay = (shape: Shape, text: string, widths: Widths, size: number, area = box(200, 22)) => layoutAnswer(area, shape, codes(text), widths, size);
/** Each run as [x, y, text], positions rounded to millionths (the drawing writes thousandths). */
const runs = (placed: ReturnType<typeof layoutAnswer>) => placed.runs.map((run) => [Math.round(run.x * 1e6) / 1e6, Math.round(run.y * 1e6) / 1e6, String.fromCharCode(...run.codes)]);
const close = (actual: number, expected: number) => expect(Math.abs(actual - expected), `${actual} against ${expected}`).toBeLessThan(1e-9);

describe('character codes', () => {
  it('gives every character of the Western European rule its WinAnsi code, as pdf-lib’s own table does', () => {
    expect(all.size).toBe(217);
    for (const point of all) {
      expect(winAnsiCode.get(point), point.toString(16)).toBe(Encodings.WinAnsi.encodeUnicodeCodePoint(point).code);
    }
    // ASCII and Latin-1 as themselves; the 27 others between 0x80 and 0x9F.
    expect(codes('A~ é')).toEqual([0x41, 0x7e, 0x20, 0xe9]);
    expect(codes('€’ŸŽ')).toEqual([0x80, 0x92, 0x9f, 0x8e]);
    expect([...winAnsiCode.keys()].sort((a, b) => a - b)).toEqual([...all].sort((a, b) => a - b));
    for (const point of ascii) expect(winAnsiCode.get(point)).toBe(point);
  });

  it('throws a fixed sentence for a character the table does not hold, never naming it', () => {
    for (const text of ['­', 'न', ' ', '😀', '\t']) {
      expect(() => codesOf(text)).toThrow('An answer held a character this box cannot draw.');
    }
  });
});

describe('widths', () => {
  it('reads /Widths from /FirstChar, and /MissingWidth outside them', () => {
    const font = { '/Subtype': '/TrueType', '/FirstChar': 65, '/Widths': [600, 700], '/FontDescriptor': { '/MissingWidth': 250 } };
    const widths = fontWidths(font, ascii, resolve)!;
    expect(widths[65]).toBe(600);
    expect(widths[66]).toBe(700);
    expect(widths[32]).toBe(250);
    expect(widths[126]).toBe(250);
    // References inside are followed.
    const refs = new Map<unknown, unknown>([['5 0 R', [600, 700]], ['6 0 R', 650], ['7 0 R', { '/MissingWidth': 300 }]]);
    const following = (value: unknown) => (refs.has(value) ? refs.get(value) : value);
    const viaRefs = fontWidths({ '/FirstChar': 65, '/Widths': '5 0 R', '/FontDescriptor': '7 0 R' }, ascii, following)!;
    expect([viaRefs[65], viaRefs[66], viaRefs[40]]).toEqual([600, 700, 300]);
    expect(fontWidths({ '/FirstChar': 65, '/Widths': ['6 0 R', 700], '/FontDescriptor': { '/MissingWidth': 1 } }, ascii, following)![65]).toBe(650);
  });

  it('takes the standard metrics for a standard font with no /Widths, Courier as 600', () => {
    expect([helvetica[0x41], helvetica[0x20], helvetica[0xeb], helvetica[0x80]]).toEqual([667, 278, 556, 556]);
    const times = fontWidths({ '/Subtype': '/Type1', '/BaseFont': '/Times-Roman' }, ascii, resolve)!;
    expect(times[0x41]).toBe(722);
    const courier = fontWidths({ '/Subtype': '/Type1', '/BaseFont': '/Courier-BoldOblique' }, all, resolve)!;
    for (const point of all) expect(courier[winAnsiCode.get(point)!]).toBe(600);
  });

  it('refuses a font it cannot measure for every character the rule allows, and hostile numbers', () => {
    const refused: unknown[] = [
      { '/Subtype': '/Type1', '/BaseFont': '/Arial' },
      { '/Subtype': '/Type1', '/BaseFont': '/Helvetica-Narrow' },
      { '/Subtype': '/Type1', '/BaseFont': '/ABCDEF+Helvetica' },
      { '/Subtype': '/Type1' },
      { '/FirstChar': 32, '/Widths': Array.from({ length: 95 }, () => 500) }, // stops at 126: no width for é
      { '/FirstChar': 32, '/Widths': [...Array.from({ length: 94 }, () => 500), Number.NaN] },
      { '/FirstChar': 32, '/Widths': [...Array.from({ length: 94 }, () => 500), -1] },
      { '/FirstChar': 32, '/Widths': [...Array.from({ length: 94 }, () => 500), 10_001] },
      { '/FirstChar': 32, '/Widths': [...Array.from({ length: 94 }, () => 500), '(500)'] },
      { '/FirstChar': 32, '/Widths': Array.from({ length: 225 }, () => 500) }, // past 255
      { '/FirstChar': 32.5, '/Widths': Array.from({ length: 200 }, () => 500) },
      { '/FirstChar': -1, '/Widths': Array.from({ length: 200 }, () => 500) },
      { '/FirstChar': 256, '/Widths': [] },
      { '/Widths': Array.from({ length: 224 }, () => 500) },
      { '/FirstChar': 32, '/Widths': '(not an array)' },
      { '/FirstChar': 33, '/Widths': Array.from({ length: 223 }, () => 500), '/FontDescriptor': { '/MissingWidth': Infinity } },
      { '/FirstChar': 33, '/Widths': Array.from({ length: 223 }, () => 500), '/FontDescriptor': { '/MissingWidth': -5 } },
      // A /Widths present but broken is never replaced by the standard metrics.
      { '/BaseFont': '/Helvetica', '/FirstChar': 32, '/Widths': [Number.NaN] },
    ];
    for (const font of refused) expect(fontWidths(font as Record<string, unknown>, all, resolve), JSON.stringify(font)).toBeUndefined();
    // The plain rule needs only 32 to 126.
    expect(fontWidths({ '/FirstChar': 32, '/Widths': Array.from({ length: 95 }, () => 500) }, ascii, resolve)).toBeDefined();
    expect(fontWidths({ '/FirstChar': 32, '/Widths': Array.from({ length: 94 }, () => 500) }, ascii, resolve)).toBeUndefined();
    expect(fontWidths({ '/FirstChar': 0, '/Widths': Array.from({ length: 256 }, () => 0) }, all, resolve)).toBeDefined();
  });
});

describe('the /DA parts', () => {
  it('reads the font, size and colour, rebuilding the colour from its tokens', () => {
    expect(daParts('/Helv 12 Tf 0 g')).toEqual({ font: 'Helv', size: 12, colour: '0 g' });
    expect(daParts('0 0 1 rg /F1 0 Tf')).toEqual({ font: 'F1', size: 0, colour: '0 0 1 rg' });
    expect(daParts('/F1 9 Tf .2 .3 0 1 k')).toEqual({ font: 'F1', size: 9, colour: '.2 .3 0 1 k' });
    expect(daParts('/F1 8 Tf')).toEqual({ font: 'F1', size: 8, colour: '0 g' });
    for (const bad of ['', '/F1 Tf', '/F1 12 Tf 0 0 g', '/F1 12 Tf (x) Tj', '/F1 12 Tf 1 Tc', '/F1 12 Tf /F2 12 Tf']) expect(daParts(bad), bad).toBeUndefined();
  });
});

describe('one-line boxes', () => {
  // Every glyph 500 thousandths wide: "AB" at 12 pt is 12 pt wide. Baseline (22 − 14.4) / 2 + 2.4 = 6.2.
  it('centres, and puts the right edge two border widths in (2 pt by default), on qpdf’s baseline', () => {
    expect(runs(lay({ kind: 'line', q: 1 }, 'AB', flat(500), 12))).toEqual([[94, 6.2, 'AB']]);
    expect(runs(lay({ kind: 'line', q: 2 }, 'AB', flat(500), 12))).toEqual([[186, 6.2, 'AB']]);
    expect(runs(lay({ kind: 'line', q: 2, inset: 6 }, 'AB', flat(500), 12))).toEqual([[182, 6.2, 'AB']]);
  });

  it('starts an answer wider than the box at the inset, 2 pt by default', () => {
    // 20 glyphs of 6 pt: 120 pt in a 60 pt box.
    expect(runs(lay({ kind: 'line', q: 2 }, 'x'.repeat(20), flat(500), 12, box(60, 22)))).toEqual([[2, 6.2, 'x'.repeat(20)]]);
    // Exactly w − 4 wide still fits, centred: 56 pt in 60 starts at 2; 58 pt is too wide and starts at 2 as well.
    close(lay({ kind: 'line', q: 1 }, 'x'.repeat(28), flat(1000), 2, box(60, 22)).runs[0]!.x, 2);
    close(lay({ kind: 'line', q: 2 }, 'x'.repeat(28), flat(1000), 2, box(60, 22)).runs[0]!.x, 2);
    close(lay({ kind: 'line', q: 2 }, 'x'.repeat(29), flat(1000), 2, box(60, 22)).runs[0]!.x, 2);
    close(lay({ kind: 'line', q: 2 }, 'x'.repeat(27), flat(1000), 2, box(60, 22)).runs[0]!.x, 4);
  });

  it('places from the drawing’s own /BBox corner', () => {
    expect(runs(layoutAnswer({ x: 10, y: -5, w: 200, h: 22 }, { kind: 'line', q: 1 }, codes('AB'), flat(500), 12))).toEqual([[104, 1.2, 'AB']]);
  });

  it('measures with the font: “Zoë 42” in Helvetica is 3,113 thousandths wide', () => {
    const placed = lay({ kind: 'line', q: 1 }, 'Zoë 42', helvetica, 12);
    close(placed.runs[0]!.x, (200 - 37.356) / 2);
  });

  it('sizes itself at size 0: 11 pt at most, then the height, then the width, floored to 0.01, never under 4', () => {
    expect(lay({ kind: 'line', q: 1 }, 'AB', flat(500), 0).size).toBe(11);
    // (11 − 2) / 1.2 = 7.5 for the height.
    expect(lay({ kind: 'line', q: 1 }, 'AB', flat(500), 0, box(100, 11)).size).toBe(7.5);
    // 49 glyphs of 0.5 at 1 pt: 24.5; (100 − 4) / 24.5 = 3.92, so 4.
    expect(lay({ kind: 'line', q: 1 }, 'x'.repeat(49), flat(500), 0, box(100, 30)).size).toBe(4);
    // (100 − 4) / 16 = 6 and (100 − 4) / 17.5 = 5.485…: floored to hundredths.
    expect(lay({ kind: 'line', q: 1 }, 'x'.repeat(32), flat(500), 0, box(100, 30)).size).toBe(6);
    expect(lay({ kind: 'line', q: 1 }, 'x'.repeat(35), flat(500), 0, box(100, 30)).size).toBe(5.48);
    expect(lay({ kind: 'line', q: 1 }, 'x'.repeat(900), flat(500), 0, box(100, 30)).size).toBe(minSize);
    expect(lay({ kind: 'line', q: 1 }, 'AB', flat(500), 0, box(100, 2)).size).toBe(minSize);
  });

  it('takes its size from the height alone when every glyph has width 0, even in a box 2 pt wide', () => {
    const placed = lay({ kind: 'line', q: 1 }, 'AB', flat(0), 0, box(2, 22));
    // 11 pt: baseline (22 − 13.2) / 2 + 2.2 = 6.6; the answer 0 wide, but the box has no room inside its 2 pt insets,
    // so it starts at the inset.
    expect(placed.size).toBe(11);
    expect(runs(placed)).toEqual([[2, 6.6, 'AB']]);
    expect(textPart({ font: 'F', size: 0, colour: '0 g' }, placed)).not.toMatch(/NaN|Infinity|e[+-]/);
  });
});

describe('comb boxes', () => {
  // 5 cells of 20 pt; each glyph 6 pt wide at 12 pt sits 7 pt into its cell.
  it('puts each character centred in its own cell, moved by whole cells for /Q', () => {
    const shape = (q: 0 | 1 | 2): Shape => ({ kind: 'comb', q, cells: 5 });
    expect(runs(lay(shape(0), 'AB1', flat(500), 12, box(100, 22)))).toEqual([
      [7, 6.2, 'A'],
      [27, 6.2, 'B'],
      [47, 6.2, '1'],
    ]);
    expect(runs(lay(shape(1), 'AB1', flat(500), 12, box(100, 22))).map((run) => run[0])).toEqual([27, 47, 67]);
    expect(runs(lay(shape(2), 'AB1', flat(500), 12, box(100, 22))).map((run) => run[0])).toEqual([47, 67, 87]);
    expect(runs(lay(shape(1), 'AB', flat(500), 12, box(100, 22))).map((run) => run[0])).toEqual([27, 47]);
  });

  it('sizes itself by the cell and the widest glyph, and by height alone when every glyph has width 0', () => {
    // Cell 20; widest glyph 1 at 1 pt: (20) / 1 = 20, so 11; at width 2000, 20 / 2 = 10.
    expect(lay({ kind: 'comb', q: 0, cells: 5 }, 'AB', flat(1000), 0, box(100, 30)).size).toBe(11);
    expect(lay({ kind: 'comb', q: 0, cells: 5 }, 'AB', flat(2000), 0, box(100, 30)).size).toBe(10);
    const zero = lay({ kind: 'comb', q: 0, cells: 5 }, 'AB', flat(0), 0, box(100, 11));
    expect(zero.size).toBe(7.5);
    expect(runs(zero).map((run) => run[0])).toEqual([10, 30]);
  });
});

describe('several-line boxes', () => {
  // Room 60 − 4 = 56; each glyph 5 pt at 10 pt, so 11 fit a line. First baseline 40 − 2 − 8 = 30, pitch 12.
  const shape = (q: 0 | 1 | 2): Shape => ({ kind: 'lines', q });
  it('wraps at spaces, places each line by /Q, and drops spaces at a line’s end', () => {
    expect(runs(lay(shape(0), 'aaaa bbbb cccc', flat(500), 10, box(60, 40)))).toEqual([
      [2, 30, 'aaaa bbbb'],
      [2, 18, 'cccc'],
    ]);
    expect(runs(lay(shape(1), 'aaaa bbbb cccc', flat(500), 10, box(60, 40))).map((run) => run[0])).toEqual([7.5, 20]);
    expect(runs(lay(shape(2), 'aaaa bbbb cccc', flat(500), 10, box(60, 40))).map((run) => run[0])).toEqual([13, 38]);
    expect(runs(lay(shape(0), `aaaa${' '.repeat(20)}bbbb`, flat(500), 10, box(60, 40)))).toEqual([
      [2, 30, 'aaaa'],
      [2, 18, 'bbbb'],
    ]);
  });

  it('breaks a word wider than the room before the character that would pass it', () => {
    expect(runs(lay(shape(0), 'abcdefghijklmnop', flat(500), 10, box(60, 40)))).toEqual([
      [2, 30, 'abcdefghijk'],
      [2, 18, 'lmnop'],
    ]);
    expect(runs(lay(shape(0), 'ab abcdefghijklmnop', flat(500), 10, box(60, 40)))).toEqual([
      [2, 30, 'ab'],
      [2, 18, 'abcdefghijk'],
      [2, 6, 'lmnop'],
    ]);
  });

  it('does not write lines whose top falls below the box', () => {
    // Baselines 30, 18, 6, −6 (top 2), −18 (top −10): four written.
    const placed = lay(shape(0), Array.from({ length: 6 }, () => 'aaaaaaaaaaa').join(' '), flat(500), 10, box(60, 40));
    expect(placed.runs.map((run) => run.y)).toEqual([30, 18, 6, -6]);
  });

  it('puts one character a line when there is no room, or every glyph is wider than it, and always ends', () => {
    for (const area of [box(4, 40), box(2, 40), box(1, 40)]) {
      const placed = lay(shape(1), 'abc de', flat(500), 10, area);
      expect(placed.runs.map((run) => String.fromCharCode(...run.codes))).toEqual(['a', 'b', 'c', 'd', 'e'].slice(0, placed.runs.length));
      expect(placed.runs.length).toBeLessThanOrEqual(6);
      for (const run of placed.runs) expect(Number.isFinite(run.x)).toBe(true);
    }
    // 1,000 lines of one glyph need 4,800 pt at 4 pt, more than the 3,996 pt the box holds: 4, with what fits.
    const wide = lay(shape(0), 'x'.repeat(1000), flat(10_000), 0, box(60, 4000));
    expect(wide.size).toBe(minSize);
    expect(wide.runs.length).toBeLessThanOrEqual(1000);
    expect(wide.runs.every((run) => run.codes.length === 1)).toBe(true);
  });

  it('sizes itself to the largest half point from 11 down to 4 at which the lines fit, else 4', () => {
    // 600 characters, words of 5, every glyph 0.5 at 1 pt, in a 200 × 80 box (room 196, 76 pt for lines): at 6 pt a
    // line holds 65 characters, 10 words, so 10 lines of 7.2 pt (72); at 6.5 pt 60 characters, still 10 words of 59,
    // 10 lines of 7.8 pt (78), too many. So 6.
    const text = Array.from({ length: 100 }, () => 'xxxxx').join(' ').slice(0, 600);
    const placed = lay(shape(0), text, flat(500), 0, box(200, 80));
    const linesAt = (size: number) => lay(shape(0), text, flat(500), size, box(200, 80)).runs.length;
    expect(placed.size).toBe(6);
    expect(placed.size).toBeGreaterThanOrEqual(minSize);
    expect(placed.size).toBeGreaterThan(minSize);
    expect(placed.size).toBeLessThan(11);
    expect(linesAt(placed.size) * 1.2 * placed.size).toBeLessThanOrEqual(76);
    expect(Math.ceil(600 / 60) * 1.2 * (placed.size + 0.5)).toBeGreaterThan(76);
    expect((placed.size * 2) % 1).toBe(0);
    expect(lay(shape(0), 'a', flat(500), 0, box(200, 40)).size).toBe(11);
    // Room 56; at 11 pt a glyph is 5.5, so “aaaa bbbb” fits a line and “cccc” takes a second: 2 × 13.2 = 26.4 ≤ 36.
    expect(lay(shape(0), 'aaaa bbbb cccc', flat(500), 0, box(60, 40)).size).toBe(11);
    // No room: 4.
    expect(lay(shape(0), 'aaaa', flat(500), 0, box(3, 40)).size).toBe(minSize);
    // Three lines in a 13.6 pt box need s ≤ 2.66: none of the sizes, so 4 with what fits.
    expect(lay(shape(0), 'a a a', flat(500), 0, box(5, 13.6)).size).toBe(minSize);
  });

  it('counts its work: every wrapping pass at most the answer’s length, at most four passes, then one to draw', () => {
    const text = 'x '.repeat(500).trim();
    const placed = lay(shape(0), text, flat(500), 0, box(200, 40));
    expect(placed.work).toBeLessThanOrEqual(5 * text.length);
    expect(placed.work).toBeGreaterThanOrEqual(text.length);
  });
});

describe('what is written', () => {
  const da = { font: 'Helv', size: 12, colour: '0 0 1 rg' };
  it('sets the full text state inside BT, the /DA colour, and one Tm a line', () => {
    const placed = lay({ kind: 'line', q: 1 }, 'AB', flat(500), 12);
    expect(textPart(da, placed)).toBe('/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts 0 0 1 rg /Helv 12 Tf 1 0 0 1 94 6.2 Tm (AB) Tj ET Q EMC');
    expect(textPart({ font: 'F1', size: 0, colour: '0 g' }, placed)).toBe('/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts 0 g /F1 12 Tf 1 0 0 1 94 6.2 Tm (AB) Tj ET Q EMC');
    const comb = lay({ kind: 'comb', q: 0, cells: 5 }, 'AB', flat(500), 12, box(100, 22));
    expect(textPart(da, comb)).toContain('1 0 0 1 7 6.2 Tm (A) Tj 1 0 0 1 27 6.2 Tm (B) Tj ET');
  });

  it('writes an empty answer as an empty part', () => {
    expect(textPart(da, lay({ kind: 'line', q: 1 }, '', flat(500), 12))).toBe('/Tx BMC EMC');
  });

  it('escapes (, ), \\ and every byte outside printable ASCII', () => {
    expect(escapeCodes(codes('a(b)c\\d'))).toBe('(a\\(b\\)c\\\\d)');
    expect(escapeCodes(codes('€ÿé'))).toBe('(\\200\\377\\351)');
    const written = textPart(da, lay({ kind: 'line', q: 2 }, ') Tj (SECRET) Tj \\', flat(500), 12));
    expect(written).toContain('(\\) Tj \\(SECRET\\) Tj \\\\)');
    for (let index = 0; index < written.length; index++) expect(written.charCodeAt(index)).toBeLessThan(0x7f);
  });

  it('writes numbers with at most three decimals, never an exponent, and refuses NaN and Infinity', () => {
    expect(writeNumber(6.2)).toBe('6.2');
    expect(writeNumber(-0)).toBe('0');
    expect(writeNumber(1 / 3)).toBe('0.333');
    expect(writeNumber(1e-7)).toBe('0');
    expect(writeNumber(14_400)).toBe('14400');
    expect(writeNumber(-12.25)).toBe('-12.25');
    expect(writeNumber(98 / 17.5)).toBe('5.6');
    for (const bad of [Number.NaN, Infinity, -Infinity, 1e15, -1e16]) expect(() => writeNumber(bad)).toThrow('A drawing held a number it cannot write.');
  });

  it('reads back as exactly one /Tx part with the strict tokenizer', () => {
    const shapes: [Shape, Box][] = [
      [{ kind: 'line', q: 1 }, box(200, 22)],
      [{ kind: 'comb', q: 2, cells: 7 }, box(100, 22)],
      [{ kind: 'lines', q: 0 }, box(80, 60)],
    ];
    for (const [shape, area] of shapes) {
      const written = textPart(da, layoutAnswer(area, shape, codes('a(b) \\ € ÿ x'), helvetica, 0));
      expect(drawingTextPart(new Uint8Array(Buffer.from(written, 'latin1'))), JSON.stringify(shape)).toBe(true);
    }
  });

  it('writes no exponent, NaN or Infinity for random bounded inputs, including widths of 0, boxes 2 pt wide and no room', () => {
    let seed = 12345;
    const random = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 2 ** 32;
    };
    const points = [...all];
    for (let round = 0; round < 400; round++) {
      const widths = random() < 0.2 ? flat(0) : random() < 0.5 ? flat(Math.floor(random() * 10_001)) : helvetica;
      const w = random() < 0.2 ? [2, 0.01, 4, 1][Math.floor(random() * 4)]! : random() * 14_400 + 0.001;
      const h = random() < 0.1 ? 0.01 : random() * 14_400 + 0.001;
      const length = Math.floor(random() * 60);
      const text = Array.from({ length }, () => String.fromCodePoint(points[Math.floor(random() * points.length)]!)).join('');
      const kind = Math.floor(random() * 3);
      const q = Math.floor(random() * 3) as 0 | 1 | 2;
      const shape: Shape = kind === 0 ? { kind: 'line', q: q === 0 ? 1 : q } : kind === 1 ? { kind: 'comb', q, cells: Math.max(length, 1 + Math.floor(random() * 1000)) } : { kind: 'lines', q };
      const size = random() < 0.4 ? 0 : random() * 1000;
      const area = { x: (random() - 0.5) * 28_800, y: (random() - 0.5) * 28_800, w, h };
      const written = textPart({ font: 'F', size, colour: '0 g' }, layoutAnswer(area, shape, codes(text), widths, size));
      // The numbers only: strings are taken out first, as an answer may hold “2e5”.
      const numbers = written.replace(/\((?:\\.|[^\\)])*\)/g, '()');
      expect(numbers, JSON.stringify({ w, h, size, kind })).not.toMatch(/NaN|Infinity|\de[+-]?\d/);
      for (const token of numbers.split(' ')) if (/^[-\d.]+$/.test(token)) expect(token).toMatch(/^-?\d+(\.\d{1,3})?$/);
    }
  });
});
