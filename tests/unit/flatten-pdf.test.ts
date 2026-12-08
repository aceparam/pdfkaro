// Flatten PDF: the plan on files written by hand for every case it must judge, and the engine on every file in the
// shared test set, each result read back by qpdf and by PDF.js's legacy build. Markers that a result must not keep
// start SECRET; the ones it keeps are named where they are expected.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { flattenFlags, inspect, limits, makeInspect, makeRun, refusedSentence, type Limits } from '../../src/engines/tools/flatten-pdf';
import { daFont } from '../../src/engines/fields';
import { OutputLimit } from '../../src/engines/qpdf';
import { failureKind, splitWalked } from '../../src/workers/worker-core';
import { pdf, stream, picture, redPixels, watchFetch, dictionaries } from './resize-helpers';
import { jsonOf, makeQpdf, qpdfOn, texts } from './stamp-helpers';
import { decodedText, fixture, flatten, fontObjects, fontPlaceCases, fontPlaceForm, form, holds, look, planOf, repeatedSquare, sharedList, textWidget, tools, utf16Zoe } from './flatten-helpers';

const password = 'open-sesame';

const fetched = watchFetch();
afterAll(() => {
  fetched.restore();
  expect(fetched.calls).toEqual([]);
});

/** Bounds as built, with some made smaller for a test. */
const smaller = (changes: Partial<Limits>): Limits => ({ ...limits, ...changes });

describe('the /DA rule', () => {
  it('takes numbers, one font and size, and at most one grey, RGB or CMYK colour, in any order, within 256 bytes', () => {
    expect(daFont('/Helv 12 Tf 0 g')).toBe('Helv');
    expect(daFont('0 0 1 rg /TiRo 0 Tf')).toBe('TiRo');
    expect(daFont(' /Helv  9.5 Tf\n0 0 0 1 k ')).toBe('Helv');
    for (const bad of ['', '0 g', '/Helv 12 Tf /Helv 10 Tf', '/Helv 12 Tf 0 g 1 g', '/GS0 gs /Helv 12 Tf', '/Helv 12 Tf /Im0 Do', '1 0 0 1 0 0 cm /Helv 12 Tf', '/Helv Tf', '/Helv 12 12 Tf', '/Helv 12 Tf 0 0 g', '/Helv 12 Tf BI /W 1 ID x EI', '(x) /Helv 12 Tf', '/He#20lv 12 Tf', '/Helv 12 Tf 0']) {
      expect(daFont(bad), bad).toBeUndefined();
    }
    expect(daFont(`/Helv 12 Tf ${'0 '.repeat(130)}`)).toBeUndefined();
    expect(daFont(`${' '.repeat(240)}/Helv 1 Tf`)).toBe('Helv');
    expect(daFont(`${' '.repeat(260)}/Helv 1 Tf`)).toBeUndefined();
  });
});

