// Makes the Office and web page test files in tests/fixtures/office/ (add-office-to-pdf): `node tests/fixtures/make-office.mjs`.
// Each holds words that must never reach a PDF, all starting with SECRET: hidden, deleted, commented, in notes, in the
// details of the file, and in addresses it must not fetch. Two runs give the same bytes.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const here = fileURLToPath(new URL('.', import.meta.url));
const picture = new Uint8Array(readFileSync(`${here}pictures/details.jpg`));
const open = 'http://schemas.openxmlformats.org/';
const office = `${open}officeDocument/2006/relationships`;
const types = 'application/vnd.openxmlformats-officedocument.';
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** The parts as an Office file. `kinds` names each part's content type by its path. */
function pack(name, main, kinds, parts) {
  const relations = `<Relationships xmlns="${open}package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="${main}"/><Relationship Id="rId2" Type="${open}package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const core = `<cp:coreProperties xmlns:cp="${open}package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>SECRETTITLE</dc:title><dc:creator>SECRETAUTHOR</dc:creator></cp:coreProperties>`;
  const all = {
    '[Content_Types].xml': `<Types xmlns="${open}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${Object.entries(kinds).map(([path, kind]) => `<Override PartName="/${path}" ContentType="${types}${kind}+xml"/>`).join('')}</Types>`,
    '_rels/.rels': relations,
    'docProps/core.xml': core,
    ...parts,
  };
  const zipped = zipSync(Object.fromEntries(Object.entries(all).map(([path, data]) => [path, typeof data === 'string' ? strToU8(head + data) : data])), { mtime: new Date(1980, 0, 1) });
  writeFileSync(`${here}office/${name}`, zipped);
}
const links = (...list) => `<Relationships xmlns="${open}package/2006/relationships">${list.map(([id, type, target, away]) => `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"${away ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

