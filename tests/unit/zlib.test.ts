// The shared zlib steps (src/engines/zlib.ts): inflating with a cap and deflating framed as zlib data, moved
// unchanged from picture.test.ts and compress-pdf.test.ts with the helpers, the first bytes of zlib data
// (`inflatePrefix`), and the one streaming zlib writer (`ZlibWriter`, fix-zlib-writer). No request may be made: `fetch` is replaced by one that throws and records.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { Deflate, Inflate } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { maxProfileBytes } from '../../src/engines/picture';
import { PackAllowance, pastGrant, type PackGrant } from '../../src/engines/pack';
import { inflateLimited, inflatePrefix, inflateReadable, pushPieces, quietInput, windowBytes, ZlibWriter, zlibDeflate, type DeflateClass, type DeflateLevel, type InflateClass } from '../../src/engines/zlib';
import { fflateZlib } from './strict-flate';
import { alignedQuietStream } from './content-helpers';

const fetched: unknown[] = [];
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = ((...args: unknown[]) => {
    fetched.push(args[0]);
    throw new Error('No request may be made by the zlib steps.');
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  expect(fetched).toEqual([]);
});

describe('inflating with a cap (moved from picture.test.ts)', () => {
  it('stops inflating as soon as the output passes the limit', async () => {
    const { deflateSync } = await import('node:zlib');
    const data = new Uint8Array(deflateSync(Buffer.alloc(50 * 1024 * 1024), { level: 9 })).subarray(2);
    let largest = 0;
    class Counting extends Inflate {
      constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
        super((chunk, final) => {
          largest = Math.max(largest, chunk.length);
          ondata(chunk, final);
        });
      }
    }
    expect(inflateLimited(data, Counting, maxProfileBytes)).toBeUndefined();
    // No one piece of output came near the 50 MB the data would make.
    expect(largest).toBeLessThan(2 * 1024 * 1024);
    expect(inflateLimited(new Uint8Array(deflateSync(Buffer.from('hello'))).subarray(2), Inflate, 100)).toEqual(new TextEncoder().encode('hello'));
    expect(inflateLimited(new Uint8Array([1, 2, 3]), Inflate, 100)).toBeUndefined();
  });
});

describe('data stored without loss (moved from compress-pdf.test.ts)', () => {
  it('is deflated by fflate and framed as zlib data, at level 1 with no grant and level 6 under a deflate grant', () => {
    const data = Uint8Array.from({ length: 300_000 }, (_, index) => (index * 31) & 0xff);
    const framed = zlibDeflate(data, { Inflate, Deflate });
    expect([framed[0], framed[1]]).toEqual([0x78, 0x01]);
    expect(new Uint8Array(inflateSync(framed))).toEqual(data);
    const granted = zlibDeflate(data, { Inflate, Deflate }, new PackAllowance(0).deflateGrant(data.length));
    expect([granted[0], granted[1]]).toEqual([0x78, 0x9c]);
    expect(new Uint8Array(inflateSync(granted))).toEqual(data);
    expect(new Uint8Array(inflateSync(zlibDeflate(new Uint8Array(0), { Inflate, Deflate })))).toEqual(new Uint8Array(0));
  });
});

/** fflate's Inflate, counting every byte it gives out. */
const counted = { bytes: 0 };
class CountingInflate extends Inflate {
  constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
    super((chunk, final) => {
      counted.bytes += chunk.length;
      ondata(chunk, final);
    });
  }
}

describe('the first bytes of zlib data', () => {
  it('gives the first 20 bytes of a Flate-compressed colour profile', () => {
    const profile = new Uint8Array(readFileSync(join(__dirname, '../fixtures/pictures/p3.icc')));
    expect(profile.length).toBeGreaterThan(128);
    const prefix = inflatePrefix(new Uint8Array(deflateSync(profile)), Inflate, 20);
    expect(prefix).toEqual(profile.subarray(0, 20));
  });

  it('stops once the bytes are made, on data that inflates past 256 MiB', () => {
    const data = new Uint8Array(deflateSync(Buffer.alloc(257 * 1024 * 1024, 7), { level: 9 }));
    counted.bytes = 0;
    const started = performance.now();
    const prefix = inflatePrefix(data, CountingInflate, 20);
    const took = performance.now() - started;
    expect(prefix).toEqual(new Uint8Array(20).fill(7));
    // One 1 KiB push of these zeros makes at most about a megabyte.
    expect(counted.bytes).toBeLessThan(2 * 1024 * 1024);
    expect(took).toBeLessThan(1000);
  }, 30_000);

  it('gives nothing for raw deflate with no zlib header, or data too short', () => {
    expect(inflatePrefix(new Uint8Array(deflateSync(Buffer.alloc(100, 1))).subarray(2), Inflate, 20)).toBeUndefined();
    expect(inflatePrefix(new Uint8Array(deflateSync(Buffer.alloc(12, 1))), Inflate, 20)).toBeUndefined();
    expect(inflatePrefix(new Uint8Array([0x78, 0x9c]), Inflate, 20)).toBeUndefined();
    // Damaged data after a good header.
    expect(inflatePrefix(new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff, 0xff]), Inflate, 20)).toBeUndefined();
  });

  it('with partial, gives what short data made instead of nothing, and still nothing for damage', () => {
    const short = new Uint8Array(deflateSync(Buffer.alloc(12, 1)));
    expect(inflatePrefix(short, Inflate, 20, { partial: true })).toEqual(new Uint8Array(12).fill(1));
    // Enough data gives exactly the bytes asked for, as without the option.
    expect(inflatePrefix(new Uint8Array(deflateSync(Buffer.alloc(100, 2))), Inflate, 20, { partial: true })).toEqual(new Uint8Array(20).fill(2));
    // Empty zlib data gives an empty array, not undefined.
    expect(inflatePrefix(new Uint8Array(deflateSync(Buffer.alloc(0))), Inflate, 20, { partial: true })).toEqual(new Uint8Array(0));
    // No header, and damage after a good header, still give undefined.
    expect(inflatePrefix(new Uint8Array(deflateSync(Buffer.alloc(100, 1))).subarray(2), Inflate, 20, { partial: true })).toBeUndefined();
    expect(inflatePrefix(new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff, 0xff]), Inflate, 20, { partial: true })).toBeUndefined();
    // The bound on the length asked for holds with the option.
    expect(() => inflatePrefix(short, Inflate, 65_537, { partial: true })).toThrow(new Error('The start of zlib data was asked for an impossible length.'));
  });

  it('with partial, stops once the bytes are made on data that inflates past 256 MiB', () => {
    const data = new Uint8Array(deflateSync(Buffer.alloc(257 * 1024 * 1024, 7), { level: 9 }));
    counted.bytes = 0;
    expect(inflatePrefix(data, CountingInflate, 768, { partial: true })).toEqual(new Uint8Array(768).fill(7));
    expect(counted.bytes).toBeLessThan(2 * 1024 * 1024);
  }, 30_000);

  it('refuses an impossible length with its fixed sentence', () => {
    const data = new Uint8Array(deflateSync(Buffer.alloc(100)));
    for (const bytes of [0, 65_537, 1.5, Number.NaN, -1]) expect(() => inflatePrefix(data, Inflate, bytes)).toThrow(new Error('The start of zlib data was asked for an impossible length.'));
    expect(inflatePrefix(data, Inflate, 100)).toEqual(new Uint8Array(100));
  });
});

