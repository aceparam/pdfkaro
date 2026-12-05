// The widget walk (src/engines/fields.ts), on its own: each widget's settings read widget first, up its own /Parent
// chain, then from /AcroForm, memoised per node; which widgets the /Fields tree reaches. Values are written by hand
// in qpdf's JSON form, so nothing here depends on qpdf.

import { describe, expect, it } from 'vitest';
import { cleanLabel, cutUnits, dictionaryRoom, fieldDepthLimit, fieldIdentityReader, fontDraws, fontPlace, fontRule, fullNameReader, fullNameWork, measureDrawings, nameText, readDrawings, reachedFieldsOf, resolverFor, stateWord, widgetSettingsReader, type Resolver } from '../../src/engines/fields';
import type { PagesRead } from '../../src/engines/pages';
import type { ObjectEntry } from '../../src/engines/qpdf-json';
import { createHash, randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { isDict } from '../../src/engines/qpdf-json';
import { fflateTool, makeQpdf, qpdfOn, recordingTools } from './stamp-helpers';
import { drawingBombForm, edgeContent, edgeDrawingsForm, edgeShapes, predictorForm, sharedFontForm } from './flatten-files';
import { fixtureDrawings } from './field-drawings-helpers';
import expected from './field-drawings-expected.json';
import { pdf, stream } from './resize-helpers';

type Json = Record<string, unknown>;

/** A resolver over objects written by number: `1` is "1 0 R". */
function objects(values: Record<number, unknown>) {
  const map = new Map(Object.entries(values).map(([n, value]) => [`${n} 0 R`, value]));
  let reads = 0;
  const resolve = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d+ \d+ R$/.test(value)) return value;
    reads++;
    return map.get(value);
  };
  return { resolve, reads: () => reads };
}

describe('widget settings', () => {
  it('takes each key from the widget, else up its own /Parent chain, and /DA and /Q from /AcroForm last', () => {
    const { resolve } = objects({
      1: { '/FT': '/Tx', '/Ff': 4096, '/V': 'u:parent', '/Q': 1, '/T': 'u:top' },
      2: { '/Parent': '1 0 R', '/V': 'u:middle', '/AA': { '/F': { '/S': '/JavaScript' } } },
      3: { '/Subtype': '/Widget', '/Parent': '2 0 R', '/DA': 'u:/Helv 9 Tf 0 g' },
    });
    const read = widgetSettingsReader(resolve, { '/DA': 'u:/Helv 0 Tf 0 g', '/Q': 2 });
    expect(read('3 0 R')).toEqual({ readable: true, ft: '/Tx', ff: 4096, v: 'u:middle', da: 'u:/Helv 9 Tf 0 g', q: 1, opt: undefined, rv: undefined, maxLen: undefined, formatted: true, actions: true });
    expect(read('1 0 R')).toMatchObject({ da: 'u:/Helv 0 Tf 0 g', q: 1, formatted: false });
  });

  it('follows the widget own /Parent even when another field lists it among its kids (as qpdf does)', () => {
    const { resolve } = objects({
      1: { '/FT': '/Tx', '/Kids': ['3 0 R'] },
      2: { '/FT': '/Tx', '/Ff': 8192, '/V': 'u:SECRETPWKIDS' },
      3: { '/Subtype': '/Widget', '/Parent': '2 0 R' },
    });
    expect(widgetSettingsReader(resolve, {})('3 0 R')).toMatchObject({ readable: true, ff: 8192, v: 'u:SECRETPWKIDS' });
  });

  it('reports a looping chain, a parent that is not a reference or not a dictionary, and a chain past the depth limit', () => {
    const loop = objects({ 1: { '/Parent': '2 0 R' }, 2: { '/Parent': '1 0 R' }, 3: { '/Subtype': '/Widget', '/Parent': '1 0 R' } });
    expect(widgetSettingsReader(loop.resolve, {})('3 0 R').readable).toBe(false);
    const direct = objects({ 1: { '/Subtype': '/Widget', '/Parent': { '/FT': '/Tx' } } });
    expect(widgetSettingsReader(direct.resolve, {})('1 0 R').readable).toBe(false);
    const missing = objects({ 1: { '/Subtype': '/Widget', '/Parent': '9 0 R' } });
    expect(widgetSettingsReader(missing.resolve, {})('1 0 R').readable).toBe(false);
    // A chain of `fieldDepthLimit` nodes is read; one more is not, and that does not spoil a shorter chain above it.
    const chain: Record<number, Json> = {};
    for (let n = 1; n <= fieldDepthLimit + 1; n++) chain[n] = n === 1 ? { '/FT': '/Tx' } : { '/Parent': `${n - 1} 0 R` };
    const deep = objects(chain);
    const read = widgetSettingsReader(deep.resolve, {});
    expect(read(`${fieldDepthLimit + 1} 0 R`).readable).toBe(false);
    expect(read(`${fieldDepthLimit} 0 R`)).toMatchObject({ readable: true, ft: '/Tx' });
  });

  it('reads each shared parent once, so 20,000 widgets under one chain take linear work', () => {
    const values: Record<number, Json> = {};
    for (let n = 1; n <= 30; n++) values[n] = n === 1 ? { '/FT': '/Tx', '/V': 'u:shared' } : { '/Parent': `${n - 1} 0 R` };
    for (let n = 0; n < 20_000; n++) values[100 + n] = { '/Subtype': '/Widget', '/Parent': '30 0 R' };
    const tree = objects(values);
    const read = widgetSettingsReader(tree.resolve, {});
    for (let n = 0; n < 20_000; n++) expect(read(`${100 + n} 0 R`).v).toBe('u:shared');
    expect(tree.reads()).toBeLessThan(20_000 * 3 + 100);
  });
});

