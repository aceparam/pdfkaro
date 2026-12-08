// Repair PDF and the page-tree check (fix-page-tree-counts, design decision 9, tasks 7.1 and 7.2): a tree that fails is
// read as ready with the pages qpdf will write and repaired so it passes; too many repeated listings and a listing past
// the cap are turned away before anything asks qpdf for its pages; "nothing to repair" needs the tree to pass; and the
// result's tree is checked on the final qpdf before the file is given.

import { describe, expect, it } from 'vitest';
import { pageTree, pageTreeCounts } from '../../src/engines/page-tree';
import { inspect, run, walkPages } from '../../src/engines/tools/repair-pdf';
import type { PDFArray, PDFContext, PDFDict, PDFNumber } from '@cantoo/pdf-lib';
import * as pdflib from '../../src/workers/pdflib';
import type { EngineTools } from '../../src/engines/types';
import { splitWalked } from '../../src/workers/worker-core';
import {
  chain,
  craftedTrees,
  flatFour,
  indirectTypeDecoy,
  linearized,
  listingOf,
  lyingCounts,
  nestedFour,
  node,
  objectStreamBomb,
  page,
  pdfjsPages,
  qpdfPageWords,
  repeated,
  treeFile,
  treeObjects,
  typeRef,
  withIndirectType,
  writePdf,
} from './page-tree-helpers';
import { fixture, tools } from './repair-helpers';
import { noRequestsOrLogs } from './repair-setup';
import { recordingTools } from './stamp-helpers';

noRequestsOrLogs();

/** Tools that record every qpdf call, with the drawing step's for PDF.js. */
function recorded(): { tools: EngineTools; made: () => number; calls: string[][][] } {
  const recording = recordingTools();
  return { tools: { ...tools, ...recording.tools, fflate: tools.fflate! }, made: recording.made, calls: recording.calls };
}

const lies = () => fixture('page-tree-lies.pdf');
const asksForPages = (calls: string[][][]) => calls.flat().some((args) => args.includes('--json-key=pages'));

/** A node listed twice by the root, its count saying so: qpdf calls it a loop. */
function nodeListedTwice(): Uint8Array {
  const objects = treeObjects(nestedFour());
  objects.set(2, objects.get(2)!.replace('/Kids [4 0 R ', '/Kids [4 0 R 4 0 R ').replace('/Count 4', '/Count 6'));
  return writePdf(objects);
}

describe('reading (task 7.1)', { timeout: 120_000 }, () => {
  it('reads a tree that fails as ready, with the pages qpdf will write', async () => {
    const shapes: [string, Uint8Array, number][] = [
      ['page-tree-lies.pdf', lies(), 4],
      ['root count 3', craftedTrees.damaged['root count 3'](), 4],
      ['root count 6', treeFile(flatFour({ count: 6 })), 4],
      ['lying /Parent', craftedTrees.damaged['lying /Parent'](), 4],
      ['/Kids null leaf', craftedTrees.damaged['/Kids null leaf'](), 4],
      ['page with no /Type', treeFile(node([page('one', { type: null }), page('two'), page('three'), page('four')])), 4],
      ['page written in place', treeFile(node([page('one'), page('two', { inPlace: true }), page('three'), page('four')])), 4],
      ['page listed twice', treeFile(node([page('one'), page('two'), page('one', { same: true }), page('three')])), 4],
    ];
    for (const [what, bytes, pages] of shapes) expect(splitWalked(await inspect(bytes, undefined, tools)).outcome, what).toEqual({ kind: 'ready', pages });
  });

  it('reads a file whose listing qpdf could not write the repair way, never asking qpdf for its pages (security L1)', async () => {
    const spy = recorded();
    const make = spy.tools.qpdf!;
    // A qpdf that counts the pages and then fails to write its listing of dictionaries.
    spy.tools.qpdf = async () => {
      const qpdf = (await make()) as { call(args: string[], options?: object): { code: number; out: string; printed: string } };
      const call = qpdf.call.bind(qpdf);
      qpdf.call = (args, options) => {
        const listing = args.some((arg) => arg.startsWith('@')) && new TextDecoder().decode((qpdf as unknown as { read(path: string): Uint8Array }).read('/args')).includes('--json-stream-data=none');
        return listing ? { code: 2, out: '', printed: '' } : call(args, options);
      };
      return qpdf;
    };
    const read = await inspect(lies(), undefined, spy.tools);
    expect(asksForPages(spy.calls)).toBe(false);
    // pdf-lib's reading of the file then gives its pages.
    expect(read).toEqual({ kind: 'ready', pages: 4 });
  });

  it('reads a node listed twice the repair way, as today', async () => {
    const read = await inspect(nodeListedTwice(), undefined, tools);
    expect(read.kind).toBe('ready');
  });

  it('turns away a listing past the cap and too many repeated listings, as every tool does, never asking qpdf for its pages', async () => {
    const many = repeated(1002).kids;
    const shapes: [string, Uint8Array][] = [
      ['compress-json-bomb.pdf', fixture('compress-json-bomb.pdf')],
      ['1,002 listings', treeFile(repeated(1002))],
      ['1,002 listings and a lying /Parent on page 1', treeFile(node([page('one', { parent: '1 0 R' }), ...many.slice(1)]))],
      ['1,002 listings and a wrong earlier /Count', treeFile(node([node([page('x1'), page('x2')], { count: 5 }), ...many]))],
      ['1,002 listings below a node written in place', treeFile(node([node(many, { inPlace: true })]))],
      ['1,002 listings below a node written in place inside another', treeFile(node([node([node(many, { inPlace: true })], { inPlace: true })]))],
      // Repair PDF could not fix a tree deeper than 64 levels without changing what its pages inherit (code review).
      ['a page 66 levels below the root', treeFile(chain(65))],
    ];
    for (const [what, bytes] of shapes) {
      const spy = recorded();
      expect(await inspect(bytes, undefined, spy.tools), what).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
      expect(asksForPages(spy.calls), what).toBe(false);
    }
  });
});

