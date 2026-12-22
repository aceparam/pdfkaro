// The densest charge for an unpacked byte (bound-object-streams, Build decision 51): a bound is the packed length ×
// the filter ratio × `densestUnits`, so no run of bytes the token counter charges may cost more per byte.

import { describe, expect, it } from 'vitest';
import { TokenCounter, byteUnits, densestUnits } from '../../src/engines/opening';

/** Units per byte the counter charges for `body` repeated inside one dictionary, the byte charge included. */
function perByte(body: string, times = 100_000): number {
  const text = `<<${body.repeat(times)}>>`;
  const counter = new TokenCounter();
  counter.feed(new Uint8Array(Buffer.from(text, 'latin1')));
  counter.end();
  return counter.units / text.length + byteUnits;
}

describe('the densest charge', () => {
  for (const body of ['//', '/ /', '/a/', '/a/a', '/a 0', '/ ', '/a /b ', '[]', '<<>>', '()', '0 ']) {
    it(`is at least what "${body}" repeated costs a byte`, () => {
      expect(perByte(body)).toBeLessThanOrEqual(densestUnits);
    });
  }

  it('is what two empty names in two bytes cost, the most any two bytes can: (4 tokens + 2 × (key + repeat)) ÷ 4 + the byte', () => {
    expect(perByte('//')).toBeGreaterThan(densestUnits * 0.99);
  });
});