describe('fields the form reaches', () => {
  it('walks /Fields and /Kids, each node once, within the depth limit', () => {
    const { resolve } = objects({ 1: { '/Kids': ['2 0 R', '3 0 R'] }, 2: { '/Subtype': '/Widget', '/Parent': '1 0 R' }, 3: { '/Kids': ['1 0 R'] }, 4: { '/Subtype': '/Widget' } });
    const reached = reachedFieldsOf(resolve, { '/Fields': ['1 0 R'] }).reached;
    expect([...reached].sort()).toEqual(['1 0 R', '2 0 R', '3 0 R']);
    expect(reachedFieldsOf(resolve, undefined).reached.size).toBe(0);
    const chain: Record<number, Json> = {};
    for (let n = 1; n <= fieldDepthLimit + 2; n++) chain[n] = { '/Kids': [`${n + 1} 0 R`] };
    const deep = reachedFieldsOf(objects(chain).resolve, { '/Fields': ['1 0 R'] }).reached;
    expect(deep.has(`${fieldDepthLimit} 0 R`)).toBe(true);
    expect(deep.has(`${fieldDepthLimit + 2} 0 R`)).toBe(false);
  });

  it('lists a /Kids array held by reference once, however many fields share it', () => {
    const values: Record<number, unknown> = { 1: Array.from({ length: 5_000 }, (_, n) => `${10 + n} 0 R`) };
    for (let n = 0; n < 5_000; n++) values[10 + n] = { '/Kids': '1 0 R' };
    const tree = objects(values);
    const reached = reachedFieldsOf(tree.resolve, { '/Fields': '1 0 R' }).reached;
    expect(reached.size).toBe(5_000);
    expect(tree.reads()).toBeLessThan(5_000 * 3);
  });
});

