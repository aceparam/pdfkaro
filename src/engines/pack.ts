// How hard qpdf may pack a job's writes (bound-qpdf-packing, design decision 2). qpdf packs at level 1 unless a write
// holds a grant from its job's packing allowance (the wrapper in qpdf.ts puts the level first on every call). Level 1
// never passes about 32 ms per MiB on any data measured; level 6, qpdf's default, reaches about 0.31 s per MiB on data
// of few distinct bytes, so it runs only within the allowance: 32 MiB plus 8 times the job's input size.
//
// A write asks for a grant only when it can count what it packs (design decision 3), and charges that count. A grant
// is a branded value made only here, so no engine can make one without asking (the packing guard refuses a cast).
// Imports nothing at run time.

const mib = 1024 * 1024;

/** A job's packing allowance, in bytes packed at level 6: 32 MiB plus 8 times its input size. */
export const packAllowance = (size: number) => 32 * mib + 8 * size;

declare const grantBrand: unique symbol;

/** A grant to pack `bytes` at level 6, made only by `PackAllowance.grant`. */
export type PackGrant = { readonly [grantBrand]: true; readonly bytes: number };

/** Every grant made and not yet used, so the wrapper passes level 6 only for a grant this file made, and only once. */
const unused = new WeakSet<object>();

/**
 * Whether `value` is a grant `PackAllowance.grant` made that no call has used yet; using it here, so each grant buys
 * one qpdf call. The qpdf wrapper is its one caller.
 */
export function spendGrant(value: unknown): value is PackGrant {
  if (typeof value !== 'object' || value === null || !unused.has(value)) return false;
  unused.delete(value);
  return true;
}

/** One job's packing allowance: each grant takes its bytes from what is left. */
export class PackAllowance {
  #left: number;

  constructor(inputSize: number) {
    this.#left = Number.isFinite(inputSize) && inputSize >= 0 ? packAllowance(inputSize) : 0;
  }

  /** What is left of the allowance. */
  get left(): number {
    return this.#left;
  }

  /**
   * A grant for `bytes`, taken from the allowance, when they fit what is left; otherwise nothing, and nothing is
   * taken. A charge that is not a whole number of bytes from 0 up (unknown, negative or not finite) counts as over.
   */
  grant(bytes: number): PackGrant | undefined {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.#left) return undefined;
    this.#left -= bytes;
    const grant = Object.freeze({ bytes });
    unused.add(grant);
    return grant as PackGrant;
  }
}