/** A repaired file's tree passes, PDF.js and qpdf find the same pages drawing the same words, and it is not linearized. */
async function expectRepaired(bytes: Uint8Array, what: string, words?: string[]) {
  const outputs = await run([bytes.slice()], { passwords: [undefined] }, () => {}, tools);
  expect(outputs, what).toHaveLength(1);
  const out = outputs[0]!;
  const tree = pageTree(await listingOf(out));
  expect('pages' in tree ? 'passes' : tree.problem, what).toBe('passes');
  const qpdf = await qpdfPageWords(out);
  expect(await pdfjsPages(out, tools), what).toEqual({ count: qpdf!.length, pages: qpdf });
  if (words) expect(qpdf!.map((each) => each.word), what).toEqual(words);
  expect(Buffer.from(out).toString('latin1'), what).not.toContain('/Linearized');
  return out;
}

describe('repairing a page tree (task 7.2)', { timeout: 300_000 }, () => {
  it('gives page-tree-lies.pdf counts 2, 1 and 4, its four pages in order, passing qpdf --check', async () => {
    const out = await expectRepaired(lies(), 'page-tree-lies.pdf', ['one', 'two', 'three', 'four']);
    const counts = pageTreeCounts(await listingOf(out));
    expect([...counts.counts.values()].sort()).toEqual([1, 2, 4]);
  });

  it('repairs every shape of the repair-pdf delta so its tree passes and both programs read it alike', async () => {
    const shapes: [string, Uint8Array, string[]?][] = [
      ['lying counts', treeFile(lyingCounts()), ['one', 'two', 'three', 'four']],
      ['root count 3', treeFile(flatFour({ count: 3 })), ['one', 'two', 'three', 'four']],
      ['root count 6', treeFile(flatFour({ count: 6 })), ['one', 'two', 'three', 'four']],
      ['lying /Parent', craftedTrees.damaged['lying /Parent'](), ['one', 'two', 'three', 'four']],
      ['page written in place', treeFile(node([page('one'), page('two', { inPlace: true }), page('three'), page('four')])), ['one', 'two', 'three', 'four']],
      ['page with no /Type', treeFile(node([page('one', { type: null }), page('two'), page('three'), page('four')])), ['one', 'two', 'three', 'four']],
      ['a /Page with /Kids', treeFile(nestedFour({ type: '/Page' })), ['one', 'two', 'three', 'four']],
      ['page listed twice', treeFile(node([page('one'), page('two'), page('one', { same: true }), page('three')])), ['one', 'two', 'one', 'three']],
      ['node listed twice', nodeListedTwice()],
      ['a shared indirect /Kids array', treeFile(nestedFour({ sharedKids: 'a' }, { sharedKids: 'a' }, { count: 4 }))],
      ['/Kids null leaf', craftedTrees.damaged['/Kids null leaf']()],
      ['linearized, lying', linearized('two-pages'), ['one', 'two', 'three', 'four']],
      // Code review, stage 2: shapes the other tools send to Repair PDF that its sweep did not fix.
      ['a root with a /Parent', treeFile(flatFour({ parent: '1 0 R' })), ['one', 'two', 'three', 'four']],
      ['a kid naming a missing object', treeFile(node([page('one'), { raw: '999 0 R' }, page('two'), page('three'), page('four')])), ['one', 'two', 'three', 'four']],
      ['an inner /Kids that is not an array', treeFile(node([page('one'), node([], { kidsRaw: '7', count: 0 }), page('two')])), ['one', 'two']],
      // Security M1: an indirect /Type on a node, naming /Pages, or /Page with a drawing of its own.
      ['an indirect /Type /Pages on a node', writePdf(withIndirectType(nestedFour({ type: typeRef }), '/Pages')), ['one', 'two', 'three', 'four']],
      ['an indirect /Type /Page on a node', indirectTypeDecoy(), ['one', 'two', 'three', 'four']],
    ];
    for (const [what, bytes, words] of shapes) await expectRepaired(bytes, what, words);
  });

  it('still gives no file for text.pdf, and for a sound tree whose check is clean', async () => {
    expect(await run([fixture('text.pdf')], { passwords: [undefined] }, () => {}, tools)).toEqual([]);
    expect(await run([treeFile(flatFour())], { passwords: [undefined] }, () => {}, tools)).toEqual([]);
  });

  it('makes the qpdf instances a readable file made before: a lying file as a damaged one qpdf reads', async () => {
    const lying = recorded();
    await run([lies()], { passwords: [undefined] }, () => {}, lying.tools);
    const warned = recorded();
    await run([fixture('warning.pdf')], { passwords: [undefined] }, () => {}, warned.tools);
    expect(lying.made()).toBe(warned.made());
    // A sound file is read once and needs nothing more, as before.
    const sound = recorded();
    await run([fixture('text.pdf')], { passwords: [undefined] }, () => {}, sound.tools);
    expect(sound.made()).toBe(1);
  });
});

