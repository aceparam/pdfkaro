// The pointer, keyboard and typing rules of the page placement, and its shared words (add-page-placement, design
// decision 3), as plain functions.

import { describe, expect, it } from 'vitest';
import type { PlacementOption } from '../../src/tools/registry';
import type { Place, PlacementRule } from '../../src/widget/option-values';
import {
  added,
  boxName,
  countLine,
  dragged,
  edgeSentence,
  fieldRange,
  fieldRefused,
  handleTarget,
  hundredthsOf,
  isTap,
  layerOf,
  legendFor,
  mmOf,
  mmWords,
  mostSentence,
  notANumber,
  pageRefused,
  pageStatus,
  previewBox,
  previewWords,
  removedSentence,
  removeLabel,
  resized,
  screenScale,
  stackOrder,
  stepped,
  tappedAt,
  typedMm,
  typedValue,
} from '../../src/widget/placement';

const option: Pick<PlacementOption, 'itemName' | 'itemsName'> = { itemName: 'box', itemsName: 'boxes' };
const rule: PlacementRule = { maxItems: 5, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false };
const a4 = layerOf({ width: 595.276, height: 841.89 });
const place = (left: number, top: number, width = 5000, height = 1500, page = 1): Place => ({ page, left, top, width, height });

describe('millimetres and hundredths', () => {
  it('round-trips a typed 25 mm', () => {
    expect(hundredthsOf(25)).toBe(7087);
    expect(mmOf(7087)).toBe('25.0');
    expect(mmOf(0)).toBe('0.0');
    expect(mmWords(7087)).toBe('25');
    expect(mmWords(hundredthsOf(25.5))).toBe('25.5');
  });

  it('reads a typed number with a point or a comma, one decimal kept, rounded', () => {
    expect(typedMm('25')).toBe(25);
    expect(typedMm(' 25,5 ')).toBe(25.5);
    expect(typedMm('25.55')).toBe(25.6);
    expect(typedMm('25.54')).toBe(25.5);
    expect(typedMm('0.05')).toBe(0.1);
    expect(typedMm('.5')).toBe(0.5);
    for (const bad of ['', ' ', '1e3', '-1', 'abc', '2.5.1', '1,2,3', '12345678901234', 'Infinity', 'NaN', '0x10', '+5']) expect(typedMm(bad), bad).toBeNull();
  });

  it('counts the layer of a page as both sides do', () => {
    expect(a4).toEqual({ width: 59527, height: 84189 });
  });
});

