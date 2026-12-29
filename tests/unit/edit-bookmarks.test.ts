// Edit bookmarks: how a file's bookmarks are listed, what renaming, emptying and adding write, read back by PDF.js,
// and lists that loop, share a bookmark or are too long. Real runs with the qpdf the browser gets.

import { PDFHexString, PDFName, PDFString, type PDFDocument, type PDFRef } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import * as engine from '../../src/engines/tools/edit-bookmarks';
import { answer, boxes, made, readOutline, type Shown } from './details-helpers';
import { allTools } from './engine-loads-helpers';
import { fixture, jsonOf, open, pageStreams, password, texts } from './stamp-helpers';

type Item = { title: string; page?: number; dest?: unknown; action?: unknown; open?: boolean; items?: Item[] };

/** Writes a list of bookmarks into a document, and gives each one's object by title. */
function outline(doc: PDFDocument, items: Item[]): Map<string, PDFRef> {
  const refs = new Map<string, PDFRef>();
  const { context } = doc;
  const root = context.nextRef();
  const write = (list: Item[], parent: PDFRef): { First: PDFRef; Last: PDFRef } => {
    const own = list.map((item) => {
      const ref = context.nextRef();
      refs.set(item.title, ref);
      return ref;
    });
    list.forEach((item, at) => {
      const dict = context.obj({ Parent: parent });
      dict.set(PDFName.of('Title'), PDFHexString.fromText(item.title));
      if (at > 0) dict.set(PDFName.of('Prev'), own[at - 1]!);
      if (at + 1 < own.length) dict.set(PDFName.of('Next'), own[at + 1]!);
      if (item.page) dict.set(PDFName.of('Dest'), context.obj([doc.getPage(item.page - 1).ref, 'Fit']));
      if (item.dest) dict.set(PDFName.of('Dest'), item.dest as never);
      if (item.action) dict.set(PDFName.of('A'), context.obj(item.action as never));
      if (item.items) {
        const ends = write(item.items, own[at]!);
        dict.set(PDFName.of('First'), ends.First);
        dict.set(PDFName.of('Last'), ends.Last);
        dict.set(PDFName.of('Count'), context.obj((item.open ? 1 : -1) * item.items.length));
      }
      context.assign(own[at]!, dict);
    });
    return { First: own[0]!, Last: own.at(-1)! };
  };
  const ends = write(items, root);
  context.assign(root, context.obj({ Type: 'Outlines', ...ends, Count: items.length }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  return refs;
}

const book: Item[] = [
  { title: 'One', page: 1, open: true, items: [{ title: 'One A', page: 1 }, { title: 'One B', page: 2, items: [{ title: 'Deep', page: 2 }] }] },
  { title: 'दो', page: 3 },
  { title: 'Web', action: { S: 'URI', URI: PDFString.of('https://example.com/') } },
  { title: 'Four', page: 4 },
];
const flat = (items: Shown[], depth = 0): string[] => items.flatMap(({ title, page, items: inside }) => [`${'-'.repeat(depth)}${title}@${page}`, ...flat(inside, depth + 1)]);

describe('the boxes', { timeout: 60_000 }, () => {
  it('list each bookmark under the page it opens, then an empty one for each page', async () => {
    const { fields } = await boxes(engine, await made(4, (doc) => void outline(doc, book)));
    expect(fields.map((field) => [field.page, field.label, field.kind === 'text' ? field.value : field.kind])).toEqual([
      [1, 'Bookmark 6 (opens no page of this file)', 'Web'],
      [1, 'Bookmark 1', 'One'],
      [1, 'Bookmark 2, inside “One”', 'One A'],
      [1, 'New bookmark to page 1', ''],
      [2, 'Bookmark 3, inside “One”', 'One B'],
      [2, 'Bookmark 4, inside “One B”', 'Deep'],
      [2, 'New bookmark to page 2', ''],
      [3, 'Bookmark 5', 'दो'],
      [3, 'New bookmark to page 3', ''],
      [4, 'Bookmark 7', 'Four'],
      [4, 'New bookmark to page 4', ''],
    ]);
  });

  it('find the page of a named place, in the old list and in the name tree, and of a jump action', async () => {
    const file = await made(3, (doc) => {
      const at = (page: number) => [doc.getPage(page - 1).ref, 'Fit'];
      doc.catalog.set(PDFName.of('Dests'), doc.context.obj({ old: at(3) }));
      const leaf = doc.context.register(doc.context.obj({ Names: [PDFString.of('new'), { D: at(2) }], Limits: [PDFString.of('new'), PDFString.of('new')] }));
      const node = doc.context.nextRef();
      doc.context.assign(node, doc.context.obj({ Kids: [leaf] }));
      doc.catalog.set(PDFName.of('Names'), doc.context.obj({ Dests: node }));
      outline(doc, [{ title: 'Old', dest: PDFName.of('old') }, { title: 'New', dest: PDFString.of('new') }, { title: 'Jump', action: { S: 'GoTo', D: at(3) } }, { title: 'Lost', dest: PDFString.of('gone') }]);
    });
    const { fields, outcome } = await boxes(engine, file);
    expect(outcome.kind).toBe('ready');
    expect(fields.filter((field) => field.kind === 'text' && field.value).map((field) => [field.page, field.kind === 'text' && field.value])).toEqual([[1, 'Lost'], [2, 'New'], [3, 'Old'], [3, 'Jump']]);
  });

  it('turn away a list that loops, shares a bookmark, or names a page or the catalog as one', async () => {
    const bad: ((doc: PDFDocument, refs: Map<string, PDFRef>) => void)[] = [
      (doc, refs) => (doc.context.lookup(refs.get('Four')!) as never as { set: (a: PDFName, b: PDFRef) => void }).set(PDFName.of('Next'), refs.get('One')!),
      (doc, refs) => (doc.context.lookup(refs.get('Four')!) as never as { set: (a: PDFName, b: PDFRef) => void }).set(PDFName.of('First'), refs.get('Deep')!),
      (doc, refs) => (doc.context.lookup(refs.get('Four')!) as never as { set: (a: PDFName, b: PDFRef) => void }).set(PDFName.of('First'), doc.getPage(0).ref),
      (doc) => doc.catalog.set(PDFName.of('Outlines'), doc.context.trailerInfo.Root!),
      (doc) => doc.catalog.set(PDFName.of('Outlines'), doc.context.obj([1])),
    ];
    for (const change of bad) {
      const file = await made(4, (doc) => change(doc, outline(doc, book)));
      expect((await boxes(engine, file)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    }
  });

  it('are at most 2,000 with the pages: 1,999 bookmarks on one page are listed, one more is turned away', async () => {
    const many = (count: number) => made(1, (doc) => void outline(doc, Array.from({ length: count }, (_, at) => ({ title: `T${at}`, page: 1 }))));
    expect((await boxes(engine, await many(1999))).fields).toHaveLength(2000);
    expect((await boxes(engine, await many(2000))).outcome).toEqual({ kind: 'unsupported', reason: 'too-many-fields' });
  });

  it('leave a title that is too long as it is, and keep it', async () => {
    const long = 'y'.repeat(1001);
    const file = await made(1, (doc) => void outline(doc, [{ title: long, page: 1 }, { title: 'B', page: 1 }]));
    expect((await boxes(engine, file)).fields[0]).toMatchObject({ kind: 'left', why: 'cannot-check' });
    expect(flat(await readOutline(await answer(engine, file, { 'Bookmark 2': 'C' })))).toEqual([`${long}@1`, 'C@1']);
  });
});

describe('the new file', { timeout: 60_000 }, () => {
  it('has a renamed bookmark, its children in the place of an emptied one, and a new one before the first outer one to a later page', async () => {
    const file = await made(4, (doc) => void outline(doc, book));
    const output = await answer(engine, file, { 'Bookmark 5': '中文 & "two"', 'Bookmark 3, inside “One”': '', 'New bookmark to page 2': 'Added', 'New bookmark to page 4': 'Last' });
    expect(flat(await readOutline(output))).toEqual(['One@1', '-One A@1', '-Deep@2', 'Added@2', '中文 & "two"@3', 'Web@null', 'Four@4', 'Last@4']);
    expect(await texts(output)).toEqual(await texts(file));
    expect(await pageStreams(output)).toEqual(await pageStreams(file));
    // Every link and count agrees, and the web link is still one.
    const { objects } = await jsonOf(output);
    const value = (id: unknown) => objects[`obj:${id as string}`]!.value as Record<string, unknown>;
    const catalog = Object.values(objects).map((entry) => entry.value as Record<string, unknown> | undefined).find((each) => each?.['/Type'] === '/Catalog')!;
    const rootId = catalog['/Outlines'];
    const walk = (parent: unknown): number => {
      let count = 0;
      let before: unknown;
      for (let id = value(parent)['/First']; id !== undefined; id = value(id)['/Next']) {
        const item = value(id);
        expect(item['/Parent']).toBe(parent);
        expect(item['/Prev']).toBe(before);
        const inside = item['/First'] === undefined ? 0 : walk(id);
        expect(item['/Count'] ?? 0).toBe(item['/Title'] === 'u:One' ? inside : 0 - inside);
        count += 1 + (Number(item['/Count'] ?? 0) > 0 ? inside : 0);
        before = id;
      }
      expect(value(parent)['/Last']).toBe(before);
      return count;
    };
    expect(value(rootId)['/Count']).toBe(walk(rootId));
    expect(Object.values(objects).some((entry) => JSON.stringify(entry.value ?? null).includes('https://example.com/'))).toBe(true);
  });

  it('removing an outer bookmark moves the ones inside it out; removing all leaves no list', async () => {
    const file = await made(4, (doc) => { outline(doc, book.slice(0, 1)); doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines')); });
    expect(flat(await readOutline(await answer(engine, file, { 'Bookmark 1': '' })))).toEqual(['One A@1', 'One B@2', '-Deep@2']);
    const none = await answer(engine, file, { 'Bookmark 1': '', 'Bookmark 2, inside “One”': '', 'Bookmark 3, inside “One”': '', 'Bookmark 4, inside “One B”': '' });
    expect(await readOutline(none)).toEqual([]);
    const { objects } = await jsonOf(none);
    expect(JSON.stringify(objects)).not.toMatch(/\/Outlines|UseOutlines/);
  });

  it('adds a first bookmark to a file with none, at the top left of turned pages as they show', async () => {
    const input = fixture('mixed.pdf');
    const { fields } = await boxes(engine, input);
    const pages = fields.length;
    const output = await answer(engine, input, Object.fromEntries(fields.map((field, at) => [field.label, `P${at + 1}`])));
    expect(flat(await readOutline(output))).toEqual(Array.from({ length: pages }, (_, at) => `P${at + 1}@${at + 1}`));
    const doc = await open(output);
    for (const [at, item] of ((await doc.getOutline()) as unknown as { dest: [unknown, { name: string }, number, number, null] }[]).entries()) {
      const viewport = (await doc.getPage(at + 1)).getViewport({ scale: 1 });
      const [x, y] = viewport.convertToViewportPoint(item.dest[2], item.dest[3]) as [number, number];
      expect(item.dest[1].name).toBe('XYZ');
      expect(Math.abs(x) + Math.abs(y), `page ${at + 1}`).toBeLessThan(0.1);
    }
    await doc.loadingTask.destroy();
  });

  it('keeps the bookmarks of the shared test files, a protected one included', async () => {
    const before = flat(await readOutline(fixture('rich.pdf')));
    expect(before.length).toBeGreaterThan(0);
    const output = await answer(engine, fixture('rich.pdf'), { 'New bookmark to page 1': 'Mine' });
    expect(flat(await readOutline(output)).filter((line) => line !== 'Mine@1')).toEqual(before);
    const opened = await answer(engine, fixture('password.pdf'), { 'New bookmark to page 1': 'Mine' }, password);
    expect(flat(await readOutline(opened))).toContain('Mine@1');
  });

  it('is refused for answers that do not fit the file', async () => {
    const file = await made(1);
    const { formKey } = await boxes(engine, file);
    await expect(engine.run([file.slice()], { answers: [[0, 'a\nb']], fieldCount: 1, formKey }, () => {}, allTools)).rejects.toMatchObject({ name: 'AnswerRefused' });
    await expect(engine.run([file.slice()], {}, () => {}, allTools)).rejects.toMatchObject({ name: 'AnswerRefused' });
  });
});

describe('the multilingual file', { timeout: 60_000 }, () => {
  it('takes titles in its own scripts and keeps every page as it was', async () => {
    const file = fixture('multilingual.pdf');
    const output = await answer(engine, file, { 'New bookmark to page 1': 'हिन्दी', 'New bookmark to page 3': 'العربية', 'New bookmark to page 4': '简体中文' });
    expect((await readOutline(output)).map(({ title, page }) => [title, page])).toEqual([['हिन्दी', 1], ['العربية', 3], ['简体中文', 4]]);
    expect(await texts(output)).toEqual(await texts(file));
    expect(await pageStreams(output)).toEqual(await pageStreams(file));
  });
});
