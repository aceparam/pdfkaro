// Redact PDF, what lies under a box and is stored for another page too (add-picture-tools, design decision 6): a word
// covered on one page must not stay in the file through a page that shares its drawing, picture or form, or holds a copy.

import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { boxOnPage } from '../../src/engines/covered';
import { run } from '../../src/engines/tools/redact-pdf';
import type { EngineTools } from '../../src/engines/types';
import type { Fflate } from '../../src/engines/zlib';
import { decryptAesCbcKey as decryptAesCbc, inflateStreamKey as inflateStream } from './listing-estimate-helpers';
import { findWord, pdfFrom, secret } from './redact-helpers';
import { jsonOf, texts } from './stamp-helpers';
import { tools as drawingTools } from './thumbnail-helpers';

const tools = { ...drawingTools, inflateStream, decryptAesCbc };
const redact = async (file: Uint8Array, place = { page: 1, left: 5000, top: 5000, width: 35000, height: 9000 }) =>
  (await run([file.slice()], { places: [place], passwords: [] }, () => {}, tools))[0]!;
const joined = async (bytes: Uint8Array) => (await texts(bytes)).map((items) => items.join(''));

type Parts = Record<number, string | [string, string]>;
/** Two pages, 3 and 4, with these page keys, and the objects given from 10 up. */
const two = (left: string, right: string, more: Parts, shared = '/Resources 5 0 R') =>
  pdfFrom(
    {
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: `<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] ${shared} >>`,
      3: `<< /Type /Page /Parent 2 0 R ${left} >>`,
      4: `<< /Type /Page /Parent 2 0 R ${right} >>`,
      5: '<< /Font << /F1 6 0 R >> /XObject << /X 10 0 R /Y 11 0 R /Z 14 0 R >> >>',
      6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      ...more,
    },
    '/Root 1 0 R',
  );
const spreadText = `BT /F1 24 Tf 60 750 Td (${secret}) Tj ET BT /F1 24 Tf 700 750 Td (RIGHT PAGE) Tj ET`;
const halves = ['/MediaBox [0 0 1190 842] /CropBox [0 0 595 842]', '/MediaBox [0 0 1190 842] /CropBox [595 0 1190 842]'] as const;
/** A picture whose data holds the word, so finding the word is finding the picture. Its rows are 10 grey pixels. */
const picture = (word: string) => ['/Type /XObject /Subtype /Image /Width 10 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8', word + '0123456789'] as [string, string];
const form = (more: string, data: string) => [`/Type /XObject /Subtype /Form /BBox [0 0 1190 842] ${more}`, data] as [string, string];

