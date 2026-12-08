// The page-tree check (src/engines/page-tree.ts, fix-page-tree-counts design decisions 3 and 4): every scenario of
// tool-engines "What a page tree must be to pass", "The walk follows what qpdf follows" and "Repeated page listings
// are bounded", each by its problem code or page count, on files written byte by byte and listed by the qpdf the
// browser uses.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageTree, pageTreeCounts, repeatAllowance, treeDepthLimit } from '../../src/engines/page-tree';
import { treeDepthLimit as pagesDepthLimit } from '../../src/engines/pages';
import type { Dictionaries } from '../../src/engines/qpdf-dicts';
import { chain, flatFour, indirectTypeDecoy, listingOf, lyingCounts, nestedFour, node, page, repeated, treeFile, typeRef, withIndirectType, writePdf, treeObjects, type TreeNode } from './page-tree-helpers';

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));
const check = async (tree: TreeNode, options: { catalogExtra?: string } = {}) => pageTree(await listingOf(treeFile(tree, options)));
const pagesOf = (result: ReturnType<typeof pageTree>) => ('pages' in result ? result.pages.length : result.problem);

describe('a sound tree', () => {
  it('passes four pages flat and nested, with their ids in qpdf order', async () => {
    const flat = await check(flatFour());
    expect(flat).toEqual({ pages: ['4 0 R', '6 0 R', '8 0 R', '10 0 R'] });
    expect(pagesOf(await check(nestedFour()))).toBe(4);
  });

  it('defines the depth limit pages.ts uses', () => {
    expect(treeDepthLimit).toBe(64);
    expect(pagesDepthLimit).toBe(treeDepthLimit);
    expect(repeatAllowance).toBe(1000);
  });

  it('passes an empty node counted right', async () => {
    expect(pagesOf(await check(node([...flatFour().kids, node([], { count: 0 })])))).toBe(4);
  });

  it('refuses a page listed twice by the same node (PDF.js refuses a page met twice as a loop in some layouts)', async () => {
    expect(await check(node([page('one'), page('two'), page('one', { same: true }), page('three')]))).toEqual({ problem: 'repeat' });
    expect(pageTreeCounts(await listingOf(treeFile(node([page('one'), page('two'), page('one', { same: true })]))))).toMatchObject({ problem: 'repeat', pages: 3 });
  });

  it('passes a root with no /Type (warning.pdf), and passes every readable fixture with its page count', async () => {
    const counts: Record<string, number> = { 'text.pdf': 3, 'pages-500.pdf': 500, 'warning.pdf': 3, 'mixed.pdf': 4, 'multilingual.pdf': 5 };
    for (const [name, pages] of Object.entries(counts)) expect(pagesOf(pageTree(await listingOf(fixture(name)))), name).toBe(pages);
    expect(pagesOf(pageTree(await listingOf(fixture('password.pdf'), 'open-sesame')))).toBe(3);
  });
});

describe('counts that lie', () => {
  it('refuses page-tree-lies.pdf and its shape', async () => {
    expect(pageTree(await listingOf(fixture('page-tree-lies.pdf')))).toEqual({ problem: 'count' });
    expect(await check(lyingCounts())).toEqual({ problem: 'count' });
  });

  it('refuses a root count of 3 or 6', async () => {
    expect(await check(flatFour({ count: 3 }))).toEqual({ problem: 'count' });
    expect(await check(flatFour({ count: 6 }))).toEqual({ problem: 'count' });
  });

  it('refuses an inner node over two pages with no /Count, (x), 2.5 or 0', async () => {
    for (const count of [null, '(x)', '2.5', 0]) expect(await check(nestedFour({ count })), String(count)).toEqual({ problem: 'count' });
  });
});

describe('a node or array reached twice', () => {
  it('refuses the root listing one node twice', async () => {
    const objects = treeObjects(nestedFour());
    // The root lists its first inner node (4 0 R) twice, and its count says 6.
    objects.set(2, objects.get(2)!.replace('/Kids [4 0 R ', '/Kids [4 0 R 4 0 R ').replace('/Count 4', '/Count 6'));
    expect(pageTree(await listingOf(writePdf(objects)))).toEqual({ problem: 'repeat' });
  });

  it('refuses a /Kids pointing back to an ancestor, and ends', async () => {
    const objects = treeObjects(nestedFour());
    objects.set(4, objects.get(4)!.replace('/Kids [', '/Kids [2 0 R '));
    // The root met again is not entered again; its own /Parent (none) is not the node listing it, which is met first.
    const result = pageTree(await listingOf(writePdf(objects)));
    expect('problem' in result && ['parent', 'repeat'].includes(result.problem)).toBe(true);
  });

  it('refuses two nodes naming one indirect /Kids array', async () => {
    expect(await check(nestedFour({ sharedKids: 'a' }, { sharedKids: 'a' }))).toEqual({ problem: 'repeat' });
  });
});

