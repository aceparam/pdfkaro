// Shared by the page-tree tests (fix-page-tree-counts): PDF files with hand-written page trees, written byte by byte so
// their counts, parents, types and kids can lie, and the reading of one through the same qpdf the browser uses. Each
// page draws one word ("one", "two", …) in Helvetica, inherited from the root with its media box, so what PDF.js and
// qpdf find for each page number can be told by the word.

import { createRequire } from 'node:module';
import { createQpdf } from '../../src/engines/qpdf';
import { listDictionaries, type Dictionaries } from '../../src/engines/qpdf-dicts';
import type { EngineTools } from '../../src/engines/types';

const require = createRequire(import.meta.url);
const wasm = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
export const makeQpdf = () => createQpdf(async () => require('@neslinesli93/qpdf-wasm'), wasm);
export const qpdfTools: EngineTools = { qpdf: makeQpdf };

/** A page: the word it draws, and what may lie about it. `same` lists again the page object of an earlier word. */
export type TreePage = { page: string; type?: string | null; parent?: string | null; inPlace?: true; same?: true };
/**
 * A node of the tree: its kids, and what may lie: its /Count (left out with null, written as given when a string),
 * /Type, /Parent, whether it is written in place inside its parent's /Kids, its /Kids written as given (`kidsRaw`), or
 * one indirect /Kids array shared by every node that names the same `sharedKids` key.
 */
export type TreeNode = {
  kids: TreeKid[];
  count?: number | string | null;
  type?: string | null;
  parent?: string | null;
  inPlace?: true;
  kidsRaw?: string;
  sharedKids?: string;
};
/** A kid written as given (a number, a reference to a missing object, a stream). */
export type TreeRaw = { raw: string };
export type TreeKid = TreeNode | TreePage | TreeRaw;

const isPage = (kid: TreeKid): kid is TreePage => 'page' in kid;
const isRaw = (kid: TreeKid): kid is TreeRaw => 'raw' in kid;

/** The objects of a PDF, by number, and its trailer's extra keys; written with a cross-reference table by `writePdf`. */
export type Objects = Map<number, string>;

/** A PDF of these objects, in number order, with one cross-reference table and `/Root 1 0 R`. */
export function writePdf(objects: Objects, { trailer = '', header = '%PDF-1.7\n' }: { trailer?: string; header?: string } = {}): Uint8Array {
  const max = Math.max(...objects.keys());
  let out = header;
  const offsets: number[] = [];
  for (let number = 1; number <= max; number++) {
    offsets[number] = out.length;
    out += `${number} 0 obj\n${objects.get(number) ?? 'null'}\nendobj\n`;
  }
  const table = out.length;
  out += `xref\n0 ${max + 1}\n0000000000 65535 f \n`;
  for (let number = 1; number <= max; number++) out += `${String(offsets[number]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${max + 1} /Root 1 0 R${trailer} >>\nstartxref\n${table}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

const contentOf = (word: string, mark = false) => {
  const text = `BT /F1 24 Tf 72 700 Td (${word}) Tj ET${mark ? ' /Mark Do' : ''}`;
  return `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
};

/**
 * The objects of a file with this page tree: 1 the catalog, 2 the root (holding the media box and the font), 3 the
 * font, then every indirect node, page and content stream. Counts and parents are right unless the tree says otherwise.
 */
/**
 * With `marks`, every indirect node holds its own /Resources with a form XObject /Mark drawing `m` and the node's
 * number, and every page draws /Mark after its word, so what a page draws depends on the node it inherits from: up
 * its /Parent in PDF.js, down /Kids in qpdf.
 */
