// The opening count's small inflater (bound-object-streams, stage 2 round 4, Build decision 48): it gives output only
// for a tiny, complete zlib stream that Node's zlib reads the same way, with nothing after it, and leaves every other
// stream to the browser's decompressor as before, so the junk-after-end proof and the failure charges are unchanged.

import { deflateRawSync, deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { unpackCounted } from '../../src/engines/opening';
import { smallInflate, smallPacked } from '../../src/engines/small-inflate';
import { openingTools } from './opening-helpers';

/** A seeded generator, so a failure can be repeated. */
function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Node's reading of `data` as one complete zlib stream with nothing after it, or undefined. */
function nodeReads(data: Uint8Array): Buffer | undefined {
  try {
    const out = inflateSync(data, { finishFlush: 0 });
    // Node refuses junk after the end only in some versions: require that re-packing ends where the data ends.
    const info = inflateSync(data, { info: true } as never) as unknown as { engine: { bytesWritten: number } };
    return info.engine.bytesWritten === data.length ? out : undefined;
  } catch {
    return undefined;
  }
}

function sample(random: () => number): Uint8Array {
  const length = Math.floor(random() * 600);
  const kind = Math.floor(random() * 4);
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    if (kind === 0) bytes[i] = Math.floor(random() * 256);
    else if (kind === 1) bytes[i] = 32 + Math.floor(random() * 4);
    else if (kind === 2) bytes[i] = '<< /A 1 >> 11 0 null [0 0] '.charCodeAt(i % 26);
    else bytes[i] = random() < 0.9 ? 48 : Math.floor(random() * 256);
  }
  return bytes;
}

describe('the small inflater', () => {
  it('gives exactly what zlib gives for every packing level and strategy', () => {
    const random = seeded(7);
    let read = 0;
    for (let round = 0; round < 3000; round++) {
      const plain = sample(random);
      const level = Math.floor(random() * 10);
      const strategy = Math.floor(random() * 5);
      const packed = deflateSync(plain, { level, strategy });
      if (packed.length > smallPacked) continue;
      const out = smallInflate(packed);
      expect(out, `round ${round}`).toBeDefined();
      expect(Buffer.from(out!).equals(Buffer.from(plain)), `round ${round}`).toBe(true);
      read++;
    }
    expect(read).toBeGreaterThan(2500);
  });

  it('never gives output zlib would not give, on 60,000 damaged streams', () => {
    const random = seeded(11);
    let given = 0;
    let refused = 0;
    for (let round = 0; round < 60_000; round++) {
      const packed = new Uint8Array(deflateSync(sample(random), { level: Math.floor(random() * 10) }));
      // One to three changes: a flipped bit, a changed byte, a byte cut off or added at the end.
      for (let change = 1 + Math.floor(random() * 3); change > 0; change--) {
        const at = Math.floor(random() * packed.length);
        const how = Math.floor(random() * 3);
        if (how === 0) packed[at] = packed[at]! ^ (1 << Math.floor(random() * 8));
        else if (how === 1) packed[at] = Math.floor(random() * 256);
      }
      const cut = random() < 0.1 ? packed.subarray(0, Math.max(0, packed.length - 1 - Math.floor(random() * 4))) : random() < 0.1 ? Uint8Array.from([...packed, Math.floor(random() * 256)]) : packed;
      const out = smallInflate(cut);
      if (out === undefined) {
        refused++;
        continue;
      }
      given++;
      const node = nodeReads(cut);
      expect(node, `round ${round}`).toBeDefined();
      expect(Buffer.from(out).equals(node!), `round ${round}`).toBe(true);
    }
    expect(given).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  });

  it('leaves to the decompressor: junk after the end, a preset dictionary, raw data, too much output, a large stream', () => {
    const plain = new TextEncoder().encode('11 0\n<< /A 1 >> ');
    const packed = new Uint8Array(deflateSync(plain));
    expect(smallInflate(packed)).toBeDefined();
    expect(smallInflate(Uint8Array.from([...packed, 10]))).toBeUndefined();
    expect(smallInflate(packed.subarray(0, packed.length - 1))).toBeUndefined();
    expect(smallInflate(new Uint8Array(deflateSync(plain, { dictionary: Buffer.from('<< /A') })))).toBeUndefined();
    expect(smallInflate(new Uint8Array(deflateRawSync(plain)))).toBeUndefined();
    expect(smallInflate(new Uint8Array(deflateSync(new Uint8Array(65_537))))).toBeUndefined();
    const noise = Uint8Array.from({ length: 6000 }, (_, i) => (i * 2654435761) >>> 24);
    expect(smallInflate(new Uint8Array(deflateSync(noise, { level: 0 })))).toBeUndefined();
    const wrongSum = packed.slice();
    wrongSum[wrongSum.length - 1] ^= 1;
    expect(smallInflate(wrongSum)).toBeUndefined();
  });

  it('a stream it reads is counted as the decompressor counts it, and junk after a clean end still takes the proof', async () => {
    const plain = new TextEncoder().encode('11 0\n<< /A 1 >> ');
    const packed = new Uint8Array(deflateSync(plain));
    const pieces: number[] = [];
    expect(await unpackCounted(openingTools.start, packed, (chunk) => (pieces.push(chunk.length), true))).toBe('done');
    expect(pieces).toEqual([plain.length]);
    const junk = Uint8Array.from([...packed, 13, 10]);
    expect(await unpackCounted(openingTools.start, junk, () => true)).toBe('done');
    expect(await unpackCounted(openingTools.start, packed, () => false)).toBe('stopped');
    await expect(unpackCounted(openingTools.start, packed, () => {
      throw new Error('the count');
    })).rejects.toThrow('the count');
  });
});