describe('the pointer', () => {
  const scale = screenScale(360, a4.width);
  it('scales CSS pixels to hundredths', () => {
    expect(scale).toBeCloseTo(360 / 59527, 10);
  });

  it('moves a box by a drag, held inside the page', () => {
    expect(dragged(place(1000, 1000), 10, 20, scale, a4)).toEqual(place(1000 + Math.round(10 / scale), 1000 + Math.round(20 / scale)));
    expect(dragged(place(1000, 1000), -1000, -1000, scale, a4)).toEqual(place(0, 0));
    expect(dragged(place(1000, 1000), 5000, 5000, scale, a4)).toEqual(place(a4.width - 5000, a4.height - 1500));
  });

  it('changes the size from the top-left corner by the handle, never below the smallest side or past an edge', () => {
    expect(resized(place(1000, 1000), 10, 5, scale, a4, rule)).toEqual(place(1000, 1000, 5000 + Math.round(10 / scale), 1500 + Math.round(5 / scale)));
    expect(resized(place(1000, 1000), -1000, -1000, scale, a4, rule)).toEqual(place(1000, 1000, 1200, 1200));
    expect(resized(place(1000, 1000), 5000, 5000, scale, a4, rule)).toEqual(place(1000, 1000, a4.width - 1000, a4.height - 1000));
  });

  it('keeps the shape when the rule asks, the smaller of the two scales winning', () => {
    const keep = { ...rule, keepShape: true };
    const grown = resized(place(1000, 1000, 4000, 2000), 100, 10, scale, a4, keep);
    expect(grown.width / grown.height).toBeCloseTo(2, 2);
    expect(grown.height).toBe(2000 + Math.round(10 / scale));
    // Held at the right edge: both sides stop together.
    const wide = resized(place(50000, 1000, 4000, 2000), 5000, 5000, scale, a4, keep);
    expect(wide.left + wide.width).toBeLessThanOrEqual(a4.width);
    expect(wide.width / wide.height).toBeCloseTo(2, 2);
    // Shrunk to the smallest side: the shorter side stops at it.
    const small = resized(place(1000, 1000, 4000, 2000), -5000, -5000, scale, a4, keep);
    expect(small).toEqual(place(1000, 1000, 2400, 1200));
  });

  it("moves the box's middle to a tap, held inside the page, even at a corner", () => {
    expect(tappedAt(place(0, 0), 180, 300, scale, a4)).toEqual(place(Math.round(180 / scale - 2500), Math.round(300 / scale - 750)));
    expect(tappedAt(place(1000, 1000), 0, 0, scale, a4)).toEqual(place(0, 0));
    expect(tappedAt(place(1000, 1000), 360, 600, scale, a4)).toEqual(place(a4.width - 5000, a4.height - 1500));
  });

  it('counts a short, still press as a tap, and never a touch that stops a scroll', () => {
    expect(isTap({ x: 10, y: 10, time: 0 }, { x: 15, y: 14, time: 300 })).toBe(true);
    expect(isTap({ x: 10, y: 10, time: 0 }, { x: 20, y: 10, time: 100 })).toBe(false);
    expect(isTap({ x: 10, y: 10, time: 0 }, { x: 10, y: 10, time: 600 })).toBe(false);
    expect(isTap({ x: 10, y: 10, time: 1000 }, { x: 10, y: 10, time: 1100 }, 950)).toBe(false);
    expect(isTap({ x: 10, y: 10, time: 1000 }, { x: 10, y: 10, time: 1100 }, 800)).toBe(true);
  });

  it("keeps the handle's 44 px target whole inside the frame", () => {
    expect(handleTarget({ x: 100, y: 100 }, { width: 344, height: 486 })).toEqual({ left: 78, top: 78 });
    expect(handleTarget({ x: 344, y: 486 }, { width: 344, height: 486 })).toEqual({ left: 300, top: 442 });
    expect(handleTarget({ x: 330, y: 470 }, { width: 344, height: 486 })).toEqual({ left: 300, top: 442 });
    expect(handleTarget({ x: 5, y: 5 }, { width: 344, height: 486 })).toEqual({ left: 0, top: 0 });
  });
});

describe('the keyboard', () => {
  it('moves 1 mm, or 10 mm with Shift, and says when the box reaches an edge', () => {
    expect(stepped(place(1000, 1000), 'ArrowRight', false, a4)).toEqual({ place: place(1283, 1000), edge: null });
    expect(stepped(place(1000, 1000), 'ArrowDown', true, a4)).toEqual({ place: place(1000, 3835), edge: null });
    expect(stepped(place(200, 1000), 'ArrowLeft', false, a4)).toEqual({ place: place(0, 1000), edge: 'left' });
    expect(stepped(place(1000, 100), 'ArrowUp', true, a4)).toEqual({ place: place(1000, 0), edge: 'top' });
    expect(stepped(place(a4.width - 5100, 1000), 'ArrowRight', false, a4)).toEqual({ place: place(a4.width - 5000, 1000), edge: 'right' });
    expect(stepped(place(1000, a4.height - 1600), 'ArrowDown', true, a4)).toEqual({ place: place(1000, a4.height - 1500), edge: 'bottom' });
    expect(stepped(place(1000, 1000), 'Enter', false, a4)).toBeNull();
  });
});

describe('adding', () => {
  it('puts the first box in the middle of the page, at the starting size', () => {
    expect(added(3, a4, rule)).toEqual({ page: 3, left: Math.floor((a4.width - 14400) / 2), top: Math.floor((a4.height - 4800) / 2), width: 14400, height: 4800 });
  });

  it('cuts the starting size to a smaller page, and adds nothing to a page under the smallest side', () => {
    expect(added(1, { width: 10000, height: 3000 }, rule)).toEqual({ page: 1, left: 0, top: 0, width: 10000, height: 3000 });
    expect(added(1, { width: 1000, height: 30000 }, rule)).toBeNull();
  });

  it('puts the next box 10 mm down and right of the last one added on the page, never exactly on it', () => {
    const first = added(1, a4, rule)!;
    const second = added(1, a4, rule, first)!;
    expect(second).toEqual({ ...first, left: first.left + 2835, top: first.top + 2835 });
    const third = added(1, a4, rule, second)!;
    expect(third.left).toBe(second.left + 2835);
    // At the bottom-right corner, holding it inside would bring it back onto the last: it goes up and left.
    const corner = { page: 1, left: a4.width - 14400, top: a4.height - 4800, width: 14400, height: 4800 };
    expect(added(1, a4, rule, corner)).toEqual({ ...corner, left: corner.left - 2835, top: corner.top - 2835 });
  });
});

