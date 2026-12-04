// The standard fonts' width table (add-form-box-drawing, design decision 8): the committed file is exactly what the
// script makes from @cantoo/pdf-lib's public standard-fonts export, its numbers are the metrics' own, Courier is 600,
// and its header keeps every copyright notice of the fonts read and Adobe's paragraph verbatim.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Encodings, Font } from '@cantoo/pdf-lib/standard-fonts';
import { courierNames, courierWidth, firstCode, standardWidths } from '../../src/engines/standard-widths';
import { fontNames, tableSource } from '../../scripts/standard-widths.mjs';

const tablePath = join(__dirname, '../../src/engines/standard-widths.ts');
const committed = readFileSync(tablePath, 'utf8');

/** The installed package's folder, found from its public export, so the ReadMe beside the AFM files can be read. */
const packageRoot = dirname(dirname(dirname(createRequire(import.meta.url).resolve('@cantoo/pdf-lib/standard-fonts'))));

describe('the standard widths table', () => {
  it('is exactly what the script makes', () => {
    expect(committed).toBe(tableSource());
  });

  it('holds the metrics’ own width of every WinAnsi character, 0 for codes with none, for the 8 Helvetica and Times fonts', () => {
    expect(Object.keys(standardWidths)).toEqual(fontNames);
    expect(fontNames).toHaveLength(8);
    let checked = 0;
    for (const name of fontNames) {
      const font = Font.load(name as Parameters<typeof Font.load>[0]);
      const row = standardWidths[name]!;
      expect(row).toHaveLength(256 - firstCode);
      const seen = new Set<number>();
      for (const point of Encodings.WinAnsi.supportedCodePoints) {
        const { code, name: glyph } = Encodings.WinAnsi.encodeUnicodeCodePoint(point);
        if (code < firstCode || seen.has(code)) continue;
        seen.add(code);
        expect(row[code - firstCode], `${name} ${glyph}`).toBe(font.getWidthOfGlyph(glyph));
        checked += 1;
      }
      for (let code = firstCode; code <= 255; code++) if (!seen.has(code)) expect(row[code - firstCode], `${name} ${code}`).toBe(0);
    }
    expect(checked).toBeGreaterThan(8 * 200);
  });

  it('writes Courier as 600, which the metrics agree with for every WinAnsi character', () => {
    expect([...courierNames]).toEqual(['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique']);
    expect(courierWidth).toBe(600);
    for (const name of courierNames) {
      const font = Font.load(name as Parameters<typeof Font.load>[0]);
      for (const point of Encodings.WinAnsi.supportedCodePoints) {
        const { code, name: glyph } = Encodings.WinAnsi.encodeUnicodeCodePoint(point);
        if (code >= firstCode) expect(font.getWidthOfGlyph(glyph), `${name} ${glyph}`).toBe(600);
      }
    }
  });

  it('keeps every distinct copyright notice of the fonts read, and Adobe’s paragraph verbatim from the ReadMe', () => {
    // The header is one legal comment (/*! … */), which the build keeps in the shipped file.
    const block = /\/\*![\s\S]*?\*\//.exec(committed)?.[0] ?? '';
    const header = block
      .split('\n')
      .map((line) => line.replace(/^\s*(\/\*!|\*\/|\*) ?/, '').trim())
      .join(' ');
    const notices = new Set(fontNames.map((name) => Font.load(name as Parameters<typeof Font.load>[0]).Notice));
    expect(notices.size).toBeGreaterThan(0);
    for (const notice of notices) expect(header).toContain(notice);
    // The ReadMe Adobe ships beside the AFM files, in the installed package (a deep path, read here in the test only).
    const readMe = readFileSync(join(packageRoot, 'src/packages/standard-fonts/font_metrics/MustRead.html'), 'latin1');
    const paragraph = /This file and the 14 PostScript\(R\) AFM files[\s\S]*?use of the AFM files\./.exec(readMe)?.[0];
    expect(paragraph).toBeDefined();
    expect(header).toContain(paragraph!.replace(/\s+/g, ' '));
    expect(header).toContain('MODIFIED FROM ADOBE');
    expect(header).toMatch(/Only the advance widths \(WX\) of Windows Western \(WinAnsi\) codes 32 to 255 are kept/);
  });
});
