// An item's box taking its picture's shape (add-placement-pictures, design decision 5).

import { describe, expect, it } from 'vitest';
import { pictureBox } from '../../src/widget/picture-box';

const square = { page: 1, left: 1000, top: 2000, width: 14400, height: 14400 };

describe('pictureBox', () => {
  it("gives the largest box of the picture's shape inside the box, about the same centre", () => {
    expect(pictureBox(square, { width: 2000, height: 1500 }, 12)).toEqual({ page: 1, left: 1000, top: 3800, width: 14400, height: 10800 });
    expect(pictureBox(square, { width: 1500, height: 2000 }, 12)).toEqual({ page: 1, left: 2800, top: 2000, width: 10800, height: 14400 });
    expect(pictureBox(square, { width: 160, height: 100 }, 12)).toEqual({ page: 1, left: 1000, top: 4700, width: 14400, height: 9000 });
    expect(pictureBox({ ...square, width: 7200 }, { width: 2000, height: 1500 }, 12)).toEqual({ page: 1, left: 1000, top: 6500, width: 7200, height: 5400 });
  });

  it('keeps whole hundredths and never grows past the box', () => {
    const box = pictureBox({ page: 2, left: 3, top: 7, width: 1001, height: 999 }, { width: 3, height: 7 }, 1)!;
    for (const value of [box.left, box.top, box.width, box.height]) expect(Number.isInteger(value)).toBe(true);
    expect(box.width).toBeLessThanOrEqual(1001);
    expect(box.height).toBeLessThanOrEqual(999);
    expect(box.left).toBeGreaterThanOrEqual(3);
    expect(box.left + box.width).toBeLessThanOrEqual(3 + 1001);
    expect(box.top + box.height).toBeLessThanOrEqual(7 + 999);
    // The same shape: the box is left in place.
    expect(pictureBox(square, { width: 10, height: 10 }, 12)).toEqual(square);
  });

  it('leaves the box as it was when a side would fall below the smallest side', () => {
    expect(pictureBox(square, { width: 2000, height: 10 }, 12)).toBeNull();
    expect(pictureBox(square, { width: 10, height: 2000 }, 12)).toBeNull();
    // At exactly the smallest side it is taken.
    expect(pictureBox({ ...square, width: 2400, height: 1200 }, { width: 2, height: 1 }, 12)).toMatchObject({ width: 2400, height: 1200 });
    expect(pictureBox(square, { width: 0, height: 10 }, 12)).toBeNull();
  });
});