describe('bytes after the end of the deflate data', () => {
  const trailing = (bytes: number) => new Uint8Array(bytes).fill(0x41);
  const timed = <T>(run: () => T): [T, number] => {
    const started = performance.now();
    const value = run();
    return [value, performance.now() - started];
  };

  it('inflateLimited stops at the end: 16 MiB of trailing bytes in under a second, as before for a few', () => {
    const hello = new Uint8Array(deflateSync(Buffer.from('hello'))).subarray(2);
    const [few, quick] = timed(() => inflateLimited(new Uint8Array([...hello, 1, 2, 3]), Inflate, 100));
    expect(few).toEqual(new TextEncoder().encode('hello'));
    expect(quick).toBeLessThan(1000);
    const data = new Uint8Array(hello.length + 16 * 1024 * 1024);
    data.set(hello);
    data.set(trailing(16 * 1024 * 1024), hello.length);
    const [result, took] = timed(() => inflateLimited(data, Inflate, 100));
    expect(result).toEqual(new TextEncoder().encode('hello'));
    expect(took).toBeLessThan(1000);
  });

  it('inflatePrefix stops at the end too: 16 MiB after data too short gives nothing, in under a second', () => {
    const short = new Uint8Array(deflateSync(Buffer.alloc(12, 1)));
    const data = new Uint8Array(short.length + 16 * 1024 * 1024);
    data.set(short);
    data.set(trailing(16 * 1024 * 1024), short.length);
    const [result, took] = timed(() => inflatePrefix(data, Inflate, 20));
    expect(result).toBeUndefined();
    expect(took).toBeLessThan(1000);
    const enough = new Uint8Array(deflateSync(Buffer.alloc(40, 2)));
    const after = new Uint8Array(enough.length + 16 * 1024 * 1024);
    after.set(enough);
    expect(inflatePrefix(after, Inflate, 20)).toEqual(new Uint8Array(20).fill(2));
  });

  it('a stored block of 65,535 bytes holds back its output for less than quietInput', () => {
    const random = Uint8Array.from({ length: 300_000 }, (_, index) => (index * 2654435761) >>> 24);
    const stored = new Uint8Array(deflateSync(random, { level: 0 })).subarray(2);
    expect(inflateLimited(stored, Inflate, 1_000_000)).toEqual(random);
    expect(quietInput).toBe(68_096);
  });

  it('more empty stored blocks in a row than quietInput are refused (safe), fewer are read', () => {
    const empty = [0x00, 0x00, 0x00, 0xff, 0xff];
    const last = new Uint8Array(deflateSync(Buffer.from('end'))).subarray(2);
    const padded = (blocks: number) => Uint8Array.from([...Array.from({ length: blocks }, () => empty).flat(), ...last]);
    expect(inflateLimited(padded(1000), Inflate, 100)).toEqual(new TextEncoder().encode('end'));
    expect(inflateLimited(padded(20_000), Inflate, 100)).toBeUndefined();
  });
});

describe('blocks that make nothing, lined up with the pieces', () => {
  const { raw, whole } = alignedQuietStream();

  it('every reader decodes both parts', () => {
    expect(whole).toBe('0 0 9 9 re f\n1 0 0 rg 0 0 50 50 re f\n');
  });

  it('pushPieces never ends the data at the prefix: the piece after the quiet stretch, pushed as final, is refused', () => {
    let made = 0;
    let ended = false;
    const inflater = new Inflate((chunk, final) => {
      made += chunk.length;
      if (final) ended = true;
    });
    const started = performance.now();
    expect(() => pushPieces(inflater, raw, () => made)).toThrow();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(ended).toBe(false);
  });

  it('inflateLimited gives nothing rather than the prefix', () => {
    expect(inflateLimited(raw, Inflate, 1_000_000)).toBeUndefined();
  });

  it('inflatePrefix gives nothing rather than a short start', () => {
    expect(inflatePrefix(Uint8Array.from([0x78, 0x9c, ...raw]), Inflate, 20)).toBeUndefined();
  });

  it('at the end of the input, the last piece is final as before: a quiet stretch reaching the end is read', () => {
    const hello = new Uint8Array(deflateSync(Buffer.from('hello'))).subarray(2);
    const data = new Uint8Array(hello.length + quietInput + 100);
    data.set(hello);
    expect(inflateLimited(data, Inflate, 100)).toEqual(new TextEncoder().encode('hello'));
  });
});

