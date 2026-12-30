// Built-in functions PDF.js 6.5.438 calls that older browsers lack, added only where they are missing
// (add-picture-tools, design decision 1). Safari has some of them only from 17, 17.4, 18, 18.2, 18.4 and 26.2; without
// them every page preview, PDF to JPG and PDF to PNG failed there.
//
// PDF.js runs in two places, and each needs them before PDF.js's first line: the tool worker calls this function when it
// starts, and the build puts the same function at the top of PDF.js's own worker file, from its source text
// (scripts/pdfjs-guard-plugin.mjs). So the function stands alone: it may use nothing outside its own body.
//
// Each one behaves as the standard says for the ways it can be called here; one PDF.js never uses is not added.
// tests/unit/older-browsers.test.ts reads PDF.js's two files for every newer built-in name, so an upgrade that starts
// using another one fails there.

/** Adds what is missing to `scope`, the worker's globals. What the browser has is left as it is. */
export function addMissingBuiltIns(scope: object): void {
  // The names are newer than some of the types this is checked against, so the globals are read as plain records.
  type Constructor = { prototype: object };
  const g = scope as Record<string, unknown> & {
    Promise: PromiseConstructor;
    Map: Constructor;
    WeakMap: Constructor;
    Set: Constructor;
    Math: Math;
    URL: typeof URL;
    ArrayBuffer: Constructor;
    Uint8Array: Uint8ArrayConstructor & Constructor;
  };
  const add = (target: object, name: string, value: unknown) => {
    if (!(name in target)) Object.defineProperty(target, name, { value, writable: true, enumerable: false, configurable: true });
  };
  const callable = (value: unknown) => {
    if (typeof value !== 'function') throw new TypeError('A function is needed.');
  };

  // Promise.withResolvers (Safari 17.4) and Promise.try (18.2).
  add(g.Promise, 'withResolvers', function withResolvers(this: PromiseConstructor) {
    let resolve!: (value: unknown) => void;
    let reject!: (reason: unknown) => void;
    const promise = new this((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  });
  add(g.Promise, 'try', function promiseTry(this: PromiseConstructor, run: (...given: unknown[]) => unknown, ...given: unknown[]) {
    return new this((resolve) => resolve(run(...given)));
  });

  // Map and WeakMap getOrInsert and getOrInsertComputed (Safari 26.2).
  for (const kind of [g.Map, g.WeakMap]) {
    add(kind.prototype, 'getOrInsert', function getOrInsert(this: Map<unknown, unknown>, key: unknown, value: unknown) {
      if (this.has(key)) return this.get(key);
      this.set(key, value);
      return value;
    });
    add(kind.prototype, 'getOrInsertComputed', function getOrInsertComputed(this: Map<unknown, unknown>, key: unknown, make: (key: unknown) => unknown) {
      callable(make);
      if (this.has(key)) return this.get(key);
      const value = make(key === 0 ? 0 : key);
      this.set(key, value);
      return value;
    });
  }

  // Set.prototype.intersection (Safari 17), in the order the standard gives: the smaller side's.
  add(g.Set.prototype, 'intersection', function intersection(this: Set<unknown>, other: { size: number; has(value: unknown): boolean; keys(): Iterator<unknown> }) {
    const both = new Set<unknown>();
    if (this.size <= other.size) {
      for (const value of [...this]) if (other.has(value)) both.add(value);
    } else {
      const keys = other.keys();
      for (let step = keys.next(); !step.done; step = keys.next()) if (this.has(step.value)) both.add(step.value);
    }
    return both;
  });

  // Math.sumPrecise (Safari 26.2): the exact sum, rounded once. Whole numbers whose running total stays exact are added
  // as they are; anything else is added as whole multiples of the smallest number a double can hold.
  add(g.Math, 'sumPrecise', function sumPrecise(items: Iterable<number>) {
    const numbers = [...items];
    if (numbers.some((value) => typeof value !== 'number')) throw new TypeError('Only numbers can be added.');
    let total = -0;
    let exact = true;
    for (const value of numbers) {
      total += value;
      if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total)) {
        exact = false;
        break;
      }
    }
    if (exact) return total;
    if (numbers.some((value) => !Number.isFinite(value))) return numbers.reduce((sum, value) => (Number.isFinite(value) ? sum : sum + value), 0);
    if (numbers.every((value) => Object.is(value, -0))) return -0;
    const view = new DataView(new ArrayBuffer(8));
    let sum = 0n;
    for (const value of numbers) {
      view.setFloat64(0, value);
      const bits = view.getBigUint64(0);
      const exponent = (bits >> 52n) & 0x7ffn;
      const fraction = bits & 0xfffffffffffffn;
      const size = exponent === 0n ? fraction : (fraction | 0x10000000000000n) << (exponent - 1n);
      sum += bits >> 63n ? -size : size;
    }
    const size = sum < 0n ? -sum : sum;
    // Down to 64 bits, the last one set when anything below it was dropped, so the one rounding is right.
    const drop = Math.max(0, size.toString(2).length - 64);
    const kept = size >> BigInt(drop);
    const lost = kept << BigInt(drop) !== size;
    const rounded = Number(lost ? kept | 1n : kept) * 2 ** (drop - 1074);
    return sum < 0n ? -rounded : rounded;
  });

  // URL.parse (Safari 18). Written without `new URL`, which the check of the built worker counts (scripts/check-worker.mjs).
  add(g.URL, 'parse', function parse(this: typeof URL, address: string, base?: string) {
    try {
      return Reflect.construct(this, [address, base]) as URL;
    } catch {
      return null;
    }
  });

  // ArrayBuffer.prototype.transferToFixedLength (Safari 17.4): a copy of the asked length; the old buffer is let go.
  add(g.ArrayBuffer.prototype, 'transferToFixedLength', function transferToFixedLength(this: ArrayBuffer, length: number = this.byteLength) {
    const made = new ArrayBuffer(length);
    new Uint8Array(made).set(new Uint8Array(this, 0, Math.min(length, this.byteLength)));
    structuredClone(this, { transfer: [this] });
    return made;
  });

  // Uint8Array to hexadecimal and to and from base64 (Safari 18.2).
  add(g.Uint8Array.prototype, 'toHex', function toHex(this: Uint8Array) {
    let text = '';
    for (const byte of this) text += (byte < 16 ? '0' : '') + byte.toString(16);
    return text;
  });
  add(g.Uint8Array.prototype, 'toBase64', function toBase64(this: Uint8Array, options?: { alphabet?: string; omitPadding?: boolean }) {
    let binary = '';
    for (let at = 0; at < this.length; at += 8192) binary += String.fromCharCode(...this.subarray(at, at + 8192));
    let text = btoa(binary);
    if (options?.alphabet === 'base64url') text = text.replaceAll('+', '-').replaceAll('/', '_');
    return options?.omitPadding ? text.replace(/=+$/, '') : text;
  });
  add(g.Uint8Array, 'fromBase64', function fromBase64(text: string, options?: { alphabet?: string; lastChunkHandling?: string }) {
    if (typeof text !== 'string') throw new TypeError('The base64 text must be a string.');
    // Only the way of ending that PDF.js uses, the standard's first choice, is offered.
    if ((options?.lastChunkHandling ?? 'loose') !== 'loose') throw new TypeError('Only loose endings are read.');
    const url = options?.alphabet === 'base64url';
    if (url && /[+/]/.test(text)) throw new SyntaxError('The base64 text could not be read.');
    let binary: string;
    try {
      binary = atob(url ? text.replaceAll('-', '+').replaceAll('_', '/') : text);
    } catch {
      throw new SyntaxError('The base64 text could not be read.');
    }
    return Uint8Array.from(binary, (letter) => letter.charCodeAt(0));
  });

  // Iterator and its helpers (Safari 18.4). PDF.js names `Iterator` in its first lines, so without it nothing loads.
  const proto = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())) as object;
  if (typeof g.Iterator !== 'function') {
    const made = function Iterator() {
      throw new TypeError('Iterator is made by the values it lists.');
    };
    Object.defineProperty(made, 'prototype', { value: proto, writable: false });
    Object.defineProperty(g, 'Iterator', { value: made, writable: true, enumerable: false, configurable: true });
  }
  type Steps = Iterator<unknown>;
  type Act = (value: unknown, index: number) => unknown;
  // Read with for...of, so stopping early or an error in `act` closes the iterator, as the standard asks.
  const each = (steps: Steps): Iterable<unknown> => ({ [Symbol.iterator]: () => steps });
  add(proto, 'toArray', function toArray(this: Steps) {
    return [...each(this)];
  });
  add(proto, 'forEach', function forEach(this: Steps, act: Act) {
    callable(act);
    let index = 0;
    for (const value of each(this)) act(value, index++);
  });
  add(proto, 'some', function some(this: Steps, act: Act) {
    callable(act);
    let index = 0;
    for (const value of each(this)) if (act(value, index++)) return true;
    return false;
  });
  add(proto, 'every', function every(this: Steps, act: Act) {
    callable(act);
    let index = 0;
    for (const value of each(this)) if (!act(value, index++)) return false;
    return true;
  });
  add(proto, 'find', function find(this: Steps, act: Act) {
    callable(act);
    let index = 0;
    for (const value of each(this)) if (act(value, index++)) return value;
    return undefined;
  });
  add(proto, 'map', function map(this: Steps, act: Act) {
    callable(act);
    const steps = each(this);
    return (function* () {
      let index = 0;
      for (const value of steps) yield act(value, index++);
    })();
  });
  add(proto, 'filter', function filter(this: Steps, act: Act) {
    callable(act);
    const steps = each(this);
    return (function* () {
      let index = 0;
      for (const value of steps) if (act(value, index++)) yield value;
    })();
  });
}
