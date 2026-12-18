// The re-pack count's rules (bound-stream-unpacking, tasks 1.3 and 1.4): largest first, the call cap, the decompressor
// failure rule, and the counters against qpdf. The readings are tested in repack-reading.test.ts.

import { constants, deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { finished } from '../../src/engines/qpdf';
import { countOver, countStream, LzwCount, metadataBudget, repackBudget, repackStreamCharge, textDecoder, type Counted, type Step } from '../../src/engines/repack';
import type { InflateStart } from '../../src/engines/types';
import { nodeInflate } from './listing-estimate-helpers';
import { makeQpdf } from './page-tree-helpers';
import { ascii85, hex, lzwCodes, lzwZeroCodes, shapeFile } from './repack-helpers';

const start: InflateStart = nodeInflate;

describe('task 1.3: the count\'s rules', () => {
  const flateStep: Step = { kind: 'flate', predicted: false };
  const options = (read: (ids: string[]) => Map<string, Uint8Array>, budget: number, trusted = true) => ({ budget, metadataBudget: budget, trusted, read, start: async () => start });

  test('largest first: the count stops once it passes, or once the rest is known to fit', async () => {
    const big = deflateSync(Buffer.alloc(4 * 1024 * 1024));
    const small = deflateSync(Buffer.alloc(1000));
    const streams: Counted[] = [
      { id: '2 0 R', steps: [flateStep], length: small.length, metadata: false },
      { id: '1 0 R', steps: [flateStep], length: big.length, metadata: false },
      ...Array.from({ length: 3000 }, (_, index) => ({ id: `${index + 10} 0 R`, steps: [flateStep], length: small.length, metadata: false })),
    ];
    const asked: string[][] = [];
    const read = (ids: string[]) => {
      asked.push(ids);
      return new Map(ids.map((id) => [id, id === '1 0 R' ? big : small]));
    };
    // Past: the large stream alone passes, so only the first call is made, and it holds the large stream first.
    expect(await countOver(streams, options(read, 2 * 1024 * 1024))).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]![0]).toBe('1 0 R');
    // Fits: the large stream counted at 4 MiB, the rest's bounds (about 3,001 × (small × 1,032 + 4 KiB)) fit after it.
    asked.length = 0;
    expect(await countOver(streams, options(read, 4 * 1024 * 1024 + 3001 * (small.length * 1032 + repackStreamCharge) + repackStreamCharge))).toBe(false);
    expect(asked).toHaveLength(1);
  });

  test('a stream qpdf does not give counts its bound after a clean listing, and as past after any other (stage 2) or with no length', async () => {
    const none = () => new Map<string, Uint8Array>();
    expect(await countOver([{ id: '1 0 R', steps: [flateStep], length: 10, metadata: false }], options(none, 1, false))).toBe(true);
    expect(await countOver([{ id: '1 0 R', steps: [flateStep], length: undefined, metadata: false }], options(none, 1e15, false))).toBe(true);
    // Two streams whose bounds pass the budget: one given (50 KB of zeros, its bound 1,032 times its packed length),
    // one not (its bound 10 × 1,032 + 4 KiB). After a clean listing the one not given counts its bound, and the two fit.
    const given = deflateSync(Buffer.alloc(50_000), { level: 9 });
    const two: Counted[] = [
      { id: '1 0 R', steps: [flateStep], length: given.length, metadata: false },
      { id: '2 0 R', steps: [flateStep], length: 10, metadata: false },
    ];
    const one = () => new Map([['1 0 R', new Uint8Array(given)]]);
    const budget = 50_000 + 10 * 1032 + 2 * repackStreamCharge;
    expect(given.length * 1032 + 10 * 1032 + 2 * repackStreamCharge).toBeGreaterThan(budget);
    expect(await countOver(two, options(one, budget, true))).toBe(false);
    // After a listing that was not clean, a stated length may not be the one qpdf read: a stream not given is past
    // (security should-fix 4, task 7.2).
    expect(await countOver(two, options(one, budget, false))).toBe(true);
  });

  /** What qpdf's own unpacking gives for a stream of `dict` and `data` (`--filtered-stream-data`), and whether it ended cleanly. */
  async function qpdfUnpacked(dict: string, data: Uint8Array): Promise<{ length: number; clean: boolean }> {
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', shapeFile(dict, Buffer.from(data)));
    const shown = qpdf.call(['--show-object=4', '--filtered-stream-data', '/in.pdf']);
    // qpdf's output is caught line by line, each line given back with a line break after it.
    return { length: Math.max(0, shown.out.length - 1), clean: finished(shown.code) };
  }

  // Each case: what the first zlib member unpacks to, the member as stored, and what follows it (the junk the
  // decompressor may still be given). The noise case (printable, as qpdfUnpacked reads) barely packs, so a bound from the whole data's length
  // says little there; the bound from the junk's length does (stage 2, code review 3).
  const letters = Buffer.from('A'.repeat(100_000));
  let seed = 7;
  const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) >> 16;
  const noise = Buffer.from(Array.from({ length: 200_000 }, () => (next() % 94) + 33));
  test.each([
    ['trailing junk', letters, deflateSync(letters), Buffer.from('junk junk')],
    ['concatenated members', letters, deflateSync(letters), deflateSync(Buffer.from('B'.repeat(50_000)))],
    ['a missing checksum', letters, deflateSync(letters).subarray(0, -4), Buffer.alloc(0)],
    ['noise, then trailing junk', noise, deflateSync(noise), Buffer.from('junk junk')],
  ])('the decompressor failure rule: %s', async (_name, plain, first, junk) => {
    const data = Buffer.concat([first, junk]);
    const counted = await countStream(new Uint8Array(data), [flateStep], Number.POSITIVE_INFINITY, start);
    const qpdf = await qpdfUnpacked('/Filter [/FlateDecode]', data);
    expect(qpdf.length).toBe(plain.length);
    expect(counted.out).toBeGreaterThanOrEqual(qpdf.length);
    expect(counted.work).toBeGreaterThanOrEqual(qpdf.length + repackStreamCharge);
    // The failure comes after the output, so nothing taken by the decompressor is counted twice: past what qpdf
    // unpacks, at most what the stored data could unpack to, and at most what the junk and one 4 KiB piece could.
    expect(counted.out).toBeLessThanOrEqual(qpdf.length + 1032 * data.length);
    expect(counted.out).toBeLessThanOrEqual(qpdf.length + 1032 * (junk.length + 4096));
  });

  test("Chromium's 128 KiB refusal: a decompressor that refuses a write once it has given 128 KiB", async () => {
    const data = deflateSync(Buffer.alloc(16 * 1024 * 1024));
    // A stand-in that unpacks each write as it is taken (all input so far, flushed) and refuses the write that takes
    // its output past 128 KiB, so that write and every later one are not taken.
    const refusing: InflateStart = () => {
      let input = Buffer.alloc(0);
      let given = 0;
      return new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          input = Buffer.concat([input, chunk]);
          const all = inflateSync(input, { finishFlush: constants.Z_SYNC_FLUSH });
          if (all.length > 128 * 1024) throw new Error('refused');
          controller.enqueue(new Uint8Array(all.subarray(given)));
          given = all.length;
        },
      });
    };
    const counted = await countStream(new Uint8Array(data), [flateStep], Number.POSITIVE_INFINITY, refusing);
    expect(counted.out).toBeGreaterThanOrEqual(16 * 1024 * 1024);
  });

  test('enough tiny counted streams to reach the 64-call cap', async () => {
    let calls = 0;
    const tiny = deflateSync(Buffer.alloc(10));
    const read = (ids: string[]) => {
      calls += 1;
      return new Map(ids.map((id) => [id, tiny]));
    };
    const streams = Array.from({ length: 64 * 2000 + 1 }, (_, index) => ({ id: `${index + 1} 0 R`, steps: [flateStep], length: tiny.length, metadata: false }));
    expect(await countOver(streams, options(read, 1e15, false))).toBe(true);
    expect(calls).toBe(64);
  }, 60_000);
});