describe('inflating what can still be read (Repair PDF)', () => {
  // Varied enough that the deflate data spans many pieces, so output comes out before the end.
  const text = new TextEncoder().encode(Array.from({ length: 6000 }, (_, at) => `${(at * 7919) % 1000} ${(at * 104_729) % 997} m (${at}) Tj\n`).join(''));
  const raw = new Uint8Array(deflateSync(text, { level: 9 })).subarray(2);
  const nothing = () => {};

  it('gives the whole stream when it is whole', () => {
    const read = inflateReadable(raw, Inflate, 1 << 20, nothing);
    expect(read).toEqual({ kind: 'whole', data: text });
  });

  it('keeps what came out before the data was cut off', () => {
    const read = inflateReadable(raw.subarray(0, Math.floor(raw.length / 2)), Inflate, 1 << 20, nothing);
    expect(read.kind).toBe('cut');
    if (read.kind !== 'cut') return;
    expect(read.data.length).toBeGreaterThan(0);
    expect(read.data.length).toBeLessThan(text.length);
    expect(read.data).toEqual(text.subarray(0, read.data.length));
  });

  it('keeps what came out before bytes changed part way through', () => {
    // Several deflate blocks, so the first ones come out before the damage.
    const blocks = new Uint8Array(deflateSync(Buffer.from(Uint8Array.from({ length: 400_000 }, (_, at) => (at * 7919) % 251)), { level: 1 })).subarray(2);
    const corrupted = blocks.slice();
    for (let at = Math.floor(corrupted.length * 0.6); at < Math.floor(corrupted.length * 0.6) + 64; at++) corrupted[at] = 0xff;
    const read = inflateReadable(corrupted, Inflate, 1 << 20, nothing);
    const whole = inflateSync(Buffer.concat([Buffer.from([0x78, 0x01]), Buffer.from(blocks)]));
    expect(read.kind).not.toBe('too-large');
    if (read.kind === 'too-large') return;
    // What came out before the damage is the stream's own start; a little after it may be garbage before the error.
    const sure = Math.floor(whole.length * 0.4);
    expect(read.data.length).toBeGreaterThan(sure);
    expect(Buffer.from(read.data.subarray(0, sure)).equals(whole.subarray(0, sure))).toBe(true);
  });

  it('gives nothing, cut, for data that is not deflate at all', () => {
    expect(inflateReadable(new Uint8Array([0xff, 0xff, 0xff, 0xff]), Inflate, 100, nothing)).toEqual({ kind: 'cut', data: new Uint8Array(0) });
  });

  it('ignores bytes after the end of the stream, as inflateLimited does', () => {
    const padded = new Uint8Array(raw.length + 100_000);
    padded.set(raw);
    expect(inflateReadable(padded, Inflate, 1 << 20, nothing)).toEqual({ kind: 'whole', data: text });
  });

  it('stops at the limit and keeps nothing', () => {
    const bomb = new Uint8Array(deflateSync(Buffer.alloc(80 * 1024 * 1024), { level: 9 })).subarray(2);
    let largest = 0;
    class Counting extends Inflate {
      constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
        super((chunk, final) => {
          largest = Math.max(largest, chunk.length);
          ondata(chunk, final);
        });
      }
    }
    expect(inflateReadable(bomb, Counting, 64 * 1024 * 1024, nothing)).toEqual({ kind: 'too-large' });
    expect(largest).toBeLessThan(2 * 1024 * 1024);
  });

  it('passes every byte made to the budget first, and stops with its error', () => {
    let spent = 0;
    const read = inflateReadable(raw, Inflate, 1 << 20, (bytes) => (spent += bytes));
    expect(read.kind).toBe('whole');
    expect(spent).toBe(text.length);
    class Over extends Error {}
    expect(() =>
      inflateReadable(raw, Inflate, 1 << 20, (bytes) => {
        spent += bytes;
        if (spent > text.length + 1000) throw new Over();
      }),
    ).toThrow(Over);
  });
});

describe('the rolling Adler-32 (add-extract-images, for the PNG writer)', () => {
  it('gives Node zlib’s Adler-32 for any split of the input, and 1 for none', async () => {
    // Node's zlib has no Adler-32 of its own to call; the last four bytes of its zlib data are that checksum.
    const nodeAdler = (bytes: Uint8Array) => {
      const framed = deflateSync(bytes, { level: 1 });
      return framed.readUInt32BE(framed.length - 4);
    };
    const { Adler32 } = await import('../../src/engines/zlib');
    expect(new Adler32().value()).toBe(1);
    let seed = 7;
    const data = new Uint8Array(200_000).map(() => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 0xff);
    data.fill(0xff, 50_000, 70_000);
    const expected = nodeAdler(data);
    for (const pieces of [[data.length], [1, 5551, 5552, 5553], [0, 3, 0, 65_536, 100_000], Array.from({ length: 400 }, () => 500)]) {
      const sum = new Adler32();
      let at = 0;
      for (const size of pieces) {
        sum.update(data.subarray(at, at + size));
        at += size;
      }
      sum.update(data.subarray(at));
      expect(sum.value(), JSON.stringify(pieces.slice(0, 4))).toBe(expected);
    }
    // All 0xFF bytes, the case where the running sums grow fastest before each reduction.
    const ones = new Uint8Array(1_000_000).fill(0xff);
    const sum = new Adler32();
    sum.update(ones.subarray(0, 333_333));
    sum.update(ones.subarray(333_333));
    expect(sum.value()).toBe(nodeAdler(ones));
  });
});

