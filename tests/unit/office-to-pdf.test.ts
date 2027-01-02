// Word, Excel, PowerPoint and saved web pages to PDF (add-office-to-pdf): what goes into the PDF, what must never, what is
// turned away, and that a crafted file ends in good time.
import { describe, expect, it } from 'vitest';
import * as excel from '../../src/engines/tools/excel-to-pdf';
import * as powerpoint from '../../src/engines/tools/powerpoint-to-pdf';
import * as web from '../../src/engines/tools/web-page-to-pdf';
import * as word from '../../src/engines/tools/word-to-pdf';
import { looksAccepted } from '../../src/widget/accept';
import { changed, make, office, read, reading, utf8, type ToPdf } from './office-helpers';

const a4 = { paper: 'a4' };
const cases: [string, string, ToPdf, Record<string, unknown>][] = [
  ['Word', 'document.docx', word, {}],
  ['Excel', 'workbook.xlsx', excel, {}],
  ['PowerPoint', 'slides.pptx', powerpoint, {}],
  ['a web page', 'page.html', web, a4],
  ['a web page with its pictures', 'page.mhtml', web, a4],
];

describe.each(cases)('%s to PDF', (_, name, engine, options) => {
  it('reads the file and makes a sound PDF, the same bytes on two runs, leaving the file as it was', async () => {
    const file = office(name);
    expect(await reading(engine, file)).toEqual({ kind: 'ready', pages: 1 });
    const [first, second] = [await make(engine, file, options), await make(engine, file, options)];
    expect(first).toEqual(second);
    expect(file).toEqual(office(name));
  });

  it('holds nothing the file hides, no name, no date and no address it did not show', async () => {
    const { text, inside } = await read(await make(engine, office(name), options));
    expect(text).not.toContain('SECRET');
    // Strings are written as plain bytes, as two-byte letters, or in hexadecimal.
    for (const form of ['SECRET', [...'SECRET'].join('\0'), Buffer.from('SECRET').toString('hex'), Buffer.from([...'SECRET'].join('\0')).toString('hex')]) expect(inside.toLowerCase()).not.toContain(form.toLowerCase());
    expect(inside).not.toMatch(/\/(?:Author|CreationDate|ModDate|Title|JavaScript|Launch|EmbeddedFile)\b/);
    // The photo's own details: its camera and place.
    expect(inside).not.toMatch(/Exif|xpacket/);
  });

  it('holds its picture once, and words in other scripts can be found', async () => {
    const made = await read(await make(engine, office(name), options));
    expect(made.text).toContain('हिन्दी');
    if (name !== 'workbook.xlsx') expect(made.inside.match(/\/Filter \/DCTDecode/g)).toHaveLength(1);
  });
});

