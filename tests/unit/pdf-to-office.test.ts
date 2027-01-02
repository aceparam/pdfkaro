// PDF to Word, Excel and PowerPoint (add-pdf-to-office): what each new file holds, that it is well made, what it leaves
// out, and that its limits stop it. Each file is read back part by part, and the Word and PowerPoint ones also by this
// site's own converters, which read strictly.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { tools as registryTools } from '../../src/tools/registry';
import { steps, readParts, PartsBudget } from '../../src/engines/page-parts';
import { openDocument } from '../../src/engines/thumbnail';
import * as excel from '../../src/engines/tools/pdf-to-excel';
import * as powerpoint from '../../src/engines/tools/pdf-to-powerpoint';
import * as word from '../../src/engines/tools/pdf-to-word';
import * as fromWord from '../../src/engines/tools/word-to-pdf';
import * as fromPowerpoint from '../../src/engines/tools/powerpoint-to-pdf';
import { childrenOf, readTree, under, XmlBudget } from '../../src/engines/xml';
import { OfficeFile, safe } from '../../src/engines/office-write';
import { make, office, partsOf, read, utf8, type ToPdf } from './office-helpers';
import * as toPdf from '../../src/engines/tools/web-page-to-pdf';
import { craft, lines } from './text-helpers';
import { fixture, tools } from './thumbnail-helpers';

const engines: [string, ToPdf, string][] = [
  ['Word', word, 'word/document.xml'],
  ['Excel', excel, 'xl/workbook.xml'],
  ['PowerPoint', powerpoint, 'ppt/presentation.xml'],
];
const password = 'open-sesame';

/** Checks that a file is a sound Office package: every part well formed, named in the types, and every link to a part there. */
function sound(file: Uint8Array, main: string): Record<string, string> {
  const parts = partsOf(file);
  expect(Object.keys(parts)).toContain(main);
  const types = readTree(parts['[Content_Types].xml']!, new XmlBudget());
  const byName = new Set(childrenOf(types, 'Override').map((each) => each.attributes.PartName!.slice(1)));
  const byEnd = new Set(childrenOf(types, 'Default').map((each) => each.attributes.Extension));
  for (const [path, text] of Object.entries(parts)) {
    if (path.endsWith('.xml') || path.endsWith('.rels')) readTree(text, new XmlBudget());
    if (path === '[Content_Types].xml') continue;
    expect(path.endsWith('.xml') ? byName.has(path) : byEnd.has(path.split('.').at(-1)!), path).toBe(true);
    if (!path.endsWith('.rels')) continue;
    const from = path.replace(/_rels\/[^/]*$/, '');
    for (const link of childrenOf(readTree(text, new XmlBudget()), 'Relationship')) {
      expect(link.attributes.TargetMode).toBeUndefined();
      const target = new URL(link.attributes.Target!, `https://x/${from}`).pathname.slice(1);
      expect(Object.keys(parts), `${path} names ${target}`).toContain(target);
    }
  }
  // No name, date, macro, script or address away from the file.
  expect(Object.keys(parts).filter((path) => /docProps|vba|custom|external/i.test(path))).toEqual([]);
  return parts;
}
const words = (xml: string) => [...xml.matchAll(/<(?:w:|a:)?t(?: [^>]*)?>([^<]*)<\/(?:w:|a:)?t>/g)].map((each) => each[1]).join('');
const pdfOf = async (html: string) => (await make(toPdf, utf8(html), { paper: 'a4' }))!;
const all = (parts: Record<string, string>) => Object.entries(parts).filter(([path]) => /document|sheet\d|slide\d+\.xml$/.test(path)).map(([, xml]) => words(xml)).join(' ');

