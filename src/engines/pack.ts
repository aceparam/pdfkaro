// How hard qpdf and our own deflate may pack a job's data (bound-qpdf-packing, design decision 2; bound-fflate-packing,
// design decision 1). qpdf packs at level 1 unless a write holds a grant from its job's packing allowance (the wrapper
// in qpdf.ts puts the level first on every call). Our own deflate (`ZlibWriter` in zlib.ts, on fflate) packs at level 1
// unless it holds a deflate grant with a use left. Level 1 never passes about 32 ms per MiB on any data measured (qpdf)
// or about 51 ms (fflate); level 6 reaches about 0.31 s (qpdf) or 0.28 s (fflate) per MiB on data of few distinct bytes,
// so it runs only within the allowance: 32 MiB plus 8 times the job's input size, shared by both packers.
//
// A write asks for a grant only when it can count what it packs (design decision 3), and charges that count. A grant
// is an instance of `PackGrant`, made only here: its constructor wants a token this file keeps, so no engine can make
// one without asking (the packing guard refuses a cast). Two kinds:
// - single-use, for qpdf: `spendGrant` in the qpdf wrapper takes it once;
// - deflate, for `ZlibWriter`: one or more uses (`use`), and bytes taken as they are pushed (`take`), past which it
//   throws a fixed sentence.
// Each packer refuses the other's kind, so it packs at level 1. Imports nothing at run time.

const mib = 1024 * 1024;

/** A job's packing allowance, in bytes packed at level 6: 32 MiB plus 8 times its input size. */
export const packAllowance = (size: number) => 32 * mib + 8 * size;

/** The token `PackGrant`'s constructor wants: held by this file only, so only `PackAllowance` makes grants. */
const grantBrand: unique symbol = Symbol('pack grant');

/** The sentence a deflate grant throws when a push passes its bytes. Fixed words. */
export const pastGrant = 'A deflate packed more than its grant.';
const madeElsewhere = 'A packing grant can only be made by its allowance.';

/** Every single-use grant made and not yet used, so the qpdf wrapper passes level 6 only for one made here, and only once. */
const unused = new WeakSet<object>();

/** A grant to pack `bytes` at level 6, made only by `PackAllowance.grant` (single-use) or `PackAllowance.deflateGrant`. */
export class PackGrant {
  /** The bytes granted, in all. */
  readonly bytes: number;
  readonly kind: 'single-use' | 'deflate';
  #left: number;
  #uses: number;

  constructor(token: typeof grantBrand, kind: 'single-use' | 'deflate', bytes: number, uses: number) {
    if (token !== grantBrand) throw new Error(madeElsewhere);
    this.bytes = bytes;
    this.kind = kind;
    this.#left = bytes;
    this.#uses = uses;
    if (kind === 'single-use') unused.add(this);
    Object.freeze(this);
  }

  /** A deflate grant's use: true, and one use taken, when one is left; false otherwise, and always for a single-use grant. */
  use(): boolean {
    if (this.kind !== 'deflate' || this.#uses < 1) return false;
    this.#uses -= 1;
    return true;
  }

  /** Takes `bytes` from what is left; throws `pastGrant` when they pass it (or are not a whole number from 0 up). */
  take(bytes: number): void {
    if (this.kind !== 'deflate' || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.#left) throw new Error(pastGrant);
    this.#left -= bytes;
  }
}

/**
 * Whether `value` is a single-use grant `PackAllowance.grant` made that no call has used yet; using it here, so each
 * grant buys one qpdf call. A deflate grant is refused. The qpdf wrapper is its one caller.
 */
export function spendGrant(value: unknown): value is PackGrant {
  if (!(value instanceof PackGrant) || !unused.has(value)) return false;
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

  /** Takes `bytes` when they fit; false, and nothing taken, otherwise (a charge that is not a whole number from 0 up counts as over). */
  #takes(bytes: number): boolean {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.#left) return false;
    this.#left -= bytes;
    return true;
  }

  /**
   * A single-use grant for one qpdf call packing `bytes`, taken from the allowance, when they fit what is left;
   * otherwise nothing, and nothing is taken.
   */
  grant(bytes: number): PackGrant | undefined {
    return this.#takes(bytes) ? new PackGrant(grantBrand, 'single-use', bytes, 1) : undefined;
  }

  /**
   * A deflate grant for `uses` writers packing `bytes` in all, taken from the allowance, when they fit what is left and
   * `uses` is a whole number from 1 up; otherwise nothing, and nothing is taken.
   */
  deflateGrant(bytes: number, uses = 1): PackGrant | undefined {
    if (!Number.isSafeInteger(uses) || uses < 1) return undefined;
    return this.#takes(bytes) ? new PackGrant(grantBrand, 'deflate', bytes, uses) : undefined;
  }
}