describe('kids the two programs read differently', () => {
  it('refuses a dictionary written in place, a missing object, a number, and /Kids that is not an array', async () => {
    expect(await check(node([page('one', { inPlace: true }), page('two'), page('three'), page('four')]))).toEqual({ problem: 'kid' });
    expect(await check(node([...flatFour().kids, { raw: '999 0 R' }]))).toEqual({ problem: 'kid' });
    expect(await check(node([...flatFour().kids, { raw: '7' }]))).toEqual({ problem: 'kid' });
    expect(await check(nestedFour({ kidsRaw: '7' }, {}, { count: 2 }))).toEqual({ problem: 'kid' });
  });

  it('refuses a dictionary typed /Page that also has /Kids', async () => {
    expect(await check(nestedFour({ type: '/Page' }))).toEqual({ problem: 'shape' });
  });

  it('refuses a /Type that is not a direct name, on a node, the root or a page (security M1: PDF.js resolves it)', async () => {
    const indirect = async (tree: TreeNode, name: string) => pageTree(await listingOf(writePdf(withIndirectType(tree, name))));
    // PDF.js shows the node as a page drawing DECOY; qpdf walks it as a node.
    expect(pageTree(await listingOf(indirectTypeDecoy()))).toEqual({ problem: 'shape' });
    expect(await indirect(nestedFour({ type: typeRef }), '/Pages')).toEqual({ problem: 'shape' });
    expect(await indirect(flatFour({ type: typeRef }), '/Pages')).toEqual({ problem: 'shape' });
    expect(await indirect(node([page('one', { type: typeRef }), page('two'), page('three'), page('four')]), '/Page')).toEqual({ problem: 'shape' });
    // A string, not a name.
    expect(await check(nestedFour({ type: '(Pages)' }))).toEqual({ problem: 'shape' });
    // A node or root with another direct name, or none, still passes.
    expect(pagesOf(await check(nestedFour({ type: null }, { type: '/Foo' }, { type: null })))).toBe(4);
  });

  it('refuses a dictionary with no /Kids that is not typed /Page, including a /Pages node whose /Kids is null or missing', async () => {
    expect(await check(node([page('one', { type: '/Pages' }), page('two'), page('three'), page('four')]))).toEqual({ problem: 'shape' });
    expect(await check(nestedFour({ kidsRaw: 'null', count: 0 }, {}, { count: 2 }))).toEqual({ problem: 'shape' });
    expect(await check(nestedFour({ kidsRaw: '999 0 R', count: 0 }, {}, { count: 2 }))).toEqual({ problem: 'shape' });
  });
});

describe('malformed shapes both programs read alike', () => {
  it('refuses a page with no /Type, a page written in place, and one page object listed by two nodes', async () => {
    expect(await check(node([page('one', { type: null }), page('two'), page('three'), page('four')]))).toEqual({ problem: 'shape' });
    expect(await check(node([page('one'), page('two', { inPlace: true }), page('three'), page('four')]))).toEqual({ problem: 'kid' });
    expect(await check(node([node([page('one'), page('two')]), node([page('three'), page('one', { same: true })])]))).toEqual({ problem: 'parent' });
  });
});