describe.each(engines)('PDF to %s', (kind, engine, main) => {
  it('makes a sound file of every fixture it can read, the same bytes on two runs, or stops with a name of its own', async () => {
    const ends: Record<string, string> = {};
    for (const name of readdirSync(join(__dirname, '../fixtures')).filter((each) => each.endsWith('.pdf'))) {
      const file = fixture(name);
      const outcome = await engine.inspect!(file.slice(), undefined, tools);
      const given = outcome.kind === 'needs-password' ? { passwords: [password] } : {};
      if (outcome.kind !== 'ready' && outcome.kind !== 'needs-password') continue;
      try {
        const made = await make(engine, file, given);
        ends[name] = made ? 'a file' : 'no file';
        if (!made) continue;
        sound(made, main);
        if (['text.pdf', 'images.pdf', 'rich.pdf'].includes(name)) expect(await make(engine, file, given)).toEqual(made);
      } catch (error) {
        ends[name] = (error as Error).name;
        expect(['OutputTooLarge', 'PageTooLarge', 'WrongPassword', 'OutputLimit'], `${name}: ${(error as Error).stack}`).toContain((error as Error).name);
      }
    }
    if (process.env.SHOW) console.log(kind, ends);
    expect(ends['text.pdf']).toBe('a file');
    expect(ends['multilingual.pdf']).toBe('a file');
    expect(Object.values(ends).filter((end) => end === 'a file').length).toBeGreaterThanOrEqual(20);
  }, 600_000);

  it('keeps the words, their marks made safe, and writes none of the PDF’s own details', async () => {
    const file = await make(engine, await pdfOf('<h1>Tea &amp; "cakes"</h1><p>1 &lt; 2 and ]]&gt; stay as they are</p>'));
    const parts = sound(file!, main);
    expect(all(parts)).toContain('Tea &amp; &quot;cakes&quot;');
    expect(all(parts)).toContain('1 &lt; 2 and ]]&gt; stay as they are');
    const rich = partsOf((await make(engine, fixture('rich.pdf')))!);
    expect(JSON.stringify(rich)).not.toMatch(/SECRET|example\.org\/|https?:\/\/(?!schemas\.|www\.w3\.org|purl\.)/);
  });

  it('keeps words a later box, picture or highlight covers only in part', async () => {
    const page = `BT /F1 12 Tf 72 700 Td (Partly covered words) Tj ET 0 g 60 690 50 30 re f ${lines('Plain words here')} BT /F1 12 Tf 72 500 Td (Marked words) Tj ET /G gs 1 1 0 rg 60 490 200 30 re f`;
    const file = await craft([{ content: page, extra: (doc, added) => added.node.setExtGState(PDFName.of('G'), doc.context.obj({ Type: 'ExtGState', BM: 'Multiply' })) }]);
    const text = all(partsOf((await make(engine, file))!));
    expect(text).toContain('Partly covered words');
    expect(text).toContain('Marked words');
  });

  it('leaves out words under a box drawn later, and copies white ones', async () => {
    const page = `BT /F1 12 Tf 72 700 Td (Under a box) Tj ET 0 g 60 690 120 30 re f 1 g BT /F1 12 Tf 72 600 Td (White words) Tj ET 0 g ${lines('Plain words here')}`;
    const text = all(partsOf((await make(engine, await craft([page])))!));
    expect(text).not.toContain('Under a box');
    expect(text).toContain('White words');
  });

  it('stops before its output passes its limits', async () => {
    const small = { Word: () => word.makeRun({ pages: 1 }), Excel: () => excel.makeRun({ sheets: 1 }), PowerPoint: () => powerpoint.makeRun({ slides: 1 }) }[kind]!();
    const two = await craft([lines('one'), lines('two')]);
    await expect(small([two], {}, () => {}, tools)).rejects.toMatchObject({ name: 'OutputTooLarge' });
  });

  it('asks for the password a PDF needs', async () => {
    const file = fixture('compress-password.pdf');
    expect(await engine.inspect!(file.slice(), undefined, tools)).toEqual({ kind: 'needs-password' });
    expect(await engine.inspect!(file.slice(), 'wrong', tools)).toEqual({ kind: 'wrong-password' });
  });
});