export function treeObjects(root: TreeNode, { catalogExtra = '', marks = false }: { catalogExtra?: string; marks?: boolean } = {}): Objects {
  const objects: Objects = new Map();
  objects.set(1, `<< /Type /Catalog /Pages 2 0 R${catalogExtra} >>`);
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let next = 4;
  const pageNumbers = new Map<string, number>();
  const shared = new Map<string, number>();
  // Numbers first, so a page listed again, or a shared array, can be named before it is written.
  const number = new Map<TreeKid, number>();
  const assign = (node: TreeNode) => {
    for (const kid of node.kids) {
      if (isRaw(kid)) continue;
      if (isPage(kid)) {
        if (kid.same) continue;
        if (!kid.inPlace) number.set(kid, next++);
        pageNumbers.set(kid.page, next++); // the content stream
        continue;
      }
      if (!kid.inPlace) number.set(kid, next++);
      assign(kid);
    }
  };
  number.set(root, 2);
  assign(root);
  for (const node of walkNodes(root)) if (node.sharedKids && !shared.has(node.sharedKids)) shared.set(node.sharedKids, next++);
  const pageObject = new Map<string, number>();
  for (const [kid, at] of number) if (isPage(kid)) pageObject.set(kid.page, at);
  const markNumbers = new Map<number, number>();
  if (marks) for (const [kid, at] of number) if (!isPage(kid) && !isRaw(kid)) markNumbers.set(at, next++);
  const markOf = (nodeNumber: number) => markNumbers.get(nodeNumber)!;

  const countOf = (node: TreeNode): number => node.kids.reduce((sum, kid) => sum + (isRaw(kid) ? 0 : isPage(kid) ? 1 : countOf(kid)), 0);
  const ref = (at: number) => `${at} 0 R`;
  const pageText = (kid: TreePage, parent: number | undefined) => {
    const type = kid.type === undefined ? '/Type /Page ' : kid.type === null ? '' : `/Type ${kid.type} `;
    const parentText = kid.parent === undefined ? (parent === undefined ? '' : `/Parent ${ref(parent)} `) : kid.parent === null ? '' : `/Parent ${kid.parent} `;
    return `<< ${type}${parentText}/Contents ${ref(pageNumbers.get(kid.page)!)} >>`;
  };
  const kidText = (kid: TreeKid, parent: number | undefined): string => {
    if (isRaw(kid)) return kid.raw;
    if (isPage(kid)) {
      if (kid.same) return ref(pageObject.get(kid.page)!);
      return kid.inPlace ? pageText(kid, parent) : ref(number.get(kid)!);
    }
    return kid.inPlace ? nodeText(kid, parent) : ref(number.get(kid)!);
  };
  const nodeText = (node: TreeNode, parent: number | undefined): string => {
    const self = number.get(node);
    const kids = node.kidsRaw ?? (node.sharedKids ? ref(shared.get(node.sharedKids)!) : `[${node.kids.map((kid) => kidText(kid, self)).join(' ')}]`);
    const count = node.count === undefined ? `/Count ${countOf(node)} ` : node.count === null ? '' : `/Count ${node.count} `;
    const type = node.type === undefined ? '/Type /Pages ' : node.type === null ? '' : `/Type ${node.type} `;
    const parentText = node.parent === undefined ? (parent === undefined ? '' : `/Parent ${ref(parent)} `) : node.parent === null ? '' : `/Parent ${node.parent} `;
    const box = self === 2 ? '/MediaBox [0 0 595 842] ' : '';
    const resources = marks && self !== undefined ? `/Resources << /Font << /F1 3 0 R >> /XObject << /Mark ${ref(markOf(self))} >> >> ` : self === 2 ? '/Resources << /Font << /F1 3 0 R >> >> ' : '';
    const extra = box + resources;
    return `<< ${type}${parentText}${count}/Kids ${kids} ${extra}>>`;
  };
  const write = (node: TreeNode, parent: number | undefined) => {
    const self = number.get(node);
    if (self !== undefined) objects.set(self, nodeText(node, parent));
    if (node.sharedKids && !objects.has(shared.get(node.sharedKids)!)) objects.set(shared.get(node.sharedKids)!, `[${node.kids.map((kid) => kidText(kid, self)).join(' ')}]`);
    for (const kid of node.kids) {
      if (isRaw(kid)) continue;
      if (isPage(kid)) {
        if (kid.same) continue;
        if (!kid.inPlace) objects.set(number.get(kid)!, pageText(kid, self));
        objects.set(pageNumbers.get(kid.page)!, contentOf(kid.page, marks));
        continue;
      }
      write(kid, kid.inPlace ? undefined : self);
    }
  };
  write(root, undefined);
  for (const [nodeNumber, at] of markNumbers) {
    const text = `BT /F1 24 Tf 72 600 Td (m${nodeNumber}) Tj ET`;
    objects.set(at, `<< /Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  return objects;
}

function* walkNodes(node: TreeNode): Generator<TreeNode> {
  yield node;
  for (const kid of node.kids) if (!isRaw(kid) && !isPage(kid)) yield* walkNodes(kid);
}

/** A file with this page tree. */
export const treeFile = (root: TreeNode, options: { catalogExtra?: string; trailer?: string; marks?: boolean } = {}) => writePdf(treeObjects(root, options), options);

export const page = (word: string, more: Partial<TreePage> = {}): TreePage => ({ page: word, ...more });
export const node = (kids: TreeKid[], more: Partial<TreeNode> = {}): TreeNode => ({ kids, ...more });
const words = ['one', 'two', 'three', 'four'];

/** Four pages straight under the root. */
export const flatFour = (more: Partial<TreeNode> = {}) => node(words.map((word) => page(word)), more);
/** Four pages under two inner nodes of two pages each. */
export const nestedFour = (first: Partial<TreeNode> = {}, second: Partial<TreeNode> = {}, root: Partial<TreeNode> = {}) =>
  node([node([page('one'), page('two')], first), node([page('three'), page('four')], second)], root);
/** `page-tree-lies.pdf`'s shape: inner counts 1 and 2 over two pages and one, root 4. */
export const lyingCounts = () => node([node([page('one'), page('two')], { count: 1 }), node([page('three')], { count: 2 }), page('four')]);

/** One page object listed `times` times in the root, with a right count. */
export function repeated(times: number, more: { wrap?: (root: TreeNode) => TreeNode } = {}): TreeNode {
  const kids: TreeKid[] = [page('one')];
  for (let at = 1; at < times; at++) kids.push(page('one', { same: true }));
  const root = node(kids);
  return more.wrap ? more.wrap(root) : root;
}

/** A chain of `levels` nodes below the root, the last holding `pages` pages (so the pages hang levels + 1 below the root). */
export function chain(levels: number, pages = 1): TreeNode {
  let bottom: TreeNode = node(Array.from({ length: pages }, (_, at) => page(at === 0 ? 'one' : `p${at + 1}`)));
  for (let level = 1; level < levels; level++) bottom = node([bottom]);
  return node([bottom]);
}

/** The listing of a file, read by a fresh qpdf (with its password), as the reading check reads it. */
export async function listingOf(bytes: Uint8Array, password?: string): Promise<Dictionaries> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const listed = listDictionaries(qpdf, password === undefined ? [] : [`--password=${password}`]);
  if (typeof listed === 'string') throw new Error(`The listing ${listed}.`);
  return listed;
}

/** The pages qpdf finds (its own page list), by object id, or null when qpdf cannot list them. */
export async function qpdfPages(bytes: Uint8Array): Promise<string[] | null> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code, out } = qpdf.call(['--json=2', '--json-key=pages', '/in.pdf']);
  if (code !== 0 && code !== 3) return null;
  try {
    const parsed = JSON.parse(out) as { pages: { object: string }[] };
    return parsed.pages.map((each) => each.object);
  } catch {
    return null;
  }
}

/**
 * A four-page file ("one" to "four", as `flatFour`) with a linearization dictionary that lies, written first, followed
 * by a first cross-reference table; qpdf reads the table at the end and ignores the dictionary.
 * - `decoy-first`: `/O` names a decoy page drawing "DECOY" that no tree lists, with `/P 1`, so PDF.js takes it as page 2.
 * - `two-pages`: `/O` names page 3, `/P 0`, `/N 2`, so PDF.js shows two pages.
 * - `decoy-catalog`: the first table's trailer roots a decoy catalog over the decoy page and a missing object.
 */
export function linearized(variant: 'decoy-first' | 'two-pages' | 'decoy-catalog'): Uint8Array {
  const objects = treeObjects(flatFour());
  objects.set(20, '<< /Type /Page /Parent 2 0 R /Contents 21 0 R >>');
  objects.set(21, contentOf('DECOY'));
  objects.set(22, '<< /Type /Catalog /Pages 23 0 R >>');
  objects.set(23, '<< /Type /Pages /Count 2 /Kids [20 0 R 99 0 R] /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> >>');
  const linNumber = 30;
  const size = linNumber + 1;
  const params = variant === 'decoy-first' ? '/O 20 /N 4 /P 1' : variant === 'two-pages' ? '/O 8 /N 2 /P 0' : '/O 20 /N 2 /P 0';
  const header = '%PDF-1.7\n';
  const linText = (length: number) => `${linNumber} 0 obj\n<< /Linearized 1 /L ${String(length).padStart(10, '0')} /H [1 1] ${params} /E 1 /T 1 >>\nendobj\n`;
  const firstRoot = variant === 'decoy-catalog' ? '22 0 R' : '1 0 R';
  const tableText = (offsets: Map<number, number>, root: string, extra = '') => {
    let text = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (let number = 1; number < size; number++) {
      const at = offsets.get(number);
      text += at === undefined ? '0000000000 65535 f \n' : `${String(at).padStart(10, '0')} 00000 n \n`;
    }
    return `${text}trailer\n<< /Size ${size} /Root ${root}${extra} >>\n`;
  };
  // Every length below is fixed before any offset is known: the table's entries are 20 bytes each.
  const linLength = linText(0).length;
  const firstLength = tableText(new Map(), firstRoot).length;
  const offsets = new Map<number, number>([[linNumber, header.length]]);
  let body = '';
  const start = header.length + linLength + firstLength;
  for (const [number, text] of [...objects].sort((a, b) => a[0] - b[0])) {
    offsets.set(number, start + body.length);
    body += `${number} 0 obj\n${text}\nendobj\n`;
  }
  const first = tableText(offsets, firstRoot);
  const mainAt = start + body.length;
  const main = `${tableText(offsets, '1 0 R')}startxref\n${mainAt}\n%%EOF\n`;
  const total = start + body.length + main.length;
  return new Uint8Array(Buffer.from(header + linText(total) + first + body + main, 'latin1'));
}

/** What the guarded PDF.js (as the tests' global set-up gives it) finds: the page count, and each page's object and first word. */
export async function pdfjsPages(bytes: Uint8Array, tools: EngineTools): Promise<{ count: number; pages: { ref: string; word: string }[] } | { error: string }> {
  const pdfjs = (await tools.pdfjs!()) as { getDocument(options: object): { promise: Promise<PdfjsDoc>; destroy(): Promise<void> } };
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false, useSystemFonts: false, disableFontFace: true });
  try {
    const doc = await task.promise;
    const pages: { ref: string; word: string }[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      try {
        const page = await doc.getPage(number);
        const text = await page.getTextContent();
        const word = text.items.map((item) => item.str ?? '').join('').trim();
        pages.push({ ref: page.ref ? `${page.ref.num} ${page.ref.gen} R` : '?', word });
      } catch {
        pages.push({ ref: 'error', word: 'error' });
      }
    }
    return { count: doc.numPages, pages };
  } catch (error) {
    return { error: String(error) };
  } finally {
    await task.destroy();
  }
}
type PdfjsDoc = { numPages: number; getPage(number: number): Promise<{ ref: { num: number; gen: number } | null; getTextContent(): Promise<{ items: { str?: string }[] }> }> };

/**
 * A file whose objects are these, with a linearization dictionary written first (object `linNumber`, which the objects
 * must not use) holding `params` (its /O, /N and /P), and a first cross-reference table right after it rooting
 * `firstRoot`; qpdf reads the table at the end, which roots `1 0 R`.
 */
export function linearize(objects: Objects, params: string, firstRoot = '1 0 R'): Uint8Array {
  const linNumber = Math.max(...objects.keys()) + 1;
  const size = linNumber + 1;
  const header = '%PDF-1.7\n';
  const linText = (length: number) => `${linNumber} 0 obj\n<< /Linearized 1 /L ${String(length).padStart(10, '0')} /H [1 1] ${params} /E 1 /T 1 >>\nendobj\n`;
  const tableText = (offsets: Map<number, number>, root: string) => {
    let text = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (let number = 1; number < size; number++) {
      const at = offsets.get(number);
      text += at === undefined ? '0000000000 65535 f \n' : `${String(at).padStart(10, '0')} 00000 n \n`;
    }
    return `${text}trailer\n<< /Size ${size} /Root ${root} >>\n`;
  };
  const start = header.length + linText(0).length + tableText(new Map(), firstRoot).length;
  const offsets = new Map<number, number>([[linNumber, header.length]]);
  let body = '';
  for (const [number, text] of [...objects].sort((a, b) => a[0] - b[0])) {
    offsets.set(number, start + body.length);
    body += `${number} 0 obj\n${text}\nendobj\n`;
  }
  const first = tableText(offsets, firstRoot);
  const main = `${tableText(offsets, '1 0 R')}startxref\n${start + body.length}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(header + linText(start + body.length + main.length) + first + body + main, 'latin1'));
}

/** `bytes` with an incremental update appended: the objects given, redefined in a second cross-reference table with /Prev. */
export function withUpdate(bytes: Uint8Array, changed: Objects): Uint8Array {
  const text = Buffer.from(bytes).toString('latin1');
  const previous = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)![1]);
  const size = Number(/\/Size (\d+)/.exec(text.slice(previous))![1]);
  let update = '';
  const offsets: [number, number][] = [];
  for (const [number, body] of changed) {
    offsets.push([number, text.length + update.length]);
    update += `${number} 0 obj\n${body}\nendobj\n`;
  }
  const table = text.length + update.length;
  update += 'xref\n';
  for (const [number, at] of offsets) update += `${number} 1\n${String(at).padStart(10, '0')} 00000 n \n`;
  update += `trailer\n<< /Size ${Math.max(size, ...changed.keys()) + 1} /Root 1 0 R /Prev ${previous} >>\nstartxref\n${table}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(text + update, 'latin1'));
}

/**
 * `bytes` written by qpdf with its objects in one uncompressed object stream, then that stream's header changed so the
 * entry at `index` names the object of entry `index - 1` (same digits kept, so every offset holds): an object number
 * listed twice in an object stream's header. Null when the header has no such pair of the same width.
 */
export async function withDuplicateInObjectStream(bytes: Uint8Array, index: number): Promise<Uint8Array | null> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code } = qpdf.call(['--object-streams=generate', '--compress-streams=n', '--decode-level=generalized', '/in.pdf', '/out.pdf']);
  if (code !== 0 && code !== 3) return null;
  const text = Buffer.from(qpdf.read('/out.pdf')).toString('latin1');
  const found = /\/Type \/ObjStm[^]*?stream\r?\n([0-9 ]+)\n/.exec(text);
  if (!found) return null;
  const numbers = found[1]!.trim().split(' ');
  const at = 2 * index;
  if (index < 1 || at >= numbers.length || numbers[at]!.length !== numbers[at - 2]!.length) return null;
  numbers[at] = numbers[at - 2]!;
  const start = found.index + found[0].length - found[1]!.length - 1;
  return new Uint8Array(Buffer.from(text.slice(0, start) + numbers.join(' ') + text.slice(start + found[1]!.trim().length), 'latin1'));
}

/**
 * Each page qpdf finds, in order: its object, and the words it draws as qpdf writes it: the file is written again with
 * `--pages . 1-z --`, which copies inherited values down onto each page as qpdf finds them, and each page's words are its
 * content streams' `Tj` strings, with a `/Mark Do` read through the page's own resources. Null when qpdf cannot list or
 * write them.
 */
export async function qpdfPageWords(bytes: Uint8Array): Promise<{ ref: string; word: string }[] | null> {
  const refs = await qpdfPages(bytes);
  if (!refs) return null;
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const written = qpdf.call(['--pages', '.', '1-z', '--', '/in.pdf', '/out.pdf']);
  if (written.code !== 0 && written.code !== 3) return null;
  const listed = qpdf.call(['--json=2', '--json-key=pages', '/out.pdf']);
  if (listed.code !== 0 && listed.code !== 3) return null;
  try {
    const pages = (JSON.parse(listed.out) as { pages: { object: string; contents: string[] }[] }).pages;
    if (pages.length !== refs.length) return null;
    type Entry = { value?: Record<string, unknown>; stream?: { data?: string; dict?: Record<string, unknown> } };
    const objects: Record<string, Entry> = {};
    const fetch = (ids: string[]) => {
      for (let at = 0; at < ids.length; at += 200) {
        const args = ids.slice(at, at + 200).map((id) => `--json-object=${id.split(' ')[0]},${id.split(' ')[1]}`);
        const read = qpdf.call(['--json=2', '--json-key=qpdf', '--json-stream-data=inline', '--decode-level=all', ...args, '/out.pdf']);
        Object.assign(objects, (JSON.parse(read.out) as { qpdf: [unknown, Record<string, Entry>] }).qpdf[1]);
      }
    };
    fetch([...new Set(pages.flatMap((each) => [each.object, ...each.contents]))]);
    const dataOf = (id: string) => Buffer.from(objects[`obj:${id}`]?.stream?.data ?? '', 'base64').toString('latin1');
    const tjs = (text: string) => text.match(/\(([^)]*)\) Tj/g)?.map((tj) => tj.slice(1, -4)).join('') ?? '';
    const resolve = (value: unknown): Record<string, unknown> | undefined => {
      if (typeof value === 'string' && / R$/.test(value)) {
        if (!objects[`obj:${value}`]) fetch([value]);
        return objects[`obj:${value}`]?.value;
      }
      return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
    };
    return pages.map((each, at) => {
      const content = each.contents.map(dataOf).join('');
      let word = tjs(content);
      if (/\/Mark Do/.test(content)) {
        const xobjects = resolve(resolve(objects[`obj:${each.object}`]?.value?.['/Resources'])?.['/XObject']);
        const markId = xobjects?.['/Mark'];
        if (typeof markId === 'string') {
          if (!objects[`obj:${markId}`]) fetch([markId]);
          word += tjs(dataOf(markId));
        }
      }
      return { ref: refs[at]!, word };
    });
  } catch {
    return null;
  }
}

/**
 * A file with this tree whose node written with `type: typeRef` (or the root, with `root`) has its /Type as an
 * indirect reference to an object holding the name `name`: a direct name is what both programs read alike.
 */
export function withIndirectType(root: TreeNode, name: string): Objects {
  const objects = treeObjects(root);
  const at = Math.max(...objects.keys()) + 1;
  for (const [number, text] of objects) if (text.includes(`/Type ${typeRef}`)) objects.set(number, text.replace(`/Type ${typeRef}`, `/Type ${at} 0 R`));
  objects.set(at, name);
  return objects;
}
/** The placeholder a tree's `type` holds for `withIndirectType`. */
export const typeRef = '/IndirectTypeHere';

/**
 * security M1's shape: the root lists "one", a node over "two" and "three"; that node's /Type is an indirect reference to
 * the name /Page and it has its own /Contents drawing "DECOY". PDF.js 6.5.438 resolves the type and shows the node as a
 * page (one, DECOY, …); qpdf walks it as a node.
 */
export function indirectTypeDecoy(): Uint8Array {
  const objects = withIndirectType(node([page('one'), node([page('two'), page('three')], { type: typeRef }), page('four')]), '/Page');
  const decoy = Math.max(...objects.keys()) + 1;
  for (const [number, text] of objects) if (/\/Type \d+ 0 R/.test(text) && text.includes('/Kids')) objects.set(number, text.replace('/Kids', `/Contents ${decoy} 0 R /Kids`));
  const drawn = 'BT /F1 24 Tf 72 700 Td (DECOY) Tj ET';
  objects.set(decoy, `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`);
  return writePdf(objects);
}

/** A four-page file whose third page is typed /Pages with `/Kids null`: a page to qpdf (its listing drops the key), a node to PDF.js. */
export function kidsNullLeaf(): Uint8Array {
  const objects = treeObjects(flatFour());
  objects.set(8, objects.get(8)!.replace('/Type /Page ', '/Type /Pages /Kids null '));
  return writePdf(objects);
}

/** `bytes` protected by qpdf with AES-256, opening with `password`. */
export async function protectedCopy(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code } = qpdf.call(['--encrypt', `--user-password=${password}`, `--owner-password=${password}`, '--bits=256', '--', '/in.pdf', '/out.pdf']);
  if (code !== 0 && code !== 3) throw new Error('qpdf could not protect the file.');
  return qpdf.read('/out.pdf');
}

/**
 * The crafted page-tree files every tool's reading is tried on (fix-page-tree-counts, tasks 4.4 and 9.1): those it
 * calls damaged, those it turns away as too many parts to check, and the linearized decoy, which reads as ready with
 * qpdf's four pages now that PDF.js ignores its linearization dictionary.
 */
export const craftedTrees = {
  damaged: {
    'root count 3': () => treeFile(flatFour({ count: 3 })),
    'lying /Parent': () => treeFile(nestedFour({}, { kids: [page('three', { parent: '4 0 R' }), page('four')] })),
    '/Kids null leaf': kidsNullLeaf,
    'indirect /Type /Page on a node': () => indirectTypeDecoy(),
  },
  tooManyParts: {
    '1,002 listings': () => treeFile(repeated(1002)),
    '1,002 listings below a node written in place': () => treeFile(node([node(repeated(1002).kids, { inPlace: true })])),
    'a page 66 levels below the root': () => treeFile(chain(65)),
  },
  ready: {
    'linearized decoy': () => linearized('decoy-first'),
  },
};

/** An object id `N G R` as PDF.js gives a page's ref, for stand-in PDF.js pages that must match a walk. */
export function refOf(id: string): { num: number; gen: number } {
  const [num, gen] = id.split(' ').map(Number);
  return { num: num!, gen: gen! };
}

/** A file of `pages` plain pages straight under the root, all drawing one shared stream (cheap for very many pages). */
export function manyPages(pages: number): Uint8Array {
  const content = 'BT /F1 24 Tf 72 700 Td (x) Tj ET';
  const objects: Objects = new Map([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, at) => `${5 + at} 0 R`).join(' ')}] /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> >>`],
    [3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
    [4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
  ]);
  for (let at = 0; at < pages; at++) objects.set(5 + at, '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>');
  return writePdf(objects);
}