describe('what a box covers does not stay through another page', () => {
  const none = { 10: picture('ABCDEFGHIJ'), 11: picture('KLMNOPQRST'), 14: picture('UVWXYZABCD') };
  const cases: [string, Uint8Array][] = [
    ['one drawing, two crops of it', two(`${halves[0]} /Contents 12 0 R`, `${halves[1]} /Contents 12 0 R`, { ...none, 12: ['', spreadText] })],
    ['one drawing, two papers', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [595 0 1190 842] /Contents 12 0 R', { ...none, 12: ['', spreadText] })],
    ['one scan of the spread, two papers', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [595 0 1190 842] /Contents 13 0 R', { ...none, 10: picture(secret), 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q'], 13: ['', 'q 1190 0 0 842 0 0 cm /X Do Q '] })],
    ['one scan of the spread, moved over on a page of the same size', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: picture(secret), 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q'], 13: ['', 'q 1190 0 0 842 -595 0 cm /X Do Q'] })],
    ['a form, its place set in two steps and its own matrix', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: form('/Matrix [0.5 0 0 0.5 0 0] /Resources 5 0 R', spreadText), 12: ['', 'q 2 0 0 2 100 0 cm 1 0 0 1 -50 0 cm /X Do Q'], 13: ['', 'q 2 0 0 2 -595 0 cm /X Do Q'] })],
    ['a picture inside a form on one page, alone on the other', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: form('/Resources << /XObject << /In 11 0 R >> >>', 'q 1190 0 0 842 0 0 cm /In Do Q'), 11: picture(secret), 12: ['', '/X Do'], 13: ['', 'q 1190 0 0 842 -595 0 cm /Y Do Q'] })],
    ['a picture in a form with no resources of its own', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: form('', 'q 1190 0 0 842 0 0 cm /Y Do Q'), 11: picture(secret), 12: ['', '/X Do'], 13: ['', 'q 1190 0 0 842 -595 0 cm /Y Do Q'] })],
    ['a second copy of the scan, stored apart', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: picture(secret), 11: picture(secret), 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q'], 13: ['', 'q 1190 0 0 842 -595 0 cm /Y Do Q'] })],
    ['a second copy of the drawing, stored apart', two(`${halves[0]} /Contents 12 0 R`, `${halves[1]} /Contents 13 0 R`, { ...none, 12: ['', spreadText], 13: ['', spreadText] })],
    ['an annotation drawing', two('/MediaBox [0 0 595 842] /Annots [<< /Type /Annot /Subtype /Stamp /Rect [0 0 595 842] /AP << /N 10 0 R >> >>]', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: form('/Resources 5 0 R', spreadText), 13: ['', 'q 1 0 0 1 -595 0 cm /X Do Q'] })],
    ['a copy of the scan that gives its width through a reference', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 20: '10', 10: picture(secret), 11: ['/Type /XObject /Subtype /Image /Width 20 0 R /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8', secret + '0123456789'], 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q'], 13: ['', 'q 1190 0 0 842 -595 0 cm /Y Do Q'] })],
    ['words between the first and last of three streams', two(`${halves[0]} /Contents [12 0 R 13 0 R 15 0 R]`, `${halves[1]} /Contents [16 0 R 13 0 R 17 0 R]`, { ...none, 12: ['', 'BT /F1 24 Tf 60 750 Td [(a)'], 13: ['', `(${secret})`], 15: ['', '(b)] TJ ET'], 16: ['', 'BT /F1 24 Tf 700 750 Td [(c)'], 17: ['', '(d)] TJ ET'] })],
    ['a scan that says it is a picture only through a reference', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 20: '/Image', 10: ['/Type /XObject /Subtype 20 0 R /Width 10 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8', secret + '0123456789'], 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q'], 13: ['', 'q 1190 0 0 842 -595 0 cm /X Do Q'] })],
    ['a form that says so only through references', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 20: '21 0 R', 21: '/Form', 10: ['/Type /XObject /Subtype 20 0 R /BBox [0 0 1190 842] /Resources 5 0 R', spreadText], 12: ['', '/X Do'], 13: ['', 'q 1 0 0 1 -595 0 cm /X Do Q'] })],
    ['a drawing that cannot be read with certainty', two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...none, 10: picture(secret), 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q Unknown'], 13: ['', 'q 1190 0 0 842 -595 0 cm /X Do Q'] })],
  ];
  it.each(cases)('%s', async (_, file) => {
    expect((await findWord(file, secret)).length).toBeGreaterThan(0);
    const output = await redact(file);
    expect(await findWord(output, secret)).toEqual([]);
    expect(await joined(output)).toEqual(['', '']);
  });

  it('a packed scan shared by both halves is gone whole', async () => {
    const data = deflateSync(Buffer.from(secret + '0123456789')).toString('latin1');
    const scan = ['/Type /XObject /Subtype /Image /Width 10 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', data] as [string, string];
    const output = await redact(two(`${halves[0]} /Contents 12 0 R`, `${halves[1]} /Contents 13 0 R`, { ...none, 10: scan, 12: ['', 'q 1190 0 0 842 0 0 cm /X Do Q'], 13: ['', 'q 1190 0 0 842 0 0 cm /X Do Q 1 w'] }));
    const { objects } = await jsonOf(output);
    const images = Object.values(objects).filter((each) => each.stream?.dict['/Subtype'] === '/Image').map((each) => each.stream!.dict['/Filter']);
    expect(images).toEqual(['/DCTDecode', '/DCTDecode']);
  });
});

