// Edit bookmarks: lists a PDF's bookmarks, each with its title in a box under the page it opens, and one empty box for
// every page to add a bookmark to it (add-details-tools, design decision 6). A changed title is written; an emptied one
// takes the bookmark out, and the bookmarks inside it move up to its place; a new one goes in at the top level, before
// the first top-level bookmark that opens a later page. Every other bookmark keeps its title, target, style, order and
// place inside others. Only the bookmarks' own objects and the catalog are written. The new file has no password and no
// restrictions, as every tool that writes from the plain copy.
//
// Every walk here is iterative and visits an object once: a list that loops, shares a bookmark, or holds something that
// is not one turns the file away. Bookmarks and pages together are held to the form list's most boxes.
//
// The titles never go into an error or a progress message.

import { acceptedAnswers, AnswerRefused, formKeyOf } from '../../widget/form-answers';
import { maxAnswer, maxFields } from '../../widget/form-limits';
import { followed, listingInspector, openDocument, shownWords, writeDocument, type DocumentRead, type ListedFields } from '../document';
import type { PagePlace, PlainSource } from '../pages';
import { passwordFrom, plainCopy } from '../plain';
import { isDict, isRef, type Dict } from '../qpdf-json';
import type { Engine, EngineModule, FormField, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

/** This tool's reading gives a list of boxes (add-form-fields). */
export const outcomes: EngineModule['outcomes'] = ['form-fields'];

type Options = { passwords?: unknown; answers?: unknown; fieldCount?: unknown; formKey?: unknown };

/** One bookmark: its object, the bookmark it is inside (-1 at the top level), the page it opens (from 1), and whether it shows what is inside it. */
export type Bookmark = { id: string; dict: Dict; parent: number; page: number | undefined; open: boolean };

/** The most characters of an outer bookmark's title said in a label. */
const maxInside = 80;

/** Gives the page a destination opens, from 1: written out, or named in either of the two places a PDF names them. Undefined when there is none. */
function pageFinder(document: DocumentRead): (item: Dict) => number | undefined {
  const pageOf = new Map(document.read.pages.map((page, index) => [page.id, index + 1]));
  let names: Map<string, unknown> | undefined;
  // The name tree, read once and only when a bookmark names a place: each node visited once, however it is linked.
  const named = () => {
    if (names) return names;
    names = new Map();
    const tree = followed(document, document.catalog['/Names']);
    const seen = new Set<unknown>();
    const waiting: unknown[] = isDict(tree) ? [tree['/Dests']] : [];
    while (waiting.length > 0) {
      const reference = waiting.pop();
      const node = followed(document, reference);
      const once = isRef(reference) ? reference : node;
      if (!isDict(node) || seen.has(once)) continue;
      seen.add(once);
      const pairs = followed(document, node['/Names']);
      if (Array.isArray(pairs) && !seen.has(pairs)) {
        seen.add(pairs);
        for (let at = 0; at + 1 < pairs.length; at += 2) if (typeof pairs[at] === 'string' && !names.has(pairs[at] as string)) names.set(pairs[at] as string, pairs[at + 1]);
      }
      const kids = followed(document, node['/Kids']);
      if (Array.isArray(kids) && !seen.has(kids)) {
        seen.add(kids);
        for (const kid of kids) waiting.push(kid);
      }
    }
    return names;
  };
  return (item) => {
    let target = followed(document, item['/Dest']);
    if (target === undefined || target === null) {
      const action = followed(document, item['/A']);
      if (!isDict(action) || action['/S'] !== '/GoTo') return undefined;
      target = followed(document, action['/D']);
    }
    if (typeof target === 'string') {
      const old = target.startsWith('/') ? followed(document, document.catalog['/Dests']) : undefined;
      target = followed(document, isDict(old) ? (Object.hasOwn(old, target) ? old[target] : undefined) : named().get(target));
      if (isDict(target)) target = followed(document, target['/D']);
    }
    const page: unknown = Array.isArray(target) ? target[0] : undefined;
    return typeof page === 'string' ? pageOf.get(page) : undefined;
  };
}

/** Every bookmark in the order a reader lists them; `'broken'` for a list that loops, shares a bookmark or holds something else; `'many'` past `most`. */
export function readBookmarks(document: DocumentRead, most: number): Bookmark[] | 'broken' | 'many' {
  const { catalog, catalogId, resolve, read } = document;
  const root = followed(document, catalog['/Outlines']);
  if (root === undefined || root === null) return [];
  if (!isDict(root)) return 'broken';
  // Never the catalog, a page or the list itself taken for a bookmark: each is about to be written.
  const seen = new Set<string>([catalogId, ...read.pages.map((page) => page.id)]);
  if (isRef(catalog['/Outlines'])) {
    if (seen.has(catalog['/Outlines'])) return 'broken';
    seen.add(catalog['/Outlines']);
  }
  const pageOf = pageFinder(document);
  const found: Bookmark[] = [];
  const waiting: { id: unknown; parent: number }[] = [{ id: root['/First'], parent: -1 }];
  while (waiting.length > 0) {
    const { id, parent } = waiting.pop()!;
    if (id === undefined || id === null) continue;
    if (!isRef(id) || seen.has(id)) return 'broken';
    const dict = resolve(id);
    // A link to an object that is not there ends the list, as readers take it.
    if (dict === undefined || dict === null) continue;
    if (!isDict(dict)) return 'broken';
    if (found.length === most) return 'many';
    seen.add(id);
    const count = resolve(dict['/Count']);
    found.push({ id, dict, parent, page: pageOf(dict), open: typeof count === 'number' && count > 0 });
    waiting.push({ id: dict['/Next'], parent }, { id: dict['/First'], parent: found.length - 1 });
  }
  return found;
}

/** What each box is: a bookmark's title, by its place in the list, or a new bookmark for a page. */
type Box = { bookmark: number } | { page: number };
type Plan = { bookmarks: Bookmark[]; boxes: Box[] };

const cut = (words: string) => {
  const letters = [...words];
  return letters.length > maxInside ? `${letters.slice(0, maxInside).join('')}…` : words;
};

/** The boxes in page order: for each page, its bookmarks, then the empty box for a new one. A bookmark that opens no page comes first, on page 1. */
export function listBookmarks(document: DocumentRead, most: number = maxFields): ListedFields<Plan> {
  const pages = document.read.pages.length;
  const bookmarks = readBookmarks(document, most);
  if (bookmarks === 'broken') return { kind: 'turned-away', reason: 'too-large-to-check' };
  if (bookmarks === 'many' || bookmarks.length + pages > most) return { kind: 'turned-away', reason: 'too-many-fields' };
  const byPage: number[][] = Array.from({ length: pages + 1 }, () => []);
  bookmarks.forEach(({ page }, index) => byPage[page ?? 0]!.push(index));
  const titles = bookmarks.map(({ dict }) => shownWords(followed(document, dict['/Title'])));
  const fields: FormField[] = [];
  const boxes: Box[] = [];
  const list = (index: number, page: number) => {
    const { parent, page: opens } = bookmarks[index]!;
    const inside = parent < 0 ? '' : titles[parent] ? `, inside “${cut(titles[parent])}”` : `, inside bookmark ${parent + 1}`;
    const label = `Bookmark ${index + 1}${inside}${opens === undefined ? ' (opens no page of this file)' : ''}`;
    const value = titles[index];
    fields.push(value === undefined ? { kind: 'left', label, page, why: 'cannot-check' } : { kind: 'text', label, page, value, maxLength: maxAnswer, characters: 'any-letters' });
    boxes.push({ bookmark: index });
  };
  for (const index of byPage[0]!) list(index, 1);
  for (let page = 1; page <= pages; page += 1) {
    for (const index of byPage[page]!) list(index, page);
    fields.push({ kind: 'text', label: `New bookmark to page ${page}`, page, value: '', maxLength: maxAnswer, characters: 'any-letters' });
    boxes.push({ page });
  }
  return { kind: 'form', fields, plan: { bookmarks, boxes } };
}

/** The top left corner of a page as it is shown, in the page's own units, for a new bookmark to open at. */
export function topLeft({ turn, box }: Pick<PagePlace, 'turn' | 'box'>): [number, number] {
  const [left, bottom, right, top] = box;
  const [x, y] = turn === 90 ? [left, bottom] : turn === 180 ? [right, bottom] : turn === 270 ? [right, top] : [left, top];
  return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
}

/** A bookmark in the new list: its object, what it held, its new title if changed, and what is inside it. */
type Node = { id: string; dict: Dict; title: string | undefined; kids: Node[]; open: boolean; page: number | undefined; visible: number };

/** The new list from the changed titles ('' takes a bookmark out) and the new titles by page. Bookmarks are in list order, so each comes after the one it is inside. */
export function newList(bookmarks: readonly Bookmark[], titles: ReadonlyMap<number, string>, added: readonly { page: number; title: string; id: string; dict: Dict }[]): Node[] {
  const inside: number[][] = bookmarks.map(() => []);
  const top: number[] = [];
  bookmarks.forEach(({ parent }, index) => (parent < 0 ? top : inside[parent]!).push(index));
  // From the last to the first, so what is inside a bookmark is settled before it is. A removed one stands for what was inside it.
  const settled: Node[][] = bookmarks.map(() => []);
  for (let index = bookmarks.length - 1; index >= 0; index -= 1) {
    const { id, dict, open, page } = bookmarks[index]!;
    const kids = inside[index]!.flatMap((kid) => settled[kid]!);
    const title = titles.get(index);
    settled[index] = title === '' ? kids : [{ id, dict, title, kids, open, page, visible: 0 }];
  }
  const list = top.flatMap((index) => settled[index]!);
  for (const { page, title, id, dict } of added) {
    const later = list.findIndex((node) => node.page !== undefined && node.page > page);
    list.splice(later < 0 ? list.length : later, 0, { id, dict, title, kids: [], open: false, page, visible: 0 });
  }
  return list;
}

/** Writes each bookmark's links, count and title, changed ones only, and gives the list's own first, last and count. */
function linked(list: readonly Node[], rootId: string, write: (id: string, dict: Dict) => void): Dict {
  // Every node with its neighbours, outer ones first; counted from the last back, so each inside is counted before.
  const order: { node: Node; parent: string; before: Node | undefined; after: Node | undefined }[] = [];
  const level = (nodes: readonly Node[], parent: string) => nodes.forEach((node, at) => order.push({ node, parent, before: nodes[at - 1], after: nodes[at + 1] }));
  level(list, rootId);
  for (let at = 0; at < order.length; at += 1) level(order[at]!.node.kids, order[at]!.node.id);
  const shown = (nodes: readonly Node[]) => nodes.reduce((sum, node) => sum + 1 + (node.open ? node.visible : 0), 0);
  for (let at = order.length - 1; at >= 0; at -= 1) {
    const { node, parent, before, after } = order[at]!;
    node.visible = shown(node.kids);
    const dict: Dict = { ...node.dict };
    const set = (key: string, value: unknown) => {
      if (value === undefined) delete dict[key];
      else dict[key] = value;
    };
    if (node.title !== undefined) dict['/Title'] = `u:${node.title}`;
    set('/Parent', parent);
    set('/Prev', before?.id);
    set('/Next', after?.id);
    set('/First', node.kids[0]?.id);
    set('/Last', node.kids[node.kids.length - 1]?.id);
    set('/Count', node.kids.length === 0 ? undefined : node.open ? node.visible : -node.visible);
    if (JSON.stringify(dict) !== JSON.stringify(node.dict)) write(node.id, dict);
  }
  return { '/First': list[0]!.id, '/Last': list[list.length - 1]!.id, '/Count': shown(list) };
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Edit bookmarks takes one file.');
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  const source: PlainSource = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
  const document = await openDocument(tools, source.plain!);
  const listed = listBookmarks(document);
  if (listed.kind !== 'form') throw new Error('The bookmarks could not be read.');
  const answers = acceptedAnswers(listed.fields, formKeyOf(listed.fields), options);
  if (!answers) throw new AnswerRefused();
  const { catalog, catalogId, read } = document;
  const { bookmarks, boxes } = listed.plan;
  const titles = new Map<number, string>();
  const added: { page: number; title: string; id: string; dict: Dict }[] = [];
  let next = read.max;
  const newId = () => `${(next += 1)} 0 R`;
  const outlines = followed(document, catalog['/Outlines']);
  const rootId = isRef(catalog['/Outlines']) && isDict(outlines) ? catalog['/Outlines'] : newId();
  for (const [field, value] of [...answers].sort(([a], [b]) => a - b)) {
    const box = boxes[field]!;
    if ('bookmark' in box) titles.set(box.bookmark, value as string);
    else if (value !== '') {
      const page = read.pages[box.page - 1]!;
      added.push({ page: box.page, title: value as string, id: newId(), dict: { '/Dest': [page.id, '/XYZ', ...topLeft(page.place), null] } });
    }
  }
  const list = newList(bookmarks, titles, added);
  onProgress({ stage: 'writing', percent: 40 });
  const output = await writeDocument(
    tools,
    source,
    { size: file.length, pages: read.pages.length, max: next },
    (update) => {
      const root: Dict = { ...catalog };
      if (list.length === 0) {
        // No bookmark is left: no empty list, and nothing that asks a reader to open one.
        delete root['/Outlines'];
        if (root['/PageMode'] === '/UseOutlines') delete root['/PageMode'];
      } else {
        const ends = linked(list, rootId, (id, dict) => update.entry(id, { value: dict }));
        update.entry(rootId, { value: { ...(isDict(outlines) ? outlines : { '/Type': '/Outlines' }), ...ends } });
        root['/Outlines'] = rootId;
      }
      if (JSON.stringify(root) !== JSON.stringify(catalog)) update.entry(catalogId, { value: root });
    },
    (percent) => onProgress({ stage: 'writing', percent: Math.min(40 + percent * 0.55, 95) }),
  );
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

export const inspect: Inspector = listingInspector(async (_tools, _plain, document) => listBookmarks(document));
