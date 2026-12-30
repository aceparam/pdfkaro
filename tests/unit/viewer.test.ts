import { describe, expect, it } from 'vitest';
import { previewLimits } from '../../src/workers/messages';
import { keyAction, nextSize, pictureBox, sizes, typedPage } from '../../src/widget/viewer';

// The page viewer's rules (View PDF, add-picture-tools design decision 5).

describe('pictureBox', () => {
  it('always gives a box the worker takes, sharp for the screen where the limits allow', () => {
    for (const width of [1, 90, 320, 700, 1400, 5000, 100000]) {
      for (const density of [0, NaN, 1, 1.5, 2, 3]) {
        const box = pictureBox(width, density);
        for (const side of [box.width, box.height]) {
          expect(Number.isInteger(side)).toBe(true);
          expect(side).toBeGreaterThanOrEqual(previewLimits.min);
          expect(side).toBeLessThanOrEqual(previewLimits.max);
        }
        expect(box.width * box.height).toBeLessThanOrEqual(previewLimits.pixels);
      }
    }
    expect(pictureBox(700, 2).width).toBe(1400);
  });
});

describe('sizes', () => {
  it('step one at a time and stop at either end', () => {
    expect(nextSize(1, 1)).toBe(1.25);
    expect(nextSize(1, -1)).toBe(0.75);
    expect(nextSize(sizes[0], -1)).toBe(sizes[0]);
    expect(nextSize(3, 1)).toBe(3);
  });
});

describe('typedPage', () => {
  it('takes a whole page of the file only', () => {
    expect(typedPage(' 3 ', 5)).toBe(3);
    for (const text of ['', '0', '6', '-1', '1.5', '1e1', 'two', '99999999999999999999']) expect(typedPage(text, 5)).toBeNull();
  });
});

describe('keyAction', () => {
  const press = (key: string, over = {}) => ({ key, ctrlKey: false, altKey: false, metaKey: false, ...over });
  it('changes page and size, but never while typing nor with a browser key held', () => {
    expect(keyAction(press('ArrowRight'), false, false)).toBe('next');
    expect(keyAction(press('ArrowLeft'), false, false)).toBe('previous');
    expect(keyAction(press('+'), false, false)).toBe('bigger');
    expect(keyAction(press('-'), false, true)).toBe('smaller');
    expect(keyAction(press('ArrowRight'), true, false)).toBeNull();
    expect(keyAction(press('ArrowLeft', { altKey: true }), false, false)).toBeNull();
    expect(keyAction(press('+', { ctrlKey: true }), false, false)).toBeNull();
    // A page wider than its frame scrolls.
    expect(keyAction(press('ArrowRight'), false, true)).toBeNull();
    expect(keyAction(press('Tab'), false, false)).toBeNull();
  });
});
