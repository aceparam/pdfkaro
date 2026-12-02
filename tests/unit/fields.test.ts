// The widget walk (src/engines/fields.ts), on its own: each widget's settings read widget first, up its own /Parent
// chain, then from /AcroForm, memoised per node; which widgets the /Fields tree reaches. Values are written by hand
// in qpdf's JSON form, so nothing here depends on qpdf.

import { describe, expect, it } from 'vitest';
import { cleanLabel, cutUnits, fieldDepthLimit, fieldFont, fieldIdentityReader, fontRule, fullNameReader, nameText, readDrawings, reachedFields, stateWord, widgetSettingsReader } from '../../src/engines/fields';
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
    const reached = reachedFields(resolve, { '/Fields': ['1 0 R'] });
    expect([...reached].sort()).toEqual(['1 0 R', '2 0 R', '3 0 R']);
    expect(reachedFields(resolve, undefined).size).toBe(0);
    const chain: Record<number, Json> = {};
    for (let n = 1; n <= fieldDepthLimit + 2; n++) chain[n] = { '/Kids': [`${n + 1} 0 R`] };
    const deep = reachedFields(objects(chain).resolve, { '/Fields': ['1 0 R'] });
    expect(deep.has(`${fieldDepthLimit} 0 R`)).toBe(true);
    expect(deep.has(`${fieldDepthLimit + 2} 0 R`)).toBe(false);
  });

  it('lists a /Kids array held by reference once, however many fields share it', () => {
    const values: Record<number, unknown> = { 1: Array.from({ length: 5_000 }, (_, n) => `${10 + n} 0 R`) };
    for (let n = 0; n < 5_000; n++) values[10 + n] = { '/Kids': '1 0 R' };
    const tree = objects(values);
    const reached = reachedFields(tree.resolve, { '/Fields': '1 0 R' });
    expect(reached.size).toBe(5_000);
    expect(tree.reads()).toBeLessThan(5_000 * 3);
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

describe('Fill a form: the font lookup and its characters', () => {
  const winAnsi = { '/Subtype': '/Type1', '/BaseFont': '/Helvetica', '/Encoding': '/WinAnsiEncoding' };
  it('looks in the drawing’s own resources first, then /AcroForm /DR', () => {
    const { resolve } = objects({ 1: winAnsi, 2: { ...winAnsi, '/BaseFont': '/Times-Roman' } });
    const acroForm = { '/DR': { '/Font': { '/Helv': '1 0 R' } } };
    expect(fieldFont('Helv', { '/Resources': { '/Font': { '/Helv': '2 0 R' } } }, acroForm, resolve)).toEqual({ ...winAnsi, '/BaseFont': '/Times-Roman' });
    expect(fieldFont('Helv', { '/Resources': { '/Font': {} } }, acroForm, resolve)).toEqual(winAnsi);
    expect(fieldFont('Helv', undefined, acroForm, resolve)).toEqual(winAnsi);
    expect(fieldFont('Nope', undefined, acroForm, resolve)).toBeUndefined();
  });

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