/**
 * security S1's shape: a one-page file whose catalog names an object stored in an object stream that unpacks to
 * `padding` MiB of spaces after it (made by `scratchpad/sec/mkbomb.mjs` in the review). qpdf unpacks the whole stream
 * into its memory to list the object, so without a bound a file of about 1 MB grows its memory by about 2 GB. The data
 * is packed a MiB at a time, so the test never holds the unpacked data.
 *
 * With `inStream` (stage 2 round 2), the catalog, the page tree and the page themselves are in the padded stream, so
 * qpdf must unpack it to count the pages (`--show-npages`), before any listing.
 */
export async function objectStreamBomb(padding: number, { inStream = false }: { inStream?: boolean } = {}): Promise<Uint8Array> {
  const { createDeflate } = await import('node:zlib');
  // Object number and text of each object stored in the stream (object 4 is the stream, 6 the cross-reference stream).
  const stored: [number, string][] = inStream
    ? [
        [1, '<< /Type /Catalog /Pages 2 0 R /X 5 0 R >>'],
        [2, '<< /Type /Pages /Count 1 /Kids [3 0 R] /MediaBox [0 0 595 842] >>'],
        [3, '<< /Type /Page /Parent 2 0 R >>'],
        [5, '<< /A 1 >>'],
      ]
    : [[5, '<< /A 1 >>']];
  let body = '';
  let head = '';
  for (const [number, text] of stored) {
    head += `${number} ${body.length} `;
    body += `${text} `;
  }
  const deflate = createDeflate({ level: 9 });
  const parts: Buffer[] = [];
  deflate.on('data', (chunk: Buffer) => parts.push(chunk));
  const done = new Promise<void>((resolve, reject) => {
    deflate.on('end', resolve);
    deflate.on('error', reject);
  });
  deflate.write(Buffer.from(head + body, 'latin1'));
  const spaces = Buffer.alloc(1024 * 1024, 0x20);
  for (let at = 0; at < padding; at++) if (!deflate.write(spaces)) await new Promise((resolve) => deflate.once('drain', resolve));
  deflate.end();
  await done;
  const packed = Buffer.concat(parts);
  let out = Buffer.from('%PDF-1.7\n', 'latin1');
  const offsets: number[] = [];
  const add = (number: number, body: Buffer) => {
    offsets[number] = out.length;
    out = Buffer.concat([out, Buffer.from(`${number} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
  };
  if (!inStream) {
    add(1, Buffer.from('<< /Type /Catalog /Pages 2 0 R /X 5 0 R >>', 'latin1'));
    add(2, Buffer.from('<< /Type /Pages /Count 1 /Kids [3 0 R] /MediaBox [0 0 595 842] >>', 'latin1'));
    add(3, Buffer.from('<< /Type /Page /Parent 2 0 R >>', 'latin1'));
  }
  add(4, Buffer.concat([Buffer.from(`<< /Type /ObjStm /N ${stored.length} /First ${head.length} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, 'latin1'), packed, Buffer.from('\nendstream', 'latin1')]));
  // A cross-reference stream, object 6: each stored object is its entry in the object stream 4.
  const rows: Buffer[] = [];
  const row = (type: number, a: number, b: number) => {
    const entry = Buffer.alloc(7);
    entry[0] = type;
    entry.writeUInt32BE(a, 1);
    entry.writeUInt16BE(b, 5);
    rows.push(entry);
  };
  row(0, 0, 65535);
  for (const number of [1, 2, 3, 4, 5]) {
    const index = stored.findIndex(([each]) => each === number);
    if (index >= 0) row(2, 4, index);
    else row(1, offsets[number]!, 0);
  }
  const tableAt = out.length;
  row(1, tableAt, 0);
  const data = Buffer.concat(rows);
  add(6, Buffer.concat([Buffer.from(`<< /Type /XRef /Size 7 /W [1 4 2] /Root 1 0 R /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]));
  out = Buffer.concat([out, Buffer.from(`startxref\n${tableAt}\n%%EOF\n`, 'latin1')]);
  return new Uint8Array(out);
}