describe('what each keeps', () => {
  it('Word: words, their order, lists, tables, header, footer, pages and links', async () => {
    const { text, inside, pages } = await read(await make(word, office('document.docx')));
    expect(pages).toBe(2);
    for (const words of ['Annual report', 'Plain, bold and italic words with a word put in.', 'A link with a comment', '1. First point', '2. Second point', 'Over both', 'Page 1', 'Page 2', 'On the second page']) expect(text.replace(/\s+/g, ' ')).toContain(words);
    expect(text.match(/Top of every page/g)).toHaveLength(2);
    expect(inside).toContain('(https://example.com/a?b=1&c=2)');
  });

  it('Excel: each sheet on a page, numbers in their formats, and no formula worked out', async () => {
    const { text, pages } = await read(await make(excel, office('workbook.xlsx')));
    expect(pages).toBe(2);
    for (const words of ['Region', '138,420.00', '2 Jan 2026', '25%', 'Total']) expect(text).toContain(words);
    expect(text).not.toMatch(/SUM|NOW/);
  });

  it('PowerPoint: a page a slide, in the slide’s shape', async () => {
    const { text, inside, pages } = await read(await make(powerpoint, office('slides.pptx')));
    expect(pages).toBe(2);
    expect(text).toContain('Plans for 2026');
    expect(text).toContain('The last slide');
    expect(inside).toMatch(/\/MediaBox \[\s*0\s+0\s+720\s+405\s*\]/);
  });

  it('a web page: headings, lists, tables and links, on the paper asked for', async () => {
    const { text, inside } = await read(await make(web, office('page.html'), { paper: 'letter' }));
    for (const words of ['A saved page', 'Plain, bold and a link.', 'First', 'Region', '1,250']) expect(text).toContain(words);
    expect(inside).toMatch(/\/MediaBox \[\s*0\s+0\s+612\s+792\s*\]/);
    await expect(make(web, office('page.html'), { paper: 'a5' })).rejects.toThrow('paper');
  });

  it('gives no file when there is nothing to convert', async () => {
    const empty = changed('document.docx', { 'word/document.xml': (text) => text.replace(/<w:body>.*<w:sectPr>.*<\/w:sectPr>/s, '<w:body><w:p/>') });
    expect(await make(word, empty)).toBeUndefined();
    expect(await make(excel, changed('workbook.xlsx', { 'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>', 'xl/worksheets/sheet3.xml': '<worksheet><sheetData/></worksheet>' }))).toBeUndefined();
    expect(await make(web, utf8('<html><body><script>document.write("words")</script></body></html>'), a4)).toBeUndefined();
  });
});

describe('what is turned away', () => {
  const old = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Uint8Array(600)]);
  it('an older kind or one with a password, another Office kind, a broken file, and a file too large inside', async () => {
    for (const [name, engine] of [['document.docx', word], ['workbook.xlsx', excel], ['slides.pptx', powerpoint]] as const) {
      expect(await reading(engine, old)).toEqual({ kind: 'unsupported', reason: 'old-office' });
      for (const other of ['document.docx', 'workbook.xlsx', 'slides.pptx']) if (other !== name) expect(await reading(engine, office(other))).toEqual({ kind: 'unsupported', reason: 'other-office' });
      expect(await reading(engine, office(name).slice(0, -40))).toEqual({ kind: 'damaged' });
      const bytes = office(name);
      // A byte of the packed data changed: the sum no longer fits, or the data does not unpack.
      bytes[bytes.length >> 1]! ^= 0xff;
      await reading(engine, bytes).then(async (outcome) => {
        if (outcome.kind === 'ready') await make(engine, bytes).catch((error: Error) => expect(['FileDamaged', 'Error']).toContain(error.name));
      });
    }
    expect(await reading(word, changed('document.docx', { '[Content_Types].xml': `<Types>${' '.repeat(65 * 1024 * 1024)}</Types>` }))).toEqual({ kind: 'unsupported', reason: 'large-office' });
  });

  it('a Safari web archive, and a file that is not text', async () => {
    expect(await reading(web, utf8('bplist00 and more'))).toEqual({ kind: 'unsupported', reason: 'web-archive' });
    expect(await reading(web, new Uint8Array(400))).toEqual({ kind: 'damaged' });
  });

  it('takes each by its first bytes, and a text file is still a text file', () => {
    const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    expect(looksAccepted(office('document.docx'), [type])).toBe(true);
    expect(looksAccepted(old, [type])).toBe(true);
    expect(looksAccepted(utf8('%PDF-1.7'), [type])).toBe(false);
    for (const name of ['page.html', 'page.mhtml']) expect(looksAccepted(office(name).slice(0, 1024), ['text/html'])).toBe(true);
    expect(looksAccepted(office('document.docx'), ['text/html'])).toBe(false);
    for (const text of ['From: a letter\nDear all', '<not> a page']) expect(looksAccepted(utf8(text), ['text/plain'])).toBe(true);
  });
});

