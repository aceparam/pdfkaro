// bound-qpdf-packing, task 2.1: the packing allowance (design decision 2) at its edges.

import { describe, expect, it } from 'vitest';
import { packAllowance, PackAllowance, PackGrant, pastGrant, spendGrant } from '../../src/engines/pack';

const mib = 1024 * 1024;

describe('the packing allowance', () => {
  it('is 32 MiB plus 8 times the input', () => {
    expect(packAllowance(0)).toBe(32 * mib);
    expect(packAllowance(1000)).toBe(32 * mib + 8000);
    expect(new PackAllowance(1000).left).toBe(32 * mib + 8000);
  });

  it('grants 0 bytes, and an exact fit, and nothing one byte past', () => {
    const allowance = new PackAllowance(0);
    const zero = allowance.grant(0);
    expect(zero?.bytes).toBe(0);
    expect(allowance.left).toBe(32 * mib);
    expect(allowance.grant(32 * mib + 1)).toBeUndefined();
    expect(allowance.left).toBe(32 * mib);
    expect(allowance.grant(32 * mib)?.bytes).toBe(32 * mib);
    expect(allowance.left).toBe(0);
    expect(allowance.grant(1)).toBeUndefined();
    expect(allowance.grant(0)?.bytes).toBe(0);
  });

  it('takes nothing for a refusal, so a smaller later charge still fits', () => {
    const allowance = new PackAllowance(10);
    expect(allowance.grant(32 * mib + 81)).toBeUndefined();
    expect(allowance.grant(32 * mib + 80)?.bytes).toBe(32 * mib + 80);
  });

  it('counts a charge that is not a whole number of bytes from 0 up as over', () => {
    const allowance = new PackAllowance(0);
    for (const charge of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53]) expect(allowance.grant(charge)).toBeUndefined();
    expect(allowance.left).toBe(32 * mib);
  });

  it('makes no allowance from an input size that is not a size', () => {
    for (const size of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(new PackAllowance(size).grant(1)).toBeUndefined();
  });

  it('gives grants that buy one call each, and nothing else counts as one', () => {
    const grant = new PackAllowance(0).grant(10);
    expect(spendGrant(grant)).toBe(true);
    expect(spendGrant(grant)).toBe(false);
    expect(spendGrant({ bytes: 10 })).toBe(false);
    expect(spendGrant(undefined)).toBe(false);
    // A zero-byte charge is still a grant (stage 2, S2): it buys one call, at level 6.
    expect(spendGrant(new PackAllowance(0).grant(0))).toBe(true);
    expect(Object.isFrozen(new PackAllowance(0).grant(1))).toBe(true);
  });
});

// bound-fflate-packing, task 3.2: deflate grants (design decisions 1 and 3).
describe('deflate grants', () => {
  it('a deflate grant of n uses is used n times, then refused', () => {
    for (const uses of [1, 2, 5]) {
      const grant = new PackAllowance(0).deflateGrant(100, uses)!;
      expect(grant.kind).toBe('deflate');
      expect(grant.bytes).toBe(100);
      for (let at = 0; at < uses; at++) expect(grant.use()).toBe(true);
      expect(grant.use()).toBe(false);
      expect(grant.use()).toBe(false);
    }
    // One use by default.
    const one = new PackAllowance(0).deflateGrant(1)!;
    expect(one.use()).toBe(true);
    expect(one.use()).toBe(false);
  });

  it('gives no grant, and takes nothing, for uses that are not a whole number from 1 up', () => {
    const allowance = new PackAllowance(0);
    for (const uses of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) expect(allowance.deflateGrant(10, uses)).toBeUndefined();
    expect(allowance.left).toBe(32 * mib);
  });

  it('takes its bytes from the allowance as a single-use grant does, refusing past what is left', () => {
    const allowance = new PackAllowance(0);
    expect(allowance.deflateGrant(32 * mib + 1, 3)).toBeUndefined();
    expect(allowance.left).toBe(32 * mib);
    expect(allowance.deflateGrant(16 * mib, 3)?.bytes).toBe(16 * mib);
    expect(allowance.left).toBe(16 * mib);
    expect(allowance.grant(16 * mib + 1)).toBeUndefined();
    expect(allowance.grant(16 * mib)?.bytes).toBe(16 * mib);
    expect(allowance.deflateGrant(1)).toBeUndefined();
    for (const bytes of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(new PackAllowance(0).deflateGrant(bytes)).toBeUndefined();
  });

  it('take past the bytes throws the fixed sentence; exactly the bytes is fine', () => {
    const grant = new PackAllowance(0).deflateGrant(10, 2)!;
    grant.take(4);
    grant.take(6);
    grant.take(0);
    expect(() => grant.take(1)).toThrow(new Error(pastGrant));
    expect(pastGrant).toBe('A deflate packed more than its grant.');
    for (const bytes of [-1, 0.5, Number.NaN]) expect(() => new PackAllowance(0).deflateGrant(10)!.take(bytes)).toThrow(new Error(pastGrant));
  });

  it('a deflate grant is refused by spendGrant, and a single-use grant by use() and take()', () => {
    const deflate = new PackAllowance(0).deflateGrant(10)!;
    expect(spendGrant(deflate)).toBe(false);
    // Refused, it is still a deflate grant with its use.
    expect(deflate.use()).toBe(true);
    const single = new PackAllowance(0).grant(10)!;
    expect(single.kind).toBe('single-use');
    expect(single.use()).toBe(false);
    expect(() => single.take(1)).toThrow(new Error(pastGrant));
    // Refused there, it still buys its one qpdf call.
    expect(spendGrant(single)).toBe(true);
    expect(spendGrant(single)).toBe(false);
  });

  it('cannot be made outside its allowance', () => {
    const Made = PackGrant as unknown as new (...args: unknown[]) => PackGrant;
    expect(() => new Made(Symbol('pack grant'), 'deflate', 10, 1)).toThrow();
    expect(() => new Made(undefined, 'single-use', 10, 1)).toThrow();
    expect(Object.isFrozen(new PackAllowance(0).deflateGrant(1))).toBe(true);
  });
});
