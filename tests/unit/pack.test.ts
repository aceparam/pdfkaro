// bound-qpdf-packing, task 2.1: the packing allowance (design decision 2) at its edges.

import { describe, expect, it } from 'vitest';
import { packAllowance, PackAllowance, spendGrant } from '../../src/engines/pack';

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
