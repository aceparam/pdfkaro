// The pictures placed items hold (add-placement-pictures, design decisions 3 and 7): read under their kind's rule after
// their work is counted from their headers, and checked again by the engine before it reads its file.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fflate from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { acceptedItemPictures, itemPictureOutcome, kindPictureRule } from '../../src/engines/item-pictures';
import { pictureWork } from '../../src/engines/picture-work';
import { pictureOutcome, pngDataSize } from '../../src/engines/picture';
import { pictureJobWorkLimit, pictureWorkLimit } from '../../src/widget/item-limits';
import type { InflateClass } from '../../src/engines/zlib';
import { optionPlacements, type PictureRule, type PlacedContent, type PlacementTable } from '../../src/widget/option-values';

const folder = new URL('../fixtures/pictures/', import.meta.url);
const itemFolder = new URL('../fixtures/item-pictures/', import.meta.url);
/** A picture from pictures/, or, for the two made for item pictures, from item-pictures/. */
const picture = (name: string) => new Uint8Array(readFileSync(new URL(name, name === 'bomb.png' || name === 'narrow.png' ? itemFolder : folder)));
const rule: PictureRule = { types: ['image/jpeg', 'image/png'], noticeBytes: 8 * 1024 * 1024, noticePixels: 16_000_000 };
const tool = 'harness-placement-pictures';

/** fflate with its inflater counted, so a test sees whether anything was inflated. */
function spied() {
  const counts = { made: 0, pushed: 0 };
  class Inflate extends fflate.Inflate {
    constructor(...args: ConstructorParameters<typeof fflate.Inflate>) {
      super(...args);
      counts.made += 1;
    }
    override push(chunk: Uint8Array, final?: boolean) {
      counts.pushed += 1;
      super.push(chunk, final);
    }
  }
  return { fflate: { Inflate: Inflate as unknown as InflateClass }, counts };
}