describe('a /Parent that lies', () => {
  it('refuses a page whose /Parent names another node, is written in place, or is missing', async () => {
    expect(await check(nestedFour({}, { kids: [page('three', { parent: '4 0 R' }), page('four')] }))).toEqual({ problem: 'parent' });
    expect(await check(node([page('one', { parent: '<< /Type /Pages >>' }), page('two'), page('three'), page('four')]))).toEqual({ problem: 'parent' });
    expect(await check(node([page('one', { parent: null }), page('two'), page('three'), page('four')]))).toEqual({ problem: 'parent' });
  });

  it('refuses a root with a /Parent', async () => {
    expect(await check(flatFour({ parent: '1 0 R' }))).toEqual({ problem: 'catalog' });
  });

  it('refuses a catalog with no /Pages, /Pages written in place, or no catalog (qpdf itself cannot list such files)', async () => {
    const listing = await listingOf(treeFile(flatFour()));
    const withCatalog = (value: unknown): Dictionaries => ({ ...listing, objects: new Map([...listing.objects, ['1 0 R', { value }]]) });
    expect(pageTree(withCatalog({ '/Type': '/Catalog' }))).toEqual({ problem: 'catalog' });
    expect(pageTree(withCatalog({ '/Type': '/Catalog', '/Pages': { '/Type': '/Pages', '/Kids': [], '/Count': 0 } }))).toEqual({ problem: 'catalog' });
    expect(pageTree({ ...listing, trailer: {} })).toEqual({ problem: 'catalog' });
  });
});

describe('depth', () => {
  it('refuses a page 65 levels below the root, and passes one 64 levels below', async () => {
    expect(await check(chain(64))).toEqual({ problem: 'depth' });
    expect(pagesOf(await check(chain(63)))).toBe(1);
  });

  it('gives depth over any other problem but too many repeats, as Repair PDF cannot fix it', async () => {
    // A wrong /Count at the root, met before the depth: depth is still the problem given.
    expect(await check({ ...chain(65), count: 7 })).toEqual({ problem: 'depth' });
    // A lying /Parent on a page above the deep chain.
    expect(await check(node([page('one', { parent: '1 0 R' }), chain(65)]))).toEqual({ problem: 'depth' });
  });
});

describe('the walk follows what qpdf follows', () => {
  it('counts the pages below a node written in place with no repeats', async () => {
    const tree = node([node([page('one'), page('two')], { inPlace: true }), page('three'), page('four')]);
    const listing = await listingOf(treeFile(tree));
    expect(pageTree(listing)).toEqual({ problem: 'kid' });
    expect(pageTreeCounts(listing)).toMatchObject({ problem: 'kid', pages: 4 });
  });
});

describe('repeated page listings', () => {
  it('turns away 1,002 listings of one page object as too many, and refuses 1,001 as a repeat', async () => {
    expect(await check(repeated(1002))).toEqual({ problem: 'repeats' });
    expect(await check(repeated(1001))).toEqual({ problem: 'repeat' });
  });

  it('reports too many repeats beside a lying /Parent on page 1, a wrong earlier /Count, a root /Parent, or below 65 levels', async () => {
    const many = repeated(1002).kids;
    // A lying /Parent on page 1: the first listing of the repeated page names the catalog.
    expect(await check(node([page('one', { parent: '1 0 R' }), ...many.slice(1)]))).toEqual({ problem: 'repeats' });
    // A wrong /Count on a node met before the repeats.
    expect(await check(node([node([page('x1'), page('x2')], { count: 5 }), ...many]))).toEqual({ problem: 'repeats' });
    // A root with a /Parent.
    expect(await check(node(many, { parent: '1 0 R' }))).toEqual({ problem: 'repeats' });
    // The repeats more than 64 levels down.
    let deep: TreeNode = node(many);
    for (let level = 0; level < 65; level++) deep = node([deep]);
    expect(await check(deep)).toEqual({ problem: 'repeats' });
  });

  it('turns away 1,002 listings below a node written in place, and below one written in place inside another', async () => {
    const many = repeated(1002).kids;
    expect(await check(node([node(many, { inPlace: true })]))).toEqual({ problem: 'repeats' });
    expect(await check(node([node([node(many, { inPlace: true })], { inPlace: true })]))).toEqual({ problem: 'repeats' });
  });

  it('counts repeats over every reachable entry, each looked at once', async () => {
    const listing = await listingOf(treeFile(node([node(repeated(600).kids), node(repeated(600).kids.map((kid) => ({ ...kid, same: true as const })))])));
    // The second node lists the first node's page again: 1,199 extra listings, and a page listed by two nodes.
    expect(pageTree(listing)).toEqual({ problem: 'repeats' });
  });
});

describe('a listing that is not one', () => {
  it('throws a fixed sentence for something other than a listing', () => {
    expect(() => pageTree({ max: 0, objects: {} as unknown as Map<string, never>, trailer: null } as Dictionaries)).toThrow('The page tree was given something other than a listing.');
  });
});