describe('the order boxes are painted in', () => {
  it('puts smaller boxes above larger ones, and the chosen box above all', () => {
    const items = [place(0, 0, 40000, 40000), place(1000, 1000, 5000, 1500), place(2000, 2000, 10000, 5000)];
    expect(stackOrder(items, null)).toEqual([1, 3, 2]);
    expect(stackOrder(items, 0)).toEqual([4, 3, 2]);
    expect(stackOrder([], null)).toEqual([]);
  });
});

describe('typing', () => {
  it('gives the range that fits each field', () => {
    const p = place(1000, 2000);
    expect(fieldRange('left', p, a4, rule)).toEqual({ from: 0, to: a4.width - 5000 });
    expect(fieldRange('top', p, a4, rule)).toEqual({ from: 0, to: a4.height - 1500 });
    expect(fieldRange('width', p, a4, rule)).toEqual({ from: 1200, to: a4.width - 1000 });
    expect(fieldRange('height', p, a4, rule)).toEqual({ from: 1200, to: a4.height - 2000 });
  });

  it('takes a typed value that fits, and refuses one that does not, with the range in words', () => {
    const p = place(1000, 2000);
    expect(typedValue('left', '10', p, a4, rule)).toEqual({ place: { ...p, left: hundredthsOf(10) } });
    expect(typedValue('width', '25', p, a4, rule)).toEqual({ place: { ...p, width: hundredthsOf(25) } });
    expect(typedValue('left', 'abc', p, a4, rule)).toEqual({ refused: notANumber });
    expect(typedValue('left', '500', p, a4, rule)).toEqual({ refused: fieldRefused(0, a4.width - 5000) });
    expect(typedValue('width', '1', p, a4, rule)).toEqual({ refused: fieldRefused(1200, a4.width - 1000) });
    expect(fieldRefused(0, 45354)).toBe('Use a number from 0 to 160.0.');
  });

  it('keeps the shape when the rule asks: a typed width sets the height too', () => {
    const keep = { ...rule, keepShape: true };
    const p = place(1000, 2000, 4000, 2000);
    expect(typedValue('width', '20', p, a4, keep)).toEqual({ place: { ...p, width: hundredthsOf(20), height: Math.round(hundredthsOf(20) / 2) } });
    expect(typedValue('height', '1000', p, a4, keep)).toMatchObject({ refused: expect.stringMatching(/^Use a number from /) });
  });
});

describe('the preview box', () => {
  it('is the column at the screen density, within 2,048 a side and 4 million pixels', () => {
    const phone = previewBox(328, 555, 3, { width: 595.276, height: 841.89 });
    expect(phone.css.width).toBe(328);
    expect(phone.css.height).toBeCloseTo(328 * (841.89 / 595.276), 3);
    expect(phone.box.width * phone.box.height).toBeLessThanOrEqual(4_000_000);
    expect(phone.box.width).toBeLessThanOrEqual(2048);
    const desktop = previewBox(700, 600, 2, { width: 595.276, height: 841.89 });
    expect(desktop.css.height).toBe(600);
    expect(desktop.css.width).toBeCloseTo(600 * (595.276 / 841.89), 3);
    expect(desktop.box.height).toBeLessThanOrEqual(2048);
  });

  it('holds an absurd page shape to at least 16 a side', () => {
    const strip = previewBox(328, 555, 3, { width: 1e8, height: 1 });
    expect(strip.box.width).toBeLessThanOrEqual(2048);
    expect(strip.box.height).toBeGreaterThanOrEqual(16);
    expect(strip.css.height).toBeGreaterThan(0);
    const tall = previewBox(328, 555, 3, { width: 1, height: 1e8 });
    expect(tall.box.width).toBeGreaterThanOrEqual(16);
    expect(tall.box.height).toBeLessThanOrEqual(2048);
  });
});

