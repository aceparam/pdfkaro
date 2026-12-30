// Shared by Redact PDF's tests: a file that says its hidden word in every place a PDF can, and a search that finds a
// word anywhere in a file, whatever holds it.

import { makeQpdf } from './stamp-helpers';

/** The word the tests hide. It is in no fixture and no program's name. */
export const secret = 'ZANZIBARQX';

/** A PDF written by hand from its objects' text, with a plain cross-reference table. A `[dict, data]` pair is a stream. */
export function pdfFrom(objects: Record<number, string | [string, string]>, trailer: string): Uint8Array {
  let text = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
  const offsets = new Map<number, number>();
  const numbers = Object.keys(objects).map(Number).sort((a, b) => a - b);
  for (const number of numbers) {
    offsets.set(number, text.length);
    const body = objects[number]!;
    text += Array.isArray(body)
      ? `${number} 0 obj\n<<${body[0]} /Length ${body[1].length}>>\nstream\n${body[1]}\nendstream\nendobj\n`
      : `${number} 0 obj\n${body}\nendobj\n`;
  }
  const size = numbers[numbers.length - 1]! + 1;
  const table = text.length;
  text += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let number = 1; number < size; number++) {
    const offset = offsets.get(number);
    text += offset === undefined ? '0000000000 00000 f \n' : `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  text += `trailer\n<< /Size ${size} ${trailer} >>\nstartxref\n${table}\n%%EOF\n`;
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

const utf16 = (word: string) => `<FEFF${[...word].map((letter) => letter.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;

/** Where page 2 of `secretFile` shows its word, in points from the page's top left, with room around it. */
export const secretPlace = { page: 2, left: 6000, top: 6000, width: 30000, height: 9000 };

/**
 * Three pages. Page 2 shows the secret as text, in a form, in a field and in a comment's drawing. Pages 1 and 3 never
 * show it, but the file repeats it in every other place: details, XMP, bookmarks, names, attachments, scripts, tags,
 * layers, page labels, saved private data, comments, field values, links, and resources that all the pages share.
 */
export function secretFile(): Uint8Array {
  const page = (contents: number, more: string) => `<< /Type /Page /Parent 2 0 R /Contents ${contents} 0 R ${more} >>`;
  return pdfFrom(
    {
      1: `<< /Type /Catalog /Pages 2 0 R /Outlines 10 0 R /Metadata 12 0 R /AcroForm 13 0 R /StructTreeRoot 16 0 R /MarkInfo << /Marked true >> /Names << /Dests 20 0 R /EmbeddedFiles 21 0 R /JavaScript 24 0 R >>
           /PageLabels << /Nums [0 << /P (${secret}-) /S /D >>] >> /OpenAction << /S /JavaScript /JS (app.alert\\("${secret}"\\)) >> /OCProperties 25 0 R /PieceInfo << /App << /Private (${secret}) >> >> /Threads [28 0 R] /AF [22 0 R]
           /ViewerPreferences << /DisplayDocTitle true >> /Lang (en) /URI << /Base (https://example.org/${secret}/) >> >>`,
      2: `<< /Type /Pages /Count 3 /Kids [3 0 R 4 0 R 5 0 R] /MediaBox [0 0 595 842] /Resources 6 0 R /Title (${secret}) >>`,
      3: page(7, `/Annots [30 0 R 31 0 R 32 0 R 33 0 R] /Metadata 12 0 R /PieceInfo << /App << /Private (${secret}) >> >> /B [29 0 R] /StructParents 0`),
      4: page(8, `/Annots [34 0 R 35 0 R] /Thumb 40 0 R /StructParents 1`),
      5: page(9, `/Rotate 90 /AF [22 0 R] /AA << /O << /S /JavaScript /JS (${secret}) >> >>`),
      6: '<< /Font << /F1 41 0 R /F2 42 0 R >> /XObject << /Shared 43 0 R /Hidden 44 0 R /Picture 45 0 R >> /Properties << /Layer 26 0 R /Words 46 0 R >> /ExtGState << /GS1 47 0 R >> /Pattern << /P1 48 0 R >> >>',
      7: ['', 'BT /F1 24 Tf 60 750 Td (OPEN ONE) Tj ET q /Shared Do Q /OC /Layer BDC BT /F1 12 Tf 60 500 Td (LAYER WORDS) Tj ET EMC'],
      8: ['', `BT /F1 24 Tf 70 740 Td (${secret}) Tj ET /Hidden Do /Picture Do /GS1 gs /Span /Words BDC EMC /Pattern cs /P1 scn 300 300 50 50 re f`],
      9: ['', 'BT /F1 24 Tf 60 750 Td (OPEN THREE) Tj ET'],
      10: '<< /Type /Outlines /First 11 0 R /Last 11 0 R /Count 1 >>',
      11: `<< /Title ${utf16(secret)} /Parent 10 0 R /Dest [3 0 R /Fit] >>`,
      12: ['/Type /Metadata /Subtype /XML', `<x:xmpmeta xmlns:x="adobe:ns:meta/"><title>${secret}</title></x:xmpmeta>`],
      13: `<< /Fields [14 0 R] /DR << /Font << /F1 41 0 R >> >> /DA (/F1 12 Tf 0 g) /XFA (${secret}) >>`,
      14: `<< /FT /Tx /T (person ${secret}) /TU (${secret}) /V (${secret}) /DV (${secret}) /Kids [32 0 R 34 0 R] >>`,
      16: '<< /Type /StructTreeRoot /K [17 0 R] /ParentTree << /Nums [0 [17 0 R] 1 [17 0 R]] >> >>',
      17: `<< /Type /StructElem /S /P /P 16 0 R /Pg 3 0 R /K 0 /ActualText (${secret}) /Alt (${secret}) /T (${secret}) >>`,
      20: `<< /Names [(${secret}) [4 0 R /Fit]] >>`,
      21: `<< /Names [(${secret}.txt) 22 0 R] >>`,
      22: `<< /Type /Filespec /F (${secret}.txt) /UF (${secret}.txt) /EF << /F 23 0 R >> >>`,
      23: ['/Type /EmbeddedFile', `attached ${secret}`],
      24: `<< /Names [(a) << /S /JavaScript /JS (var word = "${secret}";) >>] >>`,
      25: `<< /OCGs [26 0 R 27 0 R] /D << /Name (${secret}) /Order [(${secret}) 26 0 R] /OFF [27 0 R] >> >>`,
      26: `<< /Type /OCG /Name (${secret} layer) /Usage << /CreatorInfo << /Creator (${secret}) >> >> >>`,
      27: `<< /Type /OCG /Name (hidden ${secret}) >>`,
      28: `<< /Type /Thread /F 29 0 R /I << /Title (${secret}) >> >>`,
      29: '<< /Type /Bead /T 28 0 R /N 29 0 R /V 29 0 R /P 4 0 R /R [0 0 100 100] >>',
      // Page 1: a comment with a clean drawing, a link to the web, a field box with a clean drawing, a link by name.
      30: `<< /Type /Annot /Subtype /Square /Rect [300 600 400 650] /P 3 0 R /Contents (about ${secret}) /T (${secret}) /RC (<p>${secret}</p>) /AP << /N 50 0 R /D 51 0 R >> /Popup 33 0 R >>`,
      31: `<< /Type /Annot /Subtype /Link /Rect [60 740 200 780] /Border [0 0 0] /Contents (${secret}) /A << /S /URI /URI (https://example.org/open) /Next << /S /JavaScript /JS (${secret}) >> >> >>`,
      32: '<< /Type /Annot /Subtype /Widget /Rect [60 640 260 660] /P 3 0 R /Parent 14 0 R /AP << /N 52 0 R >> >>',
      33: `<< /Type /Annot /Subtype /Popup /Rect [0 0 10 10] /Parent 30 0 R /Contents (${secret}) >>`,
      34: '<< /Type /Annot /Subtype /Widget /Rect [70 710 270 730] /P 4 0 R /Parent 14 0 R /AP << /N 51 0 R >> >>',
      35: `<< /Type /Annot /Subtype /Link /Rect [70 700 270 730] /A << /S /URI /URI (https://example.org/${secret}) >> >>`,
      40: ['/Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', 'T'],
      41: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      42: `<< /Type /Font /Subtype /Type1 /BaseFont /${secret}+Times >>`,
      // A form every page may draw: its own resources are the shared list, and it carries private data.
      43: [`/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources 6 0 R /PieceInfo << /App << /Private (${secret}) >> >> /LastModified (${secret}) /Metadata 12 0 R /StructParent 3 /Name /${secret}`, 'BT /F1 10 Tf 60 40 Td (LETTERHEAD) Tj ET'],
      44: ['/Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources 6 0 R', `BT /F1 12 Tf 70 700 Td (${secret} again) Tj ET`],
      45: [`/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Metadata 12 0 R`, 'P'],
      46: `<< /ActualText (${secret}) >>`,
      47: `<< /Type /ExtGState /CA 1 /Private (${secret}) >>`,
      48: ['/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 50 50] /XStep 50 /YStep 50 /Resources 6 0 R', `BT /F1 5 Tf (${secret}) Tj ET`],
      50: ['/Type /XObject /Subtype /Form /BBox [0 0 100 50]', '1 0 0 RG 4 w 2 2 96 46 re S'],
      51: ['/Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /F1 41 0 R >> >>', `BT /F1 12 Tf 2 5 Td (${secret}) Tj ET`],
      52: ['/Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /F1 41 0 R >> >>', 'BT /F1 12 Tf 2 5 Td (FIELD WORDS) Tj ET'],
      60: `<< /Title (${secret}) /Author ${utf16(secret)} /Subject (${secret}) /Keywords (${secret}) >>`,
    },
    '/Root 1 0 R /Info 60 0 R /ID [<00112233445566778899aabbccddeeff> <00112233445566778899aabbccddeeff>]',
  );
}

/** Every way the tests look for a word: plain letters, two bytes a letter, and each as hexadecimal digits. */
function shapesOf(word: string): string[] {
  const plain = word;
  const wide = [...word].map((letter) => `\0${letter}`).join('');
  const little = [...word].map((letter) => `${letter}\0`).join('');
  const hex = (text: string) => [...text].map((letter) => letter.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return [plain, wide, little, hex(plain), hex(wide)];
}

/**
 * Where a word is found in a file, whatever holds it: in the file's own bytes, in its bytes once qpdf has unpacked every
 * stream and object stream, and in each string and stream of qpdf's own list of its objects, once decoded. Letters are
 * compared without regard to case, with white space left out.
 */
export async function findWord(bytes: Uint8Array, word: string): Promise<string[]> {
  const found: string[] = [];
  const shapes = shapesOf(word.toLowerCase());
  const look = (where: string, text: string) => {
    const lower = text.toLowerCase();
    const tight = lower.replace(/[\s]/g, '');
    if (shapes.some((shape) => lower.includes(shape) || tight.includes(shape))) found.push(where);
  };
  look('the file as stored', Buffer.from(bytes).toString('latin1'));
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const open = qpdf.call(['--qdf', '--object-streams=disable', '--stream-data=uncompress', '--decode-level=all', '/in.pdf', '/open.pdf']);
  if (open.code !== 0 && open.code !== 3) throw new Error(`qpdf exit ${open.code}`);
  look('the file unpacked', Buffer.from(qpdf.read('/open.pdf')).toString('latin1'));
  const lister = await makeQpdf();
  lister.write('/in.pdf', bytes);
  const listed = lister.call(['--json=2', '--json-key=qpdf', '--json-stream-data=inline', '--decode-level=all', '/in.pdf', '/out.json']);
  if (listed.code !== 0 && listed.code !== 3) throw new Error(`qpdf exit ${listed.code}`);
  const objects = (JSON.parse(new TextDecoder().decode(lister.read('/out.json'))) as { qpdf: [unknown, Record<string, unknown>] }).qpdf[1];
  const walk = (where: string, value: unknown): void => {
    if (typeof value === 'string') {
      if (value.startsWith('b:')) look(where, Buffer.from(value.slice(2), 'hex').toString('latin1'));
      look(where, value);
    } else if (Array.isArray(value)) value.forEach((each) => walk(where, each));
    else if (typeof value === 'object' && value !== null) {
      for (const [key, each] of Object.entries(value)) {
        look(where, key);
        if (key === 'data' && typeof each === 'string') look(`${where} data`, Buffer.from(each, 'base64').toString('latin1'));
        else walk(where, each);
      }
    }
  };
  for (const [id, entry] of Object.entries(objects)) walk(id, entry);
  return found;
}