// --- A Word document
const w = `xmlns:w="${open}wordprocessingml/2006/main" xmlns:r="${office}" xmlns:wp="${open}drawingml/2006/wordprocessingDrawing" xmlns:a="${open}drawingml/2006/main" xmlns:pic="${open}drawingml/2006/picture"`;
const run = (text, look = '') => `<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const par = (inside, look = '') => `<w:p>${look ? `<w:pPr>${look}</w:pPr>` : ''}${inside}</w:p>`;
const cell = (text, look = '') => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${look}</w:tcPr>${par(run(text))}</w:tc>`;
const drawing = (rel) => `<w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><wp:docPr id="1" name="p"/><a:graphic><a:graphicData uri="${open}drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip ${rel}/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="635000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
pack('document.docx', 'word/document.xml', { 'word/document.xml': 'wordprocessingml.document.main', 'word/styles.xml': 'wordprocessingml.styles', 'word/numbering.xml': 'wordprocessingml.numbering', 'word/header1.xml': 'wordprocessingml.header', 'word/footer1.xml': 'wordprocessingml.footer', 'word/comments.xml': 'wordprocessingml.comments' }, {
  'word/document.xml': `<w:document ${w}><w:body>${[
    par(run('Annual report'), '<w:pStyle w:val="Heading1"/>'),
    par(run('Plain, ') + run('bold', '<w:b/>') + run(' and ') + run('italic words', '<w:i/>') + run('SECRETHIDDEN', '<w:vanish/>') + `<w:del w:id="1" w:author="SECRETREVIEWER"><w:r><w:delText>SECRETDELETED</w:delText></w:r></w:del><w:ins w:id="2" w:author="SECRETREVIEWER">${run(' with a word put in')}</w:ins>` + run('.')),
    par(`<w:hyperlink r:id="rId5">${run('A link', '<w:u w:val="single"/>')}</w:hyperlink><w:commentRangeStart w:id="0"/>${run(' with a comment')}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>`),
    ...['First point', 'Second point'].map((text) => par(run(text), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')),
    `<w:tbl><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:color="000000"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr>${cell('Region')}${cell('Amount')}</w:tr><w:tr>${cell('North')}${cell('1,250')}</w:tr><w:tr>${cell('Over both', '<w:gridSpan w:val="2"/>')}</w:tr></w:tbl>`,
    par(drawing('r:embed="rId6"')),
    par(drawing('r:link="rId7"')),
    par(run('हिन्दी में एक वाक्य। తెలుగు వాక్యం. العربية. 中文测试。')),
    par(`${run('Before the break')}<w:r><w:br w:type="page"/></w:r>`),
    par(run('On the second page')),
  ].join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId3"/><w:footerReference w:type="default" r:id="rId4"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708"/></w:sectPr></w:body></w:document>`,
  'word/_rels/document.xml.rels': links(['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId3', 'header', 'header1.xml'], ['rId4', 'footer', 'footer1.xml'], ['rId5', 'hyperlink', 'https://example.com/a?b=1&amp;c=2', true], ['rId6', 'image', 'media/image1.jpg'], ['rId7', 'image', '/SECRETPICTURE.png', true], ['rId8', 'comments', 'comments.xml']),
  'word/styles.xml': `<w:styles ${w}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>`,
  'word/numbering.xml': `<w:numbering ${w}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  'word/header1.xml': `<w:hdr ${w}>${par(run('Top of every page'))}</w:hdr>`,
  'word/footer1.xml': `<w:ftr ${w}>${par(`${run('Page ')}<w:fldSimple w:instr=" PAGE ">${run('9')}</w:fldSimple>`)}</w:ftr>`,
  'word/comments.xml': `<w:comments ${w}><w:comment w:id="0" w:author="SECRETREVIEWER">${par(run('SECRETCOMMENT'))}</w:comment></w:comments>`,
  'word/media/image1.jpg': picture,
});

// --- An Excel workbook
const main = `xmlns="${open}spreadsheetml/2006/main" xmlns:r="${office}"`;
const text = (ref, value, style = 0) => `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${value}</t></is></c>`;
const number = (ref, value, style = 0) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
pack('workbook.xlsx', 'xl/workbook.xml', { 'xl/workbook.xml': 'spreadsheetml.sheet.main', 'xl/styles.xml': 'spreadsheetml.styles', 'xl/comments1.xml': 'spreadsheetml.comments', ...Object.fromEntries([1, 2, 3].map((each) => [`xl/worksheets/sheet${each}.xml`, 'spreadsheetml.worksheet'])) }, {
  'xl/workbook.xml': `<workbook ${main}><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="SECRETSHEET" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Notes" sheetId="3" r:id="rId3"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': links(...[1, 2, 3].map((each) => [`rId${each}`, 'worksheet', `worksheets/sheet${each}.xml`]), ['rId4', 'styles', 'styles.xml']),
  'xl/styles.xml': `<styleSheet ${main}><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="d mmm yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEEFF"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" fillId="1" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet ${main}><cols><col min="1" max="1" width="18" customWidth="1"/><col min="5" max="5" width="10" hidden="1" customWidth="1"/></cols><sheetData><row r="1">${text('A1', 'Region', 1)}${text('B1', 'Amount', 1)}${text('C1', 'Date', 1)}${text('D1', 'Share', 1)}${text('E1', 'SECRETCOLUMN')}</row><row r="2">${text('A2', 'North')}${number('B2', 138420, 2)}${number('C2', 46024, 3)}${number('D2', 0.25, 4)}</row><row r="3" hidden="1">${text('A3', 'SECRETROW')}</row><row r="4">${text('A4', 'Total')}<c r="B4" s="2"><f>SUM(B2:B3)</f><v>138420</v></c><c r="C4"><f>NOW()</f></c></row></sheetData></worksheet>`,
  'xl/worksheets/_rels/sheet1.xml.rels': links(['rId1', 'comments', '../comments1.xml']),
  'xl/comments1.xml': `<comments ${main}><authors><author>SECRETREVIEWER</author></authors><commentList><comment ref="A2" authorId="0"><text><t>SECRETCOMMENT</t></text></comment></commentList></comments>`,
  'xl/worksheets/sheet2.xml': `<worksheet ${main}><sheetData><row r="1">${text('A1', 'SECRETCELL')}</row></sheetData></worksheet>`,
  'xl/worksheets/sheet3.xml': `<worksheet ${main}><sheetData><row r="1">${text('A1', 'हिन्दी and 中文')}</row></sheetData></worksheet>`,
});

// --- A PowerPoint presentation
const p = `xmlns:p="${open}presentationml/2006/main" xmlns:a="${open}drawingml/2006/main" xmlns:r="${office}"`;
const box = (id, x, y, cx, cy) => [`<p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`, `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`];
const says = (words, size = 2400) => `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="${size}"/><a:t>${words}</a:t></a:r></a:p></p:txBody>`;
const shape = (id, words, place, fill = '', preset = 'rect') => `<p:sp>${box(id, ...place)[0]}<p:spPr>${box(id, ...place)[1]}<a:prstGeom prst="${preset}"><a:avLst/></a:prstGeom>${fill}</p:spPr>${says(words)}</p:sp>`;
const tree = (inside) => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:spTree></p:cSld>`;
const solid = (colour) => `<a:solidFill><a:srgbClr val="${colour}"/></a:solidFill>`;
const inch = 914_400;
pack('slides.pptx', 'ppt/presentation.xml', { 'ppt/presentation.xml': 'presentationml.presentation.main', 'ppt/slideMasters/slideMaster1.xml': 'presentationml.slideMaster', 'ppt/slideLayouts/slideLayout1.xml': 'presentationml.slideLayout', 'ppt/theme/theme1.xml': 'theme', 'ppt/notesSlides/notesSlide1.xml': 'presentationml.notesSlide', ...Object.fromEntries([1, 2, 3].map((each) => [`ppt/slides/slide${each}.xml`, 'presentationml.slide'])) }, {
  'ppt/presentation.xml': `<p:presentation ${p}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst><p:sldSz cx="${10 * inch}" cy="${5.625 * inch}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  'ppt/_rels/presentation.xml.rels': links(['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...[1, 2, 3].map((each) => [`rId${each + 1}`, 'slide', `slides/slide${each}.xml`])),
  'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${p}>${tree('')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
  'ppt/slideMasters/_rels/slideMaster1.xml.rels': links(['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']),
  'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${p}>${tree(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/>${says('SECRETPROMPT')}</p:sp>`)}</p:sldLayout>`,
  'ppt/slideLayouts/_rels/slideLayout1.xml.rels': links(['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']),
  'ppt/theme/theme1.xml': `<a:theme xmlns:a="${open}drawingml/2006/main" name="t"><a:themeElements><a:clrScheme name="t">${Object.entries({ dk1: '000000', lt1: 'FFFFFF', dk2: '1F2933', lt2: 'EEEEEE', accent1: '1A7F5A', accent2: '2F6FB0', accent3: 'B0562F', accent4: '7A5AA8', accent5: '8A7A1F', accent6: '5B6170', hlink: '0B4FA8', folHlink: '6B3FA0' }).map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`).join('')}</a:clrScheme><a:fontScheme name="t"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="t"/></a:themeElements></a:theme>`,
  'ppt/slides/slide1.xml': `<p:sld ${p}>${tree(shape(2, 'Plans for 2026', [inch, inch, 8 * inch, inch]) + shape(3, 'In a shape', [inch, 2.5 * inch, 2 * inch, inch], solid('2F6FB0'), 'ellipse') + `<p:pic><p:nvPicPr><p:cNvPr id="4" name="p"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box(4, 5 * inch, 2.5 * inch, 2 * inch, inch)[1]}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`)}</p:sld>`,
  'ppt/slides/_rels/slide1.xml.rels': links(['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'image', '../media/image1.jpg'], ['rId3', 'notesSlide', '../notesSlides/notesSlide1.xml']),
  'ppt/slides/slide2.xml': `<p:sld ${p} show="0">${tree(shape(2, 'SECRETSLIDE', [inch, inch, 8 * inch, inch]))}</p:sld>`,
  'ppt/slides/_rels/slide2.xml.rels': links(['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']),
  'ppt/slides/slide3.xml': `<p:sld ${p}>${tree(shape(2, 'The last slide, हिन्दी', [inch, inch, 8 * inch, inch]))}</p:sld>`,
  'ppt/slides/_rels/slide3.xml.rels': links(['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']),
  'ppt/notesSlides/notesSlide1.xml': `<p:notes ${p}>${tree(`<p:sp>${box(2, 0, 0, 1, 1)[0]}<p:spPr/>${says('SECRETNOTES')}</p:sp>`)}</p:notes>`,
  'ppt/media/image1.jpg': picture,
});

// --- A saved web page, alone and as the single file browsers save
const inline = `data:image/jpeg;base64,${Buffer.from(picture).toString('base64')}`;
const page = (source) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>SECRETTITLE</title><link rel="stylesheet" href="/SECRETSTYLE.css"><style>.gone { display: none }</style><script>document.title = 'SECRETSCRIPT'; fetch('/SECRETFETCH');</script></head>
<body onload="fetch('/SECRETLOAD')"><!-- SECRETREMARK --><h1>A saved page</h1><p>Plain, <b>bold</b> and <a href="https://example.com/a?b=1&amp;c=2">a link</a>.</p>
<p hidden>SECRETHIDDEN</p><p style="display:none">SECRETSTYLED</p><input type="hidden" value="SECRETVALUE">
<ul><li>First</li><li>Second</li></ul><table><tr><th>Region</th><th>Amount</th></tr><tr><td>North</td><td>1,250</td></tr></table>
<img src="${source}" alt="A picture" width="200"><img src="/SECRETPICTURE.png" alt=""><iframe src="/SECRETFRAME"></iframe><p>हिन्दी में एक वाक्य।</p></body></html>
`;
writeFileSync(`${here}office/page.html`, page(inline));
const mark = '----Part----';
const lines = (bytes) => Buffer.from(bytes).toString('base64').replace(/.{76}/g, '$&\r\n');
writeFileSync(
  `${here}office/page.mhtml`,
  [
    'From: <Saved by Blink>', 'Snapshot-Content-Location: https://example.com/SECRETADDRESS', 'Subject: SECRETTITLE', 'MIME-Version: 1.0', `Content-Type: multipart/related; type="text/html"; boundary="${mark}"`, '', '',
    `--${mark}`, 'Content-Type: text/html', 'Content-Transfer-Encoding: base64', 'Content-Location: https://example.com/', '', lines(Buffer.from(page('https://example.com/picture.jpg'))),
    `--${mark}`, 'Content-Type: image/jpeg', 'Content-Transfer-Encoding: base64', 'Content-Location: https://example.com/picture.jpg', '', lines(picture), `--${mark}--`, '',
  ].join('\r\n'),
);