describe('the shared words (drafts for the owner)', () => {
  it("name a box, its page and place, its size as wide and tall", () => {
    expect(boxName(option, 0, place(hundredthsOf(20), hundredthsOf(240), hundredthsOf(50), hundredthsOf(15), 3))).toBe(
      'Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall',
    );
    expect(legendFor(option, 1, 3)).toBe('Box 2 on page 3');
    expect(removeLabel(option, 1)).toBe('Remove box 2');
    expect(removedSentence(option, 1)).toBe('Box 2 removed.');
  });

  it('count one and several in the tool’s own words', () => {
    expect(countLine(option, 0, 0)).toBe('No boxes placed yet.');
    expect(countLine(option, 1, 3)).toBe('1 box on this page, 3 boxes in all.');
    expect(countLine(option, 0, 3)).toBe('No boxes on this page, 3 boxes in all.');
    expect(countLine(option, 1, 1)).toBe('1 box on this page, 1 box in all.');
    expect(countLine(option, 2, 2)).toBe('2 boxes on this page, 2 boxes in all.');
    expect(mostSentence(option, 5)).toBe('You can place up to 5 boxes.');
    expect(mostSentence(option, 1)).toBe('You can place 1 box.');
  });

  it('say the page, the edges and the preview', () => {
    expect(pageStatus(4, 500)).toBe('Page 4 of 500.');
    expect(pageStatus(1, 120000)).toBe('Page 1 of 120,000.');
    expect(pageRefused(500)).toBe('Use a page number from 1 to 500.');
    expect(edgeSentence('left')).toBe('At the left edge.');
    expect(edgeSentence('bottom')).toBe('At the bottom edge.');
    expect(previewWords(option, 3, 5).waiting).toBe('Getting page 3 ready');
    expect(previewWords(option, 3, 5).cannotShow).toBe('This page could not be shown. You can still place the box by typing where it goes.');
    expect(previewWords(option, 3, 5).cannotRead).toBe('This page cannot be read, so nothing can be placed on it. Choose another page.');
    expect(previewWords(option, 1, 1).cannotRead).toBe('This page cannot be read, so nothing can be placed on it. Choose another file.');
  });
});

describe("the placer's own copies of shared rules", async () => {
  const { layerSide, entersValue } = await import('../../src/widget/placement');
  const { layerHundredths } = await import('../../src/engines/places');
  const { pressesButton } = await import('../../src/widget/keys');
  it('count a layer side exactly as the engine does', () => {
    for (const side of [1, 0.1 + 0.2, 595.276, 612, 841.89, 1e8, 72.0000001, 99.995, 100.004999]) expect(layerSide(side), String(side)).toBe(layerHundredths(side));
    for (let n = 0; n < 2000; n += 1) {
      const side = 1 + n * 0.37 + n / 7;
      expect(layerSide(side)).toBe(layerHundredths(side));
    }
  });
  it('take Enter as keys.ts does, never while a word is being composed', () => {
    for (const event of [{ key: 'Enter' }, { key: 'a' }, { key: 'Enter', keyCode: 229 }, { key: 'Enter', nativeEvent: { isComposing: true } }, { key: 'Enter', nativeEvent: { isComposing: false } }]) {
      expect(entersValue(event)).toBe(pressesButton(event));
    }
  });
});

describe('the third copy, and a page too small for a box (stage 2, C5 and C6)', async () => {
  const placement = await import('../../src/widget/placement');
  const { number } = await import('../../src/widget/format');
  it("writes whole numbers as format.ts's number does", () => {
    for (const value of [0, 1, 999, 1000, 12345, 120000, 1_000_000, 987_654_321, -1, -1234]) expect(placement.groupedNumber(value), String(value)).toBe(number(value));
  });
  it('says whether a page can take a box at all, and why not', () => {
    const rule: PlacementRule = { maxItems: 5, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false };
    expect(placement.pageTakesBoxes({ width: 59527, height: 84189 }, rule)).toBe(true);
    expect(placement.pageTakesBoxes({ width: 1199, height: 84189 }, rule)).toBe(false);
    expect(placement.pageTakesBoxes({ width: 84189, height: 1000 }, rule)).toBe(false);
    expect(placement.pageTakesBoxes({ width: 1200, height: 1200 }, rule)).toBe(true);
    expect(placement.tooSmallSentence({ itemWithArticle: 'a box' }, 3)).toBe('This page is too small to place a box on. Choose another page.');
    expect(placement.tooSmallSentence({ itemWithArticle: 'a box' }, 1)).toBe('This page is too small to place a box on. Choose another file.');
  });
});

describe('the handle target on a frame of a fractional size (stage 2: the stage lost its border)', () => {
  it('never reaches past the frame, rounding inward', () => {
    const frame = { width: 300.6, height: 289.23 };
    const target = handleTarget({ x: 10_000, y: 10_000 }, frame);
    expect(target.left + 44).toBeLessThanOrEqual(frame.width);
    expect(target.top + 44).toBeLessThanOrEqual(frame.height);
  });
});

