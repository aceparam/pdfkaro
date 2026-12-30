// Edit metadata: the four boxes and where their words come from, what is written, read back by PDF.js, what stays, and
// files that lie. Real runs with the qpdf the browser gets.

import { PDFHexString, PDFName, PDFString, type PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import * as engine from '../../src/engines/tools/edit-metadata';
import { answer, boxes, decodedText, made, readDetails } from './details-helpers';
import { allTools } from './engine-loads-helpers';
import { fixture, pageStreams, password, texts } from './stamp-helpers';

const { xmpValue, xmpRecord } = engine;
const labels = ['Title', 'Author', 'Subject', 'Keywords'];
const values = (fields: Awaited<ReturnType<typeof boxes>>['fields']) => Object.fromEntries(fields.map((field) => [field.label, field.kind === 'text' ? field.value : field.kind]));

const withXmp = (doc: PDFDocument, xml: string, extra: Record<string, string> = {}) =>
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(new TextEncoder().encode(xml), { Type: 'Metadata', Subtype: 'XML', ...extra })));
const wholeXmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdf:Keywords="old, words">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Tom &amp; Jerry &#x2014; one</rdf:li><rdf:li xml:lang="fr">Deux</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>Ann Lee</rdf:li><rdf:li>Bo Li</rdf:li></rdf:Seq></dc:creator>
<pdfaid:part>SECRET-PDFA</pdfaid:part></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

describe('the boxes', { timeout: 60_000 }, () => {
  it('show the four details a file has, in order, and nothing for one it does not have', async () => {
    const file = await made(2, (doc) => {
      doc.setTitle('Report');
      doc.setSubject('हिन्दी विषय');
    });
    const { fields, outcome } = await boxes(engine, file);
    expect(fields.map((field) => field.label)).toEqual(labels);
    expect(outcome).toMatchObject({ kind: 'ready', pages: 2 });
    expect(values(fields)).toEqual({ Title: 'Report', Author: '', Subject: 'हिन्दी विषय', Keywords: '' });
    for (const field of fields) expect(field).toMatchObject({ kind: 'text', page: 1, maxLength: 1000, characters: 'any-letters' });
  });

  it('fall back to the XMP record for a detail only it has', async () => {
    const { fields } = await boxes(engine, await made(1, (doc) => { doc.setTitle('From the list'); withXmp(doc, wholeXmp); }));
    expect(values(fields)).toEqual({ Title: 'From the list', Author: 'Ann Lee; Bo Li', Subject: '', Keywords: 'old, words' });
  });

  it.each([['big first', 0], ['little first', 1]])('read an XMP record stored as UTF-16, %s, and keep what it holds', async (_, little) => {
    for (const mark of ['\uFEFF', '']) {
      const data = new Uint8Array(2 * (wholeXmp.length + mark.length));
      [...(mark + wholeXmp)].forEach((letter, at) => new DataView(data.buffer).setUint16(2 * at, letter.charCodeAt(0), little === 1));
      const file = await made(1, (doc) => doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(data, { Type: 'Metadata', Subtype: 'XML' }))));
      const { fields } = await boxes(engine, file);
      expect(values(fields)).toEqual({ Title: 'Tom & Jerry — one', Author: 'Ann Lee; Bo Li', Subject: '', Keywords: 'old, words' });
    }
  });

  it('leave as it is a detail that is too long or not text, and clean what is shown', async () => {
    const file = await made(1, (doc) => {
      const info = doc.context.obj({ Subject: 12, Author: PDFString.of('Ann\\nLee') });
      info.set(PDFName.of('Title'), PDFHexString.fromText('x'.repeat(1001)));
      info.set(PDFName.of('Keywords'), PDFHexString.fromText('a\u202Eb'));
      doc.context.trailerInfo.Info = doc.context.register(info);
    });
    expect(values((await boxes(engine, file)).fields)).toEqual({ Title: 'left', Author: 'Ann Lee', Subject: 'left', Keywords: 'a\uFFFDb' });
  });

  it('ask for a password, refuse a wrong one, and call a damaged file damaged', async () => {
    expect((await boxes(engine, fixture('password.pdf'))).outcome.kind).toBe('needs-password');
    expect((await boxes(engine, fixture('password.pdf'), 'wrong')).outcome.kind).toBe('wrong-password');
    expect((await boxes(engine, fixture('password.pdf'), password)).fields).toHaveLength(4);
    expect((await boxes(engine, fixture('damaged-cut.pdf'))).outcome.kind).toBe('damaged');
    expect((await boxes(engine, fixture('compress-json-bomb.pdf'))).outcome.kind).toBe('unsupported');
  });
});