// ---------------------------------------------------------------------------
// The shared streaming writer (fix-zlib-writer, design decisions 2, 3 and 6).

/**
 * Data two-valued (0 or 255) from its first byte, the shape fflate 0.8.3's streaming Deflate writes refused, in runs of
 * `run` bytes for the first `shaped` bytes, then zeros to `length`. Runs keep level 9 affordable over many seeds while
 * still faulting most of the time (runs of 8 at level 9: 74 of 100 refused before the fix); every fault lies in the
 * first 32 KiB, so the zeros after only make the stream long enough to cross the writer's tries.
 */
function faultShaped(seed: number, length: number, run: number, shaped = 40_000): Uint8Array {
  let state = seed >>> 0 || 1;
  const out = new Uint8Array(length);
  let value = 0;
  for (let index = 0; index < Math.min(length, shaped); index++) {
    if (index % run === 0) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      value = state & 0x10000 ? 255 : 0;
    }
    out[index] = value;
  }
  return out;
}

/** Bytes 1 to 255 by a seeded walk: photo-like data with no zero byte. */
function noZero(seed: number, length: number): Uint8Array {
  let state = seed >>> 0 || 1;
  let value = 128;
  const out = new Uint8Array(length);
  for (let index = 0; index < length; index++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    value = Math.max(1, Math.min(255, value + ((state >>> 16) % 9) - 4));
    out[index] = value;
  }
  return out;
}

const { Deflate: RealDeflate, Inflate: RealInflate } = { Deflate, Inflate };
// Level 9 is gone from the writer (bound-fflate-packing, design decision 5): no engine can pack at it, so its trials
// went with it.
const levels = [1, 6] as const;
/** Each level's run, chosen so many seeds fault before the fix (design "Measured fault rates"). */
const runFor = { 1: 4, 6: 1 } as const;

/** What reaches the writer for `level`: no grant for level 1, a deflate grant of ample bytes for level 6 (bound-fflate-packing). */
function grantFor(level: DeflateLevel): PackGrant | undefined {
  return level === 6 ? new PackAllowance(2 ** 40).deflateGrant(2 ** 42) : undefined;
}

/** Writes `data` through the writer in pushes of `size` bytes (the whole at once for `Infinity`). */
function written(data: Uint8Array, level: DeflateLevel, size: number, fflate: { Inflate: InflateClass; Deflate: DeflateClass } = { Inflate, Deflate }) {
  const pieces: Uint8Array[] = [];
  const writer = new ZlibWriter(fflate, grantFor(level), (piece) => pieces.push(piece));
  expect(writer.packedAt).toBe(level);
  if (size === Infinity || data.length === 0) writer.push(data, true);
  else for (let at = 0; at < data.length; at += size) writer.push(data.subarray(at, at + size), at + size >= data.length);
  return { out: new Uint8Array(Buffer.concat(pieces)), pieces, writer };
}

/** fflate's own output for the same pushes, framed with the header and Adler-32 the writer adds. */
function fflateOwn(data: Uint8Array, level: DeflateLevel, size: number): Uint8Array {
  if (size === Infinity) return fflateZlib(data, level, Deflate);
  const whole = fflateZlib(data, level, Deflate);
  const parts: Uint8Array[] = [whole.subarray(0, 2)];
  const deflater = new Deflate({ level }, (chunk) => parts.push(chunk));
  for (let at = 0; at < data.length; at += size) deflater.push(data.subarray(at, at + size), at + size >= data.length);
  parts.push(whole.subarray(whole.length - 4));
  return new Uint8Array(Buffer.concat(parts));
}

/** fflate's classes, each counting what it is given and makes, per instance, in the order made. */
function counting() {
  const deflaters: { given: number; made: number; givenAtFirstMade: number }[] = [];
  const inflaters: { made: number }[] = [];
  class CountingDeflate {
    private readonly inner: InstanceType<typeof RealDeflate>;
    private readonly count = { given: 0, made: 0, givenAtFirstMade: -1 };
    constructor(options: { level: DeflateLevel; dictionary?: Uint8Array }, ondata: (chunk: Uint8Array, final: boolean) => void) {
      deflaters.push(this.count);
      this.inner = new RealDeflate(options, (chunk, final) => {
        if (this.count.givenAtFirstMade < 0) this.count.givenAtFirstMade = this.count.given;
        this.count.made += chunk.length;
        ondata(chunk, final);
      });
    }
    push(chunk: Uint8Array, final?: boolean) {
      this.count.given += chunk.length;
      this.inner.push(chunk, final);
    }
  }
  class CountingInflate {
    private readonly inner: InstanceType<typeof RealInflate>;
    constructor(ondata: (chunk: Uint8Array, final: boolean) => void) {
      const count = { made: 0 };
      inflaters.push(count);
      this.inner = new RealInflate((chunk, final) => {
        count.made += chunk.length;
        ondata(chunk, final);
      });
    }
    push(chunk: Uint8Array, final?: boolean) {
      this.inner.push(chunk, final);
    }
  }
  return { fflate: { Inflate: CountingInflate as InflateClass, Deflate: CountingDeflate as DeflateClass }, deflaters, inflaters };
}

/** The first deflate block of a zlib stream, when it is a stored block: whether it is the last, and its length. */
function storedHead(stream: Uint8Array): { last: boolean; length: number } | undefined {
  if ((stream[2]! & 0x06) !== 0) return undefined;
  const length = stream[3]! | (stream[4]! << 8);
  expect(length ^ 0xffff).toBe(stream[5]! | (stream[6]! << 8));
  return { last: (stream[2]! & 1) === 1, length };
}

