// The page-tree check's agreement test (fix-page-tree-counts, design decision 3, task 2.3): for every file the check
// passes (the fixtures, the crafted shapes, and 300 seeded random files), the guarded PDF.js, as the site ships it, and
// qpdf find the same page object for every page number, drawing the same words; every random file the check refuses
// has a problem code; and for every random file, whatever the check says, the walk's count of page listings is at least
// the pages qpdf writes, so no repeated page qpdf would copy goes uncounted. This pins PDF.js 6.5.438 and qpdf 12.2:
// the upgrade steps in scripts/pdfjs-guard.mjs name it.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageTree, pageTreeCounts } from '../../src/engines/page-tree';
import { listDictionaries } from '../../src/engines/qpdf-dicts';
import {
  chain,
  flatFour,
  linearize,
  linearized,
  lyingCounts,
  makeQpdf,
  nestedFour,
  node,
  page,
  pdfjsPages,
  qpdfPageWords,
  repeated,
  treeFile,
  treeObjects,
  typeRef,
  indirectTypeDecoy,
  withDuplicateInObjectStream,
  withUpdate,
  writePdf,
  type Objects,
  type TreeKid,
  type TreeNode,
} from './page-tree-helpers';
import { tools } from './thumbnail-helpers';

const dir = join(__dirname, '../fixtures');
const passwords: Record<string, string> = { 'password.pdf': 'open-sesame', 'compress-password.pdf': 'open-sesame' };

/** The walk's verdict on a file, as the reading lists it (null when qpdf writes no listing: the file is damaged). */
async function verdict(bytes: Uint8Array, password?: string) {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const listing = listDictionaries(qpdf, password === undefined ? [] : [`--password=${password}`]);
  if (typeof listing === 'string') return null;
  return { tree: pageTree(listing), listings: pageTreeCounts(listing).pages };
}

/**
 * PDF.js and qpdf find the same object for every page number, and, for the files written here (one word a page, drawn
 * with `Tj`), the same words. The fixtures draw their text other ways, so for them only the objects are compared.
 */
async function expectAlike(bytes: Uint8Array, what: string, words = true) {
  const qpdf = await qpdfPageWords(bytes);
  expect(qpdf, `${what}: qpdf lists the pages`).not.toBeNull();
  const shown = await pdfjsPages(bytes, tools);
  if (words) expect(shown, what).toEqual({ count: qpdf!.length, pages: qpdf });
  else expect('pages' in shown ? { count: shown.count, refs: shown.pages.map((each) => each.ref) } : shown, what).toEqual({ count: qpdf!.length, refs: qpdf!.map((each) => each.ref) });
}

// ---------------------------------------------------------------------------
// Seeded random files.

function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Shape = { file: Uint8Array; faults: string[] };