describe('full-name work (fix-flatten-full-names, decision 3)', () => {
  /** fullNameWork as it was before direct dictionaries were taken (add-fill-pdf-form), for the given-references check. */
  function before(resolve: (value: unknown) => unknown, nodes: Iterable<string>, most: number): number {
    const isRef = (value: unknown): value is string => typeof value === 'string' && /^\d+ \d+ R$/.test(value);
    const isDict = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
    const nameLength = (value: unknown) =>
      typeof value !== 'string' ? 0 : value.startsWith('u:') ? value.length - 2 : value.startsWith('b:') ? Math.ceil((value.length - 2) / 2) : 0;
    const memo = new Map<string, { length: number; depth: number }>();
    let total = 0;
    for (const start of nodes) {
      const chain: string[] = [];
      const seen = new Set<string>();
      let ref: unknown = start;
      let above = 0;
      let depth = 0;
      while (isRef(ref)) {
        const known = memo.get(ref);
        if (known !== undefined) {
          above = known.length;
          depth = known.depth;
          break;
        }
        if (seen.has(ref) || chain.length >= fieldDepthLimit) return Infinity;
        seen.add(ref);
        chain.push(ref);
        const node = resolve(ref);
        ref = isDict(node) ? node['/Parent'] : undefined;
      }
      if (chain.length + depth > fieldDepthLimit) return Infinity;
      for (let at = chain.length - 1; at >= 0; at -= 1) {
        const node = resolve(chain[at]!);
        const own = isDict(node) ? nameLength(resolve(node['/T'])) : 0;
        if (own > 0) above = above > 0 ? above + 1 + own : own;
        depth += 1;
        memo.set(chain[at]!, { length: above, depth });
      }
      const known = memo.get(start);
      total += known ? known.length + known.depth : above + depth;
      if (total > most) return Infinity;
    }
    return total;
  }

  // The equivalence holds for inputs whose every /Parent is a reference or absent: since stage 2, a /Parent given inline
  // gives Infinity, where the old function stopped climbing there (the next test).
  it('given references only, with no /Parent given inline, returns what it returned before, on trees, loops, deep chains, binary and indirect names', () => {
    // A seeded walk over random forests: each node's /Parent an earlier node, a later one (loops) or none.
    let seed = 7;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const names = ['u:', 'u:a', 'u:field', 'b:00ff', 'b:', '5 0 R', 7, undefined, `u:${'x'.repeat(300)}`];
    for (let round = 0; round < 300; round++) {
      const count = 1 + Math.floor(random() * 60);
      const values: Record<number, unknown> = { 5: 'u:indirect' };
      for (let n = 10; n < 10 + count; n++) {
        const pick = random();
        const parent = pick < 0.75 && n > 10 ? `${10 + Math.floor(random() * (n - 10))} 0 R` : pick < 0.8 ? `${10 + Math.floor(random() * count)} 0 R` : pick < 0.85 ? '999 0 R' : undefined;
        values[n] = random() < 0.05 ? 'u:not a dictionary' : { '/T': names[Math.floor(random() * names.length)], ...(parent ? { '/Parent': parent } : {}) };
      }
      // Some chains as deep as the limit and past it.
      if (round % 10 === 0) for (let n = 0; n < 40; n++) values[100 + n] = { '/T': 'u:d', ...(n > 0 ? { '/Parent': `${99 + n} 0 R` } : {}) };
      const { resolve } = objects(values);
      const nodes = Object.keys(values).map((n) => `${n} 0 R`);
      if (round % 3 === 0) nodes.push('u:not a reference', '1 0 R');
      for (const most of [Infinity, 50, 1_000]) expect(fullNameWork(resolve, nodes, most)).toBe(before(resolve, nodes, most));
    }
  });

  it('counts a direct widget every time it is given, from its parent, its own /T and one step', () => {
    const parent = `u:${'p'.repeat(1000)}`;
    const { resolve } = objects({ 1: { '/T': parent } });
    const widget = { '/Subtype': '/Widget', '/Parent': '1 0 R', '/T': 'u:w' };
    // The parent once (1,000 + 1 step), then each listing: 1,000 + "." + 1, and two steps.
    expect(fullNameWork(resolve, ['1 0 R', ...Array(1000).fill(widget)], Infinity)).toBe(1001 + 1000 * (1000 + 1 + 1 + 2));
    // Without the parent given, the same per listing.
    expect(fullNameWork(resolve, Array(1000).fill(widget), Infinity)).toBe(1000 * 1004);
    // A direct widget with no /T has its parent's name, and one more step.
    expect(fullNameWork(resolve, [{ '/Parent': '1 0 R' }], Infinity)).toBe(1002);
    expect(fullNameWork(resolve, [{ '/T': 'u:alone' }], Infinity)).toBe(6);
    // Stops once past `most`.
    expect(fullNameWork(resolve, Array(1000).fill(widget), 10_000)).toBe(Infinity);
  });

  it('gives Infinity for a /Parent given inline (not a reference), from a reference or a direct widget, as qpdf climbs through it (stage 2, code)', () => {
    const { resolve } = objects({ 1: { '/T': `u:${'n'.repeat(1000)}` }, 2: { '/T': 'u:k', '/Parent': { '/T': 'u:x', '/Parent': '1 0 R' } }, 3: { '/T': 'u:k', '/Parent': '2 0 R' } });
    expect(fullNameWork(resolve, ['1 0 R'], Infinity)).toBe(1001);
    expect(fullNameWork(resolve, ['2 0 R'], Infinity)).toBe(Infinity);
    expect(fullNameWork(resolve, ['3 0 R'], Infinity)).toBe(Infinity);
    expect(fullNameWork(resolve, [{ '/T': 'u:w', '/Parent': { '/Parent': '1 0 R' } }], Infinity)).toBe(Infinity);
    expect(fullNameWork(resolve, [{ '/T': 'u:w', '/Parent': 7 }], Infinity)).toBe(Infinity);
  });

  it('gives Infinity for a direct widget whose parents loop or pass the depth limit, and counts one exactly at it', () => {
    const loop = objects({ 1: { '/T': 'u:a', '/Parent': '2 0 R' }, 2: { '/T': 'u:b', '/Parent': '1 0 R' } });
    expect(fullNameWork(loop.resolve, [{ '/Parent': '1 0 R' }], Infinity)).toBe(Infinity);
    const chain: Record<number, Json> = {};
    for (let n = 1; n <= fieldDepthLimit; n++) chain[n] = n === 1 ? { '/T': 'u:t' } : { '/Parent': `${n - 1} 0 R` };
    const deep = objects(chain);
    // 31 parents and the widget: 32 steps, counted; 32 parents and the widget: 33, not.
    expect(fullNameWork(deep.resolve, [{ '/Parent': `${fieldDepthLimit - 1} 0 R` }], Infinity)).toBe(1 + fieldDepthLimit);
    expect(fullNameWork(deep.resolve, [{ '/Parent': `${fieldDepthLimit} 0 R` }], Infinity)).toBe(Infinity);
  });
});

describe('Fill a form: scripts and limits in the settings', () => {
  it('marks a chain with a keystroke, format, validate or calculate script, and reads /MaxLen up the chain', () => {
    const { resolve } = objects({
      1: { '/FT': '/Tx', '/MaxLen': 9, '/T': 'u:top' },
      2: { '/Subtype': '/Widget', '/Parent': '1 0 R', '/AA': { '/E': {}, '/X': {}, '/Fo': {} } },
      3: { '/Subtype': '/Widget', '/Parent': '1 0 R', '/AA': { '/K': {} } },
      4: { '/Subtype': '/Widget', '/Parent': '5 0 R' },
      5: { '/Parent': '1 0 R', '/AA': { '/C': {} } },
      6: { '/Subtype': '/Widget', '/Parent': '1 0 R', '/AA': { '/V': {} } },
    });
    const read = widgetSettingsReader(resolve, undefined);
    expect(read('2 0 R')).toMatchObject({ actions: false, formatted: false, maxLen: 9 });
    expect(read('3 0 R')).toMatchObject({ actions: true, formatted: false });
    expect(read('4 0 R')).toMatchObject({ actions: true });
    expect(read('6 0 R')).toMatchObject({ actions: true });
  });
});