describe('task 1.4: the counters against qpdf', () => {
  /** A seeded random source, so a failure can be run again. */
  function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return state / 2 ** 32;
    };
  }

  /** What qpdf unpacks from a stream of `dict` and `data` before it ends or fails (printable data only). */
  async function qpdfLength(dict: string, data: Uint8Array): Promise<number> {
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', shapeFile(dict, Buffer.from(data)));
    const shown = qpdf.call(['--show-object=4', '--filtered-stream-data', '/in.pdf']);
    return Math.max(0, shown.out.length - 1);
  }

  test.each([0, 1] as const)('LZW, /EarlyChange %s: random codes, table full and out-of-range codes', async (early) => {
    const random = seeded(17 + early);
    for (let round = 0; round < 40; round += 1) {
      const codes: number[] = [];
      let size = 0;
      let last = 256;
      const length = round < 5 ? 4200 : Math.floor(random() * 3000);
      for (let index = 0; index < length; index += 1) {
        const roll = random();
        let code: number;
        if (round >= 5 && roll < 0.01) code = 256;
        else if (round >= 5 && roll < 0.012) code = 258 + size + 1 + Math.floor(random() * 5);
        else if (roll < 0.5 || size === 0) code = 65 + Math.floor(random() * 26);
        else code = 258 + Math.floor(random() * (size + 1));
        codes.push(code);
        if (code === 256) {
          size = 0;
          last = 256;
          continue;
        }
        if (last !== 256) size += 1;
        last = code;
      }
      if (random() < 0.5) codes.push(257);
      const data = lzwCodes(codes, early);
      const dict = early === 0 ? '/Filter /LZWDecode /DecodeParms << /EarlyChange 0 >>' : '/Filter /LZWDecode';
      const qpdf = await qpdfLength(dict, data);
      const own = new LzwCount(early);
      own.push(new Uint8Array(data));
      expect(own.out).toBe(qpdf);
      const counted = await countStream(new Uint8Array(data), [{ kind: 'lzw', predicted: false }], Number.POSITIVE_INFINITY, start);
      expect(counted.out).toBeGreaterThanOrEqual(qpdf);
    }
  }, 120_000);

  /** Random printable ASCII85 text decoding to printable bytes, with whitespace, `z` groups and an optional end. */
  function ascii85Text(random: () => number): Buffer {
    const parts: Buffer[] = [];
    const words = Math.floor(random() * 200);
    for (let index = 0; index < words; index += 1) {
      const take = 1 + Math.floor(random() * 4);
      const plain = Buffer.from(Array.from({ length: take === 4 ? 4 : take }, () => 65 + Math.floor(random() * 26)));
      const encoded = ascii85(plain).subarray(0, -2);
      parts.push(encoded);
      if (take < 4) break;
      if (random() < 0.1) parts.push(Buffer.from(' \n\t'.slice(0, 1 + Math.floor(random() * 3))));
    }
    if (random() < 0.7) parts.push(Buffer.from('~>'));
    return Buffer.concat(parts);
  }

  test('ASCII85: z, ~> and whitespace', async () => {
    const random = seeded(85);
    for (let round = 0; round < 40; round += 1) {
      const data = ascii85Text(random);
      const qpdf = await qpdfLength('/Filter /ASCII85Decode', data);
      const counted = await countStream(new Uint8Array(data), [{ kind: 'a85', predicted: false }], Number.POSITIVE_INFINITY, start);
      expect(counted.out).toBe(qpdf);
    }
    // `z` groups decode to zeros, which qpdf's caught output cannot show: checked by their exact length instead.
    const decoder = textDecoder('a85');
    expect(decoder.push(new Uint8Array(Buffer.from('zz <~ignored')), false).length).toBe(8);
    expect(textDecoder('a85').push(new Uint8Array(Buffer.from('z!!z~>z')), true).length).toBe(4);
    expect(textDecoder('a85').push(new Uint8Array(Buffer.from('87cURD]i,"Ebo80~>')), true)).toEqual(new Uint8Array(Buffer.from('Hello World!')));
  }, 60_000);

  test('ASCIIHex: odd digits, whitespace and the end', async () => {
    const random = seeded(16);
    for (let round = 0; round < 40; round += 1) {
      const digits = Array.from({ length: Math.floor(random() * 400) }, () => {
        // Pairs that decode to letters; a lone last digit pads with 0 (4 or 5 then 0: @ to P, printable).
        return (65 + Math.floor(random() * 26)).toString(16);
      }).join(random() < 0.2 ? ' ' : '');
      const odd = random() < 0.5 ? '4' : '';
      const data = Buffer.from(`${digits}${odd}${random() < 0.7 ? '>' : ''}`);
      const qpdf = await qpdfLength('/Filter /ASCIIHexDecode', data);
      const counted = await countStream(new Uint8Array(data), [{ kind: 'ahx', predicted: false }], Number.POSITIVE_INFINITY, start);
      expect(counted.out).toBe(qpdf);
    }
  }, 60_000);

  test('chains: ASCIIHex and ASCII85 before Flate, ASCII85 after it', async () => {
    const text = Buffer.from('0 0 m 9 9 l S\n'.repeat(3000));
    const packedText = deflateSync(text);
    const before = await countStream(new Uint8Array(hex(packedText)), [{ kind: 'ahx', predicted: false }, flateOf()], Number.POSITIVE_INFINITY, start);
    expect(before.out).toBe(text.length);
    expect(before.work).toBe(repackStreamCharge + packedText.length + text.length);
    const a85 = await countStream(new Uint8Array(ascii85(packedText)), [{ kind: 'a85', predicted: false }, flateOf()], Number.POSITIVE_INFINITY, start);
    expect(a85.work).toBe(repackStreamCharge + 3 * packedText.length + text.length);
    const after = await countStream(new Uint8Array(deflateSync(ascii85(text))), [flateOf(), { kind: 'a85', predicted: false }], Number.POSITIVE_INFINITY, start);
    expect(after.out).toBe(text.length);
    expect(after.work).toBe(repackStreamCharge + ascii85(text).length + 3 * text.length);
    const predictor = await countStream(new Uint8Array(packedText), [{ kind: 'flate', predicted: true }], Number.POSITIVE_INFINITY, start);
    expect(predictor.work).toBe(repackStreamCharge + 32 * text.length);
  });

  function flateOf(): Step {
    return { kind: 'flate', predicted: false };
  }

  test('one stream: the count stops soon after it passes its room, never unpacking the rest', async () => {
    const zeros = Buffer.alloc(256 * 1024 * 1024);
    const packedZeros = deflateSync(zeros, { level: 9 });
    const room = 8 * 1024 * 1024;
    // Each shape stops within a few pieces of the room (the decompressor gives at most a few hundred KiB a piece).
    const shapes: { name: string; raw: Uint8Array; steps: Step[] }[] = [
      { name: 'Flate', raw: packedZeros, steps: [flateOf()] },
      { name: 'ASCIIHex then Flate', raw: new Uint8Array(hex(packedZeros)), steps: [{ kind: 'ahx', predicted: false }, flateOf()] },
      { name: 'Flate then ASCII85', raw: deflateSync(Buffer.alloc(64 * 1024 * 1024, 'z'), { level: 9 }), steps: [flateOf(), { kind: 'a85', predicted: false }] },

      { name: 'ASCIIHex alone', raw: new Uint8Array(Buffer.alloc(64 * 1024 * 1024, '0')), steps: [{ kind: 'ahx', predicted: false }] },
    ];
    for (const shape of shapes) {
      const counted = await countStream(shape.raw, shape.steps, room, start);
      expect(counted.work, shape.name).toBeGreaterThan(room);
      expect(counted.work, shape.name).toBeLessThan(room + 4 * 1024 * 1024);
    }
    // LZW is counted a 64 KiB piece of codes at a time, without making its output, so it stops within one piece's
    // output (here about 88 MiB) of 1 GiB.
    const lzwCounted = await countStream(lzwCodes(lzwZeroCodes(1024 * 1024 * 1024)), [{ kind: 'lzw', predicted: false }], room, start);
    expect(lzwCounted.work).toBeGreaterThan(room);
    expect(lzwCounted.work).toBeLessThan(128 * 1024 * 1024);
  }, 60_000);

  test('the budgets', () => {
    expect(repackBudget(1_000_000)).toBe(32 * 1024 * 1024 + 64 * 1_000_000);
    expect(metadataBudget(1_000_000)).toBe(16 * 1024 * 1024 + 1_000_000);
  });
});

