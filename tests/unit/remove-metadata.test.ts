// Remove metadata: a file with a detail in every place this tool looks, looked at afterwards byte by byte with its
// streams decoded; JPG pictures without their details whose picture data is the same; and what stays. Real runs with
// the qpdf the browser gets.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { PDFName, PDFString, type PDFDict, type PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import * as engine from '../../src/engines/tools/remove-metadata';
import { walkJpeg } from '../../src/engines/picture';
import { boxes, decodedText, made, readDetails, runOne } from './details-helpers';
import { fixture, jsonOf, pageStreams, password, pictures, qpdfOn, rawJsonOf, texts } from './stamp-helpers';

const { jpgWithoutDetails, withoutRecords } = engine;
const picture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures/pictures', name)));
const name = PDFName.of;
/** The markers of details in the shared test files' JPGs (tests/fixtures/README.md). */
const secrets = (text: string) => [...new Set(text.match(/SECRET-[A-Z-]+/g) ?? [])].sort();

/** The scan data of a JPG, each piece hashed: the picture itself. */
function scans(bytes: Uint8Array): string[] {
  const walk = walkJpeg(bytes);
  if (walk.kind !== 'ok') throw new Error(walk.kind);
  return walk.segments.filter(({ marker }) => ![0xe0, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xee, 0xef, 0xfe, 0xd8, 0xd9].includes(marker)).map(({ start, end }) => createHash('sha256').update(bytes.subarray(start, end)).digest('hex'));
}

async function everywhere(): Promise<Uint8Array> {
  return made(2, async (doc: PDFDocument) => {
    const { context } = doc;
    const xmp = (word: string, extra = {}) => context.register(context.stream(new TextEncoder().encode(`<x:xmpmeta>SECRET-${word}</x:xmpmeta>`), { Type: 'Metadata', Subtype: 'XML', ...extra }));
    doc.setTitle('SECRET-TITLE');
    doc.setAuthor('SECRET-AUTHOR');
    doc.setProducer('SECRET-PRODUCER');
    doc.setCreationDate(new Date('2020-01-02T03:04:05Z'));
    context.trailerInfo.ID = context.obj([PDFString.of('SECRET-ID-ONE-AB'), PDFString.of('SECRET-ID-TWO-AB')]);
    doc.catalog.set(name('Metadata'), xmp('DOCUMENT-XMP'));
    doc.catalog.set(name('PieceInfo'), context.obj({ App: { Private: PDFString.of('SECRET-PIECE') } }));
    const page = doc.getPage(0);
    page.node.set(name('Metadata'), xmp('PAGE-XMP'));
    page.node.set(name('PieceInfo'), context.obj({ App: { LastModified: PDFString.of('SECRET-PIECE-DATE') } }));
    (doc.catalog.lookup(name('Pages')) as PDFDict).set(name('PieceInfo'), context.obj({ App: { Private: PDFString.of('SECRET-TREE-PIECE') } }));
    page.node.set(name('LastModified'), PDFString.of('SECRET-MODIFIED'));
    page.node.set(name('Thumb'), context.register(context.stream(new TextEncoder().encode('SECRET-THUMB'), { Subtype: 'Image', Width: 2, Height: 2, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 })));
    const image = await doc.embedJpg(picture('details.jpg'));
    page.drawImage(image, { x: 10, y: 10, width: 100, height: 100 });
    await doc.flush();
    (context.lookup(image.ref) as unknown as { dict: PDFDict }).dict.set(name('Metadata'), xmp('PICTURE-XMP'));
    // A record deep in a marked-content property list, and a resource only called "Metadata".
    const second = doc.getPage(1);
    second.node.Resources()!.set(name('Properties'), context.obj({ P1: { Deep: [{ Metadata: xmp('DEEP-XMP') }] } }));
    second.node.Resources()!.set(name('Font'), context.obj({ Metadata: second.node.Resources()!.lookup(name('Font')) !== undefined ? (second.node.Resources()!.lookup(name('Font')) as PDFDict).entries()[0]![1] : 0 }));
  });
}

