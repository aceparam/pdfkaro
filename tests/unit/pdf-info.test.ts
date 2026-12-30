import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { dateWords, encryptionIn, inspect, run, sizeWords } from '../../src/engines/tools/pdf-info';
import { readReport } from '../../src/widget/report';
import { decode } from './text-helpers';
import { fixture, tools } from './thumbnail-helpers';

async function info(bytes: Uint8Array, password?: string) {
  const outputs = await run([bytes], { passwords: [password] }, () => {}, tools);
  expect(outputs).toHaveLength(1);
  const text = decode(outputs[0]!);
  const values: Record<string, string[]> = {};
  for (const row of readReport(outputs[0]!).rows) if (row.kind === 'entry') values[row.label] = row.values;
  return { text, values };
}

describe('Page count and file info', () => {
  it('says what a plain file holds', async () => {
    const { text } = await info(fixture('text.pdf'));
    expect(text).toMatch(/^The file\nPages: 3\nPage size: 210 by 297 mm \(A4\)\nFile size: [\d.]+ (KB|bytes).*\nPDF version: 1\.\d\n\nDetails written in the file\nTitle: /);
    expect(text).toContain('\n\nPassword and restrictions\nPassword to open: No\nNot allowed by the file: Nothing\n\n');
    expect(text).toMatch(/Form: No\nSignatures: None\nScripts: No\n/);
  });

  it('counts what a rich file holds: bookmarks, attachments, forms, tags and pictures', async () => {
    const rich = (await info(fixture('rich.pdf'))).values;
    expect(rich.Bookmarks).toEqual(['2']);
    expect(rich['Attached files']).toEqual(['1']);
    const form = (await info(fixture('form.pdf'))).values;
    expect(form.Form![0]).toMatch(/^Yes, \d+ box/);
    expect((await info(fixture('tagged.pdf'))).values['Accessibility tags']).toEqual(['Yes']);
    expect(Number((await info(fixture('images.pdf'))).values.Pictures![0])).toBeGreaterThan(0);
    const scripts = (await info(fixture('multilingual.pdf'))).values;
    expect(scripts.Fonts!.some((name) => name.includes('NotoSansSC'))).toBe(true);
    expect(scripts.Fonts!.every((name) => !name.includes('not inside'))).toBe(true);
    expect((await info(fixture('chinese-unembedded.pdf'))).values.Fonts!.join()).toContain('not inside the file');
  });

  it('counts a see-through picture once, without its mask, as the page says', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([100, 100]);
    const stream = (extra: Record<string, unknown>) => doc.context.register(doc.context.stream(new Uint8Array([9]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...extra } as never));
    page.node.newXObject('Im', stream({ SMask: stream({}) }));
    expect((await info(await doc.save())).values.Pictures).toEqual(['1']);
  });

  it('gives the details and sizes a made file was given, controls marked and each on one line', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    doc.addPage([841.89, 595.28]);
    doc.addPage([612, 792]);
    doc.addPage([612, 792]);
    doc.addPage([100, 200]);
    doc.setTitle('हिन्दी\nनाम: दो\u202e');
    doc.setAuthor('');
    doc.setCreationDate(new Date(Date.UTC(2024, 2, 5, 14, 30, 5)));
    const { values, text } = await info(await doc.save({ useObjectStreams: true }));
    expect(values['Page size']).toEqual(['210 by 297 mm (A4): 1 page', '297 by 210 mm (A4, wider than tall): 1 page', '216 by 279 mm (Letter): 2 pages', '35 by 71 mm: 1 page']);
    expect(values.Title).toEqual(['हिन्दी नाम: दो\uFFFD']);
    expect(values.Author).toEqual(['Not given']);
    expect(values.Created).toEqual(['5 March 2024, 14:30:05 (UTC)']);
    expect(text.split('\n').filter((line) => line.startsWith('Title'))).toHaveLength(1);
  });

  it('says how a protected file opens and what a restricted one does not allow, never the password', async () => {
    expect(await inspect(fixture('password.pdf'), undefined, tools)).toEqual({ kind: 'needs-password' });
    const locked = await info(fixture('password.pdf'), 'open-sesame');
    expect(locked.values['Password to open']).toEqual(['Yes']);
    expect(locked.values.Encryption).toEqual(['AES, 256 bits']);
    expect(locked.values['Not allowed by the file']).toEqual(['Nothing']);
    expect(locked.text).not.toContain('open-sesame');
    const restricted = (await info(fixture('restricted.pdf'))).values;
    expect(restricted['Password to open']).toEqual(['No']);
    expect(restricted['Not allowed by the file']).toEqual(['printing', 'changing the content', 'adding notes', 'filling in forms', 'moving, adding or taking out pages']);
    // The recovered opening password qpdf can put in its answer is never read.
    const answer = JSON.stringify({ encrypt: { encrypted: true, recovereduserpassword: 'secret', parameters: { method: 'RC4', bits: 128, key: 'secret' }, capabilities: { printlow: false, printhigh: false } } });
    expect(encryptionIn(answer)).toEqual({ encrypted: true, method: 'RC4, 128 bits', refused: ['printing'] });
    expect(encryptionIn('{"encrypt"')).toBeUndefined();
  });

  it('counts a signature without checking it, and scripts', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const { context } = doc;
    const signature = context.register(context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 1, 2, 3], Contents: PDFString.of('x') }));
    const field = context.register(context.obj({ FT: 'Sig', T: PDFString.of('s'), V: signature, Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 1, 1] }));
    page.node.set(PDFName.of('Annots'), context.obj([field]));
    doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [field] }));
    doc.catalog.set(PDFName.of('OpenAction'), context.obj({ S: 'JavaScript', JS: PDFString.of('app.alert(1)') }));
    const { values } = await info(await doc.save({ useObjectStreams: false }));
    expect(values.Signatures).toEqual(['1, not checked']);
    expect(values.Scripts).toEqual(['Yes']);
    expect(values.Form).toEqual(['Yes, 1 box']);
  });

  it('reads PDF dates and shows anything else as it is written', () => {
    expect(["D:20240305143005+05'30'", "D:20240305143005Z00'00'", 'D:2024', '202403', 'D:20240305'].map(dateWords)).toEqual(['5 March 2024, 14:30:05 (UTC+05:30)', '5 March 2024, 14:30:05 (UTC)', '2024', 'March 2024', '5 March 2024']);
    expect(['yesterday', 'D:20241305', 'D:20240305250000', '2024-03-05', ''].map(dateWords)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(sizeWords(595, 842)).toBe('210 by 297 mm (A4)');
  });

  it('counts pages of a long file, and refuses a damaged one', async () => {
    expect((await info(fixture('pages-500.pdf'))).values.Pages).toEqual(['500']);
    expect((await inspect(fixture('not-a-pdf.pdf'), undefined, tools)).kind).toBe('damaged');
    await expect(info(fixture('damaged-cut.pdf'))).rejects.toThrow();
  });

  it('ends quickly on bookmarks and attachment trees that loop, are shared or are deep', async () => {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const refs = Array.from({ length: 20_000 }, () => context.nextRef());
    refs.forEach((ref, at) => context.assign(ref, context.obj({ Title: PDFString.of('t'), First: refs[(at + 1) % refs.length]!, Next: refs[(at * 7) % refs.length]! })));
    // Every node lists the same large array of kids.
    const kids = context.nextRef();
    const nodes = Array.from({ length: 5_000 }, () => context.register(context.obj({ Kids: kids, Names: [PDFString.of('a'), PDFString.of('b')] })));
    context.assign(kids, context.obj(nodes));
    const shared = context.register(context.obj(Array.from({ length: 5_000 }, () => context.obj({ Subtype: 'Text' }))));
    for (let page = 0; page < 1_000; page++) doc.addPage([10, 10 + page * 5]).node.set(PDFName.of('Annots'), shared);
    doc.catalog.set(PDFName.of('Outlines'), context.obj({ First: refs[0]! }));
    doc.catalog.set(PDFName.of('Names'), context.obj({ EmbeddedFiles: { Kids: kids } }));
    const bytes = await doc.save({ useObjectStreams: false });
    const from = performance.now();
    const { values } = await info(bytes);
    expect(performance.now() - from).toBeLessThan(10_000);
    expect(values.Bookmarks).toEqual(['20,000']);
    expect(values['Attached files']).toEqual(['5,000']);
    expect(values['Page size']).toHaveLength(21);
    expect(values['Page size']!.at(-1)).toMatch(/^980 more sizes: 980 pages$/);
  }, 60_000);
});