describe('the plan: widgets qpdf would draw itself', { timeout: 60_000 }, () => {
  const one = (extra: string, options: { need?: boolean; font?: string; acro?: string } = {}) => form([textWidget(extra)], { annots: '6 0 R', fields: '6 0 R', ...options });

  it('draws a plain one-line field in a WinAnsi Helvetica', async () => {
    expect(await planOf(one('/V (Filled value Caf\\351)'))).toMatchObject({ kind: 'flatten', drawnWidgets: 1, setNeed: false });
  });

  it('turns away each field it cannot draw as a reader shows it', async () => {
    const cases: [string, Uint8Array][] = [
      ['a password field with a value', one('/Ff 8192 /V (SECRET-PASSWORD)')],
      ['a password field with no value', one('/Ff 8192')],
      ['several lines', one('/Ff 4096 /V (a)')],
      ['a comb', one('/Ff 16777216 /MaxLen 5 /V (12345)')],
      ['centred', one('/Q 1 /V (a)')],
      ['right-aligned through /AcroForm', one('/V (a)', { acro: '/Q 2' })],
      ['rich text', one('/V (a) /RV (<body>a</body>)')],
      ['a format script', one('/V (a) /AA << /F << /S /JavaScript /JS (x) >> >>')],
      ['a letter outside Western European', one('/V <FEFF005A0061017C00F3>')],
      ['Hindi', one('/V <FEFF0928092E0938094D09240947>')],
      ['a line break in a one-line field', one('/V (a\\nb)')],
      ['text qpdf gives only as bytes', one('/V <9F8D7F>')],
      ['a font the form lacks', one('/V (a) /DA (/Nope 12 Tf 0 g)')],
      ['a symbolic font', one('/V (a)', { font: '/BaseFont /ZapfDingbats' })],
      ['a font with its own differences', one('/V (a)', { font: '/Encoding << /Differences [65 /B] >>' })],
      ['an accent in a font with no WinAnsi encoding', one('/V (Caf\\351)', { font: '' })],
      ['a straight quote in a font with no WinAnsi encoding', one("/V (it's)", { font: '/Encoding /StandardEncoding' })],
      ['a /DA with graphics state', one('/V (a) /DA (/GS0 gs /Helv 12 Tf 0 g)')],
      ['a /DA over 256 bytes', one(`/V (a) /DA (${' '.repeat(250)}/Helv 12 Tf 0 g)`)],
      ['an /Ff that is negative', one('/Ff -1 /V (a)')],
      ['an /Ff past 32 bits', one('/Ff 4294967296 /V (a)')],
      ['an /Ff that is not whole', one('/Ff 1.5 /V (a)')],
      ['a value over 32,767 characters', one(`/V (${'a'.repeat(32_768)})`)],
    ];
    for (const [label, bytes] of cases) expect(await planOf(bytes), label).toEqual({ kind: 'doubt', doubt: 'widget' });
  });

  it('checks every /Opt string of a list box, export and display alike', async () => {
    const list = (opt: string) => form([textWidget(`/FT /Ch /Opt [${opt}] /V (One)`)], { annots: '6 0 R', fields: '6 0 R' });
    expect(await planOf(list('(One) (Two)'))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(list('[(one) (One)] [(two) <FEFF0928>]'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(list('[<FEFF0928> (One)]'))).toEqual({ kind: 'doubt', doubt: 'widget' });
  });

  it('judges a widget through its own /Parent (P1) and an orphan widget no /Fields reaches (P2)', async () => {
    const p1 = form(
      ['<< /FT /Tx /T (A) /Kids [8 0 R] >>', '<< /FT /Tx /T (B) /Ff 8192 /V (SECRETPWKIDS) >>', '<< /Type /Annot /Subtype /Widget /Parent 7 0 R /Rect [20 20 200 44] /P 3 0 R /F 4 >>'],
      { annots: '8 0 R', fields: '6 0 R' },
    );
    const p2 = form([textWidget('/Ff 8192 /V (SECRETORPHAN)')], { annots: '6 0 R', fields: '' });
    for (const bytes of [p1, p2]) {
      expect(await planOf(bytes)).toEqual({ kind: 'doubt', doubt: 'widget' });
      expect(await inspect(bytes, undefined, tools)).toEqual({ kind: 'unsupported' });
      await expect(flatten(bytes)).rejects.toThrow(refusedSentence);
    }
    // An orphan with nothing unusual is turned away too: qpdf would draw what no reader lists.
    expect(await planOf(form([textWidget('/V (a)')], { annots: '6 0 R', fields: '' }))).toEqual({ kind: 'doubt', doubt: 'widget' });
  });

  it('turns away a widget whose /Parent chain loops', async () => {
    const bytes = form(['<< /Parent 7 0 R /FT /Tx >>', '<< /Parent 6 0 R >>', '<< /Type /Annot /Subtype /Widget /Parent 6 0 R /Rect [0 0 1 1] /P 3 0 R /F 4 >>'], { annots: '8 0 R', fields: '6 0 R' });
    // The full-name count meets the loop first (fix-flatten-full-names, decision 1): turned away with the same words.
    expect(await planOf(bytes)).toEqual({ kind: 'doubt', doubt: 'full-names' });
    expect(await inspect(bytes, undefined, tools)).toEqual({ kind: 'unsupported' });
  });

  it('asks qpdf to draw fields when a field with a value has no drawing, and then judges every text field', async () => {
    expect(await planOf(one('/V (a)', { need: false }))).toMatchObject({ kind: 'flatten', setNeed: true });
    expect(await planOf(form([textWidget('/V (Caf\\351) /AP << /N 7 0 R >>'), look()], { annots: '6 0 R', fields: '6 0 R', need: false }))).toMatchObject({ kind: 'flatten', setNeed: false, drawnWidgets: 0 });
    // Not asked, and every field drawn: a Hindi value in its own drawing is drawn as it is.
    const own = form([textWidget('/V <FEFF0928092E> /AP << /N 7 0 R >>'), look('0 0 0')], { annots: '6 0 R', fields: '6 0 R', need: false });
    expect(await planOf(own)).toMatchObject({ kind: 'flatten', setNeed: false });
    // Asked: the same field is drawn again by qpdf, so it is turned away.
    const asked = form([textWidget('/V <FEFF0928092E> /AP << /N 7 0 R >>'), look('0 0 0')], { annots: '6 0 R', fields: '6 0 R', need: true });
    expect(await planOf(asked)).toEqual({ kind: 'doubt', doubt: 'widget' });
  });

  it('turns away a check box that is on with no drawing for its state, and not one that is off', async () => {
    const box = (state: string, ap = '') => form([`<< /Type /Annot /Subtype /Widget /FT /Btn /T (c) /V ${state} /AS ${state} /Rect [20 20 38 38] /P 3 0 R /F 4 ${ap} >>`, look()], { annots: '6 0 R', fields: '6 0 R', need: false });
    expect(await planOf(box('/Yes'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(box('/Yes', '/AP << /N << /Off 7 0 R >> >>'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(box('/Yes', '/AP << /N << /Yes 7 0 R /Off 7 0 R >> >>'))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(box('/Off'))).toMatchObject({ kind: 'flatten' });
  });

  it('turns away a form drawn by XFA alone, and flattens one that has widgets too', async () => {
    const xfa = pdf(['<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /XFA 4 0 R >> >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>', stream('<xdp/>')]);
    expect(await planOf(xfa)).toEqual({ kind: 'doubt', doubt: 'xfa' });
    const both = form([textWidget('/V (a)'), stream('<xdp/>')], { annots: '6 0 R', fields: '6 0 R', acro: '/XFA 7 0 R' });
    expect(await planOf(both)).toMatchObject({ kind: 'flatten' });
  });
});

describe('the plan: bounds', { timeout: 300_000 }, () => {
  it('counts every /Annots entry, repeats included, against 1,000 a page', async () => {
    expect(await planOf(repeatedSquare(1000))).toMatchObject({ kind: 'flatten', flattened: 1000 });
    expect(await planOf(repeatedSquare(1001))).toEqual({ kind: 'doubt', doubt: 'per-page' });
  });

  it('turns away one square listed 5,000 times at read time, in under a second, and qpdf never flattens it', async () => {
    const bytes = repeatedSquare(5000);
    expect(bytes.length).toBeLessThan(40_000);
    const started = performance.now();
    expect(await inspect(bytes, undefined, tools)).toEqual({ kind: 'unsupported' });
    expect(performance.now() - started).toBeLessThan(1000);
    await expect(flatten(bytes)).rejects.toThrow(refusedSentence);
  });

  it('counts entries on every page that lists them, against 100,000 in all', async () => {
    expect(await planOf(sharedList(100, 1000, 0))).toMatchObject({ kind: 'flatten', flattened: 100_000 });
    expect(await planOf(sharedList(101, 1000, 0))).toEqual({ kind: 'doubt', doubt: 'total' });
  });

  it('counts set-aside entries on every page against 100,000, so 120,000 pages sharing 500 links are turned away before any update', async () => {
    expect(await planOf(sharedList(200, 1, 500))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(sharedList(201, 1, 500))).toEqual({ kind: 'doubt', doubt: 'set-aside' });
    expect(await planOf(sharedList(120_000, 1, 500))).toEqual({ kind: 'doubt', doubt: 'set-aside' });
  });

  it('turns away a list box shared by many widgets past 1,000,000 /Opt entries', async () => {
    const options = Array.from({ length: 1000 }, (_, n) => `(o${n})`).join(' ');
    const widgets = (count: number) => Array.from({ length: count }, () => '<< /Type /Annot /Subtype /Widget /Parent 6 0 R /Rect [0 0 10 10] /P 3 0 R /F 4 >>');
    const kids = (count: number) => Array.from({ length: count }, (_, n) => `${7 + n} 0 R`).join(' ');
    const shared = (count: number) => form([`<< /FT /Ch /T (list) /Opt [${options}] /V (o1) /DA (/Helv 9 Tf 0 g) /Kids [${kids(count)}] >>`, ...widgets(count)], { annots: kids(count), fields: '6 0 R' });
    expect(await planOf(shared(1000))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(shared(1001), smaller({ perPage: 2000 }))).toEqual({ kind: 'doubt', doubt: 'options' });
  });

  it('turns away field text past 32 MiB, summed over the widgets qpdf draws', async () => {
    const value = 'a'.repeat(32_767);
    const kidsOf = (from: number, count: number) => Array.from({ length: count }, (_, n) => `${from + n} 0 R`).join(' ');
    // One field of 1,100 widgets over two pages, each widget drawing the same long value.
    const bodies = [
      '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 5 0 R >> >> /NeedAppearances true >> >>',
      '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [${kidsOf(7, 550)}] >>`,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [${kidsOf(557, 550)}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      `<< /FT /Tx /T (long) /V (${value}) /DA (/Helv 9 Tf 0 g) /Kids [${kidsOf(7, 1100)}] >>`,
      ...Array.from({ length: 1100 }, (_, n) => `<< /Type /Annot /Subtype /Widget /Parent 6 0 R /Rect [0 0 10 10] /P ${n < 550 ? 3 : 4} 0 R /F 4 >>`),
    ];
    expect(await planOf(pdf(bodies))).toEqual({ kind: 'doubt', doubt: 'text-work' });
    expect(await planOf(pdf(bodies), smaller({ textWork: 64 * 1024 * 1024 }))).toMatchObject({ kind: 'flatten', drawnWidgets: 1100 });
  });

  it('stops with the shared size limit when the result would pass its budget', async () => {
    const error = await flatten(fixture('flatten-kinds.pdf'), undefined, makeRun(limits, () => 2000)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputLimit);
    expect(failureKind(error)).toBe('output-limit');
  });
});

describe('the engine on the shared test set', { timeout: 300_000 }, () => {
  const expected: Record<string, 'file' | 'none' | 'unsupported' | 'damaged'> = {
    'form.pdf': 'file',
    'tagged.pdf': 'file',
    'flatten-kinds.pdf': 'file',
    'flatten-cannot-draw.pdf': 'unsupported',
    'fill-kinds.pdf': 'unsupported',
    'fill-xfa.pdf': 'file',
    // Its listing passes the cap: too many parts to check, at the shared reading (fix-page-tree-counts).
    'compress-json-bomb.pdf': 'unsupported',
    'damaged-cut.pdf': 'damaged',
    'damaged-xref.pdf': 'damaged',
    'not-a-pdf.pdf': 'damaged',
    // Its page tree's counts lie (fix-page-tree-counts).
    'page-tree-lies.pdf': 'damaged',
  };
  const names = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf'));

  it('gives a new file, no file, or turns the file away, for every fixture, and each new file passes qpdf --check with no password', async () => {
    for (const name of names) {
      const given = /password/.test(name) ? password : undefined;
      const read = await inspect(fixture(name), given, tools);
      const want = expected[name] ?? 'none';
      if (want === 'damaged' || want === 'unsupported') {
        expect(read.kind, name).toBe(want);
        continue;
      }
      expect(read.kind, name).toBe('ready');
      const { outputs } = await flatten(fixture(name), given);
      expect(outputs.length, name).toBe(want === 'file' ? 1 : 0);
      if (outputs[0]) {
        expect((await qpdfOn(outputs[0], ['--check'])).code, name).toBe(0);
        expect((await qpdfOn(outputs[0], ['--show-encryption'])).out, name).toContain('File is not encrypted');
      }
    }
  });

  it('asks for the password of a protected file', async () => {
    expect(await inspect(fixture('password.pdf'), undefined, tools)).toEqual({ kind: 'needs-password' });
    expect(await inspect(fixture('password.pdf'), 'nope', tools)).toEqual({ kind: 'wrong-password' });
  });

  it('flattens the fillable form: no form, no annotation, the value drawn and searchable', async () => {
    const { output } = await flatten(fixture('form.pdf'));
    const { pages, trailer, value } = await dictionaries(output!);
    expect((value(trailer['/Root']) as Record<string, unknown>)['/AcroForm']).toBeUndefined();
    expect((value(pages[0]!.object) as Record<string, unknown>)['/Annots']).toBeUndefined();
    expect((await texts(output!))[0]).toContain('Sample text');
  });

  it('flattens every kind and flag of flatten-kinds.pdf as the design says', async () => {
    const original = fixture('flatten-kinds.pdf');
    const { output } = await flatten(original);
    const text = await decodedText(output!);
    // Gone: drawn comments' words, field and signature data, and the form.
    for (const marker of ['SECRET-HIGHLIGHT-COMMENT', 'SECRET-AUTHOR', 'SECRET-HIDDEN-SQUARE', 'SECRET-INVISIBLE-SQUARE', 'SECRET-PRINT-ONLY', 'SECRET-SCREEN-ONLY', 'SECRET-DRAWN-NOTE', 'SECRET-TURNED-NOTE', 'SECRET-FIELD-NAME', 'SECRET-LONG-NAME', 'SECRET-CHECK-NAME', 'SECRET-SIGNER', 'SECRET-REASON', 'SECRET-CERTIFICATE-BYTES', 'SECRET-SIGNATURE-NAME', 'SECRET-EMPTY-SIGNATURE', 'SECRET-DSS-CERTIFICATE', 'SECRET-ALT-NOTE', 'SECRET-ACTUAL-NOTE', 'SECRET-E-NOTE']) {
      expect(holds(text, marker), marker).toBe(false);
    }
    for (const key of ['/AcroForm', '/Perms', '/DSS', '/ByteRange', '/Subtype /Widget', '/FT ', '/NeedAppearances']) expect(text.includes(key), key).toBe(false);
    // Kept: the attached file, comments with no drawing, the redaction mark, and text under the drawn marks.
    for (const marker of ['SECRET-ATTACHED', 'Kept reply words', 'Kept reply author', 'Kept note words', 'Kept free text with no drawing', 'Kept redaction mark', 'Kept attachment']) expect(holds(text, marker), marker).toBe(true);
    const words = (await texts(output!)).flat().join(' ');
    expect(words).toContain('SECRET-UNDER the black box');
    expect(words).toContain('SECRET-UNDER the redaction mark');
    expect(words).toContain('Drawn value');
    // The hidden end of a long value stays in the drawing, as the page says.
    expect(words).toContain('SECRET-LONG-TAIL');

    // What each page now lists, and that every drawn form a page refers to is still a stream.
    const read = await dictionaries(output!);
    const kinds = read.pages.map((page) => {
      const annots = read.value((read.value(page.object) as Record<string, unknown>)['/Annots']);
      return Array.isArray(annots) ? annots.map((ref) => (read.value(ref) as Record<string, unknown>)['/Subtype']) : [];
    });
    expect(kinds[0]!.sort()).toEqual(['/FileAttachment', '/FreeText', '/Link', '/Link', '/Link', '/Link', '/Popup', '/Redact', '/Text', '/Text'].sort());
    expect(kinds[1]).toEqual([]);
    for (const page of read.pages) {
      const resources = read.value((read.value(page.object) as Record<string, unknown>)['/Resources']) as Record<string, unknown>;
      const xobjects = read.value(resources['/XObject']) as Record<string, unknown> | undefined;
      for (const ref of Object.values(xobjects ?? {})) expect(read.objects[`obj:${ref as string}`]?.stream, String(ref)).toBeDefined();
    }
    // The attachment's popup is kept with it, and points to it.
    const popup = Object.values(read.objects).find((entry) => (entry.value as Record<string, unknown> | undefined)?.['/Subtype'] === '/Popup')!.value as Record<string, unknown>;
    expect((read.value(popup['/Parent']) as Record<string, unknown>)['/Subtype']).toBe('/FileAttachment');
    // The drawn link keeps its drawing; the reply's /IRT now points to nothing.
    const reply = Object.values(read.objects).map((entry) => entry.value as Record<string, unknown> | undefined).find((value) => value?.['/RT'] === '/R')!;
    expect(read.value(reply['/IRT']) ?? null).toBeNull();

    // Drawn: the blue square and the print-only magenta one; not drawn: the screen-only cyan and the hidden green.
    const before = await picture(original, 1, 1);
    const after = await picture(output!, 1, 1);
    const colourAt = (image: typeof after, x: number, top: number) => Array.from(image.data.slice((top * image.width + x) * 4, (top * image.width + x) * 4 + 3));
    expect(colourAt(after, 100, 842 - 660)).toEqual([0, 0, 255]);
    expect(colourAt(after, 250, 842 - 560)).toEqual([255, 0, 255]);
    expect(colourAt(after, 250, 842 - 510)).toEqual([255, 255, 255]);
    expect(colourAt(after, 250, 842 - 660)).toEqual([255, 255, 255]);
    // The square in the layer that is off is hidden before and after, in PDF.js.
    const layered = (x: number, y: number) => x >= 50 && x < 150 && y >= 842 - 270 && y < 842 - 250;
    expect(redPixels(before, layered)).toBe(0);
    expect(redPixels(after, layered)).toBe(0);
  });

  it('keeps the tags of tagged.pdf, with no pointer to a removed field, and keeps the note that has no drawing', async () => {
    const { output } = await flatten(fixture('tagged.pdf'));
    const text = await decodedText(output!);
    expect(holds(text, 'SECRET-NOTE')).toBe(true);
    expect(holds(text, 'SECRET-LINK')).toBe(true);
    expect(holds(text, 'SECRET-TAGGED-FIELD')).toBe(false);
    expect(holds(text, 'secretfield')).toBe(false);
    const read = await dictionaries(output!);
    for (const entry of Object.values(read.objects)) {
      const value = entry.value as Record<string, unknown> | undefined;
      if (value?.['/Type'] !== '/OBJR') continue;
      expect(read.value(value['/Obj'])).toBeTruthy();
    }
    expect((await texts(output!))[1]).toContain('SECRET-TAGGED-VALUE');
  });

  it('turns away flatten-cannot-draw.pdf at read time and in the job', async () => {
    expect(await inspect(fixture('flatten-cannot-draw.pdf'), undefined, tools)).toEqual({ kind: 'unsupported' });
    await expect(flatten(fixture('flatten-cannot-draw.pdf'))).rejects.toThrow(refusedSentence);
  });

  it('gives no file for the multilingual file, and keeps every page text when a highlight is flattened', async () => {
    expect((await flatten(fixture('multilingual.pdf'))).outputs).toEqual([]);
    // A copy with a drawn highlight on every page: flattened, every page's text is as it was.
    const { PDFDocument, PDFName } = await import('@cantoo/pdf-lib');
    const doc = await PDFDocument.load(fixture('multilingual.pdf'));
    const drawing = doc.context.register(doc.context.stream('1 1 0 rg 0 0 100 20 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20] }));
    for (const page of doc.getPages()) {
      const highlight = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Highlight', Rect: [20, 20, 120, 40], F: 4, AP: { N: drawing } }));
      page.node.set(PDFName.of('Annots'), doc.context.obj([highlight]));
    }
    const copy = await doc.save();
    const { output } = await flatten(copy);
    expect(await texts(output!)).toEqual(await texts(fixture('multilingual.pdf')));
  });
});

describe('the clean-up', { timeout: 120_000 }, () => {
  it('removes field names from a bookmark reset action and a deep tag pointer to a widget', async () => {
    // A chain of 70 tags down to a widget, and a bookmark whose action resets a named field.
    const tags: string[] = [];
    const first = 9;
    for (let n = 0; n < 70; n++) tags.push(`<< /Type /StructElem /S /Div /K ${n === 69 ? `<< /Type /OBJR /Obj 6 0 R >>` : `${first + n + 1} 0 R`} >>`);
    const bytes = form(
      [textWidget('/V (a) /AP << /N 7 0 R >>', 'SECRET-DEEP-FIELD'), look('0 0 0'), `<< /Type /Outlines /First 8 0 R /Last 8 0 R /Count 1 >>`.replace('8 0 R /Last 8 0 R', `${first + 70} 0 R /Last ${first + 70} 0 R`), ...tags, `<< /Title (Reset) /Parent 8 0 R /A << /S /ResetForm /Fields [(SECRET-DEEP-FIELD)] >> >>`],
      { annots: '6 0 R', fields: '6 0 R', need: false, catalog: `/Outlines 8 0 R /StructTreeRoot << /Type /StructTreeRoot /K ${first} 0 R >>` },
    );
    const { output } = await flatten(bytes);
    const text = await decodedText(output!);
    expect(holds(text, 'SECRET-DEEP-FIELD')).toBe(false);
    expect(text).toContain('/ResetForm');
    expect(text.includes('/Subtype /Widget')).toBe(false);
  });

  it('deletes a private key planted in the file', async () => {
    const bytes = pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R] /PDFkaroKept [6 0 R] >>',
      '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
      look(),
      '<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /A << /S /URI /URI (https://SECRET-PLANTED.example/) >> >>',
    ]);
    const { output } = await flatten(bytes);
    const text = await decodedText(output!);
    expect(text.includes('PDFkaroKept')).toBe(false);
    expect(holds(text, 'SECRET-PLANTED')).toBe(false);
  });
});

describe('what goes into an error', { timeout: 120_000 }, () => {
  it('never holds a file name, field name or value, comment, or password', async () => {
    const messages: string[] = [];
    for (const attempt of [
      () => flatten(fixture('password.pdf'), 'wrong-secret-qz7'),
      () => flatten(fixture('flatten-cannot-draw.pdf')),
      () => flatten(repeatedSquare(5000)),
      () => flatten(fixture('damaged-xref.pdf')),
      () => flatten(fixture('flatten-kinds.pdf'), undefined, makeRun(limits, () => 2000)),
      () => flatten(form([textWidget('/Ff 8192 /V (SECRET-PASSWORD-VALUE)', 'SECRET-PW-NAME')], { annots: '6 0 R', fields: '6 0 R' })),
    ]) {
      const error = await attempt().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      messages.push(`${(error as Error).message} ${(error as Error).stack ?? ''}`.split('\n')[0]!);
    }
    for (const message of messages) {
      for (const secret of ['wrong-secret-qz7', password, 'SECRET', 'Sample text', 'flatten-', '.pdf', 'नमस्ते']) expect(message).not.toContain(secret);
    }
  });

  it('turns away at read time what the job would turn away, with smaller bounds too', async () => {
    const small = makeInspect(smaller({ perPage: 10 }));
    expect(await small(repeatedSquare(11), undefined, tools)).toEqual({ kind: 'unsupported' });
    expect(splitWalked(await small(repeatedSquare(10), undefined, tools)).outcome).toEqual({ kind: 'ready', pages: 1 });
  });
});

describe('where qpdf finds a field\'s font (fix-flatten-font-lookup)', { timeout: 120_000 }, () => {
  const cases = fontPlaceCases;
  /** The plan, the read and the job each turn the file away. */
  const turnedAway = async (bytes: Uint8Array) => {
    expect(await planOf(bytes)).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await makeInspect()(bytes, undefined, tools)).toEqual({ kind: 'unsupported' });
    await expect(flatten(bytes)).rejects.toThrow(refusedSentence);
  };

  it('builds files qpdf opens: each case passes qpdf --check', async () => {
    for (const [name, options] of Object.entries(cases)) {
      const { code } = await qpdfOn(fontPlaceForm(options), ['--check']);
      expect(code, name).toBe(0);
    }
  });

  it('A: flattens a field whose font only its own drawing lists, a WinAnsi Helvetica, and draws the value as typed', async () => {
    for (const [value, typed] of [["(it's)", "it's"], [utf16Zoe, 'Zoë']] as const) {
      const bytes = fontPlaceForm({ ...cases.A, value });
      expect(await planOf(bytes), typed).toMatchObject({ kind: 'flatten' });
      const { output } = await flatten(bytes);
      expect((await texts(output!))[0], typed).toContain(typed);
    }
  });

  it('B, C: turns away a field whose own drawing names /Helv as Symbol, or as a Helvetica with no encoding, though /DR names a WinAnsi Helvetica', async () => {
    await turnedAway(fontPlaceForm(cases.B));
    await turnedAway(fontPlaceForm(cases.C));
  });

  it('D: turns away a Mac Roman Helvetica in the drawing holding a letter outside ASCII', async () => {
    await turnedAway(fontPlaceForm(cases.D));
  });

  it('E, F: turns away a field whose drawing lists /Helv as a number or a stream, never judging /DR\'s font', async () => {
    await turnedAway(fontPlaceForm(cases.E));
    await turnedAway(fontPlaceForm(cases.F));
  });

  it('G, H: judges /DR\'s font when the drawing lists /Helv as null, as a missing object, or as an object whose value is null', async () => {
    expect(await planOf(fontPlaceForm(cases.G))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(fontPlaceForm(cases.H))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(fontPlaceForm({ ...cases.G, resources: `<< /Font << /Helv ${fontObjects.nullObject} >> >>` }))).toMatchObject({ kind: 'flatten' });
  });

  it('I, J, L, O: judges /DR\'s font when the field or widget has its own /DR, or the drawing has no /Font or no /Helv', async () => {
    for (const name of ['I', 'J', 'L', 'O'] as const) expect(await planOf(fontPlaceForm(cases[name])), name).toMatchObject({ kind: 'flatten' });
    // The same with the value outside ASCII, so /DR's WinAnsi Helvetica is the font judged, not another.
    for (const name of ['I', 'J', 'L', 'O'] as const) expect(await planOf(fontPlaceForm({ ...cases[name], value: utf16Zoe })), name).toMatchObject({ kind: 'flatten' });
  });

  it('still judges a widget with no drawing against /DR: a Symbol /DR font holding abc is turned away', async () => {
    await turnedAway(fontPlaceForm({ dr: fontObjects.symbol, drawing: false, value: '(abc)' }));
  });

  /** Which font each flattened drawing's /Helv names in qpdf's output: the `/Name` it carries, `value:` an entry that is not a reference, or `none`. */
  const drawnWith = async (bytes: Uint8Array): Promise<string[]> => {
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', bytes);
    const { code } = qpdf.call([...flattenFlags, '--object-streams=disable', '/in.pdf', '/out.pdf']);
    expect([0, 3]).toContain(code);
    const { pages, objects } = await jsonOf(qpdf.read('/out.pdf'));
    const value = (ref: unknown): unknown => (typeof ref === 'string' && /^\d+ \d+ R$/.test(ref) ? (objects[`obj:${ref}`]?.value ?? objects[`obj:${ref}`]?.stream?.dict) : ref);
    const page = value(pages[0]!.object) as Record<string, unknown>;
    const xobjects = value((value(page['/Resources']) as Record<string, unknown>)['/XObject']) as Record<string, unknown> | undefined;
    const found: string[] = [];
    for (const ref of Object.values(xobjects ?? {})) {
      const dict = value(ref) as Record<string, unknown>;
      if (dict['/Subtype'] !== '/Form') continue;
      const resources = value(dict['/Resources']);
      const fonts = resources && typeof resources === 'object' ? value((resources as Record<string, unknown>)['/Font']) : undefined;
      const entry = fonts && typeof fonts === 'object' ? (fonts as Record<string, unknown>)['/Helv'] : undefined;
      if (entry === undefined) found.push('none');
      else if (typeof entry === 'string' && /^\d+ \d+ R$/.test(entry)) found.push(String((value(entry) as Record<string, unknown>)['/Name']));
      else found.push(`value:${JSON.stringify(entry)}`);
    }
    return found;
  };

  it('describes qpdf: the font each case is drawn with, so a qpdf upgrade that changes the order fails here', async () => {
    const expected: Record<keyof typeof cases, string[]> = {
      A: ['/OwnHelvetica'],
      B: ['/Symbol'],
      C: ['/PlainHelvetica'],
      D: ['/MacHelvetica'],
      E: ['value:5'],
      F: ['/NotAFont'],
      G: ['/DrHelvetica'],
      H: ['/DrHelvetica'],
      I: ['/DrHelvetica'],
      J: ['/DrHelvetica'],
      K: ['none'],
      L: ['/DrHelvetica'],
      M: ['none'],
      N: ['none'],
      O: ['/DrHelvetica'],
    };
    for (const [name, options] of Object.entries(cases)) expect(await drawnWith(fontPlaceForm(options)), name).toEqual(expected[name as keyof typeof cases]);
  });
});

describe('qpdf instances at read time (fix-page-tree-counts, privacy)', { timeout: 120_000 }, () => {
  it('starts five for a readable form, and one for a file the shared reading turns away or calls damaged', async () => {
    const counting = () => {
      let made = 0;
      return { tools: { ...tools, qpdf: async () => ((made += 1), tools.qpdf!()) }, made: () => made };
    };
    const ready = counting();
    expect(splitWalked(await inspect(fixture('form.pdf'), undefined, ready.tools)).outcome).toMatchObject({ kind: 'ready' });
    expect(ready.made()).toBe(5);
    // Too large inside to check (past the listing's bounds), a page tree that lies, and a damaged file: the shared reading
    // decides on its one qpdf, before Flatten's own bounds are checked on four more.
    for (const [name, expected] of [['compress-json-bomb.pdf', { kind: 'unsupported', reason: 'too-many-parts' }], ['page-tree-lies.pdf', { kind: 'damaged' }], ['damaged-xref.pdf', { kind: 'damaged' }]] as const) {
      const count = counting();
      expect(await inspect(fixture(name), undefined, count.tools), name).toEqual(expected);
      expect(count.made(), name).toBe(1);
    }
    // Too large for Flatten's own bounds (no entry a page allowed): turned away after its own four.
    const own = counting();
    expect(await makeInspect({ ...limits, perPage: 0 } as Limits)(fixture('form.pdf'), undefined, own.tools)).toEqual({ kind: 'unsupported' });
    expect(own.made()).toBe(5);
  });
});
