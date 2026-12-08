// The page-tree check every tool that reads PDFs runs (fix-page-tree-counts, design decisions 3 and 4): one walk over a
// file's listing of dictionaries (qpdf-dicts.ts), from the catalog's /Pages, that passes a tree only when PDF.js, which
// finds page N by skipping subtrees by their /Count and inherits up /Parent, and qpdf, which walks /Kids and copies
// values down from the root, must find the same page object for every page number.
//
// The walk mirrors what qpdf's own page walk follows: a kid that is a dictionary with /Kids is a node, any other
// dictionary a page, a dictionary written inside a /Kids array is followed like any other (and is a fault), and any
// other entry is not followed. It never stops at the first problem: it records it and carries on, entering each node
// once and looking at each indirect /Kids array once, with an explicit stack, so the work is linear in the listing and
// the count of repeated page listings (each a copy qpdf would make) covers every reachable entry whatever other fault
// the tree has. Past the allowance, `repeats` wins over any other problem, then `depth`: Repair PDF can fix neither, so
// every tool turns such a file away as too many parts to check rather than sending it to Repair.
//
// Problem codes are fixed words; nothing of the file goes into them, an error or the console.

import { isDict, isRef, type Dict, type Dictionaries } from './qpdf-dicts';

/** How deep the page tree may go below its root, and how deep inherited values are followed (pages.ts imports it from here). */
export const treeDepthLimit = 64;
/** How many page listings beyond the distinct pages a tree may hold: qpdf copies a page once for each extra listing. */
export const repeatAllowance = 1000;

/**
 * Why a tree fails: `catalog` (no catalog, or its /Pages not an indirect dictionary with no /Parent), `count` (a node's
 * /Count is not a whole number equal to the pages below it), `repeat` (a node, an indirect /Kids array or a page object
 * reached twice), `kid` (a /Kids that is not an array, or an entry that is not an indirect dictionary), `parent` (a kid's
 * /Parent is not the node listing it, or a page listed by two nodes), `shape` (a page not typed with the direct name
 * /Page, or a node or the root typed /Page or with a /Type that is not a direct name), `depth` (more than 64 levels
 * below the root; given over any problem but `repeats`) and `repeats` (more page listings beyond the distinct pages
 * than the allowance; given over any other problem).
 */
export type TreeProblem = 'catalog' | 'count' | 'repeat' | 'kid' | 'parent' | 'shape' | 'depth' | 'repeats';

/** What the walk found: the page ids in order (repeats kept) when the tree passes, or its problem. */
export type PageTree = { pages: string[] } | { problem: TreeProblem };

/**
 * The same walk, for Repair PDF: the problem if any, and for every indirect node the pages found below it and for
 * every indirect kid the indirect node that listed it first, so a repair can set each /Count and /Parent.
 */
export type PageTreeCounts = {
  problem: TreeProblem | undefined;
  counts: Map<string, number>;
  parents: Map<string, string>;
  /** Each indirect kid walked: a `node` (it has /Kids) or a `page`. */
  kinds: Map<string, 'node' | 'page'>;
  /** The root's id (the catalog's /Pages), when it is an indirect dictionary. */
  root: string | undefined;
  pages: number;
};

/**
 * Whether a node's /Type may stand: none, or a direct name other than /Page. An indirect /Type (in qpdf's JSON, the
 * string `N G R`) is refused: PDF.js resolves it, so a reference to the name /Page makes PDF.js show the node as a page
 * while qpdf walks it as a node (security M1); a string is refused with it. A page's must be exactly the direct /Page.
 */
const nodeTyped = (dict: Dict) => {
  const type = dict['/Type'];
  return type === undefined || (typeof type === 'string' && type.startsWith('/') && type !== '/Page');
};

type Frame = {
  /** The node's id, or null for a node written in place. */
  id: string | null;
  /** A token for the node listing a kid: its id, or a token of its own for a node written in place. */
  token: string;
  dict: Dict;
  kids: readonly unknown[];
  index: number;
  found: number;
  depth: number;
};