describe('Fill a form: field identity and full names', () => {
  it('finds the nearest node up the widget’s own chain with a text-string /T, else the widget itself', () => {
    const { resolve } = objects({
      1: { '/T': 'u:address' },
      2: { '/Parent': '1 0 R', '/T': 'u:line1' },
      3: { '/Subtype': '/Widget', '/Parent': '2 0 R' },
      4: { '/Subtype': '/Widget', '/T': 'u:own' },
      5: { '/Subtype': '/Widget' },
      6: { '/Subtype': '/Widget', '/Parent': '7 0 R' },
      7: { '/T': 'b:00ff', '/Parent': '1 0 R' },
      8: { '/Subtype': '/Widget', '/Parent': '9 0 R' },
      9: { '/Parent': '8 0 R' },
    });
    const identity = fieldIdentityReader(resolve);
    expect(identity('3 0 R')).toEqual({ field: '2 0 R', below: ['3 0 R'], readable: true });
    expect(identity('4 0 R')).toEqual({ field: '4 0 R', below: [], readable: true });
    expect(identity('5 0 R')).toEqual({ field: '5 0 R', below: [], readable: true });
    // A `b:` name is a name qpdf builds from, so the node holding it is the field (stage 2: the same in every reader).
    expect(identity('6 0 R')).toEqual({ field: '7 0 R', below: ['6 0 R'], readable: true });
    expect(identity('8 0 R').readable).toBe(false);
    const names = fullNameReader(resolve);
    expect(names('2 0 R')).toBe('address.line1');
    expect(names('4 0 R')).toBe('own');
    expect(names('5 0 R')).toBeUndefined();
    expect(names('9 0 R')).toBeUndefined();
  });

  it('stops a chain deeper than the limit, and cuts each name and prefix to 400 units', () => {
    const values: Record<number, unknown> = { 1: { '/Subtype': '/Widget', '/Parent': '2 0 R' } };
    for (let n = 2; n <= fieldDepthLimit + 2; n++) values[n] = { '/Parent': `${n + 1} 0 R` };
    values[fieldDepthLimit + 3] = { '/T': 'u:top' };
    expect(fieldIdentityReader(objects(values).resolve)('1 0 R').readable).toBe(false);
    const long = 'x'.repeat(1000);
    const { resolve } = objects({ 1: { '/T': `u:${long}` }, 2: { '/Parent': '1 0 R', '/T': `u:${long}` } });
    expect(fullNameReader(resolve)('2 0 R')).toHaveLength(402);
    expect(nameText(`u:${long}`)).toHaveLength(402);
    expect(cleanLabel(nameText(`u:${'ab '.repeat(10)}${' '.repeat(500)}`)!)).toBe(`${'ab '.repeat(10).trim()}…`);
    expect(nameText('b:00')).toBeUndefined();
    expect(cutUnits(`${'a'.repeat(399)}😀`)).toHaveLength(399);
  });
});

describe('Fill a form: labels and state words', () => {
  it('turns tabs and line breaks into spaces, marks into U+FFFD, runs of space into one, and cuts at 200 with "…"', () => {
    expect(cleanLabel(' a\tb\nc\r d ')).toBe('a b c d');
    expect(cleanLabel('a\u0007b‮c⁦d e')).toBe('a�b�c�d�e');
    expect(cleanLabel('é')).toBe('é');
    expect(cleanLabel('‎‏')).toBe('‎‏');
    const cut = cleanLabel('😀'.repeat(300));
    expect([...cut]).toHaveLength(200);
    expect(cut.endsWith('😀…')).toBe(true);
    expect(cleanLabel('a'.repeat(200))).toBe('a'.repeat(200));
    expect(cleanLabel('   ')).toBe('');
  });

  it('reads a state name as a word', () => {
    expect(stateWord('/Dark#20blue')).toBe('Dark blue');
    expect(stateWord('/Choice1')).toBe('Choice1');
    expect(stateWord('/caf#C3#A9')).toBe('café');
  });
});