describe('the shared streaming writer', () => {
  // The trials the version pin names: 300 seeds, levels 1 and 6 (9 until bound-fflate-packing), nine push sizes.
  const pushSizes = [1, 1_000, 8_193, 32_768, 65_536, 70_000, 163_841, 1024 * 1024, Infinity];
  for (const level of levels) {
    it(`writes 300 seeds of two-valued data at level ${level} that a strict reader reads, for every push size`, { timeout: 300_000 }, () => {
      const refused: string[] = [];
      let fellBack = 0;
      for (const size of pushSizes) {
        // Long enough to cross the push size twice (and the 64 KiB try), shortest for single-byte pushes.
        const length = size === 1 ? 40_000 : size === Infinity ? 200_000 : Math.max(70_000, 2 * size + 1);
        for (let seed = 1; seed <= 300; seed++) {
          const data = faultShaped(seed, length, runFor[level], size === 1 ? 33_000 : 40_000);
          const { out, writer } = written(data, level, size);
          if (writer.fellBack) fellBack++;
          try {
            if (Buffer.compare(inflateSync(out), Buffer.from(data)) !== 0) refused.push(`push ${size}, seed ${seed}: different data`);
          } catch (caught) {
            refused.push(`push ${size}, seed ${seed}: ${(caught as Error).message}`);
          }
        }
      }
      expect(refused, refused.slice(0, 10).join('\n')).toEqual([]);
      // The trials did reach the fault: many streams fell back.
      expect(fellBack).toBeGreaterThan(level === 1 ? 50 : 500);
    });
  }

  it('never falls back on data two-valued only after its first 40,000 bytes', { timeout: 120_000 }, () => {
    for (const level of levels) {
      for (let seed = 1; seed <= 100; seed++) {
        const data = new Uint8Array(120_000);
        data.set(noZero(seed, 40_000));
        data.set(faultShaped(seed, 80_000, runFor[level]), 40_000);
        for (const size of [1_000, Infinity]) {
          const { out, writer } = written(data, level, size);
          expect(writer.fellBack, `level ${level}, seed ${seed}, push ${size}`).toBe(false);
          expect(new Uint8Array(inflateSync(out))).toEqual(data);
        }
      }
    }
  });

  it('gives fflate’s own output, header and Adler-32 added, when fflate did not fault and the first push is at most 64 KiB', { timeout: 120_000 }, () => {
    let same = 0;
    for (const level of levels) {
      for (let seed = 1; seed <= 50; seed++) {
        for (const data of [faultShaped(seed, 60_000, runFor[level]), noZero(seed, 65_536), faultShaped(seed, 20_000, 2)]) {
          const own = fflateZlib(data, level, Deflate);
          let readable = true;
          try {
            inflateSync(own);
          } catch {
            readable = false;
          }
          const { out, writer } = written(data, level, Infinity);
          expect(writer.fellBack).toBe(!readable);
          if (readable) {
            expect(Buffer.from(out).equals(Buffer.from(own)), `level ${level}, seed ${seed}`).toBe(true);
            same++;
          }
        }
      }
    }
    expect(same).toBeGreaterThan(200);
  });

  it('gives a full 32 KiB stored block when the fault is found before 32 KiB came', { timeout: 30_000 }, () => {
    let found = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const data = faultShaped(seed, 100_000, 1);
      const pieces: Uint8Array[] = [];
      const writer = new ZlibWriter({ Inflate, Deflate }, grantFor(6), (piece) => pieces.push(piece));
      let at = 0;
      let foundAt = -1;
      for (; at < data.length; at += 1_000) {
        writer.push(data.subarray(at, at + 1_000), at + 1_000 >= data.length);
        if (writer.fellBack && foundAt < 0) foundAt = at + 1_000;
      }
      if (foundAt < 0 || foundAt >= windowBytes) continue;
      found++;
      const out = new Uint8Array(Buffer.concat(pieces));
      expect(storedHead(out)).toEqual({ last: false, length: windowBytes });
      expect(Buffer.from(out.subarray(7, 7 + windowBytes)).equals(Buffer.from(data.subarray(0, windowBytes)))).toBe(true);
      expect(new Uint8Array(inflateSync(out))).toEqual(data);
    }
    expect(found).toBeGreaterThan(5);
  });

  it('never makes a checker for data with no zero byte in its first 32 KiB, and gives fflate’s own output', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 10; seed++) {
      for (const level of levels) {
        // Zeros after the window do not matter (design decision 2).
        const data = new Uint8Array(200_000);
        data.set(noZero(seed, windowBytes));
        data.set(faultShaped(seed, 200_000 - windowBytes, runFor[level]), windowBytes);
        for (const size of [1_000, 32_768, Infinity]) {
          const { fflate, inflaters } = counting();
          const { out, writer } = written(data, level, size, fflate);
          expect(inflaters).toHaveLength(0);
          expect(writer.fellBack).toBe(false);
          expect(Buffer.from(out).equals(Buffer.from(fflateOwn(data, level, size))), `level ${level}, seed ${seed}, push ${size}`).toBe(true);
          expect(new Uint8Array(inflateSync(out))).toEqual(data);
        }
      }
    }
  });

  it('gives fflate at most 64 KiB in all before the check closes, on 1 KiB then 4 MiB of data with zeros', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 3; seed++) {
      const data = new Uint8Array(1024 + 4 * 1024 * 1024);
      data.set(noZero(seed, data.length));
      for (let index = 500; index < data.length; index += 997) data[index] = 0;
      const { fflate, deflaters, inflaters } = counting();
      const pieces: Uint8Array[] = [];
      let givenAtFirstPiece = -1;
      const writer = new ZlibWriter(fflate, grantFor(6), (piece) => {
        if (givenAtFirstPiece < 0) givenAtFirstPiece = deflaters[0]!.given;
        pieces.push(piece);
      });
      writer.push(data.subarray(0, 1024));
      expect(pieces).toHaveLength(0);
      writer.push(data.subarray(1024), true);
      expect(writer.fellBack).toBe(false);
      expect(givenAtFirstPiece).toBeGreaterThan(0);
      expect(givenAtFirstPiece).toBeLessThanOrEqual(64 * 1024);
      // The checker inflated no more than what fflate made from those 64 KiB.
      expect(inflaters).toHaveLength(1);
      expect(inflaters[0]!.made).toBeLessThanOrEqual(64 * 1024);
      expect(new Uint8Array(inflateSync(Buffer.concat(pieces)))).toEqual(data);
    }
  });

  it('hands nothing on before the check is confirmed', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const data = faultShaped(seed, 100_000, 1);
      let given = 0;
      const pieces: Uint8Array[] = [];
      const writer = new ZlibWriter({ Inflate, Deflate }, grantFor(6), (piece) => pieces.push(piece));
      for (let at = 0; at < data.length; at += 1_000) {
        writer.push(data.subarray(at, at + 1_000), at + 1_000 >= data.length);
        given += Math.min(1_000, data.length - at);
        // While the window is not complete, the check cannot close.
        if (given < windowBytes) expect(pieces).toHaveLength(0);
      }
      expect(new Uint8Array(inflateSync(Buffer.concat(pieces)))).toEqual(data);
    }
  });

  it('copies a push it is still holding, so a caller may reuse its buffer after each push', { timeout: 60_000 }, () => {
    // A caller (the band writer, the PNG writer) may fill one buffer again after each push. Pushes the writer holds for a
    // possible write-again must be its own copies, or a fallback writes the later bytes in their place.
    let fellBack = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const data = faultShaped(seed, 100_000, runFor[6]);
      const buffer = new Uint8Array(1_000);
      const pieces: Uint8Array[] = [];
      const writer = new ZlibWriter({ Inflate, Deflate }, grantFor(6), (piece) => pieces.push(piece));
      for (let at = 0; at < data.length; at += buffer.length) {
        const part = data.subarray(at, at + buffer.length);
        buffer.set(part);
        writer.push(buffer.subarray(0, part.length), at + buffer.length >= data.length);
        buffer.fill(7);
      }
      if (writer.fellBack) fellBack++;
      expect(new Uint8Array(inflateSync(Buffer.concat(pieces))), `seed ${seed}`).toEqual(data);
    }
    // The held pushes were used: 21 of these 40 streams fell back when measured, and without the copy all 21 read wrong.
    expect(fellBack).toBeGreaterThan(5);
  });

  it('writes a known size of at most 32 KiB as one stored block, and refuses data that does not match the size', () => {
    for (const length of [0, 1, 1_000, windowBytes]) {
      const data = faultShaped(3, length, 1);
      const pieces: Uint8Array[] = [];
      const { fflate, deflaters } = counting();
      const writer = new ZlibWriter(fflate, undefined, (piece) => pieces.push(piece), { size: length });
      for (let at = 0; at < length; at += 700) writer.push(data.subarray(at, at + 700), at + 700 >= length);
      if (length === 0) writer.finish();
      const out = new Uint8Array(Buffer.concat(pieces));
      expect([out[0], out[1]]).toEqual([0x78, 0x01]);
      expect(storedHead(out)).toEqual({ last: true, length });
      expect(out.length).toBe(2 + 5 + length + 4);
      expect(deflaters).toHaveLength(0);
      expect(new Uint8Array(inflateSync(out))).toEqual(data);
    }
    const wrong = 'A zlib stream was not the length it was given.';
    for (const size of [100, 100_000]) {
      const past = new ZlibWriter({ Inflate, Deflate }, undefined, () => {}, { size });
      expect(() => past.push(new Uint8Array(size + 1))).toThrow(new Error(wrong));
      const short = new ZlibWriter({ Inflate, Deflate }, undefined, () => {}, { size });
      short.push(new Uint8Array(size - 1));
      expect(() => short.finish()).toThrow(new Error(wrong));
      const exact = new ZlibWriter({ Inflate, Deflate }, undefined, () => {}, { size });
      exact.push(new Uint8Array(size), true);
    }
  });

  it('writes empty data as fflate does, and refuses a push after the end with its fixed sentence', () => {
    for (const level of levels) {
      const { out } = written(new Uint8Array(0), level, Infinity);
      expect(Buffer.from(out).equals(Buffer.from(fflateZlib(new Uint8Array(0), level, Deflate)))).toBe(true);
      expect(inflateSync(out).length).toBe(0);
    }
    const writer = new ZlibWriter({ Inflate, Deflate }, grantFor(6), () => {});
    writer.push(new Uint8Array(10), true);
    expect(() => writer.push(new Uint8Array(1))).toThrow(new Error('A zlib stream was given more data after its end.'));
    expect(() => writer.finish()).toThrow(new Error('A zlib stream was given more data after its end.'));
  });

  describe('the zero rule (design decision 2)', () => {
    it('writes a stream with no zero byte in its first 32 KiB unchecked, holding nothing once the window is full', () => {
      for (const level of levels) {
        const data = new Uint8Array(150_000);
        data.set(noZero(7, data.length));
        const { fflate, deflaters, inflaters } = counting();
        let handed = 0;
        const writer = new ZlibWriter(fflate, grantFor(level), (piece) => (handed += piece.length));
        for (let at = 0; at < data.length; at += 4_096) {
          writer.push(data.subarray(at, at + 4_096), at + 4_096 >= data.length);
          // Once 32 KiB have come, everything fflate made has been handed on (with the 2-byte header).
          if (at + 4_096 >= windowBytes && at + 4_096 < data.length) expect(handed).toBe(deflaters[0]!.made + (deflaters[0]!.made ? 2 : 0));
        }
        expect(inflaters).toHaveLength(0);
        expect(writer.fellBack).toBe(false);
      }
    });

    it('opens the check when a zero first arrives in a later small push, and still falls back on a fault there', { timeout: 60_000 }, () => {
      // A first push of 100 bytes of 255 (no zero), then two-valued data in pushes of 1,000: before the fix fflate wrote
      // about 1 in 3 of these refused at level 6 (18 of 60 measured), with no zero byte in its first push.
      let fellBack = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const data = new Uint8Array(60_000);
        data.fill(255, 0, 100);
        data.set(faultShaped(seed, 59_900, 1), 100);
        const { fflate, inflaters } = counting();
        const pieces: Uint8Array[] = [];
        const writer = new ZlibWriter(fflate, grantFor(6), (piece) => pieces.push(piece));
        writer.push(data.subarray(0, 100));
        expect(inflaters).toHaveLength(0);
        for (let at = 100; at < data.length; at += 1_000) writer.push(data.subarray(at, at + 1_000), at + 1_000 >= data.length);
        expect(inflaters.length).toBeGreaterThan(0);
        if (writer.fellBack) fellBack++;
        expect(new Uint8Array(inflateSync(Buffer.concat(pieces)))).toEqual(data);
      }
      expect(fellBack).toBeGreaterThan(5);
    });

    it('checks data whose only zero bytes sit near byte 32,766, and it reads strictly', () => {
      for (const level of levels) {
        for (const zeros of [[32_766], [32_765, 32_766], [32_767]]) {
          const data = noZero(11, 100_000);
          for (const at of zeros) data[at] = 0;
          const { fflate, inflaters } = counting();
          const { out } = written(data, level, 8_192, fflate);
          expect(inflaters).toHaveLength(1);
          expect(new Uint8Array(inflateSync(out))).toEqual(data);
        }
      }
    });
  });

  it('holds no switch that turns the check off: no environment read and no shared meter', () => {
    const source = readFileSync(join(__dirname, '../../src/engines/zlib.ts'), 'utf8');
    // Member access on process (process.env, process.argv…) or any use of globalThis; the word "process" in prose is fine.
    expect(source).not.toMatch(/\bprocess\s*(\?\.|\.|\[)|\bglobalThis\b/);
  });

  it('is pinned to fflate 0.8.3, whose streaming Deflate the writer was measured on', () => {
    const version = (JSON.parse(readFileSync(createRequire(import.meta.url).resolve('fflate/package.json'), 'utf8')) as { version: string }).version;
    expect(
      version,
      'fflate changed. Before changing this pin, re-read fix-zlib-writer design decision 2: the writer checks only data with a zero byte ' +
        'in its first 32 KiB, because fflate 0.8.3\'s dflt accepts a match only when nl > l with l >= 2, nl counted from the match\'s first byte, ' +
        'so a match reaching before the data starts on a zero byte. Confirm that reading in the new esm/index.mjs, then run the trials in ' +
        '"the shared streaming writer" (300 seeds at levels 1 and 6 for every push size) and the strict checks in zlib-callers*.test.ts.',
    ).toBe('0.8.3');
  });
});