describe('a page that shares nothing a box touches stays text', () => {
  const logo = 'q 50 0 0 50 20 20 cm /X Do Q';
  const pages = (first: string, second: string, more: Parts = {}) =>
    two('/MediaBox [0 0 595 842] /Contents [15 0 R 12 0 R 16 0 R]', '/MediaBox [0 0 595 842] /Contents [15 0 R 13 0 R 16 0 R]', {
      10: picture('ABCDEFGHIJ'),
      11: picture('KLMNOPQRST'),
      14: picture('UVWXYZABCD'),
      12: ['', first],
      13: ['', second],
      15: ['', 'q'],
      16: ['', 'Q'],
      ...more,
    });
  it('with a logo, saved states and a font in common', async () => {
    const output = await redact(pages(`BT /F1 24 Tf 60 750 Td (${secret}) Tj ET ${logo}`, `BT /F1 24 Tf 60 750 Td (STAYS TEXT) Tj ET ${logo}`));
    expect(await joined(output)).toEqual(['', 'STAYS TEXT']);
    expect(await findWord(output, secret)).toEqual([]);
  });
  it('with the same instructions for a scan of its own on each page, tags numbered the same', async () => {
    const same = '/Figure <</MCID 0>> BDC q 595 0 0 842 0 0 cm /Scan Do Q EMC';
    const page = (contents: number, scan: number) => `/MediaBox [0 0 595 842] /Contents ${contents} 0 R /Resources << /XObject << /Scan ${scan} 0 R >> >>`;
    const output = await redact(two(page(12, 10), page(13, 11), { 10: picture(secret), 11: picture('KEPTSCANOK'), 14: picture('UVWXYZABCD'), 12: ['', same], 13: ['', same] }));
    expect(await findWord(output, secret)).toEqual([]);
    expect(await findWord(output, 'KEPTSCANOK')).not.toEqual([]);
  });
});

it('keeps the font of a form on a page without a box, named through a reference or lent to a soft mask', async () => {
  const text = 'BT /F1 24 Tf 60 750 Td (MASK WORDS) Tj ET';
  const page = '/MediaBox [0 0 595 842] /Contents';
  const fonts = async (file: Uint8Array) => Object.values((await jsonOf(await redact(file))).objects).filter((each) => (each.value as Record<string, unknown> | undefined)?.['/BaseFont'] === '/Helvetica').length;
  const more = { 10: picture('ABCDEFGHIJ'), 11: picture('KLMNOPQRST'), 14: picture('UVWXYZABCD'), 12: ['', '0 0 1 1 re f'] as [string, string] };
  expect(await fonts(two(`${page} 12 0 R`, `${page} 13 0 R`, { ...more, 20: '/Form', 10: ['/Type /XObject /Subtype 20 0 R /BBox [0 0 595 842] /Resources << /Font << /F1 6 0 R >> >>', text], 13: ['', '/X Do'] }))).toBe(1);
  const masked = '/Resources << /Font << /F1 6 0 R >> /ExtGState << /G << /SMask << /S /Luminosity /G 10 0 R >> >> >> >>';
  expect(await fonts(two(`${page} 12 0 R`, `${page} 13 0 R ${masked}`, { ...more, 10: form('/Group << /S /Transparency >>', text), 13: ['', '/G gs 0 0 9 9 re f'] }))).toBe(1);
});