function walk(listing: Dictionaries): {
  problem: TreeProblem | undefined;
  pages: (string | null)[];
  counts: Map<string, number>;
  parents: Map<string, string>;
  kinds: Map<string, 'node' | 'page'>;
  root: string | undefined;
} {
  if (!(listing.objects instanceof Map)) throw new Error('The page tree was given something other than a listing.');
  const { objects } = listing;
  const pages: (string | null)[] = [];
  const counts = new Map<string, number>();
  const parents = new Map<string, string>();
  const kinds = new Map<string, 'node' | 'page'>();
  let problem: TreeProblem | undefined;
  let repeats = 0;
  let deep = false;
  const note = (found: TreeProblem) => {
    if (found === 'depth') deep = true;
    problem ??= found;
  };
  const dictOf = (id: unknown): Dict | undefined => {
    if (!isRef(id)) return undefined;
    const entry = objects.get(id);
    return entry && 'value' in entry && isDict(entry.value) ? entry.value : undefined;
  };
  const catalog = dictOf(listing.trailer?.['/Root']);
  const named = catalog?.['/Pages'];
  const root = dictOf(named);
  const rootId = root && isRef(named) ? named : undefined;
  // Too many repeats wins over everything, then depth (Repair PDF cannot fix either: it would only turn them away).
  const finish = () => ({ problem: repeats > repeatAllowance ? ('repeats' as const) : deep ? ('depth' as const) : problem, pages, counts, parents, kinds, root: rootId });
  if (!catalog || !root || rootId === undefined) {
    note('catalog');
    return finish();
  }
  if (Object.hasOwn(root, '/Parent')) note('catalog');
  if (!nodeTyped(root)) note('shape');

  // Nodes entered, indirect /Kids arrays looked at, and each page's first listing node, so nothing is walked twice.
  const entered = new Set<string>([rootId]);
  const arrays = new Set<string>();
  const listedBy = new Map<string, string>();
  let inPlace = 0;

  /** A node's /Kids as an array to walk once: an indirect array is looked at only the first time it is reached. */
  const kidsOf = (dict: Dict): readonly unknown[] => {
    const value: unknown = dict['/Kids'];
    if (Array.isArray(value)) return value;
    if (isRef(value)) {
      if (arrays.has(value)) {
        note('repeat');
        return [];
      }
      arrays.add(value);
      const entry = objects.get(value);
      if (entry && 'value' in entry && Array.isArray(entry.value)) return entry.value as unknown[];
    }
    note('kid');
    return [];
  };
  const stack: Frame[] = [{ id: rootId, token: rootId, dict: root, kids: kidsOf(root), index: 0, found: 0, depth: 0 }];

  const enter = (id: string | null, dict: Dict, parent: Frame) => {
    const depth = parent.depth + 1;
    if (depth > treeDepthLimit) note('depth');
    stack.push({ id, token: id ?? `in place ${inPlace++}`, dict, kids: kidsOf(dict), index: 0, found: 0, depth });
  };
  const listPage = (id: string | null, dict: Dict, parent: Frame) => {
    if (dict['/Type'] !== '/Page') note('shape');
    if (parent.depth + 1 > treeDepthLimit) note('depth');
    parent.found += 1;
    pages.push(id);
    if (id === null) return;
    kinds.set(id, 'page');
    const first = listedBy.get(id);
    if (first === undefined) {
      listedBy.set(id, parent.token);
      if (parent.id !== null) parents.set(id, parent.id);
    } else {
      // A page listed again: qpdf copies it, and PDF.js refuses it as a loop in some layouts and not others (its
      // last-page check and its page lookup keep a set of objects met), so it is a fault wherever it is. Still counted,
      // so past the allowance the file is turned away as too many parts.
      repeats += 1;
      note(first === parent.token ? 'repeat' : 'parent');
    }
  };

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    if (frame.index >= frame.kids.length) {
      stack.pop();
      const stated = frame.dict['/Count'];
      const count = isRef(stated) ? objects.get(stated) : undefined;
      const value = count && 'value' in count ? count.value : stated;
      if (!(typeof value === 'number' && Number.isInteger(value) && value === frame.found)) note('count');
      if (frame.id !== null) counts.set(frame.id, frame.found);
      const above = stack[stack.length - 1];
      if (above) above.found += frame.found;
      continue;
    }
    const entry = frame.kids[frame.index++];
    if (isRef(entry)) {
      const dict = dictOf(entry);
      if (!dict) {
        note('kid');
        continue;
      }
      if (dict['/Parent'] !== frame.id) note('parent');
      if (Object.hasOwn(dict, '/Kids')) {
        if (!nodeTyped(dict)) note('shape');
        if (entered.has(entry)) {
          note('repeat');
          continue;
        }
        entered.add(entry);
        kinds.set(entry, 'node');
        if (frame.id !== null) parents.set(entry, frame.id);
        enter(entry, dict, frame);
      } else {
        listPage(entry, dict, frame);
      }
    } else if (isDict(entry)) {
      // Written in place inside the array: a fault, but followed as qpdf follows it, so the listings below are counted.
      note('kid');
      if (Object.hasOwn(entry, '/Kids')) enter(null, entry, frame);
      else listPage(null, entry, frame);
    } else {
      note('kid');
    }
  }
  return finish();
}

/** The page ids in order when the tree passes, or why it fails. */
export function pageTree(listing: Dictionaries): PageTree {
  const { problem, pages } = walk(listing);
  return problem === undefined ? { pages: pages as string[] } : { problem };
}

/** The same walk for Repair PDF: each indirect node's pages and each indirect kid's listing node, with the problem if any. */
export function pageTreeCounts(listing: Dictionaries): PageTreeCounts {
  const { problem, pages, counts, parents, kinds, root } = walk(listing);
  return { problem, counts, parents, kinds, root, pages: pages.length };
}

/**
 * In a job that draws with PDF.js (Crop PDF, PDF to JPG and PNG, PDF to text): stops with "The pages could not be read."
 * unless PDF.js finds page `page` (from 1) as the object the walk found for that number. A page past PDF.js's bounds
 * (`PageTooLarge`, known by its name) goes on as it is, for the tool to handle as it handles any such page.
 */
export async function expectWalkedPage(doc: { pageRef(page: number): Promise<string> }, page: number, ids: readonly string[]): Promise<void> {
  // Any other failure to find the page is no page at all: nothing of PDF.js's error is kept.
  const found = await doc.pageRef(page).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'PageTooLarge') throw error;
    return null;
  });
  if (found === null || found !== ids[page - 1]) throw new Error('The pages could not be read.');
}