/** A random file: a random tree, each fault with its own chance, then random changes to how the file is written. */
async function randomFile(seed: number): Promise<Shape> {
  const random = rng(seed);
  const chance = (p: number) => random() < p;
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]!;
  const faults: string[] = [];
  let words = 0;
  const pages: { kid: TreeKid; word: string }[] = [];
  const nodes: TreeNode[] = [];
  const build = (depth: number): TreeNode => {
    const kids: TreeKid[] = [];
    const count = Math.floor(random() * 4) + (depth === 0 ? 1 : 0);
    for (let at = 0; at < count; at++) {
      if (depth < 3 && chance(0.35)) {
        kids.push(build(depth + 1));
      } else {
        const word = `w${++words}`;
        const kid = page(word);
        pages.push({ kid, word });
        kids.push(kid);
      }
    }
    const made = node(kids);
    nodes.push(made);
    return made;
  };
  const root = build(0);
  const inner = nodes.filter((each) => each !== root);
  if (pages.length === 0) root.kids.push(page(`w${++words}`));
  const pagesNow = () => root.kids;

  if (chance(0.2) && nodes.length > 0) {
    const target = pick(nodes);
    target.count = pick([null, '(x)', '2.5', 0, 7, -1]);
    faults.push('count');
  }
  let repeatedWord: string | undefined;
  if (chance(0.2) && pages.length > 0) {
    const { word } = pick(pages);
    repeatedWord = word;
    const target = pick(nodes);
    const times = chance(0.1) ? 1001 + Math.floor(random() * 3) : 1 + Math.floor(random() * 3);
    for (let at = 0; at < times; at++) target.kids.push(page(word, { same: true }));
    faults.push(`repeat page ×${times}`);
  }
  if (chance(0.12) && pages.length > 0) {
    Object.assign(pick(pages).kid, { parent: pick(['1 0 R', '2 0 R', '<< >>', null]) });
    faults.push('page parent');
  }
  if (chance(0.1) && inner.length > 0) {
    pick(inner).parent = pick(['1 0 R', null]);
    faults.push('node parent');
  }
  if (chance(0.12) && pages.length > 0) {
    Object.assign(pick(pages).kid, { type: pick([null, '/Pages', '/Foo']) });
    faults.push('page type');
  }
  if (chance(0.08) && inner.length > 0) {
    pick(inner).type = '/Page';
    faults.push('node type');
  }
  const single = pages.filter((each) => each.word !== repeatedWord);
  if (chance(0.12) && single.length > 0) {
    Object.assign(pick(single).kid, { inPlace: true });
    faults.push('page in place');
  }
  if (chance(0.12) && inner.length > 0) {
    const target = pick(inner);
    target.inPlace = true;
    if (chance(0.3)) {
      const deeper = target.kids.find((kid): kid is TreeNode => 'kids' in kid);
      if (deeper) deeper.inPlace = true;
    }
    faults.push('node in place');
  }
  if (chance(0.08) && inner.length > 0) {
    const target = pick(inner.filter((each) => !each.inPlace).concat(root));
    target.kids.push(node([], { kidsRaw: pick(['null', '999 0 R']), count: 0 }));
    faults.push('null kids');
  }
  if (chance(0.08)) {
    pick(nodes).kids.push({ raw: pick(['999 0 R', '7', '(text)', '/Name', '[]']) });
    faults.push('raw kid');
  }
  if (chance(0.06) && inner.length >= 2) {
    const [a, b] = [inner[0]!, inner[1]!];
    if (!a.inPlace && !b.inPlace) {
      a.sharedKids = 'shared';
      b.sharedKids = 'shared';
      b.kids = a.kids;
      faults.push('shared kids');
    }
  }
  if (chance(0.05)) {
    root.parent = '1 0 R';
    faults.push('root parent');
  }
  // An indirect /Type (security M1): on a node, the root or a page, naming /Page or /Pages; PDF.js resolves it.
  let indirectName: string | undefined;
  if (chance(0.08)) {
    const holder = pick<TreeNode | TreeKid>([...nodes, ...pages.map((each) => each.kid)]);
    (holder as { type?: string | null }).type = typeRef;
    indirectName = pick(['/Page', '/Pages']);
    faults.push('indirect type');
  }
  void pagesNow;

  let objects: Objects;
  try {
    objects = treeObjects(root, { marks: true });
  } catch {
    // A tree the builder cannot write (an in-place node holding a shared array): written without that fault.
    for (const each of nodes) delete each.sharedKids;
    objects = treeObjects(root, { marks: true });
  }
  if (indirectName !== undefined) {
    const at = Math.max(...objects.keys()) + 1;
    for (const [number, text] of objects) if (text.includes(`/Type ${typeRef}`)) objects.set(number, text.replaceAll(`/Type ${typeRef}`, `/Type ${at} 0 R`));
    objects.set(at, indirectName);
  }
  const nodeNumbers = [...objects].filter(([, text]) => /\/Kids/.test(text)).map(([number]) => number);
  const pageNumbers = [...objects].filter(([, text]) => /\/Contents/.test(text) && !/\/Kids/.test(text)).map(([number]) => number);
  if (chance(0.06) && nodeNumbers.length > 1) {
    // A node listed again, by another node.
    const listed = pick(nodeNumbers.filter((number) => number !== 2));
    const into = pick(nodeNumbers);
    objects.set(into, objects.get(into)!.replace('/Kids [', `/Kids [${listed} 0 R `));
    faults.push('node listed again');
  }
  if (chance(0.08) && pageNumbers.length > 0) {
    // A kid's reference with the wrong generation.
    const number = pick(pageNumbers);
    const holder = [...objects].find(([, text]) => /\/Kids \[/.test(text) && text.includes(` ${number} 0 R`) || text.includes(`[${number} 0 R`));
    if (holder) {
      objects.set(holder[0], holder[1].replace(new RegExp(`([\\[ ])${number} 0 R`), `$1${number} 1 R`));
      faults.push('generation');
    }
  }

  let file: Uint8Array;
  const layout = random();
  if (layout < 0.15) {
    const decoy = Math.max(...objects.keys()) + 1;
    objects.set(decoy, `<< /Type /Page /Parent 2 0 R /Contents ${decoy + 1} 0 R >>`);
    const text = 'BT /F1 24 Tf 72 700 Td (DECOY) Tj ET';
    objects.set(decoy + 1, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
    const target = pick([decoy, ...pageNumbers]);
    file = linearize(objects, `/O ${target} /N ${1 + Math.floor(random() * 6)} /P ${Math.floor(random() * 3)}`);
    faults.push('linearized');
  } else {
    file = writePdf(objects);
  }
  if (chance(0.12) && nodeNumbers.length > 0) {
    // A second cross-reference table redefining a node: its count, or its kids reversed.
    const number = pick(nodeNumbers);
    const text = objects.get(number)!;
    const changed = chance(0.5) ? text.replace(/\/Count \S+/, `/Count ${Math.floor(random() * 6)}`) : text.replace(/\/Kids \[([^\]]*)\]/, (_, inside: string) => `/Kids [${inside.trim().split(/ (?=\d+ \d+ R)/).reverse().join(' ')}]`);
    file = withUpdate(file, new Map([[number, changed]]));
    faults.push('second table');
  }
  if (chance(0.1)) {
    const duplicated = await withDuplicateInObjectStream(file, 1 + Math.floor(random() * 6));
    if (duplicated) {
      file = duplicated;
      faults.push('object stream duplicate');
    }
  }
  return { file, faults };
}