describe('every result passes the check (task 7.3)', { timeout: 600_000 }, () => {
  it('on every fixture and the 36 damaged kinds, each file given has a page tree that passes', async () => {
    const { readdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { damagedKinds, password } = await import('./repair-helpers');
    const inputs: [string, Uint8Array, string?][] = readdirSync(join(__dirname, '../fixtures'))
      .filter((name) => name.endsWith('.pdf'))
      .map((name) => [name, fixture(name), ['password.pdf', 'compress-password.pdf'].includes(name) ? password : undefined]);
    for (const kind of await damagedKinds()) inputs.push([kind.name, kind.bytes]);
    let given = 0;
    for (const [what, bytes, secret] of inputs) {
      const outputs = await run([bytes.slice()], { passwords: [secret] }, () => {}, tools).catch(() => []);
      for (const out of outputs) {
        const tree = pageTree(await listingOf(out));
        expect('pages' in tree ? 'passes' : tree.problem, what).toBe('passes');
        given++;
      }
    }
    expect(given).toBeGreaterThan(36);
  });
});

// The pdf-lib route's own walk, alone (stage 2 round 2, departure 21): the sweep after it also fixes these shapes, so a
// test through the whole job would pass without the walk's lines; these hold the walk itself to them.
describe('walkPages on a pdf-lib context', () => {
  const lib = pdflib as unknown as typeof import('@cantoo/pdf-lib');
  const { PDFContext: Context, PDFDict: Dict, PDFName } = lib;
  /** A context whose catalog's /Pages is the dictionary `root` makes; `extra` objects are registered first. */
  const contextWith = (make: (context: PDFContext) => Record<string, unknown>) => {
    const context = Context.create();
    const root = context.register(context.obj(make(context) as never));
    context.trailerInfo.Root = context.register(context.obj({ Type: 'Catalog', Pages: root }));
    return { context, root: context.lookup(root, Dict) };
  };
  const page = (context: PDFContext) => context.register(context.obj({ Type: 'Page' }));
  const count = (node: PDFDict) => (node.get(PDFName.of('Count')) as PDFNumber).asNumber();

  it("removes the root's /Parent", () => {
    const { context, root } = contextWith((context) => {
      const kid = page(context);
      return { Type: 'Pages', Count: 1, Kids: [kid], Parent: context.register(context.obj({})) };
    });
    expect(walkPages(lib, context)).toBe(1);
    expect(root.has(PDFName.of('Parent'))).toBe(false);
  });

  it('drops /Kids entries that are not dictionaries: a number and a reference to a missing object', () => {
    const { context, root } = contextWith((context) => ({ Type: 'Pages', Count: 3, Kids: [page(context), 7, context.nextRef()] }));
    expect(walkPages(lib, context)).toBe(1);
    expect((root.get(PDFName.of('Kids')) as PDFArray).size()).toBe(1);
    expect(count(root)).toBe(1);
  });

  it('gives a /Pages node whose /Kids is not an array an empty /Kids and /Count 0, as the sweep does', () => {
    const { context, root } = contextWith((context) => {
      const broken = context.register(context.obj({ Type: 'Pages', Count: 5, Kids: 12 }));
      return { Type: 'Pages', Count: 6, Kids: [page(context), broken] };
    });
    expect(walkPages(lib, context)).toBe(1);
    expect(count(root)).toBe(1);
    const broken = context.lookup((root.get(PDFName.of('Kids')) as PDFArray).get(1), Dict);
    expect((broken.get(PDFName.of('Kids')) as PDFArray).size()).toBe(0);
    expect(count(broken)).toBe(0);
  });
});

// Stage 2 round 2 (departure 16): Repair's first check shares the qpdf's one memory budget. An object-stream bomb sent
// straight to a job stops before any plain copy whether its catalog is in the stream or not (a refused check is listed
// to tell it from a drawing bomb, which goes on to the sweep), on the checker's one qpdf.
describe("Repair's job on an object-stream bomb", { timeout: 300_000 }, () => {
  it('stops with too damaged on the first qpdf, with no plain copy, both shapes', async () => {
    for (const inStream of [false, true]) {
      const recording = recordingTools();
      const failed = await run([await objectStreamBomb(1024, { inStream })], {}, () => undefined, recording.tools).catch((error: unknown) => error);
      expect((failed as Error).name, `in stream ${inStream}`).toBe('RepairFailed');
      expect(recording.made(), `in stream ${inStream}`).toBe(1);
    }
  });
});