it('leaves what the page says it leaves: a copy that differs, and letters a font holds as pictures', async () => {
  const plain = { 10: picture('ABCDEFGHIJ'), 11: picture('KLMNOPQRST'), 14: picture('UVWXYZABCD') };
  const copy = await redact(two(`${halves[0]} /Contents 12 0 R`, `${halves[1]} /Contents 13 0 R`, { ...plain, 12: ['', spreadText], 13: ['', `${spreadText} `] }));
  expect(await findWord(copy, secret)).not.toEqual([]);
  const type3 = '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1 1] /FontMatrix [1 0 0 1 0 0] /FirstChar 65 /LastChar 66 /Widths [1 1] /Encoding << /Differences [65 /a /b] >> /CharProcs << /a 21 0 R /b 22 0 R >> /Resources << /XObject << /In 10 0 R >> >> >>';
  const font = await redact(two('/MediaBox [0 0 595 842] /Contents 12 0 R', '/MediaBox [0 0 595 842] /Contents 13 0 R', { ...plain, 6: type3, 10: picture(secret), 21: ['', '1 0 d0 /In Do'], 22: ['', '1 0 d0 0 0 1 1 re f'], 12: ['', 'BT /F1 90 Tf 60 750 Td (A) Tj ET'], 13: ['', 'BT /F1 90 Tf 60 750 Td (B) Tj ET'] }));
  expect(await findWord(font, secret)).not.toEqual([]);
});

it('puts a box in the page\'s own units, whichever way the page is turned', () => {
  const place = { left: 1000, top: 2000, width: 3000, height: 4000 };
  const page = (turn: 0 | 90 | 180 | 270, unit = 1) => ({ turn, unit, box: [100, 200, 400, 700] as [number, number, number, number], width: 0, height: 0 });
  expect(boxOnPage(place, page(0))).toEqual([110, 640, 140, 680]);
  expect(boxOnPage(place, page(90))).toEqual([120, 210, 160, 240]);
  expect(boxOnPage(place, page(180))).toEqual([360, 220, 390, 260]);
  expect(boxOnPage(place, page(270))).toEqual([340, 660, 380, 690]);
  expect(boxOnPage(place, page(0, 2))).toEqual([105, 670, 120, 690]);
});

it('stays small on pages that share one long list of colour spaces', async () => {
  const [count, spaces] = [1_000, 10_000];
  const ids = Array.from({ length: count }, (_, at) => 10 + at);
  const file = pdfFrom(
    {
      1: '<< /Type /Catalog /Pages 2 0 R >>',
      2: `<< /Type /Pages /Count ${count} /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}] /MediaBox [0 0 100 100] /Resources 4 0 R >>`,
      3: ['', 'BI /W 1 /H 1 /BPC 8 /CS /G ID a EI'],
      4: '<< /ColorSpace 5 0 R >>',
      5: `<<${Array.from({ length: spaces }, (_, at) => `/C${at} 6 0 R`).join('')}>>`,
      6: '[/CalGray << /WhitePoint [1 1 1] >>]',
      ...Object.fromEntries(ids.map((id) => [id, '<</Type/Page/Parent 2 0 R/Contents 3 0 R>>'])),
    },
    '/Root 1 0 R',
  );
  // Planned with no box, as a box on this one drawing would make every page a picture.
  const { planKept, readNames } = await import('../../src/engines/kept-pages');
  const { readPages } = await import('../../src/engines/pages');
  const { plainCopy, freshQpdf } = await import('../../src/engines/plain');
  const { readRawStreams } = await import('../../src/engines/qpdf-json');
  const { plain } = await plainCopy(tools, file.slice(), '');
  const { pages, objects, trailer, max } = await readPages(tools, plain, { objects: true });
  const fflate = (await (drawingTools as EngineTools).fflate!()) as Fflate;
  const names = await readNames(pages, () => true, objects!, (batches) => readRawStreams(() => freshQpdf(tools, plain), [], batches), fflate.Inflate);
  const planned = planKept(pages, () => true, objects!, trailer, max, names);
  // Two million names in all, then the rest are in doubt: 200 pages here, not a thousand.
  expect(planned.unsure.size).toBeGreaterThanOrEqual(count - 200);
}, 60_000);
