// The widget walk (src/engines/fields.ts), on its own: each widget's settings read widget first, up its own /Parent
// chain, then from /AcroForm, memoised per node; which widgets the /Fields tree reaches. Values are written by hand
// in qpdf's JSON form, so nothing here depends on qpdf.

import { describe, expect, it } from 'vitest';
import { fieldDepthLimit, reachedFields, widgetSettingsReader } from '../../src/engines/fields';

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
    expect(read('3 0 R')).toEqual({ readable: true, ft: '/Tx', ff: 4096, v: 'u:middle', da: 'u:/Helv 9 Tf 0 g', q: 1, opt: undefined, rv: undefined, formatted: true });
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