/** One PDF of the pages of several fixtures. */
async function joined(...names: string[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const name of names) {
    const from = await PDFDocument.load(fixture(name));
    for (const page of await out.copyPages(from, from.getPageIndices())) out.addPage(page);
  }
  return out.save();
}
const pictures = (parts: Record<string, string>) => Object.keys(parts).filter((path) => /\/media\//.test(path)).length;

describe('a PDF with pages of two kinds', () => {
  it('keeps the text pages as words and each scanned page as a picture, with no sheet for one in Excel', async () => {
    const [text, scans] = [await PDFDocument.load(fixture('text.pdf')), await PDFDocument.load(fixture('scanned.pdf'))];
    const file = await joined('text.pdf', 'scanned.pdf');
    const [inWord, inExcel, inPowerpoint] = [partsOf((await make(word, file))!), partsOf((await make(excel, file))!), partsOf((await make(powerpoint, file))!)];
    const [plainWord, plainExcel] = [partsOf((await make(word, fixture('text.pdf')))!), partsOf((await make(excel, fixture('text.pdf')))!)];
    expect(all(inWord)).toBe(all(plainWord));
    expect(pictures(inWord)).toBe(pictures(plainWord) + scans.getPageCount());
    const sheets = (parts: Record<string, string>) => Object.keys(parts).filter((path) => /sheet\d+\.xml$/.test(path)).length;
    expect(sheets(inExcel)).toBe(sheets(plainExcel));
    const slides = Object.keys(inPowerpoint).filter((path) => /slides\/slide\d+\.xml$/.test(path));
    expect(slides).toHaveLength(text.getPageCount() + scans.getPageCount());
    for (let n = 1; n <= scans.getPageCount(); n++) expect(inPowerpoint[`ppt/slides/slide${text.getPageCount() + n}.xml`]).toContain('<p:pic>');
  });

  it('has no words for a page in a font the site ships no character map for, which each page and note says', async () => {
    const file = await joined('text.pdf', 'chinese-unembedded.pdf');
    for (const [, engine] of engines) expect(all(partsOf((await make(engine, file))!)).trim()).toBe(all(partsOf((await make(engine, fixture('text.pdf')))!)).trim());
    expect(await make(word, fixture('chinese-unembedded.pdf'))).toBeUndefined();
    expect(await make(excel, fixture('chinese-unembedded.pdf'))).toBeUndefined();
    for (const id of ['pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint']) {
      expect(registryTools.find((tool) => tool.id === id)!.widget!.resultNotes!.join(' ')).toContain('Some Chinese, Japanese and Korean text cannot be read at all, and is then missing.');
      expect(readFileSync(join(__dirname, `../../src/content/tools/${id}.md`), 'utf8')).toMatch(/Chinese, Japanese and Korean (PDFs|text)/);
    }
  });
});

describe('PDF to Word', () => {
  it('makes headings, lists and tables of the page, which reads back in the same order', async () => {
    const file = (await make(word, await pdfOf('<h1>A report</h1><p>Some words before the list.</p><ol><li>First</li><li>Second</li></ol><table><tr><th>Region</th><th>Amount</th></tr><tr><td>North</td><td>1,250</td></tr><tr><td>South</td><td>900</td></tr></table><p>After the table.</p>')))!;
    const parts = sound(file, 'word/document.xml');
    const tree = readTree(parts['word/document.xml']!, new XmlBudget());
    expect([...under(tree)].filter((each) => each.name === 'tr')).toHaveLength(3);
    expect(parts['word/styles.xml']).toContain('w:val="heading 1"');
    const back = (await read(await make(fromWord, file))).text.replace(/\s+/g, ' ');
    const places = ['A report', 'Some words before', 'First', 'Second', 'Region', 'North', 'South', 'After the table.'].map((each) => back.indexOf(each));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });

  it('keeps a spaced list of labels and amounts row by row, and reads two columns of text one after the other', async () => {
    const at = (x: number, y: number, text: string) => `BT /F1 11 Tf ${x} ${y} Td (${text}) Tj ET`;
    const list = ['Rent', 'Food', 'Travel', 'Water', 'Power', 'Phone'].map((label, index) => at(72, 700 - index * 60, label) + at(420, 700 - index * 60, `${index + 1}25.00`)).join(' ');
    expect(all(partsOf((await make(word, await craft([list])))!)).replace(/\s+/g, '')).toContain('Rent125.00Food225.00Travel325.00');
    const prose = Array.from({ length: 12 }, (_, index) => at(72, 700 - index * 14, `Left side line ${index} of running text`) + at(330, 700 - index * 14, `Right side line ${index} of running text`)).join(' ');
    const text = all(partsOf((await make(word, await craft([prose])))!));
    expect(text.indexOf('Left side line 11')).toBeLessThan(text.indexOf('Right side line 0'));
  });

  it('gives a picture of a page whose letters cannot be read, and no file for scans alone', async () => {
    const parts = partsOf((await make(word, fixture('multilingual.pdf')))!);
    expect(Object.keys(parts).filter((path) => path.startsWith('word/media/')).length).toBeGreaterThanOrEqual(2);
    expect(all(parts)).not.toContain('\uFFFD\uFFFD');
    expect(await make(word, fixture('scanned.pdf'))).toBeUndefined();
  });

  it('keeps what is written in a form field', async () => {
    expect(all(partsOf((await make(word, fixture('form.pdf')))!))).toContain('Sample text');
  });
});

describe('PDF to Excel', () => {
  const sheet = async (html: string) => partsOf((await make(excel, await pdfOf(html)))!)['xl/worksheets/sheet1.xml']!;
  it('puts a table in cells, numbers as numbers, codes and dates as text', async () => {
    const xml = await sheet('<table><tr><th>Item</th><th>Code</th><th>Amount</th></tr><tr><td>Bolts</td><td>007318</td><td>1,250.50</td></tr><tr><td>Nuts</td><td>12345678901234567</td><td>-40</td></tr><tr><td>Pins</td><td>1 Jan 2027</td><td>12%</td></tr></table>');
    for (const value of ['<v>1250.50</v>', '<v>-40</v>', '<v>0.12</v>']) expect(xml).toContain(value);
    for (const text of ['007318', '12345678901234567', '1 Jan 2027', 'Bolts']) expect(words(xml)).toContain(text);
  });

  it('puts a label and its amounts in cells of their own where there are no rules, and keeps a bullet with its words', async () => {
    const at = (x: number, y: number, text: string) => `BT /F1 12 Tf ${x} ${y} Td (${text}) Tj ET`;
    const cells = async (page: string) => [...partsOf((await make(excel, await craft([page])))!)['xl/worksheets/sheet1.xml']!.matchAll(/<c r="([A-Z]+\d+)"[^>]*>(?:<v>([^<]*)|<is><t[^>]*>([^<]*))/g)].map((each) => [each[1], each[2] ?? each[3]]);
    expect(await cells(['Total', '500', '20.50', '520.50'].map((text, index) => at(72 + index * 120, 700, text)).join(' '))).toEqual([['A1', 'Total'], ['B1', '500'], ['C1', '20.50'], ['D1', '520.50']]);
    expect(await cells(at(72, 700, 'Total') + at(300, 700, '500'))).toEqual([['A1', 'Total'], ['B1', '500']]);
    expect(await cells(at(72, 700, '1.') + at(100, 700, 'First point of the list'))).toEqual([['A1', '1. First point of the list']]);
  });

  it('never writes a formula, and marks words that look like one as words', async () => {
    const made = (await make(excel, await pdfOf('<p>=HYPERLINK("https://example.com","x")</p><p>+1+cmd</p><p>@SUM(A1)</p>')))!;
    const parts = sound(made, 'xl/workbook.xml');
    expect(parts['xl/worksheets/sheet1.xml']).not.toMatch(/<f[ >/]/);
    expect(words(parts['xl/worksheets/sheet1.xml']!)).toContain('=HYPERLINK');
    expect(parts['xl/styles.xml']).toContain('quotePrefix="1"');
  });

  it.each([
    ['1,234.50', '1234.50'], ['1,38,420', '138420'], ['(1,200)', '-1200'], ['₹85.50', '85.50'], ['-5', '-5'], ['\u2212 5', '-5'], ['12%', '0.12'], ['0', '0'], ['0.5', '0.5'],
    ['007', undefined], ['1.2.3', undefined], ['12,34', undefined], ['1234567890123456', undefined], ['', undefined], ['-', undefined], ['1e5', undefined], ['₹', undefined],
  ])('reads %s as %s', (text, value) => {
    expect(excel.numberIn(text)?.value).toBe(value);
  });
});

describe('PDF to PowerPoint', () => {
  it('sets words in boxes over a picture drawn without them, or keeps them in the picture when they cannot be read', async () => {
    const parts = sound((await make(powerpoint, await make(fromWord, office('document.docx')) as Uint8Array))!, 'ppt/presentation.xml');
    expect(words(parts['ppt/slides/slide1.xml']!)).toContain('Annual report');
    expect(parts['ppt/slides/slide1.xml']).toContain('<p:pic>');
    // A page of words alone has no picture behind it.
    expect(parts['ppt/slides/slide2.xml']).not.toContain('<p:pic>');
    const scripts = partsOf((await make(powerpoint, fixture('multilingual.pdf')))!);
    expect(words(scripts['ppt/slides/slide1.xml']!)).toBe('');
    expect(scripts['ppt/slides/slide1.xml']).toContain('<p:pic>');
  });

  it('leaves out invisible words, which a scan shows already, and the slides read back', async () => {
    const file = (await make(powerpoint, await craft([`BT 3 Tr /F1 12 Tf 72 700 Td (Not seen) Tj ET BT 0 Tr /F1 12 Tf 72 600 Td (Seen words) Tj ET`])))!;
    expect(all(partsOf(file))).toBe('Seen words');
    expect((await read(await make(fromPowerpoint, file))).text).toContain('Seen words');
  });
});

describe('the shared steps', () => {
  it('names PDF.js’s drawing steps by its own numbers', async () => {
    const { OPS } = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as { OPS: Record<string, number> };
    const theirs: Record<keyof typeof steps, string> = {
      lineWidth: 'setLineWidth', gState: 'setGState', save: 'save', restore: 'restore', transform: 'transform', charSpacing: 'setCharSpacing', wordSpacing: 'setWordSpacing', hScale: 'setHScale', leading: 'setLeading', font: 'setFont',
      renderingMode: 'setTextRenderingMode', rise: 'setTextRise', moveText: 'moveText', leadingMoveText: 'setLeadingMoveText', textMatrix: 'setTextMatrix', nextLine: 'nextLine', showText: 'showText', showSpacedText: 'showSpacedText',
      nextLineShowText: 'nextLineShowText', nextLineSetSpacingShowText: 'nextLineSetSpacingShowText', beginText: 'beginText', fillColorN: 'setFillColorN', strokeColorN: 'setStrokeColorN', strokeRGB: 'setStrokeRGBColor', fillRGB: 'setFillRGBColor',
      shadingFill: 'shadingFill', formBegin: 'paintFormXObjectBegin', formEnd: 'paintFormXObjectEnd', beginGroup: 'beginGroup', endGroup: 'endGroup', beginAnnotation: 'beginAnnotation', endAnnotation: 'endAnnotation', maskImage: 'paintImageMaskXObject',
      maskImageGroup: 'paintImageMaskXObjectGroup', image: 'paintImageXObject', inlineImage: 'paintInlineImageXObject', inlineImageGroup: 'paintInlineImageXObjectGroup', imageRepeat: 'paintImageXObjectRepeat', maskImageRepeat: 'paintImageMaskXObjectRepeat',
      solidMask: 'paintSolidColorImageMask', path: 'constructPath', strokeTransparent: 'setStrokeTransparent', fillTransparent: 'setFillTransparent',
    };
    for (const [name, number] of Object.entries(steps)) expect(OPS[theirs[name as keyof typeof steps]], name).toBe(number);
    // Those whose numbers stand in the two lists of steps that end a path.
    expect([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke, OPS.rawFillPath]).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 94]);
  });

  it('stops a page of too many words or steps, and counts across pages', async () => {
    const file = await craft([Array.from({ length: 50 }, (_, row) => `BT /F1 10 Tf 50 ${750 - row * 12} Td (w${row}) Tj ET`).join('\n')]);
    const doc = await openDocument(file, undefined, tools);
    try {
      await expect(readParts(doc, 1, new PartsBudget({ words: 20 }))).rejects.toMatchObject({ name: 'OutputTooLarge' });
      await expect(readParts(doc, 1, new PartsBudget({ steps: 20 }))).rejects.toMatchObject({ name: 'OutputTooLarge' });
      const twice = new PartsBudget({ words: 80 });
      await readParts(doc, 1, twice);
      await expect(readParts(doc, 1, twice)).rejects.toMatchObject({ name: 'OutputTooLarge' });
    } finally {
      await doc.close();
    }
  });

  const rep = (count: number, each: (place: number) => string) => Array.from({ length: count }, (_, place) => each(place)).join('\n');
  const hostile: [string, (n: number) => [number, number], (n: number) => string][] = [
    ['a page of foot lines', (n) => [595, 240_000 * n + 100], (n) => `BT /F1 2 Tf 50 ${240_000 * n} Td\n${rep(40_000 * n, () => '(abc) Tj 0 -6 Td')} ET`],
    ['very tall words over one line', () => [595, 842], (n) => `0 0 100 1 re f BT /F1 1900 Tf ${rep(10_000 * n, (i) => `1 0 0 1 ${i % 500} ${i % 800} Tm (abc) Tj`)} ET`],
    ['words all in one place', () => [595, 842], (n) => `BT /F1 10 Tf ${rep(10_000 * n, () => '1 0 0 1 50 500 Tm (abc) Tj')} ET`],
    ['long runs of digits beside words', () => [595, 842], (n) => `BT /F1 2 Tf ${rep(10, (i) => `1 0 0 1 10 ${800 - i * 4} Tm 0.01 Tz (${'1'.repeat(20_000 * n)}a) Tj 1 0 0 1 400 ${800 - i * 4} Tm 100 Tz (bcd efg hij klm nop) Tj`)} ET`],
  ];
  it.each(hostile)('%s: ends in good time, whatever the page holds', async (_, size, content) => {
    const timed = async (n: number) => {
      const doc = await PDFDocument.create();
      const { context } = doc;
      const font = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
      const page = doc.addPage(size(n));
      page.node.setFontDictionary(PDFName.of('F1'), font);
      page.node.set(PDFName.of('Contents'), context.register(context.flateStream(content(n))));
      const file = await doc.save();
      const start = performance.now();
      const end = await make(word, file, {}).then(() => 'a file', (error: unknown) => (error as Error).name);
      expect(['a file', 'OutputTooLarge']).toContain(end);
      return performance.now() - start;
    };
    const [once, twice] = [await timed(1), await timed(2)];
    if (process.env.SHOW) console.log(`${Math.round(once)} ms, ${Math.round(twice)} ms`);
    expect(twice).toBeLessThan(3 * once + 1_500);
    expect(twice).toBeLessThan(20_000);
  }, 120_000);

  it('writes no character XML cannot hold, and no more than its room', async () => {
    for (const bad of ['\u0000', '\u0008', '\uFFFE', '\uD800', '<']) expect(safe('a\u0000\u0008\uFFFE\uD800b\t"<&>\'')).not.toContain(bad);
    expect(safe('a<b&c')).toBe('a&lt;b&amp;c');
    const fflate = (await tools.fflate!()) as ConstructorParameters<typeof OfficeFile>[0];
    const file = new OfficeFile(fflate, { xml: 100, pictures: 10 });
    expect(() => file.put('a.xml', 'x'.repeat(200))).toThrow(expect.objectContaining({ name: 'OutputTooLarge' }));
    expect(() => file.picture('a.jpg', new Uint8Array(20))).toThrow(expect.objectContaining({ name: 'OutputTooLarge' }));
  });
});