describe('the new file', { timeout: 120_000 }, () => {
  it('holds none of the details, and still shows the same pages', async () => {
    const input = await everywhere();
    const before = await decodedText(input);
    expect(secrets(before)).toEqual(expect.arrayContaining(['SECRET-DOCUMENT-XMP', 'SECRET-PAGE-XMP', 'SECRET-DEEP-XMP', 'SECRET-PICTURE-XMP', 'SECRET-THUMB', 'SECRET-PIECE', 'SECRET-MODIFIED', 'SECRET-XMP-TITLE']));
    const { output, progress } = await runOne(engine, input, {});
    const after = await decodedText(output);
    expect(secrets(after)).toEqual([]);
const { objects } = await rawJsonOf(output);
    const left = JSON.stringify(Object.values(objects).map((entry) => entry.value ?? entry.stream?.dict));
    expect(left).not.toMatch(/"\/(PieceInfo|LastModified|Thumb|Info|Producer|CreationDate)"/);
    // The one "/Metadata" left is the second page's font, only called so.
    expect(left.match(/"\/Metadata"/g)).toHaveLength(1);
    expect(await texts(output)).toEqual(await texts(input));
    expect(await pageStreams(output)).toEqual(await pageStreams(input));
    const [one, two] = [await pictures(input), await pictures(output)];
    two.forEach((shown, index) => expect(Buffer.compare(Buffer.from(shown.data), Buffer.from(one[index]!.data)), `page ${index + 1}`).toBe(0));
    const { info, xmp } = await readDetails(output);
    expect(xmp).toBeNull();
    for (const key of ['Title', 'Author', 'Producer', 'Creator', 'CreationDate', 'ModDate']) expect(info[key]).toBeUndefined();
    expect(JSON.stringify(progress)).not.toContain('SECRET');
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });

  it('takes them out where the file says what a part is only through references, or not at all', async () => {
    const input = await made(1, async (doc: PDFDocument) => {
      const { context } = doc;
      const image = await doc.embedJpg(picture('details.jpg'));
      doc.getPage(0).drawImage(image, { x: 10, y: 10, width: 100, height: 100 });
      await doc.flush();
      const dict = (context.lookup(image.ref) as unknown as { dict: PDFDict }).dict;
      dict.set(name('Filter'), context.register(context.obj([context.register(name('DCTDecode'))])));
      dict.set(name('Metadata'), context.register(context.stream(new TextEncoder().encode('<x:xmpmeta>SECRET-UNNAMED</x:xmpmeta>'), {})));
      doc.catalog.set(name('Metadata'), context.register(context.stream(new TextEncoder().encode('<x:xmpmeta>SECRET-FOLLOWED</x:xmpmeta>'), { Type: context.register(name('Metadata')) })));
    });
    expect(Buffer.from(input).toString('latin1')).toContain('Exif');
    const { output } = await runOne(engine, input, {});
    expect(await decodedText(output)).not.toMatch(/SECRET|Exif/);
    expect(await pictures(output)).toHaveLength(1);
  });

  it('takes the details out of the JPGs in the shared test files, their picture data the same', async () => {
    for (const file of ['compress-scans.pdf', 'images.pdf', 'scanned.pdf']) {
      const input = fixture(file);
      const { output } = await runOne(engine, input, {});
      const jpgs = async (bytes: Uint8Array) =>
        Object.values((await rawJsonOf(bytes)).objects)
          .filter((entry) => entry.stream?.dict['/Filter'] === '/DCTDecode')
          .map((entry) => new Uint8Array(Buffer.from(entry.stream!.data!, 'base64')));
      const [before, after] = [await jpgs(input), await jpgs(output)];
      expect(after.length, file).toBe(before.length);
      expect(after.map(scans).sort(), file).toEqual(before.map(scans).sort());
      for (const jpg of after) expect(Buffer.from(jpg).toString('latin1'), file).not.toMatch(/SECRET|Exif|xmpmeta/);
      expect((await pictures(output)).map(({ data }) => createHash('sha256').update(data).digest('hex')), file).toEqual((await pictures(input)).map(({ data }) => createHash('sha256').update(data).digest('hex')));
    }
  });

  it('keeps text, form fields, bookmarks and attached files of every kind of file, the multilingual one included', async () => {
    for (const file of ['multilingual.pdf', 'rich.pdf', 'form.pdf', 'tagged.pdf', 'mixed.pdf', 'grey-only.pdf', 'warning.pdf']) {
      const input = fixture(file);
      const { output } = await runOne(engine, input, {});
      expect(await texts(output), file).toEqual(await texts(input));
      for (const key of ['outlines', 'attachments', 'acroform']) {
        const part = async (bytes: Uint8Array) => JSON.stringify((JSON.parse((await qpdfOn(bytes, ['--json=2', `--json-key=${key}`])).out.replace(/^WARNING.*$/gm, '')) as Record<string, unknown>)[key]).replace(/"\d+ \d+ R"/g, '"R"');
        if (file !== 'warning.pdf') expect(await part(output), `${file} ${key}`).toBe(await part(input));
      }
    }
  });

  it('is written for a protected file, without its password, and never twice with the same ID', async () => {
    const { output } = await runOne(engine, fixture('password.pdf'), { passwords: [password] });
    expect(await texts(output)).not.toHaveLength(0);
    const idOf = async (bytes: Uint8Array) => ((await jsonOf(bytes)).objects.trailer!.value as Record<string, unknown[]>)['/ID'];
    const own = await idOf(output);
    // qpdf's new ID: nothing of an old one is carried over, so both halves are the same.
    if (own) expect(own[0]).toBe(own[1]);
    await expect(engine.run([fixture('password.pdf')], {}, () => {}, (await import('./engine-loads-helpers')).allTools)).rejects.toThrow();
  });

  it('is asked for a password and refuses a damaged file at reading', async () => {
    expect((await boxes(engine as never, fixture('password.pdf'))).outcome.kind).toBe('needs-password');
    expect((await boxes(engine as never, fixture('damaged-cut.pdf'))).outcome.kind).toBe('damaged');
  });
});