describe('the font lookup, in qpdf\'s order (fix-flatten-font-lookup)', () => {
  const helv = { '/Type': '/Font', '/Subtype': '/Type1', '/BaseFont': '/Helvetica', '/Encoding': '/WinAnsiEncoding' };
  const times = { '/Type': '/Font', '/Subtype': '/Type1', '/BaseFont': '/Times-Roman' };
  // A read whose objects hold two fonts, a resources and a font list by reference, a string, a stream, an object whose
  // value is null, and no object 9.
  const entries = new Map<string, ObjectEntry>([
    ['1 0 R', { value: helv }],
    ['2 0 R', { value: times }],
    ['3 0 R', { value: { '/Font': { '/F': '2 0 R' } } }],
    ['4 0 R', { value: { '/F': '1 0 R' } }],
    ['5 0 R', { value: '(not a font)' }],
    ['6 0 R', { stream: { dict: { '/Length': 5 } } }],
    ['7 0 R', { value: null }],
  ]);
  const read: PagesRead = { max: 9, pages: [], objects: entries, trailer: null };
  const resolver = resolverFor(read);
  type Drawing = Record<string, unknown> | undefined;
  type Form = Record<string, unknown> | undefined;
  /** What the lookup gives, written as the font's place and /BaseFont, or `none`. */
  const found = (name: string, drawing: Drawing, form: Form) => {
    const place = fontPlace(name, drawing, form, resolver);
    return place ? `${place.fromDr ? 'dr' : 'drawing'}:${String(place.dict['/BaseFont'])}:${JSON.stringify(place.value)}` : 'none';
  };

  it('looks in the drawing\'s own font list first, then /AcroForm /DR, in every combination the old equality test built', () => {
    const drawings: [string, Drawing][] = [
      ['none', undefined],
      ['empty', {}],
      ['own font', { '/Resources': { '/Font': { '/F': '2 0 R' } } }],
      ['resources by reference', { '/Resources': '3 0 R' }],
      ['font list by reference', { '/Resources': { '/Font': '4 0 R' } }],
      ['direct font', { '/Resources': { '/Font': { '/F': times } } }],
      ['string entry', { '/Resources': { '/Font': { '/F': '5 0 R' } } }],
      ['another name', { '/Resources': { '/Font': { '/G': '2 0 R' } } }],
      ['resources not a dictionary', { '/Resources': '(nothing)' }],
    ];
    const forms: [string, Form][] = [
      ['none', undefined],
      ['empty', {}],
      ['by reference', { '/DR': { '/Font': { '/F': '1 0 R' } } }],
      ['direct', { '/DR': { '/Font': { '/F': helv } } }],
      ['font list by reference', { '/DR': { '/Font': '4 0 R' } }],
      ['string entry', { '/DR': { '/Font': { '/F': '5 0 R' } } }],
    ];
    // What /DR gives for /F, by form; /G is never in /DR.
    const fromDr: Record<string, string> = {
      none: 'none',
      empty: 'none',
      'by reference': 'dr:/Helvetica:"1 0 R"',
      direct: `dr:/Helvetica:${JSON.stringify(helv)}`,
      'font list by reference': 'dr:/Helvetica:"1 0 R"',
      'string entry': 'none',
    };
    // What the drawing gives for /F when it ends the lookup; undefined when it does not, so /DR is asked.
    const fromDrawing: Record<string, string | undefined> = {
      none: undefined,
      empty: undefined,
      'own font': 'drawing:/Times-Roman:"2 0 R"',
      'resources by reference': 'drawing:/Times-Roman:"2 0 R"',
      'font list by reference': 'drawing:/Helvetica:"1 0 R"',
      'direct font': `drawing:/Times-Roman:${JSON.stringify(times)}`,
      // A string is there and is not a font: the lookup ends with none, never asking /DR.
      'string entry': 'none',
      'another name': undefined,
      'resources not a dictionary': undefined,
    };
    for (const [drawingName, drawing] of drawings) {
      for (const [formName, form] of forms) {
        const label = `${drawingName} / ${formName}`;
        expect(found('F', drawing, form), label).toBe(fromDrawing[drawingName] ?? fromDr[formName]);
        expect(found('G', drawing, form), label).toBe(drawingName === 'another name' ? 'drawing:/Times-Roman:"2 0 R"' : 'none');
      }
    }
  });

  it('skips a direct null entry, a reference to a null object and a reference to a missing object, and stops at a stream', () => {
    const form = { '/DR': { '/Font': { '/F': '1 0 R' } } };
    const drawing = (entry: unknown) => ({ '/Resources': { '/Font': { '/F': entry } } });
    expect(found('F', drawing(null), form)).toBe('dr:/Helvetica:"1 0 R"');
    expect(found('F', drawing('7 0 R'), form)).toBe('dr:/Helvetica:"1 0 R"');
    expect(found('F', drawing('9 0 R'), form)).toBe('dr:/Helvetica:"1 0 R"');
    expect(found('F', drawing('6 0 R'), form)).toBe('none');
    // A number and an array are there too.
    expect(found('F', drawing(5), form)).toBe('none');
    expect(found('F', drawing(['1 0 R']), form)).toBe('none');
    // In /DR a stream or a null is no font either way.
    expect(found('F', undefined, { '/DR': { '/Font': { '/F': '6 0 R' } } })).toBe('none');
    expect(found('F', undefined, { '/DR': { '/Font': { '/F': '7 0 R' } } })).toBe('none');
  });

  it('judges the font it is given: no font cannot draw', () => {
    const { resolve } = resolver;
    expect(fontDraws(helv, ["it's", 'Zoë'], resolve)).toBe(true);
    expect(fontDraws(undefined, ['abc'], resolve)).toBe(false);
    expect(fontDraws({ ...helv, '/BaseFont': '/Symbol' }, ['abc'], resolve)).toBe(false);
    expect(fontDraws({ ...helv, '/Encoding': undefined }, ["it's"], resolve)).toBe(false);
    expect(fontDraws({ ...helv, '/Encoding': '/MacRomanEncoding' }, ['Zoë'], resolve)).toBe(false);
    expect(fontDraws({ ...helv, '/Encoding': '/MacRomanEncoding' }, ['abc'], resolve)).toBe(true);
  });
});