describe('the new file', { timeout: 60_000 }, () => {
  it('holds the words in both places, in any script and with marks XML gives a meaning to, as PDF.js reads them', async () => {
    const title = 'क <b>&amp; "x"</b> 中文 العربية 😀';
    const output = await answer(engine, fixture('multilingual.pdf'), { Title: title, Author: 'Ravi', Keywords: 'a, b' });
    const { info, xmp } = await readDetails(output);
    expect(info).toMatchObject({ Title: title, Author: 'Ravi', Keywords: 'a, b' });
    expect(xmp).toMatchObject({ 'dc:title': title, 'dc:creator': ['Ravi'], 'pdf:keywords': 'a, b' });
    expect(await texts(output)).toEqual(await texts(fixture('multilingual.pdf')));
    expect(await pageStreams(output)).toEqual(await pageStreams(fixture('multilingual.pdf')));
  });

  it('keeps every other entry and unchanged details, takes out an emptied one, and replaces the old XMP record', async () => {
    const file = await made(3, (doc) => {
      doc.setTitle('Old title');
      doc.setAuthor('Ann');
      doc.setProducer('SECRET-PRODUCER');
      doc.setCreationDate(new Date('2020-01-02T03:04:05Z'));
      withXmp(doc, wholeXmp);
    });
    const output = await answer(engine, file, { Title: '', Subject: 'New subject' });
    const { info, xmp } = await readDetails(output);
    expect(info.Title).toBeUndefined();
    expect(info).toMatchObject({ Author: 'Ann', Subject: 'New subject', Keywords: 'old, words', Producer: 'SECRET-PRODUCER', CreationDate: 'D:20200102030405Z' });
    expect(xmp).toEqual({ 'dc:creator': ['Ann'], 'dc:description': 'New subject', 'pdf:keywords': 'old, words' });
    const all = await decodedText(output);
    expect(all).not.toContain('SECRET-PDFA');
    expect(all).not.toContain('Jerry');
    expect((await boxes(engine, output)).fields.map((field) => (field.kind === 'text' ? field.value : ''))).toEqual(['', 'Ann', 'New subject', 'old, words']);
  });

  it('has no XMP record once every detail is emptied, and a file with neither gains both', async () => {
    const bare = await made(1);
    const titled = await answer(engine, bare, { Title: 'One' });
    expect((await readDetails(titled)).xmp).toEqual({ 'dc:title': 'One' });
    const emptied = await readDetails(await answer(engine, titled, { Title: '' }));
    expect(emptied.xmp).toBeNull();
    expect(emptied.info.Title).toBeUndefined();
  });

  it('is written for a protected file, without its password', async () => {
    const output = await answer(engine, fixture('password.pdf'), { Title: 'Open' }, password);
    expect((await readDetails(output)).info.Title).toBe('Open');
  });

  it('keeps its pages and its catalog when its details point at them', async () => {
    const file = await made(2, (doc) => { doc.context.trailerInfo.Info = doc.context.trailerInfo.Root; });
    const output = await answer(engine, file, { Title: 'Mine' });
    expect(await texts(output)).toEqual(await texts(file));
    expect((await readDetails(output)).info.Title).toBe('Mine');
  });

  it('is refused for answers the boxes would refuse, before anything is written', async () => {
    const file = await made(1);
    const { formKey } = await boxes(engine, file);
    for (const bad of ['a\u0000b', 'a\u202Eb', 'x'.repeat(1001), 7, 'tab\there']) {
      await expect(engine.run([file.slice()], { answers: [[0, bad]], fieldCount: 4, formKey }, () => {}, allTools)).rejects.toMatchObject({ name: 'AnswerRefused' });
    }
    await expect(engine.run([file.slice()], { answers: [[0, 'ok']], fieldCount: 4, formKey: '0'.repeat(16) }, () => {}, allTools)).rejects.toMatchObject({ name: 'AnswerRefused' });
  });
});

describe('the XMP record', () => {
  it('is read for a property as an element, a list or an attribute, and never from a longer name', () => {
    expect(xmpValue(wholeXmp, 'dc:title')).toBe('Tom & Jerry — one');
    expect(xmpValue('<dc:titles>no</dc:titles>', 'dc:title')).toBeUndefined();
    expect(xmpValue('<dc:title/>', 'dc:title')).toBeUndefined();
    expect(xmpValue('<dc:title>', 'dc:title')).toBeUndefined();
    expect(xmpValue("<rdf:Description pdf:Keywords='a &lt; b'>", 'pdf:Keywords')).toBe('a < b');
  });

  it('is not written with no detail, and holds no mark XML cannot', () => {
    expect(xmpRecord(new Map())).toBeUndefined();
    expect(xmpRecord(new Map([['dc:title', 'a\u0001<b']]))).toContain('>a\uFFFD&lt;b<');
  });

  it('takes time in step with its size on a crafted record', () => {
    const time = (bytes: number) => {
      const xml = '<dc:creator>' + '<rdf:li><dc:titl '.repeat(Math.floor(bytes / 17));
      const start = performance.now();
      for (const property of ['dc:title', 'dc:creator', 'pdf:Keywords']) xmpValue(xml, property);
      return performance.now() - start;
    };
    time(250_000);
    const small = Math.min(time(250_000), time(250_000), time(250_000));
    const large = Math.min(time(1_000_000), time(1_000_000), time(1_000_000));
    expect(large).toBeLessThanOrEqual(8 * small + 100);
  });
});