describe('the writer under grants (bound-fflate-packing, design decisions 1 and 3)', () => {
  const data = Uint8Array.from({ length: 100_000 }, (_, index) => (index * 7) & 0xff);
  const levelOf = (grant: PackGrant | undefined) => new ZlibWriter({ Inflate, Deflate }, grant, () => {}).packedAt;

  it('packs at level 1 with no grant, and at level 6 under a deflate grant with a use left', () => {
    expect(levelOf(undefined)).toBe(1);
    expect(levelOf(new PackAllowance(0).deflateGrant(1))).toBe(6);
  });

  it('takes one use a writer, so a grant of n uses buys n writers at level 6 and no more', () => {
    const grant = new PackAllowance(0).deflateGrant(3 * data.length, 2)!;
    for (const expected of [6, 6, 1, 1]) {
      const pieces: Uint8Array[] = [];
      const writer = new ZlibWriter({ Inflate, Deflate }, grant, (piece) => pieces.push(piece));
      expect(writer.packedAt).toBe(expected);
      writer.push(data, true);
      expect([pieces[0]![0], pieces[0]![1]]).toEqual([0x78, expected === 6 ? 0x9c : 0x01]);
      expect(new Uint8Array(inflateSync(Buffer.concat(pieces)))).toEqual(data);
    }
  });

  it('refuses a single-use grant, made for qpdf: level 1, and the grant is left for qpdf', async () => {
    const { spendGrant } = await import('../../src/engines/pack');
    const single = new PackAllowance(0).grant(data.length)!;
    expect(levelOf(single)).toBe(1);
    expect(spendGrant(single)).toBe(true);
  });

  it('throws its fixed sentence on a push past the grant’s bytes, at level 6 only', () => {
    const writer = new ZlibWriter({ Inflate, Deflate }, new PackAllowance(0).deflateGrant(1_000), () => {});
    writer.push(data.subarray(0, 600));
    expect(() => writer.push(data.subarray(600, 1_001))).toThrow(new Error(pastGrant));
    // Exactly the grant's bytes, over two writers of one grant, is fine.
    const grant = new PackAllowance(0).deflateGrant(1_000, 2)!;
    new ZlibWriter({ Inflate, Deflate }, grant, () => {}).push(data.subarray(0, 400), true);
    new ZlibWriter({ Inflate, Deflate }, grant, () => {}).push(data.subarray(0, 600), true);
    const past = new ZlibWriter({ Inflate, Deflate }, new PackAllowance(0).deflateGrant(10, 1), () => {});
    expect(() => past.push(data.subarray(0, 11), true)).toThrow(new Error(pastGrant));
  });

  it('writes a known size of at most 32 KiB as one stored block under a grant too, with level 6’s header', () => {
    const pieces: Uint8Array[] = [];
    const writer = new ZlibWriter({ Inflate, Deflate }, new PackAllowance(0).deflateGrant(1_000), (piece) => pieces.push(piece), { size: 1_000 });
    writer.push(data.subarray(0, 1_000), true);
    const out = new Uint8Array(Buffer.concat(pieces));
    expect([out[0], out[1]]).toEqual([0x78, 0x9c]);
    expect(storedHead(out)).toEqual({ last: true, length: 1_000 });
    expect(new Uint8Array(inflateSync(out))).toEqual(data.subarray(0, 1_000));
  });
});