describe('Fill a form: the font characters', () => {
  const winAnsi = { '/Subtype': '/Type1', '/BaseFont': '/Helvetica', '/Encoding': '/WinAnsiEncoding' };
  it('gives each encoding its rule, and leaves what qpdf would draw wrongly', () => {
    const { resolve } = objects({ 9: { '/FontName': '/ABCDEF+Arial' } });
    const rule = (font: Json) => fontRule(font, resolve);
    expect(rule(winAnsi)).toBe('standard-font');
    expect(rule({ ...winAnsi, '/Subtype': '/TrueType', '/BaseFont': '/Arial' })).toBe('standard-font');
    expect(rule({ ...winAnsi, '/Encoding': '/MacRomanEncoding' })).toBe('plain-ascii');
    expect(rule({ ...winAnsi, '/Encoding': '/StandardEncoding' })).toBe('plain-ascii-no-quotes');
    expect(rule({ '/Subtype': '/Type1', '/BaseFont': '/Helvetica' })).toBe('plain-ascii-no-quotes');
    expect(rule({ ...winAnsi, '/Encoding': { '/BaseEncoding': '/MacRomanEncoding', '/Differences': [65, '/A', 219, '/Euro'] } })).toBe('plain-ascii');
    expect(rule({ ...winAnsi, '/Encoding': { '/BaseEncoding': '/WinAnsiEncoding' } })).toBe('plain-ascii');
    expect(rule({ ...winAnsi, '/Encoding': { '/Differences': [39, '/quoteright'] } })).toBe('plain-ascii-no-quotes');
    for (const bad of [
      { ...winAnsi, '/Subtype': '/Type0' },
      { ...winAnsi, '/Subtype': '/Type3' },
      { ...winAnsi, '/BaseFont': '/Symbol' },
      { ...winAnsi, '/BaseFont': '/ZapfDingbats' },
      { ...winAnsi, '/BaseFont': '/ABCDEF+Helvetica' },
      { ...winAnsi, '/FontDescriptor': '9 0 R' },
      { ...winAnsi, '/Encoding': '/Identity-H' },
      { ...winAnsi, '/Encoding': { '/BaseEncoding': '/MacRomanEncoding', '/Differences': [65, '/B'] } },
      { ...winAnsi, '/Encoding': { '/BaseEncoding': '/WinAnsiEncoding', '/Differences': [39, '/quoteright'] } },
      { ...winAnsi, '/Encoding': { '/Differences': ['/A'] } },
      { ...winAnsi, '/Encoding': { '/Differences': 'x' } },
    ]) {
      expect(rule(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });
});

describe('Fill a form: reading drawings', { timeout: 60_000 }, () => {
  const file = pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>',
    stream('/Tx BMC (plain) Tj EMC'),
    `<< /Length 9 /Filter /ASCIIHexDecode >>\nstream\n2F54782E>\nendstream`,
  ]);
  it('gives each drawing’s decoded bytes in one qpdf call, and starts one even with nothing to read', async () => {
    let made = 0;
    const tools = { qpdf: async () => ((made += 1), makeQpdf()), fflate: fflateTool };
    const resolver = resolverFor(await readPages({ qpdf: makeQpdf }, file, { objects: true }));
    const read = await readDrawings(tools, file, ['4 0 R', '5 0 R'], 1024, resolver);
    expect(made).toBe(1);
    expect(read).not.toBe('over');
    const drawings = read as Map<string, Uint8Array | undefined>;
    expect(Buffer.from(drawings.get('4 0 R')!).toString('latin1')).toBe('/Tx BMC (plain) Tj EMC');
    // A lone ASCIIHex stream never reaches the reads (the plain copy packs it as Flate), and the shared decoder does not
    // take one: it is not read (fix-field-drawing-reads; qpdf unpacked it before).
    expect(drawings.has('5 0 R')).toBe(true);
    expect(drawings.get('5 0 R')).toBeUndefined();
    expect((await readDrawings(tools, file, [], 1024, resolver)) as Map<string, unknown>).toEqual(new Map());
    expect(made).toBe(2);
    expect(await readDrawings(tools, file, ['4 0 R'], 10, resolver)).toBe('over');
  });
});

// ---------------------------------------------------------------------------
// The drawing reads unpack drawings with our own decoder (fix-field-drawing-reads, tasks 1.1 and 1.2).

const MiB = 1024 * 1024;
const budget = 32 * MiB;

/** A file's plain copy, the resolver over it, and each text widget's /AP /N drawing by the widget's /T. */
async function plainForm(bytes: Uint8Array) {
  const qpdfTools = { qpdf: makeQpdf };
  const { plain } = await plainCopy(qpdfTools, bytes, undefined);
  const read = await readPages(qpdfTools, plain, { objects: true });
  const resolver = resolverFor(read);
  const drawingOf = new Map<string, string>();
  for (const page of read.pages) {
    const annots = resolver.resolve(page.dict['/Annots']);
    for (const each of Array.isArray(annots) ? annots : []) {
      const widget = resolver.resolve(each);
      if (!isDict(widget) || typeof widget['/T'] !== 'string') continue;
      const ap = resolver.resolve(widget['/AP']);
      if (isDict(ap) && typeof ap['/N'] === 'string') drawingOf.set(widget['/T'].replace(/^u:/, ''), ap['/N']);
    }
  }
  return { plain, resolver, drawingOf };
}

/** The same resolver, with the stream dictionaries given reported differently (a lying or bad /Length). */
function withDicts(resolver: Resolver, dicts: Record<string, Record<string, unknown>>): Resolver {
  return { resolve: resolver.resolve, streamDict: (value) => (typeof value === 'string' && dicts[value] ? dicts[value] : resolver.streamDict(value)) };
}

const text = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : Buffer.from(bytes).toString('latin1'));

describe('the drawing reads: the crafted shapes open', { timeout: 120_000 }, () => {
  it('opens every crafted shape in qpdf, --check passing', async () => {
    const files = [drawingBombForm(64 * MiB), drawingBombForm(64 * MiB, { need: true, value: true }), edgeDrawingsForm(), predictorForm('png'), predictorForm('tiff'), predictorForm('huge', { need: true, value: true }), sharedFontForm(2, 20)];
    for (const bytes of files) expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
    expect(predictorForm('huge').length).toBeLessThan(1400);
  });
});