describe('crafted files', () => {
  const body = (inside: string) => (text: string) => text.replace(/<w:body>.*<w:sectPr>/s, () => `<w:body>${inside}<w:sectPr>`);
  const doc = (inside: string, more: Parameters<typeof changed>[1] = {}) => changed('document.docx', { 'word/document.xml': body(inside), ...more });
  const sheet = (inside: string) => changed('workbook.xlsx', { 'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, () => inside) });
  const slide = (inside: string) => changed('slides.pptx', { 'ppt/slides/slide1.xml': (text) => text.replace(/<p:grpSpPr\/>.*<\/p:spTree>/s, () => `<p:grpSpPr/>${inside}</p:spTree>`) });
  const p = '<w:p><w:r><w:t>a</w:t></w:r></w:p>';
  const picture = /<w:r><w:drawing>.*?<\/w:drawing><\/w:r>/s;
  const rows = (count: number, cells: string) => `<sheetData>${`<row>${cells}</row>`.repeat(count)}</sheetData>`;
  const styles = (format: string) => `<numFmts><numFmt numFmtId="164" formatCode="${format}"/></numFmts><cellXfs><xf/><xf numFmtId="164"/></cellXfs>`;
  /** A sheet of its own rows, words and styles, in place of the workbook's. */
  const strings = (words: string[], inside: string, style = '<cellXfs><xf/></cellXfs>') =>
    changed('workbook.xlsx', {
      'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, () => (inside.startsWith('<sheetData>') ? inside : `<sheetData>${inside}</sheetData>`)),
      'xl/styles.xml': (text) => text.replace(/(<styleSheet[^>]*>).*<\/styleSheet>/s, (_, open: string) => `${open}${style}</styleSheet>`),
      'xl/sharedStrings.xml': `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${words.map((each) => `<si><t xml:space="preserve">${each}</t></si>`).join('')}</sst>`,
      'xl/_rels/workbook.xml.rels': (text) => (text.includes('sharedStrings') ? text : text.replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')),
      '[Content_Types].xml': (text) => (text.includes('sharedStrings') ? text : text.replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')),
    });
  const number = '<w:p><w:fldSimple w:instr="PAGE"/></w:p>';
  const pages = (count: number) => '<w:p><w:r><w:t>a</w:t><w:br w:type="page"/></w:r></w:p>'.repeat(count);
  const header = (inside: string) => ({ 'word/header1.xml': (text: string) => text.replace(/(<w:hdr[^>]*>).*<\/w:hdr>/s, (_, open: string) => `${open}${inside}</w:hdr>`) });
  const frame = '<a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm>';
  /** One slide shown many times, over a layout of this. */
  const slides = (count: number, layout: string) => changed('slides.pptx', { 'ppt/presentation.xml': (text) => text.replace(/<p:sldIdLst>.*<\/p:sldIdLst>/s, `<p:sldIdLst>${'<p:sldId id="256" r:id="rId2"/>'.repeat(count)}</p:sldIdLst>`), 'ppt/slideLayouts/slideLayout1.xml': (text) => text.replace('</p:spTree>', () => `${layout}</p:spTree>`) });
  /** Many shapes on a slide that take their look from one of the layout's. */
  const shapes = (count: number, kind: string, look: string) => {
    const shape = (name: string, own: string) => `<p:${name}><p:nvSpPr><p:cNvPr id="9" name="x"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="77"/></p:nvPr></p:nvSpPr><p:spPr>${own}</p:spPr></p:${name}>`;
    return changed('slides.pptx', { 'ppt/slideLayouts/slideLayout1.xml': (text) => text.replace('</p:spTree>', () => `${shape('sp', frame + look)}</p:spTree>`), 'ppt/slides/slide1.xml': (text) => text.replace('</p:spTree>', () => `${shape(kind, '').repeat(count)}</p:spTree>`) });
  };
  /** A workbook of this many sheets, each its own part, with these defined names. */
  const books = (count: number, names: string) => changed('workbook.xlsx', {
    'xl/_rels/workbook.xml.rels': (text) => text.replace('</Relationships>', () => `${Array.from({ length: count }, (_, at) => `<Relationship Id="q${at}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/z${at}.xml"/>`).join('')}</Relationships>`),
    'xl/workbook.xml': (text) => text.replace(/<sheets>.*<\/sheets>/s, () => `<sheets>${Array.from({ length: count }, (_, at) => `<sheet name="S" sheetId="${at + 1}" r:id="q${at}"/>`).join('')}</sheets><definedNames>${names}</definedNames>`),
    ...Object.fromEntries(Array.from({ length: count }, (_, at) => [`xl/worksheets/z${at}.xml`, '<worksheet><sheetData><row><c><v>1</v></c></row></sheetData></worksheet>'])),
  });
  /** Many shapes on a slide whose words' size share comes from one of the layout's. */
  const longSetting = (count: number, share: string) => {
    const shape = (own: string, words: string) => `<p:sp><p:nvSpPr><p:cNvPr id="9" name="x"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="77"/></p:nvPr></p:nvSpPr><p:spPr>${own}</p:spPr><p:txBody>${words}</p:txBody></p:sp>`;
    return changed('slides.pptx', { 'ppt/slideLayouts/slideLayout1.xml': (text) => text.replace('</p:spTree>', () => `${shape(frame, `<a:bodyPr><a:normAutofit fontScale="${share}"/></a:bodyPr>`)}</p:spTree>`), 'ppt/slides/slide1.xml': (text) => text.replace('</p:spTree>', () => `${shape('', '<a:p><a:r><a:t>a</a:t></a:r></a:p>').repeat(count)}</p:spTree>`) });
  };
  const files: [string, ToPdf, Record<string, unknown>, (n: number) => Uint8Array][] = [
    ['many paragraphs', word, {}, (n) => doc(p.repeat(200_000 * n))],
    ['many runs in one paragraph', word, {}, (n) => doc(`<w:p>${'<w:r><w:t>a b </w:t></w:r>'.repeat(200_000 * n)}</w:p>`)],
    ['one long word', word, {}, (n) => doc(`<w:p><w:r><w:t>${'a'.repeat(4_000_000 * n)}</w:t></w:r></w:p>`)],
    ['one long word in another script', word, {}, (n) => doc(`<w:p><w:r><w:t>${'ह'.repeat(100_000 * n)}</w:t></w:r></w:p>`)],
    ['styles in a ring and a long chain', word, {}, (n) => doc(p.replace('<w:p>', '<w:p><w:pPr><w:pStyle w:val="s0"/></w:pPr>').repeat(1_000), { 'word/styles.xml': (text) => text.replace('</w:styles>', `${Array.from({ length: 20_000 * n }, (_, i) => `<w:style w:type="paragraph" w:styleId="s${i}"><w:basedOn w:val="s${(i + 1) % (20_000 * n)}"/></w:style>`).join('')}</w:styles>`) })],
    ['a table of many cells', word, {}, (n) => doc(`<w:tbl><w:tblGrid/>${`<w:tr>${`<w:tc>${p}</w:tc>`.repeat(50)}</w:tr>`.repeat(1_000 * n)}</w:tbl>`)],
    ['one cell of many paragraphs', word, {}, (n) => doc(`<w:tbl><w:tblGrid/><w:tr><w:tc>${p.repeat(25_000 * n)}</w:tc></w:tr></w:tbl>`)],
    ['one cell of many tall paragraphs', word, {}, (n) => doc(`<w:tbl><w:tblGrid/><w:tr><w:tc>${p.replace('<w:p>', '<w:p><w:pPr><w:spacing w:line="10000" w:lineRule="exact"/></w:pPr>').repeat(25_000 * n)}</w:tc></w:tr></w:tbl>`)],
    ['tables in tables', word, {}, (n) => doc('<w:tbl><w:tr><w:tc>'.repeat(60 * n) + p + '</w:tc></w:tr></w:tbl>'.repeat(60 * n))],
    ['one picture many times', word, {}, (n) => doc(`<w:p>${picture.exec(new TextDecoder().decode(changedText()))![0].repeat(10_000 * n)}</w:p>`)],
    ['tabs', word, {}, (n) => doc(`<w:p><w:pPr><w:tabs>${Array.from({ length: 1_000 }, (_, i) => `<w:tab w:val="left" w:pos="${i * 20}"/>`).join('')}</w:tabs></w:pPr>${'<w:r><w:tab/><w:t>a</w:t></w:r>'.repeat(50_000 * n)}</w:p>`)],
    ['many cells in a sheet', excel, {}, (n) => sheet(`<sheetData>${Array.from({ length: 20_000 * n }, (_, row) => `<row r="${row + 1}">${`<c><v>1234.5</v></c>`.repeat(10)}</row>`).join('')}</sheetData>`)],
    ['a cell in the last corner', excel, {}, () => sheet('<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="1048576"><c r="XFD1048576"><v>1</v></c></row></sheetData>')],
    ['many joined cells', excel, {}, (n) => sheet(`<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><mergeCells>${Array.from({ length: 20_000 * n }, (_, i) => `<mergeCell ref="A${i * 2 + 1}:C${i * 2 + 2}"/>`).join('')}</mergeCells>`)],
    ['a number format that writes the words many times', excel, {}, (n) => strings(['a'.repeat(32_767)], rows(1_000 * n, '<c t="s" s="1"><v>0</v></c>'), styles('@'.repeat(255)))],
    ['a number format of many commas', excel, {}, (n) => strings(['a'], rows(1_000 * n, '<c s="1"><v>1</v></c>'.repeat(200)), styles(`&quot;${','.repeat(240)}x&quot;0`))],
    ['a cell of nothing but line ends', excel, {}, (n) => strings([`${'\n'.repeat(32_766)}a`], rows(500 * n, '<c t="s"><v>0</v></c>'))],
    ['a cell of nothing but unseen signs', excel, {}, (n) => strings([`${'\u200b'.repeat(32_766)}a`], rows(10_000 * n, '<c t="s"><v>0</v></c>'))],
    ['a sheet whose pages are nearly all empty', excel, {}, (n) => sheet(`<cols><col min="1" max="16384" width="255"/></cols><sheetData><row ht="409"><c r="A1"><v>1</v></c></row>${Array.from({ length: 50_000 * n }, (_, i) => `<row ht="409"><c r="XFD${i + 2}"><v>1</v></c></row>`).join('')}</sheetData>`)],
    ['a sheet of very wide rows', excel, {}, (n) => sheet(`<cols><col min="1" max="16384" width="255"/></cols>${rows(4 * n, '<c><v>1</v></c>'.repeat(16_384))}`)],
    ['a border with much else in it', excel, {}, (n) => strings(['a'], Array.from({ length: 50 * n }, (_, row) => `<row>${Array.from({ length: 1_000 }, (_, i) => `<c s="${row * 1_000 + i}"><v>1</v></c>`).join('')}</row>`).join(''), `<fonts><font/></fonts><fills><fill/></fills><borders><border>${'<z/>'.repeat(300_000)}</border></borders><cellXfs>${'<xf borderId="0"/>'.repeat(50_000 * n)}</cellXfs>`)],
    ['a very long sheet name in a header', excel, {}, (n) => changed('workbook.xlsx', { 'xl/workbook.xml': (text) => text.replace('name="Sales"', `name="${'S'.repeat(500_000 * n)}"`), 'xl/worksheets/sheet1.xml': (text) => text.replace(/<cols>.*<\/sheetData>/s, `<sheetData>${'<row ht="409"><c><v>1</v></c></row>'.repeat(2_000)}</sheetData><headerFooter><oddHeader>${'&amp;A'.repeat(200)}</oddHeader></headerFooter>`) })],
    ['a numbered header of many empty paragraphs', word, {}, (n) => doc(pages(500 * n), header(`${number}${'<w:p/>'.repeat(50_000)}`))],
    ['a numbered header of unseen signs', word, {}, (n) => doc(pages(500 * n), header(`${number}<w:p><w:r><w:t>${'\u200b'.repeat(500_000)}</w:t></w:r></w:p>`))],
    ['a header of many empty paragraphs', word, {}, (n) => doc(pages(2_000 * n), header('<w:p/>'.repeat(100_000)))],
    ['a table under a master with much else in it', powerpoint, {}, (n) => changed('slides.pptx', { 'ppt/slideMasters/slideMaster1.xml': (text) => text.replace('</p:sldMaster>', `<p:txStyles><p:otherStyle>${'<a:z/>'.repeat(100_000)}</p:otherStyle></p:txStyles></p:sldMaster>`), 'ppt/slides/slide1.xml': (text) => text.replace('</p:spTree>', () => `<p:graphicFrame><p:xfrm><a:off x="0" y="0"/><a:ext cx="7315200" cy="914400"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblPr/><a:tblGrid>${'<a:gridCol w="1000"/>'.repeat(10)}</a:tblGrid>${`<a:tr h="100">${'<a:tc><a:txBody><a:p/></a:txBody></a:tc>'.repeat(10)}</a:tr>`.repeat(200 * n)}</a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree>`) })],
    ['a numbered header of hidden signs', word, {}, (n) => doc(pages(20 * n), header(`${number}<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>${'\uf041'.repeat(5_000_000)}</w:t></w:r></w:p>`))],
    ['a layout of much that is not drawn, on many slides', powerpoint, {}, (n) => slides(1_000 * n, '<p:x/>'.repeat(300_000))],
    ['a layout of many empty runs, on many slides', powerpoint, {}, (n) => slides(150 * n, `<p:sp><p:spPr>${frame}</p:spPr><p:txBody><a:p>${'<a:r/>'.repeat(300_000)}</a:p></p:txBody></p:sp>`)],
    ['a colour changed many times, taken by many shapes', powerpoint, {}, (n) => shapes(500 * n, 'sp', `<a:solidFill><a:srgbClr val="2F6FB0">${'<a:shade val="99999"/>'.repeat(200_000)}</a:srgbClr></a:solidFill>`)],
    ['an outline of many steps, taken by many shapes', powerpoint, {}, (n) => shapes(500 * n, 'cxnSp', `<a:custGeom><a:pathLst><a:path w="1" h="1">${'<a:moveTo><a:pt x="0" y="0"/></a:moveTo>'.repeat(49_000)}</a:path></a:pathLst></a:custGeom>`)],
    ['many kinds of header, taken over by many sections', word, {}, (n) => doc(Array.from({ length: 1_000 * n }, (_, at) => `<w:p><w:pPr><w:sectPr>${at > 0 ? '' : Array.from({ length: 100_000 }, (_, kind) => `<w:headerReference w:type="t${kind}" r:id="rId3"/>`).join('')}</w:sectPr></w:pPr></w:p>`).join(''))],
    ['many defined names, on many sheets', excel, {}, (n) => books(500 * n, '<definedName name="ABCDEFGHIJKLMNOPQRSTUVWXYZ"/>'.repeat(300_000))],
    ['a graded fill of many changed colours, taken by many shapes', powerpoint, {}, (n) => shapes(10_000 * n, 'sp', `<a:gradFill><a:gsLst>${`<a:gs pos="1"><a:srgbClr val="2F6FB0">${'<a:shade val="99999"/>'.repeat(64)}</a:srgbClr></a:gs>`.repeat(64)}</a:gsLst></a:gradFill>`)],
    ['a very long setting, taken by many shapes', powerpoint, {}, (n) => longSetting(10_000 * n, `${'9'.repeat(40_000_000)}%`)],
    ['line ends in set-out text', web, a4, (n) => utf8(`<pre>a${'\n'.repeat(5_000_000 * n)}b</pre>`)],
    ['a very long address for every link', web, a4, (n) => utf8(`<base href="http://e.com/${'a'.repeat(60_000)}/">${'<a href="x">a</a>'.repeat(25_000 * n)}`)],
    ['a number format that turns back', excel, {}, (n) => changed('workbook.xlsx', { 'xl/styles.xml': (text) => text.replace('d mmm yyyy', `${'#,'.repeat(2_000 * n)}${'0'.repeat(2_000 * n)}x`) })],
    ['many shapes', powerpoint, {}, (n) => slide('<p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="star5"/></p:spPr><p:txBody><a:p><a:r><a:t>ab</a:t></a:r></a:p></p:txBody></p:sp>'.repeat(5_000 * n))],
    ['groups in groups', powerpoint, {}, (n) => slide(`${'<p:grpSp><p:grpSpPr/>'.repeat(100 * n)}${'</p:grpSp>'.repeat(100 * n)}`)],
    ['tags never closed', web, a4, (n) => utf8('<div><b><p>a'.repeat(100_000 * n))],
    ['tags closed that were never opened', web, a4, (n) => utf8(`${'<i>'.repeat(200)}${'a</b></p></div>'.repeat(100_000 * n)}`)],
    ['signs that begin nothing', web, a4, (n) => utf8(`${'<'.repeat(500_000 * n)}${'&#'.repeat(500_000 * n)}<!-- ${'-'.repeat(500_000 * n)}`)],
    ['a tag of many attributes', web, a4, (n) => utf8(`<p ${Array.from({ length: 100_000 * n }, (_, i) => `a${i}=b`).join(' ')}>a</p>`)],
    ['a table of many columns', web, a4, (n) => utf8(`<table>${`<tr>${'<td>a'.repeat(200)}`.repeat(200 * n)}</table>`)],
    ['cells over many rows', web, a4, (n) => utf8(`<table>${'<tr><td rowspan=60000 colspan=900>a'.repeat(500 * n)}</table>`)],
    ['many parts', web, a4, (n) => utf8(`MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="b"\r\n\r\n${'--b\r\nContent-Type: image/png\r\n\r\n\r\n'.repeat(50_000 * n)}--b\r\nContent-Type: text/html\r\n\r\n<p>a</p>\r\n--b--`)],
  ];
  function changedText(): Uint8Array {
    let found = '';
    changed('document.docx', { 'word/document.xml': (text) => (found = text) });
    return utf8(found);
  }

  it.each(files)('%s: ends with a file, or a stop it names, in good time', async (name, engine, options, build) => {
    const timed = async (n: number) => {
      const file = build(n);
      const start = performance.now();
      let end = 'a file';
      try {
        const outcome = await reading(engine, file);
        if (outcome.kind !== 'ready') end = `${outcome.kind}`;
        else if ((await make(engine, file, options)) === undefined) end = 'no file';
      } catch (error) {
        end = (error as Error).name;
      }
      return { time: performance.now() - start, end };
    };
    const [once, twice] = [await timed(1), await timed(2)];
    if (process.env.SHOW) console.log(`${name}: ${once.end} ${Math.round(once.time)} ms, ${twice.end} ${Math.round(twice.time)} ms`);
    for (const { end } of [once, twice]) expect(['a file', 'no file', 'unsupported', 'damaged', 'OutputTooLarge', 'FileDamaged']).toContain(end);
    expect(twice.time).toBeLessThan(3.5 * once.time + 1_500);
    expect(twice.time).toBeLessThan(30_000);
  }, 120_000);
});