describe('items of several kinds (add-placement-contents)', async () => {
  const placement = await import('../../src/widget/placement');
  const { heldItemName } = await import('../../src/widget/options');
  const kinds = [
    { value: 'box', name: 'box', names: 'boxes', withArticle: 'a box', option: 'Box' },
    { value: 'label', name: 'label', names: 'labels', withArticle: 'a label', option: 'Label', text: { label: 'Words', hint: 'H' } },
    { value: 'image', name: 'image', names: 'images', withArticle: 'an image', option: 'Image' },
  ];
  const option = { itemName: 'item', itemsName: 'items', itemWithArticle: 'an item', kinds };
  const plain = { itemName: 'box', itemsName: 'boxes', itemWithArticle: 'a box' };
  const place: Place = { page: 3, left: hundredthsOf(20), top: hundredthsOf(240), width: hundredthsOf(50), height: hundredthsOf(15) };

  it('numbers each item within its kind, in the order added, again after a removal', () => {
    const contents = [{ kind: 'box' }, { kind: 'label' }, { kind: 'box' }, { kind: 'label' }];
    expect(contents.map((_, index) => placement.itemNumber(contents, index))).toEqual([1, 1, 2, 2]);
    const left = contents.filter((_, index) => index !== 0);
    expect(left.map((_, index) => placement.itemNumber(left, index))).toEqual([1, 1, 2]);
  });

  it('names each item by its kind and number in every sentence, and by the item name with no kinds, as before', () => {
    const contents = [{ kind: 'box' }, { kind: 'label', text: 'x' }, { kind: 'label', text: 'y' }];
    expect(placement.boxName(option, 2, place, contents)).toBe('Label 2 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall');
    expect(placement.legendFor(option, 2, 3, contents)).toBe('Label 2 on page 3');
    expect(placement.removeLabel(option, 2, contents)).toBe('Remove label 2');
    expect(placement.removedSentence(option, 0, contents)).toBe('Box 1 removed.');
    expect(placement.shortName(option, 2, contents)).toBe('Label 2');
    // The count line keeps the placement's own words.
    expect(placement.countLine(option, 2, 2)).toBe('2 items on this page, 2 items in all.');
    // No kinds: exactly as before.
    expect(placement.boxName(plain, 2, place)).toBe(boxName(plain, 2, place));
    expect(placement.boxName(plain, 2, place)).toMatch(/^Box 3 on page 3/);
    expect(placement.legendFor(plain, 1, 3)).toBe('Box 2 on page 3');
    expect(placement.removeLabel(plain, 1)).toBe('Remove box 2');
    expect(placement.removedSentence(plain, 1)).toBe('Box 2 removed.');
    expect(placement.shortName(plain, 1)).toBe('Box 2');
  });

  it("says the too-small sentence with the chosen kind's own article, else the placement's", () => {
    expect(placement.tooSmallSentence(option, 3, kinds[2])).toBe('This page is too small to place an image on. Choose another page.');
    expect(placement.tooSmallSentence(option, 1, kinds[0])).toBe('This page is too small to place a box on. Choose another file.');
    expect(placement.tooSmallSentence(option, 3)).toBe('This page is too small to place an item on. Choose another page.');
  });

  it("starts a new item at its kind's own size, else the placement's", () => {
    const rule: PlacementRule = { maxItems: 5, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false, kinds: { box: { initial: { width: 72, height: 72 } }, label: {} } };
    const layer = { width: 59527, height: 84189 };
    expect(placement.added(1, layer, rule, undefined, 'box')).toMatchObject({ width: 7200, height: 7200 });
    expect(placement.added(1, layer, rule, undefined, 'label')).toMatchObject({ width: 14400, height: 4800 });
    expect(placement.added(1, layer, rule)).toMatchObject({ width: 14400, height: 4800 });
    // An unknown kind, or an inherited key, starts at the placement's size.
    expect(placement.added(1, layer, rule, undefined, 'toString')).toMatchObject({ width: 14400, height: 4800 });
  });

  it('shows the short name only inside a box wider and taller than the label', () => {
    const label = { width: 40, height: 18 };
    expect(placement.nameFits({ width: 41, height: 19 }, label)).toBe(true);
    expect(placement.nameFits({ width: 40, height: 19 }, label)).toBe(false);
    expect(placement.nameFits({ width: 41, height: 18 }, label)).toBe(false);
    expect(placement.nameFits({ width: 300, height: 7 }, label)).toBe(false);
    expect(placement.nameFits({ width: 41, height: 19 }, { width: 0, height: 0 })).toBe(false);
  });

  it("agrees with the workspace's own copy of the item name over a seeded set", () => {
    let seed = 12345;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let round = 0; round < 300; round += 1) {
      let contents = Array.from({ length: 1 + Math.floor(next() * 12) }, () => ({ kind: kinds[Math.floor(next() * kinds.length)]!.value }));
      // Some removals, in any order.
      for (let cut = Math.floor(next() * 4); cut > 0 && contents.length > 1; cut -= 1) {
        const at = Math.floor(next() * contents.length);
        contents = contents.filter((_, index) => index !== at);
      }
      for (let index = 0; index < contents.length; index += 1) {
        const page = 1 + Math.floor(next() * 2000);
        expect(heldItemName(kinds, contents, index, page)).toBe(placement.legendFor(option, index, page, contents));
        expect(heldItemName(kinds, contents, index, page)).toBe(`${placement.shortName(option, index, contents)} on page ${placement.groupedNumber(page)}`);
      }
    }
  });
});

