import { describe, expect, it } from 'vitest';
import { general, knownFormat, numberFormat } from '../../src/engines/number-format';

const show = (format: string, value: number | string) => numberFormat(format)(value).text;

describe('number formats', () => {
  it.each([
    ['0', 1234.5, '1235'], ['0.00', 1.005, '1.01'], ['#,##0', 1234567, '1,234,567'], ['#,##0.00', -1234.5, '-1,234.50'], ['0%', 0.256, '26%'], ['0.0%', 0.2567, '25.7%'],
    ['0.00E+00', 12345, '1.23E+04'], ['##0.0E+0', 12345, '12.3E+3'], ['0.00E+00', 0.00012, '1.20E-04'], ['# ?/?', 1.5, '1 1/2'], ['# ??/??', 0.3125, '5/16'], ['?/?', 1.25, '5/4'], ['# ??/100', 0.27, '27/100'], ['# ??/16', 0.3125, '5/16'], ['# ?/10', 0.3, '3/10'], ['# ?/8', 0.5, '4/8'], ['# ?/8', 1.99, '2'],
    ['#,##0_);(#,##0)', -42, '(42)'], ['#,##0_);(#,##0)', 42, '42 '], ['$#,##0.00', 5, '$5.00'], ['[$\u20b9-4009]#,##0.00', 1500, '\u20b91,500.00'], ['#,##0,', 1234567, '1,235'], ['0.0,,"M"', 2500000, '2.5M'],
    ['00000', 42, '00042'], ['000-00-0000', 123456789, '123-45-6789'], ['#', 0, ''], ['0.##', 1.5, '1.5'], ['0.##', 2, '2'], ['#.00', 0.5, '.50'], ['"Total: "0', 7, 'Total: 7'], ['0" kg"', 7, '7 kg'],
    ['[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0', 12345678, '1,23,45,678'], ['[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0', 123456, '1,23,456'], ['[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0', 1234, '1,234'],
    [';;;', 5, ''], ['0;-0;"none"', 0, 'none'], ['@', 12.5, '12.5'], ['General', 0.1 + 0.2, '0.3'], ['"x"', 3, 'x'], ['-0', 0, '-0'],
  ] as const)('%s of %s is %s', (format, value, text) => expect(show(format, value)).toBe(text));

  it.each([
    ['yyyy-mm-dd', 46024, '2026-01-02'], ['d/m/yy', 46024, '2/1/26'], ['dddd, d mmmm yyyy', 46024, 'Friday, 2 January 2026'], ['h:mm AM/PM', 0.75, '6:00 PM'], ['hh:mm:ss', 0.5, '12:00:00'],
    ['[h]:mm', 1.5, '36:00'], ['mm:ss.0', 0.0007, '01:00.5'], ['dd-mmm-yyyy', 1, '01-Jan-1900'], ['dd-mmm-yyyy', 61, '01-Mar-1900'], ['h:mm', 0.99999999, '0:00'], ['yyyy-mm-dd', 3000000, '3000000'], ['yyyy', -1, '-1'],
  ] as const)('%s of %s is %s', (format, value, text) => expect(show(format, value)).toBe(text));

  it('writes text, colours and the formats known by number', () => {
    expect(show('0;0;0;"<"@">"', 'hi')).toBe('<hi>');
    expect(show('0.00', 'hi')).toBe('hi');
    expect(numberFormat('0;[Red]-0')(-3)).toEqual({ text: '-3', colour: 'FF0000' });
    expect(show(knownFormat(14), 46024)).toBe('02-Jan-2026');
    expect(show(knownFormat(44), 1234.5)).toBe(' $1,234.50 ');
    expect(show(knownFormat(999), 1.5)).toBe('1.5');
    expect(numberFormat('yyyy-mm-dd', true)(0).text).toBe('1904-01-01');
  });

  it('writes numbers with no format as a cell does', () => {
    expect([0, 1, -1.5, 123456789012, 1e-10, 1 / 3, 1e10, 12345678.123456].map(general)).toEqual(['0', '1', '-1.5', '1.23457E+11', '1E-10', '0.333333333', '10000000000', '12345678.12']);
  });

  it('never fails or runs long on odd formats and numbers', () => {
    const pieces = ['0', '#', '?', '.', ',', '%', 'E+', '/', '@', '[h]', '[Red]', '[>1]', '"', '\\', '_', '*', ';', 'm', 'd', 'y', 's', 'AM/PM', 'General', 'x', '[', ']', '$'];
    let seed = 7;
    const next = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    for (let turn = 0; turn < 20_000; turn++) {
      const format = Array.from({ length: next(12) }, () => pieces[next(pieces.length)]).join('');
      const write = numberFormat(format);
      for (const value of [0, -1.5, 1e300, 5e-324, 46024.75, 'text']) expect(write(value).text.length).toBeLessThan(2000);
    }
    expect(show('0.' + '0'.repeat(5000), 1).length).toBeLessThan(100);
    expect(show('0'.repeat(5000), 1).length).toBeLessThan(300);
  });
});