describe('the drawing reads: our own decoder', { timeout: 120_000 }, () => {
  it('never asks qpdf to unpack: every call it makes reads raw data (--decode-level=none)', async () => {
    const { plain, resolver, drawingOf } = await plainForm(edgeDrawingsForm(['good', 'png12']));
    const { tools, calls } = recordingTools();
    await readDrawings(tools, plain, [...drawingOf.values()], budget, resolver);
    await measureDrawings(tools, plain, [...drawingOf.values()], budget, resolver);
    const levels = calls.flat().flat().filter((arg) => arg.startsWith('--decode-level='));
    expect(levels.length).toBeGreaterThan(0);
    expect(new Set(levels)).toEqual(new Set(['--decode-level=none']));
  });

  it('stops a drawing that unpacks to 256 MiB at the budget, without qpdf unpacking it', async () => {
    const { plain, resolver, drawingOf } = await plainForm(drawingBombForm(256 * MiB));
    const { tools, calls } = recordingTools();
    expect(await readDrawings(tools, plain, [drawingOf.get('bomb')!], budget, resolver)).toBe('over');
    expect(await measureDrawings(tools, plain, [drawingOf.get('bomb')!], budget, resolver)).toBe('over');
    expect(calls.flat().flat()).not.toContain('--decode-level=generalized');
  });

  it('reads each edge shape as the design table says, the good ones beside raw deflate still read', async () => {
    const { plain, resolver, drawingOf } = await plainForm(edgeDrawingsForm());
    const ids = edgeShapes.map((shape) => drawingOf.get(shape)!);
    const read = await readDrawings({ qpdf: makeQpdf, fflate: fflateTool }, plain, ids, budget, resolver);
    expect(read).not.toBe('over');
    const got = Object.fromEntries(edgeShapes.map((shape) => [shape, text((read as Map<string, Uint8Array | undefined>).get(drawingOf.get(shape)!))]));
    expect(got).toEqual({
      good: edgeContent,
      cut: undefined,
      trailing: edgeContent,
      badAdler: edgeContent,
      png12: edgeContent,
      tiff2: edgeContent,
      predictor5: undefined,
      rawDeflate: undefined,
      fKey: undefined,
      arrayFilter: edgeContent,
      empty: '',
    });
    // Measuring needs every size: one drawing not read makes the whole set over, as before.
    expect(await measureDrawings({ qpdf: makeQpdf, fflate: fflateTool }, plain, ids, budget, resolver)).toBe('over');
    const good = ['good', 'png12', 'tiff2'].map((shape) => drawingOf.get(shape)!);
    expect(await measureDrawings({ qpdf: makeQpdf, fflate: fflateTool }, plain, good, budget, resolver)).toEqual(new Map(good.map((id) => [id, edgeContent.length])));
  });

  it('gives over when the raw data is longer than its stated size allows into the capped file', async () => {
    // 100 KB that does not pack: its raw data far past what a stated /Length of 10 lets into the file.
    const data = deflateSync(randomBytes(100_000));
    const bytes = pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>',
      `<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n${data.toString('latin1')}\nendstream`,
    ]);
    const resolver = resolverFor(await readPages({ qpdf: makeQpdf }, bytes, { objects: true }));
    const lying = withDicts(resolver, { '4 0 R': { ...resolver.streamDict('4 0 R'), '/Length': 10 } });
    expect(await readDrawings({ qpdf: makeQpdf, fflate: fflateTool }, bytes, ['4 0 R'], budget, lying)).toBe('over');
  });

  it('gives over from the stated sizes alone, starting its one qpdf and making no call; under the budget the file is capped at the stated sizes', async () => {
    const { plain, resolver, drawingOf } = await plainForm(edgeDrawingsForm(['good', 'trailing']));
    const ids = [drawingOf.get('good')!, drawingOf.get('trailing')!];
    const stated = ids.map((id) => resolver.streamDict(id)!['/Length'] as number);
    const sum = stated[0]! + stated[1]!;
    for (const reader of [readDrawings, measureDrawings]) {
      const over = recordingTools();
      expect(await reader(over.tools, plain, ids, sum - 1, resolver)).toBe('over');
      expect(over.made()).toBe(1);
      expect(over.calls[0]).toEqual([]);
      const under = recordingTools();
      expect(await reader(under.tools, plain, ids, budget, resolver)).not.toBe('over');
      expect(under.made()).toBe(1);
      const room = ids.reduce((total, id) => total + dictionaryRoom(resolver.streamDict(id)!), 0);
      expect(under.caps.map((cap) => cap.limit)).toEqual([Math.ceil((sum * 4) / 3) + room + 1024 * ids.length + 4096]);
    }
  });

  it('gives a large, deeply nested, non-Latin or long-numbered dictionary room in the capped file, so a small drawing beside it is still read, the room within about twice what qpdf writes', async () => {
    // qpdf writes each dictionary indented beside the data, in UTF-8, numbers as the file wrote them: 100,000 fonts given
    // directly, 60 levels of nesting, a name of 6,000 Chinese characters (UTF-16BE) and a number of 20,000 digits (found in
    // the build, and at stage 2 by the code review: a cap from the stated sizes alone, then one counting UTF-16 units and
    // numbers as reprinted, left such a field, which was filled before).
    const fonts = Array.from({ length: 100_000 }, (_, at) => `/F${at} 3 0 R`).join(' ');
    let nested = '<< /K 1 >>';
    for (let level = 0; level < 60; level++) nested = `<< /A ${nested} /B [1 2 3] >>`;
    const chinese = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('中文字'.repeat(2000), 'utf16le').swap16()]).toString('hex');
    const shapes = [`/Resources << /Font << ${fonts} >> >>`, `/Resources ${nested}`, `/Name <${chinese}>`, `/X 1.${'0'.repeat(19_998)}1`];
    for (const extra of shapes) {
      const data = deflateSync(Buffer.from(edgeContent, 'latin1')).toString('latin1');
      const bytes = pdf([
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>',
        `<< /Length ${Buffer.byteLength(data, 'latin1')} /Filter /FlateDecode ${extra} >>\nstream\n${data}\nendstream`,
      ]);
      const { plain } = await plainCopy({ qpdf: makeQpdf }, bytes, undefined);
      const read = await readPages({ qpdf: makeQpdf }, plain, { objects: true, numbers: true });
      const resolver = resolverFor(read);
      const id = [...Array(10).keys()].map((n) => `${n + 1} 0 R`).find((ref) => resolver.streamDict(ref)?.['/Filter'] !== undefined)!;
      const drawings = await readDrawings({ qpdf: makeQpdf, fflate: fflateTool }, plain, [id], budget, resolver, read.longestNumber);
      expect(drawings, extra.slice(0, 12)).not.toBe('over');
      expect(text((drawings as Map<string, Uint8Array>).get(id))).toBe(edgeContent);
      // The room against what qpdf really writes for this one stream: never less, and within about twice.
      const qpdf = await makeQpdf();
      qpdf.write('/in.pdf', plain);
      qpdf.call(['--json=2', '--json-key=qpdf', '--decode-level=none', '--json-stream-data=inline', `--json-object=${id.split(' ')[0]}`, '/in.pdf', '/one.json']);
      const written = qpdf.size('/one.json');
      const dict = resolver.streamDict(id)!;
      const room = dictionaryRoom(dict, read.longestNumber);
      expect(room, extra.slice(0, 12)).toBeGreaterThanOrEqual(written);
      // Every number counts as the file's longest, as JSON.parse keeps none of its digits: within about twice what qpdf
      // would write if each of the dictionary's other numbers were as long.
      const numbers = Object.values(dict).filter((value) => typeof value === 'number').length;
      expect(room, extra.slice(0, 12)).toBeLessThan(2.5 * (written + Math.max(0, numbers - 1) * (read.longestNumber ?? 0)));
    }
  });

  it('does not read a drawing with no filter that carries /F, /DP or /DecodeParms, and reads one with none of them', async () => {
    // These never reach the reads after the plain copy (it packs a stream with no filter as Flate); read as given, so
    // the refusal of departure 2 is tested.
    const bodies = ['', '/F (x.bin)', '/DP << /Predictor 12 >>', '/DecodeParms << /Predictor 12 >>'].map((keys) => `<< /Length ${edgeContent.length} ${keys} >>\nstream\n${edgeContent}\nendstream`);
    const bytes = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>', ...bodies]);
    const resolver = resolverFor(await readPages({ qpdf: makeQpdf }, bytes, { objects: true }));
    const ids = ['4 0 R', '5 0 R', '6 0 R', '7 0 R'];
    const read = (await readDrawings({ qpdf: makeQpdf, fflate: fflateTool }, bytes, ids, budget, resolver)) as Map<string, Uint8Array | undefined>;
    expect(ids.map((id) => text(read.get(id)))).toEqual([edgeContent, undefined, undefined, undefined]);
  });

  it('counts a negative, a fractional or an indirect /Length as past the budget, with no call made', async () => {
    const { plain, resolver, drawingOf } = await plainForm(edgeDrawingsForm(['good']));
    const id = drawingOf.get('good')!;
    for (const length of [-1, 1.5, '9 0 R', 'u:12', null]) {
      const bad = withDicts(resolver, { [id]: { ...resolver.streamDict(id), '/Length': length } });
      for (const reader of [readDrawings, measureDrawings]) {
        const given = recordingTools();
        expect(await reader(given.tools, plain, [id], budget, bad), JSON.stringify(length)).toBe('over');
        expect(given.made()).toBe(1);
        expect(given.calls[0]).toEqual([]);
      }
    }
  });

  it('does not read a predictor asking for rows of 500,000,000 columns, and reads the field beside it', async () => {
    const { plain, resolver, drawingOf } = await plainForm(edgeDrawingsForm(['good']));
    const huge = await plainForm(predictorForm('huge'));
    const read = await readDrawings({ qpdf: makeQpdf, fflate: fflateTool }, huge.plain, [huge.drawingOf.get('pred')!], budget, huge.resolver);
    expect(read).not.toBe('over');
    expect((read as Map<string, unknown>).get(huge.drawingOf.get('pred')!)).toBeUndefined();
    expect(text(((await readDrawings({ qpdf: makeQpdf, fflate: fflateTool }, plain, [drawingOf.get('good')!], budget, resolver)) as Map<string, Uint8Array>).get(drawingOf.get('good')!))).toBe(edgeContent);
  });

  it('gives every fixture drawing the bytes and size the earlier reader gave (recorded at 3d0fb90)', async () => {
    const table = expected as Record<string, Record<string, { length: number; sha256: string } | null>>;
    const tools = { qpdf: makeQpdf, fflate: fflateTool };
    const seen: string[] = [];
    for (const { name, plain, resolver, ids } of await fixtureDrawings(tools)) {
      if (ids.length === 0) continue;
      seen.push(name);
      const read = await readDrawings(tools, plain, ids, budget, resolver);
      const sizes = await measureDrawings(tools, plain, ids, budget, resolver);
      expect(read, name).not.toBe('over');
      const rows = Object.fromEntries(ids.map((id) => {
        const bytes = (read as Map<string, Uint8Array | undefined>).get(id);
        return [id, bytes ? { length: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } : null];
      }));
      expect(rows, name).toEqual(table[name]);
      expect(sizes, name).toEqual(new Map(ids.map((id) => [id, table[name]![id]!.length])));
    }
    expect(seen).toEqual(Object.keys(table).sort());
  });
});