// ---------------------------------------------------------------------------

describe('agreement', { timeout: 600_000 }, () => {
  it('every fixture the check passes reads alike in PDF.js and qpdf', async () => {
    let passed = 0;
    for (const name of readdirSync(dir).filter((each) => each.endsWith('.pdf')).sort()) {
      const bytes = new Uint8Array(readFileSync(join(dir, name)));
      const found = await verdict(bytes, passwords[name]);
      if (!found || !('pages' in found.tree) || passwords[name] || found.tree.pages.length > 50) continue;
      await expectAlike(bytes, name, false);
      passed++;
    }
    expect(passed).toBeGreaterThan(20);
  });

  it('every crafted shape the check passes reads alike, and the lying ones are refused', async () => {
    const shapes: [string, Uint8Array][] = [
      ['flat', treeFile(flatFour())],
      ['nested', treeFile(nestedFour())],
      ['empty node', treeFile(node([...flatFour().kids, node([], { count: 0 })]))],
      ['page listed twice by one node', treeFile(node([page('one'), page('two'), page('one', { same: true }), page('three')]))],
      ['64 levels', treeFile(chain(63))],
      ['1,001 listings', treeFile(repeated(1001))],
      ['lying counts', treeFile(lyingCounts())],
      ['linearized decoy page', linearized('decoy-first')],
      ['linearized two pages', linearized('two-pages')],
      ['linearized decoy catalog', linearized('decoy-catalog')],
      ['indirect /Type /Page on a node', indirectTypeDecoy()],
    ];
    const outcome: Record<string, string> = {};
    for (const [what, bytes] of shapes) {
      const found = await verdict(bytes);
      outcome[what] = !found ? 'no listing' : 'pages' in found.tree ? `passes, ${found.tree.pages.length}` : found.tree.problem;
      if (found && 'pages' in found.tree) await expectAlike(bytes, what);
    }
    expect(outcome).toEqual({
      flat: 'passes, 4',
      nested: 'passes, 4',
      'empty node': 'passes, 4',
      // PDF.js refuses a page met twice as a loop in some layouts (its last-page check and its page lookup keep a set of
      // the objects met), so a repeated listing is a fault wherever it is (as built, design "As built").
      'page listed twice by one node': 'repeat',
      '64 levels': 'passes, 1',
      '1,001 listings': 'repeat',
      'lying counts': 'count',
      'linearized decoy page': 'passes, 4',
      'linearized two pages': 'passes, 4',
      'linearized decoy catalog': 'passes, 4',
      // PDF.js resolves the type and shows the node as a page drawing DECOY; qpdf walks it as a node (security M1).
      'indirect /Type /Page on a node': 'shape',
    });
  });

  it('300 seeded random files: passed ones read alike, refused ones name a problem, and listings cover what qpdf writes', async () => {
    const tally = { passed: 0, refused: 0, unlisted: 0, problems: {} as Record<string, number>, faults: {} as Record<string, number> };
    for (let seed = 1; seed <= 300; seed++) {
      const { file, faults } = await randomFile(seed);
      for (const fault of faults) tally.faults[fault.replace(/ ×\d+/, '')] = (tally.faults[fault.replace(/ ×\d+/, '')] ?? 0) + 1;
      const what = `seed ${seed} (${faults.join(', ') || 'no fault'})`;
      const found = await verdict(file);
      const written = (await qpdfPageWords(file))?.length ?? 0;
      if (!found) {
        tally.unlisted++;
        continue;
      }
      expect(found.listings, `${what}: listings cover the pages qpdf writes`).toBeGreaterThanOrEqual(written);
      if ('pages' in found.tree && found.tree.pages.length === 0) {
        // No page at all: every tool's reading calls such a file damaged before the check (qpdf counts 0 pages).
        tally.unlisted++;
      } else if ('pages' in found.tree) {
        tally.passed++;
        await expectAlike(file, what);
      } else {
        tally.refused++;
        expect(['catalog', 'count', 'repeat', 'kid', 'parent', 'shape', 'depth', 'repeats'], what).toContain(found.tree.problem);
        tally.problems[found.tree.problem] = (tally.problems[found.tree.problem] ?? 0) + 1;
      }
    }
    console.log(JSON.stringify(tally));
    // The random files must reach both outcomes and every kind of fault.
    expect(tally.passed).toBeGreaterThan(50);
    expect(tally.refused).toBeGreaterThan(50);
    for (const fault of ['count', 'repeat page', 'page parent', 'node parent', 'page type', 'node type', 'page in place', 'node in place', 'null kids', 'raw kid', 'shared kids', 'root parent', 'node listed again', 'generation', 'linearized', 'second table', 'object stream duplicate', 'indirect type']) {
      expect(tally.faults[fault] ?? 0, fault).toBeGreaterThan(0);
    }
  });
});