describe("a box keeping its picture's shape (add-placement-pictures)", async () => {
  const { itemRule, keepShapeSentence } = await import('../../src/widget/placement');
  const layer = { width: 59_527, height: 84_189 };
  const place: Place = { page: 1, left: 1000, top: 3800, width: 14400, height: 10800 };

  it('keeps the shape only while the item keeps its picture\'s shape', () => {
    expect(itemRule(rule, undefined)).toBe(rule);
    expect(itemRule(rule, 4 / 3)).toEqual({ ...rule, keepShape: true, ratio: 4 / 3 });
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(itemRule(rule, bad)).toBe(rule);
    const kept = { ...rule, keepShape: true };
    expect(itemRule(kept, undefined)).toBe(kept);
    expect(keepShapeSentence).toBe("Width and height keep the picture's shape.");
  });

  it('changes both sides together with the handle and typed sizes when kept, one at a time when not', () => {
    const shaped = resized(place, 100, 0, 1, layer, itemRule(rule, 4 / 3));
    expect(shaped.width / shaped.height).toBeCloseTo(4 / 3, 2);
    const free = resized(place, 100, 0, 1, layer, itemRule(rule, undefined));
    expect(free.height).toBe(10800);
    const typed = typedValue('width', '25.4', place, layer, itemRule(rule, 4 / 3));
    expect('place' in typed && typed.place).toMatchObject({ width: 7200, height: 5400 });
    const typedFree = typedValue('width', '25.4', place, layer, itemRule(rule, undefined));
    expect('place' in typedFree && typedFree.place).toMatchObject({ width: 7200, height: 10800 });
  });
});

describe("a shaped box resized small then large keeps its picture's shape (add-placement-pictures, stage 2 round 2)", async () => {
  const { itemRule } = await import('../../src/widget/placement');
  const { pictureBox } = await import('../../src/widget/picture-box');
  const layer = { width: 59_527, height: 84_189 };
  const shown = { width: 1500, height: 1000 };
  // The tolerance the reducer allows before it clears `shaped` (state.ts `unshaped`).
  const keeps = (place: Place) => Math.abs(place.width * shown.height - place.height * shown.width) <= shown.width + shown.height;
  const start = pictureBox({ page: 1, left: 1000, top: 1000, width: 14400, height: 9600 }, shown, 12)!;
  const rule12 = { ...rule, minSide: 12 };
  const shaped = itemRule(rule12, shown.width / shown.height);

  it('by typing: every width from 4.3 to 7.9 mm, then 200 mm', () => {
    for (let tenth = 43; tenth <= 79; tenth += 1) {
      const small = typedValue('width', (tenth / 10).toFixed(1), start, layer, shaped);
      if (!('place' in small)) continue;
      const large = typedValue('width', '200', small.place, layer, shaped);
      expect('place' in large, `${tenth / 10} mm`).toBe(true);
      if ('place' in large) expect(keeps(large.place), `${tenth / 10} mm then 200 mm: ${large.place.width}×${large.place.height}`).toBe(true);
    }
  });

  it('by the handle: shrunk to near the smallest side, then dragged large', () => {
    for (const dx of [-120, -125, -128, -130, -133]) {
      const small = resized(start, dx, dx, 1, layer, shaped);
      const large = resized(small, 500, 500, 1, layer, shaped);
      expect(keeps(small), `${dx}: ${small.width}×${small.height}`).toBe(true);
      expect(keeps(large), `${dx} then 500: ${large.width}×${large.height}`).toBe(true);
    }
  });
});