// PNG pieces, for headers made on purpose.
const be32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const chunk = (type: string, data: number[] | Uint8Array) => [...be32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
function png(width: number, height: number, depth: number, colourType: number, interlace = 0, idat: number[] | Uint8Array = fflate.zlibSync(new Uint8Array(1))): Uint8Array {
  return Uint8Array.from([...signature, ...chunk('IHDR', [...be32(width), ...be32(height), depth, colourType, 0, 0, interlace]), ...chunk('IDAT', idat), ...chunk('IEND', [])]);
}

const scratch = mkdtempSync(join(tmpdir(), 'item-pictures-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('pictureWork: the unpacking work a header implies', () => {
  it('is the size the PNG header implies plus the 1,024-byte margin, and 0 for a JPG', () => {
    expect(pictureWork(picture('huge.png'))).toBe(pngDataSize(16_000, 16_000, 0, 8, false) + 1024);
    expect(pictureWork(picture('screenshot.png'))).toBe(pngDataSize(1280, 720, 6, 8, false) + 1024);
    expect(pictureWork(picture('grey16.png'))).toBe(pngDataSize(128, 64, 0, 16, false) + 1024);
    expect(pictureWork(png(10, 10, 8, 2, 1))).toBe(pngDataSize(10, 10, 2, 8, true) + 1024);
    for (const name of ['wide.jpg', 'huge.jpg', 'arithmetic.jpg', 'turn-6.jpg']) expect(pictureWork(picture(name)), name).toBe(0);
  });

  it('is undefined for a header PNG does not allow, before anything is computed', () => {
    expect(pictureWork(png(10, 10, 8, 5))).toBeUndefined();
    expect(pictureWork(png(10, 10, 3, 0))).toBeUndefined();
    expect(pictureWork(png(10, 10, 16, 3))).toBeUndefined();
    expect(pictureWork(png(10, 10, 8, 2, 2))).toBeUndefined();
    expect(pictureWork(png(0, 10, 8, 2))).toBeUndefined();
    expect(pictureWork(png(10, 0, 8, 2))).toBeUndefined();
    expect(pictureWork(png(0x80000000, 10, 8, 2))).toBeUndefined();
    expect(pictureWork(png(10, 0x80000000, 8, 2))).toBeUndefined();
    const cut = png(10, 10, 8, 2);
    expect(pictureWork(cut.subarray(0, 30))).toBeUndefined();
    expect(pictureWork(cut.subarray(0, cut.length - 12))).toBeUndefined();
    expect(pictureWork(new Uint8Array(0))).toBeUndefined();
    expect(pictureWork(picture('p3.icc'))).toBeUndefined();
    expect(pictureWork(picture('scan-g4.tif'))).toBeUndefined();
    expect(pictureWork(picture('broken.png'))).toBeUndefined();
    expect(pictureWork(picture('zero-size.png'))).toBeUndefined();
    // Sides at the top of PNG's range give a size past a safe whole number: undefined, so no unsafe number reaches a job's sum.
    expect(pictureWork(png(0x7fffffff, 0x7fffffff, 16, 6))).toBeUndefined();
    expect(Number.isSafeInteger(pictureWork(png(0x7fffffff, 1, 8, 0)))).toBe(true);
  });

  it('is undefined when the packed data is longer than any encoder would write for its size', () => {
    // 10 by 10 grey: 110 bytes; at most 110 + 0 + 4,096 bytes of packed data.
    expect(pictureWork(png(10, 10, 8, 0, 0, new Uint8Array(4206)))).toBe(110 + 1024);
    expect(pictureWork(png(10, 10, 8, 0, 0, new Uint8Array(4207)))).toBeUndefined();
    expect(pictureWork(picture('data-bomb.png'))).toBeUndefined();
  });
});

describe('itemPictureOutcome, for every fixture picture', () => {
  const names = readdirSync(folder).filter((name) => !name.startsWith('.'));

  it('is the picture option outcome for every fixture but the bomb and the narrow picture, with work and the size as shown when ready', () => {
    for (const name of names) {
      if (name === 'bomb.png') continue;
      const bytes = picture(name);
      const outcome = itemPictureOutcome(bytes, rule, fflate);
      const option = pictureOutcome(bytes, rule, fflate);
      // Damaged pictures may be found damaged from their headers alone (data-bomb.png); the outcome's kind is the same.
      expect(outcome.kind, name).toBe(option.kind);
      if (outcome.kind === 'ready' && option.kind === 'ready') {
        expect(outcome.pixels, name).toBe(option.pixels);
        expect(outcome.work, name).toBe(pictureWork(bytes));
        expect((outcome.width ?? 0) * (outcome.height ?? 0), name).toBe(outcome.pixels);
      }
    }
  }, 30_000);

  it('gives each picture its size as shown after its camera turn', () => {
    const shown = (name: string) => {
      const outcome = itemPictureOutcome(picture(name), rule, fflate);
      return outcome.kind === 'ready' ? [outcome.width, outcome.height] : outcome.kind;
    };
    expect(shown('wide.jpg')).toEqual([2000, 1500]);
    expect(shown('tall.jpg')).toEqual([1500, 2000]);
    expect(shown('narrow.png')).toEqual([2000, 10]);
    for (let turn = 1; turn <= 8; turn += 1) expect(shown(`turn-${turn}.jpg`), `turn ${turn}`).toEqual([160, 100]);
    expect(shown('turn-6.png')).toEqual([160, 100]);
    expect(shown('huge.jpg')).toEqual([16_000, 16_000]);
    expect(shown('huge.png')).toEqual([16_000, 16_000]);
  });

  it('takes huge.jpg and huge.png, calls data-bomb.png damaged and arithmetic.jpg unsupported', () => {
    expect(itemPictureOutcome(picture('huge.jpg'), rule, fflate)).toMatchObject({ kind: 'ready', pixels: 256_000_000, work: 0 });
    const huge = itemPictureOutcome(picture('huge.png'), rule, fflate);
    expect(huge).toMatchObject({ kind: 'ready', pixels: 256_000_000 });
    expect(huge.kind === 'ready' && huge.work !== undefined && huge.work < pictureWorkLimit).toBe(true);
    expect(itemPictureOutcome(picture('data-bomb.png'), rule, fflate)).toEqual({ kind: 'damaged' });
    expect(itemPictureOutcome(picture('arithmetic.jpg'), rule, fflate)).toEqual({ kind: 'unsupported' });
    // A type the rule does not take is damaged, as for a picture option.
    expect(itemPictureOutcome(picture('wide.jpg'), { ...rule, types: ['image/png'] }, fflate)).toEqual({ kind: 'damaged' });
  });

  it('answers bomb.png over the budget within 50 ms, with nothing inflated', () => {
    const bytes = picture('bomb.png');
    const { fflate: counted, counts } = spied();
    const start = performance.now();
    const outcome = itemPictureOutcome(bytes, rule, counted);
    const took = performance.now() - start;
    expect(outcome).toEqual({ kind: 'over-budget', work: pngDataSize(65_535, 65_535, 6, 16, false) + 1024 });
    expect(took).toBeLessThan(50);
    expect(counts).toEqual({ made: 0, pushed: 0 });
  });

  it('answers empty-blocks.png, 50 MB of empty stored blocks under a 100 by 100 header, damaged within 50 ms with nothing inflated', () => {
    // Written here rather than committed: 10,000,000 empty stored blocks, then a final block holding the real rows.
    const rows = new Uint8Array(101 * 100);
    const empty = Uint8Array.from([0x00, 0x00, 0x00, 0xff, 0xff]);
    const blocks = 10_000_000;
    const real = fflate.deflateSync(rows);
    const stream = new Uint8Array(2 + blocks * empty.length + real.length + 4);
    stream.set([0x78, 0x01]);
    for (let at = 0; at < blocks; at += 1) stream.set(empty, 2 + at * empty.length);
    stream.set(real, 2 + blocks * empty.length);
    const path = join(scratch, 'empty-blocks.png');
    writeFileSync(path, png(100, 100, 8, 0, 0, stream));
    const bytes = new Uint8Array(readFileSync(path));
    expect(bytes.length).toBeGreaterThan(50_000_000);
    const { fflate: counted, counts } = spied();
    const start = performance.now();
    const outcome = itemPictureOutcome(bytes, rule, counted);
    expect(performance.now() - start).toBeLessThan(50);
    expect(outcome).toEqual({ kind: 'damaged' });
    expect(counts).toEqual({ made: 0, pushed: 0 });
    // Writing 50 MB of blocks takes a few seconds under a full parallel run; the read itself is timed above.
  }, 30_000);

  it('still answers a 1-bit grey 30,000 × 30,000 PNG of zeros ready, charging its data only', () => {
    // Item pictures charge their unpacked data alone (about 113 MB here), not the 8 bytes a pixel pdf-lib holds (about
    // 7.3 GB). Sign PDF charges both (fix-sign-picture-budget); moving item pictures onto pdfLibWork before /edit-pdf
    // draws pictures is add-edit-pdf-images' must-fix. This test pins today's data-only charge until that change.
    const rows = (Math.ceil(30_000 / 8) + 1) * 30_000;
    const pieces: Uint8Array[] = [];
    const zlib = new fflate.Zlib({ level: 6 }, (data) => pieces.push(data));
    const zeros = new Uint8Array(4 * 1024 * 1024);
    for (let left = rows; left > 0; ) {
      const take = Math.min(left, zeros.length);
      left -= take;
      zlib.push(zeros.subarray(0, take), left === 0);
    }
    const packed = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
    let at = 0;
    for (const piece of pieces) {
      packed.set(piece, at);
      at += piece.length;
    }
    const bytes = png(30_000, 30_000, 1, 0, 0, packed);
    expect(bytes.length).toBeLessThan(200_000);
    expect(pictureWork(bytes)).toBe(112_531_024);
    expect(itemPictureOutcome(bytes, rule, fflate)).toMatchObject({ kind: 'ready', pixels: 900_000_000, work: 112_531_024 });
  }, 30_000);

  it('answers a PNG with a second IHDR (1 × 1, then 30,000 × 30,000 at 1 bit) damaged with nothing inflated; one after IEND changes nothing', () => {
    // pdf-lib's decoder takes the last IHDR it meets, so a second one would be decoded by a header never counted (fix-sign-picture-budget, decision 8).
    const header = (width: number, height: number, depth: number, colourType: number) => chunk('IHDR', [...be32(width), ...be32(height), depth, colourType, 0, 0, 0]);
    const tiny = chunk('IDAT', fflate.zlibSync(new Uint8Array(2)));
    const end = chunk('IEND', []);
    const two = Uint8Array.from([...signature, ...header(1, 1, 8, 0), ...header(30_000, 30_000, 1, 0), ...tiny, ...end]);
    const { fflate: counted, counts } = spied();
    expect(itemPictureOutcome(two, rule, counted)).toEqual({ kind: 'damaged' });
    expect(counts.made).toBe(0);
    expect(acceptedItemPictures(tool, 'places', [{ kind: 'photo' }], [two], counted, optionPlacements)).toBeUndefined();
    expect(counts.made).toBe(0);
    const after = Uint8Array.from([...signature, ...header(1, 1, 8, 0), ...tiny, ...end, ...header(30_000, 30_000, 1, 0)]);
    expect(itemPictureOutcome(after, rule, fflate)).toMatchObject({ kind: 'ready', pixels: 1 });
  });

  it('answers a header PNG does not allow damaged with nothing inflated', () => {
    for (const bytes of [png(10, 10, 8, 5), png(10, 10, 3, 0), png(10, 10, 8, 2, 2)]) {
      const { fflate: counted, counts } = spied();
      expect(itemPictureOutcome(bytes, rule, counted)).toEqual({ kind: 'damaged' });
      expect(counts.made).toBe(0);
    }
  });
});

describe('kindPictureRule', () => {
  it("gives a kind's picture rule by own keys only", () => {
    expect(kindPictureRule(tool, 'places', 'photo', optionPlacements)).toEqual(rule);
    expect(kindPictureRule(tool, 'places', 'box', optionPlacements)).toBeUndefined();
    expect(kindPictureRule(tool, 'places', 'label', optionPlacements)).toBeUndefined();
    expect(kindPictureRule(tool, 'places', 'toString', optionPlacements)).toBeUndefined();
    expect(kindPictureRule(tool, 'places', '__proto__', optionPlacements)).toBeUndefined();
    expect(kindPictureRule(tool, 'toString', 'photo', optionPlacements)).toBeUndefined();
    expect(kindPictureRule('toString', 'places', 'photo', optionPlacements)).toBeUndefined();
    expect(kindPictureRule('harness-placement-kinds', 'places', 'label', optionPlacements)).toBeUndefined();
    expect(kindPictureRule('edit-pdf', 'places', 'text', optionPlacements)).toBeUndefined();
  });
});

describe('acceptedItemPictures: the engine checks the list', () => {
  const contents: PlacedContent[] = [{ kind: 'box' }, { kind: 'photo' }, { kind: 'photo' }];
  const wide = picture('wide.jpg');
  const small = picture('small.png');
  const accepted = (value: unknown, list: readonly PlacedContent[] = contents, inflater: { Inflate: InflateClass } = fflate, table: PlacementTable = optionPlacements) =>
    acceptedItemPictures(tool, 'places', list, value, inflater, table);

  it('takes a plain array as long as the contents, bytes at photos and null at boxes, each picture ready', () => {
    const list = [null, wide, small];
    expect(accepted(list)).toEqual(list);
    // The same bytes at two items are taken.
    expect(accepted([null, wide, wide])).toEqual([null, wide, wide]);
    // A large picture within the budget is taken, as a picture option takes it.
    expect(accepted([null, picture('huge.jpg'), picture('huge.png')])).toBeDefined();
  });

  it('refuses a list that is not a plain array, is shorter or longer, has a hole or an extra key', () => {
    expect(accepted(undefined)).toBeUndefined();
    expect(accepted({ 0: null, 1: wide, 2: small, length: 3 })).toBeUndefined();
    const sub = new (class extends Array<unknown> {})();
    sub.push(null, wide, small);
    expect(accepted(sub)).toBeUndefined();
    expect(accepted([null, wide])).toBeUndefined();
    expect(accepted([null, wide, small, null])).toBeUndefined();
    // eslint-disable-next-line no-sparse-arrays -- a hole on purpose
    expect(accepted([null, , small])).toBeUndefined();
    expect(accepted(Object.assign([null, wide, small], { extra: 1 }))).toBeUndefined();
  });

  it('refuses something other than bytes at a photo, bytes at a box, or a kind with no rule', () => {
    expect(accepted([null, 'wide.jpg', small])).toBeUndefined();
    expect(accepted([null, Array.from(wide), small])).toBeUndefined();
    expect(accepted([null, wide.buffer, small])).toBeUndefined();
    expect(accepted([null, null, small])).toBeUndefined();
    expect(accepted([wide, wide, small])).toBeUndefined();
    expect(accepted([undefined, wide, small])).toBeUndefined();
    expect(accepted([null], [{ kind: 'label' }])).toBeUndefined();
    expect(accepted([wide], [{ kind: 'label' }])).toBeUndefined();
    expect(acceptedItemPictures('harness-placement-kinds', 'places', [{ kind: 'box' }], [null], fflate, optionPlacements)).toEqual([null]);
  });

  it('refuses a damaged picture, or one of a type the kind does not take', () => {
    expect(accepted([null, wide, picture('broken.png')])).toBeUndefined();
    expect(accepted([null, wide, picture('data-bomb.png')])).toBeUndefined();
    expect(accepted([null, wide, picture('arithmetic.jpg')])).toBeUndefined();
    expect(accepted([null, wide, picture('p3.icc')])).toBeUndefined();
    const pngOnly: PlacementTable = { [tool]: { places: { ...optionPlacements[tool]!.places!, kinds: { box: {}, photo: { picture: { ...rule, types: ['image/png'] } } } } } };
    expect(accepted([null, small, small], contents, fflate, pngOnly)).toBeDefined();
    expect(accepted([null, wide, small], contents, fflate, pngOnly)).toBeUndefined();
  });

  it('refuses a picture over the per-picture budget, or pictures past the job budget, before anything is inflated', () => {
    const bomb = picture('bomb.png');
    const { fflate: counted, counts } = spied();
    expect(accepted([null, small, bomb], contents, counted)).toBeUndefined();
    expect(counts.made).toBe(0);
    // One picture over the per-picture budget whose work alone is within the job's: still refused before any inflate.
    const over = png(30_000, 20_000, 8, 0);
    expect(pictureWork(over)!).toBeGreaterThan(pictureWorkLimit);
    expect(pictureWork(over)!).toBeLessThan(pictureJobWorkLimit);
    const alone = spied();
    expect(accepted([null, picture('wide.jpg'), over], contents, alone.fflate)).toBeUndefined();
    expect(alone.counts.made).toBe(0);
    // Five pictures each within the per-picture budget whose work together passes the job's: 5 × 500 MB of claimed rows.
    const each = png(25_000, 20_000, 8, 0);
    const work = pictureWork(each)!;
    expect(work).toBeLessThan(pictureWorkLimit);
    expect(work * 5).toBeGreaterThan(pictureJobWorkLimit);
    expect(work * 4).toBeLessThanOrEqual(pictureJobWorkLimit);
    const five = Array.from({ length: 5 }, (): PlacedContent => ({ kind: 'photo' }));
    const job = spied();
    expect(accepted([each, each, each, each, each], five, job.fflate)).toBeUndefined();
    expect(job.counts.made).toBe(0);
  });

  it('reads the length before any entry, each entry once by index, and nothing past a refusal', () => {
    const reads: string[] = [];
    const list = [null, wide, small];
    const watched = new Proxy(list, {
      get(target, property, receiver) {
        if (typeof property === 'string') reads.push(property);
        return Reflect.get(target, property, receiver);
      },
    });
    expect(accepted(watched)).toEqual(list);
    const firstEntry = reads.findIndex((read) => /^\d+$/.test(read));
    expect(reads.indexOf('length')).toBeGreaterThanOrEqual(0);
    expect(reads.indexOf('length')).toBeLessThan(firstEntry);
    expect(reads.filter((read) => read === '1')).toHaveLength(1);
    // A getter that throws at a later entry is never reached once an earlier entry is refused.
    const thrower = [null, 'not bytes'] as unknown[];
    Object.defineProperty(thrower, 2, {
      enumerable: true,
      get() {
        throw new Error('read past a refusal');
      },
    });
    expect(accepted(thrower)).toBeUndefined();
    // A length that does not match is refused before any entry is read.
    const short = [] as unknown[];
    Object.defineProperty(short, 0, {
      enumerable: true,
      get() {
        throw new Error('an entry read before the length');
      },
    });
    expect(() => accepted(short)).not.toThrow();
  });
});
