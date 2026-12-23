import { describe, expect, it } from 'vitest';

import { fitFillMarkers } from './fillMarkerSizing';

const at = (x: number, y = 100, side = 'buy', maxSize = 22, orderCount = 1) => ({ side, maxSize, orderCount, x, y });
const sizes = (...placed: ReturnType<typeof at>[]) =>
  fitFillMarkers(placed).map(({ size, isDot }) => (isDot ? 'dot' : size));

describe('arrow size', () => {
  it('keeps the user’s size without a close same-side neighbour', () => {
    expect(sizes(at(0))).toEqual([22]);
    expect(sizes(at(0), at(22), at(44))).toEqual([22, 22, 22]);
    expect(sizes(at(0), at(3, 100, 'sell'))).toEqual([22, 22]);
    // Same bars, but far enough apart in price.
    expect(sizes(at(0, 100), at(2, 114))).toEqual([22, 22]);
  });

  it('shrinks only the arrows that would overlap, in 2px steps', () => {
    expect(sizes(at(200), at(12), at(0))).toEqual([22, 12, 12]);
    expect(sizes(at(0), at(13.9))).toEqual([12, 12]);
    expect(sizes(at(0), at(14))).toEqual([14, 14]);
    // The tighter of two neighbours decides.
    expect(sizes(at(0), at(18), at(28))).toEqual([18, 10, 10]);
  });

  it('compares arrows of different sizes by the room both need', () => {
    expect(sizes(at(0, 100, 'buy', 10), at(12))).toEqual([10, 12]);
    expect(sizes(at(0), at(18, 100, 'buy', 10))).toEqual([22, 10]);
    expect(sizes(at(0, 100, 'buy', 10), at(11, 100, 'sell', 10), at(12))).toEqual([10, 10, 12]);
  });

  it('turns into a dot only below the smallest arrow', () => {
    expect(sizes(at(0), at(8))).toEqual([8, 8]);
    expect(sizes(at(0), at(6.9), at(300))).toEqual(['dot', 'dot', 22]);
  });

  it('never exceeds a small user size, nor makes a lone one a dot', () => {
    expect(sizes(at(0, 100, 'buy', 5), at(5, 100, 'buy', 5))).toEqual([5, 5]);
    expect(sizes(at(0, 100, 'buy', 13), at(12.9, 100, 'buy', 13))).toEqual([12, 12]);
  });

  // Unrounded positions read a gap of exactly one size step as 11.9999 on some frames.
  it.each([
    [6, 2],
    [6, 3],
    [22, 1],
  ])('holds still while scrolling at a bar spacing of %ipx, %i bars apart', (spacing, bars) => {
    const seen = new Set<string>();
    for (let pixels = -300; pixels < 300; pixels++) {
      const xOf = (index: number) => 1200 - (300 + 5 + pixels / spacing + 0.5 - index) * spacing;
      seen.add(JSON.stringify(fitFillMarkers([at(xOf(297)), at(xOf(297 + bars))])));
    }
    expect(seen.size).toBe(1);
  });
});

describe('order counts', () => {
  const hidden = (...placed: [x: number, y: number, side?: string, orderCount?: number][]) =>
    fitFillMarkers(placed.map(([x, y, side = 'buy', orderCount = 2]) => at(x, y, side, 22, orderCount))).map(
      ({ isCountHidden }) => isCountHidden,
    );

  it('hides only a count that would print over a newer one', () => {
    expect(hidden([0, 100], [12, 100])).toEqual([false, false]);
    expect(hidden([0, 100], [4, 105, 'sell'])).toEqual([true, false]);
    expect(hidden([0, 100], [4, 130, 'sell'])).toEqual([false, false]);
    // A wider count needs more room, and a single order has none to hide.
    expect(hidden([0, 100, 'buy', 110], [12, 100])).toEqual([true, false]);
    expect(hidden([0, 100], [4, 105, 'sell', 1])).toEqual([false, false]);
  });
});