describe('one writer (spec scenario "One writer")', () => {
  /** Every .ts file under src/engines/, its comments removed. */
  function engineSources(): { path: string; code: string }[] {
    const root = join(__dirname, '../../src/engines');
    return (readdirSync(root, { recursive: true }) as string[])
      .filter((name) => name.endsWith('.ts'))
      .map((name) => ({
        path: name.split('\\').join('/'),
        code: readFileSync(join(root, name), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(^|[^:'"`])\/\/.*$/gm, '$1'),
      }));
  }
  /** Repair PDF's constant empty Flate stream: a zlib header, an empty final block and the Adler-32 of nothing. */
  const repairEmpty = 'Uint8Array.of(0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01)';

  it('only zlib.ts makes fflate’s Deflate, or writes a zlib header or an Adler-32 after deflated data', () => {
    const problems: string[] = [];
    for (const { path, code } of engineSources()) {
      if (path === 'zlib.ts') continue;
      // fflate's classes are passed on whole, as the object `need` gives; no engine names Deflate.
      const deflate = code.match(/\bDeflate\b/g);
      if (deflate) problems.push(`${path}: uses fflate's Deflate`);
      const rest = path === 'tools/repair-pdf.ts' ? code.replace(repairEmpty, '') : code;
      if (/\b0x78\b/.test(rest)) problems.push(`${path}: writes a zlib header`);
      // small-inflate.ts counts an Adler-32 only for the opening count, to prove where a packed object stream ended
      // (bound-object-streams, security S-1, Build decisions 48 and 51); it writes no Flate data, as checked below.
      if (/\b65521\b/.test(rest) && path !== 'small-inflate.ts') problems.push(`${path}: counts an Adler-32`);
      if (/new\s+Adler32\b/.test(rest) && path !== 'png.ts' && path !== 'png-image.ts') problems.push(`${path}: counts an Adler-32`);
    }
    expect(problems).toEqual([]);
    // png.ts keeps its Adler32 only to check data already stored (storedPng), never to write after deflated data.
    const png = engineSources().find(({ path }) => path === 'png.ts')!.code;
    expect(png.match(/new\s+Adler32\b/g)).toHaveLength(1);
    expect(png).toMatch(/new ZlibWriter\(fflate, undefined,/);
    // png-image.ts keeps its Adler32 only to check a PNG's own stored stream before passing it through (bound-png-embedding
    // decision 2); its only packing is zlibDeflate.
    const step = engineSources().find(({ path }) => path === 'png-image.ts')!.code;
    expect(step.match(/new\s+Adler32\b/g)).toHaveLength(1);
    expect(step).not.toMatch(/\bZlibWriter\b|\.value\(\)\s*>>>?/);
    // small-inflate.ts: one Adler-32 for the opening count, compared with the bytes after a stream's end, never written
    // after data; neither it nor opening.ts packs anything.
    const small = engineSources().find(({ path }) => path === 'small-inflate.ts')!.code;
    expect(small.match(/\b65521\b/g)).toHaveLength(2);
    for (const path of ['small-inflate.ts', 'opening.ts']) {
      expect(engineSources().find((each) => each.path === path)!.code).not.toMatch(/\bZlibWriter\b|\bzlibDeflate\b|\bfflate\b|\bdeflate/i);
    }
  });

  it('is the way every tool that writes Flate data writes it', () => {
    const sources = new Map(engineSources().map(({ path, code }) => [path, code]));
    // Compress PDF, Compress to a target size: shrink.ts's encodeLossless; Grayscale PDF and WebP and TIFF to PDF:
    // zlibDeflate or the band writer; Extract images: the PNG writer.
    expect(sources.get('shrink.ts')).toMatch(/return zlibDeflate\(/);
    expect(sources.get('tools/grayscale-pdf.ts')).toMatch(/zlibDeflate\(result\.data, fflate, allowance\.deflateGrant\(result\.data\.length\)\)/);
    expect(sources.get('tools/webp-tiff-to-pdf.ts')).toMatch(/new ZlibWriter\(fflate, undefined,/);
    expect(sources.get('tools/extract-images.ts')).toMatch(/faxPng\(raw, planned, fflate, room\)/);
    expect(sources.get('zlib.ts')).toMatch(/export function zlibDeflate\(data: Uint8Array, fflate: Fflate, grant\?: PackGrant\): Uint8Array \{\n\s+const parts: Uint8Array\[\] = \[\];\n\s+const writer = new ZlibWriter\(fflate, grant,/);
  });
});
