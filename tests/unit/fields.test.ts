// The widget walk (src/engines/fields.ts), on its own: each widget's settings read widget first, up its own /Parent
// chain, then from /AcroForm, memoised per node; which widgets the /Fields tree reaches. Values are written by hand
// in qpdf's JSON form, so nothing here depends on qpdf.

import { describe, expect, it } from 'vitest';
import { cleanLabel, cutUnits, fieldDepthLimit, fieldIdentityReader, fontDraws, fontPlace, fontRule, fullNameReader, fullNameWork, nameText, readDrawings, reachedFieldsOf, resolverFor, stateWord, widgetSettingsReader } from '../../src/engines/fields';
import type { PagesRead } from '../../src/engines/pages';
import type { ObjectEntry } from '../../src/engines/qpdf-json';
import { makeQpdf } from './stamp-helpers';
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
    const tools = { qpdf: async () => ((made += 1), makeQpdf()) };
    const read = await readDrawings(tools, file, ['4 0 R', '5 0 R'], 1024);
    expect(made).toBe(1);
    expect(read).not.toBe('over');
    const drawings = read as Map<string, Uint8Array | undefined>;
    expect(Buffer.from(drawings.get('4 0 R')!).toString('latin1')).toBe('/Tx BMC (plain) Tj EMC');
    expect(drawings.get('5 0 R')).toBeDefined();
    expect((await readDrawings(tools, file, [], 1024)) as Map<string, unknown>).toEqual(new Map());
    expect(made).toBe(2);
    expect(await readDrawings(tools, file, ['4 0 R'], 10)).toBe('over');
  });
});