describe('one JPG', () => {
  it('loses its details and keeps its picture data, its turn aside', () => {
    for (const file of ['details.jpg', 'details-progressive.jpg']) {
      const input = picture(file);
      const cleaned = jpgWithoutDetails(input)!;
      expect(scans(cleaned)).toEqual(scans(input).slice(0, scans(cleaned).length));
      expect(Buffer.from(cleaned).toString('latin1')).not.toMatch(/SECRET|Exif|GPS/);
      expect(jpgWithoutDetails(cleaned)).toBeUndefined();
    }
  });

  it('is left as it is with nothing to take out, when it cannot be walked, and when its colours hang on what would go', () => {
    expect(jpgWithoutDetails(picture('broken.jpg').subarray(0, 40))).toBeUndefined();
    expect(jpgWithoutDetails(new Uint8Array([1, 2, 3]))).toBeUndefined();
    const lettered = jpgWithoutDetails(picture('details.jpg'))!.slice();
    const walk = walkJpeg(lettered);
    if (walk.kind !== 'ok') throw new Error();
    const frame = walk.segments.find(({ marker }) => marker === walk.frame.marker)!;
    const comment = new Uint8Array([0xff, 0xfe, 0, 6, 1, 2, 3, 4]);
    const withComment = (jpg: Uint8Array) => new Uint8Array([...jpg.subarray(0, 2), ...comment, ...jpg.subarray(2)]);
    expect(jpgWithoutDetails(withComment(lettered))).toBeDefined();
    lettered[frame.data + 6] = 82;
    expect(jpgWithoutDetails(withComment(lettered))).toBeUndefined();
  });
});

describe('records inside a value', () => {
  it('are taken out by what they point to, however deep, without recursion', () => {
    const isRecord = (target: unknown) => target === '9 0 R';
    let deep: Record<string, unknown> = { '/Metadata': '9 0 R', '/Keep': 1 };
    for (let level = 0; level < 100_000; level += 1) deep = { '/A': [deep] };
    expect(withoutRecords(deep, isRecord)).toBe(true);
    expect(withoutRecords(deep, isRecord)).toBe(false);
    const font = { '/Metadata': '5 0 R' };
    expect(withoutRecords(font, isRecord)).toBe(false);
    expect(font).toEqual({ '/Metadata': '5 0 R' });
  });
});
