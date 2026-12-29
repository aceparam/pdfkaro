// The built-ins PDF.js calls that older browsers lack (add-picture-tools, design decision 1): each is added when it is
// missing and behaves as the browser's own does, and PDF.js calls no other new one.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { shippedWorker } from '../../scripts/pdfjs-guard-plugin.mjs';
import { addMissingBuiltIns } from '../../src/workers/older-browsers';

const require = createRequire(import.meta.url);

/** Newer built-ins by the names PDF.js would call them by, each with the version of Safari that first had it. */
const newer: Record<string, { call: RegExp; safari: string }> = {
  'Promise.withResolvers': { call: /Promise\.withResolvers\(/, safari: '17.4' },
  'Promise.try': { call: /Promise\.try\(/, safari: '18.2' },
  getOrInsert: { call: /\.getOrInsert\(/, safari: '26.2' },
  getOrInsertComputed: { call: /\.getOrInsertComputed\(/, safari: '26.2' },
  'Set.prototype.intersection': { call: /\.intersection\(/, safari: '17' },
  'other Set methods': { call: /\.(symmetricDifference|difference|union|isSubsetOf|isSupersetOf|isDisjointFrom)\(/, safari: '17' },
  'Math.sumPrecise': { call: /Math\.sumPrecise\(/, safari: '26.2' },
  'other Math': { call: /Math\.(f16round|clamp|toRadians)\(/, safari: '18.2' },
  'URL.parse': { call: /URL\.parse\(/, safari: '18' },
  'URL.canParse': { call: /URL\.canParse\(/, safari: '17' },
  transferToFixedLength: { call: /\.transferToFixedLength\(/, safari: '17.4' },
  'ArrayBuffer.prototype.transfer': { call: /\.transfer\(/, safari: '17.4' },
  toHex: { call: /\.toHex\(/, safari: '18.2' },
  toBase64: { call: /\.toBase64\(/, safari: '18.2' },
  fromBase64: { call: /\.fromBase64\(/, safari: '18.2' },
  'other Uint8Array text': { call: /\.(fromHex|setFromHex|setFromBase64)\(/, safari: '18.2' },
  Iterator: { call: /\bIterator\.prototype\b/, safari: '18.4' },
  'other Iterator': { call: /\bIterator\.(from|concat|zip)\(/, safari: '18.4' },
  'AbortSignal.any': { call: /AbortSignal\.any\(/, safari: '17.4' },
  groupBy: { call: /\b(Object|Map)\.groupBy\(/, safari: '17.4' },
  'RegExp.escape': { call: /RegExp\.escape\(/, safari: '18.2' },
  'Array.fromAsync': { call: /Array\.fromAsync\(/, safari: '16.4' },
  'a well-formed string': { call: /\.(isWellFormed|toWellFormed)\(/, safari: '16.4' },
  'reading a stream with for await': { call: /for await \(/, safari: '26.4' },
  'Error.isError': { call: /Error\.isError\(/, safari: '26.2' },
  'raw JSON': { call: /JSON\.(rawJSON|isRawJSON)\(/, safari: '18.4' },
  'a using declaration': { call: /^\s*(await )?using \w+ =/m, safari: 'none yet' },
  'the v flag': { call: /\/[a-z]*v[a-z]*\.(test|exec)\(|new RegExp\([^)]*"[a-z]*v"\)/, safari: '17' },
};
const added = ['Promise.withResolvers', 'Promise.try', 'getOrInsert', 'getOrInsertComputed', 'Set.prototype.intersection', 'Math.sumPrecise', 'URL.parse', 'transferToFixedLength', 'toHex', 'toBase64', 'fromBase64', 'Iterator'];
// Called only by PDF.js's own editor, on a page, which this site never starts: a pointer's signal, and reading a saved
// signature.
const editorOnly = ['AbortSignal.any', 'reading a stream with for await'];

describe('what PDF.js calls', () => {
  const display = readFileSync(require.resolve('pdfjs-dist/build/pdf.mjs'), 'utf8');
  const worker = readFileSync(require.resolve('pdfjs-dist/build/pdf.worker.mjs'), 'utf8');

  it('is only what is added, or what its editor alone calls', () => {
    const called = Object.keys(newer).filter((name) => newer[name]!.call.test(display) || newer[name]!.call.test(worker));
    expect(called.sort()).toEqual([...added, ...editorOnly].sort());
    // The worker file calls nothing left out.
    for (const name of editorOnly) expect(newer[name]!.call.test(worker), name).toBe(false);
  });

  it('calls on an iterator only the helpers added', () => {
    // On one line, as PDF.js writes them: `.values().some(`, `.keys().filter(...).toArray()`.
    const helpers = [...(display + worker).matchAll(/\.(?:values|keys|entries)\(\)\.(\w+)\(/g)].map((match) => match[1]!);
    expect(helpers.length).toBeGreaterThan(5);
    const own = ['next', 'join'];
    for (const name of new Set(helpers)) expect([...own, 'some', 'every', 'find', 'filter', 'map', 'forEach', 'toArray'], name).toContain(name);
  });
});

/** A fresh world with the named built-ins taken away and ours added. */
function olderWorld() {
  const context = vm.createContext({ URL: class extends URL {}, structuredClone, btoa, atob });
  vm.runInContext(
    `delete URL.parse;
     delete Promise.withResolvers; delete Promise.try;
     for (const kind of [Map, WeakMap]) { delete kind.prototype.getOrInsert; delete kind.prototype.getOrInsertComputed; }
     delete Set.prototype.intersection; delete Math.sumPrecise; delete ArrayBuffer.prototype.transferToFixedLength;
     delete Uint8Array.prototype.toHex; delete Uint8Array.prototype.toBase64; delete Uint8Array.fromBase64;
     { const p = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
       for (const name of ['toArray', 'forEach', 'some', 'every', 'find', 'map', 'filter', 'take', 'drop', 'flatMap', 'reduce']) delete p[name]; }
     delete globalThis.Iterator;`,
    context,
  );
  vm.runInContext(`(${addMissingBuiltIns.toString()})(globalThis);`, context);
  return <T>(code: string): T => vm.runInContext(code, context) as T;
}

describe('the built-ins added', () => {
  const run = olderWorld();
  const json = (code: string) => JSON.parse(run<string>(`JSON.stringify(${code})`)) as unknown;

  it('are ours in this test, and hidden from for...in', () => {
    expect(run<string>('Map.prototype.getOrInsertComputed.toString()')).not.toContain('native code');
    expect(run<string>('typeof Iterator')).toBe('function');
    expect(json('(() => { const seen = []; for (const key in new Uint8Array(0)) seen.push(key); for (const key in new Map()) seen.push(key); return seen; })()')).toEqual([]);
  });

  it('leave what a browser has', () => {
    const before = [Map.prototype.get, URL.parse, Promise.withResolvers, Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())).map];
    addMissingBuiltIns(globalThis);
    expect([Map.prototype.get, URL.parse, Promise.withResolvers, Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())).map]).toEqual(before);
  });

  it('keep promises', async () => {
    expect(await run<Promise<number>>('(() => { const made = Promise.withResolvers(); made.resolve(4); return made.promise; })()')).toBe(4);
    expect(await run<Promise<string>>("Promise.withResolvers instanceof Function && (() => { const made = Promise.withResolvers(); made.reject(new Error('no')); return made.promise.catch((e) => e.message); })()")).toBe('no');
    expect(await run<Promise<number>>('Promise.try((a, b) => a + b, 2, 3)')).toBe(5);
    expect(await run<Promise<string>>("Promise.try(() => { throw new Error('thrown'); }).catch((e) => e.message)")).toBe('thrown');
  });

  it('insert once', () => {
    expect(json(`(() => { const m = new Map([['a', undefined]]); let calls = 0;
      const first = m.getOrInsertComputed('b', (key) => { calls++; return key + '!'; });
      const again = m.getOrInsertComputed('b', () => { calls++; return 0; });
      const kept = m.getOrInsertComputed('a', () => { calls++; return 9; }) === undefined;
      const key = {}; const w = new WeakMap();
      return [first, again, calls, kept, m.getOrInsert('c', 7), m.getOrInsert('c', 8), w.getOrInsertComputed(key, () => 3), w.get(key)]; })()`)).toEqual(['b!', 'b!', 1, true, 7, 7, 3, 3]);
    expect(() => run("new Map().getOrInsertComputed('a', 1)")).toThrow(/function/);
    expect(json('[...new Set([1, 2, 3, 4]).intersection(new Set([3, 2]))]')).toEqual([3, 2]);
    expect(json('[...new Set([4, 2]).intersection(new Set([1, 2, 3, 4]))]')).toEqual([4, 2]);
  });

  it('add up exactly', () => {
    const sum = (list: string) => run<number>(`Math.sumPrecise(${list})`);
    expect(sum('[1, 2, 3]')).toBe(6);
    expect(sum('[]')).toBe(-0);
    expect(sum('[0.1, 0.2, 0.3]')).toBe(0.6);
    expect(sum('[1e308, 1e308, 0.1, 0.1, 1e30, 0.1, -1e30, -1e308, -1e308]')).toBe(0.30000000000000004);
    expect(sum('[1e20, 0.1, -1e20]')).toBe(0.1);
    expect(sum('[1e308, 1e308]')).toBe(Infinity);
    expect(sum('[-1e308, -1e308]')).toBe(-Infinity);
    expect(sum('[Infinity, 1]')).toBe(Infinity);
    expect(sum('[Infinity, -Infinity]')).toBeNaN();
    expect(sum('[5e-324, 5e-324]')).toBe(1e-323);
    expect(sum('[Number.MAX_SAFE_INTEGER, 1, 1]')).toBe(9007199254740992);
    // Half way between two doubles goes to the even one, and a sliver above it goes up.
    expect(sum('[9007199254740992, 1]')).toBe(9007199254740992);
    expect(sum('[9007199254740992, 1, 1e-300]')).toBe(9007199254740994);
    expect(sum('[-0, -0]')).toBe(-0);
    expect(() => sum("['1']")).toThrow(/numbers/);
    // Against numbers added as whole hundredths.
    let whole = 0;
    const list: number[] = [];
    for (let index = 1; index <= 500; index++) {
      const hundredths = (index * 7919) % 10007;
      whole += hundredths;
      list.push(hundredths / 128);
    }
    expect(sum(JSON.stringify(list))).toBe(whole / 128);
  });

  it('read addresses, buffers and base64', () => {
    expect(run<string>("URL.parse('b', 'https://example.org/a').href")).toBe('https://example.org/b');
    expect(run<unknown>("URL.parse('::')")).toBeNull();
    expect(json('(() => { const from = new Uint8Array([1, 2, 3, 4]).buffer; const cut = from.transferToFixedLength(2); return [[...new Uint8Array(cut)], cut.byteLength]; })()')).toEqual([[1, 2], 2]);
    expect(run<string>('new Uint8Array([0, 15, 16, 255]).toHex()')).toBe('000f10ff');
    const bytes = Array.from({ length: 20_001 }, (_, index) => (index * 31) % 256);
    expect(run<string>(`new Uint8Array(${JSON.stringify(bytes)}).toBase64()`)).toBe(Buffer.from(bytes).toString('base64'));
    expect(run<string>("new Uint8Array([251, 255]).toBase64({ alphabet: 'base64url', omitPadding: true })")).toBe('-_8');
    expect(json("[...Uint8Array.fromBase64(' +/ 8= ')]")).toEqual([251, 255]);
    expect(json("[...Uint8Array.fromBase64('-_8', { alphabet: 'base64url' })]")).toEqual([251, 255]);
    expect(() => run("Uint8Array.fromBase64('*')")).toThrow(/could not be read/);
  });

  it('list what an iterator gives, and close it when they stop early', () => {
    expect(json('[new Map([[1, 2], [3, 4]]).values().some((v) => v === 4), new Set([1, 2, 3]).keys().find((v) => v > 1), new Set([1, 2, 3, 4]).values().filter((v) => v % 2).map((v) => v * 10).toArray(), new Set([1, 2]).values().every((v) => v < 2)]')).toEqual([true, 2, [10, 30], false]);
    expect(json('(() => { let closed = 0; function* list() { try { yield 1; yield 2; } finally { closed++; } } list().some(() => true); list().find(() => true); return closed; })()')).toBe(2);
    expect(() => run('new Set([1]).values().map(1)')).toThrow(/function/);
    expect(run<boolean>('[][Symbol.iterator]() instanceof Iterator')).toBe(true);
  });
});

describe('the shipped PDF.js worker', () => {
  it('adds them in its first statement, and says so in its notice', async () => {
    const shipped = await shippedWorker();
    const mark = 'and the result was minified\n * again.\n */';
    const notices = shipped.indexOf(mark) + mark.length;
    expect(notices).toBeGreaterThan(mark.length);
    expect(shipped.slice(0, notices)).toContain('functions older browsers lack are added where missing');
    const code = shipped.slice(notices).trimStart();
    // One call of one function on the globals, before anything of PDF.js's own.
    expect(code.slice(0, 40)).toMatch(/^\(function\s?\w*\(\w+\)\{/);
    const end = code.search(/\)\(globalThis\)/);
    expect(end).toBeGreaterThan(0);
    const first = code.slice(0, end);
    for (const name of ['withResolvers', 'getOrInsert', 'getOrInsertComputed', 'intersection', 'sumPrecise', 'transferToFixedLength', 'toHex', 'fromBase64', 'toArray']) expect(first.includes(name), name).toBe(true);
  });
});
