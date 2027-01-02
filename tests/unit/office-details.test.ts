// What the Office and web page converters must leave out of the saved bytes, and what they must show in full
// (add-office-to-pdf): the cases the reviews found, each in a small changed copy of a test file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import * as excel from '../../src/engines/tools/excel-to-pdf';
import * as powerpoint from '../../src/engines/tools/powerpoint-to-pdf';
import * as web from '../../src/engines/tools/web-page-to-pdf';
import * as word from '../../src/engines/tools/word-to-pdf';
import { changed, make, partsOf, office, read, utf8 } from './office-helpers';
import { jpegCanvasMaker, tools } from './thumbnail-helpers';

const wordText = partsOf(office('document.docx'))['word/document.xml']!;
const picture = /<w:r><w:drawing>.*?<\/w:drawing><\/w:r>/s.exec(wordText)![0];
const doc = (inside: string, more: Parameters<typeof changed>[1] = {}) => changed('document.docx', { 'word/document.xml': (text) => text.replace(/<w:body>.*<w:sectPr>/s, () => `<w:body>${inside}<w:sectPr>`), ...more });
const par = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const sheet = (inside: string, after = '') => changed('workbook.xlsx', { 'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, () => inside).replace('</worksheet>', () => `${after}</worksheet>`), 'xl/worksheets/sheet3.xml': '<worksheet><sheetData/></worksheet>' });
const slide = (inside: string) => changed('slides.pptx', { 'ppt/slides/slide1.xml': (text) => text.replace(/<p:grpSpPr\/>.*<\/p:spTree>/s, () => `<p:grpSpPr/>${inside}</p:spTree>`) });
const words = (cell: string, text: string) => `<c r="${cell}" t="inlineStr"><is><t>${text}</t></is></c>`;

/** Every picture object in the file as saved, reached by a page or not. */
async function pictures(file: Uint8Array | undefined): Promise<PDFDict[]> {
  const { context } = await PDFDocument.load(file!);
  return context.enumerateIndirectObjects().flatMap(([, each]) => (each instanceof PDFRawStream && each.dict.get(PDFName.of('Subtype')) === PDFName.of('Image') ? [each.dict] : []));
}
const photos = async (file: Uint8Array | undefined) => (await pictures(file)).filter((each) => each.get(PDFName.of('Filter')) === PDFName.of('DCTDecode')).length;

describe('what a Word file hides is not in the saved PDF', () => {
  it('a deleted, a hidden and an unused picture, each of which shows when it is not', async () => {
    expect(await photos(await make(word, doc(`<w:p>${picture}</w:p>`)))).toBe(1);
    for (const hidden of [`<w:p><w:del w:id="1">${picture}</w:del></w:p>`, `<w:p>${picture.replace('<w:r>', '<w:r><w:rPr><w:vanish/></w:rPr>')}</w:p>`]) expect(await photos(await make(word, doc(par('Shown') + hidden)))).toBe(0);
  });

  it('deleted and hidden parts of an equation, and a deleted table cell', async () => {
    const sum = '<w:p><m:oMath><m:r><m:t>x=1</m:t></m:r><w:del w:id="2"><m:r><m:t>SECRETTERM</m:t></m:r></w:del><m:r><w:rPr><w:vanish/></w:rPr><m:t>SECRETVANISHED</m:t></m:r></m:oMath></w:p>';
    const table = `<w:tbl><w:tblGrid/><w:tr><w:tc>${par('Kept')}</w:tc><w:tc><w:tcPr><w:cellDel w:id="3"/></w:tcPr>${par('SECRETCELL')}</w:tc></w:tr></w:tbl>`;
    const { text, inside } = await read(await make(word, doc(sum + table)));
    expect(text).toContain('x=1');
    expect(text).toContain('Kept');
    expect(text + inside).not.toContain('SECRET');
  });

  it('a hidden shape in a group, and a hidden drawing of the older kind', async () => {
    const shape = (hidden: string, text: string) => `<wps:wsp><wps:cNvPr id="9" name="n"${hidden}/><wps:spPr/><wps:txbx><w:txbxContent>${par(text)}</w:txbxContent></wps:txbx></wps:wsp>`;
    const group = `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="3000000" cy="900000"/><wp:docPr id="8" name="g"/><a:graphic><a:graphicData><wpg:wgp>${shape('', 'Seen shape')}${shape(' hidden="1"', 'SECRETSHAPE')}</wpg:wgp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const older = (style: string, text: string) => `<w:p><w:r><w:pict><v:shape style="width:200pt;height:50pt${style}"><v:textbox><w:txbxContent>${par(text)}</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>`;
    const { text, inside } = await read(await make(word, doc(par('Plain') + group + older('', 'Seen older') + older(';visibility:hidden', 'SECRETOLDER'))));
    for (const seen of ['Plain', 'Seen shape', 'Seen older']) expect(text).toContain(seen);
    expect(text + inside).not.toContain('SECRET');
  });
});

describe('what the other files hide is not in the saved PDF', () => {
  it('Excel: a picture wholly in hidden rows or columns', async () => {
    const corner = (name: string, column: number, row: number, room: number) => `<xdr:${name}><xdr:col>${column}</xdr:col><xdr:colOff>${room}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${room}</xdr:rowOff></xdr:${name}>`;
    const relation = (type: string, target: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;
    const book = (column: number, row: number) =>
      changed('workbook.xlsx', {
        'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, `<cols><col min="3" max="3" width="9" hidden="1"/></cols><sheetData><row r="1">${words('A1', 'Seen')}</row><row r="5" hidden="1">${words('A5', 'SECRETROW')}</row></sheetData><drawing r:id="rId1"/>`),
        'xl/worksheets/_rels/sheet1.xml.rels': relation('drawing', '../drawings/drawing1.xml'),
        'xl/drawings/_rels/drawing1.xml.rels': relation('image', '../media/photo.jpg'),
        'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="x" xmlns:a="a" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor>${corner('from', column, row, 0)}${corner('to', column, row, 90000)}<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="p"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill><xdr:spPr/></xdr:pic></xdr:twoCellAnchor></xdr:wsDr>`,
        'xl/media/photo.jpg': new Uint8Array(readFileSync(join(__dirname, '../fixtures/pictures/details.jpg'))),
      });
    expect(await photos(await make(excel, book(0, 1)))).toBe(1);
    expect(await photos(await make(excel, book(2, 1)))).toBe(0);
    expect(await photos(await make(excel, book(0, 4)))).toBe(0);
  });

  it('PowerPoint: words wholly beyond the slide’s edge', async () => {
    const box = (x: number, text: string) => `<p:sp><p:spPr><a:xfrm><a:off x="${x}" y="914400"/><a:ext cx="1828800" cy="914400"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const { text, inside } = await read(await make(powerpoint, slide(box(914400, 'On the slide') + box(-9_144_000, 'SECRETLEFT') + box(91_440_000, 'SECRETRIGHT'))));
    expect(text).toContain('On the slide');
    expect(text + inside).not.toContain('SECRET');
  });

  it('a web page: words hidden by the style sheet are kept, as its page says; those hidden in the markup are not', async () => {
    const { text } = await read(await make(web, utf8('<style>.menu{display:none}</style><p class="menu">Menu words</p><p hidden>SECRETHIDDEN</p><p>Shown</p>'), { paper: 'a4' }));
    expect(text).toContain('Menu words');
    expect(text).not.toContain('SECRET');
  });
});

describe('Excel sheets', () => {
  const clips = (inside: string) => [...inside.matchAll(/([\d.]+) [\d.-]+ ([\d.]+) [\d.]+ re\s+W\s+n/g)].map((each) => Number(each[1]) + Number(each[2]));

  it('shows a title longer than its column, in the last column used, in full', async () => {
    const title = 'A long title that runs on past the only column this sheet uses';
    const { text, inside, pages } = await read(await make(excel, sheet(`<sheetData><row r="1">${words('A1', title)}</row></sheetData>`)));
    expect(text).toContain(title);
    expect(pages).toBe(1);
    // Nothing cuts it: no clip ends left of where the words do (about 300 points).
    for (const right of clips(inside)) expect(right).toBeGreaterThan(330);
  });

  it('carries a title wider than the paper on to the next page', async () => {
    const { text, pages } = await read(await make(excel, sheet(`<sheetData><row r="1">${words('A1', `Start ${'of a very long title '.repeat(40)}end`)}</row></sheetData>`)));
    expect(pages).toBeGreaterThan(1);
    expect(text).toContain('end');
  });

  it('shows a title centred over joined cells on whichever page it stands, and the two halves of one that crosses', async () => {
    const styled = (inside: string, after: string) => changed('workbook.xlsx', { 'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, () => `<cols><col min="1" max="60" width="9"/></cols><sheetData>${inside}</sheetData>${after}`), 'xl/worksheets/sheet3.xml': '<worksheet><sheetData/></worksheet>', 'xl/styles.xml': (text) => text.replace(/<cellXfs.*<\/cellXfs>/s, '<cellXfs><xf/><xf><alignment horizontal="center"/></xf><xf><alignment horizontal="right"/></xf><xf><alignment horizontal="centerContinuous"/></xf></cellXfs>') });
    const numbers = `<row r="2">${'<c><v>7</v></c>'.repeat(46)}</row>`;
    const title = 'Annual report of sales for every region';
    const cell = (at: string, style: number, text: string) => words(at, text).replace('<c ', `<c s="${style}" `);
    const made = async (inside: string, after = '') => {
      const { text } = await read(await make(excel, styled(inside, after)));
      const each = text.split(/--- Page \d+ ---/).slice(1);
      return { pages: each.length, holding: each.flatMap((text, index) => (title.split(' ').some((word) => text.includes(word)) ? [index + 1] : [])) };
    };
    // 46 columns at this width are four pages across, about fifteen on each.
    const joined = await made(`<row r="1">${cell('A1', 1, title)}</row>${numbers}`, '<mergeCells><mergeCell ref="A1:AR1"/></mergeCells>');
    expect(joined.holding).toEqual([2]);
    expect((await made(`<row r="1">${cell('A1', 1, title)}</row>${numbers}`, '<mergeCells><mergeCell ref="A1:AD1"/></mergeCells>')).holding).toEqual([1, 2]);
    // Right-aligned words that begin in the columns of the page before.
    expect((await made(`<row r="1">${cell('Q1', 2, title)}</row>${numbers}`)).holding).toEqual([1, 2]);
    // Centred over the empty cells after it, without joining them.
    expect((await made(`<row r="1">${cell('A1', 3, title)}${'<c s="3"/>'.repeat(43)}</row>${numbers}`)).holding).toEqual([2]);
    // The same where the sheet's numbers end long before the title's place.
    expect((await made(`<row r="1">${cell('A1', 3, title)}${'<c s="3"/>'.repeat(39)}</row><row r="2">${'<c><v>7</v></c>'.repeat(5)}</row>`)).holding).not.toEqual([]);
  });

  it('shows right-aligned words whole when they begin before the first column used', async () => {
    const file = changed('workbook.xlsx', { 'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, () => `<sheetData><row r="1">${words('D1', 'Words much longer than one cell').replace('<c ', '<c s="1" ')}</row></sheetData>`), 'xl/worksheets/sheet3.xml': '<worksheet><sheetData/></worksheet>', 'xl/styles.xml': (text) => text.replace(/<cellXfs.*<\/cellXfs>/s, '<cellXfs><xf/><xf><alignment horizontal="right"/></xf></cellXfs>') });
    const { inside } = await read(await make(excel, file));
    // Nothing is clipped: the words have their room.
    expect(inside).not.toMatch(/re W n/);
  });

  it('leaves no room for rows a filter hides, with words in them or none', async () => {
    const row = (n: number) => (n % 13 === 1 ? `<row r="${n}">${words(`A${n}`, `Row ${n}`)}</row>` : `<row r="${n}" hidden="1">${n % 2 ? words(`A${n}`, 'SECRETROW') : ''}</row>`);
    const { text, pages } = await read(await make(excel, sheet(`<sheetData>${Array.from({ length: 400 }, (_, index) => row(index + 1)).join('')}</sheetData>`)));
    expect(text).toContain('Row 1');
    expect(text).toContain('Row 391');
    expect(text).not.toContain('SECRET');
    expect(pages).toBe(1);
  });
});

it('puts a word that draws in colours of its own, such as an emoji, in as a colour picture that is clear around it', async () => {
  // A canvas whose font draws everything in red, so the test does not need a colour font on the machine.
  const red: typeof tools = {
    ...tools,
    canvas: async () => ({
      ...jpegCanvasMaker,
      pixels: (...given: Parameters<typeof jpegCanvasMaker.pixels>) => {
        const data = jpegCanvasMaker.pixels(...given);
        for (let at = 0; at < data.length; at += 4) if (data[at + 3]! > 0) data[at] = 255;
        return data;
      },
    }),
  };
  const [file] = await word.run([doc(par('Good 😀 day'))], {}, () => {}, red);
  const colour = (await pictures(file)).filter((each) => each.get(PDFName.of('ColorSpace')) === PDFName.of('DeviceRGB'));
  expect(colour).toHaveLength(1);
  expect(colour[0]!.get(PDFName.of('SMask'))).toBeDefined();
  // The letter itself, as its two UTF-16 numbers, is in the layer that is searched and copied.
  expect((await read(file)).inside).toContain('d83dde00');
});
